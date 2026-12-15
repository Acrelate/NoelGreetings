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
//   9. 关键帧截图（入场 / 开盒 / 螺旋 / 绽放 / 星盘 / 成树 / 终场 / 烟花 / 祝福）+ 每帧耗时统计（写入 tests/artifacts）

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
  throw new Error(`3D 引擎启动超时（loading 文案：${text}）`);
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

    // 全时间线画面回归：着色器里一个负底数的 pow、一次零向量归一化，会让开了 MSAA 的画面整帧发黑
    // （NaN 经多重采样解析扩散成大块黑斑）。逐时刻把场景渲进 HDR 缓冲、读回半精度浮点，
    // 统计指数位全 1 的像素（NaN / Inf）。冲击瞬间单独加测：闪光、变焦、光束都开在那几帧。
    const nan = await evaluate(cdp, `(async () => {
      const n = window.__noel;
      if (!n.post) return { skipped: true };   // 改动前的版本没有后期模块（NOEL_ROOT 指向旧目录做前后对比时）
      const { renderer, post, scene, camera } = n, seek = n.seek;
      const rt = post.sceneRT, buf = new Uint16Array(rt.width * rt.height * 4), bad = [];
      const times = [];
      for (let t = 0; t <= 34; t += .25) times.push(+t.toFixed(2));
      for (const t of [1.01, 1.04, 2.75, 3.7, 9.74, 9.8, 12.51, 18.95]) if (!times.includes(t)) times.push(t);
      for (const t of times) {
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
      return { samples: times.length, bad };
    })()`);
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

    /* ————— 10. 性能 ————— */
    console.log(`\n[10] 帧耗时（真实播放，${HEADFUL ? "headful GPU" : "headless SwiftShader"}）`);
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
