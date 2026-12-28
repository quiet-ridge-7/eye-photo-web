// capture.mjs — 映像から「うまく撮れる時」を判定する(画面を使わない)
// 顔の点の番号(MediaPipe)。R: 使う人の右目、L: 使う人の左目。a, b: 目の両端。outline: 目の輪郭の16点(順に一周)
export const EYES = {
  R: { a: 33, b: 133, outline: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246] },
  L: { a: 362, b: 263, outline: [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398] },
};
export const EYE = {
  width: 1.4,    // 切り出す幅(目頭から目尻の何倍か)
  height: 0.8,   // 切り出す高さ(同じく)
};
export const JUDGE = {      // ★ すべて仮の値(実機で調整する)
  minWidth: 0.12,           // 目の横幅が、映像の短い辺のこの割合以上(顔からおよそ 20cm より近い)
  open: 0.28,               // 目の輪郭の縦横比(縦 ÷ 横)が、これ以上なら「大きく開けている」
  move: 0.08,               // 目の幅のこの割合より動いたら、止まるのを待つ
  stillMs: 300,             // この時間止まっていたコマだけを使う
  sharp: 0.7,               // 持っているコマ(なければ直前のいちばん)のくっきりさの、この割合以上
  bigger: 0.04,             // この割合より大きく写ったら、大きさで持ち替える。それ未満の差は、開き具合で選ぶ
  near: 0.22,               // 目の横幅が、映像の短い辺のこの割合以上なら「十分近い」
  waitNearMs: 500,          // 十分近い時: この時間、より大きく撮れなければ、決める
  waitFarMs: 1500,           // まだ遠い時: この時間(近づけるのを待つ)
  lostMs: 1500,             // 撮れた後、目が見えなくなってこの時間で、決める
  awayMs: 600,              // 撮れた後、離して小さくなって(7割未満)この時間で、決める
  view: 1.6, ratio: 0.7,    // 拡大して見せる範囲(目の幅の何倍か、縦横の比)
};

// 片方の目の、位置と大きさ(映像の画素)。点がなければ null
export function measure(lm, side, vw, vh, opt = JUDGE) {
  const e = EYES[side], P = (i) => (lm?.[i] ? { x: lm[i].x * vw, y: lm[i].y * vh } : null);
  const a = P(e.a), b = P(e.b), outline = e.outline.map(P);
  if (!a || !b || outline.some((p) => !p)) return null;
  return fromPoints(a, b, outline, vw, vh, opt);
}

// 両端 a, b と輪郭の点(映像の画素)から、位置、大きさ、開き具合
export function fromPoints(a, b, outline, vw, vh, opt = JUDGE) {
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(width > 4)) return null;
  const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, hw = (width * opt.view) / 2, hh = hw * opt.ratio;
  const inside = center.x - hw >= 0 && center.x + hw <= vw && center.y - hh >= 0 && center.y + hh <= vh;
  // 縦: 目の両端を結ぶ線に直角な向きの、輪郭の厚み(首をかしげても変わらない)
  const across = outline.map((p) => ((p.y - a.y) * (b.x - a.x) - (p.x - a.x) * (b.y - a.y)) / width);
  return { a, b, center, width, inside, outline, open: (Math.max(...across) - Math.min(...across)) / width, rel: width / Math.min(vw, vh) };
}

// くっきりさ: 明るさの、隣との差の変化(ラプラシアン)の分散。ぶれ・ピンぼけがあると小さくなる
export function sharpness(rgba, w, h) {
  if (w < 3 || h < 3) return 0;
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2];
  let sum = 0, sq = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    sum += v; sq += v * v;
  }
  const n = (w - 2) * (h - 2);
  return sq / n - (sum / n) ** 2;
}

// コマ a を b より優先するか: 目が大きく開いている方。同じなら、くっきりしている方
export const better = (a, b) => !b || (a.open ?? -1) > (b.open ?? -1) || ((a.open ?? -1) === (b.open ?? -1) && a.sharp > b.sharp);

// 1コマごとに update する。keep: このコマを持ち替える、done: 持っているコマに決める、progress: 決めるまでの進み(0〜1)
// 近づけている間、条件を満たすコマのうち、目が一番大きく写ったもの(同じくらいなら一番開いたもの)を持ち続ける
// sharp: くっきりさ。null は調べていないコマ(ぼけの判定をしない)
export function createJudge(opt = JUDGE) {
  let anchor = null, peak = 0, best = null, top = 0, since = 0, lost = null, away = null;
  const reset = () => { anchor = null; peak = 0; best = null; top = 0; since = 0; lost = null; away = null; };
  const out = (why, extra = {}) => ({ why, progress: 0, keep: false, done: false, ...extra });
  return {
    reset,
    update(t, m, sharp = 0) {
      if (!m) { anchor = null; lost ??= t; return out("noface", { done: !!best && t - lost >= opt.lostMs }); }
      lost = null;
      if (best && m.width < top * 0.7) { away ??= t; if (t - away >= opt.awayMs) return out("away", { done: true }); } else away = null;
      if (!m.inside) return out("out");
      if (m.rel < opt.minWidth) return out("small");
      if (m.open === null) return out("nocontour");   // 輪郭が取れない時は、開き具合が分からないので使わない
      if (!(m.open >= opt.open)) return out("closed");
      if (!anchor || Math.hypot(m.center.x - anchor.x, m.center.y - anchor.y) > opt.move * m.width) { anchor = { ...m.center, at: t }; return out("moving"); }
      if (t - anchor.at < opt.stillMs) return out("moving");
      if (sharp !== null) peak = Math.max(sharp, peak * 0.995);
      const wait = () => (top >= opt.near * (m.width / m.rel) ? opt.waitNearMs : opt.waitFarMs);
      const progress = () => Math.min(1, (t - since) / wait());
      if (sharp !== null && sharp < (best?.sharp || peak) * opt.sharp) return out("blur", best ? { progress: progress(), done: t - since >= wait() } : {});
      const bigger = !best || m.width > top * (1 + opt.bigger);
      const keep = bigger || (m.width >= top * (1 - opt.bigger) && better({ open: m.open, sharp: sharp ?? 0 }, best));
      if (keep) best = { open: m.open, sharp: sharp ?? 0 };
      if (bigger) { top = m.width; since = t; }
      return { why: "hold", progress: progress(), keep, done: t - since >= wait() };
    },
  };
}
