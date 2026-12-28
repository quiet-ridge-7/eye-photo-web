// follow.mjs — 顔の点が見つからなくなった後も、目の模様を目印に、位置と大きさを追う(画面を使わない)
export const FOLLOW = {
  tw: 64, th: 45,            // 見本の大きさ(拡大して見せる範囲を、この大きさに縮めたもの)
  margin: 10,                // 前の位置から探す幅(見本の画素)
  scales: [0.97, 1, 1.03],   // 1コマで変わる大きさの候補
  minScore: 0.55,            // 似ている度合い(-1〜1)がこれ未満なら、見失ったとする
  learn: 0.02,               // 見本を新しくする割合(大きくすると、少しずつ近づいた時に見本が先に慣れて、大きさを追えない)
  keepMs: 10000,             // 顔の点が見えなくなってから、追い続ける時間
};
export const windowSize = (opt = FOLLOW) => ({ w: opt.tw + opt.margin * 2, h: opt.th + opt.margin * 2 });

// windows: [{ scale, data }](data は windowSize の明るさ)。見本に最も似た位置と大きさ
export function search(template, windows, opt = FOLLOW) {
  const { tw, th, margin } = opt, W = tw + margin * 2, n = tw * th;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += template[i];
  mean /= n;
  const t = new Float32Array(n);
  let norm = 0;
  for (let i = 0; i < n; i++) { t[i] = template[i] - mean; norm += t[i] * t[i]; }
  let best = { score: -1, scale: 1, ox: 0, oy: 0 };
  const score = (data, ox, oy) => {
    let s = 0, q = 0, d = 0;
    for (let y = 0; y < th; y++) for (let x = 0, i = y * tw, j = (y + margin + oy) * W + margin + ox; x < tw; x++, i++, j++) { const v = data[j]; s += v; q += v * v; d += v * t[i]; }
    const spread = q - (s * s) / n;
    return spread > 0 && norm > 0 ? d / Math.sqrt(spread * norm) : -1;
  };
  for (const { scale, data } of windows) {
    const scan = (cx, cy, range, gap) => {
      for (let oy = cy - range; oy <= cy + range; oy += gap) for (let ox = cx - range; ox <= cx + range; ox += gap) {
        if (Math.abs(ox) > margin || Math.abs(oy) > margin) continue;
        const v = score(data, ox, oy);
        // 同じくらいなら、大きさを変えない方を選ぶ
        if (v > best.score + (scale === 1 ? -0.0002 : 0.0002)) best = { score: v, scale, ox, oy };
      }
    };
    scan(0, 0, margin, 2);
    if (best.scale === scale) scan(best.ox, best.oy, 1, 1);
  }
  return best;
}
export const crop = (data, ox, oy, opt = FOLLOW) => {
  const { tw, th, margin } = opt, W = tw + margin * 2, out = new Float32Array(tw * th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) out[y * tw + x] = data[(y + margin + oy) * W + margin + ox + x];
  return out;
};
export const blend = (template, patch, rate = FOLLOW.learn) => template.map((v, i) => v * (1 - rate) + patch[i] * rate);
