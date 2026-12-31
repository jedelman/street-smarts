// What rolls on the smooth paths: a wheelchair, a shopping trolley, a stroller, and the small electric carts that carry
// people and parcels to the doors. Not data: how many there are, how they look and where they go are ours. The paths and
// the network they run on are the plan's streets (streetplan.js).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { along } from "./streetplan.js";

export function tint(g, color) {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute("uv");
  const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
export const box = (w, h, d, x, y, z, color, tilt = 0) => tint(new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), color);
export const wheel = (r, thick, x, y, z, color = "#1d1f22") => tint(new THREE.CylinderGeometry(r, r, thick, 14).rotateZ(Math.PI / 2).translate(x, y, z), color);
export const all = (parts) => mergeGeometries(parts, false);

/** What a person has with them, facing +z like the person, its wheels on y = 0, standing where the person stands. Metres. */
export const KIT = {
  chair: () => all([
    ...[-1, 1].flatMap((s) => [wheel(0.3, 0.035, s * 0.3, 0.3, -0.05), wheel(0.25, 0.04, s * 0.3, 0.3, -0.05, "#8f979c"), wheel(0.08, 0.04, s * 0.22, 0.08, 0.42),
      box(0.03, 0.24, 0.03, s * 0.22, 0.24, 0.4, "#8f979c"), box(0.04, 0.03, 0.36, s * 0.27, 0.68, 0.06, "#1d1f22"), box(0.03, 0.03, 0.12, s * 0.2, 0.94, -0.28, "#1d1f22")]),
    box(0.46, 0.05, 0.44, 0, 0.45, 0.05, "#27303d"), box(0.44, 0.46, 0.05, 0, 0.72, -0.2, "#27303d", -0.08), box(0.36, 0.03, 0.18, 0, 0.1, 0.52, "#8f979c"),
  ]),
  // Pulled by its handle in the right hand, leaning back.
  trolley: () => all([
    wheel(0.09, 0.04, 0.05, 0.09, -0.78), wheel(0.09, 0.04, 0.43, 0.09, -0.78),
    box(0.34, 0.56, 0.24, 0.24, 0.46, -0.68, "#ffffff", 0.5), box(0.35, 0.05, 0.26, 0.24, 0.71, -0.53, "#22252a", 0.5),
    box(0.03, 0.42, 0.03, 0.24, 0.78, -0.4, "#8f979c", 0.72), box(0.2, 0.03, 0.03, 0.24, 0.9, -0.27, "#1d1f22"),
  ]),
  stroller: () => all([
    ...[-1, 1].flatMap((s) => [wheel(0.12, 0.04, s * 0.24, 0.12, 0.42), wheel(0.1, 0.04, s * 0.2, 0.1, 0.95), box(0.025, 0.95, 0.025, s * 0.22, 0.52, 0.58, "#4a5055", -0.5), box(0.025, 0.55, 0.025, s * 0.21, 0.3, 0.74, "#4a5055", 1.0)]),
    box(0.4, 0.2, 0.56, 0, 0.5, 0.76, "#ffffff"), box(0.42, 0.3, 0.3, 0, 0.74, 0.6, "#ffffff", 0.2), box(0.46, 0.03, 0.03, 0, 0.93, 0.36, "#1d1f22"),
  ]),
};
const CLOTH = ["#8a2b1f", "#2f4a3a", "#3d4f7a", "#b5653a", "#5b3a5e"];

/** One instanced mesh for everyone with the same kind of kit. put(k, matrix) places the k-th. */
export function kitMesh(scene, kind, count) {
  const m = new THREE.InstancedMesh(KIT[kind](), new THREE.MeshLambertMaterial({ vertexColors: true }), count), c = new THREE.Color();
  m.frustumCulled = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // The cloth is white in the geometry; a light wash of each one's color tints it without blackening the wheels further.
  for (let i = 0; i < count; i++) m.setColorAt(i, kind === "chair" ? c.set("#ffffff") : c.set(CLOTH[i % CLOTH.length]).lerp(new THREE.Color("#ffffff"), 0.25));
  scene.add(m);
  return m;
}

// ---------------------------------------------------------------- the carts
const LONG = 2.7, WIDE = 1.2, ROOF = 1.86, FACE = [0xe2b996, 0x8d5a3b, 0xc68a62], SHIRT = ["#2f4a3a", "#8a2b1f", "#3d4f7a"];
/** A cart facing +z, about 4 feet wide: a driver in front, and behind them a bench, or a low open deck for a wheelchair with its ramp folded up, or parcels. */
function cartGeometry(kind, i) {
  const body = ["#e8e0cc", "#4d6b53", "#b8472e"][i % 3], dark = "#22252a", steel = "#9aa1a6", skin = FACE[i % 3], shirt = SHIRT[i % 3];
  const person = (x, y, z, top, face) => [box(0.36, 0.5, 0.22, x, y + 0.27, z, top), box(0.3, 0.14, 0.42, x, y + 0.05, z + 0.2, "#2b2b2b"), tint(new THREE.SphereGeometry(0.105, 10, 8).translate(x, y + 0.67, z), face), tint(new THREE.SphereGeometry(0.11, 10, 6, 0, 6.283, 0, 1.6).translate(x, y + 0.685, z - 0.01), "#2a1d14")];
  const parts = [
    ...[-1, 1].flatMap((s) => [wheel(0.21, 0.16, s * (WIDE / 2 - 0.09), 0.21, 0.92), wheel(0.21, 0.16, s * (WIDE / 2 - 0.09), 0.21, -0.88),
      box(0.04, 1.5, 0.04, s * (WIDE / 2 - 0.05), 1.1, 0.72, steel), box(0.04, 1.5, 0.04, s * (WIDE / 2 - 0.05), 1.1, -1.22, steel), box(0.16, 0.1, 0.02, s * 0.4, 0.62, LONG / 2 + 0.005, "#fff4c8")]),
    box(WIDE - 0.1, 0.12, LONG, 0, 0.32, 0, body), box(WIDE - 0.12, 0.42, 0.5, 0, 0.56, LONG / 2 - 0.26, body), box(WIDE - 0.1, 0.62, 0.03, 0, 1.12, 0.8, "#c7d6d8", -0.14),
    box(WIDE, 0.06, LONG - 0.5, 0, ROOF - 0.03, -0.24, "#efe9da"), box(WIDE - 0.16, 0.12, 0.46, 0, 0.7, 0.02, dark), box(WIDE - 0.16, 0.4, 0.07, 0, 0.98, -0.23, dark, -0.1),
    box(0.03, 0.34, 0.03, -0.26, 0.86, 0.5, dark, -0.6), box(0.3, 0.03, 0.2, -0.26, 1.0, 0.4, dark, 0.5), ...person(-0.26, 0.74, 0.02, shirt, skin),
  ];
  if (kind === "parcels") parts.push(box(0.5, 0.42, 0.44, -0.24, 0.6, -0.62, "#b48a5a"), box(0.4, 0.3, 0.4, 0.28, 0.54, -0.6, "#a57b4c"), box(0.6, 0.34, 0.4, 0.16, 0.56, -1.08, "#bd9566"), box(0.32, 0.26, 0.3, -0.3, 0.52, -1.1, "#a57b4c"), box(0.3, 0.24, 0.3, -0.2, 0.93, -0.62, "#a57b4c"));
  else parts.push(...["chair"].map(() => KIT.chair().translate(0, 0.38, -0.86)), ...person(0, 0.86, -0.9, SHIRT[(i + 1) % 3], FACE[(i + 1) % 3]), box(0.8, 0.6, 0.04, 0, 0.7, -LONG / 2 - 0.02, steel, 0.06));
  return all(parts);
}

/**
 * Carts that go round the green streets at a walking pace, stop at a door now and then, and give way: they pull over onto
 * the grass for whoever is coming, and stop for anyone in front of them. `net`: the green streets as a network
 * (streetplan.js). `doors`: [{ x, z }] where a door's way meets the path. `y`: the street's height.
 * Each is { mesh, roofY, onRoof(pos), delta }, so a bird can ride one as it rides the tram.
 */
export function buildCarts(scene, net, { count = 3, doors = [], y = 0.3, rng = Math.random } = {}) {
  const lanes = net.edges.map((e, i) => i).filter((i) => net.edges[i].len > 12);
  if (!lanes.length) return null;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true }), carts = [], up = new THREE.Vector3(0, 1, 0), was = new THREE.Vector3();
  // The doors along each street, by how far along they are.
  const stops = new Map();
  for (const q of doors) {
    let best = null;
    for (const i of lanes) { const p = net.edges[i].p; for (let d = 1; d < net.edges[i].len; d += 2) { const a = along(p, d), off = Math.hypot(a.x - q.x, a.z - q.z); if (off < 2 && (!best || off < best.off)) best = { i, d, off }; } }
    if (best) { if (!stops.has(best.i)) stops.set(best.i, []); stops.get(best.i).push(best.d); }
  }
  for (let k = 0; k < count; k++) {
    const mesh = new THREE.Mesh(cartGeometry(k % 3 === 1 ? "parcels" : "chair", k), material), edge = lanes[Math.floor(((k + 0.5) / count) * lanes.length)];
    scene.add(mesh);
    carts.push({ mesh, edge, d: net.edges[edge].len * 0.5, back: k % 2 === 1, speed: 0, side: 0, yaw: 0, wait: 0, next: 20 + rng() * 40, delta: new THREE.Vector3(), roofY: y + ROOF });
  }
  const step = (c, dt, others) => {
    const e = net.edges[c.edge], at = along(e.p, c.d), sign = c.back ? -1 : 1, dx = at.dx * sign, dz = at.dz * sign;
    // Whoever is ahead: within 11 m and 1.5 m of the cart's line, pull over; within 2.4 m and in the way, stop.
    let over = false, stop = false;
    for (const p of others) {
      if (p === c.mesh.position) continue;
      const qx = p.x - at.x, qz = p.z - at.z, ahead = qx * dx + qz * dz;
      if (ahead < -1.5 || ahead > 11) continue;
      const off = -qx * dz + qz * dx; // to the right of the path's middle
      if (Math.abs(off) < 1.3) over = true;
      if (ahead > 0 && ahead < 2.9 && Math.abs(off - c.side) < 1.0) stop = true;
    }
    c.side += ((over ? 1.75 : 0) - c.side) * Math.min(1, dt * 0.9) * (c.speed > 0.15 ? 1 : 0.25);
    c.next -= dt;
    if (c.wait > 0) { c.wait -= dt; stop = true; }
    else if (c.next < 0 && (stops.get(c.edge) || []).some((d) => Math.abs(d - c.d) < 0.6)) { c.wait = 9 + rng() * 9; c.next = 35 + rng() * 50; }
    c.speed += ((stop ? 0 : 1.7) - c.speed) * Math.min(1, dt * (stop ? 5 : 1.2));
    c.d += c.speed * dt * sign;
    if (c.d <= 0 || c.d >= e.len) { // the corner: on down another street, back the way it came only at a dead end
      const n = c.d <= 0 ? e.a : e.b, ways = net.nodes[n].links.filter((i) => i !== c.edge), i = ways.length ? ways[Math.floor(rng() * ways.length)] : c.edge;
      c.back = i === c.edge ? !c.back : net.edges[i].a !== n;
      c.edge = i;
      c.d = c.back ? net.edges[i].len - 0.01 : 0.01;
    }
    const now = along(net.edges[c.edge].p, c.d), s = c.back ? -1 : 1, hx = now.dx * s, hz = now.dz * s;
    let turn = Math.atan2(hx, hz) - c.yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    c.yaw += turn * Math.min(1, dt * (c.speed > 0.1 ? 2.6 : 0));
    was.copy(c.mesh.position);
    const px = now.x - hz * c.side, pz = now.z + hx * c.side, ease = Math.min(1, dt * 5);
    if (c.placed) c.mesh.position.set(was.x + (px - was.x) * ease, y, was.z + (pz - was.z) * ease); else { c.mesh.position.set(px, y, pz); c.yaw = Math.atan2(hx, hz); c.placed = true; was.copy(c.mesh.position); }
    c.mesh.rotation.y = c.yaw;
    c.delta.subVectors(c.mesh.position, was);
  };
  const local = new THREE.Vector3();
  for (const c of carts) c.onRoof = (p) => {
    local.copy(p).sub(c.mesh.position).applyAxisAngle(up, -c.yaw);
    return Math.abs(local.x) < WIDE / 2 && local.z > -LONG / 2 - 0.05 && local.z < LONG / 2 - 0.45 && p.y > c.roofY - 0.3 && p.y < c.roofY + 0.4;
  };
  return {
    carts,
    /** `others`: positions ({x, z}) the carts give way to. */
    update(dt, others) { for (const c of carts) step(c, dt, others); },
  };
}
