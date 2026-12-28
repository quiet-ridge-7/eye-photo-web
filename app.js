// app.js — 左目、右目の順に撮り、目の所を切り出して表示する。
//   初期の形は「高画質」(iPhone 標準の撮影画面で撮った写真から、目を自動で探す)。「映像で自動撮影」にも切り替えられる
import { EYE, length, rawBox, view } from "./eye.mjs";
import { STACK, stack } from "./stack.mjs";
import { FOLLOW, windowSize, search, crop, blend } from "./follow.mjs";
import { createJudge, measure, sharpness, JUDGE } from "./capture.mjs";

export const VERSION = "P6";
const $ = (id) => document.getElementById(id);
const video = $("video"), zoom = $("zoom"), zctx = zoom.getContext("2d"), inset = $("inset"), ictx = inset.getContext("2d");
const probe = document.createElement("canvas"), pctx = probe.getContext("2d", { willReadFrequently: true });   // くっきりさを調べる小さな板
const patch = document.createElement("canvas"), gctx = patch.getContext("2d", { willReadFrequently: true });   // 重ねるコマの切り出し
const look = document.createElement("canvas"), lctx = look.getContext("2d", { willReadFrequently: true });   // 目を追う時の小さな板
look.width = windowSize().w; look.height = windowSize().h;
lctx.imageSmoothingQuality = "high";   // 細かい模様(まつ毛)が、縮めた時に別の模様に化けないように
probe.width = 240; probe.height = Math.round(240 * JUDGE.ratio);

const ORDER = ["L", "R"], NAME = { L: "左目", R: "右目" }, FILE = { L: "left", R: "right" };
const NEXT_WAIT_MS = 1800;   // 左目を撮った後、右目を撮り始めるまでの間
const WHY = {
  noface: "顔が見つかりません。顔の全体が映る所から、ゆっくり近づけてください",
  out: "目が端にかかっています。画面の真ん中に寄せてください",
  small: "もう少し近づけてください",
  closed: "もっと大きく開けてください",
  moving: "そのまま、動かさないでください",
  blur: "ピントが合うまで、少し止まってください",
  hold: "いいです。そのまま…",
};
const cam = { session: 0, side: "L", stream: null, model: null, judge: createJudge(), smooth: null, last: null, follow: null, frames: [], size: null, busy: false, at: -1, waitUntil: 0, audio: null };
const eyes = { L: null, R: null };
const STILL_HINT = "下のボタンで内側カメラが開きます。フラッシュは切り、片目に近づけて撮って「写真を使用」を押してください";
const OPEN_MIN = JUDGE.open, DETECT_MAX = 1920;   // 写真から顔を探す時は、長い辺をここまで縮める
let mode = "still", stillModel = null, stillSide = "L", shot = 0;
const pick = { img: null, center: null, corners: [] };   // 指で指定する時の写真
const nextSide = () => ORDER.find((s) => !eyes[s]) || null;
const say = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };

// ---- カメラ ----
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
  $("now").disabled = true;
}

function headline(side = cam.side) { say("guide", NAME[side] + "を大きく開けてください"); }

// まだ撮っていない目から始める
async function openCamera() {
  closeCamera();
  const session = cam.session;
  Object.assign(cam, { side: ORDER.find((s) => !eyes[s]) || "L", smooth: null, last: null, follow: null, frames: [], busy: false, at: -1, waitUntil: 0 });
  cam.judge.reset();
  mode = "video"; $("camera").hidden = false; $("still").hidden = true; $("picker").hidden = true; $("retry").hidden = true; $("barFill").style.width = "0";
  say("guide", "カメラを準備しています"); say("sub", "カメラの許可が出たら「許可」を押してください");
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
    say("guide", "カメラを使えません");
    say("sub", e.name === "NotAllowedError" ? "カメラが許可されていません。アドレス欄の設定で許可するか、「高画質で撮るに戻る」を使ってください" : "ページを読み込み直してください");
    return;
  }
  $("now").disabled = false;
  $("camInfo").textContent = "映像: " + video.videoWidth + " × " + video.videoHeight + " 画素";
  headline(); say("sub", "");
  const loop = () => { if (session !== cam.session) return; frameStep(); requestAnimationFrame(loop); };
  loop();
}

function frameStep() {
  if (video.readyState < 2 || !video.videoWidth || video.currentTime === cam.at) return;
  cam.at = video.currentTime;
  const vw = video.videoWidth, vh = video.videoHeight, now = performance.now();
  const lm = cam.model.detectForVideo(video, now)?.faceLandmarks?.[0];
  let m = lm ? measure(lm, cam.side, vw, vh) : null;
  if (m) remember(m, now);
  else if (cam.follow && now - cam.follow.seen < FOLLOW.keepMs) m = followStep(vw, vh);   // 顔が全部映らないほど近い時は、目の模様を追う
  cam.last = m;
  drawZoom(m, vw, vh);
  if (cam.busy || now < cam.waitUntil) return;   // 重ねている間と、次の目に移る間は、撮らない
  headline();
  let sharp = 0;
  if (m?.inside) {
    const w = m.width * JUDGE.view, h = w * JUDGE.ratio;
    pctx.drawImage(video, m.center.x - w / 2, m.center.y - h / 2, w, h, 0, 0, probe.width, probe.height);
    sharp = sharpness(pctx.getImageData(0, 0, probe.width, probe.height).data, probe.width, probe.height);
  }
  const r = cam.judge.update(now, m, sharp);
  if (r.why === "hold") collect(m, sharp);
  else if (r.why !== "blur") cam.frames = [];
  say("sub", (m?.tracked ? "目を追っています。" : "") + WHY[r.why]);
  say("camInfo", "映像: " + vw + " × " + vh + " 画素" + (m ? " / 目の横幅: " + Math.round(m.width) + " 画素" : ""));
  $("barFill").style.width = Math.round(r.progress * 100) + "%";
  if (r.done) capture(m, sharp);
}

// ---- 顔が全部映らなくなった後も、目を追う ----
function lookAt(x, y, width) {
  const unit = (width * JUDGE.view) / FOLLOW.tw, w = unit * look.width, h = unit * look.height;
  lctx.clearRect(0, 0, look.width, look.height);
  lctx.drawImage(video, x - w / 2, y - h / 2, w, h, 0, 0, look.width, look.height);
  const d = lctx.getImageData(0, 0, look.width, look.height).data, g = new Float32Array(look.width * look.height);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
  return g;
}
function remember(m, now) {
  cam.follow = { x: m.center.x, y: m.center.y, width: m.width, angle: Math.atan2(m.b.y - m.a.y, m.b.x - m.a.x), open: m.open, seen: now, template: crop(lookAt(m.center.x, m.center.y, m.width), 0, 0) };
}
function followStep(vw, vh) {
  const f = cam.follow, windows = FOLLOW.scales.map((scale) => ({ scale, data: lookAt(f.x, f.y, f.width * scale) }));
  const best = search(f.template, windows);
  if (best.score < FOLLOW.minScore) return null;
  const unit = (f.width * best.scale * JUDGE.view) / FOLLOW.tw;
  f.x += best.ox * unit; f.y += best.oy * unit; f.width *= best.scale;
  f.template = blend(f.template, crop(windows.find((w) => w.scale === best.scale).data, best.ox, best.oy));
  const dx = (Math.cos(f.angle) * f.width) / 2, dy = (Math.sin(f.angle) * f.width) / 2, hw = (f.width * JUDGE.view) / 2, hh = hw * JUDGE.ratio;
  return { a: { x: f.x - dx, y: f.y - dy }, b: { x: f.x + dx, y: f.y + dy }, center: { x: f.x, y: f.y }, width: f.width, rel: f.width / Math.min(vw, vh),
    open: Math.max(f.open, JUDGE.open), inside: f.x - hw >= 0 && f.x + hw <= vw && f.y - hh >= 0 && f.y + hh <= vh, tracked: true };
}

// ---- 撮る: 条件がそろっている間のコマを集めて、重ねる ----
function collect(m, sharp) {
  if (!cam.frames.length) {
    const reach = Math.max(STACK.search, Math.round(m.width * 0.05)), pad = reach + 4;
    cam.size = { width: m.width, reach, pad, w: Math.round(m.width * EYE.width) + pad * 2, h: Math.round(m.width * EYE.height) + pad * 2 };
  }
  const { w, h } = cam.size;
  patch.width = w; patch.height = h;
  gctx.drawImage(video, Math.round(m.center.x - w / 2), Math.round(m.center.y - h / 2), w, h, 0, 0, w, h);
  cam.frames.push({ data: gctx.getImageData(0, 0, w, h).data, sharp, open: m.open });
  if (cam.frames.length > STACK.max) cam.frames.splice(cam.frames.indexOf(cam.frames.reduce((a, b) => (b.sharp < a.sharp ? b : a))), 1);
}

function capture(m, sharp) {
  if (!cam.frames.length) collect(m, sharp);
  const side = cam.side, session = cam.session, frames = cam.frames, size = cam.size;
  cam.frames = []; cam.busy = true;
  beep();
  say("sub", "画像を重ねています…");
  setTimeout(() => {
    if (session !== cam.session) return;
    // 目をいちばん大きく開けた時の 95% 以上のコマの中で、いちばんくっきりしたものを基準にする
    const widest = Math.max(...frames.map((f) => f.open));
    const ref = frames.reduce((best, f, i) => (f.open >= widest * 0.95 && (best < 0 || f.sharp > frames[best].sharp) ? i : best), -1);
    const made = stack(frames.map((f) => f.data), size.w, size.h, ref, { ...STACK, search: size.reach });
    const whole = document.createElement("canvas"), out = document.createElement("canvas"), { w, h, pad } = size;
    whole.width = w; whole.height = h;
    whole.getContext("2d").putImageData(new ImageData(made.rgba, w, h), 0, 0);
    out.width = w - pad * 2; out.height = h - pad * 2;
    out.getContext("2d").drawImage(whole, pad, pad, out.width, out.height, 0, 0, out.width, out.height);
    cam.busy = false;
    done(side, { canvas: out, width: Math.round(size.width), open: frames[ref].open, used: made.used }, null, "映像、" + made.used + " コマを重ねて");
  }, 30);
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

// 音は、画面を1回でも触った後でないと鳴らない(iPhone の決まり)
addEventListener("pointerdown", () => { cam.audio ||= window.AudioContext ? new AudioContext() : null; cam.audio?.resume?.(); });
function beep() {
  const a = cam.audio;
  if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.frequency.value = 880; g.gain.value = 0.2;
  o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.15);
}

// 画像の a〜b(目の両端)のまわりを、画素のまま切り出す
function cut(image, W, H, a, b) {
  const r = rawBox(a, b, W, H), c = document.createElement("canvas");
  c.width = r.w; c.height = r.h;
  c.getContext("2d").drawImage(image, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  return { canvas: c, width: Math.round(length(a, b)) };
}

function showEye(side) {
  const eye = eyes[side], out = $("raw" + side);
  out.width = eye.now.canvas.width; out.height = eye.now.canvas.height;
  out.getContext("2d").drawImage(eye.now.canvas, 0, 0);
  $("info" + side).textContent = "目の横幅: " + eye.now.width + " 画素(" + eye.from + ")" + (eye.now.open < OPEN_MIN ? " / 目が閉じ気味です。撮り直せます" : "");
  $("other" + side).hidden = !eye.other;
  $("eye" + side).hidden = false;
}

// 1つの目ができた: 表示して、次の目へ
function done(side, now, other, from) {
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  eyes[side] = { now, other, from, time: d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + "_" + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) };
  showEye(side);
  const next = nextSide();
  if (next && mode === "video") {
    Object.assign(cam, { side: next, smooth: null, follow: null, frames: [], waitUntil: performance.now() + NEXT_WAIT_MS });
    cam.judge.reset();
    say("guide", NAME[side] + "を撮りました");
    say("sub", "次は" + NAME[next] + "です。一度離して、顔の全体を映してから近づけてください");
    $("barFill").style.width = "0";
    return;
  }
  if (next) { waiting(); say("sub", NAME[side] + "を撮りました。次は" + NAME[next] + "です。" + STILL_HINT); scrollTo(0, 0); return; }
  finished();
}

function finished() {
  closeCamera();
  $("camera").hidden = true; $("still").hidden = true; $("picker").hidden = true; $("retry").hidden = false;
  say("guide", "撮れました"); say("sub", "");
  $("eyeL").scrollIntoView({ block: "start" });
}

// ---- 高画質: 標準の撮影画面で撮った写真から ----
function waiting() {
  const side = nextSide();
  if (!side) return finished();
  mode = "still"; stillSide = side;
  closeCamera();
  $("camera").hidden = true; $("picker").hidden = true; $("still").hidden = false; $("retry").hidden = true;
  headline(side); say("sub", STILL_HINT);
  $("shootText").textContent = side === "L" ? "左目を撮る" : "右目を撮る";
}

async function fromPhoto(file) {
  const side = stillSide, mine = ++shot, url = URL.createObjectURL(file), img = new Image();
  img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); say("sub", "この写真は読み込めませんでした。もう一度撮ってください"); return; }
  const W = img.naturalWidth, H = img.naturalHeight, full = document.createElement("canvas");
  full.width = W; full.height = H;
  full.getContext("2d").drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  say("sub", "目を探しています…");
  let found = null;
  try {
    stillModel ||= window.__FACE_FAKE__ || (await (await import("./face_setup.mjs")).createFaceLandmarker("IMAGE"));
    const k = Math.min(1, DETECT_MAX / Math.max(W, H)), small = document.createElement("canvas");
    small.width = Math.round(W * k); small.height = Math.round(H * k);
    small.getContext("2d").drawImage(full, 0, 0, small.width, small.height);
    const lm = stillModel.detect(small)?.faceLandmarks?.[0];
    if (lm) found = Object.fromEntries(ORDER.map((s) => [s, measure(lm, s, W, H)]));
  } catch (e) { console.warn(e); }
  if (mine !== shot) return;
  const made = (s) => (found?.[s] ? { ...cut(full, W, H, found[s].a, found[s].b), open: found[s].open } : null);
  const main = made(side);
  if (main) { done(side, main, made(side === "L" ? "R" : "L"), "高画質 " + W + "×" + H); return; }
  Object.assign(pick, { img: full, center: null, corners: [] });
  $("still").hidden = true; $("picker").hidden = false;
  say("guide", NAME[side] + "の位置を指定してください");
  draw();
}

// ---- 顔が見つからない写真: 指で指定する(真ん中 → 両端) ----
const photo = $("photo"), hctx = photo.getContext("2d");
const shown = () => view(pick.center, pick.img.width, pick.img.height);
function draw() {
  const v = shown(), width = Math.min(1200, v.w), k = width / v.w;
  photo.width = width; photo.height = Math.round(v.h * k);
  hctx.drawImage(pick.img, v.x, v.y, v.w, v.h, 0, 0, photo.width, photo.height);
  for (const p of pick.corners) {
    const x = (p.x - v.x) * k, y = (p.y - v.y) * k, r = photo.width / 60;
    hctx.strokeStyle = "#46d6c4"; hctx.lineWidth = photo.width / 250;
    hctx.beginPath(); hctx.arc(x, y, r, 0, 2 * Math.PI); hctx.stroke();
  }
  say("sub", !pick.center && !pick.whole ? "目の真ん中(黒目)をタップしてください" : pick.corners.length ? "もう片方の端をタップしてください" : "目頭か目尻の、片方の端をタップしてください");
  $("whole").hidden = !pick.center;
}
photo.addEventListener("click", (e) => {
  if (!pick.img) return;
  const r = photo.getBoundingClientRect(), v = shown();
  const p = { x: v.x + ((e.clientX - r.left) / r.width) * v.w, y: v.y + ((e.clientY - r.top) / r.height) * v.h };
  if (!pick.center && !pick.whole) { pick.center = p; draw(); return; }
  pick.corners.push(p);
  if (pick.corners.length < 2) { draw(); return; }
  if (length(...pick.corners) < 10) { pick.corners = []; draw(); say("sub", "2つの点が近すぎます。もう一度指定してください"); return; }
  const made = cut(pick.img, pick.img.width, pick.img.height, ...pick.corners), size = pick.img.width + "×" + pick.img.height;
  Object.assign(pick, { img: null, whole: false });
  $("picker").hidden = true;
  done(stillSide, made, null, "高画質 " + size);
});
$("redo").addEventListener("click", () => { Object.assign(pick, { center: null, corners: [], whole: false }); draw(); });
$("whole").addEventListener("click", () => { Object.assign(pick, { center: null, corners: [], whole: true }); draw(); });

// 保存は、ボタンを押した時だけ。共有の画面が使える端末(iPhone など)では、そこから「写真」に保存できる
function save(side) {
  if (!eyes[side]) return;
  eyes[side].now.canvas.toBlob(async (blob) => {
    if (!blob) return;
    const name = "eye_" + FILE[side] + "_" + eyes[side].time + ".png", file = new File([blob], name, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a"), url = URL.createObjectURL(blob);
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }, "image/png");
}

for (const side of ORDER) {
  $("save" + side).addEventListener("click", () => save(side));
  // 写真の左右が反転している時などのために、同じ写真の反対の目に取り替えられる
  $("other" + side).addEventListener("click", () => { const e = eyes[side]; if (!e?.other) return; [e.now, e.other] = [e.other, e.now]; showEye(side); });
}
$("file").addEventListener("change", (e) => { const file = e.target.files[0]; e.target.value = ""; if (file) fromPhoto(file); });
$("toVideo").addEventListener("click", () => openCamera());
$("toStill").addEventListener("click", waiting);
$("now").addEventListener("click", () => {
  if (!cam.stream || cam.busy || performance.now() < cam.waitUntil) return;
  if (!cam.last) { say("sub", "顔が見つからない時は撮れません。顔の全体が映る所まで離してください"); return; }
  capture(cam.last, 1);
});
$("retry").addEventListener("click", () => {
  for (const side of ORDER) { eyes[side] = null; $("eye" + side).hidden = true; }
  if (mode === "video") openCamera(); else waiting();
  scrollTo(0, 0);
});
// 映像の時は、画面を離れたらカメラを止め、戻ったら続きから
document.addEventListener("visibilitychange", () => {
  if (mode !== "video") return;
  if (document.hidden) closeCamera();
  else if (nextSide() && !$("camera").hidden) openCamera();
});
$("version").textContent = "版: " + VERSION;
window.__eye = () => ({ mode, camera: !!cam.stream, side: mode === "video" ? cam.side : stillSide, view: pick.img ? shown() : null, eyes: Object.fromEntries(Object.entries(eyes).map(([k, v]) => [k, v && v.now.width])) });
waiting();
