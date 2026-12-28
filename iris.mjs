// iris.mjs — 目のまわりの画像だけから、目の輪郭の点を出す(MediaPipe Iris のモデル)。顔が映らないほど近い時に使う
import { fromPoints } from "./capture.mjs";

export const IRIS = { size: 64, scale: 2.3 };   // モデルに入れる画素、切り出す四角の一辺(目頭〜目尻の何倍か)
// モデルの出力のうち、目の輪郭は初めの16点。0〜8: 下のまぶた(目尻→目頭)、9〜15: 上のまぶた(目尻→目頭)
const RING = [0, 1, 2, 3, 4, 5, 6, 7, 8, 15, 14, 13, 12, 11, 10, 9];

// out: モデルの出力(64×64 の中の x, y, z の並び)。at: 切り出した四角(中心、目の幅、傾き)。side: 使う人の "R" / "L"
export function toOutline(out, at, side, vw, vh) {
  const flip = side === "L", cos = Math.cos(at.angle), sin = Math.sin(at.angle), length = at.width * IRIS.scale;
  const points = RING.map((i) => {
    const u = flip ? IRIS.size - out[i * 3] : out[i * 3], x = (u / IRIS.size - 0.5) * length, y = (out[i * 3 + 1] / IRIS.size - 0.5) * length;
    return { x: at.x + x * cos - y * sin, y: at.y + x * sin + y * cos };
  });
  // a が絵の左側の端、b が右側の端(モデルの 0 番は目尻)
  const outer = points[0], inner = points[8], [a, b] = flip ? [inner, outer] : [outer, inner];
  return fromPoints(a, b, points, vw, vh);
}

// 顔が映っている間に、同じ目を「顔の点」と「目のモデル」の両方で測り、差を覚える
export function calibrate(mesh, raw, angle, old, rate = 0.5) {
  const cos = Math.cos(angle), sin = Math.sin(angle), dx = mesh.center.x - raw.center.x, dy = mesh.center.y - raw.center.y;
  const now = { width: mesh.width / raw.width, open: mesh.open - raw.open, x: (dx * cos + dy * sin) / mesh.width, y: (dy * cos - dx * sin) / mesh.width };
  return old ? Object.fromEntries(Object.entries(now).map(([k, v]) => [k, old[k] + (v - old[k]) * rate])) : now;
}
// 目のモデルの結果を、覚えた差で直す
export function correct(raw, fix, angle) {
  const cos = Math.cos(angle), sin = Math.sin(angle), width = raw.width * fix.width;
  const center = { x: raw.center.x + (fix.x * cos - fix.y * sin) * width, y: raw.center.y + (fix.x * sin + fix.y * cos) * width };
  const move = (p) => ({ x: center.x + (p.x - raw.center.x) * fix.width, y: center.y + (p.y - raw.center.y) * fix.width });
  return { ...raw, a: move(raw.a), b: move(raw.b), outline: raw.outline.map(move), center, width, open: raw.open + fix.open };
}

let loading = null;
async function load() {
  const { loadLiteRt, loadAndCompile, Tensor } = await import("./lib/litert/index.js");
  await loadLiteRt(new URL("./lib/litert/wasm/litert_wasm_compat_internal.js", import.meta.url).href);
  const model = await loadAndCompile(new URL("./models/iris_landmark.tflite", import.meta.url).href, { accelerator: "wasm" });
  const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
  c.width = c.height = IRIS.size;
  // 大きな映像は、いったん読み出さない板に写してから読む(軽くするため)
  const mid = document.createElement("canvas"), m = mid.getContext("2d");
  mid.width = mid.height = IRIS.size;
  const input = new Float32Array(IRIS.size * IRIS.size * 3);
  return {
    // source の絵から、at の目の輪郭を返す。box は、その絵が映像のどこを写したか。at と結果は、映像の画素で表す
    async run(source, at, side, vw, vh, box = { x: 0, y: 0, w: vw, h: vh }) {
      const k = IRIS.size / (at.width * IRIS.scale);
      m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, IRIS.size, IRIS.size);
      m.imageSmoothingQuality = "high";
      m.translate(IRIS.size / 2, IRIS.size / 2);
      if (side === "L") m.scale(-1, 1);   // モデルは片方の目の向きで作られているので、反対の目は左右を返して入れる
      m.rotate(-at.angle); m.scale(k, k); m.translate(-at.x, -at.y);
      m.drawImage(source, box.x, box.y, box.w, box.h);
      g.clearRect(0, 0, IRIS.size, IRIS.size); g.drawImage(mid, 0, 0);
      const rgba = g.getImageData(0, 0, IRIS.size, IRIS.size).data;
      for (let i = 0; i < IRIS.size * IRIS.size; i++) for (let j = 0; j < 3; j++) input[i * 3 + j] = rgba[i * 4 + j] / 255;
      const tensor = new Tensor(input, [1, IRIS.size, IRIS.size, 3]);
      const outputs = await model.run(tensor);
      tensor.delete();
      let out = null;
      for (const o of outputs) { const data = o.toTypedArray(); if (data.length === 213) out = Array.from(data); o.delete(); }
      return out && toOutline(out, at, side, vw, vh);
    },
  };
}
export const createIris = () => (loading ||= load());
