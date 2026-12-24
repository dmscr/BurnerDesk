// Runs before page scripts. Acts only in sandboxed (opaque-origin) documents,
// which is what BurnerDesk's CSP rule turns a burner tab into.
(() => {
  if (self.origin !== 'null') return;
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  // Deterministic per document: same input, same noise.
  const bit = i => (Math.imul(i ^ seed, 2654435761) >>> 28) & 1;
  const pixels = d => { for (let i = 0; i < d.length; i++) if (i % 4 !== 3 && bit(i)) d[i] ^= 1; };
  const patch = (proto, name, make) => {
    if (!proto || !proto[name]) return;
    const original = proto[name];
    proto[name] = new Proxy(original, { apply: (t, self_, args) => make(t, self_, args) });
  };

  const C2D = self.CanvasRenderingContext2D?.prototype;
  const rawRead = C2D?.getImageData;
  patch(C2D, 'getImageData', (f, ctx, a) => { const r = Reflect.apply(f, ctx, a); pixels(r.data); return r; });

  const noisyCopy = canvas => {
    if (!canvas.width || !canvas.height) return canvas;
    const copy = document.createElement('canvas');
    copy.width = canvas.width; copy.height = canvas.height;
    const ctx = copy.getContext('2d');
    ctx.drawImage(canvas, 0, 0);
    const img = rawRead.call(ctx, 0, 0, copy.width, copy.height);
    pixels(img.data);
    ctx.putImageData(img, 0, 0);
    return copy;
  };
  const Canvas = self.HTMLCanvasElement?.prototype;
  patch(Canvas, 'toDataURL', (f, c, a) => Reflect.apply(f, noisyCopy(c), a));
  patch(Canvas, 'toBlob', (f, c, a) => Reflect.apply(f, noisyCopy(c), a));

  const Off = self.OffscreenCanvasRenderingContext2D?.prototype;
  patch(Off, 'getImageData', (f, ctx, a) => { const r = Reflect.apply(f, ctx, a); pixels(r.data); return r; });

  for (const GL of [self.WebGLRenderingContext, self.WebGL2RenderingContext]) {
    patch(GL?.prototype, 'readPixels', (f, gl, a) => {
      Reflect.apply(f, gl, a);
      if (a[6] instanceof Uint8Array) pixels(a[6]);
    });
  }

  const audio = d => { for (let i = 0; i < d.length; i += 97) d[i] += bit(i) ? 1e-7 : -1e-7; };
  const done = new WeakSet();
  const AB = self.AudioBuffer?.prototype;
  patch(AB, 'getChannelData', (f, buf, a) => {
    const data = Reflect.apply(f, buf, a);
    if (!done.has(data)) { done.add(data); audio(data); }
    return data;
  });
  patch(AB, 'copyFromChannel', (f, buf, a) => { Reflect.apply(f, buf, a); audio(a[0]); });
  patch(self.AnalyserNode?.prototype, 'getFloatFrequencyData', (f, n, a) => { Reflect.apply(f, n, a); audio(a[0]); });
})();
