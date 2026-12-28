// 画面の試験(ヘッドレス Edge)。映像は、この試験が描く絵(右目の所に青い丸、左目の所に赤い丸)。顔の点も作り物。本物の映像は使わない
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const EDGE = process.env.EDGE_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 引数なし: 基本の組だけ(撮る、重ねる、保存)。直した所の組を足す: 近く / 映像 / 本物。all: 全部
const want = process.argv.slice(2), on = (group) => want.includes("all") || want.includes(group);
let ng = 0;
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) ng++; };

let slow = false;   // 顔の部品の読み込みが遅い回線のまね
const server = http.createServer((req, res) => {
  const name = new URL(req.url, "http://x").pathname, file = path.join(ROOT, name === "/" ? "index.html" : name);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  const reply = () => { res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" }); res.end(fs.readFileSync(file)); };
  if (slow && name.endsWith("face_landmarker.task")) setTimeout(reply, 6000); else reply();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const host = "127.0.0.1:" + server.address().port;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "eyephoto_smoke_"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });

try {
  let port = 0, targets = null;
  for (let i = 0; i < 120 && !port; i++) { try { port = Number(fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]); } catch {} if (!port) await sleep(250); }
  for (let i = 0; i < 60 && !targets; i++) { try { targets = await (await fetch("http://127.0.0.1:" + port + "/json")).json(); } catch { await sleep(250); } }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(), errors = [], hosts = new Set();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
    if (d.method === "Network.requestWillBeSent") { const u = new URL(d.params.request.url); if (/^https?:/.test(u.protocol)) hosts.add(u.host); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push(d.params.entry.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(expression.slice(0, 80) + " → " + JSON.stringify(r.result.exceptionDetails.exception?.description)); return r.result.result.value; };
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable"); await send("Log.enable");
  const size = (width, height, mobile) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  await size(390, 844, true);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__scene = { open: 0.3, w: 220, noface: false, shake: false }; window.__tracks = []; window.__reads = 0;
    { const draw = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (source, ...rest) { if (source instanceof HTMLVideoElement) window.__reads++; return draw.call(this, source, ...rest); }; }
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (window.__deny || location.search.includes("deny")) throw Object.assign(new Error("deny"), { name: "NotAllowedError" });
      window.__asked = c.video;
      const k = document.createElement("canvas"); k.width = 1440; k.height = 1920; const g = k.getContext("2d");
      const draw = () => { const z = window.__scene.zoom || 1; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "rgb(200,160,135)"; g.fillRect(0, 0, 1440, 1920); g.setTransform(z, 0, 0, z, 940 * (1 - z), 800 * (1 - z));
        for (const [dx, dy, r, c] of [[-95, 35, 16, "#5a3b30"], [70, 55, 11, "#7a5040"], [-40, -75, 9, "#402820"], [105, -30, 14, "#8a6050"], [20, 80, 8, "#503028"]]) for (const x of [500, 940]) { g.fillStyle = c; g.beginPath(); g.arc(x + dx, 800 + dy, r, 0, 7); g.fill(); }
        for (const [x, color] of [[500, "#0000ff"], [940, "#ff0000"]]) { g.fillStyle = color; g.beginPath(); g.arc(x, 800, 40, 0, 7); g.fill(); g.fillStyle = "#000"; for (let i = -100; i <= 100; i += 8) g.fillRect(x + i, 790 - 50, 3, 14); if (window.__scene.mark) { g.fillStyle = "#00ff00"; g.fillRect(x - 12, 850, 24, 24); } }
        if (window.__scene.noisy) { const d = g.getImageData(740, 680, 400, 240); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - 0.5) * 60; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } g.putImageData(d, 740, 680); } };
      draw(); setInterval(draw, 40); const s = k.captureStream(25); window.__tracks.push(...s.getTracks()); return s; };
    if (location.search.includes("fake")) window.__FACE_FAKE__ = {
    detectForVideo(v, t) {
      window.__detects = (window.__detects || 0) + 1; const s = window.__scene; if (s.boom) throw new Error("boom"); if (s.noface) return { faceLandmarks: [] };
      const list = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.6 })), dx = s.shake ? (Math.floor(t / 150) % 2) * 60 : 0;
      const eye = (ids, x) => ids.forEach((p, i) => { list[p] = { x: (x + dx - (s.w / 2) * Math.cos((i * Math.PI) / 8)) / 1440, y: (800 + (s.open * s.w / 2) * Math.sin((i * Math.PI) / 8)) / 1920 }; });
      eye([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], 500); eye([362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398], 940);
      return { faceLandmarks: [list] }; } };
    // 目のモデルのまね: 左目(赤、拡大の中心)を、顔の点より開き具合を 0.08 高く返す
    if (location.search.includes("iris=1")) window.__IRIS_FAKE__ = { async run(v, at, side, vw, vh) {
      const { fromPoints } = await import("./capture.mjs"), s = window.__scene, z = s.zoom || 1, w = s.w * z, open = s.open + 0.08;
      const points = Array.from({ length: 16 }, (_, i) => ({ x: 940 - (w / 2) * Math.cos((i * Math.PI) / 8), y: 800 + (open * w / 2) * Math.sin((i * Math.PI) / 8) }));
      return fromPoints(points[0], points[8], points, vw, vh); } };
  ` });
  const open = async (query) => { await send("Page.navigate", { url: "http://" + host + "/" + query }); await sleep(900); };
  const st = () => ev("window.__eye()");
  const text = (idName) => ev(`document.getElementById("${idName}").textContent`);
  const click = (idName) => ev(`document.getElementById("${idName}").click(); true`);
  const scene = (o) => ev(`Object.assign(window.__scene, ${JSON.stringify(o)}); true`);
  const until = async (expression, ms = 12000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expression)) return true; await sleep(100); } return false; };
  const lines = () => ev(`(() => { const c = document.getElementById("zoom"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let teal = 0, orange = 0; for (let i = 0; i < d.length; i += 4) { if (Math.abs(d[i] - 70) < 30 && Math.abs(d[i + 1] - 214) < 30 && Math.abs(d[i + 2] - 196) < 30) teal++; if (d[i] > 225 && Math.abs(d[i + 1] - 180) < 14 && Math.abs(d[i + 2] - 84) < 25) orange++; } return { teal, orange }; })()`);
  // 2 秒の間の、1コマあたりの映像の読み出し回数
  const readsPerFrame = async () => { const a = await ev("[window.__reads, window.__eye().frames]"); await sleep(2000); const b = await ev("[window.__reads, window.__eye().frames]"); return (b[0] - a[0]) / Math.max(1, b[1] - a[1]); };
  const colors = () => ev(`(() => { const c = document.getElementById("zoom"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let red = 0, blue = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i + 1] < 70 && d[i + 2] < 70) red++; if (d[i + 2] > 200 && d[i] < 70 && d[i + 1] < 70) blue++; } return { red, blue }; })()`);
  const shot = async (file) => { if (process.env.SHOT) fs.writeFileSync(path.join(process.env.SHOT, file), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64")); };

  // 開く前に、顔のない場面にしておく
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "if (location.search.includes('fake')) window.__scene.noface = true;" });
  await open("?fake=1");
  check("T1 開くと、ボタンを押さずに、内側カメラが始まり、左目から撮る", await until(`window.__eye().camera`) && (await st()).side === "L" && (await ev("window.__asked.facingMode")) === "user", JSON.stringify(await st()));
  await sleep(1500);
  check("T2 「左目を大きく開けてください」と出る", (await text("guide")) === "左目を大きく開けてください", await text("guide"));
  check("T3 左右の撮影ボタン、写真の撮影や読み込みの欄、引き延ばしのつまみはない", await ev(`!document.querySelector("#shootL, #shootR, input, #wideL, #stretch")`));
  check("T4 顔がない時は撮らず、案内する", /顔が見つかりません/.test(await text("sub")) && (await st()).eyes.L === null, await text("sub"));
  await click("now"); await sleep(200);
  check("T5 顔がない時は「今すぐ撮る」でも撮らない", /撮れません/.test(await text("sub")) || (await st()).eyes.L === null);
  await scene({ noface: false, w: 110 }); await sleep(1800);
  check("T6 目が小さい時は「近づけて」", /近づけて/.test(await text("sub")) && (await st()).eyes.L === null, await text("sub"));
  await scene({ w: 220, open: 0.05 }); await sleep(1800);
  check("T7 目を閉じている時は「もっと大きく開けて」", /大きく開けて/.test(await text("sub")) && (await st()).eyes.L === null, await text("sub"));
  await scene({ open: 0.26 }); await sleep(1800);
  const low = await lines();
  check("T27 開き具合が基準に満たないと、「目を大きく開けてください」を目立つ形で出して撮らない", (await text("sub")) === "目を大きく開けてください" && await ev(`document.getElementById("sub").classList.contains("warn")`) && /0\.26/.test(await text("camInfo")) && (await st()).eyes.L === null, (await text("sub")) + " / " + (await text("camInfo")));
  check("T28 目の輪郭を描く(足りない時は橙)", low.orange > 300 && low.teal < 100, JSON.stringify(low));
  await ev(`scrollTo(0, 0); true`); await shot("eye_closed.png");
  await scene({ open: 0.3, shake: true }); await sleep(2200);
  const high = await lines();
  check("T29 足りている時の輪郭は青緑で、警告の形は消える", high.teal > 300 && high.orange < 100 && await ev(`!document.getElementById("sub").classList.contains("warn")`), JSON.stringify(high));
  const reads = await readsPerFrame();
  check("T48 顔が映っている時、大きな映像の読み出しは、1コマで 2 回まで", reads > 0.5 && reads <= 2.1, reads.toFixed(2) + " 回");
  check("T8 動いている時は撮らない", (await st()).eyes.L === null, await text("sub"));
  const left = await colors();
  check("T9 拡大して見せるのは、左目(赤)だけ", left.red > 3000 && left.blue === 0, JSON.stringify(left));
  await ev(`scrollTo(0, 0); true`); await shot("eye_camera.png");
  // 撮るまでの間に、一瞬だけ大きく開ける(その時の絵にだけ緑の印)
  await scene({ shake: false, mark: true }); await sleep(250);
  await scene({ open: 0.4 }); await sleep(250);
  await scene({ open: 0.3 }); await sleep(150);
  await scene({ mark: false });
  check("T10 条件がそろうと、左目が自動で撮れる", await until(`!!window.__eye().eyes.L`, 8000));
  const green = await ev(`(() => { const c = document.getElementById("rawL"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 200 && d[i] < 90 && d[i + 2] < 90) n++; return n; })()`);
  check("T30 残るのは、目が一番大きく開いた時のコマ(平均しない)", green > 300 && /開き具合 0\.40/.test(await text("infoL")), green + " / " + (await text("infoL")));
  const gaps = (await st()).gaps;
  check("T51 重ねるのは、一番良いコマの直後に続けて届いた 2 コマ", gaps?.length === 2 && gaps[0] > 0 && gaps[1] > gaps[0] && gaps[1] < 250, JSON.stringify(gaps));
  await sleep(300);
  check("T11 続けて右目に移る(カメラは動いたまま、すぐには撮らない)", (await st()).camera && (await st()).side === "R" && (await st()).eyes.R === null && /左目を撮りました/.test(await text("guide")) && /次は右目/.test(await text("sub")), (await text("guide")) + " / " + (await text("sub")));
  await sleep(500);
  const right = await colors();
  check("T12 次に拡大して見せるのは、右目(青)だけ", right.blue > 3000 && right.red === 0, JSON.stringify(right));
  check("T13 右目も自動で撮れて、撮り終わりの画面になる(カメラは撮り直しに備えて動いたまま)", await until(`!!window.__eye().eyes.R`, 12000) && await ev(`window.__tracks.every((t) => t.readyState === "live") && document.getElementById("camera").hidden && !document.getElementById("retry").hidden`), JSON.stringify(await st()));
  const got = await ev(`["rawL", "rawR"].map((i) => { const c = document.getElementById(i), d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data; return { w: c.width, h: c.height, rgb: [d[0], d[1], d[2]] }; })`);
  check("T14 撮れた画像は、左が赤、右が青。映像の画素のまま", got[0].rgb[0] > 200 && got[0].rgb[2] < 90 && got[1].rgb[2] > 200 && got[1].rgb[0] < 90 && Math.abs(got[0].w - 308) <= 3 && Math.abs(got[0].h - 176) <= 3, JSON.stringify(got));
  check("T15 スマホの幅で、横にはみ出さない", await ev(`document.documentElement.scrollWidth <= window.innerWidth`));
  await ev(`scrollTo(0, 0); true`); await sleep(300); await shot("eye_result.png");
  await ev(`window.__saved = []; Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }); HTMLAnchorElement.prototype.click = function () { window.__saved.push(this.download); }; true`);
  await click("saveL"); await click("saveR"); await sleep(1500);
  const saved = await ev("window.__saved");
  check("T16 保存ボタンで、左右の区別がつく名前の PNG になる", saved.length === 2 && saved.some((n) => /^eye_left_\d{8}_\d{6}\.png$/.test(n)) && saved.some((n) => /^eye_right_\d{8}_\d{6}\.png$/.test(n)), JSON.stringify(saved));
  await scene({ noface: false, open: 0.05 });
  await click("retry"); await until(`window.__eye().camera`); await sleep(700);
  check("T17 「撮り直す」で、結果を消して左目から", (await st()).side === "L" && (await st()).eyes.L === null && await ev(`document.getElementById("eyeL").hidden`), JSON.stringify(await st()));
  await click("now"); await sleep(1200);
  check("T18 「今すぐ撮る」は、条件がそろわなくても撮る", Math.abs((await st()).eyes.L - 220) <= 2 && (await st()).side === "R", JSON.stringify(await st()));

  if (on("近く")) {
  // 撮り直し: カメラを開き直さない。撮り終わって時間がたつとカメラを止め、その後の撮り直しは開き直す
  await scene({ noface: false, open: 0.3 });
  const tracks = await ev("window.__tracks.length");
  await ev(`window.__IDLE_MS = 1500; true`);
  await click("retry"); await sleep(700);
  check("T45 撮り直しは、カメラを開き直さずに、すぐ左目から(止まった表示は出ない)", (await ev("window.__tracks.length")) === tracks && (await st()).camera && (await st()).side === "L" && !/映像が止まって/.test(await text("sub")) && !(await ev(`!!document.getElementById("play")`)), JSON.stringify(await st()) + " " + (await text("sub")));
  await until(`!!window.__eye().eyes.L && !!window.__eye().eyes.R`, 15000);
  check("T46 撮り終わって時間がたつと、カメラを止める", await until(`!window.__eye().camera && window.__tracks.every((t) => t.readyState === "ended")`, 5000));
  await ev(`window.__IDLE_MS = 0; true`);
  await click("retry"); await until(`window.__eye().camera`); await sleep(500);
  check("T47 止めた後の撮り直しは、カメラを開き直す", (await ev("window.__tracks.length")) === tracks + 1 && (await st()).side === "L");

  // 近づける: はじめに顔の点で目を見つけた後、顔の点が出なくなり、絵(左目のまわり)が大きくなっていく
  await scene({ noface: false, open: 0.3, zoom: 1 });
  await click("retry"); await until(`window.__eye().camera`); await sleep(500);
  await scene({ noface: true });
  await ev(`new Promise((done) => { let z = 1; const id = setInterval(() => { z = Math.min(1.5, z + 0.015); window.__scene.zoom = z; if (z >= 1.5) { clearInterval(id); done(); } }, 100); })`);
  const following = await text("sub");
  await sleep(2500);
  check("T24 追っているだけ(輪郭が取れない)の時は、自動では撮らず、案内する", (await st()).eyes.L === null && /輪郭が取れません/.test(await text("sub")), (await text("sub")) + " " + JSON.stringify(await st()));
  check("T25 追っている間は「目を追っています」と出る", /目を追っています/.test(following), following);
  const d0 = await ev("window.__detects"), closeReads = await readsPerFrame(); const tried = (await ev("window.__detects")) - d0;   // 同じ 2 秒で測る(追い続けるのは 10 秒まで)
  check("T44 追っている間は、顔を探すのを 0.5 秒に 1 回にする", tried >= 2 && tried <= 5, "2 秒で " + tried + " 回");
  check("T49 目を追っている時は、全体を縮めるのは時々だけで、読み出しはほぼ 1コマ 1 回", closeReads > 0.3 && closeReads <= 1.25, closeReads.toFixed(2) + " 回");
  await click("now"); await sleep(1500);
  const grown = await st(), center = await ev(`(() => { const c = document.getElementById("rawL"), d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data; return [d[0], d[1], d[2]]; })()`);
  check("T26 「今すぐ撮る」で、近づいて大きくなった分(約 1.5 倍)で撮れる", Math.abs(grown.eyes.L - 330) <= 35 && center[0] > 200 && center[2] < 90 && /測れていません/.test(await text("infoL")), JSON.stringify([grown.eyes, center, await text("infoL")]));
  await scene({ zoom: 1, noface: false });
  }

  if (on("映像")) {
  await open("?fake=1"); await sleep(600);
  await ev(`document.getElementById("video").pause(); true`); await sleep(3600);
  check("T31 映像が止まっても、ボタンや表示を出さずに、自分で再生し直す", await ev(`!document.getElementById("video").paused && !document.getElementById("play")`) && !/映像が止まって|タップ/.test(await text("sub")), (await text("sub")) + " / " + (await text("camInfo")));
  await scene({ boom: true }); await sleep(500);
  const boom = await text("sub");
  await scene({ boom: false }); await sleep(800);
  check("T33 中でエラーが出たら画面に出し、直れば続ける", boom === "エラー: boom" && (await text("sub")) !== boom, boom + " → " + (await text("sub")));

  await open("?fake=1");
  await sleep(2500);
  const plain = await ev(`document.getElementById("times").hidden`);
  await open("?fake=1&time=1");
  await scene({ noface: false, open: 0.2 }); await sleep(3500);
  const times = await text("times"), parts = (times.split("\n")[0].match(/\d+/g) || []).slice(1).map(Number);
  check("T50 ?time=1 の時だけ、処理ごとの時間とコマ数を表示する", plain && /縮小 \d+ .*顔を探す \d+ .*合計 \d+/.test(times) && /カメラ \d+ コマ\/秒/.test(times) && parts.length === 11 && Math.abs(parts.slice(0, 10).reduce((a, b) => a + b, 0) - parts[10]) <= 6, JSON.stringify([plain, times]));
  await scene({ noface: true, open: 0.3 });

  slow = true;
  await open("");
  await sleep(1500);
  const early = await ev(`(() => { const c = document.getElementById("zoom"), d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data; return [d[0], d[1], d[2], d[3]]; })()`);
  check("T34 顔の部品を読み込んでいる間も、映像が出る", early[3] === 255 && early[0] > 150 && /読み込んでいます/.test(await text("sub")), JSON.stringify(early) + " " + (await text("sub")));
  check("T35 読み込みが終わると、顔を探し始める", await until(`/顔が見つかりません/.test(document.getElementById("sub").textContent)`, 30000), await text("sub"));
  slow = false;
  }

  if (on("近く")) {
  // 目のモデルがある時: 近づけて顔が消えても、輪郭を出して自動で撮る
  const approach = () => ev(`new Promise((done) => { let z = 1; const id = setInterval(() => { z = Math.min(1.5, z + 0.015); window.__scene.zoom = z; if (z >= 1.5) { clearInterval(id); done(); } }, 100); })`);
  await open("?fake=1&iris=1");
  await scene({ noface: false, open: 0.3, zoom: 1, shake: true }); await sleep(2000);
  const fixed = await st();
  check("T36 顔が映っている間に、目のモデルとの差を覚える", fixed.iris && fixed.fix && Math.abs(fixed.fix.open + 0.08) < 0.01 && Math.abs(fixed.fix.width - 1) < 0.02 && /目のモデル: 0\.38/.test(await text("camInfo")), JSON.stringify(fixed) + " " + (await text("camInfo")));
  await scene({ noface: true, shake: false, open: 0.1 });
  await approach(); await sleep(2000);
  check("T37 近づいた時に目を閉じていると、撮らずに「目を大きく開けてください」", (await st()).eyes.L === null && /目を大きく開けてください/.test(await text("sub")), (await text("sub")) + " " + (await text("camInfo")));
  await scene({ open: 0.3 });
  const near = await until(`!!window.__eye().eyes.L`, 6000);
  const got2 = await st();
  check("T38 開けると、顔が映らないまま自動で撮れて、大きく(約 1.5 倍)、開き具合も出る", near && Math.abs(got2.eyes.L - 330) <= 35 && /開き具合 0\.3[0-9]/.test(await text("infoL")), JSON.stringify(got2.eyes) + " " + (await text("infoL")) + " / " + (await text("sub")));
  await scene({ zoom: 1, noface: false, open: 0.3 });

  // 遠くで撮れた後に近づけると、大きい方が残る
  await open("?fake=1&iris=1");
  await scene({ noface: false, open: 0.3, zoom: 1, shake: false }); await until(`/一番大きい目/.test(document.getElementById("camInfo").textContent)`, 5000);
  const far = await text("camInfo");
  await scene({ noface: true }); await approach();
  await until(`!!window.__eye().eyes.L`, 9000);
  check("T41 遠くで撮れた後に近づけると、大きく写った方が残る", /一番大きい目: 220 画素/.test(far) && Math.abs((await st()).eyes.L - 330) <= 35, far + " → " + JSON.stringify((await st()).eyes));
  await scene({ zoom: 1, noface: false });
  }

  // ざらついた映像: 前後のコマを重ねると、ざらつきが減る
  await open("?fake=1");
  await scene({ noface: false, open: 0.3, zoom: 1, noisy: true });
  await until(`!!window.__eye().eyes.L`, 12000);
  // 模様のない肌の所の、ばらつき(標準偏差)。1コマでは約 17
  const spread = await ev(`(() => { const c = document.getElementById("rawL"), d = c.getContext("2d").getImageData(8, 8, 32, 22).data; const v = []; for (let i = 0; i < d.length; i += 4) v.push(d[i]); const m = v.reduce((a, b) => a + b) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); })()`);
  const used = Number(((await text("infoL")).match(/(\d+) コマを重ねて/) || [])[1]);
  check("T42 直後の 2 コマを重ねて、ざらつきが減る(切り出し用の板は使い回す)", used === 3 && spread < 14.5 && (await st()).pool <= 5, "重ねた数 " + used + " ばらつき " + spread);
  await scene({ noisy: false });

  if (on("本物")) {
  // 本物の目のモデルが読み込めて動くか(描いた目)
  await open("?fake=1&deny=1");
  const real2 = await ev(`(async () => {
    const { createIris } = await import("./iris.mjs"), iris = await createIris(), rows = [];
    for (const open of [0.08, 0.4]) {
      const c = document.createElement("canvas"); c.width = 1440; c.height = 1920; const g = c.getContext("2d");
      g.fillStyle = "rgb(198,150,125)"; g.fillRect(0, 0, 1440, 1920); g.translate(720, 900); const w = 500, h = open * w;
      const lid = () => { g.beginPath(); g.moveTo(-w / 2, 0); g.bezierCurveTo(-w / 4, -h * 0.72, w / 4, -h * 0.72, w / 2, 0); g.bezierCurveTo(w / 4, h * 0.6, -w / 4, h * 0.6, -w / 2, 0); g.closePath(); };
      lid(); g.fillStyle = "#e8e4e0"; g.fill(); g.save(); g.clip(); g.fillStyle = "#4b3020"; g.beginPath(); g.arc(0, 0, 95, 0, 7); g.fill(); g.restore(); lid(); g.strokeStyle = "#3c231c"; g.lineWidth = 12; g.stroke();
      const m = await iris.run(c, { x: 720, y: 900, width: 500, angle: 0 }, "R", 1440, 1920);
      const half = document.createElement("canvas"); half.width = 720; half.height = 960; half.getContext("2d").drawImage(c, 0, 0, 720, 960);
      const n = await iris.run(half, { x: 720, y: 900, width: 500, angle: 0 }, "R", 1440, 1920);
      // 目の周りだけを切り出して縮めた絵でも、同じ結果
      const box = { x: 20, y: 200, w: 1408, h: 1408 }, q = document.createElement("canvas"); q.width = 704; q.height = 704; q.getContext("2d").drawImage(c, box.x, box.y, box.w, box.h, 0, 0, 704, 704);
      const p = await iris.run(q, { x: 720, y: 900, width: 500, angle: 0 }, "R", 1440, 1920, box);
      const same = (v) => Math.abs(v.open - m.open) < 0.03 && Math.abs(v.width - m.width) < 20 && Math.abs(v.center.x - m.center.x) < 15;
      rows.push({ points: m.outline.length, open: m.open, width: m.width, half: same(n) && same(p) });
    }
    return rows; })()`);
  check("T39 本物の目のモデルが動き、描いた目を開くと開き具合が大きくなる(縮めた絵を渡しても同じ)", real2[0].half && real2[1].half && real2[0].points === 16 && real2[1].open > real2[0].open + 0.08 && real2[1].width > 300 && real2[1].width < 700, JSON.stringify(real2));
  }

  await open("?fake=1&deny=1");
  await sleep(600);
  check("T19 カメラが許可されない時は、知らせて「撮り直す」を出す", /許可されていません/.test(await text("sub")) && await ev(`!document.getElementById("retry").hidden`), await text("sub"));

  if (on("本物")) {
  // 本物の顔の部品が読み込めて動くか(映像に顔はない)
  await open("");
  const real3 = await until(`/顔が見つかりません/.test(document.getElementById("sub").textContent)`, 30000);
  check("T20 本物の顔の部品が読み込めて、映像を調べる", real3, (await text("guide")) + " / " + (await text("sub")));
  await ev(`document.getElementById("retry").click(); true`);
  const again = await until(`window.__eye().built === 1 && /顔が見つかりません/.test(document.getElementById("sub").textContent)`, 30000);
  check("T43 撮り直しても、顔を探す部品はそのまま使い、映像を調べる", again, JSON.stringify(await st()) + " " + (await text("sub")));
  check("T40 本物の目のモデルも読み込まれる", await until(`window.__eye().iris`, 30000), await text("camInfo"));
  }

  const real = errors.filter((e) => !/^(INFO:|[IW]\d{4} )/.test(e));
  check("T21 画面のエラーがない", real.length === 0, real.join(" | "));
  check("T22 外部への通信がない", [...hosts].every((h) => h === host), [...hosts].join(" "));
} catch (e) {
  check("試験が最後まで進む", false, e.message);
} finally {
  try { execSync("taskkill /PID " + edge.pid + " /T /F", { stdio: "ignore" }); } catch {}
  server.closeAllConnections?.(); server.close();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(ng ? "\n失敗: " + ng : "\nすべて OK");
process.exit(ng ? 1 : 0);
