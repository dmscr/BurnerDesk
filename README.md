# BurnerDesk
<img width="325" height="193" alt="image" src="https://github.com/user-attachments/assets/224256be-6007-4de6-a649-7e8ba1ea95a4" />


![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue)
![License](https://img.shields.io/badge/License-MIT-green)
![Size](https://img.shields.io/badge/Size-Tiny-lightgrey)


A one-click quarantine tab for links you don't trust.

## Overview

Incognito still shows sites your usual canvas and WebGL fingerprint. BurnerDesk opens a link in a tab that is sandboxed, stripped of cookies, given noisy fingerprint readbacks and cleaned up when closed.

> **Status:** early version (0.1.0). It is not an antivirus, VPN or virtual machine. Don't rely on it against browser exploits or targeted attacks.

## Features

- **Burner tab:** paste a link in the popup, or right-click a link and choose *Open link in BurnerDesk*.
- **Storage blocked:** a CSP `sandbox` header gives pages an opaque origin, so `localStorage`, `IndexedDB`, `document.cookie` and service workers are unavailable.
- **Cookies stripped:** `Cookie` and `Set-Cookie` headers are removed for that tab only.
- **Fingerprint noise:** slight changes to Canvas, WebGL `readPixels` and AudioContext readbacks, stable within a page load.
- **Redirect chain:** HTTP status and URL of each top-level hop, shown in the popup.
- **No pop-ups:** new tabs opened from a burner tab are blocked or closed.
- **Cleanup on close:** cache and new history entries are removed. Other site storage is removed only for sites with no earlier cookies or history, so your own data is left alone.

## Installation

1. Download and unzip the project.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `BurnerDesk` folder.

Requires Chrome 123 or later.

## Usage

Click the toolbar icon, paste a link and press **Open in burner tab**. Reopen the popup on that tab to see the redirect chain. Close the tab to clean up.

## File structure

```
BurnerDesk/
├── manifest.json       Permissions and script registration
├── README.md
├── src/
│   ├── background.js   Sessions, header rules, redirect log, cleanup
│   └── shield.js       Fingerprint noise (MAIN world, document_start)
└── popup/
    ├── popup.html
    ├── popup.css
    └── popup.js
```

## How it works

| Job | API |
| --- | --- |
| Per-tab sandbox and cookie removal | `declarativeNetRequest` session rules |
| Fingerprint noise | `content_scripts` in the `MAIN` world |
| Sandbox check | `scripting`, `webNavigation` |
| Redirect log | `webRequest` (observe only) |
| Cleanup | `browsingData`, `history`, `cookies` |

`contentSettings` is deliberately unused: its rules apply by URL pattern, not by tab, so they would also affect your normal tabs.

## Limitations

- Your IP address, user agent, screen size, fonts and GPU name are still visible. WebRTC is not blocked.
- Other extensions still run. For a cleaner test, use a separate Chrome profile with only BurnerDesk.
- Canvas reads inside Web Workers are not altered, and a determined page can detect the patches.
- Downloads are not blocked or deleted. DNS and network logs are outside the extension's reach.
- Some sites break inside the sandbox.
- If Chrome restarts with a burner tab open, the restored tab is **not protected**. Close it. Cleanup of the old session is attempted at startup.

## Testing checklist

- [ ] In a burner tab's console, `localStorage` throws a `SecurityError`.
- [ ] On a header-echo page, no `Cookie` header is sent.
- [ ] A canvas fingerprint test differs from a normal tab.
- [ ] A redirecting link lists each hop.
- [ ] After closing, a new test site is gone from history.

## License

Add a `LICENSE` file before publishing (MIT is a common choice).
