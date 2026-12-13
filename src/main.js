import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import {
  clamp01, phaseT, easeOutCubic, easeInOutCubic, easeInOutSine, smoothstep,
  createRng, glowTexture, flareTexture, studioEnv, trailStrip,
} from "./lib.js";
import { PHASE, SHOW_END, UNLOCK_AT, REPLAY_AT } from "./timeline.js";
import { createEditor, createMessage } from "./ui.js";
import { createMusic } from "./music.js";
import { createGifts, GIFT_LAYOUT } from "./gift.js";
import { treeTargets, needleMaterial, createTree } from "./tree.js";
import { createRibbon } from "./ribbon.js";
import { createHeart } from "./heart.js";
import { createSnow, createDust } from "./snow.js";
import { createBackdrop, createMirror } from "./stage.js";

/* ————— 基础 ————— */

const canvas = document.querySelector("#scene");
const loading = document.querySelector("#loading");
const skipBtn = document.querySelector("#skipButton");
const replayBtn = document.querySelector("#replayButton");
const musicBtn = document.querySelector("#musicButton");

const TREE = { y0: 0.55, h: 7.1, r: 2.45, z: -0.25 };   // 树冠底部高度、树高、底半径、树轴
const GIFT_TOP = new THREE.Vector3(GIFT_LAYOUT[0].x, 1.1, GIFT_LAYOUT[0].z);   // 主礼物盒口（树干前方）
const HEART_Y = TREE.y0 + TREE.h + 0.72;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
const glInfo = renderer.getContext().getExtension("WEBGL_debug_renderer_info");
const gpuName = glInfo ? String(renderer.getContext().getParameter(glInfo.UNMASKED_RENDERER_WEBGL)) : "";
const softwareGPU = /swiftshader|llvmpipe|software|basic render/i.test(gpuName);
// 规模档位：桌面 GPU 全量；软件渲染 / 小屏（手机）减量。树形由固定种子决定，减量后不变
const lowEnd = softwareGPU || Math.min(innerWidth, innerHeight) < 700;
const COUNT = lowEnd ? 15000 : 54000, BULBS = lowEnd ? 28 : 84;
// 软件渲染没有 GPU 可用：降低内部分辨率换帧率（画面略糊，但不会卡成幻灯片）
renderer.setPixelRatio(softwareGPU ? .5 : Math.min(devicePixelRatio, 1.75));
const px = renderer.getPixelRatio();
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x010103);
scene.environment = studioEnv(renderer); // 程序化影棚环境：漆面 / 缎面 / 金属的高光来源
scene.environmentIntensity = .6;

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 1.35, 7.8);
scene.add(camera);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.3, 0.55);
composer.addPass(bloom);
// 输出 pass：把线性 HDR（含泛光）做 ACES 色调映射 + sRGB 编码。
// 泛光若直接叠在已色调映射的画面上，高光会糊成白块。
// 末尾的微抖动打乱 8 位量化，暗部的大片渐变（背景光晕）不会出现同心色带。
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ gl_FragColor = texture2D(tDiffuse, vUv);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      gl_FragColor.rgb += (n - .5) / 255.;
    }`,
}));

const controls = new OrbitControls(camera, renderer.domElement);
controls.enabled = false;
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.minDistance = 6;
controls.maxDistance = 30;
controls.maxPolarAngle = 1.62;
controls.minPolarAngle = 0.15;
controls.autoRotateSpeed = 0.45;

/* 三点光：暖主光（左前上）+ 冷粉轮廓光（右后）+ 低强度环境，负责礼物盒 / 彩球 / 树干等实体 */
const keyLight = new THREE.DirectionalLight(0xfff0f5, 1.5); keyLight.position.set(-3, 6, 8); scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xff9cc4, .9); rimLight.position.set(4, 5, -6); scene.add(rimLight);
scene.add(new THREE.HemisphereLight(0x5a2a44, 0x0a0408, .3));

/* ————— 舞台：背景与地面倒影 ————— */

const backdrop = createBackdrop(camera);
const frame = document.querySelector(".scene-frame");
function frameScene() {
  // 布局为主体留出左侧或上方的取景区域，雪花和背景仍覆盖整个视口。
  // 只调整投影，旋转屏幕时保留用户已操作的轨道相机姿态。
  const { width, height } = frame.getBoundingClientRect();
  if (!width || !height) return;
  camera.zoom = Math.min(1, width / height / .85);
  camera.setViewOffset(width, height, 0, 0, innerWidth, innerHeight);
  backdrop.resize(innerWidth / innerHeight);
  // gl_PointSize 不受投影矩阵缩放，小视口需同步缩小粒子，避免叠加过曝。
  const scale = Math.min(700, height * camera.zoom);
  scene.traverse(obj => {
    if (obj.isPoints && obj.material.uniforms?.uScale) obj.material.uniforms.uScale.value = scale;
  });
}
const mirror = createMirror(), useMirror = !lowEnd;   // scale.y = -1 的镜像组：实体被“倒”进地面之下
if (useMirror) scene.add(mirror.group);   // 低端档位（软件渲染 / 小屏）省掉这一倍的绘制

/* ————— 通用贴图与闪光 ————— */

const softTex = glowTexture(), flareTex = flareTexture();

function makeFlash(color) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: softTex, color, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  s.visible = false; scene.add(s); return s;
}
const flashGift = makeFlash(0xffd7e6);
const flashBurst = makeFlash(0xffc2da);
const flashHeart = makeFlash(0xffa9cb);
function flashAt(sprite, t, peak, pos, alpha = 0.9) {
  sprite.visible = t > 0 && t < 1;
  if (!sprite.visible) return;
  sprite.position.copy(pos);
  const s = 0.4 + easeOutCubic(t) * peak;
  sprite.scale.set(s, s, 1);
  // 保留原来的节奏（前 15% 起亮、之后衰减），但两端用 smoothstep 过渡，
  // 去掉 15% 处的折角和首尾的硬切，也避免几个高光在同一帧叠到峰值。
  sprite.material.opacity = smoothstep(0, .15, t) * (1 - smoothstep(.15, 1, t)) * alpha;
}

/* ————— 礼物盒（含树下的小礼物）————— */

const gifts = createGifts(softTex, px);
scene.add(gifts.group);
mirror.add(gifts.group);

/* ————— 光之精灵（螺旋飞行的彗星头）————— */

// 彗星组常驻场景：组里的 PointLight 如果随 visible 切换，会在 3.7s 改变灯光数量，
// 迫使所有受光材质重新编译 shader（实测约 1.3s 的卡顿）。常驻 + intensity 0 即可避免。
const comet = new THREE.Group(); scene.add(comet);
const cometCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: flareTex, color: 0xfff2f7, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
const cometHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xffb9d3, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
comet.add(cometCore, cometHalo);
const cometLight = new THREE.PointLight(0xffc4dc, 0, 10);
comet.add(cometLight);
// 全程一条连续螺旋（解析公式，绝无断点）：起步一圈又大又平，随后逐圈收紧、
// 快速爬升 —— 正是“回旋后螺旋上升”的观感；镜头跟随抬头，螺旋清晰可读。
const SPIRAL = { a0: Math.PI * 1.5, turns: 3.1, r0: 4.3, r1: .8, y0: 1.15, y1: 7.95 };
const COMET_START = PHASE.spiral.start - .05;
function cometPos(s, out) {
  const t = clamp01(s);
  const a = SPIRAL.a0 + easeInOutCubic(t) * SPIRAL.turns * Math.PI * 2;
  const r = SPIRAL.r0 + (SPIRAL.r1 - SPIRAL.r0) * smoothstep(.16, .7, t);
  const y = SPIRAL.y0 + (SPIRAL.y1 - SPIRAL.y0) * smoothstep(.1, .95, t);
  out.set(Math.cos(a) * r, y, TREE.z + Math.sin(a) * r * .82);
  out.lerp(GIFT_TOP, 1 - smoothstep(0, .09, t)); // 起飞瞬间从礼物口自然拉出
  return out;
}
const END = cometPos(1, new THREE.Vector3()).clone();

// 彗尾光带：一条始终朝向镜头的渐隐缎带，只取决于彗星当前位置（纯函数，定格截图也完整）
const trailBand = new THREE.Mesh(trailStrip(Array.from({ length: 481 }, (_, i) => cometPos(i / 480, new THREE.Vector3()))),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uHead: { value: 0 } },
    vertexShader: `
      attribute float aU, aSide; attribute vec3 aTan;
      uniform float uHead;
      varying float vA, vSide;
      void main(){
        float behind = uHead - aU, life = clamp(behind / .46, 0., 1.), on = step(0., behind);
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        vec3 sd = normalize(cross(normalize(normalMatrix * aTan), mv.xyz));   // 垂直于切线与视线
        float depth = max(-mv.z, .1);
        mv.xyz += sd * aSide * (.034 + .0065 * depth) * pow(1. - life, .55) * on;
        vA = pow(1. - life, 1.2) * on; vSide = aSide;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vA, vSide;
      void main(){
        float e = 1. - abs(vSide);
        gl_FragColor = vec4(mix(vec3(1., .45, .72), vec3(1., .93, .98), pow(e, 3.)) * 1.25, pow(e, .7) * vA);
      }`,
  }));
trailBand.frustumCulled = false; trailBand.visible = false; scene.add(trailBand);

/* ————— 彗尾粒子（出生时刻固定，位置是主时钟 T 的纯函数）————— */

const TRAIL_COUNT = 1600;
const trailPos = new Float32Array(TRAIL_COUNT * 3), trailVel = new Float32Array(TRAIL_COUNT * 3);
const trailBirth = new Float32Array(TRAIL_COUNT), trailSeed = new Float32Array(TRAIL_COUNT), trailSize = new Float32Array(TRAIL_COUNT);
{
  // 出生时刻用固定种子沿螺旋铺开，位置只由出生时刻决定 —— 不再每帧用 Math.random 现生粒子。
  // 因此 ?t= 定格、跳过、重播以及不同帧率下看到的彗尾完全一致。
  const rng = createRng(731), span = PHASE.spiral.end - PHASE.spiral.start, v = new THREE.Vector3();
  for (let i = 0; i < TRAIL_COUNT; i++) {
    const i3 = i * 3;
    const birth = PHASE.spiral.start + (i + rng() * .6) / TRAIL_COUNT * span;
    cometPos(easeInOutCubic(clamp01((birth - PHASE.spiral.start) / span)), v);
    trailPos[i3] = v.x + rng.gauss() * .05;
    trailPos[i3 + 1] = v.y + rng.gauss() * .05;
    trailPos[i3 + 2] = v.z + rng.gauss() * .05;
    trailVel[i3] = rng.gauss() * .4;
    trailVel[i3 + 1] = rng.gauss() * .25 + .05;
    trailVel[i3 + 2] = rng.gauss() * .4;
    trailBirth[i] = birth;
    trailSeed[i] = rng() * 10;
    trailSize[i] = .03 + rng() * .05;
  }
}
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
trailGeo.setAttribute("aVel", new THREE.BufferAttribute(trailVel, 3));
trailGeo.setAttribute("aBirth", new THREE.BufferAttribute(trailBirth, 1));
trailGeo.setAttribute("aSeed", new THREE.BufferAttribute(trailSeed, 1));
trailGeo.setAttribute("aSize", new THREE.BufferAttribute(trailSize, 1));
const trailMat = new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uPx: { value: px }, uScale: { value: 700 } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `
    attribute vec3 aVel; attribute float aBirth; attribute float aSeed; attribute float aSize;
    uniform float uTime, uPx, uScale;
    varying float vA; varying float vSeed;
    void main(){
      vSeed = aSeed;
      float age = uTime - aBirth;
      float k = clamp(age / 1.45, 0., 1.);
      vA = age < 0. || k >= 1. ? 0. : (1. - k) * (1. - k);   // age < 0：还没出生（定格 / 重播同样正确）
      vec3 p = position + aVel * age;
      p.y -= 0.35 * age * age;
      vec4 mv = modelViewMatrix * vec4(p, 1.);
      gl_PointSize = vA <= 0. ? 0. : aSize * uScale * uPx / (-mv.z) * (0.5 + 0.5 * (1. - k));
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    varying float vA; varying float vSeed;
    void main(){
      vec2 p = gl_PointCoord * 2. - 1.;
      float d = length(p);
      float a = smoothstep(1., 0., d); a *= a * vA;
      vec3 col = mix(vec3(1., .82, .9), vec3(1.), fract(vSeed * .618));
      gl_FragColor = vec4(col * (0.6 + 0.8 * vA), a);
    }`,
});
const trail = new THREE.Points(trailGeo, trailMat);
trail.frustumCulled = false; scene.add(trail);

/* ————— 缎带与灯串（先建：灯泡位置要喂给针叶着色器）————— */

const ribbon = createRibbon({ TREE, pixelRatio: px, bulbs: BULBS });
scene.add(ribbon.group);
mirror.group.add(ribbon.mirror);

/* ————— 圣诞树：树干 + 彩球 ————— */

// 礼物占位盒（含蝴蝶结高度）：树冠最下几层的枝叶不落进去
const giftZones = GIFT_LAYOUT.map(g => ({ x: g.x, z: g.z, half: g.size * .62, top: g.size * 1.42 }));
const targets = treeTargets(COUNT, TREE, { avoid: giftZones });
const tree = createTree(TREE, targets.anchors);
scene.add(tree.group);
mirror.add(tree.group);

/* ————— 星尘主池：爆散 → 聚拢 → 成树（针叶）————— */

const pos = new Float32Array(targets.pos), colArr = targets.col, sizeArr = targets.size, seedArr = targets.seed;
const disk = new Float32Array(COUNT * 3), blob = new Float32Array(COUNT * 3), delay = targets.delay;
{
  const rng = createRng(88);
  for (let i = 0; i < COUNT; i++) {
    const i3 = i * 3;
    // 爆散目标：一个扁平的星尘盘
    const da = rng() * Math.PI * 2, dr = (1.2 + rng() * 6) * (.55 + .45 * rng());
    disk[i3] = Math.cos(da) * dr;
    disk[i3 + 1] = 2.2 + rng() * 1.6 + rng.gauss() * .35;
    disk[i3 + 2] = Math.sin(da) * dr * .8;
    // 聚拢目标：树轴上的光云
    blob[i3] = rng.gauss() * 1.5;
    blob[i3 + 1] = 3.3 + rng.gauss() * .95;
    blob[i3 + 2] = TREE.z + rng.gauss() * 1.5;
  }
}

const poolGeo = new THREE.BufferGeometry();
poolGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
poolGeo.setAttribute("aColor", new THREE.BufferAttribute(colArr, 3));
poolGeo.setAttribute("aSize", new THREE.BufferAttribute(sizeArr, 1));
poolGeo.setAttribute("aSeed", new THREE.BufferAttribute(seedArr, 1));
poolGeo.setAttribute("aKind", new THREE.BufferAttribute(targets.kind, 1));
poolGeo.setAttribute("aDir", new THREE.BufferAttribute(targets.dir, 3));
poolGeo.setAttribute("aDelay", new THREE.BufferAttribute(delay, 1));
poolGeo.setAttribute("aDisk", new THREE.BufferAttribute(disk, 3));
poolGeo.setAttribute("aBlob", new THREE.BufferAttribute(blob, 3));

const poolMats = [
  needleMaterial({ bulbs: ribbon.light, pixelRatio: px, end: END, treeZ: TREE.z }),
  needleMaterial({ bulbs: ribbon.light, pixelRatio: px, end: END, treeZ: TREE.z, mirror: true }),
];
const pool = new THREE.Points(poolGeo, poolMats[0]);
pool.frustumCulled = false; pool.visible = false; pool.renderOrder = 2;
scene.add(pool);
const poolTwin = new THREE.Points(poolGeo, poolMats[1]);   // 地面倒影
poolTwin.frustumCulled = false; poolTwin.renderOrder = 2;
mirror.addTwin(pool, poolTwin);

/* ————— 树尖爱心 ————— */

const heart = createHeart({ count: lowEnd ? 1500 : 3200, pixelRatio: px, softTex });
heart.group.position.set(0, HEART_Y, TREE.z);
scene.add(heart.group);
mirror.group.add(heart.mirror);   // 倒影孪生体自己跟随爱心的位置 / 摇转 / 心跳

/* ————— 雪 与 远景星尘 ————— */

const snow = createSnow({ count: lowEnd ? 900 : 1800, pixelRatio: px });
scene.add(snow.points);
const dust = createDust({ pixelRatio: px });
scene.add(dust.points);
frameScene();
new ResizeObserver(frameScene).observe(frame);

/* ————— 镜头编排 ————— */

const CAM_KEYS = [
  // t, px, py, pz, lx, ly, lz
  [0,    0,   1.35, 7.8,   0, 0.95, 0.5],
  [2.4,  0,   1.5,  6.9,   0, 1.05, 0.5],
  [3.7,  0,   2.4,  8.6,   0, 1.6,  0.1],
  [5.7,  0,   3.3,  10.6,  0, 3.0,  0],
  [7.9,  0,   4.4,  12.2,  0, 4.6,  0],
  [9.7,  0,   5.1,  13.2,  0, 5.5,  0],
  [11.1, 0,   4.4,  14.6,  0, 3.3, -0.1],
  [12.7, 0,   4.6,  14.6,  0, 3.7,  -0.2],
  [15.9, 0,   4.75, 14.5,  0, 4.25, -0.25],
  [18.5, 1.5, 4.85, 14.1,  0, 4.5,  -0.25],
  [19.7, 1.0, 4.8,  14.3,  0, 4.4,  -0.25],
  [23.2, 0.45, 4.7, 14.4,  0, 4.27, -0.25],
];
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function sampleCamera(T) {
  let i = 0;
  while (i < CAM_KEYS.length - 2 && T >= CAM_KEYS[i + 1][0]) i++;
  const a = CAM_KEYS[i], b = CAM_KEYS[i + 1];
  const e = easeInOutSine(clamp01((T - a[0]) / (b[0] - a[0])));
  camPos.set(
    a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, a[3] + (b[3] - a[3]) * e,
  );
  camLook.set(
    a[4] + (b[4] - a[4]) * e, a[5] + (b[5] - a[5]) * e, a[6] + (b[6] - a[6]) * e,
  );
}

/* ————— UI 与主循环 ————— */

const editor = createEditor(document.querySelector("#editor"));
const message = createMessage(document.querySelector("#message"));

const qs = new URLSearchParams(location.search);
let T = 0;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
if (reduceMotion) T = REPLAY_AT + 1;
const tParam = parseFloat(qs.get("t"));
if (!Number.isNaN(tParam)) T = tParam;
const paused = qs.has("pause");
if (paused || reduceMotion) skipBtn.classList.add("hidden");

let unlocked = false;
let freeCam = false;

skipBtn.addEventListener("click", () => {
  T = Math.max(T, SHOW_END); // 星尘位置由 uS2/uG2/uForm 在着色器里解析求值，跳过后自然落到成树终态
});
replayBtn.addEventListener("click", () => {
  T = 0; unlocked = false;
  controls.enabled = false; controls.autoRotate = false;
});

/* 背景音乐：页面加载即尝试播放，被浏览器拦截时首次点击自动恢复 */
const music = createMusic();
musicBtn.addEventListener("click", () => {
  const on = music.toggle();
  musicBtn.textContent = on ? "♪ 音乐" : "♪ 已静音";
  musicBtn.classList.toggle("off", !on);
});
music.tryStart();
window.__noelMusic = music; // 调试用

const clock = new THREE.Clock();
const tmp = new THREE.Vector3();
const perf = { frames: [] };                 // ?debug 时记录每帧 [耗时 ms, 时间线 T]，供性能测试读取
const perfOn = qs.has("debug");

// 一帧的场景状态：只由主时钟 T 决定。主循环和 ?debug 的 sample(t) 共用这段代码，
// 所以自动化检查得到的数值与真实播放完全一致，也不会随帧率漂移。
function updateScene(T) {
  /* 礼物盒 */
  gifts.update(T);
  const tOpen = phaseT(PHASE.open, T);
  // 泛光先起，礼物闪光等盒盖抬起后再达到峰值。
  flashAt(flashGift, clamp01((tOpen - .32) / .68), 3.2, GIFT_TOP, .25);

  /* 光之精灵与彗尾 */
  const tS = phaseT(PHASE.spiral, T);
  const cometActive = T >= COMET_START && T < PHASE.spiral.end;
  trailBand.visible = cometActive;
  if (cometActive) {
    const s = easeInOutCubic(tS);
    cometPos(s, tmp);
    comet.position.copy(tmp);
    const op = clamp01((T - PHASE.spiral.start) / .35) * (tS > .88 ? 1 - (tS - .88) / .12 : 1);
    const pulse = 1 + Math.sin(T * 9) * .12;
    cometCore.material.opacity = op;
    cometHalo.material.opacity = op * .6;
    cometCore.scale.set(1.05 * pulse, 1.05 * pulse, 1);
    cometHalo.scale.set(1.9 * pulse, 1.9 * pulse, 1);
    cometCore.material.rotation = T * .5;
    cometLight.intensity = 9 * op;
    trailBand.material.uniforms.uHead.value = s;
  } else {
    cometCore.material.opacity = 0; cometHalo.material.opacity = 0;
    cometLight.intensity = 0;
  }
  trail.visible = T >= PHASE.spiral.start && T < PHASE.spiral.end + 1.45;
  trailMat.uniforms.uTime.value = T;

  /* 星尘主池 */
  const formT = phaseT(PHASE.form, T);
  pool.visible = T >= PHASE.scatter.start - .01;
  poolTwin.visible = pool.visible;
  if (pool.visible) {
    const s2 = easeOutCubic(phaseT(PHASE.scatter, T));
    const g2 = easeInOutCubic(phaseT(PHASE.gather, T));
    for (const m of poolMats) {
      m.uniforms.uTime.value = T; m.uniforms.uForm.value = formT;
      m.uniforms.uS2.value = s2; m.uniforms.uG2.value = g2;
      m.uniforms.uRibbonLit.value = T > PHASE.ribbon.start;
      m.uniforms.uFade.value = .35 + .65 * clamp01((T - PHASE.scatter.start) / 1.2);
    }
  }

  flashAt(flashBurst, clamp01(phaseT(PHASE.scatter, T) / .7), 8, END);

  /* 树、缎带灯串、爱心 */
  tree.update(T);
  ribbon.update(T);
  heart.update(T);
  const tH = phaseT(PHASE.heart, T);
  flashAt(flashHeart, clamp01(tH / .5), 3, heart.group.position);

  /* 雪 */
  snow.update(T, clamp01((T - SHOW_END) / 2.6));
  dust.update(T);
  if (useMirror) mirror.sync();

  /* 泛光节奏：每个增强都带平滑包络，时间线边界处不出现亮度阶跃 */
  let b = .55 + .03 * smoothstep(PHASE.idle.start, PHASE.idle.end, T);
  if (T > PHASE.open.start) b += .4 * smoothstep(0, .28, tOpen) * Math.pow(1 - tOpen, 2);
  if (T > PHASE.scatter.start) {
    const ts = phaseT(PHASE.scatter, T);
    b += .7 * smoothstep(0, .3, ts) * Math.pow(1 - ts, 1.6);
  }
  if (T > PHASE.heart.start) b += .35 * smoothstep(0, .25, tH) * Math.pow(1 - tH, 2);
  bloom.strength = b;
}

function updateCamera(T) {
  if (!unlocked && T >= UNLOCK_AT) {
    // 直接进入终章或跨过解锁时间时，也要从终场机位开始环绕。
    sampleCamera(T);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    unlocked = true;
    controls.enabled = true;
    controls.autoRotate = true;
    controls.target.copy(camLook);
    controls.update();
  }
  if (unlocked) {
    controls.update();
  } else if (!freeCam) {
    sampleCamera(T);
    const { start, end } = PHASE.spiral;
    if (T > start && T < end) {
      const blendDuration = .45;
      const fadeIn = smoothstep(start, start + blendDuration, T);
      const fadeOut = 1 - smoothstep(end - blendDuration, end, T);
      cometPos(easeInOutCubic(phaseT(PHASE.spiral, T)), tmp);
      camLook.lerp(tmp, .45 * fadeIn * fadeOut);
    }
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }
}

function renderFrame() {
  editor.sync(T);
  message.sync(T);
  skipBtn.classList.toggle("hidden", paused || !(T > .6 && T < SHOW_END - .3));
  replayBtn.classList.toggle("hidden", T < REPLAY_AT);

  updateScene(T);
  updateCamera(T);
  composer.render();
}

function animate() {
  requestAnimationFrame(animate);
  const raw = clock.getDelta();
  const dt = Math.min(raw, .25); // 单帧最多推进 250ms，避免切标签后画面瞬移
  if (!paused) T += dt;
  if (perfOn) {
    perf.frames.push([raw * 1000, T]);
    if (perf.frames.length > 2400) perf.frames.shift();
  }
  renderFrame();
}
// 用实际的 HDR 管线预热各阶段首次出现的光效。光带早于彗尾粒子，
// 丝带完成后牵引光会关闭，终章也可能通过“跳过”直接进入。
for (const warmupT of [
  0, PHASE.open.start + .55, COMET_START, PHASE.spiral.start + .5,
  PHASE.scatter.start + .25, PHASE.form.end, PHASE.ribbon.start + .3,
  PHASE.heart.start + .3, SHOW_END + .5,
]) {
  updateScene(warmupT);
  updateCamera(warmupT);
  composer.render();
}
// 等首批绘制完成再启动时钟，避免驱动的首次绘制开销进入播放阶段。
renderer.getContext().finish();
if (softwareGPU) {
  renderFrame();
  loading.remove();
  // 先呈现静止的开场画面，等浏览器完成首次合成再启动时间线。
  const revealedAt = performance.now();
  let previousFrame = revealedAt;
  requestAnimationFrame(function waitForFirstPaint(now) {
    const elapsed = now - revealedAt;
    if (elapsed >= 2000 || (elapsed >= 120 && now - previousFrame <= 50)) animate();
    else {
      previousFrame = now;
      requestAnimationFrame(waitForFirstPaint);
    }
  });
} else {
  setTimeout(() => loading.classList.add("hidden"), 900);
  animate();
}

addEventListener("resize", () => {
  frameScene();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

window.__noelBooted = true; // 供加载提示脚本确认 3D 引擎已就绪
window.__debugComet = s => { // 调试探针：采样彗星轨迹
  const v = cometPos(s, new THREE.Vector3());
  return { x: +v.x.toFixed(2), y: +v.y.toFixed(2), z: +v.z.toFixed(2) };
};
if (qs.has("debug")) window.__noel = { // 仅 ?debug 时暴露，供运行中调灯光 / 泛光 / 机位
  THREE, scene, camera, renderer, composer, bloom, controls, gifts, pool, perf,
  seek: t => { T = t; },
  get T() { return T; },
  free: v => { freeCam = !!v; },
  // 逐帧检查用：按给定的 T 跑一遍场景状态（不渲染、不改播放进度），返回可断言的数值。
  sample: t => {
    const prev = T;
    T = t;
    const t0 = performance.now();
    updateScene(t);
    const ms = performance.now() - t0;
    const out = { ...gifts.probe(), bloom: bloom.strength, T: t, ms };
    T = prev;
    // 采样会写星尘 / 树 / 雪等状态；按主循环当前的 T 再算一遍，避免污染正在显示的画面
    updateScene(prev);
    return out;
  },
};
