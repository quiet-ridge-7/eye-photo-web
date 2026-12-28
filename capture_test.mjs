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
// コマの並びを、100ms ごとに流す。戻り値は最後の結果と、それまでに done になったか
const run = (frames) => { const j = createJudge(); let r, done = false, kept = -1; frames.forEach((f, i) => { r = j.update(i * 100, f.m, f.sharp ?? 100); done ||= r.done; if (r.keep) kept = i; }); return { ...r, done, kept }; };
const still = (n, extra = {}) => Array.from({ length: n }, () => ({ m: m(extra) }));
// 220 画素は短い辺の 15%(まだ遠い)、340 画素は 24%(十分近い)
check("C3 遠い時は 1.5 秒待ち、十分近い時は 0.5 秒で決める", !run(still(17)).done && run(still(20)).done && !run(still(7, { w: 340 })).done && run(still(10, { w: 340 })).done);
for (const [name, value, why] of [["顔がない", null, "noface"], ["端で切れる", m({ cx: 1400 }), "out"], ["小さい", m({ w: 160 }), "small"], ["目を閉じた", m({ open: 0.08 }), "closed"]]) {
  const r = run([...still(8), { m: value }]);
  check("C4 " + name + "コマは使わない", r.why === why && !r.done && r.kept < 8, JSON.stringify(r));
}
check("C5 動いた直後は使わない", run([...still(8), { m: m({ cx: 940 }) }]).why === "moving");
check("C6 小さな揺れは、そのまま数える", run(Array.from({ length: 56 }, (_, i) => ({ m: m({ cx: 900 + (i % 2) * 8 }) }))).done);
const blur = run([...still(8), { m: m({ w: 300 }), sharp: 30 }]);
check("C7 大きくても、ぼけたコマには持ち替えない", blur.why === "blur" && blur.kept < 8, JSON.stringify(blur));
const j = createJudge(); [0, 100, 200, 300].forEach((t) => j.update(t, m(), 100));
const keeps = [[400, 90], [500, 120], [600, 110]].map(([t, s]) => j.update(t, m(), s).keep);
check("C8 大きさと開きが同じなら、くっきりした方を持つ", JSON.stringify(keeps) === "[false,true,false]", JSON.stringify(keeps));
const k = createJudge(); [0, 100, 200].forEach((t) => k.update(t, m({ open: 0.3 }), 100));
const picks = [[300, { open: 0.3 }], [400, { open: 0.4 }], [500, { open: 0.39 }], [600, { open: 0.3, w: 235 }], [700, { open: 0.45, w: 222 }], [800, { open: 0.33, w: 232 }]].map(([t, o]) => k.update(t, m(o), 100).keep);
check("C10 大きく写ったコマを優先し、同じくらいの大きさなら開いた方", JSON.stringify(picks) === "[true,true,false,true,false,true]", JSON.stringify(picks));
const grow = createJudge(); const seen = Array.from({ length: 80 }, (_, i) => grow.update(i * 100, m({ w: 220 * 1.012 ** i }), 100));
check("C11 近づけ続けている間は、決めずに持ち替え続ける", seen.every((r) => !r.done) && seen.slice(-8).some((r) => r.keep), JSON.stringify(seen.at(-1)));
check("C15 撮れた後に目が見えなくなったら、持っているコマに決める", run([...still(8), ...Array(17).fill({ m: null })]).done && !run(Array(30).fill({ m: null })).done);
check("C16 撮れた後に離したら、持っているコマに決める", run([...still(8, { w: 340 }), ...still(8, { w: 200 })]).done);
const tilted = measure(lm(900, 800, 220, 0.35, "L", 0.4), "L", 1440, 1920);
check("C12 首をかしげても、縦横比は同じ", Math.abs(tilted.open - 0.35) < 0.005 && tilted.outline.length === 16, JSON.stringify(tilted.open));
check("C13 基準(0.28)より小さいと撮らない、以上なら撮る", run(still(60, { open: 0.26 })).why === "closed" && run(still(60, { open: 0.29 })).done);
check("C14 輪郭が取れない(追っているだけ)コマは使わない", run(Array.from({ length: 11 }, () => ({ m: { ...m(), tracked: true, open: null } }))).why === "nocontour");
const u = createJudge(), unmeasured = Array.from({ length: 20 }, (_, i) => u.update(i * 100, m(), null));
check("C17 くっきりさを調べないコマでも、撮る", unmeasured.some((r) => r.done) && unmeasured.every((r) => r.why !== "blur"));
const v = createJudge(); [0, 100, 200, 300, 400].forEach((t) => v.update(t, m(), 100));
const after = Array.from({ length: 20 }, (_, i) => v.update(500 + i * 100, m({ w: 300 }), null));
check("C18 調べたコマの後に、調べないコマが来ても、ぼけ扱いにしない", after.slice(-5).every((r) => r.why === "hold") && after.some((r) => r.done), JSON.stringify(after.at(-1)));
const flat = new Uint8ClampedArray(20 * 20 * 4).fill(128), sharp = flat.map((v, i) => (Math.floor(i / 4) % 2 ? 255 : 0));
check("C9 くっきりさは、模様がある方が大きい", sharpness(sharp, 20, 20) > sharpness(flat, 20, 20));
console.log(ng ? "\n失敗: " + ng : "\nすべて OK");
process.exit(ng ? 1 : 0);
