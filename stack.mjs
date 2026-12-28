// stack.mjs — 一番開いたコマの前後のコマを、位置を合わせて平均し、ざらつき(ノイズ)を減らす(画面を使わない)
// before, after: 基準のコマの直前と直後に重ねる数。size: 目の大きさがこの割合より違うコマは使わない
// open: 開き具合が基準のこの割合未満のコマは使わない(まばたき)。search: 位置を探す幅(画素)。reject: 外すコマの目安(ずれの中央値の何倍か)
export const STACK = { before: 1, after: 1, size: 0.04, open: 0.9, search: 12, reject: 1.6, floor: 900 };   // floor: 違いがこれ以下(明るさの差の 2 乗の平均)のコマは外さない

export function toGray(rgba, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2];
  return g;
}

// img(x + dx, y + dy) が ref(x, y) に合う (dx, dy) を探す。粗く探してから、細かく、最後に 1 画素より細かく
export function align(ref, img, w, h, search = STACK.search) {
  const error = (dx, dy, step) => {
    let sum = 0, n = 0;
    for (let y = search + 1; y < h - search - 1; y += step) for (let x = search + 1; x < w - search - 1; x += step) { const d = img[(y + dy) * w + x + dx] - ref[y * w + x]; sum += d * d; n++; }
    return n ? sum / n : Infinity;
  };
  let best = { dx: 0, dy: 0, err: Infinity };
  const scan = (cx, cy, range, gap, step) => {
    for (let dy = cy - range; dy <= cy + range; dy += gap) for (let dx = cx - range; dx <= cx + range; dx += gap) {
      if (Math.abs(dx) > search || Math.abs(dy) > search) continue;
      const err = error(dx, dy, step);
      if (err < best.err) best = { dx, dy, err };
    }
  };
  scan(0, 0, search, 3, 4);
  const coarse = best; best = { ...coarse, err: Infinity };
  scan(coarse.dx, coarse.dy, 2, 1, 2);
  const { dx, dy, err } = best;
  const fine = (before, after) => { const d = before - 2 * err + after; return d > 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * d))) : 0; };
  const sx = Math.abs(dx) < search ? fine(error(dx - 1, dy, 2), error(dx + 1, dy, 2)) : 0;
  const sy = Math.abs(dy) < search ? fine(error(dx, dy - 1, 2), error(dx, dy + 1, 2)) : 0;
  return { dx: dx + sx, dy: dy + sy, err };
}

// frames: 同じ大きさの RGBA の配列。ref: 基準にするコマの番号。ずれが大きすぎるコマ(まばたき、視線の動き)は外す
export function stack(frames, w, h, ref = 0, opt = STACK) {
  const base = toGray(frames[ref], w, h);
  const shifts = frames.map((f, i) => (i === ref ? { dx: 0, dy: 0, err: 0 } : align(base, toGray(f, w, h), w, h, opt.search)));
  const others = shifts.filter((_, i) => i !== ref).map((s) => s.err).sort((a, b) => a - b), median = others[(others.length - 1) >> 1] ?? 0;
  const sum = new Float32Array(w * h * 3), count = new Float32Array(w * h);
  let used = 0;
  frames.forEach((f, i) => {
    const s = shifts[i];
    if (i !== ref && s.err > Math.max(median * opt.reject + 4, opt.floor ?? 0)) return;
    used++;
    const x0 = Math.floor(s.dx), y0 = Math.floor(s.dy), fx = s.dx - x0, fy = s.dy - y0;
    const k = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
    for (let y = 0; y < h; y++) {
      const v = y + y0;
      if (v < 0 || v + 1 >= h) continue;
      for (let x = 0; x < w; x++) {
        const u = x + x0;
        if (u < 0 || u + 1 >= w) continue;
        const p = (v * w + u) * 4, o = y * w + x;
        for (let c = 0; c < 3; c++) sum[o * 3 + c] += k[0] * f[p + c] + k[1] * f[p + 4 + c] + k[2] * f[p + w * 4 + c] + k[3] * f[p + w * 4 + 4 + c];
        count[o]++;
      }
    }
  });
  const rgba = new Uint8ClampedArray(frames[ref]);
  for (let o = 0; o < w * h; o++) if (count[o]) for (let c = 0; c < 3; c++) rgba[o * 4 + c] = sum[o * 3 + c] / count[o];
  return { rgba, used, shifts };
}
