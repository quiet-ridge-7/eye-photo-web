// app.js — 写真を読み込み、目の位置を指定してもらい、切り出した画像と、引き延ばした画像を表示する
import { EYE, frame, standardSize, matrix, box, rawBox, view } from "./eye.mjs";

export const VERSION = "P1";
const $ = (id) => document.getElementById(id);
const SIDES = { R: "right", L: "left" };
const state = { side: null, img: null, url: "", stage: "", center: null, corners: [], eyes: { R: null, L: null }, stretch: 2 };
const photo = $("photo"), pctx = photo.getContext("2d");

async function load(side, file) {
  const url = URL.createObjectURL(file), img = new Image();
  img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); $("status").textContent = "この写真は読み込めませんでした。別の写真を選んでください"; return; }
  release();
  Object.assign(state, { side, img, url });
  $("status").textContent = "";
  restart();
  $("picker").scrollIntoView({ block: "start" });
}
function release() { if (state.url) URL.revokeObjectURL(state.url); state.url = ""; state.img = null; }

function restart() {
  Object.assign(state, { stage: "center", center: null, corners: [] });
  draw();
}
const shown = () => view(state.stage === "center" ? null : state.center, state.img.naturalWidth, state.img.naturalHeight);
const STEPS = {
  center: () => "目の真ん中(黒目)をタップしてください",
  corners: () => (state.corners.length ? "もう片方の端をタップしてください" : "目頭か目尻の、片方の端をタップしてください"),
  done: () => "下に表示しました。直す時は「やり直す」",
};
function draw() {
  const v = shown(), width = Math.min(1200, v.w);
  photo.width = width; photo.height = Math.round((width * v.h) / v.w);
  pctx.imageSmoothingQuality = "high";
  pctx.drawImage(state.img, v.x, v.y, v.w, v.h, 0, 0, photo.width, photo.height);
  const k = photo.width / v.w;
  for (const p of state.corners) {
    const x = (p.x - v.x) * k, y = (p.y - v.y) * k, r = photo.width / 60;
    pctx.strokeStyle = "#46d6c4"; pctx.lineWidth = photo.width / 250;
    pctx.beginPath(); pctx.arc(x, y, r, 0, 2 * Math.PI); pctx.moveTo(x - r * 1.8, y); pctx.lineTo(x + r * 1.8, y); pctx.moveTo(x, y - r * 1.8); pctx.lineTo(x, y + r * 1.8); pctx.stroke();
  }
  $("picker").hidden = false;
  $("step").textContent = (state.side === "R" ? "右目: " : "左目: ") + STEPS[state.stage]();
  $("whole").hidden = !(state.stage === "corners" && state.center);
}

photo.addEventListener("click", (e) => {
  if (!state.img || state.stage === "done") return;
  const r = photo.getBoundingClientRect(), v = shown();
  const p = { x: v.x + ((e.clientX - r.left) / r.width) * v.w, y: v.y + ((e.clientY - r.top) / r.height) * v.h };
  if (state.stage === "center") { state.center = p; state.stage = "corners"; draw(); return; }
  state.corners.push(p);
  if (state.corners.length < 2) { draw(); return; }
  if (!finish()) { state.corners = []; draw(); $("status").textContent = "2つの点が近すぎます。もう一度指定してください"; return; }
  $("status").textContent = "";
  state.stage = "done"; draw();
  $("eye" + state.side).scrollIntoView({ block: "start" });
});

// 目のまわりだけを、写真の画素のまま残す(元の写真は持ち続けない)
function finish() {
  const f = frame(...state.corners);
  if (!f) return false;
  const W = state.img.naturalWidth, H = state.img.naturalHeight, keep = box(f.mid, f.length * 2, f.length * 2, W, H);
  const source = document.createElement("canvas");
  source.width = keep.w; source.height = keep.h;
  source.getContext("2d").drawImage(state.img, keep.x, keep.y, keep.w, keep.h, 0, 0, keep.w, keep.h);
  const shift = (p) => ({ x: p.x - keep.x, y: p.y - keep.y });
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  state.eyes[state.side] = { source, frame: frame(shift(f.p), shift(f.q)), time: d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + "_" + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) };
  show(state.side);
  return true;
}

function show(side) {
  const eye = state.eyes[side];
  if (!eye) return;
  const { source, frame: f } = eye, r = rawBox(f, source.width, source.height);
  const raw = $("raw" + side);
  raw.width = r.w; raw.height = r.h;
  raw.getContext("2d").drawImage(source, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const wide = $("wide" + side), size = standardSize(state.stretch), g = wide.getContext("2d");
  wide.width = size.w; wide.height = size.h;
  g.imageSmoothingQuality = "high";
  g.setTransform(...matrix(f, state.stretch));
  g.drawImage(source, 0, 0);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const length = Math.round(f.length);
  $("info" + side).textContent = "元の写真の目の横幅: " + length + " 画素" + (length < EYE.std ? "(" + EYE.std + " 画素に拡大しています。細かさは増えません)" : "(" + EYE.std + " 画素にそろえています)");
  $("eye" + side).hidden = false; $("results").hidden = false;
}

// 保存は、ボタンを押した時だけ。共有の画面が使える端末(iPhone など)では、そこから「写真」に保存できる
function save(side, kind) {
  const eye = state.eyes[side];
  if (!eye) return;
  $(kind + side).toBlob(async (blob) => {
    if (!blob) return;
    const name = "eye_" + SIDES[side] + "_" + kind + "_" + eye.time + ".png", file = new File([blob], name, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a"), url = URL.createObjectURL(blob);
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }, "image/png");
}

for (const side of Object.keys(SIDES)) {
  $("file" + side).addEventListener("change", (e) => { const file = e.target.files[0]; e.target.value = ""; if (file) load(side, file); });
  $("saveRaw" + side).addEventListener("click", () => save(side, "raw"));
  $("saveWide" + side).addEventListener("click", () => save(side, "wide"));
}
$("redo").addEventListener("click", restart);
$("whole").addEventListener("click", () => { state.center = null; state.corners = []; draw(); });
$("stretch").addEventListener("input", (e) => {
  state.stretch = Number(e.target.value);
  $("stretchValue").textContent = String(state.stretch);
  show("R"); show("L");
});
$("version").textContent = "版: " + VERSION;
window.__eye = () => ({ side: state.side, stage: state.stage, view: state.img ? shown() : null, eyes: Object.fromEntries(Object.entries(state.eyes).map(([k, v]) => [k, v && Math.round(v.frame.length)])) });
