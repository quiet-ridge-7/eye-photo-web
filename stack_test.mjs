import { align, stack, toGray } from "./stack.mjs";
let ng = 0;
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) ng++; };
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = (sd) => sd * Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
// なめらかな模様(丸と線の代わりの波)。(sx, sy) だけずらして描く
const scene = (x, y) => 120 + 50 * Math.sin(x / 7) * Math.cos(y / 9) + 40 * Math.exp(-((x - 80) ** 2 + (y - 50) ** 2) / 300) + 25 * Math.sin((x + 2 * y) / 13);
const W = 160, H = 100;
const image = (sx, sy, sd = 0, f = scene) => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = f(x - sx, y - sy) + noise(sd), i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } return d; };

for (const [sx, sy] of [[3, -2], [2.4, 1.6], [-7.3, 5]]) {
  const a = align(toGray(image(0, 0, 3), W, H), toGray(image(sx, sy, 3), W, H), W, H);
  check("K1 ずれ (" + sx + ", " + sy + ") を、0.3 画素以内で求める", Math.abs(a.dx - sx) < 0.3 && Math.abs(a.dy - sy) < 0.3, JSON.stringify(a));
}
const clean = image(0, 0), shifts = Array.from({ length: 16 }, (_, i) => (i ? [Math.round(rand() * 80) / 10 - 4, Math.round(rand() * 80) / 10 - 4] : [0, 0]));
const frames = shifts.map(([x, y]) => image(x, y, 14));
const rms = (d) => { let s = 0, n = 0; for (let y = 16; y < H - 16; y++) for (let x = 16; x < W - 16; x++) { const i = (y * W + x) * 4; s += (d[i] - clean[i]) ** 2; n++; } return Math.sqrt(s / n); };
const out = stack(frames, W, H, 0);
check("K2 16コマを重ねると、ざらつきが 3 分の 1 より小さくなる", out.used === 16 && rms(out.rgba) < rms(frames[0]) / 3, rms(frames[0]).toFixed(1) + " → " + rms(out.rgba).toFixed(1) + " 使用 " + out.used);
const blink = image(0, 0, 14, (x, y) => (Math.abs(y - 50) < 30 ? 200 : scene(x, y)));
const mixed = stack([...frames.slice(0, 8), blink], W, H, 0);
check("K3 まばたきのようなコマは外す", mixed.used === 8, "使用 " + mixed.used);

console.log(ng ? "\n失敗: " + ng : "\nすべて OK");
process.exit(ng ? 1 : 0);
