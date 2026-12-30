// Light that's already painted on. A site small enough to light properly (a room) arrives with every corner's finished
// colour, worked out once by a renderer that follows light round corners, for one hour or two. So nothing here is lit
// as you look: the walk draws the colours as they are, behind a picture of the same evening's sky, and crosses slowly
// from one hour to the other. The model says which hours it holds (extras.streetSmarts.light); site.json's `light`
// names each hour's sky.
import * as THREE from "three";

/** 0 for the first hour, 1 for the second: every baked surface, the sky and the ground share it. */
export const hour = { value: 0 };
let from = 0, to = 0, at = 1, seconds = 0;

/** Cross to hour `k` (0 or 1) over `s` seconds. */
export function crossTo(k, s) {
  from = hour.value; to = k; at = 0; seconds = s;
  if (s <= 0) { hour.value = k; at = 1; }
}
/** Once a frame. */
export function passHour(dt) {
  if (at >= 1) return;
  at = Math.min(1, at + dt / seconds);
  hour.value = from + (to - from) * at * at * (3 - 2 * at);
}

const DECODE = "vec3 fromSRGB(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }";

/** The model's own colours (attributes light0 and light1, finished and sRGB), and glass, which only tints what's behind it. */
export function bakedMaterial({ glass = false, hours = 1 } = {}) {
  const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: glass, depthWrite: !glass, fog: false });
  if (glass) m.opacity = 0.14;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uHour = hour;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec3 light0;\n${hours > 1 ? "attribute vec3 light1;\n" : ""}uniform float uHour;\nvarying vec3 vLight;\n${DECODE}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvLight = ${hours > 1 ? "mix(fromSRGB(light0), fromSRGB(light1), uHour)" : "fromSRGB(light0)"};`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLight;")
      .replace("#include <color_fragment>", "diffuseColor.rgb = vLight;");
  };
  m.customProgramCacheKey = () => `baked|${glass}|${hours}`;
  return m;
}

const PICTURE = /* glsl */ `
  uniform sampler2D uSky0, uSky1;
  uniform float uHour, uBottom, uTurn;
  vec3 skyAt(vec3 d) { // north in the middle, east to its right; its lowest row is uBottom degrees
    vec2 uv = vec2(atan(d.x, -d.z) / 6.28318531 + 0.5 + uTurn / 360.0, clamp((degrees(asin(clamp(d.y, -1.0, 1.0))) - uBottom) / (90.0 - uBottom), 0.001, 0.999));
    return mix(textureLod(uSky0, uv, 0.0).rgb, textureLod(uSky1, uv, 0.0).rgb, uHour);
  }`;

/**
 * The evening round the model: its sky as a picture, the land going off into it, and the bird's own light to match.
 * `skies`: a texture for each hour. `light`: the model's, { hours, ground: [[r, g, b] sRGB for each hour] }. `set`:
 * site.json's `light`; its `turn` is how many degrees west of true south the model's own south faces.
 */
export function dressWorld(world, scene, skies, light, set) {
  for (const s of skies) { s.colorSpace = THREE.SRGBColorSpace; s.generateMipmaps = false; s.minFilter = THREE.LinearFilter; s.wrapS = THREE.RepeatWrapping; }
  const two = { uSky0: { value: skies[0] }, uSky1: { value: skies[1] || skies[0] }, uHour: hour, uBottom: { value: set.bottom ?? 0 }, uTurn: { value: set.turn || 0 } };
  scene.fog = null;
  world.sky.material.dispose();
  world.sky.geometry = new THREE.SphereGeometry(1, 48, 32);
  world.sky.material = new THREE.ShaderMaterial({
    uniforms: two, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: "varying vec3 vDir;\nvoid main() { vDir = position; gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }",
    fragmentShader: `varying vec3 vDir;\n${PICTURE}\nvoid main() { gl_FragColor = vec4(skyAt(normalize(vDir)), 1.0);\n#include <colorspace_fragment>\n}`,
  });
  const color = (k) => new THREE.Color().setRGB(...(light.ground[k] || light.ground[0]), THREE.SRGBColorSpace);
  world.ground.material.dispose();
  world.ground.material = new THREE.ShaderMaterial({
    uniforms: { ...two, uGround0: { value: color(0) }, uGround1: { value: color(1) }, uFar: { value: new THREE.Vector2(...(set.far || [14, 70])) } }, fog: false,
    vertexShader: "varying vec3 vAt;\nvoid main() { vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `varying vec3 vAt;\nuniform vec3 uGround0, uGround1;\nuniform vec2 uFar;\n${PICTURE}
      void main() {
        vec3 d = vAt - cameraPosition; float far = length(d.xz);
        vec3 land = mix(uGround0, uGround1, uHour);
        gl_FragColor = vec4(mix(land, skyAt(normalize(vec3(d.x, 0.0, d.z))), smoothstep(uFar.x, uFar.y, far)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  // What moves (you, your shadow) is lit as you look: softly, and dimmer in the second hour.
  const fill = set.bird || [[1.5, 1.6], [1.1, 0.25]];
  const step = () => { world.hemi.intensity = fill[0][0] + (fill[1][0] - fill[0][0]) * hour.value; world.sun.intensity = fill[0][1] + (fill[1][1] - fill[0][1]) * hour.value; };
  if (set.sun) { const [b, h] = [set.sun[0] - (set.turn || 0), set.sun[1]].map(THREE.MathUtils.degToRad); world.sun.position.set(Math.sin(b) * Math.cos(h), Math.max(0.15, Math.sin(h)), -Math.cos(b) * Math.cos(h)); }
  step();
  world.pass = (dt) => { passHour(dt); step(); };
}
