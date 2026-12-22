// Draws Ghent's buildings from their records (data/buildings.json): roofs measured by the 2024 laser survey, fronts read
// from the City assessor's photos. The records are made by data/scripts/buildings/; its README says what is measured,
// what is read and what is only drawn. Everything of one material goes into one mesh, and each building keeps its place
// in the index so it can be hidden, or lit when picked.
import * as THREE from 'three';

const D2R = Math.PI / 180;
const WALL = ['brick', 'brick', 'siding', 'shingle', 'plain', 'stone'];

export class Buf {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; this.idx = []; }
  get n() { return this.pos.length / 3; }
  // A flat polygon given in order round its edge, facing n; uv in metres.
  poly(pts, n, c, uvs) {
    const b = this.n;
    pts.forEach((p, i) => { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(c.r, c.g, c.b); this.uv.push(uvs ? uvs[i][0] : 0, uvs ? uvs[i][1] : 0); });
    for (let i = 1; i < pts.length - 1; i++) this.idx.push(b, b + i, b + i + 1);
  }
  tris(pts, tri, n, c, uvs) {
    const b = this.n;
    pts.forEach((p, i) => { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(c.r, c.g, c.b); this.uv.push(uvs ? uvs[i][0] : 0, uvs ? uvs[i][1] : 0); });
    for (const t of tri) this.idx.push(b + t[0], b + t[1], b + t[2]);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(this.nor, (v) => Math.round(v * 127)), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(this.col, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(new THREE.BufferAttribute(this.n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1));
    return g;
  }
}

// Materials' patterns, drawn light so the wall's own colour shows through.
function pattern(w, h, metres, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / metres[0], 1 / metres[1]); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const seeded = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
function patterns() {
  const shade = (g, v) => { g.fillStyle = `rgb(${v},${v},${v})`; };
  return {
    brick: pattern(256, 256, [1.72, 1.2], (g, w, h) => {      // sixteen courses, eight bricks across
      const r = seeded(7), ch = h / 16, bw = w / 8; shade(g, 222); g.fillRect(0, 0, w, h);
      for (let j = 0; j < 16; j++) for (let i = -1; i < 9; i++) { shade(g, 232 + Math.floor(r() * 23)); g.fillRect(i * bw + (j % 2 ? bw / 2 : 0) + 1, j * ch + 1.2, bw - 2, ch - 2.4); }
    }),
    siding: pattern(16, 256, [1, 1.12], (g, w, h) => { for (let j = 0; j < 8; j++) { shade(g, 205); g.fillRect(0, (j + 1) * 32 - 4, w, 4); shade(g, 248); g.fillRect(0, j * 32, w, 14); } }),
    shingle: pattern(256, 256, [1.4, 1.12], (g, w, h) => {
      const r = seeded(11); for (let j = 0; j < 8; j++) { let x = 0; while (x < w) { const s = 14 + r() * 16; shade(g, 224 + Math.floor(r() * 31)); g.fillRect(x, j * 32, s - 1.5, 32); shade(g, 200); g.fillRect(x + s - 1.5, j * 32, 1.5, 32); x += s; } shade(g, 196); g.fillRect(0, j * 32 + 29, w, 3); }
    }),
    stone: pattern(256, 256, [2.4, 1.8], (g, w, h) => {
      const r = seeded(5); shade(g, 214); g.fillRect(0, 0, w, h);
      for (let j = 0; j < 6; j++) { let x = j % 2 ? -20 : 0; while (x < w) { const s = 34 + r() * 34; shade(g, 230 + Math.floor(r() * 25)); g.fillRect(x + 1, j * 42.7 + 1, s - 2, 40.7); x += s; } }
    }),
    roof: pattern(256, 256, [1.8, 1.8], (g, w, h) => {
      const r = seeded(3); for (let j = 0; j < 12; j++) { let x = -r() * 20; while (x < w) { const s = 26 + r() * 10; shade(g, 218 + Math.floor(r() * 37)); g.fillRect(x, j * 21.33, s, 21.4); x += s; } shade(g, 196); g.fillRect(0, j * 21.33 + 19, w, 2.4); }
    }),
  };
}
// A run of turned posts between two rails, as a picture with holes.
function railTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 9); g.fillRect(0, 54, 64, 6);
  for (let i = 0; i < 4; i++) g.fillRect(i * 16 + 5, 0, 6, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.set(1 / 0.56, 1); t.colorSpace = THREE.SRGBColorSpace; return t;
}

let MATS = null;
export function materials(dark) {
  if (MATS) return MATS;
  const P = patterns(), L = (o) => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
  MATS = { brick: L({ map: P.brick }), siding: L({ map: P.siding }), shingle: L({ map: P.shingle }), stone: L({ map: P.stone }), plain: L({}), roof: L({ map: P.roof }),
    glass: new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, shininess: 90, specular: 0x6a7884 }), lit: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    rail: L({ map: railTexture(), alphaTest: 0.45, transparent: false }) };
  for (const [k, m] of Object.entries(MATS)) if (k !== 'lit' && k !== 'glass') { m.polygonOffset = k === 'plain' ? false : true; m.polygonOffsetFactor = 0.5; m.polygonOffsetUnits = 0.5; }
  MATS.dark = dark; return MATS;
}

// Colours a photo gives are colours in daylight; at night the page dims them.
const tone = (hex, dark, k = 1) => { const c = new THREE.Color(hex); c.multiplyScalar((dark ? 0.5 : 1) * k); return c.convertLinearToSRGB && c; };
const hash = (a, b, c) => { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); };

// One building's geometry, added to the shared buffers. opts.above: only what stands higher than this (metres), for when
// a new shopfront replaces the ground floor. opts.plain: no window frames, rails or steps (the far context).
export function addBuilding(B, r, dark, opts = {}) {
  const ox = r.o[0], oy = r.o[1], cut = opts.above || 0, M = 0.01;
  const V = (x, y, z) => [ox + x * M, z, -(oy + y * M)];                       // record cm -> scene (y up)
  const [c1, c2, ct, cr, cd, cs, ca] = r.c, col = (h, k) => tone(h, dark, k);
  const w1 = col(c1), w2 = col(c2), trim = col(ct), roofC = col(cr), sp = r.sp ? r.sp * M : 1e9, m1 = B[WALL[r.g[0]]], m2 = B[WALL[r.g[1]]];
  const cx = r.W.reduce((s, w) => s + w[0] + w[2], 0) / (2 * r.W.length || 1), cy = r.W.reduce((s, w) => s + w[1] + w[3], 0) / (2 * r.W.length || 1);
  // roofs
  for (const [k, f] of r.F) {
    const pts = [], sh = [];
    for (let i = 0; i < f.length; i += 3) { pts.push(V(f[i], f[i + 1], f[i + 2] * M)); sh.push(new THREE.Vector2(f[i] * M, f[i + 1] * M)); }
    if (cut && (k === 1 || k === 4)) continue;
    if (sh.length < 3) continue;
    let a = 0, N = [0, 1, 0];
    for (let i = 1; i < pts.length - 1; i++) {                                   // the plane's slope, from its largest triangle
      const u = pts[i].map((v, q) => v - pts[0][q]), w = pts[i + 1].map((v, q) => v - pts[0][q]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
      if (l > a) { a = l; N = n.map((v) => v / l); }
    }
    if (N[1] < 0) N = N.map((v) => -v);
    const h = Math.hypot(N[0], N[2]), dn = h > 0.05 ? [N[0] / h, N[2] / h] : [0, 1], sl = h > 0.05 ? 1 / N[1] : 1;
    const uv = pts.map((p) => [p[0] * -dn[1] + p[2] * dn[0], -(p[0] * dn[0] + p[2] * dn[1]) * sl]);
    const flat = k === 3 || (h < 0.09 && k !== 1);
    (flat || k === 4 ? B.plain : B.roof).tris(pts, THREE.ShapeUtils.triangulateShape(sh, []), k === 4 ? [0, -1, 0] : N, k === 4 ? trim : flat ? col('#8d8a83', 0.95) : roofC, uv);
    if (!opts.plain && !flat && k !== 4) B.plain.tris(pts.map((p) => [p[0], p[1] - 0.17, p[2]]), THREE.ShapeUtils.triangulateShape(sh, []), N.map((v) => -v), trim);   // the soffit
  }
  // the eaves' edge, and a flat roof's coping
  for (const e of r.E) {
    if (cut && Math.max(e[2], e[5]) * M < cut) continue;
    const a = V(e[0], e[1], e[2] * M), b = V(e[3], e[4], e[5] * M), l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, n = [-(b[2] - a[2]) / l, 0, (b[0] - a[0]) / l];
    if (e[6] === 2) { B.roof.poly([[a[0], a[1] - 0.75, a[2]], [b[0], b[1] - 0.75, b[2]], b, a], [n[0] * 0.6, 0.8, n[2] * 0.6], roofC, [[0, 0], [l, 0], [l, 0.75], [0, 0.75]]); continue; }      // a small step in the roof
    if (e[6]) { const up = 0.22; B.plain.poly([a, b, [b[0], b[1] + up, b[2]], [a[0], a[1] + up, a[2]]], n, trim); B.plain.poly([[a[0], a[1] + up, a[2]], [b[0], b[1] + up, b[2]], [b[0] - n[0] * 0.25, b[1] + up, b[2] - n[2] * 0.25], [a[0] - n[0] * 0.25, a[1] + up, a[2] - n[2] * 0.25]], [0, 1, 0], trim); } else B.plain.poly([[a[0], a[1] - 0.19, a[2]], [b[0], b[1] - 0.19, b[2]], b, a], n, trim);
  }
  for (const j of r.J || []) { const y = (i) => j[i] * M; if (Math.max(y(6), y(7)) < cut) continue; const a = V(j[0], j[1], 0), b = V(j[2], j[3], 0); B.roof.poly([[a[0], y(4), a[2]], [b[0], y(5), b[2]], [b[0], y(7), b[2]], [a[0], y(6), a[2]]], [0, 0.7, 0.7], roofC, [[0, 0], [1, 0], [1, 1], [0, 1]]); }
  // walls, in one material below the split and another above it
  const wall = (x0, y0, x1, y1, l0, l1, h0, h1, bay) => {
    l0 = Math.max(l0, cut); l1 = Math.max(l1, cut); if (h0 <= l0 && h1 <= l1) return; h0 = Math.max(h0, l0); h1 = Math.max(h1, l1);
    const a = V(x0, y0, 0), b = V(x1, y1, 0), L = Math.hypot(b[0] - a[0], b[2] - a[2]); if (L < 0.01) return;
    let n = [-(b[2] - a[2]) / L, 0, (b[0] - a[0]) / L]; const u0 = (a[0] * (b[0] - a[0]) + a[2] * (b[2] - a[2])) / L;
    const put = (buf, c, p0, p1, q0, q1) => buf.poly([[a[0], p0, a[2]], [b[0], p1, b[2]], [b[0], q1, b[2]], [a[0], q0, a[2]]], n, c, [[u0, p0], [u0 + L, p1], [u0 + L, q1], [u0, q0]]);
    if (bay) { put(B.plain, trim, l0, l1, h0, h1); return; }
    if (sp > Math.max(h0, h1)) put(m1, w1, l0, l1, h0, h1);
    else if (sp < Math.min(l0, l1)) put(m2, w2, l0, l1, h0, h1);
    else { put(m1, w1, Math.min(l0, sp), Math.min(l1, sp), Math.min(h0, sp), Math.min(h1, sp)); put(m2, w2, Math.max(l0, sp), Math.max(l1, sp), Math.max(h0, sp), Math.max(h1, sp)); }
  };
  for (const w of r.W) wall(w[0], w[1], w[2], w[3], w[4] * M, w[5] * M, w[6] * M, w[7] * M, w[8]);
  // openings
  const glass = (i) => { const q = hash(ox, oy, i); return dark && q < 0.34 ? [B.lit, new THREE.Color().setHSL(0.1, 0.75, 0.5 + q * 0.5)] : [B.glass, new THREE.Color(dark ? '#1c222a' : ['#39454e', '#434f57', '#4d5a61', '#3d4a50'][Math.floor(q * 4)])]; };
  r.O.forEach((o, i) => {
    const [x, y, deg, z, w, h, k, fl] = o, z0 = z * M, W = w * M, H = h * M; if (z0 < cut) return;
    const p = V(x, y, 0), n = [Math.cos(deg * D2R), 0, -Math.sin(deg * D2R)], t = [n[2], 0, -n[0]];                 // t: to the right, seen from outside
    const at = (u, v, d) => [p[0] + t[0] * u + n[0] * d, v, p[2] + t[2] * u + n[2] * d], rect = (buf, c, u0, u1, v0, v1, d) => buf.poly([at(u0, v0, d), at(u1, v0, d), at(u1, v1, d), at(u0, v1, d)], n, c);
    const box = (c, u0, u1, v0, v1, d) => { rect(B.plain, c, u0, u1, v0, v1, d); B.plain.poly([at(u0, v1, 0), at(u0, v1, d), at(u1, v1, d), at(u1, v1, 0)], [0, 1, 0], c); B.plain.poly([at(u0, v0, 0), at(u1, v0, 0), at(u1, v0, d), at(u0, v0, d)], [0, -1, 0], c); };
    const [G, gc] = glass(i), a = W / 2, z1 = z0 + H, fr = 0.1;
    if (k === 8) { rect(B.plain, col('#2b2d30'), -a, a, z0, z1, 0.03); return; }                       // an open parking deck
    if (opts.plain) { rect(G, k === 3 || k === 7 ? col(cd) : gc, -a, a, z0, z1, 0.03); return; }
    const frame = (u0, u1, v0, v1) => { box(trim, u0 - fr, u1 + fr, v1, v1 + fr * 1.3, 0.07); rect(B.plain, trim, u0 - fr, u0, v0, v1, 0.05); rect(B.plain, trim, u1, u1 + fr, v0, v1, 0.05); };
    const sash = (u0, u1, v0, v1) => { rect(G, gc, u0, u1, v0, v1, 0.02); rect(B.plain, trim, u0, u1, (v0 + v1) / 2 - 0.03, (v0 + v1) / 2 + 0.03, 0.035); };
    if (k <= 1) {
      sash(-a, a, z0, z1); frame(-a, a, z0, z1); box(trim, -a - fr, a + fr, z0 - 0.09, z0, 0.1);
      if (cs && (fl & 5) === 1 && k === 0 && W > 0.6) for (const s of [-1, 1]) { const u = s * (a + fr + 0.21); rect(B.plain, col(cs), u - 0.2, u + 0.2, z0, z1, 0.06); }
    } else if (k === 2) {
      const v = z1 - a, arc = (rr, d) => Array.from({ length: 9 }, (_, q) => at(Math.cos(Math.PI * q / 8) * rr, v + Math.sin(Math.PI * q / 8) * rr, d));
      B.plain.poly([at(-a - fr, v, 0.03), ...arc(a + fr, 0.03).reverse().reverse()], n, trim); rect(B.plain, trim, -a - fr, a + fr, z0 - 0.09, v, 0.03); G.poly(arc(a, 0.045), n, gc); rect(G, gc, -a, a, z0, v, 0.045); rect(B.plain, trim, -a, a, v - 0.03, v + 0.03, 0.055);
    } else if (k === 6) {
      rect(G, gc, -a, a, z0, z1, 0.02); frame(-a, a, z0, z1); box(trim, -a - fr, a + fr, z0 - 0.12, z0, 0.12); const m = Math.max(1, Math.round(W / 1.2)); for (let q = 1; q < m; q++) rect(B.plain, trim, -a + q * W / m - 0.03, -a + q * W / m + 0.03, z0, z1, 0.04);
      if (ca && (fl & 1)) B.plain.poly([at(-a - 0.2, z1 + 0.35, 0.05), at(-a - 0.2, z1 - 0.15, 1.1), at(a + 0.2, z1 - 0.15, 1.1), at(a + 0.2, z1 + 0.35, 0.05)], [n[0] * 0.5, 0.85, n[2] * 0.5], col(ca));
    } else if (k === 7) { rect(B.plain, trim, -a, a, z0, z1, 0.03); for (let q = 1; q < 4; q++) rect(B.plain, col('#9a968c'), -a, a, z0 + q * H / 4 - 0.02, z0 + q * H / 4 + 0.02, 0.04); } else {
      const dw = k === 4 ? 0.95 : k === 5 ? W : Math.min(W, 0.95), dh = Math.min(H, 2.12), leaf = (u0, u1) => { rect(B.plain, col(cd), u0, u1, z0, z0 + dh, 0.03); rect(G, gc, u0 + 0.16, u1 - 0.16, z0 + dh * 0.5, z0 + dh - 0.2, 0.045); };
      if (k === 4) { rect(B.plain, trim, -a, a, z0, z1, 0.02); for (const s of [-1, 1]) rect(G, gc, s < 0 ? -a + 0.06 : dw / 2 + 0.06, s < 0 ? -dw / 2 - 0.06 : a - 0.06, z0 + 0.55, z0 + dh, 0.035); if (H > dh + 0.2) rect(G, gc, -a + 0.06, a - 0.06, z0 + dh + 0.06, z1 - 0.05, 0.035); }
      if (k === 5) { leaf(-a, -0.02); leaf(0.02, a); } else leaf(-dw / 2, dw / 2);
      frame(-a, a, z0, z1);
    }
  });
  // chimneys, square to the house
  for (const [x, y, w, d, z] of r.C || []) {
    const q = (r.a || 0) * D2R, c = Math.cos(q), s = Math.sin(q), top = z * M, bot = Math.max(cut, top - 3.4), cc = r.g[0] === 0 ? w1 : col('#8b4a39'), P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const u = a * w / 2, v = b * d / 2; return [x + c * u - s * v, y + s * u + c * v]; });
    P.forEach((a, i) => { const b = P[(i + 1) % 4], A = V(a[0], a[1], 0), E = V(b[0], b[1], 0), l = Math.hypot(E[0] - A[0], E[2] - A[2]), n = [-(E[2] - A[2]) / l, 0, (E[0] - A[0]) / l]; B.brick.poly([[A[0], bot, A[2]], [E[0], bot, E[2]], [E[0], top, E[2]], [A[0], top, A[2]]], n, cc, [[0, bot], [l, bot], [l, top], [0, top]]); });
    B.plain.poly(P.map((a) => V(a[0], a[1], top)), [0, 1, 0], col('#5b544c'));
  }
  if (cut) return;
  // porches
  for (const p of r.P || []) {
    const zb = r.b * M, U = []; for (let i = 0; i < p.u.length; i += 2) U.push([p.u[i], p.u[i + 1]]);
    const sh = U.map((q) => new THREE.Vector2(q[0], q[1])), tri = THREE.ShapeUtils.triangulateShape(sh, []), deck = (z, c) => B.plain.tris(U.map((q) => V(q[0], q[1], z)), tri, [0, 1, 0], c);
    const brickish = p.s === 'brick', cc = brickish ? w1 : p.s === 'iron' ? col('#2c2c2c') : trim, levels = p.v ? p.v.map((z) => z * M) : Array.from({ length: p.l }, (_, i) => zb + i * r.fh * M);   // v: decks at their own heights (a new building's galleries)
    for (const [i, z] of levels.entries()) {
      deck(z, col('#8f8a80'));
      for (const [x0, y0, x1, y1] of p.e) {
        const a = V(x0, y0, 0), b = V(x1, y1, 0), l = Math.hypot(b[0] - a[0], b[2] - a[2]), n = [-(b[2] - a[2]) / l, 0, (b[0] - a[0]) / l];
        if (i === 0 && !p.v) { m1.poly([[a[0], 0, a[2]], [b[0], 0, b[2]], [b[0], z - 0.1, b[2]], [a[0], z - 0.1, a[2]]], n, r.g[0] < 2 ? w1 : col('#8a5544'), [[0, 0], [l, 0], [l, z], [0, z]]); B.plain.poly([[a[0], z - 0.12, a[2]], [b[0], z - 0.12, b[2]], [b[0], z, b[2]], [a[0], z, a[2]]].map((q) => [q[0] + n[0] * 0.04, q[1], q[2] + n[2] * 0.04]), n, trim); } else { deck(z - 0.24, trim); B.plain.poly([[a[0], z - 0.24, a[2]], [b[0], z - 0.24, b[2]], [b[0], z, b[2]], [a[0], z, a[2]]], n, trim); }
      }
      if (p.r !== 'none' && !opts.plain) for (const [x0, y0, x1, y1] of p.x) {
        const a = V(x0, y0, 0), b = V(x1, y1, 0), l = Math.hypot(b[0] - a[0], b[2] - a[2]), n = [-(b[2] - a[2]) / l, 0, (b[0] - a[0]) / l];
        if (i === 0 && !p.v && r.S && l < 6) {                                                                 // the steps come up here
          const s = V(r.S[0], r.S[1], 0), u = ((s[0] - a[0]) * (b[0] - a[0]) + (s[2] - a[2]) * (b[2] - a[2])) / l, d = Math.abs((s[0] - a[0]) * n[0] + (s[2] - a[2]) * n[2]);
          if (d < 0.9 && u > -0.2 && u < l + 0.2) { const g = r.S[3] * M / 2, seg = (u0, u1) => { if (u1 - u0 > 0.25) rail([a[0] + (b[0] - a[0]) * u0 / l, 0, a[2] + (b[2] - a[2]) * u0 / l], [a[0] + (b[0] - a[0]) * u1 / l, 0, a[2] + (b[2] - a[2]) * u1 / l], u1 - u0, n, z, p.r); }; seg(0, u - g); seg(u + g, l); continue; }
        }
        rail(a, b, l, n, z, p.r);
      }
    }
    for (const [x, y, zt] of p.c) {                                // tall columns are as thick as their height asks; some stand on brick piers a floor high
      const z1 = zt * M - 0.28, up = p.h ? zb + r.fh * M : zb; if (p.h) column(V(x, y, 0), zb, up, 'brick', w1);
      column(V(x, y, 0), up, z1, p.s === 'brick' && p.h ? 'round' : p.s, p.h ? trim : cc, p.g ? Math.max(1, (z1 - up) / 18 / 0.14) : 1);
    }
    // the beam the columns carry
    if (p.c.length) for (const [x0, y0, x1, y1] of p.x) { const a = V(x0, y0, 0), b = V(x1, y1, 0), z = Math.min(...p.c.map((c) => c[2])) * M - 0.05, l = Math.hypot(b[0] - a[0], b[2] - a[2]), n = [-(b[2] - a[2]) / l, 0, (b[0] - a[0]) / l]; for (const s of [-1, 1]) B.plain.poly([[a[0], z - 0.32, a[2]], [b[0], z - 0.32, b[2]], [b[0], z, b[2]], [a[0], z, a[2]]].map((q) => [q[0] + n[0] * 0.11 * s, q[1], q[2] + n[2] * 0.11 * s]), n.map((v) => v * s), trim); }
  }
  function rail(a, b, l, n, z, kind) {
    const h = 0.86; if (kind === 'brick') { for (const s of [-1, 1]) m1.poly([[a[0], z, a[2]], [b[0], z, b[2]], [b[0], z + h, b[2]], [a[0], z + h, a[2]]].map((q) => [q[0] + n[0] * 0.1 * s, q[1], q[2] + n[2] * 0.1 * s]), n.map((v) => v * s), w1, [[0, z], [l, z], [l, z + h], [0, z + h]]); return; }
    B.rail.poly([[a[0], z + 0.05, a[2]], [b[0], z + 0.05, b[2]], [b[0], z + h, b[2]], [a[0], z + h, a[2]]], n, kind === 'iron' ? col('#2b2b2b') : trim, [[0, 0], [l, 0], [l, 1], [0, 1]]);
  }
  function column(p, z0, z1, style, c, k = 1) {
    const prism = (k, r0, r1, a, b, buf = B.plain) => { for (let i = 0; i < k; i++) { const q0 = (i + 0.5) / k * 2 * Math.PI, q1 = (i + 1.5) / k * 2 * Math.PI, m = (q0 + q1) / 2, P = (q, rr, y) => [p[0] + Math.cos(q) * rr, y, p[2] + Math.sin(q) * rr]; buf.poly([P(q0, r0, a), P(q1, r0, a), P(q1, r1, b), P(q0, r1, b)], [Math.cos(m), 0, Math.sin(m)], c, [[i * 0.4, a], [i * 0.4 + 0.4, a], [i * 0.4 + 0.4, b], [i * 0.4, b]]); } }, sq = Math.SQRT2 / 2;
    if (opts.plain) { prism(4, 0.17 * 1.4, 0.17 * 1.4, z0, z1); return; }
    if (style === 'brick') { prism(4, 0.46 * sq, 0.46 * sq, z0 - Math.min(z0, 0.9), z1, m1); return; }
    if (style === 'tapered') { const y = Math.min(z0 + 1.0, z1 - 0.5); const keep = c; c = w1; prism(4, 0.56 * sq, 0.56 * sq, Math.max(0, z0 - 0.9), y, m1); c = keep; prism(4, 0.44 * sq, 0.3 * sq, y, z1); return; }
    if (style === 'round' || style === 'turned') { const q = (style === 'turned' ? 0.07 : 0.14) * k, b = 0.38 * sq * k, y = 0.14 * k; prism(4, b, b, z0, z0 + y); prism(k > 1.5 ? 12 : 8, q, q * 0.84, z0 + y, z1 - y); prism(4, b, b, z1 - y, z1 + 0.02); return; }
    const e = (style === 'iron' ? 0.07 : 0.24 * k) * sq; prism(4, e, e, z0, z1);
  }
  // steps up to the door
  for (const S of opts.plain ? [] : [...(r.S ? [r.S] : []), ...(r.T || [])]) {   // T: steps to a second door, one a plan adds
    const [x, y, deg, w, ns, land] = S, p = V(x, y, 0), n = [Math.cos(deg * D2R), 0, -Math.sin(deg * D2R)], t = [n[2], 0, -n[0]], a = w * M / 2, zb = r.b * M, c = r.g[0] < 2 ? col('#9a7b6c') : col('#a19c92');
    const at = (u, v, d) => [p[0] + t[0] * u + n[0] * d, v, p[2] + t[2] * u + n[2] * d];
    const block = (d0, d1, h) => { B.plain.poly([at(-a, h, d0), at(-a, h, d1), at(a, h, d1), at(a, h, d0)], [0, 1, 0], c); B.plain.poly([at(-a, 0, d1), at(a, 0, d1), at(a, h, d1), at(-a, h, d1)], n, c.clone().multiplyScalar(0.86)); for (const s of [-1, 1]) B.plain.poly([at(s * a, 0, d0), at(s * a, 0, d1), at(s * a, h, d1), at(s * a, h, d0)], t.map((v) => v * s), c); };
    if (land) block(-land * M, 0, zb);
    for (let i = 1; i < ns; i++) block((i - 1) * 0.29, i * 0.29, zb * (1 - i / ns));
  }
  // cornices and brackets along the front
  for (const [x0, y0, x1, y1, z, up, k, dir = r.n] of r.K || []) {
    const a = V(x0, y0, 0), b = V(x1, y1, 0), l = Math.hypot(b[0] - a[0], b[2] - a[2]); if (l < 0.3) continue; const n = [Math.cos(dir * D2R), 0, -Math.sin(dir * D2R)], z1 = z * M, u = up * M, dx = (b[0] - a[0]) / l, dz = (b[2] - a[2]) / l;
    const band = (c, y0_, y1_, d, buf = B.plain) => { const q = (s, y, e) => [s[0] + n[0] * e, y, s[2] + n[2] * e]; buf.poly([q(a, y0_, d), q(b, y0_, d), q(b, y1_, d), q(a, y1_, d)], n, c, [[0, y0_], [l, y0_], [l, y1_], [0, y1_]]); B.plain.poly([q(a, y1_, -0.2), q(b, y1_, -0.2), q(b, y1_, d), q(a, y1_, d)], [0, 1, 0], c); B.plain.poly([q(a, y0_, 0), q(b, y0_, 0), q(b, y0_, d), q(a, y0_, d)], [0, -1, 0], c); };
    if (k !== 5) band(r.fl > 1 && r.sp ? w2 : w1, z1 - 0.02, z1 + u, 0.015, r.fl > 1 && r.sp ? m2 : m1);
    if (k === 1 || k === 2) band(trim, z1 + u, z1 + u + 0.1, 0.09); else if (k === 3 || k === 4) { band(trim, z1 - 0.42, z1 - 0.1, 0.1); band(trim, z1 - 0.1, z1 + u + 0.06, 0.38); } else if (k === 0) band(trim, z1 + u - 0.12, z1 + u + 0.02, 0.12);
    if ((k === 4 || k === 5) && !opts.plain) { const m = Math.max(2, Math.round(l / 0.75)); for (let i = 0; i <= m; i++) { const s = 0.1 + (l - 0.2) * i / m, c = [a[0] + dx * s, a[2] + dz * s], q = (e, y, d) => [c[0] + dx * e + n[0] * d, y, c[1] + dz * e + n[2] * d], h = k === 4 ? z1 - 0.1 : z1 - 0.12; B.plain.poly([q(-0.05, h - 0.36, 0.12), q(0.05, h - 0.36, 0.12), q(0.05, h, 0.32), q(-0.05, h, 0.32)], n, trim); for (const e of [-0.05, 0.05]) B.plain.poly([q(e, h - 0.36, 0), q(e, h - 0.36, 0.12), q(e, h, 0.32), q(e, h, 0)], [dx * Math.sign(e), 0, dz * Math.sign(e)], trim); } }
  }
}

export const KEYS = ['brick', 'siding', 'shingle', 'stone', 'plain', 'roof', 'glass', 'lit', 'rail'];
export const buffers = () => Object.fromEntries(KEYS.map((k) => [k, new Buf()]));
function meshes(B, dark) {
  const M = materials(dark), out = {};
  for (const k of KEYS) if (B[k].idx.length) { const m = new THREE.Mesh(B[k].geometry(), M[k]); m.castShadow = k !== 'lit' && k !== 'glass'; m.receiveShadow = k !== 'lit'; out[k] = m; }
  return out;
}

// Every building, merged. hide(i)/show(i) take a building out of the picture and put it back; tint(i, on) lights a picked one.
export function drawAll(recs, { dark = false, plain = () => false } = {}) {
  const B = buffers(), spans = new Map();
  for (const r of recs) { const at = KEYS.map((k) => [B[k].idx.length, B[k].n]); addBuilding(B, r, dark, { plain: plain(r) }); spans.set(r.i, KEYS.map((k, j) => [at[j][0], B[k].idx.length, at[j][1], B[k].n])); }
  const group = new THREE.Group(), ms = meshes(B, dark), kept = new Map(), lit = new Map();
  for (const m of Object.values(ms)) group.add(m);
  const each = (i, fn) => { const s = spans.get(i); if (s) KEYS.forEach((k, j) => { if (ms[k] && s[j][1] > s[j][0]) fn(ms[k], s[j], k); }); };
  return { group, spans, triangles: KEYS.reduce((s, k) => s + B[k].idx.length / 3, 0),
    hide(i) { if (kept.has(i)) return; const st = []; each(i, (m, [a, b]) => { const ix = m.geometry.index; st.push([m, a, ix.array.slice(a, b)]); ix.array.fill(0, a, b); ix.needsUpdate = true; }); kept.set(i, st); },
    show(i) { for (const [m, a, v] of kept.get(i) || []) { m.geometry.index.array.set(v, a); m.geometry.index.needsUpdate = true; } kept.delete(i); },
    tint(i, on) {
      if (on === lit.has(i)) return;
      if (on) { const st = []; each(i, (m, [, , a, b], k) => { if (k === 'glass' || k === 'lit') return; const c = m.geometry.attributes.color, v = c.array.slice(a * 3, b * 3); st.push([m, a * 3, v]); for (let q = a * 3; q < b * 3; q += 3) { c.array[q] = Math.min(255, c.array[q] * 1.12 + 26); c.array[q + 1] = Math.min(255, c.array[q + 1] * 1.08 + 18); c.array[q + 2] = Math.min(255, c.array[q + 2] * 0.98 + 4); } c.needsUpdate = true; }); lit.set(i, st); } else { for (const [m, a, v] of lit.get(i)) { m.geometry.attributes.color.array.set(v, a); m.geometry.attributes.color.needsUpdate = true; } lit.delete(i); }
    } };
}

// The material of a building's ground-floor wall, for a wall this page rebuilds.
export function wallMaterial(r, dark = false) {
  const m = materials(dark)[WALL[r.g[0]]].clone();
  m.vertexColors = false; m.color.copy(tone(r.c[0], dark));
  return m;
}

// One building on its own, for a scene that changes part of it.
export function drawOne(r, { dark = false, above = 0 } = {}) {
  const B = buffers(); addBuilding(B, r, dark, { above }); const g = new THREE.Group(); for (const m of Object.values(meshes(B, dark))) g.add(m); return g;
}
