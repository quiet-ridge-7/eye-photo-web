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
  move: 0.08,               // 目の幅のこの割合より動いたら、数え直す
  grow: 0.05,               // 大きさがこの割合より変わったら(近づけている途中)、数え直す
  sharp: 0.7,               // 直前のいちばんくっきりした時の、この割合以上
  holdMs: 1000,             // 条件がそろった状態が、この時間続いたら撮る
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

// 1コマごとに update する。why: 今の状態、progress: 0〜1、keep: このコマを取っておく、done: 撮る
export function createJudge(opt = JUDGE) {
  let since = null, anchor = null, peak = 0, best = null;
  const reset = () => { since = null; anchor = null; best = null; };
  const no = (why) => { reset(); return { why, progress: 0, keep: false, done: false }; };
  return {
    reset,
    update(t, m, sharp = 0) {
      if (!m) return no("noface");
      if (!m.inside) return no("out");
      if (m.rel < opt.minWidth) return no("small");
      if (m.open === null) return no("nocontour");   // 輪郭が取れない時は、開き具合が分からないので自動では撮らない
      if (!(m.open >= opt.open)) return no("closed");
      peak = Math.max(sharp, peak * 0.995);
      if (anchor && (Math.hypot(m.center.x - anchor.x, m.center.y - anchor.y) > opt.move * m.width || Math.abs(m.width / anchor.width - 1) > opt.grow)) { const r = no("moving"); anchor = { ...m.center, width: m.width }; return r; }
      anchor ||= { ...m.center, width: m.width };
      if (sharp < peak * opt.sharp) return { why: "blur", progress: since === null ? 0 : Math.min(0.99, (t - since) / opt.holdMs), keep: false, done: false };
      since ??= t;
      // 目をいちばん大きく開けたコマを残す
      const frame = { open: m.open, sharp }, keep = better(frame, best), progress = Math.min(1, (t - since) / opt.holdMs);
      if (keep) best = frame;
      return { why: "hold", progress, keep, done: progress >= 1 };
    },
  };
}
