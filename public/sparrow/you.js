// You: whichever bird you like, of the nineteen in birdlist.js. The house sparrow is the walk's own, built by hand
// (sparrow.js); the others are built from their measured sizes and colors (birdbody.js), and hop, walk, run, waddle or
// swim as they do. Which one you were last is remembered, and an address can ask for one: ?bird=belted-kingfisher.
import * as THREE from "three";
import { BIRDS } from "./birdlist.js";
import { birdParts } from "./birdbody.js";
import { buildSparrow } from "./sparrow.js";
import { sizeOf } from "./gait.js";

const clamp = THREE.MathUtils.clamp, KEY = "street-smarts-bird";
export const slugOf = (name) => name.toLowerCase().replace(/[^a-z]+/g, "-");
const named = (slug) => Object.keys(BIRDS).find((n) => slugOf(n) === String(slug || "").toLowerCase());

/** Which bird the address asks for, or you were last time, or the house sparrow. */
export function whichBird(params) {
  let last = null;
  try { last = localStorage.getItem(KEY); } catch { /* not remembered */ }
  return named(params.get("bird")) || named(last) || "House Sparrow";
}
export function rememberBird(name) { try { localStorage.setItem(KEY, slugOf(name)); } catch { /* not remembered */ } }

/** Its body, with sparrow.js's interface: { root, head, eyeWorld, peck, chirp, sit, land, update(s) }. */
export function buildYou(name) { return name === "House Sparrow" ? buildSparrow() : articulated(BIRDS[name]); }

const skin = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const feather = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });

function articulated(B) {
  const rest = birdParts(B.mm, B.look, false), fly = birdParts(B.mm, B.look, true), T = rest.T, duck = B.look.shape === "duck", size = sizeOf(B);
  const root = new THREE.Group(), body = new THREE.Group(); // at the feet; about its own middle
  root.add(body);
  const mesh = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; };
  const sat = mesh(rest.body.translate(0, -rest.hip, 0), skin, body), out = mesh(fly.body.translate(0, -fly.hip, 0), skin, body);
  const head = new THREE.Group(), wings = [], legs = [];
  mesh(rest.head, skin, head);
  body.add(head);
  const neck = [new THREE.Vector3(0, rest.neck[1] - rest.hip, rest.neck[2]), new THREE.Vector3(0, fly.neck[1] - fly.hip, fly.neck[2])];
  fly.wings.forEach((g, i) => { const w = mesh(g, feather, body); w.position.set(i ? -fly.wingAt[0] : fly.wingAt[0], fly.wingAt[1] - fly.hip, 0); wings.push(w); });
  rest.legs.forEach((g, i) => { const l = mesh(g, skin, root); l.position.set(i ? -rest.legAt[0] : rest.legAt[0], rest.legLong, rest.legAt[2]); legs.push(l); });
  // How high its middle is, standing: a duck's body rides on its legs ashore, and at its waterline afloat.
  const stand = duck ? rest.legLong - T * 0.1 + rest.keel + rest.hip : rest.hip, beat = 30 / size ** 0.35, steady = duck || B.look.shape === "dove" || B.mm[0] > 140;

  let step = 0, lift = 0, breathe = Math.random() * 6, lookYaw = 0, lookTarget = 0, nextLook = 1;
  let flap = 0, peck = 0, chirp = 0, sit = 0, squash = 0, wasAir = false, under = 0, sunk = 0, tip = 0;
  return {
    root, head,
    eyeWorld(target) { return head.localToWorld(target.set(0, rest.headR * 0.15, rest.headR * 0.9)); },
    peck() { peck = 1; },
    chirp() { chirp = 1; },
    sit(on) { sit = on ? 1 : 0; },
    land() { squash = 1; },
    /** What sparrow.js's takes, and: `afloat`, on water; `down`, holding down (a diver dives, a dabbler tips up). */
    update(s) {
      const dt = s.dt, air = s.air, afloat = !!s.afloat && duck && !air, going = !air && s.speed > 0.15;
      breathe += dt * (air ? 5 : 2.2);
      sat.visible = !air; out.visible = air;
      for (const w of wings) w.visible = air;
      for (const l of legs) l.visible = !air && !afloat;
      if (wasAir && !air) squash = 1;
      wasAir = air;
      squash = Math.max(0, squash - dt * 4); peck = Math.max(0, peck - dt * 2.2); chirp = Math.max(0, chirp - dt * 2.5);
      const resting = s.speed > 0.2 || air ? 0 : sit;

      // Its gait: a small bird hops; a robin runs; a dove walks, its head going; a duck waddles, or paddles.
      let sway = 0, nod = 0;
      if (going && !afloat) {
        if (B.habit === "run" || B.habit === "walk" || B.habit === "float") {
          step += dt * (4 + (s.speed * 7) / Math.sqrt(size));
          legs.forEach((l, i) => { l.rotation.x = 0.6 * Math.sin(step + i * Math.PI); });
          lift = Math.abs(Math.sin(step)) * T * 0.03;
          sway = B.habit === "float" ? 0.14 * Math.sin(step) : 0;
          nod = B.habit === "walk" ? Math.sin(step * 2) : 0;
        } else {
          step += dt * (5 + s.speed * 3.2);
          lift = Math.abs(Math.sin(step)) * Math.min(0.035, 0.012 + s.speed * 0.008);
          for (const l of legs) l.rotation.x = 0;
        }
      } else { lift *= Math.max(0, 1 - dt * 12); for (const l of legs) l.rotation.x *= Math.max(0, 1 - dt * 12); }

      // Looks round now and then.
      nextLook -= dt;
      if (nextLook <= 0) { lookTarget = (Math.random() - 0.5) * 1.6; nextLook = 0.8 + Math.random() * 2.2; }
      if (s.speed > 0.3 || air) lookTarget = 0;
      lookYaw += (lookTarget - lookYaw) * Math.min(1, dt * 14);

      // Under for its dinner: a diver goes right down and has to come up; a dabbler only tips.
      if (afloat && s.down) under += dt; else under = 0;
      const dives = !!B.look.dives, want = under && (!dives || under < 6) ? 1 : 0;
      sunk += ((dives && want ? -T * 2 : 0) - sunk) * Math.min(1, dt * 4);
      tip += ((want ? (dives ? 0.9 : 1.35) : 0) - tip) * Math.min(1, dt * 5);

      const sq = 1 - 0.25 * Math.sin(squash * Math.PI) * squash, puff = 1 + 0.12 * resting + 0.02 * Math.sin(breathe);
      body.scale.set(puff / Math.sqrt(sq), puff * sq, puff / Math.sqrt(sq));
      const bob = afloat ? T * 0.03 * Math.sin(s.t * 1.7) : 0, down = afloat ? 0 : resting * (stand - rest.hip + rest.legLong * 0.6);
      body.position.y = (air ? fly.hip : afloat ? rest.hip : stand) + lift + bob + sunk - Math.max(0, down);
      for (const l of legs) { l.scale.y = 1 - 0.6 * resting; l.position.y = rest.legLong * l.scale.y + lift; }

      const pk = peck > 0 ? Math.sin(peck * Math.PI) : 0;
      if (air) {
        flap += dt * (s.climbing ? beat : steady ? beat * 0.8 : beat * 0.35);
        const amp = s.climbing ? 1.05 : steady ? 0.6 : 0.25 + 0.15 * Math.sin(flap * 0.13), a = Math.sin(flap) * amp + (s.climbing ? 0.1 : steady ? 0.12 : 0.18);
        wings.forEach((w, i) => { w.rotation.z = i ? -a : a; });
        body.rotation.x = clamp(-s.vy * 0.08, -0.5, 0.5);
        body.rotation.z = s.reduced ? 0 : clamp(-s.turn * 0.25, -0.6, 0.6);
      } else {
        flap = 0;
        body.rotation.x += (tip + 0.75 * pk * (duck ? 0.3 : 1) - body.rotation.x) * Math.min(1, dt * 14);
        body.rotation.z += (sway - body.rotation.z) * Math.min(1, dt * 10);
      }
      head.position.copy(neck[air ? 1 : 0]);
      head.position.z += nod * T * 0.07;
      head.rotation.set(0.5 * pk - 0.45 * Math.sin(chirp * Math.PI), lookYaw, 0);
    },
  };
}
