// app.js — 内側カメラで、左目、右目の順に自動で撮り、目の所を切り出して表示する
import { length, rawBox } from "./eye.mjs";
import { createJudge, measure, sharpness, JUDGE } from "./capture.mjs";

export const VERSION = "P4";
const $ = (id) => document.getElementById(id);
const video = $("video"), zoom = $("zoom"), zctx = zoom.getContext("2d"), inset = $("inset"), ictx = inset.getContext("2d");
const probe = document.createElement("canvas"), pctx = probe.getContext("2d", { willReadFrequently: true });   // くっきりさを調べる小さな板
const snap = document.createElement("canvas");   // 撮るコマ(映像の画素のまま)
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
const cam = { session: 0, side: "L", stream: null, model: null, judge: createJudge(), smooth: null, last: null, best: null, at: -1, waitUntil: 0, audio: null };
const eyes = { L: null, R: null };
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

function headline() { say("guide", NAME[cam.side] + "を大きく開けてください"); }

// まだ撮っていない目から始める
async function openCamera() {
  closeCamera();
  const session = cam.session;
  Object.assign(cam, { side: ORDER.find((s) => !eyes[s]) || "L", smooth: null, last: null, best: null, at: -1, waitUntil: 0 });
  cam.judge.reset();
  $("camera").hidden = false; $("retry").hidden = true; $("barFill").style.width = "0";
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
    say("sub", e.name === "NotAllowedError" ? "カメラが許可されていません。アドレス欄の設定で許可して、「撮り直す」を押してください" : "ページを読み込み直してください");
    $("retry").hidden = false;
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
  const lm = cam.model.detectForVideo(video, now)?.faceLandmarks?.[0], m = lm ? measure(lm, cam.side, vw, vh) : null;
  cam.last = m;
  drawZoom(m, vw, vh);
  if (now < cam.waitUntil) return;   // 次の目に移る間は、撮らない
  headline();
  let sharp = 0;
  if (m?.inside) {
    const w = m.width * JUDGE.view, h = w * JUDGE.ratio;
    pctx.drawImage(video, m.center.x - w / 2, m.center.y - h / 2, w, h, 0, 0, probe.width, probe.height);
    sharp = sharpness(pctx.getImageData(0, 0, probe.width, probe.height).data, probe.width, probe.height);
  }
  const r = cam.judge.update(now, m, sharp);
  if (r.keep) keepFrame(m);
  say("sub", WHY[r.why]);
  $("barFill").style.width = Math.round(r.progress * 100) + "%";
  if (r.done) take(cam.best);
}

function keepFrame(m) {
  snap.width = video.videoWidth; snap.height = video.videoHeight;
  snap.getContext("2d").drawImage(video, 0, 0);
  cam.best = { a: m.a, b: m.b };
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

// 撮ったコマ(snap)から目を切り出して表示し、次の目へ移る。両目がそろったら、カメラを止める
function take({ a, b }) {
  const side = cam.side, r = rawBox(a, b, snap.width, snap.height), out = $("raw" + side);
  out.width = r.w; out.height = r.h;
  out.getContext("2d").drawImage(snap, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  eyes[side] = { width: Math.round(length(a, b)), time: d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + "_" + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) };
  $("info" + side).textContent = "目の横幅: " + eyes[side].width + " 画素";
  $("eye" + side).hidden = false;
  beep();
  const next = ORDER.find((s) => !eyes[s]);
  if (next) {
    Object.assign(cam, { side: next, smooth: null, best: null, waitUntil: performance.now() + NEXT_WAIT_MS });
    cam.judge.reset();
    say("guide", NAME[side] + "を撮りました");
    say("sub", "次は" + NAME[next] + "です");
    $("barFill").style.width = "0";
    return;
  }
  closeCamera();
  $("camera").hidden = true; $("retry").hidden = false;
  $("eyeL").scrollIntoView({ block: "start" });
}

// 保存は、ボタンを押した時だけ。共有の画面が使える端末(iPhone など)では、そこから「写真」に保存できる
function save(side) {
  if (!eyes[side]) return;
  $("raw" + side).toBlob(async (blob) => {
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

for (const side of ORDER) $("save" + side).addEventListener("click", () => save(side));
$("now").addEventListener("click", () => {
  if (!cam.stream || performance.now() < cam.waitUntil) return;
  if (!cam.last) { say("sub", "顔が見つからない時は撮れません。顔の全体が映る所まで離してください"); return; }
  keepFrame(cam.last);
  take(cam.best);
});
$("retry").addEventListener("click", () => {
  for (const side of ORDER) { eyes[side] = null; $("eye" + side).hidden = true; }
  openCamera();
  scrollTo(0, 0);
});
// 画面を離れたらカメラを止め、戻ったら続きから
document.addEventListener("visibilitychange", () => {
  if (document.hidden) closeCamera();
  else if (ORDER.some((s) => !eyes[s])) openCamera();
});
$("version").textContent = "版: " + VERSION;
window.__eye = () => ({ camera: !!cam.stream, side: cam.side, eyes: Object.fromEntries(Object.entries(eyes).map(([k, v]) => [k, v && v.width])) });
openCamera();
