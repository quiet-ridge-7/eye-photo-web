import { EYE, frame, standardSize, matrix, apply, box, rawBox, view } from "./eye.mjs";
let ng = 0;
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) ng++; };
const near = (a, b, t = 0.5) => Math.abs(a - b) <= t;

const tilt = (8 * Math.PI) / 180, mid = { x: 1500, y: 2000 }, L = 600;
const p = { x: mid.x - (L / 2) * Math.cos(tilt), y: mid.y - (L / 2) * Math.sin(tilt) }, q = { x: mid.x + (L / 2) * Math.cos(tilt), y: mid.y + (L / 2) * Math.sin(tilt) };
const f = frame(q, p);
check("E1 2点の順は、どちらでも同じ(左の点が先)", near(f.p.x, p.x) && near(f.angle, tilt, 1e-9) && near(f.length, L, 1e-6), JSON.stringify(f));
for (const k of [1, 2, 4]) {
  const m = matrix(f, k), { w, h } = standardSize(k), a = apply(m, p), b = apply(m, q);
  check("E2 " + k + "倍: 両端が、水平に、標準の幅だけ離れる", near(a.x, (w - EYE.std) / 2) && near(b.x, (w + EYE.std) / 2) && near(a.y, h / 2) && near(b.y, h / 2), JSON.stringify([a, b, w, h]));
  const up = { x: mid.x + 100 * Math.sin(tilt), y: mid.y - 100 * Math.cos(tilt) }, u = apply(m, up);
  check("E3 " + k + "倍: 縦だけが " + k + " 倍になる", near(u.x, w / 2) && near(h / 2 - u.y, 100 * (EYE.std / L) * k), JSON.stringify(u));
}
check("E4 近すぎる2点は、受け付けない", frame({ x: 5, y: 5 }, { x: 8, y: 5 }) === null);
const r = rawBox(f, 3024, 4032);
check("E5 切り出したままの四角は、写真の画素のまま(1.4 × 0.7 倍)", near(r.w, L * 1.4, 1) && near(r.h, L * 0.7, 1) && near(r.x + r.w / 2, mid.x, 1), JSON.stringify(r));
const edge = box({ x: 10, y: 10 }, 100, 100, 3024, 4032);
check("E6 写真の外にはみ出す分は切る", edge.x === 0 && edge.y === 0 && edge.w === 60 && edge.h === 60, JSON.stringify(edge));
const v = view({ x: 3000, y: 2000 }, 3024, 4032);
check("E7 拡大して見せる範囲は、写真の中に収まる", v.w === Math.round(3024 * 0.4) && v.x + v.w === 3024 && near(v.y + v.h / 2, 2000, 1), JSON.stringify(v));
check("E8 中心の指定がなければ全体", JSON.stringify(view(null, 100, 200)) === JSON.stringify({ x: 0, y: 0, w: 100, h: 200 }));
console.log(ng ? "\n失敗: " + ng : "\nすべて OK");
process.exit(ng ? 1 : 0);
