// showcase.mjs: this build's showcase shots for Ghent, chosen from the build's own data by stated criteria, each with
// why it was chosen in numbers; then (with --capture) photographed in the walk, so the gallery shows what you'll see
// when you go there.
//
//   node tools/ghent/showcase.mjs                         choose: writes public/sites/ghent-streets/showcase.json
//   node tools/ghent/showcase.mjs --capture               and photograph each shot into showcase/<id>.jpg, the page's files
//                                                         answered from public/ (or --capture <url>, a site that's up)
//   node tools/ghent/showcase.mjs --capture --only courtyard,walking
//                                                         photograph only those shots (the rest keep their photos)
//   node tools/ghent/showcase.mjs --tour --glb /archive/ghent-streets/ghent-first/model.glb --out <dir> --capture <url>
//                                                         an archived build's showcase: its tour's six stops
//
// The criteria (one shot each, never two of the same lot):
//   walking   the longest single line of walking street (the first change to the baseline, or the car-free change
//             where the build has one), looked along
//   bus       the car-free change's longest single line of bus street, looked along
//   newhomes  the car-free change's lot with the most new homes, looked across its largest yard
//   courtyard the courtyard passage with the most shops opening onto it (ties: the shortest, so its shops are near
//             enough its heart to show in one frame), looked into
//   porches   the block face with the most porches (at least six house fronts), as the buildings' records have them
//   cafe      a converted café or bistro whose house keeps a full porch: the adaptive reuse in one frame
//   stacked   the apartment building with the widest porch two storeys high or more
//   twotone   the block face with the most two-tone houses (brick below, shingle or siding above, read from photographs)
//   lanterns  the densest run of Colonial lanterns, where Dominion's records put them
//   everyday  the ground floor that would bring the most lots a weekly need (coffee, bread, groceries, hardware, a
//             haircut, dry cleaning) within five minutes that today is more than ten minutes away (Day to day's network)
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { prepare, fromPoint, metresTo } from "../../public/sites/ghent-streets/walkgraph.js";
import { streetCost, courtyardCost, sum } from "../../public/sites/ghent-streets/streetcost.js";

const ROOT = new URL("../../", import.meta.url).pathname;
const SITE = `${ROOT}public/sites/ghent-streets/`;
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);

// ---------------------------------------------------------------- the build's data
function readGlb(path) {
  const b = readFileSync(path);
  const n = b.readUInt32LE(12), gltf = JSON.parse(b.subarray(20, 20 + n).toString());
  const T = gltf.nodes[0].extras.streetSmarts, d = T.detail, bv = gltf.bufferViews[d.walls.bufferView];
  const s0 = 20 + n + 8, off = b.byteOffset + s0 + (bv.byteOffset || 0);
  const W = new Float32Array(b.buffer.slice(off, off + d.walls.count * 36));
  // The trees as drawn: each crown's middle and its half-width and half-height (instanced meshes), and its trunk's foot.
  const vec3 = (i) => { const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], o = b.byteOffset + s0 + (v.byteOffset || 0) + (a.byteOffset || 0); return new Float32Array(b.buffer.slice(o, o + a.count * 12)); };
  const at = gltf.nodes.map((q) => q.extensions && q.extensions.EXT_mesh_gpu_instancing).filter(Boolean)[0].attributes;
  const C = vec3(at.TRANSLATION), R = vec3(at.SCALE), trees = [];
  for (let i = 0; i < C.length; i += 3) trees.push({ x: C[i], y: C[i + 1], z: C[i + 2], r: R[i], h: R[i + 1] });
  return { gltf, T, W, trees };
}
const nice = (a) => (a || "").split(/\s+/).map((w) => (/^\d/.test(w) ? w : w[0] + w.slice(1).toLowerCase())).join(" ");
const BIZ = { coffee: "a coffee shop", bistro: "a bistro", bakery: "a bakery", books: "a bookshop", greengrocer: "a greengrocer's",
  florist: "a florist's", hardware: "a hardware store", bikes: "a bike shop", records: "a record shop", hairdresser: "a hairdresser's",
  barber: "a barbershop", cleaners: "a dry cleaner's", tailor: "a tailor's", accountant: "an accountant's office",
  architect: "an architects' studio", design: "a design studio", dentist: "a dentist's office", gallery: "an art gallery", yoga: "a yoga studio" };

function chooseShots() {
  const { T, W, trees } = readGlb(`${SITE}model.glb`);
  const S = JSON.parse(readFileSync(`${ROOT}data/ghent/survey.json`));
  const PR = JSON.parse(readFileSync(`${ROOT}data/ghent/proposal.json`));
  const E = prepare(JSON.parse(readFileSync(`${SITE}everyday.json`)));
  const parcel = Object.fromEntries(S.parcels.map((p) => [p.gpin, p]));
  const plan = PR.parcels;
  const wall = (i) => ({ A: [W[i * 9], W[i * 9 + 1]], u: [W[i * 9 + 2], W[i * 9 + 3]], n: [W[i * 9 + 4], W[i * 9 + 5]], L: W[i * 9 + 6] });
  const at = (w, along, out) => [w.A[0] + w.u[0] * along + w.n[0] * out, w.A[1] + w.u[1] * along + w.n[1] * out];
  const r2 = (p) => p.map((v) => Math.round(v * 100) / 100);
  // Every front with a door to its street, and its porch as the building's record has it: how far along its wall, how many storeys.
  const fronts = T.yards.rows.map((y) => {
    const w = wall(y[0]);
    const row = { door: y[1], depth: y[2], lotLo: y[3], lotHi: y[4], form: y[5], first: y[6], floors: y[7], built: y[8], converted: y[9] === 1 };
    const g = { porch: y[12] ? { lo: y[12][0], hi: y[12][1], storeys: y[12][4] } : null };
    const a = parcel[y[10]] && parcel[y[10]].address, m = /^(\d+)\s+(.+)$/.exec(a || "");
    return { y, w, row, g, gpin: y[10], twotone: y[11] === 1, address: a, num: m ? +m[1] : null, street: m ? m[2] : null };
  });
  const used = new Set(), shots = [];
  // Is the camera's boom clear? No tree trunk and no building within it (behind the sparrow, toward the camera).
  const trunks = trees.map((t) => [t.x, t.z]);
  const footprints = S.buildings.filter((b) => b.poly.length >= 3).map((b) => b.poly.map(([x, y]) => [x, -y]));
  const CF = JSON.parse(readFileSync(`${SITE}changes.json`)).carfree ? JSON.parse(readFileSync(`${ROOT}data/ghent/carfree.json`)) : null;
  if (CF) for (const l of CF.lots) for (const poly of l.buildings) footprints.push(poly.map(([x, y]) => [x, -y]));
  const inside = (ring, x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
  const clear = (stand, look) => {
    const dx = look[0] - stand[0], dz = look[2] - stand[1], d = Math.hypot(dx, dz), hx = dx / d, hz = dz / d;
    for (let k = 0; k <= 5; k += 0.5) {
      const x = stand[0] - hx * k, z = stand[1] - hz * k;
      if (trunks.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 1.3)) return false;
      if (footprints.some((r) => Math.abs(r[0][0] - x) < 60 && Math.abs(r[0][1] - z) < 60 && inside(r, x, z))) return false;
    }
    return true;
  };
  // And does a crown hang between the camera (behind and above the sparrow) and what it looks at?
  const seen = (stand, look) => {
    const d = Math.hypot(look[0] - stand[0], look[2] - stand[1]), cx = stand[0] - ((look[0] - stand[0]) / d) * 4, cz = stand[1] - ((look[2] - stand[1]) / d) * 4;
    for (const t of trees) {
      if (Math.abs(t.x - look[0]) > 40 || Math.abs(t.z - look[2]) > 40) continue;
      for (let k = 0; k <= 0.92; k += 0.04) {
        const x = cx + (look[0] - cx) * k, y = 2.2 + (look[1] - 2.2) * k, z = cz + (look[2] - cz) * k;
        if (((x - t.x) ** 2 + (z - t.z) ** 2) / t.r ** 2 + (y - t.y) ** 2 / t.h ** 2 < 1.1) return false;
      }
    }
    return true;
  };
  const facing = (f, out, side = 0, lookY = 2.6, pitch = -60) => {
    const look = at(f.w, f.row.door, 0.5), L = [look[0], lookY, look[1]];
    for (const test of [(s) => clear(s, L) && seen(s, L), (s) => clear(s, L)]) for (const sd of [side, -side, side * 1.6, -side * 1.6, 0]) {
      for (const o of [out, out - 1.2, out + 1.5]) {
        const stand = at(f.w, f.row.door + sd, f.row.depth + o);
        if (test(stand)) return { stand: r2(stand), look: r2(L), pitch };
      }
    }
    return { stand: r2(at(f.w, f.row.door + side, f.row.depth + out)), look: r2(L), pitch };
  };
  const blockOf = (f) => `${f.street}|${Math.floor(f.num / 100) * 100}|${f.num % 2}`;
  const blocks = new Map();
  for (const f of fronts) if (f.street && f.num != null) { const k = blockOf(f); if (!blocks.has(k)) blocks.set(k, []); blocks.get(k).push(f); }
  const alongBlock = (fs, h = 4.5, lookY = 3) => {
    // Stand on the sidewalk before the first front and look along the block to the last.
    const u = fs[0].w.u, key = (f) => { const d = at(f.w, f.row.door, 0); return d[0] * u[0] + d[1] * u[1]; };
    const o = [...fs].sort((a, b) => key(a) - key(b)), first = o[0], last = o[o.length - 1];
    const s = at(first.w, first.row.door - 5, first.row.depth + h), l = at(last.w, last.row.door, 1);
    return { stand: r2(s), look: r2([l[0], lookY, l[1]]), pitch: -60 };
  };
  const diagonal = (fs, lookY = 3) => {
    // From the street, at a slant onto the middle of the block, so three or four fronts show at once; the first
    // stand along the block whose camera has a clear view.
    const u = fs[0].w.u, key = (f) => { const d = at(f.w, f.row.door, 0); return d[0] * u[0] + d[1] * u[1]; };
    const order = [...fs].sort((a, b) => key(a) - key(b)), half = Math.floor(fs.length / 2), mid = order[half];
    const fromMiddle = order.map((f, i) => [Math.abs(i - half), f]).sort((a, b) => a[0] - b[0]).map((q) => q[1]);
    for (const test of [(s, l) => clear(s, l) && seen(s, l), clear]) for (const f of fromMiddle) for (const side of [-7, 7, -5, 5, -9, 9, -11, 11, -3, 3]) {
      for (const out of [5.5, 4.8, 6.3]) {
        const st = at(f.w, f.row.door + side, f.row.depth + out), l = at(f.w, f.row.door - Math.sign(side) * 5, 0.5);
        const look = [l[0], lookY, l[1]];
        if (test(st, look)) return { stand: r2(st), look: r2(look), pitch: -60, zoom: 0.75 };
      }
    }
    const st = at(mid.w, mid.row.door - 7, mid.row.depth + 5.5), l = at(mid.w, mid.row.door + 5, 0.5);
    return { stand: r2(st), look: r2([l[0], lookY, l[1]]), pitch: -60, zoom: 0.75 };
  };
  const label = (k) => { const [st, b, par] = k.split("|"); return { street: nice(st), block: b, side: par === "1" ? "odd" : "even" }; };
  const CH = JSON.parse(readFileSync(`${SITE}changes.json`)), PRICES = JSON.parse(readFileSync(`${SITE}streetprices.json`));
  const pointAt = (line, d) => { // the point d metres along a polyline (survey metres), and the direction there
    for (let j = 1; j < line.length; j++) {
      const a = line[j - 1], b = line[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d <= L || j === line.length - 1) { const f = Math.min(1, d / L); return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], u: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] }; }
      d -= L;
    }
  };
  const spanText = ([lo, hi]) => { const f = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}k`); return f(lo) === f(hi) ? f(lo) : `${f(lo)}–${f(hi)}`; };

  // walking
  {
    let best = null;
    for (const [src, piece] of Object.entries(CH.streets.pieces)) {
      if (piece.treatment !== "walking") continue;
      const i = +src.split(":").pop(), line = S.streets[i].line;
      const len = line.slice(1).reduce((a, q, j) => a + Math.hypot(q[0] - line[j][0], q[1] - line[j][1]), 0);
      if (!best || len > best.len) best = { src, piece, i, line, len };
    }
    // Stand on the paved path 16 m in from one end (past the corner, which stays asphalt), a metre off the middle, and
    // look along the line 50 m on, from a camera pulled back and a little up so the street's pattern shows.
    const s0 = pointAt(best.line, 16), s1 = pointAt(best.line, Math.min(best.len - 2, 66));
    const stand = [s0.p[0] - s0.u[1] * 1.0, -(s0.p[1] + s0.u[0] * 1.0)], look = [s1.p[0], 2.4, -s1.p[1]];
    const name = best.piece.name;
    shots.push({ id: "walking", title: `A walking street: ${name}`,
      caption: `${Math.round(best.len)} m of ${name} without cars: a 20 ft paved path kept clear for fire engines, a soft surface and a row of new trees along each curb.`,
      why: [`Chosen as the longest single stretch of walking street in the ${CF ? "car-free change" : "first change"} to the baseline: ${Math.round(best.len)} m of ${name}, with ${best.piece.trees} new trees.`,
        CF ? `The rule (Upcycle the Suburbs' model): every street but interstates, private roads and median crossovers goes car-free. One a bus runs along keeps the bus's lanes; every other street, like this one, keeps a paved path 20 ft (6.1 m) wide down the middle clear for fire engines, deliveries and moving day (Jason's choice: the fire code's width for an access road). The City's own trees and streetlights stand where its data puts them, some in that path.`
          : `The rule (ours, from the City's street data): a residential street with about one driveway per 100 m or fewer goes car-free, keeping a paved path 20 ft (6.1 m) wide down the middle clear for fire engines, deliveries and those driveways (Jason's choice: the fire code's width for an access road). The City's own trees and streetlights stand where its data puts them, some in that path.`,
        `Remaking this stretch would cost about ${spanText(sum(streetCost(best.piece, PRICES)))} at the prices in Money, which says what they leave out.`],
      look_for: "The paved path down the middle, clear for fire engines; the trees in their beds along the curbs.", source: best.src,
      stand: r2(stand), look: r2(look), pitch: 30, zoom: 2.2 });
  }
  // courtyard
  {
    const land = (c) => Object.values(c.lots).reduce((a, l) => a + l.m2, 0);
    const pathLen = (c) => c.path.slice(1).reduce((a, q, j) => a + Math.hypot(q[0] - c.path[j][0], q[1] - c.path[j][1]), 0);
    const ranked = CH.courtyards.map((c, k) => k).filter((k) => CH.courtyards[k].centre)
      .sort((a, b) => CH.courtyards[b].shops - CH.courtyards[a].shops || pathLen(CH.courtyards[a]) - pathLen(CH.courtyards[b]));
    const k = ranked[0], c = CH.courtyards[k], [cx, cy] = c.centre;
    const tied = ranked.filter((j) => CH.courtyards[j].shops === c.shops).length;
    // Stand on the passage about 7 m along it from the courtyard's heart, toward its longer arm, and look back into
    // the courtyard from a camera pulled back and up (not so far back that it ends up in a wall where the passage bends).
    const lens = c.path.slice(1).map((q, j) => Math.hypot(q[0] - c.path[j][0], q[1] - c.path[j][1]));
    const total = lens.reduce((a, b) => a + b, 0);
    let d0 = 0, bestD = Infinity, acc = 0;
    c.path.slice(1).forEach((q, j) => {
      const a = c.path[j], L = lens[j], t = Math.max(0, Math.min(1, ((cx - a[0]) * (q[0] - a[0]) + (cy - a[1]) * (q[1] - a[1])) / (L * L)));
      const dist = Math.hypot(a[0] + (q[0] - a[0]) * t - cx, a[1] + (q[1] - a[1]) * t - cy);
      if (dist < bestD) { bestD = dist; d0 = acc + t * L; }
      acc += L;
    });
    const along = total - d0 > d0 ? Math.min(total - 1, d0 + 7) : Math.max(1, d0 - 7);
    const sp = pointAt(c.path, along).p, stand = [sp[0], -sp[1]];
    const [a, b] = c.streets.map(nice), r = courtyardCost(c, PRICES);
    shots.push({ id: "courtyard", title: `A courtyard passage between ${a} and ${b}`,
      caption: c.shops === 1 ? "1 shopfront opens onto it: the back or side of a business in a building the baseline converts."
        : `${c.shops} shopfronts open onto it: the backs and sides of businesses in buildings the baseline converts.`,
      why: [`Chosen as the courtyard passage with the most shops opening onto it: ${c.shops}${tied > 1 ? `; of the ${tied} with that many, the shortest (${Math.round(pathLen(c))} m), so its shops are near enough its heart to show in one frame` : ""}.`,
        "The rule (ours): a passage 4 m wide whose centre line keeps about 2 m from every building, through a block's back yards between two streets, past a building the baseline converts, round the places the proposal keeps and the City's parks, opening into a courtyard where there's room. The city buys only the strips it covers. The door each of those buildings opens onto it is ours too.",
        `About ${Math.round(land(c)).toLocaleString("en-US")} m² from ${Object.keys(c.lots).length} lots, ${spanText(r.parts.land)} at the City's FY26 assessment (not a price); about ${spanText(sum(r.parts))} with its paving, bed and tree.`],
      look_for: "The new doors and lit windows on the backs of the buildings, the Belgian block underfoot, the tree at the courtyard's heart.", source: `courtyard:${k}`,
      stand: r2(stand), look: r2([cx, 2.4, -cy]), pitch: 12, zoom: 1.5 });
  }

  // the car-free change: a bus street, and the lot with the most new homes
  if (CF) {
    const lineLen = (line) => line.slice(1).reduce((a, q, j) => a + Math.hypot(q[0] - line[j][0], q[1] - line[j][1]), 0);
    const toLine = (pt, line) => Math.min(...line.slice(1).map((q, j) => {
      const a = line[j], dx = q[0] - a[0], dy = q[1] - a[1], L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / L2));
      return Math.hypot(a[0] + dx * t - pt[0], a[1] + dy * t - pt[1]);
    }));
    let best = null;
    for (const [src, piece] of Object.entries(CH.streets.pieces)) {
      if (piece.treatment !== "bus") continue;
      const i = +src.split(":").pop(), line = S.streets[i].line, len = lineLen(line);
      if (!best || len > best.len) best = { src, piece, i, line, len };
    }
    const lanes = CF.streets[String(best.i)].bus_lanes, half = (lanes * CF.params.bus_lane_m) / 2;
    const mid = pointAt(best.line, best.len / 2).p;
    const routes = Object.entries(CF.routes).filter(([, ls]) => ls.some((l) => toLine(mid, l) < 12)).map(([r]) => r)
      .sort((a, b) => +a - +b);
    const stops = CF.stops.filter((st) => toLine([st.x, st.y], best.line) < 30);
    const today = stops.reduce((a, st) => a + st.today_an_hour, 0), after = stops.reduce((a, st) => a + st.car_free_an_hour, 0);
    // Stand on the walked surface beside the bus's lanes, 16 m in from one end, and look along the line 50 m on.
    const s0 = pointAt(best.line, 16), s1 = pointAt(best.line, Math.min(best.len - 2, 66)), off = half + 1.6;
    const stand = [s0.p[0] - s0.u[1] * off, -(s0.p[1] + s0.u[0] * off)], look = [s1.p[0], 2.4, -s1.p[1]];
    const name = best.piece.name, rl = routes.length === 1 ? `route ${routes[0]}` : `routes ${routes.slice(0, -1).join(", ")} and ${routes.at(-1)}`;
    shots.push({ id: "bus", title: `A bus street: ${name}`,
      caption: `${Math.round(best.len)} m of ${name} without cars: the bus's ${lanes === 1 ? "lane" : "two lanes"} down the middle${best.piece.trees ? `, and ${best.piece.trees} new trees along the curbs` : ""}, walked either side.`,
      why: [`Chosen as the longest single stretch of bus street in the car-free change to the baseline: ${Math.round(best.len)} m of ${name}${routes.length ? `, where HRT's ${rl} run${routes.length === 1 ? "s" : ""}` : ""}.`,
        `The rule (Upcycle the Suburbs' model): a street a bus runs along (60% of its length within 6 m of a route's line) keeps 12 ft lanes for the bus, two on a two-way street and one on a one-way street or a divided road's carriageway; the rest of it is walked. The model runs routes 2, 4, 11, 23 and 44 every 10 minutes and the other routes as today.`,
        ...(stops.length ? [`At midday on a weekday, the ${stops.length} stop${stops.length === 1 ? "" : "s"} along it see${stops.length === 1 ? "s" : ""} about ${Math.round(today)} buses an hour today (HRT's timetable, both directions) and ${Math.round(after)} car-free.`] : []),
        `Remaking this stretch would cost about ${spanText(sum(streetCost(best.piece, PRICES)))} at the prices in Money, which says what they leave out; the buses aren't in it.`],
      look_for: "The bus's lanes down the middle, the walkers beside them, the shelters at the stops.", source: best.src,
      stand: r2(stand), look: r2(look), pitch: 30, zoom: 2.2 });
  }
  if (CF) {
    const lot = CF.lots.reduce((a, l) => (l.homes > a.homes ? l : a)), k = CF.lots.indexOf(lot);
    const area = (r) => Math.abs(r.reduce((a, [x, y], j) => { const [x2, y2] = r[(j + 1) % r.length]; return a + x * y2 - x2 * y; }, 0)) / 2;
    const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    const inCourt = (c, x, y) => inRing(c[0], x, y) && !c.slice(1).some((h) => inRing(h, x, y));
    const court = lot.courts.reduce((a, c) => (area(c[0]) > area(a[0]) ? c : a));
    const tree = lot.trees.find(([x, y]) => inCourt(court, x, y));
    const heart = tree || court[0].reduce((a, [x, y]) => [a[0] + x / court[0].length, a[1] + y / court[0].length], [0, 0]);
    // Look at the lot's largest new building from its yard, 15 to 44 m off, toward the yard's heart, where nothing (a
    // trunk, another building) stands between the camera and the building or just behind the camera.
    const big = lot.buildings.reduce((a, r) => (area(r) > area(a) ? r : a));
    const bc = big.reduce((a, [x, y]) => [a[0] + x / big.length, a[1] + y / big.length], [0, 0]);
    const look = [bc[0], 8, -bc[1]];
    const others = lot.buildings.filter((r) => r !== big);
    const open = (x, y) => {
      for (let t = 0.05; t < 1; t += 0.05) {
        const px = x + (bc[0] - x) * t, py = y + (bc[1] - y) * t;
        if (inRing(big, px, py)) return true;
        if (trunks.some(([tx, tz]) => Math.hypot(tx - px, tz + py) < 2.5) || others.some((r) => inRing(r, px, py))) return false;
      }
      return true;
    };
    // Face its long side, three quarters on, from far enough back (0.8 of its length, 30 m at least) to see all of it.
    let len = 0, ax = 0;
    for (let j = 0; j < big.length; j++) {
      const [x1, y1] = big[j], [x2, y2] = big[(j + 1) % big.length], L = Math.hypot(x2 - x1, y2 - y1);
      if (L > len) { len = L; ax = Math.atan2(y2 - y1, x2 - x1); }
    }
    const toHeart = Math.atan2(heart[1] - bc[1], heart[0] - bc[0]);
    const normals = [ax + Math.PI / 2, ax - Math.PI / 2]
      .sort((p, q) => Math.abs(Math.atan2(Math.sin(p - toHeart), Math.cos(p - toHeart))) - Math.abs(Math.atan2(Math.sin(q - toHeart), Math.cos(q - toHeart))));
    let stand = null;
    for (const n of normals) {
      for (const r of [0.8, 0.65, 1, 0.5, 1.2].map((f) => Math.max(30, f * len))) {
        for (const da of [0.45, -0.45, 0.25, -0.25, 0.65, -0.65, 0]) {
          const x = bc[0] + Math.cos(n + da) * r, y = bc[1] + Math.sin(n + da) * r;
          if (!stand && clear([x, -y], look) && open(x, y)) stand = [x, -y];
        }
        if (stand) break;
      }
      if (stand) break;
    }
    stand = stand || [heart[0] + 5, -heart[1]];
    const gpins = Object.keys(lot.parcels), main = gpins.reduce((a, g) => (lot.parcels[g] > lot.parcels[a] ? g : a));
    gpins.forEach((g) => used.add(g));
    const homes = Math.round(lot.homes), acres = lot.lot_m2 / 4046.86;
    const courts = lot.courts.filter((c) => area(c[0]) - c.slice(1).reduce((t, h) => t + area(h), 0) >= 60).length; // carfree.py's TREE_ROOM
    const nb = lot.buildings.length;
    shots.push({ id: "newhomes", title: `Five floors on the paved lot at ${nice(parcel[main].address)}`,
      caption: `About ${homes} homes in ${nb === 1 ? "a building" : `${nb} buildings`} five floors high, round ${courts <= 1 ? "a yard" : `${courts} yards`} held in common, on ${acres.toFixed(1)} acres that are paved today.`,
      why: [`Chosen as the lot the car-free change builds the most homes on: about ${homes} homes for about ${Math.round(lot.people)} people, on ${Math.round(lot.lot_m2).toLocaleString("en-US")} m² of paved lot across ${gpins.length} parcel${gpins.length === 1 ? "" : "s"}.`,
        `The rule (Upcycle the Suburbs' infill model): a paved lot of a tenth of an acre or more, above the 2100 line, becomes a building five floors high on half the lot, round a courtyard held in common, at 40 m² of usable floor a person and 2.5 people a home. How the buildings stand on the lot is ours: square to the street, a courtyard block where a clean rectangle of the lot is wide enough and a bar along the street where it isn't, 12 m apart, with a tree at the heart of the yard.`,
        "In the Upcycle model a land trust builds it and its rents pay for it; Money doesn't price it."],
      look_for: "The walls rising five floors, square to the street; the yard between them, held in common; the tree at its heart.", source: `carfree:lot:${k}`,
      stand: r2(stand), look: r2(look), pitch: -55, zoom: 2.2 });
  }

  // porches
  {
    let best = null;
    for (const [k, fs] of blocks) {
      const houses = fs.filter((f) => f.row.form === "house");
      if (houses.length < 6) continue;
      const p = houses.filter((f) => f.g.porch).length;
      if (!best || p > best.p || (p === best.p && p / houses.length > best.p / best.n)) best = { k, fs: houses, p, n: houses.length };
    }
    const L = label(best.k);
    best.fs.forEach((f) => used.add(f.gpin));
    shots.push({ id: "porches", title: `A porch street: the ${L.block} block of ${L.street}`,
      caption: `${best.p} of ${best.n} house fronts with a porch, on the ${L.side}-numbered side.`,
      why: [`Chosen as the block face in Ghent where the most house fronts have a porch: ${best.p} of its ${best.n} houses, among blocks with at least six.`,
        "Each porch is where the laser survey of February 2024 found its roof, as deep and as wide; its columns and railing are read from the City assessor's photograph of the house, where there's one that shows them.",
        "The walk from the steps to the sidewalk is ours."],
      look_for: "One porch after another, each a little different: its columns, its railing, its steps down to the walk.",
      source: `parcel:${best.fs[0].gpin}`, ...diagonal(best.fs.filter((f) => f.g.porch)) });
  }
  // cafe
  {
    const c = fronts.filter((f) => f.row.converted && !used.has(f.gpin) && f.g.porch && f.row.depth >= 3.5 &&
      ["coffee", "bistro"].includes(plan[f.gpin] && plan[f.gpin].business));
    c.sort((a, b) => (b.g.porch.hi - b.g.porch.lo) - (a.g.porch.hi - a.g.porch.lo));
    const f = c[0];
    used.add(f.gpin);
    const biz = BIZ[plan[f.gpin].business];
    shots.push({ id: "cafe", title: `${nice(f.address)}: ${biz} on a porch`,
      caption: `The house keeps its porch, door and windows; ${biz} shows through them.`,
      why: [`Chosen as the converted café or bistro whose house keeps the widest porch (${(f.g.porch.hi - f.g.porch.lo).toFixed(1)} m): adaptive reuse in one frame.`,
        `Its ground floor would hold ${biz} (${plan[f.gpin].use}), up to ${plan[f.gpin].unit_sqft.toLocaleString("en-US")} sq ft. Why it may: ${plan[f.gpin].reasons.map((k) => PR.rules[k].label).join("; ")}.`,
        "Doors and windows stay where they are: the building is adapted, not remodelled. The new use shows through its own windows, with a sign over the door."],
      look_for: "The sign over the door, the lit windows, the porch as it was.", source: `parcel:${f.gpin}`, ...facing(f, 5, 2.5) });
  }
  // stacked
  {
    const c = fronts.filter((f) => f.row.form === "apartment" && !used.has(f.gpin) && f.g.porch && f.g.porch.storeys >= 2 && f.row.depth >= 2);
    c.sort((a, b) => (b.g.porch.hi - b.g.porch.lo) * b.g.porch.storeys - (a.g.porch.hi - a.g.porch.lo) * a.g.porch.storeys);
    const f = c[0];
    used.add(f.gpin);
    shots.push({ id: "stacked", title: `${nice(f.address)}: porches stacked`, caption: "An apartment building's porch, one storey on another.",
      why: [`Chosen as the apartment building with the widest stacked porch (${(f.g.porch.hi - f.g.porch.lo).toFixed(1)} m across, ${f.g.porch.storeys} storeys).`,
        "Its size is the laser survey's; its tiers, columns and railings are read from the City assessor's photograph."],
      look_for: "One porch over another, their railings, the columns running up through them.", source: `parcel:${f.gpin}`, ...facing(f, 8, 3, 4.4) });
  }
  // twotone
  {
    let best = null;
    for (const [k, fs] of blocks) {
      const free = fs.filter((f) => !used.has(f.gpin) && f.row.form !== "apartment");
      const t = free.filter((f) => f.twotone).length;
      if (free.length >= 5 && (!best || t > best.t)) best = { k, fs: free, t, n: free.length };
    }
    const L = label(best.k);
    best.fs.forEach((f) => used.add(f.gpin));
    shots.push({ id: "twotone", title: `Two-tone houses: the ${L.block} block of ${L.street}`,
      caption: `${best.t} of ${best.n} houses brick below, shingle or siding above.`,
      why: [`Chosen as the block face with the most two-tone houses: ${best.t} of ${best.n}.`,
        "Which walls are brick, siding or shingle is read from the City assessor's photograph of each house, by an AI, so some will be wrong; a house without a readable photograph takes the likeliest for its kind and age."],
      look_for: "The line where the brick stops and the shingle begins, a storey up.", source: `parcel:${best.fs[0].gpin}`, ...diagonal(best.fs.filter((f) => f.twotone), 4.2) });
  }
  // lanterns
  {
    const col = T.lights.rows.filter((r) => r[2] === "colonial");
    let best = null;
    for (const r of col) {
      const near = col.filter((q) => Math.hypot(q[0] - r[0], q[1] - r[1]) < 45);
      if (!best || near.length > best.near.length) best = { r, near };
    }
    // The run's direction: its spread's main axis.
    const mx = best.near.reduce((s, q) => s + q[0], 0) / best.near.length, mz = best.near.reduce((s, q) => s + q[1], 0) / best.near.length;
    let sxx = 0, szz = 0, sxz = 0;
    for (const q of best.near) { sxx += (q[0] - mx) ** 2; szz += (q[1] - mz) ** 2; sxz += (q[0] - mx) * (q[1] - mz); }
    const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), dir = [Math.cos(th), Math.sin(th)];
    const proj = (q) => (q[0] - mx) * dir[0] + (q[1] - mz) * dir[1];
    const first = best.near.reduce((a, q) => (proj(q) < proj(a) ? q : a));
    const toStreet = [Math.sin(first[4]), Math.cos(first[4])]; // each light's yaw faces its street
    const stand = [first[0] + toStreet[0] * 4 - dir[0] * 10, first[1] + toStreet[1] * 4 - dir[1] * 10];
    const look = [first[0] + dir[0] * 40, 2.8, first[1] + dir[1] * 40];
    const total = T.lights.rows.length, ncol = col.length;
    shots.push({ id: "lanterns", title: "Lanterns", caption: `${best.near.length} Colonial lanterns within 45 m of each other.`,
      why: [`Chosen as the densest run of Colonial lanterns: ${best.near.length} within 45 m of each other, where Dominion Energy's records (the City's open data) put them.`,
        `${ncol} of the ${total} streetlights in and by the League's area are Colonials, by our reading of the data's fixture codes against Dominion's catalogue: a lantern on a 13-foot pole. The rest are cobra heads and shoeboxes on arms over the busier streets, and floodlights.`],
      look_for: "The lanterns lit along the sidewalk, and their pools of light.", stand: r2(stand), look: r2(look), pitch: -60 });
  }
  // everyday
  {
    const mps = E.speed_mps, five = 5 * 60 * mps, ten = 10 * 60 * mps;
    const lots = Object.entries(E.lots);
    const todayNearest = new Map();
    const searches = new Map();
    for (const [g, l] of lots) {
      const D = fromPoint(E, l.slice(0, 3), 16 * 60 * mps);
      searches.set(g, D);
      const near = new Array(E.kinds.length).fill(Infinity);
      for (const [e, a, o, k] of E.today) near[k] = Math.min(near[k], metresTo(E, D, [e, a, o]));
      todayNearest.set(g, near);
    }
    const WEEKLY = new Set(["coffee", "bakery", "groceries", "hardware", "hair", "cleaners"].map((id) => E.kinds.findIndex((k) => k.id === id)));
    let best = null;
    for (const [e, a, o, k, gpin] of E.proposed) {
      if (k < 0 || !WEEKLY.has(k) || used.has(gpin)) continue;
      let gain = 0;
      for (const [g] of lots) if (todayNearest.get(g)[k] > ten && metresTo(E, searches.get(g), [e, a, o]) <= five) gain++;
      if (!best || gain > best.gain) best = { gpin, k, gain };
    }
    const f = fronts.find((q) => q.gpin === best.gpin);
    const kind = E.kinds[best.k].label.toLowerCase(), biz = BIZ[plan[best.gpin].business];
    used.add(best.gpin);
    const place = f || null;
    const view = place ? facing(place, 5, 2) : (() => {
      const sh = T.detail.shops.rows.find((r) => r[10] === `parcel:${best.gpin}`), w = wall(sh[0]);
      const s = at(w, sh[3] + 2, 6), l = at(w, sh[3], 0.5);
      return { stand: r2(s), look: r2([l[0], 2.6, l[1]]), pitch: -60 };
    })();
    shots.push({ id: "everyday", title: `${nice(parcel[best.gpin].address)}: ${biz}, five minutes from ${best.gain} lots`,
      caption: `It would bring ${kind} within five minutes of ${best.gain} lots where today it's more than ten.`,
      why: [`Chosen as the ground floor that would change the most neighbours' weeks, among the weekly needs (coffee, bread, groceries, hardware, a haircut, dry cleaning): if it opened, ${best.gain} lots would have ${kind === "groceries" ? "groceries" : `${kind.startsWith("a ") || kind.startsWith("an ") ? kind : `a place for ${kind}`}`} within a five-minute walk where today the nearest is more than ten minutes away.`,
        "Walks run along the City's street centerlines at 3 miles an hour (ours); today's places are Overture Maps' (open, at confidence 0.6 or more). Day to day shows it from any lot.",
        `The map opens every ground floor the proposal would allow; Policy Brief No. 2 expects far fewer: “${E.pace.says}”. At that pace, any one of them has about a ${Math.round(100 * E.pace.lo / E.pace.of)}% to ${Math.round(100 * E.pace.hi / E.pace.of)}% chance of opening.`],
      look_for: "Its sign and its lit windows; then open Day to day from here.", source: `parcel:${best.gpin}`, ...view });
  }
  return shots;
}

function tourShots(site) {
  // An archived build's showcase: its tour's stops, and why the tour chose them.
  const PR = JSON.parse(readFileSync(`${ROOT}data/ghent/proposal.json`));
  const S = JSON.parse(readFileSync(`${ROOT}data/ghent/survey.json`));
  const parcel = Object.fromEntries(S.parcels.map((p) => [p.gpin, p]));
  const rings = S.buildings.filter((b) => b.poly.length >= 3).map((b) => b.poly);
  const inBuilding = (x, y) => rings.some((r) => Math.abs(r[0][0] - x) < 60 && Math.abs(r[0][1] - y) < 60 && (() => {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; }
    return c;
  })());
  return PR.waypoints.map((w, i) => {
    const r = PR.parcels[w.gpin], p = parcel[w.gpin];
    return { id: `stop-${i + 1}`, title: `${nice(p.address)}: ${BIZ[r.business]}`, caption: `Tour stop ${i + 1}: a ${r.typology} built ${p.built}, opening as ${BIZ[r.business]}.`,
      why: [`One of the tour's six stops, chosen to differ from the other five as much as possible (the building, its age and size, what it becomes, why it may), and placed so that no stop can see another's.`,
        `Its ground floor would hold ${BIZ[r.business]} (${r.use}), up to ${r.unit_sqft.toLocaleString("en-US")} sq ft. Why it may: ${r.reasons.map((k) => PR.rules[k].label).join("; ")}.`],
      look_for: "The sign, the lit windows, the tables in the yard.", source: `parcel:${w.gpin}`,
      // The tour's stand is where its camera stood; the sparrow stands about 14 m from what it looks at, its camera
      // behind it.
      stand: (() => {
        const d = Math.hypot(w.look[0] - w.stand[0], w.look[1] - w.stand[1]), f0 = Math.max(0, 1 - 14 / d);
        for (const f of [f0, f0 * 0.7, f0 * 0.4, 0]) {
          const x = w.stand[0] + (w.look[0] - w.stand[0]) * f, y = w.stand[1] + (w.look[1] - w.stand[1]) * f;
          if (!inBuilding(x, y)) return [x, -y];
        }
        return [w.stand[0], -w.stand[1]];
      })(),
      look: [w.look[0], 2.4, -w.look[1]], pitch: -60 };
  });
}

// ---------------------------------------------------------------- photographing them
async function capture(base, shots, outDir, page = "/ghent/", glb = null) {
  const require = createRequire(import.meta.url), here = !/^http/.test(base || "");
  if (here) base = "https://street-smarts.test"; // no such site: every request to it is answered from public/, below
  const { chromium } = require("playwright");
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await (await b.newContext({ viewport: { width: 960, height: 600 } })).newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", glb: "model/gltf-binary", jpg: "image/jpeg", png: "image/png" };
  if (here) await p.route(`${base}/**`, (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname);
    if (f.endsWith("/")) f += "index.html";
    f = `${ROOT}public${f}`;
    return existsSync(f) ? r.fulfill({ status: 200, body: readFileSync(f), contentType: TYPES[f.split(".").pop()] || "application/octet-stream" }) : r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${base}${page}?debug${glb ? `&glb=${glb}` : ""}`, { waitUntil: "load" });
  await p.waitForFunction(() => window.__walk && window.__walk.frontages, null, { timeout: 240000 });
  await p.addStyleTag({ content: ".hud, #log, #hint, #prompt, #bubble, #intro, #pad, #iteration-note, #flyout, #peek { display: none !important; }" });
  await p.waitForTimeout(9000); // past the opening crane shot: by the walk's own clock, which a slow machine runs slower
  await p.waitForFunction(() => !window.__walk.director.shooting, null, { timeout: 120000 });
  mkdirSync(`${outDir}showcase`, { recursive: true });
  for (const s of shots) {
    await p.evaluate((s) => new Promise((done) => window.__walk.warp(s, done)), s);
    await p.waitForFunction(() => { const W = window.__walk; return !W.buildings || W.buildings.settled(W.camera.position, 400); }, null, { timeout: 180000 });
    await p.waitForTimeout(3200);
    await p.screenshot({ path: `${outDir}${s.image}`, type: "jpeg", quality: 78 });
    console.log("photographed", s.id);
  }
  await b.close();
  if (errs.length) throw new Error(errs.join("\n"));
}

const tour = args.includes("--tour");
const outDir = opt("--out") || SITE;
// Each shot says whose it is: this build's own changes (the streets and the courtyards), or a place the baseline's
// gallery already showed, shown again here because it still stands as it was.
const OWN = new Set(["walking", "courtyard", "bus", "newhomes"]);
const shots = (tour ? tourShots() : chooseShots()).map((s) => ({ ...s, image: `showcase/${s.id}.jpg`,
  ...(tour ? {} : { build: OWN.has(s.id) ? "This build" : "As in the baseline" }) }));
const own = shots.filter((s) => s.build === "This build").length;
const showcase = { version: 1, site: "ghent-streets",
  intro: tour ? "The first Ghent build's showcase: the tour's six ground floors, as different from each other as they come."
    : `What this build changed, in ${own} places, and ${shots.length - own} the baseline's gallery already showed, each chosen by a rule from the build's own data. Tap one to go there.`,
  method: tour ? "The tour's stops (tools/ghent/propose.py)." : "Chosen by tools/ghent/showcase.mjs: one shot per criterion, never two of the same lot.",
  shots };
writeFileSync(`${outDir}showcase.json`, JSON.stringify(showcase, null, 1) + "\n");
console.log(`showcase.json: ${shots.length} shots`, shots.map((s) => `${s.id}: ${s.title}`));
const only = opt("--only") ? opt("--only").split(",") : null;
if (args.includes("--capture")) await capture(opt("--capture"), only ? shots.filter((s) => only.includes(s.id)) : shots, outDir, "/ghent/", opt("--glb"));
