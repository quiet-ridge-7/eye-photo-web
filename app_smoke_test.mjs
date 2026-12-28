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
let ng = 0;
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) ng++; };

const server = http.createServer((req, res) => {
  const name = new URL(req.url, "http://x").pathname, file = path.join(ROOT, name === "/" ? "index.html" : name);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" }); res.end(fs.readFileSync(file));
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
    window.__scene = { open: 0.3, w: 220, noface: false, shake: false }; window.__tracks = [];
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (window.__deny || location.search.includes("deny")) throw Object.assign(new Error("deny"), { name: "NotAllowedError" });
      window.__asked = c.video;
      const k = document.createElement("canvas"); k.width = 1440; k.height = 1920; const g = k.getContext("2d");
      const draw = () => { const z = window.__scene.zoom || 1; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "rgb(200,160,135)"; g.fillRect(0, 0, 1440, 1920); g.setTransform(z, 0, 0, z, 940 * (1 - z), 800 * (1 - z));
        for (const [dx, dy, r, c] of [[-95, 35, 16, "#5a3b30"], [70, 55, 11, "#7a5040"], [-40, -75, 9, "#402820"], [105, -30, 14, "#8a6050"], [20, 80, 8, "#503028"]]) for (const x of [500, 940]) { g.fillStyle = c; g.beginPath(); g.arc(x + dx, 800 + dy, r, 0, 7); g.fill(); }
        for (const [x, color] of [[500, "#0000ff"], [940, "#ff0000"]]) { g.fillStyle = color; g.beginPath(); g.arc(x, 800, 40, 0, 7); g.fill(); g.fillStyle = "#000"; for (let i = -100; i <= 100; i += 8) g.fillRect(x + i, 790 - 50, 3, 14); } };
      draw(); setInterval(draw, 40); const s = k.captureStream(25); window.__tracks.push(...s.getTracks()); return s; };
    if (location.search.includes("fake")) window.__FACE_FAKE__ = { detect(image) {
      const s = window.__scene; window.__detected = [image.width, image.height];
      if (s.noface) return { faceLandmarks: [] };
      const list = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.6 }));
      const eye = (e, x) => { const at = (px, py) => ({ x: px / 3024, y: py / 4032 }); list[e.a] = at(x - 300, 1700); list[e.b] = at(x + 300, 1700); list[e.up] = at(x, 1700 - s.open * 300); list[e.lo] = at(x, 1700 + s.open * 300); };
      eye({ a: 33, b: 133, up: 159, lo: 145 }, 1000); eye({ a: 362, b: 263, up: 386, lo: 374 }, 2000);
      return { faceLandmarks: [list] }; },
    detectForVideo(v, t) {
      const s = window.__scene; if (s.noface) return { faceLandmarks: [] };
      const list = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.6 })), dx = s.shake ? (Math.floor(t / 150) % 2) * 60 : 0;
      const eye = (e, x) => { const at = (px, py) => ({ x: (px + dx) / 1440, y: py / 1920 }); list[e.a] = at(x - s.w / 2, 800); list[e.b] = at(x + s.w / 2, 800); list[e.up] = at(x, 800 - s.open * s.w / 2); list[e.lo] = at(x, 800 + s.open * s.w / 2); };
      eye({ a: 33, b: 133, up: 159, lo: 145 }, 500); eye({ a: 362, b: 263, up: 386, lo: 374 }, 940);
      return { faceLandmarks: [list] }; } };
  ` });
  const open = async (query) => { await send("Page.navigate", { url: "http://" + host + "/" + query }); await sleep(900); };
  const st = () => ev("window.__eye()");
  const text = (idName) => ev(`document.getElementById("${idName}").textContent`);
  const click = (idName) => ev(`document.getElementById("${idName}").click(); true`);
  const scene = (o) => ev(`Object.assign(window.__scene, ${JSON.stringify(o)}); true`);
  const until = async (expression, ms = 12000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expression)) return true; await sleep(100); } return false; };
  const colors = () => ev(`(() => { const c = document.getElementById("zoom"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let red = 0, blue = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i + 1] < 70 && d[i + 2] < 70) red++; if (d[i + 2] > 200 && d[i] < 70 && d[i + 1] < 70) blue++; } return { red, blue }; })()`);
  const shot = async (file) => { if (process.env.SHOT) fs.writeFileSync(path.join(process.env.SHOT, file), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64")); };

  // 開く前に、顔のない場面にしておく
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "if (location.search.includes('fake')) window.__scene.noface = true;" });
  await open("?fake=1");
  const photoIn = () => ev(`new Promise((done) => { const c = document.createElement("canvas"); c.width = 3024; c.height = 4032; const g = c.getContext("2d");
    g.fillStyle = "rgb(200,160,135)"; g.fillRect(0, 0, 3024, 4032);
    for (const [x, color] of [[1000, "#0000ff"], [2000, "#ff0000"]]) { g.fillStyle = color; g.beginPath(); g.arc(x, 1700, 100, 0, 7); g.fill(); }
    c.toBlob((b) => { const dt = new DataTransfer(); dt.items.add(new File([b], "p.jpg", { type: "image/jpeg" })); const i = document.getElementById("file"); i.files = dt.files; i.dispatchEvent(new Event("change")); setTimeout(done, 1200); }, "image/jpeg", 0.95); })`);
  const middle = (idName) => ev(`(() => { const c = document.getElementById("${idName}"), d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data; return { w: c.width, rgb: [d[0], d[1], d[2]] }; })()`);
  const isRed = (p) => p.rgb[0] > 200 && p.rgb[2] < 90, isBlue = (p) => p.rgb[2] > 200 && p.rgb[0] < 90;
  const tap = (p) => ev(`(() => { const c = document.getElementById("photo"), r = c.getBoundingClientRect(), v = window.__eye().view; c.dispatchEvent(new MouseEvent("click", { clientX: r.left + ((${p.x} - v.x) / v.w) * r.width, clientY: r.top + ((${p.y} - v.y) / v.h) * r.height, bubbles: true })); return true; })()`);

  await sleep(600);
  check("H1 開くと高画質の形: 「左目を大きく開けてください」と「左目を撮る」。映像のカメラは始まらない", (await st()).mode === "still" && !(await st()).camera && (await ev("window.__asked === undefined")) && (await text("guide")) === "左目を大きく開けてください" && (await text("shootText")) === "左目を撮る", JSON.stringify(await st()));
  check("H2 撮るボタンは、内側カメラの撮影画面を開く指定", await ev(`document.getElementById("file").getAttribute("capture") === "user"`));
  await ev(`window.__scene.noface = false; true`);
  await shot("eye_still.png");
  await photoIn();
  const h1 = await middle("rawL");
  check("H3 撮った写真から左目を自動で切り出す(写真の画素のまま)", isRed(h1) && Math.abs(h1.w - 840) <= 4 && Math.abs((await st()).eyes.L - 600) <= 3, JSON.stringify([h1, await st()]));
  check("H4 顔を探す時は縮める(切り出しは元の写真から)", JSON.stringify(await ev("window.__detected")) === "[1440,1920]", JSON.stringify(await ev("window.__detected")));
  check("H5 次は右目: 案内とボタンが右目になる", (await text("guide")) === "右目を大きく開けてください" && (await text("shootText")) === "右目を撮る");
  await click("otherL"); await sleep(200);
  const swapped = await middle("rawL"); await click("otherL"); await sleep(200);
  check("H6 「反対の目にする」で、同じ写真の反対の目に替わり、もう一度で戻る", isBlue(swapped) && isRed(await middle("rawL")), JSON.stringify(swapped));
  await ev(`window.__scene.open = 0.05; true`); await photoIn();
  check("H7 右目も出て、撮り終わる。閉じ気味なら知らせる", isBlue(await middle("rawR")) && /閉じ気味/.test(await text("infoR")) && (await text("guide")) === "撮れました" && await ev(`document.getElementById("still").hidden && !document.getElementById("retry").hidden`), await text("infoR"));
  await ev(`window.__scene.open = 0.3; window.__scene.noface = true; true`);
  await click("retry"); await sleep(200);
  check("H8 「撮り直す」で左目から", (await st()).eyes.L === null && (await text("shootText")) === "左目を撮る");
  await photoIn();
  check("H9 顔が見つからない写真は、指で指定する画面になる", await ev(`!document.getElementById("picker").hidden`) && /黒目/.test(await text("sub")), await text("sub"));
  await tap({ x: 2000, y: 1700 }); await sleep(150); await tap({ x: 1700, y: 1700 }); await tap({ x: 2300, y: 1700 }); await sleep(300);
  check("H10 指定すると左目が出て、次は右目", isRed(await middle("rawL")) && Math.abs((await st()).eyes.L - 600) <= 8 && (await text("shootText")) === "右目を撮る", JSON.stringify(await st()));
  await click("retry");
  await ev(`window.__scene.noface = true; true`);
  await click("toVideo");
  check("T1 「映像で自動撮影に切り替える」で、内側カメラが始まり、左目から撮る", await until(`window.__eye().camera`) && (await st()).side === "L" && (await ev("window.__asked.facingMode")) === "user", JSON.stringify(await st()));
  await sleep(1500);
  check("T2 「左目を大きく開けてください」と出る", (await text("guide")) === "左目を大きく開けてください", await text("guide"));
  check("T3 左右を選ぶボタンと、引き延ばしのつまみはない", await ev(`!document.querySelector("#shootL, #shootR, #wideL, #stretch")`));
  check("T4 顔がない時は撮らず、案内する", /顔が見つかりません/.test(await text("sub")) && (await st()).eyes.L === null, await text("sub"));
  await click("now"); await sleep(200);
  check("T5 顔がない時は「今すぐ撮る」でも撮らない", /撮れません/.test(await text("sub")) || (await st()).eyes.L === null);
  await scene({ noface: false, w: 110 }); await sleep(1800);
  check("T6 目が小さい時は「近づけて」", /近づけて/.test(await text("sub")) && (await st()).eyes.L === null, await text("sub"));
  await scene({ w: 220, open: 0.05 }); await sleep(1800);
  check("T7 目を閉じている時は「もっと大きく開けて」", /大きく開けて/.test(await text("sub")) && (await st()).eyes.L === null, await text("sub"));
  await scene({ open: 0.3, shake: true }); await sleep(2200);
  check("T8 動いている時は撮らない", (await st()).eyes.L === null, await text("sub"));
  const left = await colors();
  check("T9 拡大して見せるのは、左目(赤)だけ", left.red > 3000 && left.blue === 0, JSON.stringify(left));
  await ev(`scrollTo(0, 0); true`); await shot("eye_camera.png");
  await scene({ shake: false });
  check("T10 条件がそろうと、左目が自動で撮れる", await until(`!!window.__eye().eyes.L`, 8000));
  await sleep(300);
  check("T11 続けて右目に移る(カメラは動いたまま、すぐには撮らない)", (await st()).camera && (await st()).side === "R" && (await st()).eyes.R === null && /左目を撮りました/.test(await text("guide")) && /次は右目/.test(await text("sub")), (await text("guide")) + " / " + (await text("sub")));
  await sleep(500);
  const right = await colors();
  check("T12 次に拡大して見せるのは、右目(青)だけ", right.blue > 3000 && right.red === 0, JSON.stringify(right));
  check("T13 右目も自動で撮れて、カメラが止まる", await until(`!!window.__eye().eyes.R && !window.__eye().camera`, 8000) && await ev(`window.__tracks.every((t) => t.readyState === "ended") && document.getElementById("camera").hidden && !document.getElementById("retry").hidden`), JSON.stringify(await st()));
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
  await click("now"); await sleep(300);
  check("T18 「今すぐ撮る」は、条件がそろわなくても撮る", Math.abs((await st()).eyes.L - 220) <= 2 && (await st()).side === "R", JSON.stringify(await st()));

  // 近づける: はじめに顔の点で目を見つけた後、顔の点が出なくなり、絵(左目のまわり)が大きくなっていく
  await scene({ noface: false, open: 0.3, zoom: 1 });
  await click("retry"); await until(`window.__eye().camera`); await sleep(500);
  await scene({ noface: true });
  await ev(`new Promise((done) => { let z = 1; const id = setInterval(() => { z = Math.min(1.5, z + 0.015); window.__scene.zoom = z; if (z >= 1.5) { clearInterval(id); done(); } }, 100); })`);
  const following = await text("sub");
  const tracked = await until(`!!window.__eye().eyes.L`, 9000);
  const grown = await st(), center = await ev(`(() => { const c = document.getElementById("rawL"), d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data; return [d[0], d[1], d[2]]; })()`);
  check("T24 顔が見つからなくなっても目を追い、近づいて大きくなった分(約 1.5 倍)で撮れる", tracked && Math.abs(grown.eyes.L - 330) <= 35 && center[0] > 200 && center[2] < 90, JSON.stringify([grown.eyes, center, following, await text("sub")]));
  check("T25 追っている間は「目を追っています」と出る", /目を追っています/.test(following), following);
  check("T26 何コマかを重ねて撮る", /[2-9]|1[0-6]/.test(((await text("infoL")).match(/(\d+) コマを重ねて/) || [])[1] || ""), await text("infoL"));
  await scene({ zoom: 1, noface: false });
  await click("toStill"); await sleep(300);
  check("T23 「高画質で撮るに戻る」で、カメラが止まる", !(await st()).camera && (await st()).mode === "still" && await ev(`window.__tracks.every((t) => t.readyState === "ended")`));
  await open("?fake=1&deny=1");
  await click("toVideo"); await sleep(600);
  check("T19 カメラが許可されない時は、知らせる", /許可されていません/.test(await text("sub")), await text("sub"));

  // 本物の顔の部品が読み込めて動くか(映像に顔はない)
  await open("");
  await ev(`window.__scene.noface = true; true`);
  await ev(`new Promise((done) => { const c = document.createElement("canvas"); c.width = 900; c.height = 1200; c.getContext("2d").fillRect(0, 0, 450, 600); c.toBlob((b) => { const dt = new DataTransfer(); dt.items.add(new File([b], "p.jpg", { type: "image/jpeg" })); const i = document.getElementById("file"); i.files = dt.files; i.dispatchEvent(new Event("change")); done(); }, "image/jpeg"); })`);
  check("H11 本物の顔の部品(写真用)が動き、顔のない写真は指定の画面になる", await until(`!document.getElementById("picker").hidden`, 30000), await text("sub"));
  await open("");
  await click("toVideo");
  const real3 = await until(`/顔が見つかりません/.test(document.getElementById("sub").textContent)`, 30000);
  check("T20 本物の顔の部品が読み込めて、映像を調べる", real3, (await text("guide")) + " / " + (await text("sub")));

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
