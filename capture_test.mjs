import { JUDGE, EYES, measure, createJudge, sharpness } from "./capture.mjs";
let ng = 0;
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) ng++; };
const lm = (cx, cy, w, open, side = "L", roll = 0) => {
  const list = Array.from({ length: 478 }, () => ({ x: 0, y: 0 })), e = EYES[side], at = (x, y) => ({ x: x / 1440, y: y / 1920 });
  // 輪郭は楕円(0番と8番が両端、4番が下の真ん中、12番が上の真ん中)。roll だけ傾ける
  const turn = (x, y) => at(cx + x * Math.cos(roll) - y * Math.sin(roll), cy + x * Math.sin(roll) + y * Math.cos(roll));
  e.outline.forEach((p, i) => (list[p] = turn((-w / 2) * Math.cos((i * Math.PI) / 8), ((open * w) / 2) * Math.sin((i * Math.PI) / 8))));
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
check("C8 開き方が同じなら、くっきりしたコマを取っておく", JSON.stringify(keeps) === "[true,false,true,false]", JSON.stringify(keeps));
const k = createJudge(); const wider = [[0.3, 100], [0.4, 80], [0.39, 200], [0.41, 150]].map(([open, s], i) => k.update(i * 100, m({ open }), s).keep);
check("C10 目が一番大きく開いたコマを残す(くっきりさより開き)", JSON.stringify(wider) === "[true,true,false,true]", JSON.stringify(wider));
check("C11 近づけている途中(大きさが変わる間)は、撮らない", run([...still(8), { m: m({ w: 240 }) }]).why === "moving");
const tilted = measure(lm(900, 800, 220, 0.35, "L", 0.4), "L", 1440, 1920);
check("C12 首をかしげても、縦横比は同じ", Math.abs(tilted.open - 0.35) < 0.005 && tilted.outline.length === 16, JSON.stringify(tilted.open));
check("C13 基準(0.28)より小さいと撮らない、以上なら撮る", run(still(11, { open: 0.26 })).why === "closed" && run(still(11, { open: 0.29 })).done);
check("C14 輪郭が取れない(追っているだけ)時は、撮らない", run(Array.from({ length: 11 }, () => ({ m: { ...m(), tracked: true, open: null } }))).why === "nocontour");
const flat = new Uint8ClampedArray(20 * 20 * 4).fill(128), sharp = flat.map((v, i) => (Math.floor(i / 4) % 2 ? 255 : 0));
check("C9 くっきりさは、模様がある方が大きい", sharpness(sharp, 20, 20) > sharpness(flat, 20, 20));
console.log(ng ? "\n失敗: " + ng : "\nすべて OK");
process.exit(ng ? 1 : 0);
