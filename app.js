// app.js — 内側カメラで、左目、右目の順に自動で撮り、目の所を切り出して表示する
import { FOLLOW, windowSize, search, crop, blend } from "./follow.mjs";
import { createJudge, measure, sharpness, better, EYE, JUDGE } from "./capture.mjs";
import { createIris, calibrate, correct } from "./iris.mjs";
import { STACK, stack } from "./stack.mjs";

export const VERSION = "P23";
const $ = (id) => document.getElementById(id);
const video = $("video"), zoom = $("zoom"), zctx = zoom.getContext("2d"), inset = $("inset"), ictx = inset.getContext("2d");
const probe = document.createElement("canvas"), pctx = probe.getContext("2d", { willReadFrequently: true });   // くっきりさを調べる小さな板
const look = document.createElement("canvas"), lctx = look.getContext("2d", { willReadFrequently: true });   // 目を追う時の小さな板
look.width = windowSize().w; look.height = windowSize().h;
lctx.imageSmoothingQuality = "high";   // 細かい模様(まつ毛)が、縮めた時に別の模様に化けないように
probe.width = 240; probe.height = Math.round(240 * JUDGE.ratio);
// 大きな映像を毎コマそのまま読むと重いので、いったん小さい板(読み出さない板)に写してから読む
const small = document.createElement("canvas"), sctx = small.getContext("2d");   // 全体を縮めた絵(顔を探す、目を追う、目のモデル、右上の小さな絵)
// 映像の画素が要る所(拡大表示、くっきりさ、切り出し)は、目の周りを1回だけ写し取って、それを使う
const near = document.createElement("canvas"), nctx = near.getContext("2d");
let copy = null;   // 今のコマの写し: 映像の中の位置(x, y)と、どのコマか(at)
function area(x, y, w, h, room = 1.2) {   // 映像の (x, y, w, h) を読むための [絵, その中の x, その中の y]
  if (!(copy && copy.at === cam.at && x >= copy.x && y >= copy.y && x + w <= copy.x + copy.w && y + h <= copy.y + copy.h)) {
    const t0 = performance.now();
    const cw = Math.ceil((w * room + 2) / 16) * 16, ch = Math.ceil((h * room + 2) / 16) * 16;   // room: どのくらい広めに写すか
    if (near.width < cw || near.width > cw * 3 || near.height < ch || near.height > ch * 3) { near.width = Math.ceil(cw * 1.1); near.height = Math.ceil(ch * 1.1); }
    copy = { x: Math.floor(x + w / 2 - cw / 2), y: Math.floor(y + h / 2 - ch / 2), w: cw, h: ch, at: cam.at };
    nctx.clearRect(0, 0, near.width, near.height);
    nctx.drawImage(video, copy.x, copy.y, cw, ch, 0, 0, cw, ch);
    if (TIMING) { settle(near); const took = performance.now() - t0; clock.sum["写し"] = (clock.sum["写し"] || 0) + took; clock.at += took; }
  }
  return [near, x - copy.x, y - copy.y];
}
// 近い時(目を追う間)は、全体を縮めず、目の周りの写しから同じ細かさの絵を作る
const part = document.createElement("canvas"), partctx = part.getContext("2d");
let picture = null;   // 目を追う処理と目のモデルが読む絵: { image, 映像の中の x, y, w, h }
function takeAroundEye() {
  const f = cam.follow, side = f.width * TRACK_BOX;
  area(f.x - side / 2, f.y - side / 2, side, side, 1);
}
function shrunkNear(vw) {
  const k = small.width / vw, w = Math.max(1, Math.round(copy.w * k)), h = Math.max(1, Math.round(copy.h * k));
  if (part.width !== w || part.height !== h) { part.width = w; part.height = h; }
  partctx.clearRect(0, 0, w, h);
  partctx.drawImage(near, 0, 0, copy.w, copy.h, 0, 0, w, h);
  return { image: part, x: copy.x, y: copy.y, w: copy.w, h: copy.h };
}
const probeMid = document.createElement("canvas"), pmctx = probeMid.getContext("2d");
const lookMid = document.createElement("canvas"), lmctx = lookMid.getContext("2d");
probeMid.width = probe.width; probeMid.height = probe.height;
lookMid.width = look.width; lookMid.height = look.height;
lmctx.imageSmoothingQuality = "high";

// 処理時間の内訳: アドレスの後ろに ?time=1 を付けた時だけ、測って表示する
const TIMING = new URLSearchParams(location.search).has("time");
const STEPS = ["縮小", "顔を探す", "見本", "追う", "目モデル", "写し", "表示", "くっきり", "切り出し"];
const clock = { at: 0, sum: {}, frames: 0, tracked: 0, total: 0, since: 0, presented: 0 };
const lap = (name) => { if (!TIMING) return; const t = performance.now(); clock.sum[name] = (clock.sum[name] || 0) + t - clock.at; clock.at = t; };
const dot = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
// 描き終わるまで待つ(待たないと、かかった時間が後の処理の分に数えられる)
const settle = (canvas) => { if (!TIMING) return; dot.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1); dot.getImageData(0, 0, 1, 1); };
// 1秒ごとに、1コマあたりの平均を出す
function report(took) {
  clock.frames++; clock.total += took;
  if (cam.last?.tracked) clock.tracked++;
  const now = performance.now(), span = now - clock.since;
  if (span < 1000) return;
  if (clock.since && span < 3000) {
    const per = (v) => Math.round(v / clock.frames), known = STEPS.reduce((t, k) => t + (clock.sum[k] || 0), 0);
    $("times").hidden = false;
    $("times").textContent = "1コマの内訳(ミリ秒): " + STEPS.map((k) => k + " " + per(clock.sum[k] || 0)).join(" / ") + " / その他 " + per(Math.max(0, clock.total - known)) + " / 合計 " + per(clock.total)
      + "\n処理 " + Math.round((clock.frames * 1000) / span) + " コマ/秒(うち目を追う " + Math.round((clock.tracked * 1000) / span) + ") / カメラ " + (cam.shown ? Math.round((Math.max(0, cam.presented - clock.presented) * 1000) / span) + " コマ/秒" : "不明")
      + " / 目の周りの写し " + (copy ? copy.w + " × " + copy.h : "なし");
  }
  Object.assign(clock, { sum: {}, frames: 0, tracked: 0, total: 0, since: now, presented: cam.presented });
}

const ORDER = ["L", "R"], NAME = { L: "左目", R: "右目" }, FILE = { L: "left", R: "right" };
const STALL_MS = 2500;       // 映像がこの時間進まなければ、自分で再生し直す(だめならカメラを開き直す)
const IDLE_OFF_MS = 90000;   // 撮り終わった後、撮り直しに備えてカメラを動かしておく時間
const ANALYZE_MAX = 640;     // 顔を調べる絵の、長い辺(保存する画像は、映像の画素のまま)
const FACE_RETRY_MS = 500;   // 顔を見失って目を追っている間は、顔を探すのをこの間隔にする
const TRACK_MS = 100;        // 目を追う間(近い時)は、調べるのをこの間隔にする(毎秒10回)
const TRACK_BOX = 2.5;       // 目を追う間に写し取る四角の一辺(目の横幅の何倍か。目を探す範囲と、目のモデルに入れる範囲が入る)
const TEMPLATE_MS = 150;     // 追うための見本を作り直す間隔
const CALIB_MS = 1000;       // 顔が映っている間に、目のモデルと比べる間隔
const CALIB_OPEN = 0.2;      // この開き具合以上の時だけ比べる(閉じた目で比べると、ずれる)
const BURST_MS = 500;        // 「今すぐ撮る」で、コマを選ぶ時間
const NEXT_WAIT_MS = 1800;   // 左目を撮った後、右目を撮り始めるまでの間
const WHY = {
  noface: "顔が見つかりません。顔の全体が映る所から、ゆっくり近づけてください",
  out: "目が端にかかっています。画面の真ん中に寄せてください",
  small: "もう少し近づけてください",
  away: "撮れました",
  closed: "目を大きく開けてください",
  nocontour: "近すぎて目の輪郭が取れません。少し離すか、「今すぐ撮る」を押してください",
  moving: "そのまま、動かさないでください",
  blur: "ピントが合っていません。少し離して止まってください",
  hold: "撮れています。ピントが合う一番近い所まで、ゆっくり近づけて止まってください",
};
const cam = { session: 0, side: "L", stream: null, model: null, judge: createJudge(), smooth: null, last: null, follow: null, best: null, grabbing: null, pool: [], ticks: [], cost: 0, built: 0, faceAt: 0, lost: false, trackAt: 0, smallAt: -1, frames: 0, shown: 0, seenShown: 0, shownAt: 0, presented: 0, idle: false, offTimer: 0, stalls: 0, busy: false, burst: 0, at: -1, movedAt: 0, waitUntil: 0, audio: null, iris: null, irisError: "", fix: null, fixAt: 0, raw: null };
const eyes = { L: null, R: null };
const nextSide = () => ORDER.find((s) => !eyes[s]) || null;
const say = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };

// ---- カメラ ----
async function getStream() {
  const ask = (width, height) => navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: width }, height: { ideal: height } } });
  // まず大きい映像を頼み、真っ黒や無反応なら、少し小さくする
  try {
    const stream = await ask(4032, 3024);   // できるだけ大きい映像(端末が出せる中で近いものになる)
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
  $("now").disabled = true; clearTimeout(cam.offTimer); cam.idle = false;
  $("sub").classList.remove("warn");
}

function headline() { say("guide", NAME[cam.side] + "を大きく開けてください"); }

// まだ撮っていない目から撮り始める状態にする
function fresh() {
  Object.assign(cam, { side: ORDER.find((s) => !eyes[s]) || "L", smooth: null, last: null, follow: null, best: null, grabbing: null, busy: false, burst: 0, at: -1, waitUntil: 0, fix: null, fixAt: 0, raw: null, faceAt: 0, lost: false, trackAt: 0, smallAt: -1, idle: false });
  copy = null;
  cam.judge.reset();
  $("camera").hidden = false; $("retry").hidden = true; $("barFill").style.width = "0";
}
// 撮り直し: カメラが動いていれば、開き直さずにそのまま使う(開き直すと、iPhone で止まることがある)
function restart() {
  if (!cam.stream || !cam.model || cam.stream.getVideoTracks()[0]?.readyState !== "live") { openCamera(); return; }
  clearTimeout(cam.offTimer);
  fresh();
  cam.movedAt = performance.now();
  video.play().catch(() => {});
  headline(); say("sub", "");
}
async function openCamera() {
  closeCamera();
  const session = cam.session;
  fresh();
  say("guide", "カメラを準備しています"); say("sub", "カメラの許可が出たら「許可」を押してください");
  try {
    const stream = await getStream();
    if (session !== cam.session) { stopTracks(stream); return; }
    cam.stream = stream;
    headline(); say("sub", "");
    // 顔を探す部品の読み込みを待たずに、映像を出す
    cam.movedAt = performance.now();
    const loop = async () => {
      if (session !== cam.session) return;
      const at = cam.at, started = performance.now();
      try { await frameStep(session); } catch (e) { console.warn(e); say("sub", "エラー: " + e.message); }
      if (cam.at !== at) cam.cost += (performance.now() - started - cam.cost) * 0.1;   // 1コマの処理にかかった時間(ならした値)
      if (TIMING && cam.at !== at) report(performance.now() - started);
      requestAnimationFrame(loop);
    };
    watchFrames(session);
    loop();
    if (!cam.model) { cam.model = window.__FACE_FAKE__ || (await (await import("./face_setup.mjs")).createFaceLandmarker()); cam.built++; }
    if (session !== cam.session) return;
    loadIris();   // 待たない。読み込めなくても、近くで自動で撮れないだけ
  } catch (e) {
    console.warn(e);
    if (session !== cam.session) return;
    closeCamera();
    say("guide", "カメラを使えません");
    say("sub", e.name === "NotAllowedError" ? "カメラが許可されていません。アドレス欄の設定で許可して、「撮り直す」を押してください" : "ページを読み込み直してください(" + e.name + ": " + e.message + ")");
    $("retry").hidden = false;
    return;
  }
  $("now").disabled = false;
}

// 目のモデル(近づけて顔が映らない時に、目の輪郭を出す)
function loadIris() {
  if (cam.iris) return;
  const made = window.__FACE_FAKE__ ? Promise.resolve(window.__IRIS_FAKE__ || null) : createIris();
  made.then((iris) => (cam.iris = iris)).catch((e) => { console.warn(e); cam.irisError = e.message; });
}
async function irisMeasure(at, vw, vh) {
  try { return await cam.iris.run(picture.image, at, cam.side, vw, vh, picture); }
  catch (e) { console.warn(e); cam.irisError = e.message; cam.iris = null; return null; }
}

// 同じコマを2回調べない(2回調べると無駄な上、重ねる前後のコマが同じ絵になる)
function watchFrames(session) {
  if (!video.requestVideoFrameCallback) return;
  const tick = (_, info) => { if (session !== cam.session) return; cam.shown++; cam.presented = info?.presentedFrames ?? cam.shown; video.requestVideoFrameCallback(tick); };
  video.requestVideoFrameCallback(tick);
}
// 今のコマの目印。端末が新しいコマを知らせてくれる間はその番号、知らせがない時は映像の時刻
function frameId(now) {
  if (cam.shown !== cam.seenShown) { cam.seenShown = cam.shown; cam.shownAt = now; }
  return cam.shown && now - cam.shownAt < 500 ? "コマ" + cam.shown : video.currentTime;
}

// 映像が進まない時は、表示やボタンを出さずに、自分で直す: 再生し直す → だめならカメラを開き直す(2回まで)
function stalled(now) {
  if (now - cam.movedAt < STALL_MS) return;
  cam.movedAt = now;
  cam.stalls++;
  if (cam.stalls === 1) video.play().catch(() => {});
  else if (cam.stalls <= 3) openCamera();
  else {
    say("sub", "映像が出ない時は、画面を一度タップしてください");
    say("camInfo", "映像: " + video.videoWidth + " × " + video.videoHeight + " 画素 / 状態 " + video.readyState + (video.paused ? "(停止)" : ""));
  }
}

async function frameStep(session) {
  if (cam.idle) return;   // 撮り終わった後は、何もしない
  const now = performance.now();
  if (video.readyState < 2 || !video.videoWidth || video.paused) return stalled(now);
  const id = frameId(now);
  if (id === cam.at) return stalled(now);
  cam.at = id; cam.movedAt = now; cam.stalls = 0;
  cam.ticks.push(now);
  cam.frames++;
  clock.at = performance.now();
  while (cam.ticks[0] < now - 1000) cam.ticks.shift();
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!cam.model) {
    drawZoom(null, vw, vh);
    say("sub", "顔を探す部品を読み込んでいます…");
    say("camInfo", "映像: " + vw + " × " + vh + " 画素");
    return;
  }
  // 良いコマが見つかった直後は、他の処理を止めて、続けて届くコマを切り出すだけにする(間隔が短いほど、きれいに重なる)
  if (cam.grabbing) {
    const g = cam.grabbing;
    follow_on(grab({ ...g.m, open: null }, null));   // 開き具合は調べていない
    drawZoom(g.m, vw, vh);
    lap("切り出し");
    if (--g.left > 0) return;
    cam.grabbing = null;
    if (g.done) capture();
    return;
  }
  // 顔を見失って目を追っている間は、顔を探すのは時々にする(見つからない顔を毎回探すと重い)
  const following = cam.lost && cam.follow && now - cam.follow.seen < FOLLOW.keepMs;
  const search_face = !following || now - cam.faceAt >= FACE_RETRY_MS;
  if (following) {
    if (now - cam.trackAt < TRACK_MS) { drawZoom(cam.last, vw, vh); lap("表示"); return; }   // このコマは表示だけ
    cam.trackAt = now;
  }
  let lm = null;
  if (search_face) {   // 全体を縮めるのは、顔を探すコマだけ
    const shrink = Math.min(1, ANALYZE_MAX / Math.max(vw, vh)), sw = Math.round(vw * shrink), sh = Math.round(vh * shrink);
    if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
    sctx.drawImage(video, 0, 0, sw, sh);
    cam.smallAt = cam.at;
    picture = { image: small, x: 0, y: 0, w: vw, h: vh };
    settle(small);
    lap("縮小");
    cam.faceAt = now;
    lm = cam.model.detectForVideo(small, now)?.faceLandmarks?.[0];   // 点は割合で返るので、映像の大きさに直せる
    cam.lost = !lm;
    lap("顔を探す");
  }
  if (following) {
    takeAroundEye();
    if (!search_face) picture = shrunkNear(vw);
    lap("写し");
  }
  let m = lm ? measure(lm, cam.side, vw, vh) : null;
  if (m) {
    remember(m, now);
    lap("見本");
    if (cam.iris && m.inside && m.open >= CALIB_OPEN && now - cam.fixAt > CALIB_MS) {
      cam.fixAt = now;
      const angle = cam.follow.angle, raw = await irisMeasure({ x: m.center.x, y: m.center.y, width: m.width, angle }, vw, vh);
      lap("目モデル");
      if (session !== cam.session) return;
      if (raw) { cam.fix = calibrate(m, raw, angle, cam.fix); cam.raw = raw.open; }
    }
  } else if (cam.follow && now - cam.follow.seen < FOLLOW.keepMs) {
    m = followStep(vw, vh);   // 顔が全部映らないほど近い時は、目の模様を追う
    lap("追う");
    if (m && cam.iris && cam.fix) {
      m = await withIris(m, vw, vh);
      lap("目モデル");
      if (session !== cam.session) return;
    }
  }
  cam.last = m;
  drawZoom(m, vw, vh);
  lap("表示");
  if (cam.busy) return;   // 重ねている間は、撮らない
  if (now < cam.waitUntil) return;   // 次の目に移る間は、撮らない
  headline();
  let sharp = null;   // null: 調べていない
  // くっきりさは、顔が映らないほど近くて、使えそうなコマだけ調べる(顔が映る時は調べない)
  if (m?.inside && m.tracked && (cam.burst || (m.open !== null && m.open >= JUDGE.open * STACK.open))) {
    const w = m.width * JUDGE.view, h = w * JUDGE.ratio;
    pmctx.clearRect(0, 0, probe.width, probe.height);
    const [image, sx, sy] = area(m.center.x - w / 2, m.center.y - h / 2, w, h);
    pmctx.drawImage(image, sx, sy, w, h, 0, 0, probe.width, probe.height);
    pctx.clearRect(0, 0, probe.width, probe.height); pctx.drawImage(probeMid, 0, 0);
    sharp = sharpness(pctx.getImageData(0, 0, probe.width, probe.height).data, probe.width, probe.height);
  }
  lap("くっきり");
  if (cam.burst) {   // 「今すぐ撮る」を押した後の、短い間で一番いいコマを選ぶ
    if (m?.inside) { const frame = grab(m, sharp); if (better(frame, cam.best)) hold(frame); else follow_on(frame); }
    if (now < cam.burst) return;
    cam.burst = 0;
    if (cam.best) capture(); else say("sub", "目が端にかかっていて撮れません。画面の真ん中に寄せてください");
    return;
  }
  const r = cam.judge.update(now, m, sharp);
  if (r.keep) {   // 一番良いコマが見つかった: 切り出して、次の2コマも取る
    hold(grab(m, sharp));
    cam.grabbing = { m, left: STACK.after, done: r.done };
  }
  lap("切り出し");
  say("sub", (m?.tracked ? "目を追っています。" : "") + WHY[r.why]);
  $("sub").classList.toggle("warn", r.why === "closed");
  say("camInfo", "映像: " + vw + " × " + vh + " 画素 / 毎秒 " + cam.ticks.length + " コマ(処理 " + Math.round(cam.cost) + " ミリ秒)" + (m ? " / 目の横幅: " + Math.round(m.width) + " 画素 / 開き具合(縦÷横): " + (m.open === null ? "測れません" : m.open.toFixed(2) + "(" + JUDGE.open + " 以上で撮ります)") : "") + (cam.irisError ? " / 目のモデル: 使えません(" + cam.irisError + ")" : cam.iris ? (cam.raw === null ? " / 目のモデル: 準備できました" : " / 目のモデル: " + cam.raw.toFixed(2)) : " / 目のモデル: 読み込み中") + (cam.best ? " / 撮れている一番大きい目: " + cam.best.width + " 画素" : ""));
  $("barFill").style.width = Math.round(r.progress * 100) + "%";
  if (r.done && cam.best && !cam.grabbing) capture();
}

// ---- 顔が全部映らなくなった後も、目を追う ----
function lookAt(x, y, width) {
  const unit = (width * JUDGE.view) / FOLLOW.tw, w = unit * look.width, h = unit * look.height;
  lmctx.clearRect(0, 0, look.width, look.height);
  const p = picture, kx = p.image.width / p.w, ky = p.image.height / p.h;   // 追うのに要る細かさは、縮めた絵で足りる
  lmctx.drawImage(p.image, (x - w / 2 - p.x) * kx, (y - h / 2 - p.y) * ky, w * kx, h * ky, 0, 0, look.width, look.height);
  lctx.clearRect(0, 0, look.width, look.height); lctx.drawImage(lookMid, 0, 0);
  const d = lctx.getImageData(0, 0, look.width, look.height).data, g = new Float32Array(look.width * look.height);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
  return g;
}
function remember(m, now) {
  const old = cam.follow, fresh = old && now - old.made < TEMPLATE_MS;
  cam.follow = { x: m.center.x, y: m.center.y, width: m.width, angle: Math.atan2(m.b.y - m.a.y, m.b.x - m.a.x), seen: now, made: fresh ? old.made : now, template: fresh ? old.template : crop(lookAt(m.center.x, m.center.y, m.width), 0, 0) };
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
    open: null, inside: f.x - hw >= 0 && f.x + hw <= vw && f.y - hh >= 0 && f.y + hh <= vh, tracked: true };
}

// 追っている目の輪郭を、目のモデルで出す。もっともらしくない時は使わない(開き具合は「測れません」のまま)
async function withIris(m, vw, vh) {
  const f = cam.follow, raw = await irisMeasure({ x: f.x, y: f.y, width: f.width, angle: f.angle }, vw, vh);
  if (!raw) return m;
  const got = correct(raw, cam.fix, f.angle), grow = got.width / f.width;
  if (!(grow > 0.7 && grow < 1.4) || Math.hypot(got.center.x - f.x, got.center.y - f.y) > 0.35 * f.width) return m;
  cam.raw = raw.open;
  f.seen = performance.now();   // 目のモデルで確かめられている間は、追い続ける
  f.x += (got.center.x - f.x) * 0.3; f.y += (got.center.y - f.y) * 0.3; f.width *= 1 + (grow - 1) * 0.3;
  const center = { x: f.x, y: f.y }, hw = (f.width * JUDGE.view) / 2, hh = hw * JUDGE.ratio;
  return { ...m, a: got.a, b: got.b, outline: got.outline, open: got.open, center, width: f.width, rel: f.width / Math.min(vw, vh),
    inside: f.x - hw >= 0 && f.x + hw <= vw && f.y - hh >= 0 && f.y + hh <= vh };
}

// ---- 撮る ----
// 切り出し用の板は使い回す(毎コマ新しく作ると、iPhone では重くなる)
function spare() {
  const used = new Set((cam.best ? [cam.best, ...cam.best.around] : []).map((f) => f.canvas));
  let c = cam.pool.find((p) => !used.has(p));
  if (!c) cam.pool.push((c = document.createElement("canvas")));
  return c;
}
// 今のコマから、目の所を映像の画素のまま切り出す(位置合わせの分の余白つき)
function grab(m, sharp) {
  const pad = Math.round(m.width * 0.05) + 4, c = spare();
  const w = Math.round(m.width * EYE.width) + pad * 2, h = Math.round(m.width * EYE.height) + pad * 2;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext("2d");
  g.clearRect(0, 0, w, h);
  const [image, sx, sy] = area(Math.round(m.center.x - w / 2), Math.round(m.center.y - h / 2), w, h);
  g.drawImage(image, sx, sy, w, h, 0, 0, w, h);
  return { canvas: c, pad, size: m.width, width: Math.round(m.width), open: m.open, sharp, ms: performance.now() };
}
// このコマを基準にする
function hold(frame) { cam.best = { ...frame, around: [], after: STACK.after }; }
// 基準の直後のコマを足す
function follow_on(frame) { if (cam.best?.after > 0) { cam.best.around.push(frame); cam.best.after--; } }

// 基準のコマに、直後のコマを重ねる。目の大きさが違うコマや、閉じかけたコマは混ぜない
function merge(best) {
  const { canvas, pad } = best, w = canvas.width, h = canvas.height;
  const use = best.around.filter((f) => Math.abs(f.size / best.size - 1) <= STACK.size && (best.open === null || f.open === null || f.open >= best.open * STACK.open));
  const board = document.createElement("canvas"), g = board.getContext("2d", { willReadFrequently: true });
  board.width = w; board.height = h;
  const pixels = (source) => { g.drawImage(canvas, 0, 0); g.drawImage(source, Math.round((w - source.width) / 2), Math.round((h - source.height) / 2)); return g.getImageData(0, 0, w, h).data; };
  const made = stack([canvas, ...use.map((f) => f.canvas)].map(pixels), w, h, 0, { ...STACK, search: Math.max(STACK.search, pad - 2) });
  g.putImageData(new ImageData(made.rgba, w, h), 0, 0);
  const out = document.createElement("canvas");
  out.width = w - pad * 2; out.height = h - pad * 2;
  out.getContext("2d").drawImage(board, pad, pad, out.width, out.height, 0, 0, out.width, out.height);
  return { canvas: out, width: best.width, open: best.open, sharp: best.sharp, used: made.used, gaps: use.map((f) => Math.round(f.ms - best.ms)) };
}

// 取っておいた中で一番いいコマを、直後のコマと重ねて結果にする
function capture() {
  const best = cam.best, side = cam.side, session = cam.session;
  cam.best = null; cam.grabbing = null; cam.burst = 0; cam.busy = true;
  $("sub").classList.remove("warn");
  beep();
  say("sub", "画像を重ねています…");
  setTimeout(() => {   // 表示を先に出してから計算する
    if (session !== cam.session) return;
    const made = merge(best);
    cam.busy = false;
    done(side, made);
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
    zctx.drawImage(cam.smallAt === cam.at ? small : video, (W - vw * k) / 2, (H - vh * k) / 2, vw * k, vh * k);
    inset.hidden = true;
    return;
  }
  const s = cam.smooth, mix = (old, value) => old + (value - old) * 0.35;
  cam.smooth = s ? { x: mix(s.x, m.center.x), y: mix(s.y, m.center.y), width: mix(s.width, m.width) } : { x: m.center.x, y: m.center.y, width: m.width };
  const w = cam.smooth.width * JUDGE.view, h = w * JUDGE.ratio;
  const [image, sx, sy] = area(cam.smooth.x - w / 2, cam.smooth.y - h / 2, w, h);
  zctx.drawImage(image, sx, sy, w, h, 0, 0, W, H);
  // 目の輪郭(拡大の絵の上だけ。保存する画像には描かない)
  if (m.outline) {
    zctx.beginPath();
    m.outline.forEach((p, i) => zctx[i ? "lineTo" : "moveTo"](((p.x - cam.smooth.x + w / 2) / w) * W, ((p.y - cam.smooth.y + h / 2) / h) * H));
    zctx.closePath();
    zctx.strokeStyle = m.open >= JUDGE.open ? "#46d6c4" : "#ffb454"; zctx.lineWidth = 3; zctx.stroke();
  }
  // 右上の小さな全体の絵
  const height = Math.round((inset.width * vh) / vw), k = inset.width / vw;
  if (inset.height !== height) inset.height = height;
  inset.hidden = false;
  ictx.setTransform(-1, 0, 0, 1, inset.width, 0);
  ictx.drawImage(small, 0, 0, inset.width, inset.height);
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

function showEye(side) {
  const eye = eyes[side], out = $("raw" + side);
  out.width = eye.canvas.width; out.height = eye.canvas.height;
  out.getContext("2d").drawImage(eye.canvas, 0, 0);
  const opened = eye.open === null ? "開き具合は測れていません" : "開き具合 " + eye.open.toFixed(2) + (eye.open >= JUDGE.open ? "" : "(基準より小さめです。撮り直せます)");
  $("info" + side).textContent = "目の横幅: " + eye.width + " 画素 / " + opened + " / " + eye.used + " コマを重ねて";
  $("eye" + side).hidden = false;
}

// 1つの目ができた: 表示して、次の目へ
function done(side, made) {
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  eyes[side] = { ...made, time: d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + "_" + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) };
  showEye(side);
  const next = nextSide();
  if (next) {
    Object.assign(cam, { side: next, smooth: null, follow: null, best: null, grabbing: null, fix: null, raw: null, waitUntil: performance.now() + NEXT_WAIT_MS });
    cam.judge.reset();
    say("guide", NAME[side] + "を撮りました");
    say("sub", "次は" + NAME[next] + "です。一度離して、顔の全体を映してから近づけてください");
    $("barFill").style.width = "0";
    return;
  }
  cam.idle = true;
  cam.offTimer = setTimeout(() => { if (cam.idle) closeCamera(); }, Number(window.__IDLE_MS) || IDLE_OFF_MS);
  $("camera").hidden = true; $("retry").hidden = false;
  say("guide", "撮れました"); say("sub", "");
  $("eyeL").scrollIntoView({ block: "start" });
}

// 保存は、ボタンを押した時だけ。共有の画面が使える端末(iPhone など)では、そこから「写真」に保存できる
function save(side) {
  if (!eyes[side]) return;
  eyes[side].canvas.toBlob(async (blob) => {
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
// 端末がタップを求める時(省電力の iPhone など)のため、どこをタップしても再生を試す
document.addEventListener("pointerdown", () => { if (cam.stream && video.paused) video.play().catch(() => {}); });
$("now").addEventListener("click", () => {
  if (!cam.stream || cam.busy || cam.burst || performance.now() < cam.waitUntil) return;
  if (!cam.last) { say("sub", "顔が見つからない時は撮れません。顔の全体が映る所まで離してください"); return; }
  cam.burst = performance.now() + BURST_MS;
  cam.best = null; cam.grabbing = null;   // 押した後のコマから選ぶ
  say("sub", "撮っています…そのまま");
});
$("retry").addEventListener("click", () => {
  for (const side of ORDER) { eyes[side] = null; $("eye" + side).hidden = true; }
  restart();
  scrollTo(0, 0);
});
// 画面を離れたらカメラを止め、戻ったら続きから
document.addEventListener("visibilitychange", () => {
  if (document.hidden) closeCamera();
  else if (nextSide() && !$("camera").hidden) openCamera();
});
$("version").textContent = "版: " + VERSION;
window.__eye = () => ({ gaps: eyes.L?.gaps, frames: cam.frames, built: cam.built, pool: cam.pool.length, camera: !!cam.stream, side: cam.side, iris: !!cam.iris, fix: cam.fix, eyes: Object.fromEntries(Object.entries(eyes).map(([k, v]) => [k, v && v.width])) });
openCamera();
