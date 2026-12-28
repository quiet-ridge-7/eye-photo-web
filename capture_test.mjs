import { JUDGE, EYES, measure, createJudge, sharpness } from "./capture.mjs";
let ng = 0;
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) ng++; };
const lm = (cx, cy, w, open, side = "L") => {
  const list = Array.from({ length: 478 }, () => ({ x: 0, y: 0 })), e = EYES[side], at = (x, y) => ({ x: x / 1440, y: y / 1920 });
  list[e.a] = at(cx - w / 2, cy); list[e.b] = at(cx + w / 2, cy); list[e.upper] = at(cx, cy - (open * w) / 2); list[e.lower] = at(cx, cy + (open * w) / 2);
  return list;
};
const m = (o = {}) => measure(lm(o.cx ?? 900, o.cy ?? 800, o.w ?? 220, o.open ?? 0.3), "L", 1440, 1920);
check("C1 目の横幅、開き、中心を測る", Math.abs(m().width - 220) < 0.01 && Math.abs(m().open - 0.3) < 0.01 && m().inside && Math.abs(m().center.x - 900) < 0.01, JSON.stringify(m()));
check("C2 右目と左目は別の点", measure(lm(500, 800, 220, 0.3, "R"), "R", 1440, 1920).center.x === 500 && measure(lm(500, 800, 220, 0.3, "R"), "L", 1440, 1920) === null);
const run = (frames) => { const j = createJudge(); let r; frames.forEach((f, i) => (r = j.update(i * 100, f.m, f.sharp ?? 100))); return r; };
const still = (n, extra = {}) => Array.from({ length: n }, () => ({ m: m(extra) }));
check("C3 条件がそろって 1 秒で撮る", run(still(11)).done && !run(still(9)).done);
for (const [name, value, why] of [["顔がない", null, "noface"], ["端で切れる", m({ cx: 1400 }), "out"], ["小さい", m({ w: 120 }), "small"], ["目を閉じた", m({ open: 0.08 }), "closed"]]) {
  const r = run([...still(8), { m: value }]);
  check("C4 " + name + "時は撮らず、数え直す", r.why === why && r.progress === 0 && !r.done, JSON.stringify(r));
}
check("C5 動くと数え直す", run([...still(8), { m: m({ cx: 940 }) }]).why === "moving");
check("C6 小さな揺れは、そのまま数える", run(Array.from({ length: 11 }, (_, i) => ({ m: m({ cx: 900 + (i % 2) * 8 }) }))).done);
const blur = run([...still(5), { m: m(), sharp: 30 }]);
check("C7 ぼけたコマでは撮らない", blur.why === "blur" && !blur.done, JSON.stringify(blur));
const j = createJudge(); const keeps = [100, 90, 120, 110].map((s, i) => j.update(i * 100, m(), s).keep);
check("C8 いちばんくっきりしたコマを取っておく", JSON.stringify(keeps) === "[true,false,true,false]", JSON.stringify(keeps));
const k = createJudge(); const wider = [[0.24, 100], [0.32, 80], [0.31, 90], [0.25, 130]].map(([open, s], i) => k.update(i * 100, m({ open }), s).keep);
check("C10 目を大きく開けたコマを優先する", JSON.stringify(wider) === "[true,true,true,false]", JSON.stringify(wider));
check("C11 近づけている途中(大きさが変わる間)は、撮らない", run([...still(8), { m: m({ w: 240 }) }]).why === "moving");
const flat = new Uint8ClampedArray(20 * 20 * 4).fill(128), sharp = flat.map((v, i) => (Math.floor(i / 4) % 2 ? 255 : 0));
check("C9 くっきりさは、模様がある方が大きい", sharpness(sharp, 20, 20) > sharpness(flat, 20, 20));
console.log(ng ? "\n失敗: " + ng : "\nすべて OK");
process.exit(ng ? 1 : 0);
