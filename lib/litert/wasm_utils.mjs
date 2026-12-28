// wasm_utils.mjs — LiteRT.js の読み込み用の関数。元の部品 @litertjs/wasm-utils の代わりに、このアプリで書いたもの
export async function createWasmLib(Wrapper, loaderUrl) {
  const url = String(loaderUrl);
  await new Promise((done, fail) => {
    const s = document.createElement("script");
    s.src = url; s.onload = done; s.onerror = () => fail(new Error("読み込めません: " + url));
    document.head.append(s);
  });
  const module = await self.ModuleFactory({ locateFile: (file) => url.slice(0, url.lastIndexOf("/") + 1) + file });
  self.ModuleFactory = undefined;   // MediaPipe も同じ名前を使うので、空けておく
  return new Wrapper(module);
}
