// eye.mjs — 目の写真の位置と大きさの計算(画面を使わない)
export const EYE = {
  std: 1000,     // 標準の大きさ: 目頭から目尻までを、この画素数にそろえる
  width: 1.4,    // 切り出す幅(目頭から目尻の何倍か)
  height: 0.7,   // 切り出す高さ(同じく)
  zoom: 0.4,     // 端を指定する時に拡大して見せる幅(写真の幅の何倍か)
};

// 目の両端(写真の上の2点)から、傾き、中心、長さ。近すぎる2点は null
export function frame(a, b, opt = EYE) {
  const [p, q] = a.x <= b.x ? [a, b] : [b, a];
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  if (!(length >= 10)) return null;
  return { p, q, length, angle: Math.atan2(q.y - p.y, q.x - p.x), mid: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, scale: opt.std / length };
}

export const standardSize = (k, opt = EYE) => ({ w: Math.round(opt.std * opt.width), h: Math.round(opt.std * opt.height * k) });

// 写真の位置 → 標準の大きさで縦を k 倍にした画像の位置(canvas の setTransform の6個の数)
export function matrix(f, k, opt = EYE) {
  const { w, h } = standardSize(k, opt), cos = Math.cos(f.angle), sin = Math.sin(f.angle), sx = f.scale, sy = f.scale * k;
  const a = sx * cos, b = -sy * sin, c = sx * sin, d = sy * cos;
  return [a, b, c, d, w / 2 - a * f.mid.x - c * f.mid.y, h / 2 - b * f.mid.x - d * f.mid.y];
}
export const apply = ([a, b, c, d, e, f], p) => ({ x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f });

// 写真の中の、中心が mid で大きさが w×h の四角(写真からはみ出す分は切る)
export function box(mid, w, h, W, H) {
  const x = Math.max(0, Math.round(mid.x - w / 2)), y = Math.max(0, Math.round(mid.y - h / 2));
  return { x, y, w: Math.min(W, Math.round(mid.x + w / 2)) - x, h: Math.min(H, Math.round(mid.y + h / 2)) - y };
}
// 切り出したまま(回さない、伸ばさない)の四角
export const rawBox = (f, W, H, opt = EYE) => box(f.mid, f.length * opt.width, f.length * opt.height, W, H);

// 端を指定する時に見せる範囲。center がなければ全体
export function view(center, W, H, opt = EYE) {
  if (!center) return { x: 0, y: 0, w: W, h: H };
  const w = Math.round(Math.min(W, W * opt.zoom)), h = Math.round(Math.min(H, w * 0.75));
  return { x: Math.round(Math.min(W - w, Math.max(0, center.x - w / 2))), y: Math.round(Math.min(H - h, Math.max(0, center.y - h / 2))), w, h };
}
