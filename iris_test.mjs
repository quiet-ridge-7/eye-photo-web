import { toOutline, calibrate, correct, IRIS } from "./iris.mjs";
let ng = 0;
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) ng++; };
// モデルの出力のまね: 目尻(0)が絵の左、目頭(8)が右の、64×64 の中の楕円。開き具合 open
const out = (open) => { const list = new Array(213).fill(0), w = 64 / IRIS.scale; const set = (i, t, sign) => { list[i * 3] = 32 - (w / 2) * Math.cos(t); list[i * 3 + 1] = 32 + sign * (open * w / 2) * Math.sin(t); };
  for (let i = 0; i <= 8; i++) set(i, (i * Math.PI) / 8, 1); for (let i = 9; i <= 15; i++) set(i, ((i - 8) * Math.PI) / 8, -1); return list; };
const at = { x: 900, y: 800, width: 300, angle: 0 };
const r = toOutline(out(0.35), at, "R", 1440, 1920), l = toOutline(out(0.35), at, "L", 1440, 1920);
check("I1 映像の座標に直す(中心、幅、開き)", Math.abs(r.center.x - 900) < 0.01 && Math.abs(r.width - 300) < 0.01 && Math.abs(r.open - 0.35) < 0.01 && r.outline.length === 16, JSON.stringify([r.center, r.width, r.open]));
check("I2 反対の目は左右を返して戻す(a は絵の左側)", l.a.x < l.b.x && Math.abs(l.width - 300) < 0.01 && Math.abs(l.open - 0.35) < 0.01, JSON.stringify([l.a, l.b]));
const tilted = toOutline(out(0.35), { ...at, angle: 0.4 }, "R", 1440, 1920);
check("I3 傾いた目でも、同じ幅と開き", Math.abs(tilted.width - 300) < 0.01 && Math.abs(tilted.open - 0.35) < 0.01 && tilted.b.y > tilted.a.y + 100);
const mesh = { center: { x: 912, y: 794 }, width: 330, open: 0.3 }, fix = calibrate(mesh, r, 0, null), same = correct(r, fix, 0);
check("I4 覚えた差で直すと、顔の点の値に合う", Math.abs(same.center.x - 912) < 0.01 && Math.abs(same.center.y - 794) < 0.01 && Math.abs(same.width - 330) < 0.01 && Math.abs(same.open - 0.3) < 0.001, JSON.stringify([same.center, same.width, same.open]));
const shut = correct(toOutline(out(0.15), at, "R", 1440, 1920), fix, 0);
check("I5 閉じると、直した値も下がる", Math.abs(shut.open - 0.1) < 0.01, shut.open);
console.log(ng ? "\n失敗: " + ng : "\nすべて OK");
process.exit(ng ? 1 : 0);
