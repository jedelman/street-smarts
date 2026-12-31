// The front page's drawing: the plan for Military Circle on a flat canvas, moved from step to step as you scroll. Its data is
// plan.json, made from the plan itself (tools/front/plan.py). Metres east and north of the site's middle; z is up.
const $ = s => document.querySelector(s);
const stage = $('#stage'), cv = $('#map'), ctx = cv.getContext('2d'), planBox = $('#plan'), card = $('#card'), pick = $('#pick');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const DEG = Math.PI / 180;

// ---------- colors
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c, k = 1) => `rgb(${c.map(v => Math.max(0, Math.min(255, v * k)) | 0).join()})`;
const WHITE = [255, 255, 255], PALE = rgb('#f1efe9'), GREY = rgb('#d6dad3'), GREEN = rgb('#3fa54c'), ROOF = rgb('#e9e6df');
const USE = { s: rgb('#e0654c'), w: rgb('#3d74d6'), l: rgb('#ffc531') };
const STAGES = [null, rgb('#ffc531'), rgb('#ff8a3c'), rgb('#c56bb0'), rgb('#9fb0c6')];
const TREES = ['#5b8f45', '#6f8f5a', '#3f7046', '#c97f9a', '#c9d3b0', '#447a4c'];
const FOLK = ['#d8432f', '#2f5fb3', '#f0a51e', '#7b3f8c', '#1f7f86', '#ffffff', '#2c2f33'];
const SHOPS = ['#c8402f', '#1f5c7a', '#e0a02b', '#2f6b45', '#7a3b63', '#d96f32', '#25494f'];
const modes = {
  finish: b => b.wall,
  pale: () => PALE,
  uses: (b, i) => USE[b.u[i]],
  stages: b => STAGES[b.stage],
  law: b => b.f <= 4 ? GREEN : GREY
};
const banded = { uses: 1 };
const PATH = 1.83; // meters: the smooth stone path down every green street (the walk lays the same one: public/sparrow/streetfloor.js)
const roofOf = { stages: b => mix(modes.stages(b), WHITE, .28), law: b => mix(modes.law(b), WHITE, .28) };

// ---------- the drawing's state
const whole = { x: 52, y: -42, w: 900, h: 780 };
const V = {
  hero:     { ...whole, th: -24, el: 50, plan: 1, up: 1, mode: 'finish' },
  today:    { ...whole, th: 0, el: 89, plan: 0, up: 0, mode: 'finish', labels: 'today' },
  streets:  { ...whole, th: 0, el: 80, plan: 1, up: 0, mode: 'pale', labels: 'streets' },
  rain:     { x: 92, y: 112, w: 200, h: 170, th: -30, el: 44, plan: 1, up: 1, mode: 'pale', labels: 'rain' },
  courts:   { ...whole, th: -24, el: 56, plan: 1, up: 1, mode: 'pale' },
  block:    { x: 79, y: 268, w: 98, h: 96, th: -26, el: 50, plan: 1, up: 1, mode: 'finish', focus: [42] },
  building: { x: 85.5, y: 293, w: 47, h: 47, th: -30, el: 32, plan: 1, up: 1, mode: 'finish', focus: [42], open: 1 },
  home:     { x: 85.5, y: 293, w: 47, h: 47, th: -30, el: 32, plan: 1, up: 1, mode: 'finish', focus: [42], open: 1, home: 1 },
  day:      { x: 70, y: 40, w: 330, h: 330, th: 22, el: 30, plan: 1, up: 1, mode: 'uses' },
  stages:   { ...whole, th: 0, el: 64, plan: 1, up: 1, mode: 'stages', labels: 'stages', ring: 1 },
  law:      { ...whole, th: -24, el: 50, plan: 1, up: 1, mode: 'law' },
  look:     { ...whole, th: 18, el: 48, plan: 1, up: 1, mode: 'finish' }
};
let D, B = [], items = [], G = {}, W = 1, H = 1, dpr = 1;
let step = 'hero', cam, from, to, t0 = 0, dur = 0, modeA = 'finish', modeB = 'finish', chosen = null, queued = false;

const num = ['x', 'y', 's', 'th', 'el', 'plan', 'up', 'open', 'ring', 'focusT', 'lab'];
function target(v) {
  const s = Math.min(W / v.w, (H - (W < 600 ? 30 : 70)) / (v.h * Math.sin(v.el * DEG) + (v.open ? 14 : 0)));
  return { x: v.x, y: v.y, s, th: v.th * DEG, el: v.el * DEG, plan: v.plan, up: v.up, open: v.open || 0, ring: v.ring || 0, focusT: v.focus ? 1 : 0, lab: v.labels ? 1 : 0, focus: v.focus, mode: v.mode, labels: v.labels };
}
function go(v, ms = 1100) {
  const n = target(v);
  if (cam) { const turn = Math.round((cam.th - n.th) / (2 * Math.PI)) * 2 * Math.PI; n.th += turn; }
  if (!cam || still.matches) ms = 0;
  modeA = cam ? (now() < 1 ? (now() > .5 ? modeB : modeA) : modeB) : n.mode; modeB = n.mode;
  from = cam ? { ...cam } : n; to = n; t0 = performance.now(); dur = ms;
  if (!cam) cam = { ...n };
  if (n.focus) cam.focus = n.focus;
  cam.labels = n.labels;
  ask();
}
const now = () => dur ? Math.min(1, (performance.now() - t0) / dur) : 1;
const ask = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };
function frame() {
  queued = false;
  if (!D) return;
  const t = now(), e = t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
  if (to) for (const k of num) cam[k] = from[k] + (to[k] - from[k]) * e;
  if (to && t === 1) { cam.focus = to.focus; to = null; modeA = modeB; dur = 0; }
  draw(to ? e : 1);
  if (to) ask();
}

// ---------- geometry
let c, sn, se, ce, ox, oy, S;
const proj = (x, y, z) => { const dx = x - cam.x, dy = y - cam.y; return [ox + S * (dx * c - dy * sn), oy - S * se * (dx * sn + dy * c) - S * ce * z]; };
const depth = (x, y) => (x - cam.x) * sn + (y - cam.y) * c;
const zAt = i => i === 0 ? 0 : 4.4 + (i - 1) * 3.2;
const path = rs => { const p = new Path2D(); for (const poly of rs) for (const r of (Array.isArray(poly[0]) ? poly : [poly])) { for (let i = 0; i < r.length; i += 2) i ? p.lineTo(r[i], r[i + 1]) : p.moveTo(r[i], r[i + 1]); p.closePath(); } return p; };

function setup() {
  const stageOf = {};
  for (const k of D.blocks) stageOf[k[0]] = k[1];
  B = D.buildings.map((q, n) => {
    const p = []; for (let i = 0; i < q[2].length; i += 2) p.push([q[2][i], q[2][i + 1]]);
    let a = 0; p.forEach((v, i) => { const w = p[(i + 1) % p.length]; a += v[0] * w[1] - w[0] * v[1]; });
    const ccw = a > 0, cx = p.reduce((s, v) => s + v[0], 0) / p.length, cy = p.reduce((s, v) => s + v[1], 0) / p.length;
    const walls = p.map((v, i) => { const w = p[(i + 1) % p.length], L = Math.hypot(w[0] - v[0], w[1] - v[1]) || 1, k = ccw ? 1 : -1;
      const nx = k * (w[1] - v[1]) / L, ny = -k * (w[0] - v[0]) / L;
      return { a: v, b: w, L, nx, ny, lit: .86 + .2 * (nx * -.74 + ny * -.67), party: q[5].includes(i), court: q[4].includes(i), front: q[3] === i }; });
    return { n, k: q[0], f: q[1], p, ccw, cx, cy, walls, wall: rgb(q[6]), u: q[8], id: q[9], stage: stageOf[q[0]], top: zAt(q[1]) + .8, sign: SHOPS[(n * 7 + q[0]) % SHOPS.length] };
  });
  items = B.map(b => ({ b, x: b.cx, y: b.cy }));
  for (let i = 0; i < D.trees.length; i += 5) items.push({ t: 1, x: D.trees[i], y: D.trees[i + 1], r: D.trees[i + 2], h: D.trees[i + 3], c: TREES[D.trees[i + 4]] });
  for (let i = 0; i < D.folk.length; i += 2) items.push({ p: 1, x: D.folk[i], y: D.folk[i + 1], h: 1 + (i * 37 % 80) / 100, c: FOLK[(i / 2) % FOLK.length] });
  G = { site: path(D.site), squares: path(D.squares), greens: path(D.greens), marsh: path(D.marsh), water: path(D.water), courts: path(Object.values(D.courts)), feet: path(B.map(b => b.p.flat())), ring: path([D.ring]), lanes: [[], [], []] };
  for (const [kind, w, pts] of D.lanes) { const p = new Path2D(); for (let i = 0; i < pts.length; i += 2) i ? p.lineTo(pts[i], pts[i + 1]) : p.moveTo(pts[i], pts[i + 1]); G.lanes[kind].push([p, w]); }
}
let shadeKey = '', shade;
function shadows() {
  const flat = cam.open, key = `${cam.up.toFixed(3)}|${flat.toFixed(3)}`;
  if (key === shadeKey) return shade;
  shadeKey = key; shade = new Path2D();
  const poly = pts => { let a = 0; pts.forEach((v, i) => { const w = pts[(i + 1) % pts.length]; a += v[0] * w[1] - w[0] * v[1]; }); if (a < 0) pts = pts.slice().reverse(); pts.forEach((v, i) => i ? shade.lineTo(v[0], v[1]) : shade.moveTo(v[0], v[1])); shade.closePath(); };
  for (const b of B) { const z = b.top * cam.up * (1 - .96 * flat), dx = .46 * z, dy = .42 * z; poly(b.p.map(v => [v[0] + dx, v[1] + dy])); for (const w of b.walls) poly([w.a, w.b, [w.b[0] + dx, w.b[1] + dy], [w.a[0] + dx, w.a[1] + dy]]); }
  return shade;
}

// ---------- drawing
const quad = (a, b, c2, d) => { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c2[0], c2[1]); ctx.lineTo(d[0], d[1]); ctx.closePath(); };
function face(w, z0, z1, u0 = 0, u1 = 1) {
  const x0 = w.a[0] + (w.b[0] - w.a[0]) * u0, y0 = w.a[1] + (w.b[1] - w.a[1]) * u0, x1 = w.a[0] + (w.b[0] - w.a[0]) * u1, y1 = w.a[1] + (w.b[1] - w.a[1]) * u1;
  quad(proj(x0, y0, z0), proj(x1, y1, z0), proj(x1, y1, z1), proj(x0, y0, z1));
}
const seen = w => w.nx * sn + w.ny * c < -.01;
function building(b, t) {
  const inFocus = !cam.focus || cam.focus.includes(b.k), wash = inFocus ? 0 : cam.focusT * .72;
  const k = cam.up * (1 - .96 * cam.open * (inFocus && b.id !== 'h08' ? 1 : 1)), z = v => v * k;
  if (cam.open > .02 && b.k === 42 && b.id === 'h08') return exploded(b);
  const col = i => mix(mix(modes[modeA](b, i), modes[modeB](b, i), t), GREY, wash);
  const bands = banded[modeA] || banded[modeB], detail = S > 2.4 && wash < .5 && k > .5;
  for (const w of b.walls) {
    if (!seen(w)) continue;
    if (bands) for (let i = 0; i < b.f; i++) { ctx.beginPath(); face(w, z(zAt(i)), z(i === b.f - 1 ? b.top : zAt(i + 1))); ctx.fillStyle = css(col(i), w.lit); ctx.fill(); }
    else { ctx.beginPath(); face(w, 0, z(b.top)); ctx.fillStyle = css(col(1), w.lit); ctx.fill(); }
    if (detail && !w.party) {
      const n = Math.max(1, Math.floor(w.L / 2.5)), g = 1 / n;
      ctx.beginPath();
      for (let i = 1; i < b.f; i++) for (let j = 0; j < n; j++) face(w, z(zAt(i) + .8), z(zAt(i) + 2.6), (j + .5) * g - .52 / w.L, (j + .5) * g + .52 / w.L);
      if (!w.front) for (let j = 0; j < n; j++) face(w, z(.4), z(2.9), (j + .5) * g - .6 / w.L, (j + .5) * g + .6 / w.L);
      ctx.fillStyle = 'rgba(28,40,46,.78)'; ctx.fill();
      if (w.front) { const m = Math.max(1, Math.round(w.L / 4)); ctx.beginPath(); for (let j = 0; j < m; j++) face(w, z(.4), z(3.2), (j + .08) / m, (j + .92) / m); ctx.fillStyle = 'rgba(38,58,62,.85)'; ctx.fill(); ctx.beginPath(); face(w, z(3.3), z(4.1), .02, .98); ctx.fillStyle = b.sign; ctx.fill(); }
    }
  }
  ctx.beginPath(); b.p.forEach((v, i) => { const q = proj(v[0], v[1], z(b.top)); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath();
  const r = m => roofOf[m] ? roofOf[m](b) : ROOF;
  ctx.fillStyle = css(mix(mix(r(modeA), r(modeB), t), GREY, wash)); ctx.fill();
  if (S > .55) { ctx.lineWidth = Math.min(1.4, .5 + S * .08); ctx.strokeStyle = `rgba(40,45,40,${wash ? .12 : .3})`; ctx.stroke(); }
  if (detail) hut(b, z(b.top));
}
function hut(b, z) {
  const w = b.walls.find(q => q.front) || b.walls[0], ux = (w.b[0] - w.a[0]) / w.L, uy = (w.b[1] - w.a[1]) / w.L, at = (u, v) => [b.cx + ux * u + w.nx * v, b.cy + uy * u + w.ny * v];
  const r = [at(-2.6, -1.5), at(2.6, -1.5), at(2.6, 1.5), at(-2.6, 1.5)], out = [[-w.nx, -w.ny], [ux, uy], [w.nx, w.ny], [-ux, -uy]];
  out.forEach(([nx, ny], i) => { if (nx * sn + ny * c >= -.01) return; const q = r[i], t2 = r[(i + 1) % 4]; ctx.beginPath(); quad(proj(...q, z), proj(...t2, z), proj(...t2, z + 2.4), proj(...q, z + 2.4)); ctx.fillStyle = css(rgb('#cfcbc0'), .86 + .2 * (nx * -.74 + ny * -.67)); ctx.fill(); });
  ctx.beginPath(); quad(...r.map(q => proj(...q, z + 2.4))); ctx.fillStyle = '#f6f4ee'; ctx.fill(); ctx.stroke();
}
const words = () => W < 600 ? ['Two shops', 'Work', 'Three homes', 'Three homes'] : ['Two shops', 'Work: about 20 desks', 'Three homes', 'Three homes'];
function exploded(b) {
  // the corner order is street edge, side, court edge, side
  const o = cam.open, [p0, p1, p2, p3] = b.p, at = (u, v) => { const a = [p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u], d = [p3[0] + (p2[0] - p3[0]) * u, p3[1] + (p2[1] - p3[1]) * u]; return [a[0] + (d[0] - a[0]) * v, a[1] + (d[1] - a[1]) * v]; };
  const lift = i => zAt(i) + i * 4.6 * o;
  const tags = [];
  for (let i = 0; i < b.f; i++) {
    const z0 = lift(i), z1 = z0 + (i ? 3 : 4.2), use = b.u[i], cells = { s: [[0, .5, 0, 1], [.5, 1, 0, 1]], w: [[0, 1, 0, 1]], l: [[0, .33, 0, 1], [.33, .67, 0, 1], [.67, 1, 0, 1]] }[use];
    const polys = cells.map(q => { const r = [at(q[0], q[2]), at(q[1], q[2]), at(q[1], q[3]), at(q[0], q[3])]; return { r, c: USE[use], d: depth((r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2) }; }).sort((a, d) => d.d - a.d);
    for (const q of polys) {
      let a = 0; q.r.forEach((v, j) => { const w = q.r[(j + 1) % 4]; a += v[0] * w[1] - w[0] * v[1]; }); const k = a > 0 ? 1 : -1;
      q.r.forEach((v, j) => { const w = q.r[(j + 1) % 4], L = Math.hypot(w[0] - v[0], w[1] - v[1]), nx = k * (w[1] - v[1]) / L, ny = -k * (w[0] - v[0]) / L; if (nx * sn + ny * c >= -.01) return;
        const e = { a: v, b: w, L }; ctx.beginPath(); face(e, z0, z1); ctx.fillStyle = css(q.c, .84 + .16 * (nx * -.74 + ny * -.67)); ctx.fill();
        const m = Math.max(1, Math.floor(L / 2.6)); ctx.beginPath(); for (let g = 0; g < m; g++) face(e, z0 + .8, z0 + 2.4, (g + .5) / m - .5 / L, (g + .5) / m + .5 / L); ctx.fillStyle = 'rgba(22,36,27,.55)'; ctx.fill(); });
      ctx.beginPath(); q.r.forEach((v, j) => { const s = proj(v[0], v[1], z1); j ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); }); ctx.closePath(); ctx.fillStyle = css(mix(q.c, [255, 255, 255], .35)); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(22,36,27,.65)'; ctx.stroke();
    }
    ctx.beginPath(); [[.35, .03], [.65, .03], [.65, .36], [.35, .36]].forEach((u, j) => { const v = at(...u), s = proj(v[0], v[1], z1); j ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); }); ctx.closePath(); ctx.fillStyle = '#fbfcf9'; ctx.fill(); ctx.stroke();
    const e = b.p.map(v => proj(v[0], v[1], (z0 + z1) / 2)).sort((a, d) => d[0] - a[0])[0]; tags.push([e, words()[i]]);
    if (i === b.f - 1) { const v = at(.5, .2), s = proj(v[0], v[1], z1); tags.push([s, 'Stair and elevator', 1]); }
  }
  if (o > .9) later.push(() => { const g = proj(76, 268, 0), r = proj(58, 306, 0); tag('The court', Math.max(56, g[0]), Math.min(H - 84, g[1])); tag('The street', Math.max(48, r[0]), Math.max(20, r[1])); });
  if (o > .9) later.push(() => tags.forEach(([e, w, mid]) => mid ? tag(w, e[0], e[1] - 34, 'center', e) : tag(w, e[0] + 22, e[1], 'left', e)));
}
let later = [];
function tag(text, x, y, align = 'center', to2) {
  const px = W < 600 ? 13 : 15, max = align === 'left' ? Math.max(96, W - x - 14) : 240; ctx.font = `600 ${px}px "Atkinson Hyperlegible Next", Verdana, sans-serif`;
  const lines = []; let l = ''; for (const w of text.split(' ')) { const n = l ? l + ' ' + w : w; if (ctx.measureText(n).width > max - 14 && l) { lines.push(l); l = w; } else l = n; } lines.push(l);
  const w = Math.max(...lines.map(s => ctx.measureText(s).width)) + 14, h = lines.length * px * 1.25 + 8, x0 = align === 'left' ? x : x - w / 2;
  if (to2) { ctx.beginPath(); ctx.moveTo(to2[0], to2[1]); ctx.lineTo(align === 'left' ? x : x, y); ctx.strokeStyle = 'rgba(22,36,27,.7)'; ctx.lineWidth = 1.5; ctx.stroke(); }
  ctx.fillStyle = 'rgba(255,255,255,.94)'; ctx.beginPath(); ctx.roundRect(x0, y - h / 2, w, h, 5); ctx.fill();
  ctx.fillStyle = '#16241b'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; lines.forEach((s, i) => ctx.fillText(s, x0 + 7, y - h / 2 + 4 + px * .63 + i * px * 1.25));
}
const LABELS = {
  today: [['The mall, closed in 2023', 30, -60], ['Tent', -170, -245], ['Virginia Beach Boulevard', 170, 352], ['Military Highway', -375, 130]],
  streets: [['A green', 0, 0, 'greens'], ['A square', 0, 0, 'squares'], ['A green street', -210, 150, 'lane0'], ['A walking street', 230, -190, 'lane1']],
  rain: [['A green, below the street', 0, 0, 2], ['A pond', 108, 139]],
  stages: [['First', 0, 0, 42], ['First', 0, 0, 31], ['Next', 0, 0, 25], ['After the mall', 0, 0, 17], ['Other owners', 0, 0, 43]]
};
function draw(t) {
  c = Math.cos(cam.th); sn = Math.sin(cam.th); se = Math.sin(cam.el); ce = Math.cos(cam.el); S = cam.s; ox = W / 2; oy = H / 2 + (cam.open ? cam.open * S * 11 : cam.up * S * 5) - (W < 600 ? 10 : 22);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#e6ebe3'; ctx.fillRect(0, 0, W, H);
  // everything on the ground is drawn in meters, through one flat transform
  const o = proj(0, 0, 0); ctx.setTransform(dpr * S * c, -dpr * S * se * sn, -dpr * S * sn, -dpr * S * se * c, dpr * o[0], dpr * o[1]);
  if (photo.complete && photo.naturalWidth) { ctx.save(); ctx.scale(1, -1); ctx.drawImage(photo, -560, -480, 1240, 1040); ctx.restore(); }
  const p = cam.plan;
  if (p > .01) {
    ctx.globalAlpha = p * .58; ctx.fillStyle = '#e9eee6'; ctx.fillRect(-900, -900, 2000, 2000);
    ctx.globalAlpha = p; ctx.fillStyle = '#e8e4d8'; ctx.fill(G.site, 'evenodd');
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ['#c6dca8', '#f3e6cd', '#c6cacb'].forEach((k, i) => { ctx.strokeStyle = k; for (const [q, w] of G.lanes[i]) { ctx.lineWidth = w; ctx.stroke(q); } });
    ctx.strokeStyle = '#efeadd'; ctx.lineWidth = PATH; for (const [q] of G.lanes[0]) ctx.stroke(q);
    ctx.fillStyle = '#e7bd8f'; ctx.fill(G.squares, 'evenodd'); ctx.fillStyle = '#86bf63'; ctx.fill(G.greens, 'evenodd'); ctx.fillStyle = '#a7b765'; ctx.fill(G.marsh, 'evenodd'); ctx.fillStyle = '#5aa9c6'; ctx.fill(G.water, 'evenodd');
    const early = step === 'streets' && !chosen ? 1 - .82 * (to ? t : 1) : 1;
    ctx.globalAlpha = p * early; ctx.fillStyle = '#e3d8c2'; ctx.fill(G.courts, 'evenodd');
    if (cam.up < .5) { ctx.globalAlpha = p * .5 * (1 - cam.up * 2); ctx.fillStyle = '#f7f5ee'; ctx.fill(G.feet, 'evenodd'); }
    if (cam.up > .02) { ctx.globalAlpha = .24 * p; ctx.fillStyle = '#1d2f33'; ctx.fill(shadows(), 'nonzero'); }
    ctx.globalAlpha = 1;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); later = [];
  if (p > .4) {
    const pad = 60 + S * 14;
    const vis = []; for (const i of items) { if (i.p && S < 2.6) continue; const q = proj(i.x, i.y, 0); if (q[0] < -pad || q[0] > W + pad || q[1] < -pad || q[1] > H + pad + S * 20) continue; i.d = depth(i.x, i.y); i.q = q; vis.push(i); }
    vis.sort((a, b) => b.d - a.d);
    for (const i of vis) {
      if (i.b) { if (cam.up > .02) building(i.b, t); continue; }
      const q = i.q, open = cam.open; ctx.globalAlpha = p;
      if (i.t) {
        if (open > .3 && Math.hypot(i.x - 80, i.y - 285) < 34) continue;
        const r = i.r * S, z = i.h * S * ce; if (S > 2.4) { ctx.strokeStyle = '#6b5744'; ctx.lineWidth = .35 * S; ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(q[0], q[1] - z * .6); ctx.stroke(); }
        const cy = q[1] - z * .66; ctx.fillStyle = i.c;
        if (S > 2.4) { ctx.beginPath(); for (let j = 0; j < 7; j++) { const a = j * .9 + i.x, k = r * .52; ctx.moveTo(q[0] + Math.cos(a) * r * .5 + k, cy + Math.sin(a) * r * .42); ctx.arc(q[0] + Math.cos(a) * r * .5, cy + Math.sin(a) * r * .42, k, 0, 7); } ctx.fill(); ctx.fillStyle = 'rgba(255,255,220,.16)'; ctx.beginPath(); ctx.arc(q[0] - r * .25, cy - r * .3, r * .5, 0, 7); ctx.fill(); }
        else { ctx.beginPath(); ctx.arc(q[0], cy, r, 0, 7); ctx.fill(); }
      } else {
        const h = i.h * S * Math.max(ce, .5), w = .24 * S; ctx.fillStyle = 'rgba(20,30,30,.25)'; ctx.beginPath(); ctx.ellipse(q[0] + w, q[1], w * 2, w, 0, 0, 7); ctx.fill();
        ctx.strokeStyle = i.c; ctx.lineWidth = w * 1.9; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(q[0], q[1] - w); ctx.lineTo(q[0], q[1] - h * .62); ctx.stroke(); ctx.fillStyle = '#8a5a3c'; ctx.beginPath(); ctx.arc(q[0], q[1] - h * .9, w * 1.05, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  if (cam.ring > .02) { ctx.globalAlpha = cam.ring; ctx.setLineDash([9, 7]); ctx.lineWidth = 3; ctx.strokeStyle = '#16241b'; ctx.beginPath(); for (let i = 0; i < D.ring.length; i += 2) { const q = proj(D.ring[i], D.ring[i + 1], 0); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); } ctx.closePath(); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
  if (cam.labels && !chosen && !(to && t < .8)) for (const [text, x, y, at] of LABELS[cam.labels]) {
    let q; if (at === 2) q = proj(66, 86, 0); else if (typeof at === 'number') { const k = D.blocks.find(b => b[0] === at); q = proj(k[6], k[7], 26); } else if (/^lane/.test(at)) { const m = D.lanes.filter(l => l[0] === +at[4]).map(l => { const h = Math.floor(l[2].length / 4) * 2; return [l[2][h], l[2][h + 1]]; }).sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y))[0]; q = proj(m[0], m[1], 0); } else if (at) { const r = D[at].map(v => v[0]).sort((a, b) => b.length - a.length)[at === 'greens' ? 1 : 0]; let sx = 0, sy = 0; for (let i = 0; i < r.length; i += 2) { sx += r[i]; sy += r[i + 1]; } q = proj(2 * sx / r.length, 2 * sy / r.length, 0); } else q = proj(x, y, 0);
    ctx.font = '600 15px sans-serif'; const half = ctx.measureText(text).width / 2 + 12; tag(text, Math.max(half, Math.min(W - half, q[0])), Math.max(18, q[1]));
  }
  later.forEach(f => f());
}

// ---------- the floor plan of one home
function floorPlan() {
  const u = 20, X = .25, Y = .35, FW = 19.45, FD = 15, small = W < 600, A = 6.2, M = X + A + .1, MW = FW - 2 * M;
  const side = [[0, 0, 3.05, 4.2, 'Bedroom', 'b'], [3.15, 0, 3.05, 4.2, 'Bedroom', 'b'], [0, 4.3, 6.2, 1.1, '', 'h'], [0, 5.5, 2.4, 2.3, 'Bath', 'w'], [2.5, 5.5, 3.7, 2.3, 'Kitchen', 'l'], [0, 7.9, 6.2, 6.4, 'Living and dining', 'l']];
  const sideDoors = [[1.9, 4.15, .9, .25], [3.4, 4.15, .9, .25], [1.2, 5.35, .8, .25], [4.2, 5.35, 1, .25], [2.7, 7.75, 3.3, .25]];
  const mid = [[0, 5.5, 2.3, 2.3, 'Bath', 'w'], [2.4, 5.5, MW - 2.4, 2.3, 'Kitchen', 'l'], [0, 7.9, 3, 6.4, 'Bedroom', 'b'], [3.1, 7.9, MW - 3.1, 6.4, 'Living', 'l']];
  const midDoors = [[2.25, 6.9, .25, .8], [3.6, 7.75, 2.4, .25], [2.95, 8.3, .25, .9]];
  const fill = { b: '#ffd970', l: '#ffc08a', h: '#fff3d6', w: '#cfe3ea' };
  let s = `<rect x="-60" y="-62" width="${FW * u + 120}" height="62" fill="#e8dfcc"/><rect x="-60" y="${FD * u}" width="${FW * u + 120}" height="110" fill="#ddd0b8"/>`;
  for (const [x, y, r] of [[-14, 62, 24], [196, 76, 22], [402, 60, 25]]) s += `<circle cx="${x}" cy="${FD * u + y}" r="${r}" fill="#4d8a4f"/>`;
  s += `<rect width="${FW * u}" height="${FD * u}" fill="#2b332d"/>`;
  const box = (x, y, w, h, col) => `<rect x="${(x * u).toFixed(1)}" y="${(y * u).toFixed(1)}" width="${(w * u).toFixed(1)}" height="${(h * u).toFixed(1)}" fill="${col}"/>`;
  for (const m of [0, 1]) {
    const px = (x, w) => m ? FW - X - x - w : X + x;
    for (const [x, y, w, h, , k] of side) s += box(px(x, w), Y + y, w, h, fill[k]);
    for (const [x, y, w, h] of sideDoors) s += box(px(x, w), Y + y, w, h, '#fff3d6');
    for (const x of [.75, 3.9]) s += box(px(x, 1.6), .06, 1.6, .2, '#bfe3f2');
    s += box(px(.7, 4.8), FD - .28, 4.8, .2, '#bfe3f2');
  }
  for (const [x, y, w, h, , k] of mid) s += box(M + x, Y + y, w, h, fill[k]);
  for (const [x, y, w, h] of midDoors) s += box(M + x, Y + y, w, h, '#fff3d6');
  s += box(M + .7, FD - .28, 1.6, .2, '#bfe3f2') + box(M + 3.6, FD - .28, 2.6, .2, '#bfe3f2');
  s += box(M, Y, MW, 5.4, '#fbfcf9') + box(M + .6, .06, 2.6, .2, '#bfe3f2') + box(M - .15, Y + 4.35, .2, 1, '#fff3d6') + box(M + MW - .05, Y + 4.35, .2, 1, '#fff3d6') + box(M + 3, Y + 5.35, 1, .2, '#fff3d6');
  for (let i = 0; i < 10; i++) s += `<path d="M${(M + .5 + i * .3) * u} ${(Y + .4) * u}v${2.3 * u}" stroke="#2b332d" stroke-width="1"/>`;
  s += `<path d="M${(M + .5) * u} ${(Y + 1.55) * u}h${2.7 * u}" stroke="#2b332d" stroke-width="1.5"/><rect x="${(M + 4.2) * u}" y="${(Y + .5) * u}" width="${1.8 * u}" height="${1.8 * u}" fill="#d5ddd3" stroke="#2b332d"/><path d="M${(M + 4.2) * u} ${(Y + .5) * u}l${1.8 * u} ${1.8 * u}m0 ${-1.8 * u}l${-1.8 * u} ${1.8 * u}" stroke="#2b332d"/>`;
  const tx = (x, y, t2, a = 'middle', c2 = '#16241b', z = small ? 14.2 : 13.5) => `<text x="${(x * u).toFixed(1)}" y="${(y * u).toFixed(1)}" text-anchor="${a}" fill="${c2}" font-size="${z}" font-weight="600">${t2}</text>`;
  const name = (x, y, w, h, l) => { const two = l.length > 12 && w < 6.4; return two ? tx(x + w / 2, y + h / 2 - .15, 'Living') + tx(x + w / 2, y + h / 2 + .65, 'and dining') : tx(x + w / 2, y + h / 2 + .22, l); };
  for (const [x, y, w, h, l] of side) if (l) s += name(X + x, Y + y, w, h, l) + name(FW - X - x - w, Y + y, w, h, l);
  for (const [x, y, w, h, l] of mid) s += name(M + x, Y + y, w, h, l);
  s += tx(FW / 2, Y + 3.7, 'Stair, elevator', 'middle', '#16241b', 13) + tx(FW / 2, Y + 4.9, 'Landing', 'middle', '#16241b', 13);
  s += tx(FW / 2, small ? -.35 : -1.2, 'Street', 'middle', '#16241b', 17) + tx(FW / 2, small ? FD + 1.05 : FD + 1.9, 'Court', 'middle', '#16241b', small ? 17 : 19);
  planBox.innerHTML = `<svg viewBox="${small ? '-12 -24 413 354' : '-60 -62 509 472'}" preserveAspectRatio="xMidYMid meet" font-family="Atkinson Hyperlegible Next, Verdana, sans-serif">${s}</svg>`;
}

// ---------- blocks: tap, pick, card
function choose(id) {
  const k = D.blocks.find(b => b[0] === id); if (!k) return;
  chosen = id; planBox.classList.remove('on');
  const [homes, desks, shops] = k[2], when = ['', 'Could be first: empty city pavement, outside the ring road.', 'Next: empty parking.', 'After the mall comes down.', 'On land that is wholly or partly someone else\u2019s.'][k[1]], about = v => v.toLocaleString('en-US');
  const span = Math.max(80, ...B.filter(b => b.k === id).flatMap(b => b.p.map(v => 2.25 * Math.hypot(v[0] - k[6], v[1] - k[7]))));
  card.replaceChildren();
  const add = (tag2, text) => { const e = document.createElement(tag2); e.textContent = text; card.append(e); return e; };
  add('h3', `About ${about(homes)} homes`);
  add('p', `Also about ${about(desks)} desks and ${shops} shopfronts, in ${k[3]} buildings.`);
  add('p', (k[4] ? `Court: ${(k[4] / 4046.86).toFixed(2)} acre. ` : 'No court: the block is too narrow. ') + `Up to ${k[5]} stories.`);
  add('p', when);
  const back = add('button', 'Back'); back.onclick = () => unpick();
  card.hidden = false; pick.value = id;
  go({ x: k[6], y: k[7], w: span, h: span, th: cam.th / DEG, el: 50, plan: 1, up: 1, mode: 'finish', focus: [id] });
}
function unpick(move = true) { chosen = null; card.hidden = true; pick.value = ''; if (move) show(step, true); }
function show(name, force) {
  if (name === step && !force) return;
  step = name; if (chosen) { chosen = null; card.hidden = true; pick.value = ''; }
  planBox.classList.toggle('on', !!V[name].home); go(V[name], name === 'hero' && !cam ? 0 : 1200);
}
function hit(px, py) {
  const inside = (r, x, y) => { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) k = !k; return k; };
  for (const z of [16, 10, 0]) { const a = (px - ox) / S, b = (oy - py - S * ce * z * cam.up) / (S * se), x = cam.x + a * c + b * sn, y = cam.y - a * sn + b * c; const h = B.find(q => inside(q.p, x, y)); if (h) return h.k;
    if (!z) for (const [k, r] of Object.entries(D.courts)) { const v = []; for (let i = 0; i < r.length; i += 2) v.push([r[i], r[i + 1]]); if (inside(v, x, y)) return +k; } }
  return null;
}
let drag = null;
cv.addEventListener('pointerdown', e => { if (!D) return; drag = { x: e.clientX, y: e.clientY, th: cam.th, moved: false }; });
addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 6) { if (!drag.moved) { drag.moved = true; settle(); cv.classList.add('turning'); } cam.th = drag.th + dx * .006; ask(); } });
const lift = e => { if (!drag) return; const d = drag; drag = null; cv.classList.remove('turning'); if (!d.moved && e.type === 'pointerup' && Math.abs(e.clientY - d.y) < 8) { const r = cv.getBoundingClientRect(), k = cam.plan > .5 && hit(e.clientX - r.left, e.clientY - r.top); if (k) choose(k); else if (chosen) unpick(); } };
addEventListener('pointerup', lift); addEventListener('pointercancel', lift);
const settle = () => { if (to) { Object.assign(cam, to); to = null; modeA = modeB; dur = 0; } };
const nudge = (th, z) => { settle(); from = { ...cam }; to = { ...cam, th: cam.th + th, s: Math.max(.3, Math.min(30, cam.s * z)) }; t0 = performance.now(); dur = still.matches ? 0 : 350; ask(); };
$('#left').onclick = () => nudge(.4, 1); $('#right').onclick = () => nudge(-.4, 1); $('#in').onclick = () => nudge(0, 1.4); $('#out').onclick = () => nudge(0, 1 / 1.4);
cv.addEventListener('keydown', e => { const k = { ArrowLeft: [.25, 1], ArrowRight: [-.25, 1], '+': [0, 1.4], '=': [0, 1.4], '-': [0, 1 / 1.4] }[e.key]; if (k) { e.preventDefault(); nudge(...k); } });
pick.onchange = () => pick.value ? choose(+pick.value) : unpick();

// ---------- scroll and size
const steps = [...document.querySelectorAll('.step')];
function watch() {
  const small = innerWidth <= 860, line = small ? innerHeight * .5 + innerHeight * .24 : innerHeight * .55;
  let on = steps[0]; for (const s of steps) if (s.getBoundingClientRect().top < line) on = s;
  show(on.dataset.v);
}
let ticking = false;
addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; if (D) watch(); }); } }, { passive: true });
function size() {
  if (cam && W === stage.clientWidth && H === stage.clientHeight) return; // the first call from the observer, once the opening is under way
  W = stage.clientWidth; H = stage.clientHeight; dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr;
  if (!D) return; floorPlan(); if (chosen) choose(chosen); else { to = null; cam = null; go(V[step], 0); }
}
new ResizeObserver(size).observe(stage);

/** The first thing you see is the site as it is. Then the village rises out of the parking lots. (Not if you've asked for less motion, or are already further down.) */
function open() {
  if (still.matches || steps[1].getBoundingClientRect().top < innerHeight * .55) return watch();
  settle(); Object.assign(cam, { plan: 0, up: 0 }); ask();
  let rising = false; const rise = () => { if (rising) return; rising = true; setTimeout(() => { if (step === 'hero' && !to && !chosen) go(V.hero, 2600); }, 700); };
  if (photo.complete) rise(); else { photo.addEventListener('load', rise); setTimeout(rise, 2500); }
}
const photo = new Image(); photo.onload = ask; photo.src = '/front/aerial.webp';
fetch('/front/plan.json').then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).then(d => {
  D = d; setup(); $('.tools').hidden = false;
  d.blocks.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0]).forEach(b => { const o = document.createElement('option'); o.value = b[0]; o.textContent = `Block ${b[0]}: ${b[2][0]} homes`; pick.append(o); });
  size(); open();
}).catch(() => { const p = document.createElement('p'); p.className = 'fail'; p.textContent = 'The drawing didn\u2019t load. The text still tells the story; reloading the page may bring the drawing back.'; stage.append(p); });
