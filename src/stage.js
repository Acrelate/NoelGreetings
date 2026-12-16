// 舞台：挂在镜头上的暗色渐变背景（无论怎么环绕，主体始终衬在光晕中心），
// 以及地面倒影 —— 把实体镜像到地面之下并压暗，省掉平面反射的一整套开销。

import * as THREE from "three";
import { TH } from "./theme.js";

export function createBackdrop(camera) {
  const DIST = 60;   // 放在远裁剪面内的固定距离
  const mat = new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false,
    uniforms: { uAspect: { value: 1 }, uInner: { value: new THREE.Color(TH.backdrop.hex) }, uOuter: { value: new THREE.Color(0x000000) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `
      uniform float uAspect; uniform vec3 uInner, uOuter; varying vec2 vUv;
      void main(){
        vec2 p = (vUv - vec2(.5, .56)) * vec2(uAspect, 1.);
        float d = length(p);
        float glow = pow(max(0., 1. - d / .74), 3.) * .8;         // 主体身后一团柔光
        float low = smoothstep(.45, -.7, p.y) * .16;               // 靠近地面处略亮，托住倒影
        gl_FragColor = vec4(uInner * glow + uInner * low, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.position.z = -DIST; mesh.renderOrder = -10; mesh.frustumCulled = false;
  camera.add(mesh);
  return {
    mesh,
    resize(aspect) {   // 偏轴投影下，背景也要覆盖整个视锥
      const min = new THREE.Vector2(), max = new THREE.Vector2();
      camera.getViewBounds(DIST, min, max);
      mesh.position.set((min.x + max.x) / 2, (min.y + max.y) / 2, -DIST);
      mesh.scale.set((max.x - min.x) * 1.04, (max.y - min.y) * 1.04, 1);
      mat.uniforms.uAspect.value = aspect;
    },
  };
}

// 地面倒影：镜像组整体 scale.y = -1。镜像实体层级时几何体与实例矩阵共享、材质换成压暗版；
// 灯光、精灵、加色特效不复制。粒子类对象由各自模块提供孪生体，用 addTwin 挂进来
//（孪生体继承源对象的本地变换）。
export function createMirror() {
  const group = new THREE.Group(), pairs = [], dimmed = new Map();
  group.scale.y = -1;
  const dim = mat => {
    if (!dimmed.has(mat)) {
      const m = mat.clone();
      m.transparent = true; m.opacity = .24; m.depthWrite = false;
      const own = mat.onBeforeCompile.bind(mat);   // 原材质自己的注入（如礼物的“星尘凝形”）要在倒影里同步生效
      const ownKey = mat.customProgramCacheKey();  // 原材质的着色器变体要带进缓存键，否则同类材质的倒影会共用错的程序
      m.onBeforeCompile = shader => {
        own(shader);
        // 倒影越深入地面越淡，像磨砂黑镜面
        const decl = `varying float vFloorY;`;
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", `#include <common>
            ${decl}`)
          .replace("#include <worldpos_vertex>", `
            #ifdef USE_INSTANCING
              vFloorY = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).y;
            #else
              vFloorY = (modelMatrix * vec4(transformed, 1.)).y;
            #endif
            #include <worldpos_vertex>`);
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", `#include <common>
            ${decl}`)
          .replace("#include <opaque_fragment>", `diffuseColor.a *= exp(min(0., vFloorY) * 2.4);
            #include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => ownKey + "|mirror";
      dimmed.set(mat, m);
    }
    return dimmed.get(mat);
  };
  const isSolid = o => o.isMesh && o.material && o.material.transparent !== true && o.material.blending === THREE.NormalBlending;
  function twin(source) {
    const out = new THREE.Group();
    for (const child of source.children) {
      let t = null;
      if (isSolid(child)) {
        t = child.isInstancedMesh ? new THREE.InstancedMesh(child.geometry, dim(child.material), child.count) : new THREE.Mesh(child.geometry, dim(child.material));
        if (child.isInstancedMesh) t.instanceMatrix = child.instanceMatrix;
      } else if (child.children.length && !child.isLight && !child.isSprite && !child.isPoints) {
        t = twin(child);
      }
      if (t) { pairs.push([child, t]); out.add(t); }
    }
    return out;
  }
  return {
    group,
    add(source) { const t = twin(source); pairs.push([source, t]); group.add(t); },
    addTwin(source, t) { pairs.push([source, t]); group.add(t); },
    sync() {   // 让镜像跟随原物体的姿态（原物体每帧都在动）；可见性由各模块自己管
      for (const [s, t] of pairs) { t.position.copy(s.position); t.quaternion.copy(s.quaternion); t.scale.copy(s.scale); }
    },
  };
}
