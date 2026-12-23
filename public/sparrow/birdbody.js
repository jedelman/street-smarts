// A bird's body, low-poly, from its measured sizes and its colors (birdlist.js): in parts for the bird you are, whose head
// turns and whose wings beat (you.js), or as one geometry for the ones you meet, drawn by the dozen (birds.js). Faces +z.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const COLOR = new THREE.Color();
/** Color each face by where its middle is on the shape before it's stretched. */
function paint(geo, colorOf) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    COLOR.set(typeof colorOf === "string" ? colorOf : colorOf(x, y, z));
    for (let k = 0; k < 3; k++) COLOR.toArray(col, (i + k) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.deleteAttribute("uv");
  g.setAttribute("flap", new THREE.BufferAttribute(new Float32Array(p.count), 1));
  return g;
}
const ball = (w = 10, h = 8) => new THREE.SphereGeometry(1, w, h);
const one = (parts) => { for (const g of parts) g.computeVertexNormals(); return mergeGeometries(parts, false); };

/**
 * One kind of bird in parts, its feet (a duck's waterline) at y = 0. `flying`: level, legs tucked, wings out.
 * Returns { T (its trunk's scale, metres), keel (how far a duck sits below its waterline), hip (its body's middle, a height),
 *   body (with folded wings), head (about `neck`, a point), headR, legs: [left, right] or [] (each about its own hip, `legAt`),
 *   legLong, wings: [left, right] or [] (each about its shoulder, `wingAt`) }.
 */
export function birdParts([mass, bill, depth, leg, wing, tail], L, flying) {
  const T = 0.022 * Math.cbrt(mass), mm = 0.001, duck = L.shape === "duck", dove = L.shape === "dove", body = [], head = [], shins = [], wings = [];
  const tilt = flying ? 0.05 : duck ? 0.04 : dove ? 0.25 : 0.5, legs = flying || duck ? 0 : leg * mm * 0.95;
  const c = Math.cos(tilt), s = Math.sin(tilt), cy = duck ? T * 0.17 : legs + T * 0.33, w = T * (duck ? 0.4 : 0.34), h = T * (duck ? 0.33 : 0.35), l = T * (duck ? 0.78 : 0.68);
  const along = (d, up) => [0, cy + d * s + up * c, d * c - up * s]; // a point on the body's own axes

  body.push(paint(ball(12, 8), (x, y, z) => (L.rump && z < -0.5 && y > 0.05 ? L.rump
    : L.band && z > 0.5 && z < 0.78 && y < 0.55 ? L.band
    : L.breast && z > 0.3 && y < 0.5 ? L.breast
    : L.flank && Math.abs(x) > 0.55 && y < 0.25 && z < 0.5 ? L.flank
    : L.saddle && y > 0.6 && Math.abs(x) < 0.35 ? L.saddle
    : y > (duck ? 0.35 : 0.12) || (z < -0.75 && !duck) ? L.back : L.belly)).scale(w, h, l).rotateX(-tilt).translate(0, cy, 0));

  const R = T * (duck ? 0.24 : dove ? 0.19 : 0.29) * (L.bigHead || 1), [, hy, hz] = duck ? [0, cy + T * 0.52, T * 0.62] : along(T * (flying ? 0.68 : 0.5), T * (flying ? 0.12 : 0.34));
  if (duck || dove) { // a neck
    const [, by, bz] = along(T * 0.5, T * 0.1), a = new THREE.Vector3(0, by, bz), b = new THREE.Vector3(0, hy, hz), d = b.clone().sub(a), len = d.length();
    body.push(paint(new THREE.CylinderGeometry(R * 0.72, R * (duck ? 1.05 : 1.25), len, 8, 2), (x, y) => (L.collar && y < 0 ? L.collar : L.throat && duck && y < 0 ? L.throat : L.head))
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...a.add(b).multiplyScalar(0.5).toArray()));
  }
  head.push(paint(ball(12, 9), (x, y, z) => (L.lores && z > 0.5 && y > 0.08 && y < 0.5 && Math.abs(x) > 0.2 ? L.lores : L.mask && z > 0.35 && y > -0.5 && y < 0.32 ? L.mask
    : L.bib && z > 0.1 && y < -0.3 ? L.bib : L.throat && z > 0.1 && y < -0.3 ? L.throat
    : L.cheek && Math.abs(x) > 0.55 && Math.abs(y) < 0.35 ? L.cheek
    : L.nape && z < -0.25 && y > -0.15 && y < 0.75 ? L.nape
    : L.brow && y > 0.12 && y < 0.5 && Math.abs(x) > 0.35 ? L.brow
    : L.stripe && Math.abs(x) < 0.28 && y > 0.5 ? L.stripe
    : L.cap && y > 0.3 ? L.cap : L.collar && !duck && y < -0.45 ? L.collar : L.head)).scale(R * 0.95, R * 0.95, R));
  if (L.crest) head.push(paint(new THREE.ConeGeometry(R * 0.55, R * 1.5 * L.crest, 5), L.cap || L.head).rotateX(-0.75).translate(0, R * 0.95, -R * 0.5));
  const B = bill * mm * 0.85, D = depth * mm;
  head.push(paint(duck ? new THREE.BoxGeometry(D * 1.1, D * 0.55, B).translate(0, 0, B / 2) : new THREE.ConeGeometry(D / 2, B, 5).rotateX(Math.PI / 2).translate(0, 0, B / 2), L.bill).translate(0, -R * 0.12, R * 0.86));
  for (const k of [1, -1]) head.push(paint(new THREE.OctahedronGeometry(R * 0.17, 0), "#0e0c0b").translate(k * R * 0.78, R * 0.14, R * 0.52));

  // The tail: out along the back, or cocked up over it.
  const tl = tail * mm * (duck ? 0.6 : 0.85), up = flying ? 0 : L.tailUp ? 1.15 + tilt : dove ? 0.12 : duck ? 0.25 : -0.12, tw = T * (flying ? 0.4 : 0.24);
  body.push(paint(new THREE.BoxGeometry(tw, T * 0.05, tl, 3, 1, 4), (x, y, z) => (L.tip && z < -tl * 0.3 ? L.tip : L.edge && Math.abs(x) > tw * 0.2 ? L.edge : L.tail))
    .translate(0, 0, -tl / 2).rotateX(up - tilt).translate(...along(-l * 0.8, h * 0.25)));

  const long = (duck ? leg * mm * 0.95 : legs) + T * 0.1, b = wing * mm * 1.35, chord = T * (duck ? 0.62 : 0.8), y0 = cy + h * 0.45;
  for (const k of [1, -1]) {
    if (!flying) {
      body.push(paint(ball(8, 6), (x, y, z) => (L.epaulet && z > 0.35 && y > -0.1 ? L.epaulet : L.bars && (Math.abs(z - 0.42) < 0.14 || (Math.abs(z) < 0.12 && y < 0.3)) ? L.bars // wings, folded
        : L.spots && z < 0 && Math.sin(z * 31 + y * 17) > 0.75 ? L.spots : L.wing)).scale(T * 0.09, h * 0.66, l * 0.82).rotateX(-tilt * 0.8).translate(k * w * 0.9, cy + h * 0.14, -T * 0.12));
      shins.push(paint(new THREE.BoxGeometry(T * 0.035, long, T * 0.035), L.leg || (duck ? "#d9772b" : "#4a4038")).translate(0, -long / 2, 0));
      continue;
    }
    const P = [[0, chord * 0.55, 0], [0, -chord * 0.45, 0], [k * (b * 0.5 - w * 0.5), chord * 0.62, 0.35], [k * (b * 0.5 - w * 0.5), -chord * 0.4, 0.35], [k * (b - w * 0.5), -chord * 0.1, 1], [k * (b * 0.86 - w * 0.5), -chord * 0.35, 0.9]];
    const F = [[0, 1, 2], [2, 1, 3], [2, 3, 5], [2, 5, 4]], pos = [], flap = [];
    for (const f of F) for (const i of f) { pos.push(P[i][0], 0, P[i][1]); flap.push(P[i][2] * b * 0.72); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const G = paint(g, (x, y, z) => { const out = Math.abs(x) + w * 0.5; return L.epaulet && out < b * 0.35 && z > 0 ? L.epaulet : L.bars && Math.abs(out - b * 0.5) < b * 0.13 ? L.bars : L.wing; });
    G.setAttribute("flap", new THREE.Float32BufferAttribute(flap, 1));
    G.computeVertexNormals();
    wings.push(G);
  }
  for (const g of shins) g.computeVertexNormals();
  return { T, keel: duck ? h - cy : 0, hip: cy, body: one(body), head: one(head), neck: [0, hy, hz], headR: R, legs: shins, legLong: long, legAt: [T * 0.12, long, T * 0.02], wings, wingAt: [w * 0.5, y0, 0] };
}

/** One kind of bird in one piece. Flying, its wings beat in the shader (`flap`: how far each corner rises). A duck afloat shows no legs. */
export function birdGeometry(mm, look, flying) {
  const p = birdParts(mm, look, flying), out = [p.body, p.head.translate(...p.neck)], [x, y, z] = p.legAt, [wx, wy] = p.wingAt;
  if (look.shape !== "duck") p.legs.forEach((g, i) => out.push(g.translate(i ? -x : x, y, z)));
  p.wings.forEach((g, i) => out.push(g.translate(i ? -wx : wx, wy, 0)));
  return mergeGeometries(out, false);
}
