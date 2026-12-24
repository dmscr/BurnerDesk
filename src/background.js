const dnr = chrome.declarativeNetRequest;
const ALL = ['main_frame','sub_frame','stylesheet','script','image','font','object','xmlhttprequest','ping','media','websocket','webtransport','webbundle','csp_report','other'];
const isWeb = u => /^https?:\/\//i.test(u || '');

// Serialize state changes so concurrent events don't overwrite each other.
let chain = Promise.resolve();
const locked = fn => (chain = chain.then(fn).catch(console.error));
const load = async () => (await chrome.storage.local.get('sessions')).sessions || {};
const save = sessions => chrome.storage.local.set({ sessions });
const update = (tabId, fn) => locked(async () => {
  const s = await load();
  if (s[tabId]) { fn(s[tabId]); await save(s); }
});

async function quarantine(raw) {
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw).href; } catch { throw new Error('That is not a valid address.'); }
  if (!isWeb(url)) throw new Error('Only http and https links can be opened.');

  const tab = await chrome.tabs.create({ url: 'about:blank' });
  await locked(async () => {
    const id = Math.max(0, ...(await dnr.getSessionRules()).map(r => r.id)) + 1;
    await dnr.updateSessionRules({ addRules: [
      { id, priority: 1, condition: { tabIds: [tab.id], resourceTypes: ALL }, action: { type: 'modifyHeaders',
        requestHeaders: [{ header: 'cookie', operation: 'remove' }],
        responseHeaders: [{ header: 'set-cookie', operation: 'remove' }] } },
      { id: id + 1, priority: 1, condition: { tabIds: [tab.id], resourceTypes: ['main_frame','sub_frame'] }, action: { type: 'modifyHeaders',
        responseHeaders: [{ header: 'content-security-policy', operation: 'append', value: 'sandbox allow-scripts allow-forms' }] } }
    ] });
    const s = await load();
    s[tab.id] = { start: Date.now(), rules: [id, id + 1], urls: [url], hops: [], warning: '' };
    await save(s);
  });
  await chrome.tabs.update(tab.id, { url });
}

// A site counts as "yours" if you had cookies or history for it before this session.
async function isKnown(host, start) {
  const base = /^[\d.]+$|:/.test(host) ? host : host.split('.').slice(-2).join('.');
  if ((await chrome.cookies.getAll({ domain: base })).length) return true;
  const items = await chrome.history.search({ text: base, startTime: 0, maxResults: 200 });
  for (const { url } of items) {
    const h = new URL(url).hostname;
    if (h !== base && !h.endsWith('.' + base)) continue;
    if ((await chrome.history.getVisits({ url })).some(v => v.visitTime < start)) return true;
  }
  return false;
}

async function wipe(session) {
  const origins = [...new Set(session.urls.map(u => new URL(u).origin))];
  const fresh = [], kept = [];
  for (const o of origins) ((await isKnown(new URL(o).hostname, session.start)) ? kept : fresh).push(o);
  // Cookies are never deleted: the burner tab could not set any.
  if (origins.length) await chrome.browsingData.remove({ origins }, { cache: true });
  if (fresh.length) await chrome.browsingData.remove({ origins: fresh },
    { localStorage: true, indexedDB: true, serviceWorkers: true, cacheStorage: true });
  for (const url of new Set(session.urls)) {
    const visits = await chrome.history.getVisits({ url });
    if (!visits.some(v => v.visitTime < session.start)) await chrome.history.deleteUrl({ url });
  }
  await chrome.storage.session.set({ last: { hops: session.hops, warning: session.warning, kept } });
}

const end = tabId => locked(async () => {
  const s = await load();
  const session = s[tabId];
  if (!session) return;
  await dnr.updateSessionRules({ removeRuleIds: session.rules });
  await wipe(session);
  delete s[tabId];
  await save(s);
});

chrome.tabs.onRemoved.addListener(end);

// Tabs spawned from a burner tab would not be protected, so close them.
chrome.tabs.onCreated.addListener(async tab => {
  if ((await load())[tab.openerTabId]) chrome.tabs.remove(tab.id);
});

chrome.webRequest.onBeforeRequest.addListener(d => {
  update(d.tabId, s => s.urls.push(d.url));
}, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame', 'sub_frame'] });

chrome.webRequest.onHeadersReceived.addListener(d => {
  update(d.tabId, s => s.hops.push({ status: d.statusCode, url: d.url }));
}, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] });

// Fail closed: a cached service-worker page can skip header rules.
chrome.webNavigation.onCommitted.addListener(async d => {
  if (d.frameId !== 0 || !isWeb(d.url) || !(await load())[d.tabId]) return;
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: d.tabId }, func: () => self.origin, injectImmediately: true });
    if (result === 'null') return;
    await update(d.tabId, s => { s.warning = 'Stopped: the sandbox did not apply to ' + d.url; });
    await chrome.tabs.update(d.tabId, { url: 'about:blank' });
  } catch { /* error pages cannot be scripted */ }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'burn', title: 'Open link in BurnerDesk', contexts: ['link'] });
});
chrome.contextMenus.onClicked.addListener(info => quarantine(info.linkUrl).catch(console.error));

// Clean up sessions interrupted by a browser restart.
chrome.runtime.onStartup.addListener(() => locked(async () => {
  for (const session of Object.values(await load())) await wipe(session);
  await save({});
}));

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type !== 'open') return;
  quarantine(msg.url).then(() => reply({}), e => reply({ error: e.message }));
  return true;
});
