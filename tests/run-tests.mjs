// NoelGreetings 端到端检查：用本机 Chrome 的 DevTools 协议跑真实 WebGL 页面。
// 不依赖 Playwright / Puppeteer，只用 Node 内置的 fetch、WebSocket 与 http。
//
//   node tests/run-tests.mjs
//
// 覆盖：
//   1. 页面无脚本错误，3D 引擎成功启动；全时间线 HDR 缓冲没有 NaN / Inf（着色器回归）；镜头没有被提前解锁
//   2. 开盖 / 落盖时间线边界（2.4 / 3.7 / 10.3 / 12.5s）逐帧连续，无阶跃
//   3. 2.2–13.0s 全程扫描，确认没有隐藏的阶跃
//   4. 盒盖无 easeOutBack 过冲；合盖时姿态与灯光回到原位
//   5. 同一 T 的采样可重复（重播 / 跳过 / 定格结果一致）
//   6. ?t=2.4&pause 的定格画面与运行到 2.4s 的状态一致
//   7. 跳过 / 重播按钮、prefers-reduced-motion 行为
//   8. 手机、平板横竖屏和桌面的祝福布局
//   9. 关键帧截图（入场 / 开盒 / 螺旋 / 绽放 / 星盘 / 成树 / 终场 / 烟花 / 祝福）
//   10. 配色主题：默认直接使用角色色表、?theme=violet 与 ?hue= 的界面与场景配色、选色面板交互与手机布局，
//       紫色 / 自定义色相的全阶段 HDR 缓冲同样无 NaN / Inf
//   11. 起始页：无参数打开先选色再开播，选色不跳转、开启才应用、start=1 跳过起始页、减少动态与调试参数跳过
//   12. 互动烟花：编排阶段与拖动不触发，解锁后点击在指定位置炸开并给出一次性提示
//   13. 每帧耗时统计（写入 tests/artifacts）

import { createServer } from "node:http";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, resolve, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import net from "node:net";

const ROOT = resolve(process.env.NOEL_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const HERE = dirname(fileURLToPath(import.meta.url));
const ARTIFACTS = resolve(process.env.NOEL_ARTIFACTS || resolve(HERE, "artifacts"));
const PROFILE = resolve(HERE, ".chrome-profile");
const SHOTS_ONLY = process.env.NOEL_SHOTS_ONLY === "1";
const SHOTS = [
  [0.7, "entrance-0.70"], [1.05, "entrance-1.05"], [2.35, "open-2.35"], [2.45, "open-2.45"], [2.8, "open-2.80"],
  [3.3, "open-3.30"], [7.2, "spiral-7.20"], [9.85, "scatter-9.85"], [10.29, "close-10.29"], [10.4, "close-10.40"], [10.6, "disc-10.60"],
  [12.49, "close-12.49"], [12.6, "close-12.60"], [13.8, "form-13.80"], [19.7, "final-19.70"], [21.3, "fireworks-21.30"], [26.9, "greeting-26.90"],
];
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ————— 静态文件服务器 ————— */

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
};

function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      let path = decodeURIComponent(url.pathname);
      if (path === "/") path = "/index.html";
      if (path === "/favicon.ico") { res.writeHead(204).end(); return; }
      const file = resolve(ROOT, "." + path);
      if (file !== ROOT && !file.startsWith(ROOT + sep)) { res.writeHead(403).end(); return; }
      const body = await readFile(file);
      res.writeHead(200, {
        "Content-Type": MIME[extname(file).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((ok, bad) => {
    server.once("error", bad);
    server.listen(0, "127.0.0.1", () => ok({ server, port: server.address().port }));
  });
}

async function freePort() {
  const s = net.createServer();
  await new Promise(r => s.listen(0, "127.0.0.1", r));
  const port = s.address().port;
  await new Promise(r => s.close(r));
  return port;
}

/* ————— Chrome / CDP ————— */

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ].filter(Boolean);
  return candidates.find(p => existsSync(p)) || null;
}

async function waitFor(url, timeout = 20000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch (e) { last = e; }
    await sleep(200);
  }
  throw new Error(`等待 ${url} 超时${last ? `：${last.message}` : ""}`);
}

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
  }
  open() {
    return new Promise((ok, bad) => {
      this.ws.onopen = ok;
      this.ws.onerror = () => bad(new Error("CDP WebSocket 连接失败"));
      this.ws.onmessage = ev => {
        const msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data));
        if (msg.id) {
          const p = this.pending.get(msg.id);
          if (!p) return;
          this.pending.delete(msg.id);
          if (msg.error) p.bad(new Error(`${p.method}: ${msg.error.message}`));
          else p.ok(msg.result);
          return;
        }
        if (msg.method === "Runtime.exceptionThrown") {
          this.errors.push("exception: " + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text));
        } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
          this.errors.push("console.error: " + msg.params.args.map(a => a.value ?? a.description ?? "").join(" "));
        } else if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
          this.errors.push("log: " + msg.params.entry.text);
        }
      };
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((ok, bad) => {
      this.pending.set(id, { ok, bad, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function openTarget(cdpPort, url, { media } = {}) {
  const target = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Log.enable");
  // 无头模式下后台标签的 rAF 会被节流；切到前台才能按真实节奏播放
  await cdp.send("Page.bringToFront");
  if (media) await cdp.send("Emulation.setEmulatedMedia", { features: media });
  return { cdp, target };
}

async function evaluate(cdp, expression) {
  const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    throw new Error("页面脚本异常: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  }
  return r.result.value;
}

async function waitBoot(cdp) {
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    if (await evaluate(cdp, "!!(window.__noelBooted && window.__noel)")) return;
    await sleep(200);
  }
  const text = await evaluate(cdp, "document.querySelector('.loading-text')?.textContent || ''");
  throw new Error(`3D 引擎启动超时（loading 文案：${text}）\n页面错误：\n${cdp.errors.join("\n") || "（无捕获）"}`);
}

// 无头浏览器里后台标签的 rAF 会被节流；交互测试统一轮询，不靠固定 sleep 猜时间
async function waitUntil(cdp, expression, timeout = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await evaluate(cdp, expression)) return true;
    await sleep(100);
  }
  return false;
}

// 画面回归：着色器里一个负底数的 pow、一次零向量归一化，会让开了 MSAA 的画面整帧发黑
// （NaN 经多重采样解析扩散成大块黑斑）。逐时刻把场景渲进 HDR 缓冲、读回半精度浮点，
// 统计指数位全 1 的像素（NaN / Inf）。
async function scanHDR(cdp, times) {
  return evaluate(cdp, `(async () => {
    const n = window.__noel;
    if (!n.post) return { skipped: true };   // 改动前的版本没有后期模块（NOEL_ROOT 指向旧目录做前后对比时）
    const { renderer, post, scene, camera } = n, seek = n.seek;
    const rt = post.sceneRT, buf = new Uint16Array(rt.width * rt.height * 4), bad = [];
    for (const t of ${JSON.stringify(times)}) {
      seek(t);
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf);
      let count = 0;
      for (let i = 0; i < buf.length; i++) if (((buf[i] >> 10) & 31) === 31) count++;
      if (count) bad.push([t, count]);
    }
    renderer.setRenderTarget(null);
    seek(0);
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    return { samples: ${JSON.stringify(times)}.length, bad };
  })()`);
}

/* ————— 断言与报告 ————— */

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${detail ? `  ${detail}` : ""}`);
}

const FIELDS = [
  "lidX", "lidY", "lidZ", "lidRX", "lidRY", "lidRZ",
  "light", "bowLight", "innerGlow", "halo", "haloCore", "groundGlow",
  "ring", "ringScale", "beam", "sparks", "giftScale",
];

// 边界邻域（±0.5ms）允许的最大变化：应接近 0；旧版的阶跃会远超这些值
const BOUNDARY_LIMIT = { light: .05, ring: .05, ringScale: .05, bowLight: .02, innerGlow: .02, bloom: .02 };
// 10ms 网格上的最大单步变化：连续曲线允许的最小斜率，远小于任何阶跃
const GRID_LIMIT = { light: .06, ring: .12, ringScale: .12, bloom: .05 };

async function checkLayout(cdp, width, height) {
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
  const result = await evaluate(cdp, `(async () => {
    const { THREE, camera, pool } = window.__noel;
    // 同一终场页面连续旋转，覆盖轨道相机解锁后的 resize。
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    const message = rect("#message"), actions = rect(".actions"), canvas = rect("#scene");
    const inside = r => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    const points = pool.geometry.attributes.position, p = new THREE.Vector3();
    let overlap = 0, clipped = 0;
    for (let i = 0; i < points.count; i++) {
      // 排除树底的地面光尘（含移到地下的粒子）。
      if (points.getY(i) <= .12) continue;
      p.fromBufferAttribute(points, i).applyMatrix4(pool.matrixWorld).project(camera);
      const x = canvas.left + (1 + p.x) * canvas.width / 2;
      const y = canvas.top + (1 - p.y) * canvas.height / 2;
      if (x > message.left && x < message.right && y > message.top && y < message.bottom) overlap++;
      if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1) clipped++;
    }
    const title = rect(".msg-merry"), last = rect(".msg-line:last-child");
    return { overlap, clipped, visible: inside(message) && inside(actions) && last.bottom <= actions.top
      && !!document.querySelector(".msg-line:last-child.on") && rect("#replayButton").width > 0
      && rect(".msg-merry span:last-child").right <= title.right + 1 };
  })()`);
  check(`${width}×${height} 祝福面板避开树冠，文字与控件在屏幕内`,
    !result.overlap && !result.clipped && result.visible, JSON.stringify(result));
}

async function main() {
  if (existsSync(ARTIFACTS)) await rm(ARTIFACTS, { recursive: true, force: true });
  await mkdir(ARTIFACTS, { recursive: true });
  await rm(PROFILE, { recursive: true, force: true });

  const chrome = chromePath();
  if (!chrome) throw new Error("找不到 Chrome / Edge，可用 CHROME_PATH 指定");
  const { server, port: httpPort } = await startServer();
  const cdpPort = await freePort();
  const base = `http://127.0.0.1:${httpPort}/`;
  console.log(`静态服务器 ${base}`);
  console.log(`Chrome: ${chrome}`);

  const HEADFUL = process.env.NOEL_HEADFUL === "1";
  const browser = spawn(chrome, [
    ...(HEADFUL ? [] : ["--headless=new", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"]),
    "--no-sandbox", "--disable-gpu-sandbox", "--remote-allow-origins=*",
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${PROFILE}`,
    "--window-size=1600,900", "--hide-scrollbars", "--mute-audio",
    "--autoplay-policy=no-user-gesture-required",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "about:blank",
  ], { stdio: "ignore" });

  const pages = [];
  try {
    await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);

    /* ————— 1. 主页面 ————— */
    console.log("\n[1] 启动与采样");
    const { cdp } = await openTarget(cdpPort, base + "?debug&pause&t=0");
    pages.push(cdp);
    await waitBoot(cdp);
    await sleep(1200); // 等贴图与首帧 shader 编译
    check("页面启动，无脚本错误", cdp.errors.length === 0, cdp.errors.join(" | "));
    // 预热或其他启动期代码一旦把时间线推过解锁时刻，编排机位就会在开播前被轨道相机接管，整段镜头失效
    const locked = await evaluate(cdp, "window.__noel.locked");
    check("启动后镜头编排仍在掌控中（未被提前解锁）", locked === true, locked === undefined ? "该版本没有 locked 探针" : "");

    if (SHOTS_ONLY) {
      console.log("\n[shots] 仅截图模式（用于改动前后画面对比）");
      for (const [t, name] of SHOTS) {
        await evaluate(cdp, `window.__noel.seek(${t})`);
        await sleep(180);
        const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
        await writeFile(resolve(ARTIFACTS, name + ".png"), Buffer.from(data, "base64"));
      }
      console.log(`  已输出 ${SHOTS.length} 张到 ${ARTIFACTS}`);
      return 0;
    }

    const gpu = await evaluate(cdp, `(() => {
      const gl = window.__noel.renderer.getContext();
      const e = gl.getExtension("WEBGL_debug_renderer_info");
      return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : "unknown";
    })()`);
    console.log(`  GPU: ${gpu}`);

    const finite = await evaluate(cdp, `(() => {
      const s = window.__noel.sample(2.4);
      return Object.entries(s).every(([k, v]) => typeof v !== "number" || Number.isFinite(v));
    })()`);
    check("time=2.4 采样值均为有限数", finite);

    // 全时间线画面回归（见 scanHDR）。冲击瞬间单独加测：闪光、变焦、光束都开在那几帧。
    const times = [];
    for (let t = 0; t <= 34; t += .25) times.push(+t.toFixed(2));
    for (const t of [1.01, 1.04, 2.75, 3.7, 9.74, 9.8, 12.51, 18.95]) if (!times.includes(t)) times.push(t);
    const nan = await scanHDR(cdp, times);
    if (nan.skipped) console.log("  · HDR NaN 扫描跳过（该版本没有 post 模块）");
    else check(`全时间线 HDR 缓冲无 NaN / Inf（${nan.samples} 个时刻）`, nan.bad.length === 0,
      nan.bad.map(([t, c]) => `t=${t}s ×${c}`).join(", "));

    /* ————— 2. 边界连续性 ————— */
    console.log("\n[2] 时间线边界连续性（±0.5ms）");
    const boundaries = await evaluate(cdp, `(() => {
      const n = window.__noel, fields = ${JSON.stringify(FIELDS)};
      return [2.4, 3.7, 10.3, 12.5].map(b => {
        const a = n.sample(b - .0005), c = n.sample(b + .0005), d = {};
        for (const f of fields) d[f] = Math.abs(c[f] - a[f]);
        d.bloom = Math.abs(c.bloom - a.bloom);
        return { b, d };
      });
    })()`);
    for (const { b, d } of boundaries) {
      const bad = Object.entries(d).filter(([f, v]) => v > (BOUNDARY_LIMIT[f] ?? .02));
      check(`t=${b}s 无阶跃`, bad.length === 0,
        bad.map(([f, v]) => `${f} Δ=${v.toExponential(2)}`).join(", "));
    }

    const cameraTransitions = await evaluate(cdp, `(async () => {
      const { camera, seek } = window.__noel;
      async function orientationAt(t) {
        seek(t);
        await new Promise(resolve => requestAnimationFrame(resolve));
        return camera.quaternion.clone();
      }
      const changes = [];
      for (const t of [3.7, 9.7]) {
        const before = await orientationAt(t - .0005);
        const after = await orientationAt(t + .0005);
        changes.push({ t, degrees: before.angleTo(after) * 180 / Math.PI });
      }
      return changes;
    })()`);
    for (const { t, degrees } of cameraTransitions) {
      check(`t=${t}s 镜头朝向连续`, degrees < .1, `±0.5ms 转角 ${degrees.toFixed(4)}°`);
    }

    /* ————— 3. 10ms 网格 ————— */
    console.log("\n[3] 2.2–13.0s 逐 10ms 扫描");
    const grid = await evaluate(cdp, `(() => {
      const n = window.__noel, fields = ${JSON.stringify(FIELDS)};
      let prev = n.sample(2.2), worst = {};
      for (let i = 1; i <= 1080; i++) {
        const t = 2.2 + i * .01, cur = n.sample(t);
        for (const f of fields) {
          const d = Math.abs(cur[f] - prev[f]);
          if (!worst[f] || d > worst[f].d) worst[f] = { d, t };
        }
        const db = Math.abs(cur.bloom - prev.bloom);
        if (!worst.bloom || db > worst.bloom.d) worst.bloom = { d: db, t };
        prev = cur;
      }
      return worst;
    })()`);
    const gridBad = Object.entries(grid).filter(([f, v]) => v.d > (GRID_LIMIT[f] ?? .03));
    check("全程无阶跃（最大单步变化在斜率范围内）", gridBad.length === 0,
      gridBad.map(([f, v]) => `${f} Δ=${v.d.toFixed(3)} @${v.t.toFixed(2)}s`).join(", "));
    console.log("  " + Object.entries(grid).map(([f, v]) => `${f}:${v.d.toFixed(3)}`).join(" "));

    /* ————— 4. 盒盖过冲与合盖复位 ————— */
    console.log("\n[4] 盒盖轨迹");
    const lid = await evaluate(cdp, `(() => {
      const n = window.__noel;
      const preOpen = n.sample(2.39), preClose = n.sample(12.5), h = preOpen.h;
      let maxLift = 0, maxAt = 0;
      for (let i = 0; i <= 650; i++) {
        const s = n.sample(2.4 + i * .002);
        const lift = s.lidY - h;
        if (lift > maxLift) { maxLift = lift; maxAt = 2.4 + i * .002; }
      }
      const after = n.sample(12.55);
      return { h, preOpen, preClose, maxLift, maxAt, after };
    })()`);
    check("开盖无过冲（最大抬升 ≤ 1.08 + 呼吸幅度）", lid.maxLift <= 1.08 + .051,
      `最大抬升 ${lid.maxLift.toFixed(4)} @${lid.maxAt.toFixed(2)}s`);
    check("开盖前盒盖归位", Math.abs(lid.preOpen.lidX) < 1e-9 && Math.abs(lid.preOpen.lidY - lid.h) < 1e-9,
      `lidX=${lid.preOpen.lidX} lidY-h=${(lid.preOpen.lidY - lid.h).toExponential(1)}`);
    check("合盖前盒盖完全归位", Math.abs(lid.preClose.lidX) < 1e-9 && Math.abs(lid.preClose.lidY - lid.h) < 1e-9,
      `lidX=${lid.preClose.lidX} lidY-h=${(lid.preClose.lidY - lid.h).toExponential(1)}`);
    check("合盖后 0.05s 内盒盖仍在原位附近", Math.abs(lid.after.lidX) < 1e-9 && Math.abs(lid.after.lidY - lid.h) < 1e-6,
      `lidX=${lid.after.lidX.toExponential(1)} lidY-h=${(lid.after.lidY - lid.h).toExponential(1)}`);

    /* ————— 5. 确定性 ————— */
    console.log("\n[5] 确定性");
    const deterministic = await evaluate(cdp, `(() => {
      const n = window.__noel, a = n.sample(5.2);
      n.sample(.1); n.sample(20.4); n.sample(12.5);
      const b = n.sample(5.2);
      let max = 0, field = "";
      for (const k of Object.keys(a)) {
        if (typeof a[k] !== "number" || k === "ms") continue;
        const d = Math.abs(a[k] - b[k]);
        if (d > max) { max = d; field = k; }
      }
      return { max, field };
    })()`);
    check("同一 T 重复采样完全一致", deterministic.max === 0,
      `最大差 ${deterministic.max}${deterministic.field ? ` (${deterministic.field})` : ""}`);

    const caretStable = await evaluate(cdp, `(async () => {
      async function seek(t) {
        window.__noel.seek(t);
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      async function checkTyping(panel, firstTime, secondTime) {
        await seek(firstTime);
        const caret = document.querySelector(panel + " .caret");
        const before = caret?.parentElement.textContent;
        await seek(secondTime);
        return caret && caret === document.querySelector(panel + " .caret")
          && caret.parentElement.textContent.length > before.length;
      }
      return await checkTyping("#editor", 2.85, 3.1)
        && await checkTyping("#message", 23, 23.2);
    })()`);
    check("代码和祝福语在逐字更新时复用光标节点", caretStable);

    /* ————— 6. ?t=2.4&pause 定格一致 ————— */
    console.log("\n[6] 定格参数与实时播放一致");
    const live24 = await evaluate(cdp, "window.__noel.sample(2.4)");
    const { cdp: cdp24 } = await openTarget(cdpPort, base + "?debug&pause&t=2.4");
    pages.push(cdp24);
    await waitBoot(cdp24);
    await sleep(900);
    const frozen24 = await evaluate(cdp24, `(() => ({ ...window.__noel.gifts.probe(), bloom: window.__noel.bloom.strength }))()`);
    const diff24 = Math.max(...Object.keys(live24).filter(k => typeof live24[k] === "number" && k !== "ms" && k !== "T")
      .map(k => Math.abs(live24[k] - (frozen24[k] ?? Infinity))));
    check("?t=2.4&pause 与运行到 2.4s 的状态一致", diff24 < 1e-9, `最大差 ${diff24.toExponential(2)}`);

    // 从礼盒近景直接跳到终场，不能沿用解锁前的近景机位。
    await evaluate(cdp24, "window.__noel.seek(33)");
    await checkLayout(cdp24, 430, 932);

    /* ————— 7. 跳过 ————— */
    console.log("\n[7] 跳过");
    const { cdp: cdpSkip } = await openTarget(cdpPort, base + "?debug");
    pages.push(cdpSkip);
    await waitBoot(cdpSkip);
    const skipReady = await waitUntil(cdpSkip,
      "!document.querySelector('#skipButton').classList.contains('hidden')", 8000);
    await evaluate(cdpSkip, "document.querySelector('#skipButton').click()");
    const skipHidden = await waitUntil(cdpSkip,
      "window.__noel.T >= 19.7 && window.__noel.pool.visible && document.querySelector('#skipButton').classList.contains('hidden')", 8000);
    const skipped = await evaluate(cdpSkip, `(() => ({
      T: window.__noel.T,
      skip: document.querySelector('#skipButton').classList.contains('hidden'),
      replay: document.querySelector('#replayButton').classList.contains('hidden'),
      pool: window.__noel.pool.visible,
    }))()`);
    check("跳过直达终章（重播按钮按时间线在 32s 后出现）", skipReady && skipHidden && skipped.T >= 19.7 && skipped.T < 21 && skipped.skip && skipped.pool,
      `T=${skipped.T.toFixed(2)} skipHidden=${skipped.skip} replayHidden=${skipped.replay}`);
    // 把时间线推到 32s 附近，验证重播按钮出现，点击后时间线归零
    await evaluate(cdpSkip, "window.__noel.seek(31.9)");
    const replayReady = await waitUntil(cdpSkip,
      "!document.querySelector('#replayButton').classList.contains('hidden')", 10000);
    await evaluate(cdpSkip, "document.querySelector('#replayButton').click()");
    const resetOk = await waitUntil(cdpSkip, "window.__noel.T < 1", 8000);
    const skipBack = await waitUntil(cdpSkip,
      "window.__noel.T > .65 && !document.querySelector('#skipButton').classList.contains('hidden')", 8000);
    const replayed = await evaluate(cdpSkip, `(() => ({
      T: window.__noel.T,
      replay: document.querySelector('#replayButton').classList.contains('hidden'),
    }))()`);
    check("重播按钮出现并重置时间线", replayReady && resetOk && skipBack && replayed.T < 3 && replayed.replay,
      `ready=${replayReady} T=${replayed.T.toFixed(2)} skipVisible=${skipBack} replayHidden=${replayed.replay}`);

    /* ————— 8. reduced motion ————— */
    console.log("\n[8] prefers-reduced-motion");
    const { cdp: cdpRM } = await openTarget(cdpPort, "about:blank", {
      media: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    pages.push(cdpRM);
    await cdpRM.send("Page.navigate", { url: base + "?debug" });
    await waitBoot(cdpRM);
    await sleep(500);
    const rm = await evaluate(cdpRM, `(() => ({
      T: window.__noel.T,
      skip: document.querySelector('#skipButton').classList.contains('hidden'),
    }))()`);
    check("减少动态效果时直接进入终章", rm.T >= 32 && rm.skip, `T=${rm.T.toFixed(2)}`);

    console.log("\n[布局] 终场祝福与横竖屏切换");
    for (const [width, height] of [[320, 568], [568, 320], [390, 844], [844, 390],
      [768, 1024], [1024, 768], [1024, 1366], [1366, 1024], [1440, 900]]) {
      await checkLayout(cdpRM, width, height);
      if (width === 390 || width === 768) {
        const { data } = await cdpRM.send("Page.captureScreenshot", { format: "png" });
        await writeFile(resolve(ARTIFACTS, `greeting-${width}x${height}.png`), Buffer.from(data, "base64"));
      }
    }
    await cdpRM.send("Emulation.clearDeviceMetricsOverride");

    /* ————— 9. 截图 ————— */
    console.log("\n[9] 关键帧截图");
    for (const [t, name] of SHOTS) {
      await evaluate(cdp, `window.__noel.seek(${t})`);
      await sleep(180);
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, name + ".png"), Buffer.from(data, "base64"));
    }
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 430, height: 932, deviceScaleFactor: 2, mobile: true });
    await sleep(700);
    await evaluate(cdp, "window.__noel.seek(19.7)");
    await sleep(250);
    {
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "mobile-final-19.70.png"), Buffer.from(data, "base64"));
    }
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    check("截图输出完成", SHOTS.length === 17, `${SHOTS.length} 张桌面 + 2 张手机 + 1 张平板`);

    /* ————— 10. 配色主题 ————— */
    console.log("\n[配色] 主题与选色控件");
    // 换色是整页导航（配色在加载时烘进着色器与顶点属性）。直接 waitBoot 会在旧文档里提前返回，
    // 必须等到「新文档且已经是目标配色」；导航途中执行上下文被销毁，求值失败重试即可
    async function waitTheme(cdp, id) {
      const t0 = Date.now();
      for (;;) {
        try {
          const ok = await evaluate(cdp, `window.__noel?.theme.id === ${JSON.stringify(id)}`);
          if (ok) return;
        } catch { /* 导航途中 */ }
        if (Date.now() - t0 > 30000) throw new Error(`等待换色到 ${id} 超时`);
        await sleep(200);
      }
    }
    const themeInfo = `(() => {
      const t = window.__noel.theme;
      return { id: t.id, hue: t.hue, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent'),
        retheme: document.documentElement.classList.contains('retheme'), search: location.search };
    })()`;
    const roseInfo = await evaluate(cdp, `(async () => ({ same: (await import('./src/theme.js')).TH === (await import('./src/theme.js')).ROSE, ...${themeInfo} }))()`);
    check("默认配色直接使用角色色表（不做变换）", roseInfo.same && roseInfo.id === "rose" && roseInfo.accent === "#ff8fb8", JSON.stringify(roseInfo));

    const { cdp: cdpV } = await openTarget(cdpPort, base + "?debug&pause&t=0&theme=violet");
    pages.push(cdpV);
    await waitBoot(cdpV);
    const violet = await evaluate(cdpV, `(async () => ({ swatch: (await import('./src/theme.js')).THEMES.find(t => t.id === "violet").swatch, ...${themeInfo} }))()`);
    check("?theme=violet 换成紫色，界面配色同步", violet.id === "violet" && violet.accent === violet.swatch && !violet.retheme, JSON.stringify(violet));
    // 主题夜空：预设主题带手工适配的天幕/极光三色（与树色呼应），玫瑰粉保持 ROSE 本体不变
    const sky = await evaluate(cdpV, `(async () => {
      const t = await import('./src/theme.js');
      const v = t.readTheme('?theme=violet').colors, p = t.readTheme('?theme=pine').colors, r = t.readTheme('').colors;
      return { vt: v.skyTint.lin.join(","), pt: p.skyTint.lin.join(","), rt: r.skyTint.lin.join(","),
        va: v.auroraA.lin.join(","), pa: p.auroraA.lin.join(","), roseIsRose: r === t.ROSE };
    })()`);
    check("主题夜空与树色适配：紫/松绿各有专属天幕，玫瑰粉角色表不变", sky.vt !== sky.rt && sky.pt !== sky.rt && sky.vt !== sky.pt && sky.roseIsRose, JSON.stringify(sky));
    const vnan = await scanHDR(cdpV, [0, 1.05, 2.45, 3.3, 6.5, 9.85, 12.7, 17.5, 19.7, 21.3, 26.9]);
    check("紫色全阶段 HDR 缓冲无 NaN / Inf", vnan.bad.length === 0, vnan.bad.map(([t, c]) => `t=${t}s ×${c}`).join(", "));
    for (const [t, name] of [[2.9, "theme-violet-02.90"], [19.7, "theme-violet-19.70"]]) {
      await evaluate(cdpV, `window.__noel.seek(${t})`);
      await sleep(180);
      const { data } = await cdpV.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, name + ".png"), Buffer.from(data, "base64"));
    }
    check("紫色页面无脚本错误", cdpV.errors.length === 0, cdpV.errors.join(" | "));

    const { cdp: cdpH } = await openTarget(cdpPort, base + "?debug&pause&t=0&hue=160");
    pages.push(cdpH);
    await waitBoot(cdpH);
    const custom = await evaluate(cdpH, themeInfo);
    check("?hue=160 是自定义配色", custom.id === "custom" && custom.hue === 160, JSON.stringify(custom));
    const hnan = await scanHDR(cdpH, [0, 1.05, 2.45, 3.3, 6.5, 9.85, 12.7, 17.5, 19.7, 21.3, 26.9]);
    check("自定义色相全阶段 HDR 缓冲无 NaN / Inf", hnan.bad.length === 0, hnan.bad.map(([t, c]) => `t=${t}s ×${c}`).join(", "));
    check("自定义配色页面无脚本错误", cdpH.errors.length === 0, cdpH.errors.join(" | "));

    const { cdp: cdpP } = await openTarget(cdpPort, base + "?debug&pause&t=0");
    pages.push(cdpP);
    await waitBoot(cdpP);
    await evaluate(cdpP, "document.querySelector('#colorButton').click()");
    const opened = await evaluate(cdpP, `({ open: !document.querySelector('.palette').hidden,
      pressed: [...document.querySelectorAll('.swatch[aria-pressed="true"]')].map(b => b.dataset.theme).join(),
      expanded: document.querySelector('#colorButton').getAttribute('aria-expanded') })`);
    check("选色面板展开并点亮当前配色", opened.open && opened.expanded === "true" && opened.pressed === "rose", JSON.stringify(opened));
    await sleep(150);
    {
      const { data } = await cdpP.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "palette-open.png"), Buffer.from(data, "base64"));
    }
    await evaluate(cdpP, `document.querySelector('.swatch[data-theme="violet"]').click()`);
    await waitTheme(cdpP, "violet");
    const picked = await evaluate(cdpP, themeInfo);
    check("点紫色色块：地址带 theme=violet 并重新开始", picked.id === "violet" && picked.search.includes("theme=violet"), JSON.stringify(picked));
    await evaluate(cdpP, "document.querySelector('#colorButton').click()");   // 换色重启后面板是关着的，先展开再用滑杆
    await evaluate(cdpP, `(() => {
      const s = document.querySelector('.hue input');
      s.value = 160; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitTheme(cdpP, "custom");
    const slid = await evaluate(cdpP, themeInfo);
    check("自定义滑杆：地址带 hue=160 并重新开始", slid.id === "custom" && slid.hue === 160 && slid.search.includes("hue=160"), JSON.stringify(slid));
    await cdpP.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await sleep(400);
    await evaluate(cdpP, "document.querySelector('#colorButton').click()");
    await sleep(150);
    const fit = await evaluate(cdpP, `(() => {
      const r = document.querySelector('.palette').getBoundingClientRect();
      return { fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight };
    })()`);
    check("手机竖屏选色面板完整可见", fit.fits, JSON.stringify(fit));
    {
      const { data } = await cdpP.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "palette-mobile.png"), Buffer.from(data, "base64"));
    }
    await cdpP.send("Emulation.clearDeviceMetricsOverride");
    check("选色交互无脚本错误", cdpP.errors.length === 0, cdpP.errors.join(" | "));

    /* ————— 11. 起始页：先选色再开播 ————— */
    console.log("\n[起始页] 先选色再开播");
    const introVisible = `!!document.querySelector('.intro') && !document.querySelector('.intro').hidden && !document.querySelector('.intro').classList.contains('out')`;
    const introState = `({ intro: ${introVisible}, rows: document.querySelectorAll('.ed-row.on').length,
      search: location.search, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent'),
      pressed: [...document.querySelectorAll('.intro .swatch[aria-pressed="true"]')].map(b => b.dataset.theme).join(),
      music: window.__noelMusic?.playing, skipHidden: document.querySelector('#skipButton').classList.contains('hidden') })`;
    // 换色开播是整页导航：等到新文档启动、地址带 start=1、且不再有起始页（直接 waitBoot 会在旧文档里提前返回）
    async function waitStarted(cdp, param) {
      const t0 = Date.now();
      for (;;) {
        try {
          if (await evaluate(cdp, `window.__noelBooted && location.search.includes('start=1') && location.search.includes(${JSON.stringify(param)}) && !document.querySelector('.intro')`)) return true;
        } catch { /* 导航途中 */ }
        if (Date.now() - t0 > 30000) return false;
        await sleep(200);
      }
    }

    const { cdp: cdpI } = await openTarget(cdpPort, base);   // 无任何参数：先进起始页
    pages.push(cdpI);
    const introShown = await waitUntil(cdpI, introVisible, 30000);
    await sleep(1400);   // 起始页期间主时钟必须一直待命
    const parked = await evaluate(cdpI, introState);
    // 节日/日期感知：无参数时起始页预选「今日推荐」配色（calendar.js），测试按当天期望值断言
    const recoExpected = await evaluate(cdpI, "(async () => (await import('./src/calendar.js')).recommendTheme(Date.now()))()");
    check("无参数打开：显示起始页且时间线未开播（预选今日推荐色）", introShown && parked.intro && parked.rows === 0 && parked.skipHidden && parked.accent === "#ff8fb8" && parked.pressed === recoExpected, JSON.stringify({ ...parked, recoExpected }));
    const recoLine = await evaluate(cdpI, "document.querySelector('.intro-reco')?.textContent ?? null");
    check("起始页推荐行与预选一致", (recoExpected !== "rose") ? ((recoLine || "").includes("今日推荐") && recoLine.includes({ pine: "松绿", gold: "鎏金", crimson: "绯红", ice: "冰蓝", violet: "紫" }[recoExpected] || recoExpected)) : recoLine === null, `reco=${recoLine} expected=${recoExpected}`);
    {
      const { data } = await cdpI.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "intro-desktop.png"), Buffer.from(data, "base64"));
    }
    await evaluate(cdpI, `document.querySelector('.intro .swatch[data-theme="pine"]').click()`);
    const pickedIntro = await evaluate(cdpI, introState);
    check("起始页选色只改选中态，不跳转", pickedIntro.intro && pickedIntro.search === "" && pickedIntro.pressed === "pine" && pickedIntro.rows === 0, JSON.stringify(pickedIntro));
    await evaluate(cdpI, "document.querySelector('#startButton').click()");
    const startedPine = await waitStarted(cdpI, "theme=pine");
    const afterPine = await evaluate(cdpI, introState);
    const pinePlaying = await waitUntil(cdpI, "document.querySelectorAll('.ed-row.on').length > 0", 15000);
    check("换色开启：带 start=1 跳到新配色并直接开播", startedPine && afterPine.accent === "#42d785" && !afterPine.intro && pinePlaying, JSON.stringify(afterPine));
    await evaluate(cdpI, "document.querySelector('#colorButton').click()");
    await evaluate(cdpI, `document.querySelector('.palette .swatch[data-theme="ice"]').click()`);
    const startedIce = await waitStarted(cdpI, "theme=ice");
    check("开播后换色保留 start=1，不再回起始页", startedIce && await evaluate(cdpI, "!document.querySelector('.intro')"), startedIce ? "" : "未进入 ice&start=1");

    const { cdp: cdpI2 } = await openTarget(cdpPort, base + "?theme=violet");
    pages.push(cdpI2);
    await waitUntil(cdpI2, introVisible, 30000);
    const pre = await evaluate(cdpI2, introState);
    check("?theme=violet 起始页已预选紫色", pre.intro && pre.pressed === "violet" && pre.accent === "#cca0ff", JSON.stringify(pre));
    await evaluate(cdpI2, "document.querySelector('#startButton').click()");
    const sameStarted = await waitStarted(cdpI2, "theme=violet");
    await sleep(600);
    const afterSame = await evaluate(cdpI2, introState);
    const samePlaying = await waitUntil(cdpI2, "document.querySelectorAll('.ed-row.on').length > 0", 15000);
    check("配色未变：不刷新，直接开播并启动音乐", sameStarted && afterSame.search.includes("theme=violet") && !afterSame.intro && afterSame.music === true && samePlaying, JSON.stringify(afterSame));

    const { cdp: cdpI3 } = await openTarget(cdpPort, base);
    pages.push(cdpI3);
    await waitUntil(cdpI3, introVisible, 30000);
    await evaluate(cdpI3, `(() => { const s = document.querySelector('.intro .hue input'); s.value = 160; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(700);
    const customSel = await evaluate(cdpI3, introState);
    check("起始页自定义滑杆只改选中态", customSel.intro && customSel.search === "", JSON.stringify(customSel));
    await evaluate(cdpI3, "document.querySelector('#startButton').click()");
    const customStarted = await waitStarted(cdpI3, "hue=160");
    check("自定义开启：带 hue=160&start=1 直接开播", customStarted, customStarted ? "" : "未进入 hue=160&start=1");

    const { cdp: cdpI4 } = await openTarget(cdpPort, base);
    pages.push(cdpI4);
    await cdpI4.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await waitUntil(cdpI4, introVisible, 30000);
    const introFit = await evaluate(cdpI4, `(() => { const r = document.querySelector('.intro-card').getBoundingClientRect(); return { fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }; })()`);
    check("手机竖屏起始页完整可见", introFit.fits, JSON.stringify(introFit));
    {
      const { data } = await cdpI4.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "intro-mobile.png"), Buffer.from(data, "base64"));
    }
    await cdpI4.send("Emulation.clearDeviceMetricsOverride");

    const { cdp: cdpRM2 } = await openTarget(cdpPort, "about:blank", { media: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    pages.push(cdpRM2);
    await cdpRM2.send("Page.navigate", { url: base });
    const rmNoIntro = await waitUntil(cdpRM2, "window.__noelBooted && !document.querySelector('.intro')", 30000);
    check("减少动态效果时跳过起始页直接终章", rmNoIntro);
    check("调试参数跳过起始页", await evaluate(cdpSkip, "!document.querySelector('.intro')"));
    check("起始页流程无脚本错误", [cdpI, cdpI2, cdpI3, cdpI4, cdpRM2].every(p => p.errors.length === 0), [cdpI, cdpI2, cdpI3, cdpI4, cdpRM2].flatMap(p => p.errors).join(" | "));

    /* ————— 礼物链接 · 一封信 · 分享 ————— */
    console.log("\n[礼物] to/m/from 链接个性化 + 信封 + 分享");
    const enc = encodeURIComponent;
    const { cdp: cdpG } = await openTarget(cdpPort, base + `?debug&start=1&to=${enc("小鱼")}&m=${enc("愿你平安喜乐，万事胜意。")}&from=${enc("阿树")}&letter=${enc("圣诞快乐呀。今年的雪来得刚刚好，愿你眼里有光，心中有暖。")}`);
    pages.push(cdpG);
    await waitBoot(cdpG);
    await evaluate(cdpG, "window.__noel.seek(23)");
    const msgTo = await evaluate(cdpG, "document.querySelector('.msg-to')?.textContent");
    check("收礼人写进祝福卡 TO 行", msgTo === "TO:小鱼", `to=${msgTo}`);
    await evaluate(cdpG, "window.__noel.seek(26)");
    const msgDone = await waitUntil(cdpG, `(() => { const f = document.querySelector('.msg-from');
      return f && f.classList.contains('in') && [...document.querySelectorAll('.msg-line')].map(r => r.textContent).join("") === "愿你平安喜乐，万事胜意。"; })()`, 8000);
    const msgFull = await evaluate(cdpG, `({ lines: [...document.querySelectorAll('.msg-line')].map(r => r.textContent).join(""),
      from: document.querySelector('.msg-from')?.textContent ?? null,
      greet: [...document.querySelectorAll('.ed-row')].map(r => r.textContent).join("") })`);
    check("祝福全文与署名按链接渲染，署名行淡入", msgDone && msgFull.from === "—— 来自 阿树" && msgFull.greet.includes('greet("Merry Christmas, 小鱼")'), JSON.stringify(msgFull));
    // 信封：按钮与重播同规则出现 → 开信封 → 信纸逐字 → 重读 → 收好
    await evaluate(cdpG, "window.__noel.seek(33)");
    const letterBtnOn = await waitUntil(cdpG, "!document.querySelector('#letterButton').classList.contains('hidden')", 8000);
    await evaluate(cdpG, "document.querySelector('#letterButton').click()");
    const envShown = await waitUntil(cdpG, "document.querySelector('.lt-modal')?.classList.contains('show')", 6000);
    check("「信」按钮出现且点击后信封浮层弹出", letterBtnOn && envShown, `btn=${letterBtnOn} modal=${envShown}`);
    {
      const { data } = await cdpG.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "letter-envelope.png"), Buffer.from(data, "base64"));
    }
    await evaluate(cdpG, "document.querySelector('.lt-env').click()");
    const paperOpen = await waitUntil(cdpG, "document.querySelector('.lt-modal').classList.contains('open')", 6000);
    const typed = await waitUntil(cdpG, "(() => { const t = document.querySelector('.lt-text'); return t && !t.classList.contains('typing') && t.textContent.includes('心中有暖'); })()", 15000);
    const letterMeta = await evaluate(cdpG, `({ env: document.querySelector('.lt-env-to-name')?.textContent,
      sign: document.querySelector('.lt-sign')?.textContent,
      date: document.querySelector('.lt-date')?.textContent })`);
    check("信封翻开后信纸逐字写出链接里的信", paperOpen && typed, `open=${paperOpen} typed=${typed}`);
    check("信头称呼与落款来自链接参数", letterMeta.env === "小鱼" && letterMeta.sign === "来自 · 阿树" && /年.*月.*日/.test(letterMeta.date || ""), JSON.stringify(letterMeta));
    {
      const { data } = await cdpG.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "letter-open.png"), Buffer.from(data, "base64"));
    }
    await evaluate(cdpG, "document.querySelector('.lt-btn[data-act=\"replay\"]').click()");
    const retyping = await evaluate(cdpG, "document.querySelector('.lt-text').classList.contains('typing')");
    await evaluate(cdpG, "document.querySelector('.lt-btn[data-act=\"done\"]').click()");
    const letterClosed = await waitUntil(cdpG, "!document.querySelector('.lt-modal').classList.contains('show')", 6000);
    check("重读重新逐字书写，收好关闭浮层", retyping && letterClosed, `retyping=${retyping} closed=${letterClosed}`);
    // 分享：把系统分享面板换成剪贴板路径，断言轻提示出现
    await evaluate(cdpG, "Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })");
    await evaluate(cdpG, "document.querySelector('#shareButton').click()");
    const toastOn = await waitUntil(cdpG, "!!document.querySelector('.toast.on')", 6000);
    check("分享按钮复制链接并弹出轻提示", toastOn, `toast=${toastOn}`);
    check("礼物链接流程无脚本错误", cdpG.errors.length === 0, cdpG.errors.join(" | "));

    // 无参数：默认文案与默认信；折行函数的截断行为
    const { cdp: cdpG2 } = await openTarget(cdpPort, base + "?debug&start=1");
    pages.push(cdpG2);
    await waitBoot(cdpG2);
    await evaluate(cdpG2, "window.__noel.seek(26)");
    await sleep(300);
    const msgDefault = await evaluate(cdpG2, `({ to: document.querySelector('.msg-to')?.textContent,
      from: !!document.querySelector('.msg-from') })`);
    check("无参数时保持默认祝福卡且无署名行", msgDefault.to === "TO:亲爱的你" && !msgDefault.from, JSON.stringify(msgDefault));
    const wrapTest = await evaluate(cdpG2, `(async () => {
      const { wrapBlessing } = await import('./src/personal.js');
      const long = "一".repeat(20) + "，" + "二".repeat(60);   // 81 字 > 5×14：末行必须截断加省略号
      const w1 = wrapBlessing("短句");
      const w2 = wrapBlessing(long);
      const w3 = wrapBlessing("第一行\\n第二行");
      return { w1, w2, w3,
        ok1: w1.length === 1 && w1[0] === "短句",
        ok2: w2.length <= 5 && w2.every(l => l.length <= 14) && w2[w2.length - 1].endsWith("…"),
        ok3: w3.join("") === "第一行第二行" };
    })()`);
    check("祝福短句折行：短句单行、超长截断加省略号、尊重显式换行", wrapTest.ok1 && wrapTest.ok2 && wrapTest.ok3, JSON.stringify(wrapTest));
    await evaluate(cdpG2, "window.__noel.seek(33)");
    await evaluate(cdpG2, "document.querySelector('#letterButton').click()");
    await evaluate(cdpG2, "document.querySelector('.lt-env').click()");
    const defaultLetter = await waitUntil(cdpG2, "(() => { const t = document.querySelector('.lt-text'); return t && !t.classList.contains('typing') && t.textContent.includes('见字如面'); })()", 20000);
    check("无自定义信时使用默认信文案", defaultLetter, `ok=${defaultLetter}`);

    /* ————— 时光引擎 ————— */
    console.log("\n[时光] 农历 · 节日 · 主题推荐 · 日期牌");
    const cal = await evaluate(cdpG2, `(async () => {
      const c = await import('./src/calendar.js');
      const bjMid = (y, m, d) => Date.UTC(y, m - 1, d) - 8 * 3600000;
      const l1 = c.solar2lunar(2026, 2, 17);   // 2026 年春节
      return {
        lunar: c.lunarText(l1),
        xmasDay: (c.getYearFestivals(2026).find(e => e.k === 'xmas') || {}).m + "/" + (c.getYearFestivals(2026).find(e => e.k === 'xmas') || {}).d,
        xmasEve: c.todaysFestivals(bjMid(2026, 12, 24)).map(e => c.festName(e)).join(","),
        spring: c.todaysFestivals(bjMid(2026, 2, 17)).map(e => c.festName(e)).join(","),
        recXmas: c.recommendTheme(bjMid(2026, 12, 24)),
        recNy: c.recommendTheme(bjMid(2025, 12, 31)),
        recPlain: c.recommendTheme(bjMid(2026, 6, 15)),
        termOk: c.termDay(2026, 24) >= 21 && c.termDay(2026, 24) <= 22,   // 2026 冬至在 12/21-22
      };
    })()`);
    check("农历换算：2026-02-17 为丙午年正月初一", cal.lunar === "丙午年 正月初一", JSON.stringify(cal));
    check("节日表：圣诞节 12/25、平安夜与春节当日可识别", cal.xmasDay === "12/25" && cal.xmasEve.includes("平安夜") && cal.spring.includes("春节"), JSON.stringify(cal));
    check("主题推荐：圣诞季松绿、跨年金色、平常玫瑰粉", cal.recXmas === "pine" && cal.recNy === "gold" && cal.recPlain === "rose", JSON.stringify(cal));
    check("节气表：2026 冬至落在 12/21-22", cal.termOk, `termDay=${cal.termOk}`);
    const chip = await evaluate(cdpG2, `(() => { const c = document.querySelector('.date-chip');
      return { text: c?.textContent ?? null,
        ok: !!c && /月\\d+日 周. · /.test(c.textContent) && c.textContent.includes("年") }; })()`);
    check("日期牌含日期 · 星期 · 农历", chip.ok, JSON.stringify(chip));
    const letterLunar = await evaluate(cdpG2, `(() => {
      document.querySelector('#letterButton').click();
      return document.querySelector('.lt-year').textContent; })()`);
    // 年份行形如「2026 · 丙午年 冬月十三」——干支部分按格式校验，不写死某一年
    check("信头年份行带农历干支", /^\d{4} · [甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]年/.test(letterLunar || ""), `year=${letterLunar}`);
    await evaluate(cdpG2, "document.querySelector('.lt-close').click()");
    // 雪夜小镇：成树收尾前隐身，之后亮起并常驻（粒子规模在低档也足够成形）
    await evaluate(cdpG2, "window.__noel.seek(13.5)");
    const townEarlyHidden = await waitUntil(cdpG2, "!window.__noel.town.group.children[0].visible", 3000);
    await evaluate(cdpG2, "window.__noel.seek(27)");
    const townOn = await waitUntil(cdpG2, "window.__noel.town.group.children[0].visible && window.__noel.town.count > 2000", 3000);
    check("雪夜小镇：成树前隐身、终章亮起且粒子规模就位", townEarlyHidden && townOn, `early=${townEarlyHidden} on=${townOn}`);
    {
      await sleep(600);
      const { data } = await cdpG2.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "town-greeting.png"), Buffer.from(data, "base64"));
    }
    check("时光引擎流程无脚本错误", cdpG2.errors.length === 0, cdpG2.errors.join(" | "));
    check("默认文案流程无脚本错误", cdpG2.errors.length === 0, cdpG2.errors.join(" | "));

    /* ————— 短片 · 音乐盒 · 运行时降档 ————— */
    console.log("\n[短片] 录制器 · 音乐盒换曲 · dpr 探针");
    const tuneInfo = await evaluate(cdpG2, `(() => {
      const m = window.__noelMusic;
      const names = [];
      m.setTune(1); names.push(m.tuneName);
      m.setTune(99); names.push(m.tuneName);   // 越界夹取到最后一首
      m.setTune(0); names.push(m.tuneName);
      return { names, playing: m.playing };
    })()`);
    check("音乐盒换曲：平安夜可用、越界夹取", tuneInfo.names[0] === "平安夜" && tuneInfo.names[1] === "平安夜" && tuneInfo.names[2] === "铃儿响叮当", JSON.stringify(tuneInfo));
    const dprVal = await evaluate(cdpG2, "window.__noel.dpr");
    check("运行时像素比探针暴露（__noel.dpr）", typeof dprVal === "number" && dprVal > 0 && dprVal <= 1.75, `dpr=${dprVal}`);
    // 短片：按钮解锁后出现 → 弹层打开 → 开始拍摄（守卫或真录）→ 提前关闭不报错
    await evaluate(cdpG2, "window.__noel.seek(24)");
    const clipBtnOn = await waitUntil(cdpG2, "!document.querySelector('#clipButton').classList.contains('hidden')", 8000);
    await evaluate(cdpG2, "document.querySelector('#clipButton').click()");
    const clipShown = await waitUntil(cdpG2, "document.querySelector('.clip-modal').classList.contains('show')", 6000);
    check("「短片」按钮出现且点击后弹层打开", clipBtnOn && clipShown, `btn=${clipBtnOn} modal=${clipShown}`);
    {
      const { data } = await cdpG2.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "clip-modal.png"), Buffer.from(data, "base64"));
    }
    await evaluate(cdpG2, "document.querySelector('.clip-acts [data-act=\"start\"]').click()");
    await sleep(1500);
    const recState = await evaluate(cdpG2, `({ rec: document.querySelector('.clip-rec').classList.contains('on'),
      tip: document.querySelector('.clip-tip').textContent })`);
    await evaluate(cdpG2, "document.querySelector('.clip-close').click()");
    const clipClosed = await waitUntil(cdpG2, "!document.querySelector('.clip-modal').classList.contains('show')", 6000);
    check("开始拍摄进入录制或给出能力提示，提前关闭无错", clipClosed && (recState.rec || recState.tip.length > 0), JSON.stringify(recState));
    check("短片/音乐盒流程无脚本错误", cdpG2.errors.length === 0, cdpG2.errors.join(" | "));

    /* ————— 12. 互动烟花 ————— */
    console.log("\n[互动] 点击屏幕放烟花");
    const { cdp: cdpT } = await openTarget(cdpPort, base + "?debug&start=1");
    pages.push(cdpT);
    await cdpT.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitBoot(cdpT);
    const tapClick = (x, y) => Promise.all([
      cdpT.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }),
      cdpT.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }),
    ]);
    // 编排阶段：时间线已在走但镜头未解锁 → 点击不放烟花
    await evaluate(cdpT, "window.__noel.seek(10)");
    await waitUntil(cdpT, "window.__noel.T > 10.5", 40000);
    await tapClick(1200, 250);
    await sleep(400);
    const lockedTaps = await evaluate(cdpT, "({ locked: window.__noel.locked, ...window.__noel.taps() })");
    check("编排阶段点击不放烟花", lockedTaps.locked && lockedTaps.total === 0, JSON.stringify(lockedTaps));
    // 解锁后：点击右上天 → 一朵烟花，爆点在点击一侧的空中
    await evaluate(cdpT, "window.__noel.seek(24)");
    const unlockedNow = await waitUntil(cdpT, "!window.__noel.locked", 40000);
    const hintOn = await evaluate(cdpT, "(() => { const h = document.querySelector('.tap-hint'); return !!h && h.classList.contains('on'); })()");
    check("解锁镜头交还观众，并出现放烟花的一次性提示", unlockedNow && hintOn, `unlocked=${unlockedNow} hint=${hintOn}`);
    await waitUntil(cdpT, "window.__noel.T > 24.3", 40000);
    await tapClick(1200, 250);
    await sleep(400);
    const tapInfo = await evaluate(cdpT, "window.__noel.taps()");
    check("解锁后点击放出一朵烟花，爆点在点击一侧的空中", tapInfo.total === 1 && tapInfo.last && tapInfo.last.x > 0 && tapInfo.last.y > 4 && tapInfo.last.y < 16, JSON.stringify(tapInfo));
    {
      await sleep(1300);
      const { data } = await cdpT.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "tap-firework.png"), Buffer.from(data, "base64"));
    }
    // 拖动（旋转视角）不生成
    await cdpT.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 800, y: 400, button: "left", clickCount: 1 });
    for (let i = 1; i <= 10; i++) await cdpT.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 800 + i * 12, y: 400 + i * 3, button: "left" });
    await cdpT.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 920, y: 430, button: "left", clickCount: 1 });
    await sleep(400);
    const afterDrag = await evaluate(cdpT, "window.__noel.taps()");
    check("拖动旋转视角不放烟花", afterDrag.total === 1, `total ${afterDrag.total}`);
    // 点树回应：树轴中心附近命中、屏幕远角不命中
    const treeHitCenter = await evaluate(cdpT, "window.__noel.treeHit(0, -0.05)");
    const treeHitCorner = await evaluate(cdpT, "window.__noel.treeHit(0.75, 0.4)");
    check("点树拾取：树身命中、远角落空", typeof treeHitCenter === "number" && treeHitCenter > 0 && (treeHitCorner === null || treeHitCorner < 0), `center=${treeHitCenter} corner=${treeHitCorner}`);
    // 按钮栏默认收起，✦ 展开后再收起
    const foldedBefore = await evaluate(cdpT, "!document.querySelector('.actions').classList.contains('open')");
    await evaluate(cdpT, "document.querySelector('#menuButton').click()");
    const unfolded = await evaluate(cdpT, "document.querySelector('.actions').classList.contains('open')");
    await evaluate(cdpT, "document.querySelector('#menuButton').click()");
    const foldedAfter = await evaluate(cdpT, "!document.querySelector('.actions').classList.contains('open')");
    check("按钮栏默认收起，✦ 展开再收起", foldedBefore && unfolded && foldedAfter, `before=${foldedBefore} open=${unfolded} after=${foldedAfter}`);
    // 星散 / 聚树：展开按钮栏后点星散，星河形变平滑到位，再聚树复原
    await evaluate(cdpT, "document.querySelector('#menuButton').click()");
    await evaluate(cdpT, "document.querySelector('#scatterButton').click()");
    const galaxyOn = await waitUntil(cdpT, "window.__noel.galaxy > .5", 5000);
    await evaluate(cdpT, "document.querySelector('#scatterButton').click()");
    const galaxyOff = await waitUntil(cdpT, "window.__noel.galaxy < .5", 5000);
    check("星散/聚树：按钮驱动星河形变并复原", galaxyOn && galaxyOff, `on=${galaxyOn} off=${galaxyOff}`);
    {
      await evaluate(cdpT, "document.querySelector('#scatterButton').click()");
      await waitUntil(cdpT, "window.__noel.galaxy > .5", 5000);
      await sleep(800);
      const { data } = await cdpT.send("Page.captureScreenshot", { format: "png" });
      await writeFile(resolve(ARTIFACTS, "galaxy-scatter.png"), Buffer.from(data, "base64"));
      await evaluate(cdpT, "document.querySelector('#scatterButton').click()");
    }
    await cdpT.send("Emulation.clearDeviceMetricsOverride");
    check("互动烟花无脚本错误", cdpT.errors.length === 0, cdpT.errors.join(" | "));

    /* ————— 13. 性能 ————— */
    console.log(`\n[13] 帧耗时（真实播放，${HEADFUL ? "headful GPU" : "headless SwiftShader"}）`);
    const { cdp: cdpPerf } = await openTarget(cdpPort, base + "?debug");
    pages.push(cdpPerf);
    await waitBoot(cdpPerf);
    const renderResources = `(() => {
      const { memory, programs } = window.__noel.renderer.info;
      return { programs: programs.length, geometries: memory.geometries };
    })()`;
    const warmed = await evaluate(cdpPerf, renderResources);
    const reachedMessage = await waitUntil(cdpPerf, "window.__noel.T >= 24", 55000);
    const played = await evaluate(cdpPerf, renderResources);
    check("播放至祝福语阶段", reachedMessage);
    check("预热后播放未新增着色器程序或几何缓冲",
      warmed.programs === played.programs && warmed.geometries === played.geometries,
      `程序 ${warmed.programs} → ${played.programs}，几何 ${warmed.geometries} → ${played.geometries}`);
    const perf = await evaluate(cdpPerf, `(() => ({
      frames: window.__noel.perf.frames,
      samples: [2.8, 10.5, 12.0, 14.0].map(t => ({ t, ms: window.__noel.sample(t).ms })),
      gpu: (() => { const gl = window.__noel.renderer.getContext();
        const e = gl.getExtension("WEBGL_debug_renderer_info");
        return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : "unknown"; })(),
      size: [innerWidth, innerHeight],
    }))()`);
    const win = (a, b) => perf.frames.filter(([, t]) => t >= a && t < b).map(f => f[0]);
    const stat = arr => {
      if (!arr.length) return null;
      const s = [...arr].sort((x, y) => x - y);
      const q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
      return { n: s.length, avg: s.reduce((x, y) => x + y, 0) / s.length, p50: q(.5), p95: q(.95), max: s[s.length - 1] };
    };
    const windows = {
      idle: stat(win(0, 2.4)), open: stat(win(2.4, 3.7)),
      spiral: stat(win(3.7, 9.7)), scatter: stat(win(9.7, 11.1)),
      gather: stat(win(11.1, 12.7)), form: stat(win(12.7, 15.9)),
      ribbon: stat(win(15.9, 18.5)), heart: stat(win(18.5, 19.7)),
      message: stat(win(19.7, 24)),
    };
    for (const [name, s] of Object.entries(windows)) {
      if (s) console.log(`  ${name.padEnd(8)} n=${String(s.n).padStart(3)} avg=${s.avg.toFixed(1)}ms p50=${s.p50.toFixed(1)} p95=${s.p95.toFixed(1)} max=${s.max.toFixed(1)}`);
    }
    console.log(`  GPU: ${perf.gpu}  视口: ${perf.size.join("×")}`);
    console.log(`  单帧 CPU 采样: ${perf.samples.map(s => `${s.t}s=${s.ms.toFixed(2)}ms`).join("  ")}`);
    const spikes = [...perf.frames].sort((a, b) => b[0] - a[0]).slice(0, 6);
    console.log(`  最长帧: ${spikes.map(([ms, t]) => `${ms.toFixed(0)}ms@${t.toFixed(2)}s`).join("  ")}`);
    check("性能数据已采集", Object.values(windows).some(Boolean));

    /* ————— 报告 ————— */
    const failed = checks.filter(c => !c.ok);
    await writeFile(resolve(ARTIFACTS, "report.json"), JSON.stringify({
      when: new Date().toISOString(), gpu, viewport: perf.size,
      checks, windows, samples: perf.samples, errors: pages.flatMap(p => p.errors),
    }, null, 2));
    console.log(`\n结果：${checks.length - failed.length}/${checks.length} 项通过`);
    if (failed.length) {
      console.log("失败项：");
      for (const f of failed) console.log(`  - ${f.name} ${f.detail}`);
    }
    return failed.length;
  } finally {
    for (const p of pages) p.close();
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(browser.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      try { browser.kill("SIGTERM"); } catch { /* already gone */ }
    }
    server.close();
    await sleep(300);
    await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  }
}

main().then(code => process.exit(code ? 1 : 0)).catch(err => {
  console.error("\n测试运行失败：", err);
  process.exit(2);
});
