// app.js — カメラで目を撮り(自動、または指で指定)、切り出した画像と、引き延ばした画像を表示する
import { EYE, frame, standardSize, matrix, box, rawBox, view } from "./eye.mjs";
import { createJudge, measure, sharpness, JUDGE } from "./capture.mjs";

export const VERSION = "P3";
const $ = (id) => document.getElementById(id);
const SIDES = { R: "right", L: "left" };
const state = { side: null, img: null, size: null, url: "", stage: "", center: null, corners: [], eyes: { R: null, L: null }, stretch: 2 };
const photo = $("photo"), pctx = photo.getContext("2d");

async function load(side, file) {
  const url = URL.createObjectURL(file), img = new Image();
  img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); $("status").textContent = "この写真は読み込めませんでした。もう一度撮ってください"; return; }
  release();
  Object.assign(state, { side, img, url, size: { w: img.naturalWidth, h: img.naturalHeight } });
  $("status").textContent = "";
  restart();
  $("picker").scrollIntoView({ block: "start" });
}
function release() { if (state.url) URL.revokeObjectURL(state.url); state.url = ""; state.img = null; }

function restart() {
  Object.assign(state, { stage: "center", center: null, corners: [] });
  draw();
}
const shown = () => view(state.stage === "center" ? null : state.center, state.size.w, state.size.h);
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
  return makeEye(state.side, state.img, state.size, ...state.corners);
}
function makeEye(side, image, size, a, b) {
  const f = frame(a, b);
  if (!f) return false;
  const keep = box(f.mid, f.length * 2, f.length * 2, size.w, size.h);
  const source = document.createElement("canvas");
  source.width = keep.w; source.height = keep.h;
  source.getContext("2d").drawImage(image, keep.x, keep.y, keep.w, keep.h, 0, 0, keep.w, keep.h);
  const shift = (p) => ({ x: p.x - keep.x, y: p.y - keep.y });
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  state.eyes[side] = { source, frame: frame(shift(f.p), shift(f.q)), time: d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + "_" + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) };
  show(side);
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

// ---- カメラで撮る ----
const video = $("video"), zoom = $("zoom"), zctx = zoom.getContext("2d"), inset = $("inset"), ictx = inset.getContext("2d");
const probe = document.createElement("canvas"), bctx = probe.getContext("2d", { willReadFrequently: true });   // くっきりさを調べる小さな板
const snap = document.createElement("canvas");   // 撮ったコマ(映像の画素のまま)
probe.width = 240; probe.height = Math.round(240 * JUDGE.ratio);
const cam = { session: 0, side: null, stream: null, judge: createJudge(), model: null, smooth: null, last: null, best: null, at: -1, audio: null };
const NAME = { R: "右目", L: "左目" };
const WHY = {
  noface: "顔が見つかりません。顔の全体が映る所から、ゆっくり近づけてください",
  out: "目が端にかかっています。画面の真ん中に寄せてください",
  small: "もう少し近づけてください",
  closed: "目を大きく開けてください",
  moving: "そのまま、動かさないでください",
  blur: "ピントが合うまで、少し止まってください",
  hold: "いいです。そのまま…",
};

async function getStream() {
  const ask = (width, height) => navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: width }, height: { ideal: height } } });
  // まず大きい映像を頼み、真っ黒や無反応なら、少し小さくする
  try {
    const stream = await ask(3840, 2160);
    if (await play(stream)) return stream;
    stopTracks(stream);
  } catch (e) { if (e.name !== "OverconstrainedError") throw e; }
  const stream = await ask(1920, 1440);
  await play(stream);
  return stream;
}
async function play(stream) {
  video.srcObject = stream;
  video.play().catch(() => {});
  const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
  c.width = c.height = 16;
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (!video.videoWidth) continue;
    g.drawImage(video, 0, 0, 16, 16);
    if (g.getImageData(0, 0, 16, 16).data.some((v, k) => k % 4 !== 3 && v > 8)) return true;
  }
  return false;
}
const stopTracks = (stream) => stream?.getTracks().forEach((t) => t.stop());

function closeCamera() {
  cam.session++;
  stopTracks(cam.stream); cam.stream = null; video.srcObject = null;
  $("camera").hidden = true;
}

async function openCamera(side) {
  cam.audio ||= window.AudioContext ? new AudioContext() : null;   // 音は、ボタンを押した時に用意する(iPhone の決まり)
  cam.audio?.resume?.();
  closeCamera();
  const session = cam.session;
  Object.assign(cam, { side, smooth: null, last: null, best: null, at: -1 });
  cam.judge.reset();
  $("status").textContent = ""; $("picker").hidden = true;
  $("camera").hidden = false; $("now").disabled = true; $("barFill").style.width = "0";
  zctx.clearRect(0, 0, zoom.width, zoom.height); inset.hidden = true; $("camInfo").textContent = "";
  $("guide").textContent = NAME[side] + ": カメラを準備しています";
  $("camera").scrollIntoView({ block: "start" });
  try {
    const stream = await getStream();
    if (session !== cam.session) { stopTracks(stream); return; }
    cam.stream = stream;
    if (!cam.model) cam.model = window.__FACE_FAKE__ || (await (await import("./face_setup.mjs")).createFaceLandmarker());
    if (session !== cam.session) return;
  } catch (e) {
    console.warn(e);
    if (session !== cam.session) return;
    closeCamera();
    $("status").textContent = e.name === "NotAllowedError" ? "カメラが許可されていません。アドレス欄の設定で、カメラを許可してください" : "カメラを使えませんでした。ページを読み込み直してください";
    return;
  }
  $("now").disabled = false;
  $("camInfo").textContent = "映像: " + video.videoWidth + " × " + video.videoHeight + " 画素";
  const loop = () => { if (session !== cam.session) return; frameStep(); requestAnimationFrame(loop); };
  loop();
}

function frameStep() {
  if (video.readyState < 2 || !video.videoWidth || video.currentTime === cam.at) return;
  cam.at = video.currentTime;
  const vw = video.videoWidth, vh = video.videoHeight, now = performance.now();
  const lm = cam.model.detectForVideo(video, now)?.faceLandmarks?.[0], m = lm ? measure(lm, cam.side, vw, vh) : null;
  cam.last = m;
  let sharp = 0;
  if (m?.inside) {
    const w = m.width * JUDGE.view, h = w * JUDGE.ratio;
    bctx.drawImage(video, m.center.x - w / 2, m.center.y - h / 2, w, h, 0, 0, probe.width, probe.height);
    sharp = sharpness(bctx.getImageData(0, 0, probe.width, probe.height).data, probe.width, probe.height);
  }
  const r = cam.judge.update(now, m, sharp);
  if (r.keep) keepFrame(m);
  drawZoom(m, vw, vh);
  const text = NAME[cam.side] + ": " + WHY[r.why];
  if ($("guide").textContent !== text) $("guide").textContent = text;
  $("barFill").style.width = Math.round(r.progress * 100) + "%";
  if (r.done) take(cam.best);
}

function keepFrame(m) {
  snap.width = video.videoWidth; snap.height = video.videoHeight;
  snap.getContext("2d").drawImage(video, 0, 0);
  cam.best = m && { a: m.a, b: m.b };
}

// 拡大した映像は、鏡の向き(撮る画像は、カメラの向きのまま)
function drawZoom(m, vw, vh) {
  const W = zoom.width, H = zoom.height;
  zctx.setTransform(1, 0, 0, 1, 0, 0); zctx.clearRect(0, 0, W, H);
  zctx.setTransform(-1, 0, 0, 1, W, 0);
  if (!m) {
    cam.smooth = null;
    const k = Math.min(W / vw, H / vh);
    zctx.drawImage(video, (W - vw * k) / 2, (H - vh * k) / 2, vw * k, vh * k);
    inset.hidden = true;
    return;
  }
  const s = cam.smooth, mix = (old, value) => old + (value - old) * 0.35;
  cam.smooth = s ? { x: mix(s.x, m.center.x), y: mix(s.y, m.center.y), width: mix(s.width, m.width) } : { x: m.center.x, y: m.center.y, width: m.width };
  const w = cam.smooth.width * JUDGE.view, h = w * JUDGE.ratio;
  zctx.drawImage(video, cam.smooth.x - w / 2, cam.smooth.y - h / 2, w, h, 0, 0, W, H);
  // 右上の小さな全体の絵
  const height = Math.round((inset.width * vh) / vw), k = inset.width / vw;
  if (inset.height !== height) inset.height = height;
  inset.hidden = false;
  ictx.setTransform(-1, 0, 0, 1, inset.width, 0);
  ictx.drawImage(video, 0, 0, inset.width, inset.height);
  ictx.strokeStyle = "#46d6c4"; ictx.lineWidth = 3;
  ictx.strokeRect((m.center.x - w / 2) * k, (m.center.y - h / 2) * k, w * k, h * k);
}

function beep() {
  const a = cam.audio;
  if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.frequency.value = 880; g.gain.value = 0.2;
  o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.15);
}

// snap(撮ったコマ)を使う。corners があれば、そのまま結果を出す。なければ、指で指定してもらう
function take(corners) {
  const side = cam.side, size = { w: snap.width, h: snap.height };
  beep();
  closeCamera();
  if (corners && makeEye(side, snap, size, corners.a, corners.b)) {
    $("status").textContent = NAME[side] + "を撮りました";
    $("eye" + side).scrollIntoView({ block: "start" });
    return;
  }
  const copy = document.createElement("canvas");
  copy.width = size.w; copy.height = size.h;
  copy.getContext("2d").drawImage(snap, 0, 0);
  release();
  Object.assign(state, { side, img: copy, size });
  $("status").textContent = "顔が見つからないまま撮ったので、目の位置を指で指定してください";
  restart();
  $("picker").scrollIntoView({ block: "start" });
}

for (const side of Object.keys(SIDES)) {
  $("shoot" + side).addEventListener("click", () => openCamera(side));
  $("file" + side).addEventListener("change", (e) => { const file = e.target.files[0]; e.target.value = ""; if (file) { closeCamera(); load(side, file); } });
  $("saveRaw" + side).addEventListener("click", () => save(side, "raw"));
  $("saveWide" + side).addEventListener("click", () => save(side, "wide"));
}
$("redo").addEventListener("click", restart);
$("stop").addEventListener("click", closeCamera);
$("now").addEventListener("click", () => {
  if (!cam.stream || !video.videoWidth) return;
  const m = cam.last;
  keepFrame(m);
  take(cam.best);
});
document.addEventListener("visibilitychange", () => { if (document.hidden) closeCamera(); });
$("whole").addEventListener("click", () => { state.center = null; state.corners = []; draw(); });
$("stretch").addEventListener("input", (e) => {
  state.stretch = Number(e.target.value);
  $("stretchValue").textContent = String(state.stretch);
  show("R"); show("L");
});
$("version").textContent = "版: " + VERSION;
window.__eye = () => ({ camera: !!cam.stream, track: cam.stream?.getTracks()[0]?.readyState ?? null, side: state.side, stage: state.stage, view: state.img ? shown() : null, eyes: Object.fromEntries(Object.entries(state.eyes).map(([k, v]) => [k, v && Math.round(v.frame.length)])) });
