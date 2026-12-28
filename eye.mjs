// eye.mjs — 撮ったコマから、目を切り出す範囲の計算(画面を使わない)
export const EYE = {
  width: 1.4,    // 切り出す幅(目頭から目尻の何倍か)
  height: 0.8,   // 切り出す高さ(同じく)
};
// 目頭から目尻の長さ(画素)
export const length = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
// 目を真ん中にした、写真の画素のままの四角(写真からはみ出す分は切る)
export function rawBox(a, b, W, H, opt = EYE) {
  const L = length(a, b), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, hw = (L * opt.width) / 2, hh = (L * opt.height) / 2;
  const x = Math.max(0, Math.round(mx - hw)), y = Math.max(0, Math.round(my - hh));
  return { x, y, w: Math.min(W, Math.round(mx + hw)) - x, h: Math.min(H, Math.round(my + hh)) - y };
}
