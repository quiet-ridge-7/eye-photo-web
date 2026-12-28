// 画面の試験(ヘッドレス Edge)。写真は、この試験が作る絵(目の形の代わりの丸と点)。本物の写真は使わない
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
  await send("Page.navigate", { url: "http://" + host + "/" }); await sleep(800);

  check("A1 最初は、写真の欄と結果の欄が出ていない", await ev(`document.getElementById("picker").hidden && document.getElementById("results").hidden`));

  check("A19 ボタンは撮影で、内側カメラを直接開く指定になっている", await ev(`["fileR","fileL"].every((i) => { const e = document.getElementById(i); return e.getAttribute("capture") === "user" && /撮影する/.test(e.parentElement.textContent); })`));

  // 3024×4032 の写真。目の両端は、8度傾けて 600 画素離す(赤い点)。真ん中に、半径 100 の黒い丸(黒目)
  const T = (8 * Math.PI) / 180, mid = { x: 1400, y: 1800 }, L = 600;
  const P = { x: mid.x - 300 * Math.cos(T), y: mid.y - 300 * Math.sin(T) }, Q = { x: mid.x + 300 * Math.cos(T), y: mid.y + 300 * Math.sin(T) };
  const give = (input) => ev(`new Promise((done) => { const c = document.createElement("canvas"); c.width = 3024; c.height = 4032; const g = c.getContext("2d");
    g.fillStyle = "rgb(200,160,135)"; g.fillRect(0, 0, 3024, 4032);
    g.fillStyle = "#101010"; g.beginPath(); g.arc(${mid.x}, ${mid.y}, 100, 0, 7); g.fill();
    g.fillStyle = "#ff0000"; for (const [x, y] of [[${P.x}, ${P.y}], [${Q.x}, ${Q.y}]]) { g.beginPath(); g.arc(x, y, 12, 0, 7); g.fill(); }
    c.toBlob((b) => { const dt = new DataTransfer(); dt.items.add(new File([b], "eye.jpg", { type: "image/jpeg" })); const i = document.getElementById("${input}"); i.files = dt.files; i.dispatchEvent(new Event("change")); setTimeout(done, 900); }, "image/jpeg", 0.95); })`);
  const tap = (p) => ev(`(() => { const c = document.getElementById("photo"), r = c.getBoundingClientRect(), v = window.__eye().view; c.dispatchEvent(new MouseEvent("click", { clientX: r.left + ((${p.x} - v.x) / v.w) * r.width, clientY: r.top + ((${p.y} - v.y) / v.h) * r.height, bubbles: true })); return true; })()`);
  const st = () => ev("window.__eye()");

  await give("fileR");
  let s = await st();
  check("A2 右目の写真を選ぶと、真ん中のタップを求める(全体を表示)", s.side === "R" && s.stage === "center" && s.view.w === 3024, JSON.stringify(s));
  await tap(mid); await sleep(200); s = await st();
  check("A3 真ん中をタップすると、そのまわりが拡大される", s.stage === "corners" && s.view.w === Math.round(3024 * 0.4), JSON.stringify(s));
  await tap(Q); await tap(P); await sleep(400); s = await st();
  check("A4 両端をタップすると、結果が出る(目の横幅は約600画素)", s.stage === "done" && Math.abs(s.eyes.R - 600) <= 8 && await ev(`!document.getElementById("eyeR").hidden && document.getElementById("eyeL").hidden`), JSON.stringify(s));

  const look = (idName) => ev(`(() => { const c = document.getElementById("${idName}"), W = c.width, H = c.height, d = c.getContext("2d").getImageData(0, 0, W, H).data;
    const red = [[0, 0, 0], [0, 0, 0]]; let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
      if (r > 200 && g < 70 && b < 70) { const s = red[x < W / 2 ? 0 : 1]; s[0] += x; s[1] += y; s[2]++; }
      if (r < 60 && g < 60 && b < 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    return { W, H, red: red.map(([x, y, n]) => ({ x: x / n, y: y / n, n })), iw: x1 - x0 + 1, ih: y1 - y0 + 1 }; })()`);
  const raw = await look("rawR"), wide = await look("wideR");
  check("A5 切り出したままは、写真の画素のまま(約 840 × 420)。黒目は丸い", Math.abs(raw.W - 840) <= 12 && Math.abs(raw.H - 420) <= 8 && Math.abs(raw.ih / raw.iw - 1) < 0.06, JSON.stringify(raw));
  check("A6 引き延ばしは 1400 × 1400。傾きが直り、両端は x=200 と 1200 の水平の位置", wide.W === 1400 && wide.H === 1400 && Math.abs(wide.red[0].x - 200) < 15 && Math.abs(wide.red[1].x - 1200) < 15 && Math.abs(wide.red[0].y - 700) < 20 && Math.abs(wide.red[1].y - 700) < 20, JSON.stringify(wide));
  check("A7 黒目は、縦だけ 2 倍", Math.abs(wide.iw - 333) < 15 && Math.abs(wide.ih / wide.iw - 2) < 0.1, JSON.stringify(wide));
  await ev(`(() => { const i = document.getElementById("stretch"); i.value = 4; i.dispatchEvent(new Event("input")); return true; })()`);
  const four = await look("wideR");
  check("A8 つまみを 4 にすると、縦が 4 倍になる", four.H === 2800 && Math.abs(four.ih / four.iw - 4) < 0.2 && (await ev(`document.getElementById("stretchValue").textContent`)) === "4", JSON.stringify(four));
  check("A9 拡大していることを知らせる", /拡大しています/.test(await ev(`document.getElementById("infoR").textContent`)));

  await give("fileL"); await tap(mid); await sleep(100); await tap(P); await tap(Q); await sleep(400);
  check("A10 左目も別に出て、右目の結果は残る", await ev(`!document.getElementById("eyeL").hidden && !document.getElementById("eyeR").hidden && document.getElementById("wideL").height === 2800`), JSON.stringify(await st()));

  await ev(`window.__saved = []; Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }); HTMLAnchorElement.prototype.click = function () { window.__saved.push(this.download); }; true`);
  await ev(`document.getElementById("saveWideR").click(); document.getElementById("saveRawL").click(); true`); await sleep(1500);
  const saved = await ev("window.__saved");
  check("A11 保存ボタンで、右と左の区別がつく名前の PNG になる", saved.length === 2 && saved.some((n) => /^eye_right_wide_\d{8}_\d{6}\.png$/.test(n)) && saved.some((n) => /^eye_left_raw_\d{8}_\d{6}\.png$/.test(n)), JSON.stringify(saved));

  await ev(`document.getElementById("redo").click(); true`); s = await st();
  check("A12 「やり直す」で、真ん中のタップに戻る", s.stage === "center", JSON.stringify(s));
  await tap(mid); await ev(`document.getElementById("whole").click(); true`); s = await st();
  check("A13 「全体で指定する」で、全体に戻る", s.stage === "corners" && s.view.w === 3024, JSON.stringify(s));
  await tap(P); await tap({ x: P.x + 2, y: P.y }); await sleep(200);
  check("A14 2点が近すぎる時は、知らせて、やり直せる", /近すぎます/.test(await ev(`document.getElementById("status").textContent`)) && (await st()).stage === "corners");
  await ev(`(() => { const i = document.getElementById("fileR"), dt = new DataTransfer(); dt.items.add(new File(["x"], "a.jpg", { type: "image/jpeg" })); i.files = dt.files; i.dispatchEvent(new Event("change")); return true; })()`); await sleep(500);
  check("A15 読めないファイルは、知らせる", /読み込めませんでした/.test(await ev(`document.getElementById("status").textContent`)));

  check("A16 スマホの幅で、横にはみ出さない", await ev(`document.documentElement.scrollWidth <= window.innerWidth`));
  if (process.env.SHOT) {
    await ev(`(() => { const i = document.getElementById("stretch"); i.value = 2; i.dispatchEvent(new Event("input")); scrollTo(0, 0); return true; })()`); await sleep(300);
    fs.writeFileSync(path.join(process.env.SHOT, "eye_top.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    await ev(`document.getElementById("eyeR").scrollIntoView(); true`); await sleep(300);
    fs.writeFileSync(path.join(process.env.SHOT, "eye_result.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  }
  // わざと読めないファイルを渡した時の記録は、エラーに数えない
  const real = errors.filter((e) => !/blob:/.test(e));
  check("A17 画面のエラーがない", real.length === 0, real.join(" | "));
  check("A18 外部への通信がない", [...hosts].every((h) => h === host), [...hosts].join(" "));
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
