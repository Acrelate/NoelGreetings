import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { PHASE, SHOW_END, UNLOCK_AT, REPLAY_AT } from "./timeline.js";
import { createEditor, createMessage } from "./ui.js";
import { createMusic } from "./music.js";

/* ————— 基础 ————— */

const canvas = document.querySelector("#scene");
const loading = document.querySelector("#loading");
const skipBtn = document.querySelector("#skipButton");
const replayBtn = document.querySelector("#replayButton");
const musicBtn = document.querySelector("#musicButton");

const TREE = { y0: 0.55, h: 7.1, r: 2.45, z: -0.25 };   // 树的尺寸与位置
const GIFT_POS = new THREE.Vector3(0, 0, 0.12);
const GIFT_TOP = new THREE.Vector3(0, 1.1, 0.12);
const HEART_Y = TREE.y0 + TREE.h + 0.65;

const clamp01 = x => Math.max(0, Math.min(1, x));
const rand = (a, b) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const phaseT = (p, T) => clamp01((T - p.start) / (p.end - p.start));
const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeInOutSine = t => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOutBack = t => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
const glInfo = renderer.getContext().getExtension("WEBGL_debug_renderer_info");
const gpuName = glInfo ? String(renderer.getContext().getParameter(glInfo.UNMASKED_RENDERER_WEBGL)) : "";
const softwareGPU = /swiftshader|llvmpipe|software|basic render/i.test(gpuName);
renderer.setPixelRatio(Math.min(devicePixelRatio, softwareGPU ? 1 : 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

// 粒子规模：桌面 GPU 全量，软件渲染/小屏酌情减半
const COUNT = softwareGPU || Math.min(innerWidth, innerHeight) < 700 ? 14000 : 26000;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x010103);

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 1.35, 7.8);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.75, 0.5, 0.32);
composer.addPass(bloom);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enabled = false;
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.minDistance = 6;
controls.maxDistance = 30;
controls.maxPolarAngle = 1.62;
controls.minPolarAngle = 0.15;
controls.autoRotateSpeed = 0.45;

scene.add(new THREE.AmbientLight(0x33202c, 2));
const fill = new THREE.DirectionalLight(0xffdce8, 0.8);
fill.position.set(2, 6, 8);
scene.add(fill);

/* ————— 通用贴图与闪光 ————— */

function glowTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.25, "rgba(255,219,234,0.55)");
  grd.addColorStop(1, "rgba(255,170,205,0)");
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const softTex = glowTexture();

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
function flashAt(sprite, t, peak, pos) {
  sprite.visible = t > 0 && t < 1;
  if (!sprite.visible) return;
  sprite.position.copy(pos);
  const s = 0.4 + easeOutCubic(t) * peak;
  sprite.scale.set(s, s, 1);
  sprite.material.opacity = (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85) * 0.9;
}

/* ————— 礼物盒 ————— */

const gift = new THREE.Group();
gift.position.copy(GIFT_POS);
gift.scale.setScalar(0.001);
scene.add(gift);

const pearl = new THREE.MeshStandardMaterial({ color: 0xfdf6fa, roughness: .3, metalness: .04, emissive: 0xff9fc0, emissiveIntensity: .24 });
const pinkBand = new THREE.MeshStandardMaterial({ color: 0xffb9cf, roughness: .28, metalness: .08, emissive: 0xff6fa6, emissiveIntensity: .7 });

const box = new THREE.Mesh(new THREE.BoxGeometry(1, .74, 1), pearl);
box.position.y = .37; gift.add(box);
const bandV = new THREE.Mesh(new THREE.BoxGeometry(.17, .76, 1.05), pinkBand); bandV.position.y = .37; gift.add(bandV);
const bandH = new THREE.Mesh(new THREE.BoxGeometry(1.05, .76, .17), pinkBand); bandH.position.y = .37; gift.add(bandH);

const lid = new THREE.Group(); gift.add(lid); // 开盖时整体抬起倾斜并淡出
const lidMat = pearl.clone(); lidMat.transparent = true;
const lidBandMat = pinkBand.clone(); lidBandMat.transparent = true;
const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1.16, .2, 1.16), lidMat); lidMesh.position.y = .85; lid.add(lidMesh);
const lidBandV = new THREE.Mesh(new THREE.BoxGeometry(.19, .22, 1.2), lidBandMat); lidBandV.position.y = .85; lid.add(lidBandV);
const lidBandH = new THREE.Mesh(new THREE.BoxGeometry(1.2, .22, .19), lidBandMat); lidBandH.position.y = .85; lid.add(lidBandH);
// 蝴蝶结：两个饱满的环 + 中心结 + 两侧飘带
for (const sx of [-1, 1]) {
  const loop = new THREE.Mesh(new THREE.TorusGeometry(.16, .042, 12, 28), lidBandMat);
  loop.position.set(sx * .15, 1.03, 0);
  loop.rotation.set(-.12, sx * .3, sx * 1.15);
  loop.scale.set(1, .74, 1);
  lid.add(loop);
}
const knot = new THREE.Mesh(new THREE.SphereGeometry(.065, 14, 12), lidBandMat);
knot.scale.set(1, .85, 1); knot.position.y = 1.0; lid.add(knot);
for (const sx of [-1, 1]) {
  const tail = new THREE.Mesh(new THREE.BoxGeometry(.065, .3, .02), lidBandMat);
  tail.position.set(sx * .11, .8, .1);
  tail.rotation.set(.12, 0, sx * .16);
  tail.rotation.y = sx * .12;
  lid.add(tail);
}

const giftLight = new THREE.PointLight(0xffb6cf, 0, 7);
giftLight.position.y = .6; gift.add(giftLight);

// 礼物盒背后的柔光光晕，让盒子在纯黑里“发亮”
const giftHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xff9ec2, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
giftHalo.scale.set(3.6, 3.6, 1);
gift.add(giftHalo);
const haloCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xfff1f6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
haloCore.scale.set(1.7, 1.7, 1);
gift.add(haloCore);

const groundGlow = new THREE.Mesh(
  new THREE.PlaneGeometry(10, 10),
  new THREE.MeshBasicMaterial({ map: softTex, color: 0xff8fb4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
);
groundGlow.rotation.x = -Math.PI / 2; groundGlow.position.y = .01;
scene.add(groundGlow);

const ringWave = new THREE.Mesh(
  new THREE.RingGeometry(.96, 1, 80),
  new THREE.MeshBasicMaterial({ color: 0xffa1c2, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
);
ringWave.rotation.x = -Math.PI / 2; ringWave.position.y = .02;
scene.add(ringWave);

/* ————— 光之精灵（螺旋飞行的彗星头）————— */

const comet = new THREE.Group(); comet.visible = false; scene.add(comet);
const cometCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xfff2f7, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
const cometHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xffb9d3, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
comet.add(cometCore, cometHalo);
const cometLight = new THREE.PointLight(0xffc4dc, 0, 10);
comet.add(cometLight);
// 全程一条连续螺旋（解析公式，绝无断点）：起步一圈又大又平，随后逐圈收紧、
// 快速爬升 —— 正是“回旋后螺旋上升”的观感；镜头跟随抬头，螺旋清晰可读。
const SPIRAL = { a0: Math.PI * 1.5, turns: 3.1, r0: 4.3, r1: .8, y0: 1.15, y1: 7.95 };
function cometPos(s, out) {
  const t = clamp01(s);
  const a = SPIRAL.a0 + easeInOutCubic(t) * SPIRAL.turns * Math.PI * 2;
  const r = SPIRAL.r0 + (SPIRAL.r1 - SPIRAL.r0) * smoothstep(.16, .7, t);
  const y = SPIRAL.y0 + (SPIRAL.y1 - SPIRAL.y0) * smoothstep(.1, .95, t);
  out.set(Math.cos(a) * r, y, TREE.z + Math.sin(a) * r * .82);
  out.lerp(GIFT_TOP, 1 - smoothstep(0, .09, t)); // 起飞瞬间从礼物口自然拉出
  return out;
}

/* ————— 彗尾粒子（出生时间驱动，GPU 内消散）————— */

const TRAIL_COUNT = 1600;
const trailPos = new Float32Array(TRAIL_COUNT * 3), trailVel = new Float32Array(TRAIL_COUNT * 3);
const trailBirth = new Float32Array(TRAIL_COUNT).fill(-99), trailSeed = new Float32Array(TRAIL_COUNT), trailSize = new Float32Array(TRAIL_COUNT);
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage));
trailGeo.setAttribute("aVel", new THREE.BufferAttribute(trailVel, 3).setUsage(THREE.DynamicDrawUsage));
trailGeo.setAttribute("aBirth", new THREE.BufferAttribute(trailBirth, 1).setUsage(THREE.DynamicDrawUsage));
trailGeo.setAttribute("aSeed", new THREE.BufferAttribute(trailSeed, 1));
trailGeo.setAttribute("aSize", new THREE.BufferAttribute(trailSize, 1));
const trailMat = new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uScale: { value: 700 } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `
    attribute vec3 aVel; attribute float aBirth; attribute float aSeed; attribute float aSize;
    uniform float uTime, uPx, uScale;
    varying float vA; varying float vSeed;
    void main(){
      vSeed = aSeed;
      float age = uTime - aBirth;
      float k = clamp(age / 1.45, 0., 1.);
      vA = k >= 1. ? 0. : (1. - k) * (1. - k);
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
let trailIdx = 0;

/* ————— 星尘主池：爆散 → 聚拢 → 成树 ————— */

const pos = new Float32Array(COUNT * 3), colArr = new Float32Array(COUNT * 3);
const sizeArr = new Float32Array(COUNT), seedArr = new Float32Array(COUNT), starArr = new Float32Array(COUNT);
const disk = new Float32Array(COUNT * 3), blob = new Float32Array(COUNT * 3), tree = new Float32Array(COUNT * 3);
const delay = new Float32Array(COUNT);

const END = cometPos(1, new THREE.Vector3()).clone();

for (let i = 0; i < COUNT; i++) {
  const i3 = i * 3;
  const r01 = Math.random();
  let rC, gC, bC;
  if (r01 < .55)      { rC = 1;    gC = .94; bC = .97; } // 银白
  else if (r01 < .85) { rC = 1;    gC = .74; bC = .86; } // 浅粉
  else                { rC = 1;    gC = .52; bC = .75; } // 深粉
  const jit = gauss() * .04;
  colArr[i3] = rC + jit; colArr[i3 + 1] = gC + jit * .7; colArr[i3 + 2] = bC + jit;
  sizeArr[i] = rand(.026, .06); seedArr[i] = Math.random() * 20; delay[i] = Math.random();

  let x, y, z;
  if (i % 64 === 0) {       // 少量更亮的大星
    sizeArr[i] = rand(.1, .15); starArr[i] = 1;
    colArr[i3] = 1; colArr[i3 + 1] = .85; colArr[i3 + 2] = .92;
  }
  if (i % 17 === 0) {       // 树底的光尘
    const a = Math.random() * Math.PI * 2, r = rand(.7, 3.9);
    x = Math.cos(a) * r; z = Math.sin(a) * r + TREE.z * .5; y = rand(.02, .1);
    sizeArr[i] = Math.min(sizeArr[i], .05);
  } else if (i % 83 === 0) { // 树尖的一撮
    x = gauss() * .3; y = TREE.y0 + TREE.h + gauss() * .22; z = TREE.z + gauss() * .3;
  } else {                   // 层叠杉叶：分层圆盘 + 外缘下垂
    const tf = Math.random();
    const tr = TREE.r * (1 - tf) + .05;
    const r = tr * (.28 + .72 * Math.sqrt(Math.random()));
    const a = Math.random() * Math.PI * 2;
    const droop = Math.pow(r / Math.max(tr, .02), 2) * .17 * (1 - tf * .55);
    x = Math.cos(a) * r + gauss() * .05;
    z = Math.sin(a) * r + gauss() * .05 + TREE.z;
    y = TREE.y0 + tf * TREE.h - droop + gauss() * .055;
  }
  tree[i3] = x; tree[i3 + 1] = y; tree[i3 + 2] = z;

  // 爆散目标：一个扁平的星尘盘
  const da = Math.random() * Math.PI * 2, dr = rand(1.2, 7.2) * (.55 + .45 * Math.random());
  disk[i3] = Math.cos(da) * dr;
  disk[i3 + 1] = 2.2 + Math.random() * 1.6 + gauss() * .35;
  disk[i3 + 2] = Math.sin(da) * dr * .8;

  // 聚拢目标：树轴上的光云
  blob[i3] = gauss() * 1.5;
  blob[i3 + 1] = 3.3 + gauss() * .95;
  blob[i3 + 2] = TREE.z + gauss() * 1.5;

  pos[i3] = END.x; pos[i3 + 1] = END.y; pos[i3 + 2] = END.z;
}

const poolGeo = new THREE.BufferGeometry();
poolGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
poolGeo.setAttribute("aColor", new THREE.BufferAttribute(colArr, 3));
poolGeo.setAttribute("aSize", new THREE.BufferAttribute(sizeArr, 1));
poolGeo.setAttribute("aSeed", new THREE.BufferAttribute(seedArr, 1));
poolGeo.setAttribute("aStar", new THREE.BufferAttribute(starArr, 1));

function sparkleMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uScale: { value: 700 }, uFade: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aColor; attribute float aSize; attribute float aSeed; attribute float aStar;
      uniform float uTime, uPx, uScale, uFade;
      varying vec3 vC; varying float vTw; varying float vStar;
      void main(){
        vC = aColor; vStar = aStar;
        float tw = 0.42 + 0.33 * sin(uTime * (1.2 + fract(aSeed) * 1.8) + aSeed * 13.7);
        float pulse = pow(max(0., sin(uTime * (0.7 + fract(aSeed * .37) * .9) + aSeed * 5.1)), 10.);
        vTw = (tw + pulse * 1.3) * uFade;
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        gl_PointSize = aSize * uScale * uPx / (-mv.z) * (1. + pulse * .9) * (aStar > .5 ? 1.8 : 1.);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vC; varying float vTw; varying float vStar;
      void main(){
        vec2 p = gl_PointCoord * 2. - 1.;
        float d = length(p);
        float g = smoothstep(1., 0., d);
        float a = g * g * vTw;
        if (a < .003) discard;
        if (vStar > .5) {
          float c = max(0., 1. - abs(p.x) * 7.) * max(0., 1. - d)
                  + max(0., 1. - abs(p.y) * 7.) * max(0., 1. - d);
          a += c * .5 * vTw;
        }
        gl_FragColor = vec4(vC * (0.45 + 0.6 * vTw), a);
      }`,
  });
}
const poolMat = sparkleMaterial();
const pool = new THREE.Points(poolGeo, poolMat);
pool.frustumCulled = false; pool.visible = false;
scene.add(pool);

function updatePool(T) {
  const s2 = easeOutCubic(phaseT(PHASE.scatter, T));
  const g2 = easeInOutCubic(phaseT(PHASE.gather, T));
  const formT = phaseT(PHASE.form, T);
  const ga = (1 - g2) * 2.4, gca = Math.cos(ga), gsa = Math.sin(ga);
  const cz = TREE.z;
  for (let i = 0; i < COUNT; i++) {
    const i3 = i * 3;
    let px = END.x + (disk[i3] - END.x) * s2;
    let py = END.y + (disk[i3 + 1] - END.y) * s2;
    let pz = END.z + (disk[i3 + 2] - END.z) * s2;
    if (g2 > 0) { // 盘 → 光云，带旋涡
      const bx = blob[i3], bz = blob[i3 + 2];
      const rx = bx * gca - (bz - cz) * gsa;
      const rz = cz + bx * gsa + (bz - cz) * gca;
      px += (rx - px) * g2; py += (blob[i3 + 1] - py) * g2; pz += (rz - pz) * g2;
    }
    const w = clamp01((formT - delay[i] * .45) / .55);
    if (w > 0) { // 光云 → 树，逐粒子错峰旋入
      const f = easeInOutCubic(w);
      const fa = (1 - f) * 1.9, fca = Math.cos(fa), fsa = Math.sin(fa);
      const tx = tree[i3], tz = tree[i3 + 2];
      const rx2 = tx * fca - (tz - cz) * fsa;
      const rz2 = cz + tx * fsa + (tz - cz) * fca;
      px += (rx2 - px) * f; py += (tree[i3 + 1] - py) * f; pz += (rz2 - pz) * f;
    }
    pos[i3] = px; pos[i3 + 1] = py; pos[i3 + 2] = pz;
  }
  poolGeo.attributes.position.needsUpdate = true;
}

/* ————— 丝带 ————— */

const ribbonPts = [];
for (let i = 0; i <= 360; i++) {
  const t = i / 360, y = .95 + t * 5.8;
  const r = TREE.r * (1 - (y - TREE.y0) / TREE.h) + .16;
  const a = t * 4.3 * Math.PI * 2 + .6;
  ribbonPts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r + TREE.z));
}
const ribbonCurve = new THREE.CatmullRomCurve3(ribbonPts);
const ribbonMat = new THREE.ShaderMaterial({
  uniforms: { uProgress: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color(0xff8fb8) } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: `
    uniform float uProgress, uTime; uniform vec3 uColor;
    varying vec2 vUv;
    void main(){
      if (vUv.x > uProgress) discard;
      float lead = uProgress < 1. ? smoothstep(.85, 1., vUv.x / uProgress) * 1.4 : 0.;
      float pulse = .8 + .3 * sin(uTime * 2.2 + vUv.x * 14.);
      vec3 col = mix(uColor * 1.7, vec3(1., .9, .96), .4) * (1.1 + lead) * pulse;
      gl_FragColor = vec4(col, .85);
    }`,
});
const ribbon = new THREE.Mesh(new THREE.TubeGeometry(ribbonCurve, 640, .05, 8, false), ribbonMat);
ribbon.visible = false;
scene.add(ribbon);

const runner = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xffd1e3, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
runner.visible = false; scene.add(runner);

/* ————— 树尖爱心 ————— */

const HEART_COUNT = 720;
const heartPos = new Float32Array(HEART_COUNT * 3), heartCol = new Float32Array(HEART_COUNT * 3);
const heartSize = new Float32Array(HEART_COUNT), heartSeed = new Float32Array(HEART_COUNT), heartStar = new Float32Array(HEART_COUNT);
const HS = 0.043;
for (let i = 0; i < HEART_COUNT; i++) {
  const u = Math.random() * Math.PI * 2;
  const hx = 16 * Math.pow(Math.sin(u), 3);
  const hy = 13 * Math.cos(u) - 5 * Math.cos(2 * u) - 2 * Math.cos(3 * u) - Math.cos(4 * u) + 4;
  const f = Math.random() < .55 ? 1 : .15 + .85 * Math.sqrt(Math.random());
  const i3 = i * 3;
  heartPos[i3] = hx * HS * f;
  heartPos[i3 + 1] = hy * HS * f;
  heartPos[i3 + 2] = gauss() * .05;
  const pink = Math.random();
  if (pink < .5)      { heartCol[i3] = 1; heartCol[i3 + 1] = .72; heartCol[i3 + 2] = .84; }
  else if (pink < .9) { heartCol[i3] = 1; heartCol[i3 + 1] = .55; heartCol[i3 + 2] = .76; }
  else                { heartCol[i3] = 1; heartCol[i3 + 1] = .9;  heartCol[i3 + 2] = .94; }
  heartSize[i] = rand(.035, .07);
  if (i % 40 === 0) { heartSize[i] = rand(.1, .14); heartStar[i] = 1; }
  heartSeed[i] = Math.random() * 20;
}
const heartGeo = new THREE.BufferGeometry();
heartGeo.setAttribute("position", new THREE.BufferAttribute(heartPos, 3));
heartGeo.setAttribute("aColor", new THREE.BufferAttribute(heartCol, 3));
heartGeo.setAttribute("aSize", new THREE.BufferAttribute(heartSize, 1));
heartGeo.setAttribute("aSeed", new THREE.BufferAttribute(heartSeed, 1));
heartGeo.setAttribute("aStar", new THREE.BufferAttribute(heartStar, 1));
const heartMat = sparkleMaterial();
const heart = new THREE.Points(heartGeo, heartMat);
heart.frustumCulled = false; heart.visible = false;
heart.position.set(0, HEART_Y, TREE.z);
scene.add(heart);

const heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xff9ec4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
heartGlow.scale.set(1.6, 1.6, 1); heartGlow.visible = false;
heart.add(heartGlow);

/* ————— 雪 与 远景星尘 ————— */

const SNOW_COUNT = 1500;
const snowPos = new Float32Array(SNOW_COUNT * 3), snowSpd = new Float32Array(SNOW_COUNT), snowPh = new Float32Array(SNOW_COUNT);
for (let i = 0; i < SNOW_COUNT; i++) {
  snowPos[i * 3] = rand(-15, 15); snowPos[i * 3 + 1] = rand(0, 13); snowPos[i * 3 + 2] = rand(-9, 9);
  snowSpd[i] = rand(.4, 1.2); snowPh[i] = rand(0, 6.28);
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3).setUsage(THREE.DynamicDrawUsage));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
  map: softTex, color: 0xf9edf3, size: .085, transparent: true, opacity: 0, depthWrite: false,
}));
snow.frustumCulled = false; scene.add(snow);

const dustPos = new Float32Array(400 * 3);
for (let i = 0; i < 400; i++) {
  const a = rand(0, Math.PI * 2), r = rand(16, 26), y = rand(2, 16);
  dustPos[i * 3] = Math.cos(a) * r; dustPos[i * 3 + 1] = y; dustPos[i * 3 + 2] = Math.sin(a) * r;
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
  map: softTex, color: 0xcfd8e6, size: .05, transparent: true, opacity: .15, depthWrite: false, blending: THREE.AdditiveBlending,
}));
dust.frustumCulled = false; scene.add(dust);

/* ————— 镜头编排 ————— */

const CAM_KEYS = [
  // t, px, py, pz, lx, ly, lz
  [0,    0,   1.35, 7.8,   0, 0.95, 0.3],
  [2.4,  0,   1.5,  6.9,   0, 1.05, 0.2],
  [3.7,  0,   2.4,  8.6,   0, 1.6,  0],
  [5.7,  0,   3.3,  10.6,  0, 3.0,  0],
  [7.9,  0,   4.4,  12.2,  0, 4.6,  0],
  [9.7,  0,   5.1,  13.2,  0, 5.5,  0],
  [11.1, 0,   4.4,  14.6,  0, 3.3, -0.1],
  [12.7, 0,   4.6,  15.0,  0, 3.6, -0.2],
  [15.9, 0,   5.0,  15.9,  0, 4.05, -0.25],
  [18.5, 1.7, 5.2,  15.4,  0, 4.35, -0.25],
  [19.7, 1.1, 5.2,  15.6,  0, 4.2,  -0.25],
  [23.2, 0.5, 5.3,  15.7,  0, 4.2,  -0.25],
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
  const fit = Math.min(Math.max(1.15 / camera.aspect, 1), 1.45); // 竖屏时拉远镜头
  camPos.sub(camLook).multiplyScalar(fit).add(camLook);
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

if (T >= PHASE.scatter.start) updatePool(T);
if (T >= UNLOCK_AT) { // 直接从终章进入（如 reduce-motion 或调试参数）时先摆好机位
  sampleCamera(T);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}
let unlocked = false;
let lastS = null;

skipBtn.addEventListener("click", () => {
  const jumped = T < SHOW_END;
  T = Math.max(T, SHOW_END);
  if (jumped) updatePool(T); // 跳过时把星尘直接落到成树终态（否则粒子会停留在跳过前的位置）
});
replayBtn.addEventListener("click", () => {
  T = 0; unlocked = false; lastS = null;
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

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .25); // 时间线按壁钟推进，低端设备也不会变成慢动作
  if (!paused) T += dt;

  editor.sync(T);
  message.sync(T);
  skipBtn.classList.toggle("hidden", paused || !(T > .6 && T < SHOW_END - .3));
  replayBtn.classList.toggle("hidden", T < REPLAY_AT);

  /* 礼物盒 */
  const tIn = clamp01(T / .9);
  gift.scale.setScalar(Math.max(easeOutBack(tIn), .001));
  const tOpen = phaseT(PHASE.open, T), eo = easeInOutCubic(tOpen);
  lid.position.set(eo * .35, eo * 1.6, 0);
  lid.rotation.z = eo * .85;
  const lidFade = 1 - easeOutCubic(tOpen);
  lidMat.opacity = lidBandMat.opacity = lidFade;
  lid.visible = lidFade > .01;
  giftLight.intensity = T < PHASE.open.start
    ? (5 + Math.sin(T * 2.6) * 1.2) * tIn
    : 4.5 + Math.sin(T * 3.1) * 1.5;
  const haloOp = tIn * (T < PHASE.open.start ? .4 + Math.sin(T * 2.6) * .08 : .5 + Math.sin(T * 2.4) * .08);
  // 螺旋阶段镜头拉近，调暗礼物光晕避免糊满画面；终章保留一丝暖光
  const nearFade = T < PHASE.spiral.start ? 1 : 1 - .82 * easeInOutSine(phaseT(PHASE.spiral, T));
  giftHalo.material.opacity = haloOp * .55 * nearFade;
  haloCore.material.opacity = haloOp * .5 * nearFade;
  groundGlow.material.opacity = tIn * (T < PHASE.open.start
    ? .26 + Math.sin(T * 2.6) * .05
    : (.4 + Math.sin(T * 2.2) * .05) * nearFade);
  ringWave.scale.setScalar(.4 + easeOutCubic(tOpen) * 4.2);
  ringWave.material.opacity = tOpen > 0 && tOpen < 1 ? Math.pow(1 - tOpen, 1.6) * .3 : 0;
  flashAt(flashGift, clamp01(tOpen / .55), 5.5, GIFT_TOP);

  /* 光之精灵与彗尾 */
  const tS = phaseT(PHASE.spiral, T);
  const cometActive = T >= PHASE.spiral.start - .05 && T < PHASE.spiral.end;
  comet.visible = cometActive;
  if (cometActive) {
    const s = easeInOutCubic(tS);
    cometPos(s, tmp);
    comet.position.copy(tmp);
    const op = Math.min(1, (T - PHASE.spiral.start) / .35) * (tS > .88 ? 1 - (tS - .88) / .12 : 1);
    const pulse = 1 + Math.sin(T * 9) * .12;
    cometCore.material.opacity = op;
    cometHalo.material.opacity = op * .6;
    cometCore.scale.set(.5 * pulse, .5 * pulse, 1);
    cometHalo.scale.set(1.25 * pulse, 1.25 * pulse, 1);
    cometLight.intensity = 9 * op;
    if (lastS === null) lastS = s;
    const ds = s - lastS;
    if (ds > 0) {
      const n = Math.min(14, Math.ceil(ds * 640));
      for (let k = 0; k < n; k++) {
        trailIdx = (trailIdx + 1) % TRAIL_COUNT;
        const i3 = trailIdx * 3;
        cometPos(Math.max(0, s - Math.random() * ds), tmp);
        trailPos[i3] = tmp.x + gauss() * .05;
        trailPos[i3 + 1] = tmp.y + gauss() * .05;
        trailPos[i3 + 2] = tmp.z + gauss() * .05;
        trailVel[i3] = gauss() * .4;
        trailVel[i3 + 1] = gauss() * .25 + .05;
        trailVel[i3 + 2] = gauss() * .4;
        trailBirth[trailIdx] = T;
        trailSeed[trailIdx] = Math.random() * 10;
        trailSize[trailIdx] = rand(.03, .08);
      }
      trailGeo.attributes.position.needsUpdate = true;
      trailGeo.attributes.aVel.needsUpdate = true;
      trailGeo.attributes.aBirth.needsUpdate = true;
      trailGeo.attributes.aSeed.needsUpdate = true;
      trailGeo.attributes.aSize.needsUpdate = true;
    }
    lastS = s;
  } else {
    cometLight.intensity = 0;
    lastS = null;
  }

  /* 星尘主池 */
  pool.visible = T >= PHASE.scatter.start - .01;
  poolMat.uniforms.uTime.value = T;
  poolMat.uniforms.uFade.value = .35 + .65 * clamp01((T - PHASE.scatter.start) / 1.2);
  if (T >= PHASE.scatter.start - .01 && T <= PHASE.form.end + .15) updatePool(T);

  /* 彗尾与爆散闪光 */
  trailMat.uniforms.uTime.value = T;
  flashAt(flashBurst, clamp01(phaseT(PHASE.scatter, T) / .7), 8, END);

  /* 丝带 */
  const tR = phaseT(PHASE.ribbon, T);
  ribbon.visible = tR > 0;
  ribbonMat.uniforms.uProgress.value = easeInOutSine(tR);
  ribbonMat.uniforms.uTime.value = T;
  runner.visible = tR > 0 && tR < 1;
  if (runner.visible) {
    ribbonCurve.getPointAt(Math.max(easeInOutSine(tR), .001), tmp);
    runner.position.copy(tmp);
    runner.material.opacity = .9;
    runner.scale.set(1.1, 1.1, 1);
  }

  /* 爱心 */
  const tH = phaseT(PHASE.heart, T);
  heart.visible = tH > 0;
  heartGlow.visible = heart.visible;
  if (heart.visible) {
    const s = easeOutBack(clamp01(tH * 1.2)) * (1 + Math.sin(T * 2.4) * .05);
    heart.scale.setScalar(Math.max(s, .001));
    heartMat.uniforms.uTime.value = T;
    heartGlow.material.opacity = Math.min(tH * 3, 1) * (.26 + Math.sin(T * 2.4) * .08);
  }
  flashAt(flashHeart, clamp01(tH / .5), 3, heart.position);

  /* 雪 */
  const snowOp = clamp01((T - SHOW_END) / 2.6) * .85;
  snow.material.opacity = snowOp;
  if (snowOp > 0) {
    for (let i = 0; i < SNOW_COUNT; i++) {
      const n = i * 3;
      snowPos[n + 1] -= snowSpd[i] * dt;
      snowPos[n] += Math.sin(T * .8 + snowPh[i]) * .25 * dt;
      if (snowPos[n + 1] < -.2) { snowPos[n + 1] = 13; snowPos[n] = rand(-15, 15); }
    }
    snowGeo.attributes.position.needsUpdate = true;
  }

  /* 泛光节奏 */
  const tScatter = phaseT(PHASE.scatter, T);
  let b = T < PHASE.idle.end ? .6 : .72;
  if (T > PHASE.open.start) b += .7 * Math.pow(1 - tOpen, 2);
  if (T > PHASE.scatter.start) b += .9 * Math.pow(1 - tScatter, 1.6);
  if (T > PHASE.heart.start) b += .4 * Math.pow(1 - tH, 2);
  bloom.strength = b;

  /* 相机 */
  if (!unlocked && T >= UNLOCK_AT) {
    unlocked = true;
    controls.enabled = true;
    controls.autoRotate = true;
    controls.target.copy(camLook);
    controls.update();
  }
  if (unlocked) {
    controls.update();
  } else {
    sampleCamera(T);
    if (T >= PHASE.spiral.start && T <= PHASE.spiral.end) {
      cometPos(easeInOutCubic(tS), tmp);
      camLook.lerp(tmp, .45); // 镜头跟着光点抬头，让螺旋上升清晰可读
    }
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  composer.render();
}
animate();

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloom.setSize(innerWidth, innerHeight);
});

setTimeout(() => loading.classList.add("hidden"), 900);
window.__noelBooted = true; // 供加载提示脚本确认 3D 引擎已就绪
window.__debugComet = s => { // 调试探针：采样彗星轨迹
  const v = cometPos(s, new THREE.Vector3());
  return { x: +v.x.toFixed(2), y: +v.y.toFixed(2), z: +v.z.toFixed(2) };
};
