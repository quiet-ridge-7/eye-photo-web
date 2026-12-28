import { align, stack, toGray } from "./stack.mjs";
import { FOLLOW, windowSize, search, crop, blend } from "./follow.mjs";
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

// 追いかける: 目の模様を、位置と大きさを変えた窓から探す
const face = (x, y) => 120 + 70 * Math.exp(-((x - 4) ** 2 + (y + 2) ** 2) / 60) - 50 * Math.exp(-((x + 14) ** 2 + (y - 8) ** 2) / 30) + 40 * Math.sin(x / 5) * Math.exp(-((y + 12) ** 2) / 12);
const size = windowSize();
const view = (scale, dx, dy) => { const d = new Float32Array(size.w * size.h); for (let j = 0; j < size.h; j++) for (let i = 0; i < size.w; i++) d[j * size.w + i] = face((i - size.w / 2) * scale - dx, (j - size.h / 2) * scale - dy) + noise(2); return d; };
const template = crop(view(1, 0, 0), 0, 0);
for (const [dx, dy] of [[5, -3], [-8, 6], [0, 0]]) {
  const got = search(template, FOLLOW.scales.map((s) => ({ scale: s, data: view(s, dx, dy) })));
  check("F1 (" + dx + ", " + dy + ") 動いた目を見つける", Math.abs(got.ox * got.scale - dx) <= 1.5 && Math.abs(got.oy * got.scale - dy) <= 1.5 && got.score > 0.9, JSON.stringify(got));
}
// 近づいて 1.04 倍に写る → scale 1.04 の窓が見本に合う
const near = (s) => view(s / 1.04, 0, 0);
const grown = search(template, FOLLOW.scales.map((s) => ({ scale: s, data: near(s) })));
check("F2 近づいて大きく写った分を、大きさとして見つける", grown.scale > 1, JSON.stringify(grown));
const other = search(template, [{ scale: 1, data: Float32Array.from({ length: size.w * size.h }, () => 120 + noise(30)) }]);
check("F3 目がない時は、似ている度合いが低い", other.score < FOLLOW.minScore, JSON.stringify(other));
// 少しずつ近づく(1コマ 0.5% ずつ、80コマで約 1.5 倍)。大きさを追えるか
let tmpl = crop(view(1, 0, 0), 0, 0), width = 1, truth = 1, worst = 1;
for (let i = 0; i < 80; i++) {
  truth *= 1.005;
  const windows = FOLLOW.scales.map((scale) => ({ scale, data: view((width * scale) / truth, 0, 0) }));
  const got = search(tmpl, windows);
  width *= got.scale;
  tmpl = blend(tmpl, crop(windows.find((w) => w.scale === got.scale).data, got.ox, got.oy));
  worst = Math.min(worst, got.score);
}
check("F4 少しずつ近づいても、大きさを追える(誤差 8% 以内)", Math.abs(width / truth - 1) < 0.08 && worst > FOLLOW.minScore, "追った大きさ " + width.toFixed(2) + " / 本当 " + truth.toFixed(2) + " 最低の似ている度合い " + worst.toFixed(2));
console.log(ng ? "\n失敗: " + ng : "\nすべて OK");
process.exit(ng ? 1 : 0);
