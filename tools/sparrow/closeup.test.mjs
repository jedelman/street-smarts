// Ghent's "Up close" panel (public/sites/ghent-streets/closeup.js): its dioramas (tools/ghent/diorama.mjs) are there,
// are valid quantized GLBs of a sensible size, describe the places the bundle has, and are current with the build.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

const SITE = new URL("../../public/sites/ghent-streets/", import.meta.url);
const json = (p) => JSON.parse(readFileSync(new URL(p, SITE), "utf8"));

function glb(path) {
  const b = readFileSync(path);
  assert.equal(b.readUInt32LE(0), 0x46546c67, "a GLB");
  assert.equal(b.readUInt32LE(8), b.length, "its stated length");
  const jl = b.readUInt32LE(12);
  const g = JSON.parse(b.subarray(20, 20 + jl).toString());
  const bl = b.readUInt32LE(20 + jl);
  assert.equal(g.buffers[0].byteLength, bl, "one buffer, all of the BIN chunk");
  for (const v of g.bufferViews) assert.ok(v.byteOffset + v.byteLength <= bl, "views inside the buffer");
  for (const a of g.accessors) {
    const v = g.bufferViews[a.bufferView], n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    const size = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
    const stride = v.byteStride || n * size;
    assert.ok((a.count - 1) * stride + n * size <= v.byteLength, "accessors inside their views");
  }
  return { g, bytes: b.length };
}

test("the dioramas: both places, before and after, valid and small", () => {
  const c = json("closeup.json");
  assert.deepEqual(c.places.map((p) => p.id), ["street", "courtyard"]);
  for (const p of c.places) {
    for (const when of ["before", "after"]) {
      const path = new URL(p[when].file, SITE);
      assert.ok(existsSync(path), `${p[when].file} is committed`);
      const { g, bytes } = glb(path);
      const sent = gzipSync(readFileSync(path)).length; // as a visitor fetches it
      assert.ok(sent < 400 * 1024 && bytes < 1.5 * 1024 * 1024, `${p[when].file}: ${sent} bytes sent, ${bytes} raw`);
      assert.ok(g.extensionsRequired.includes("KHR_mesh_quantization"));
      for (const m of g.meshes) for (const lim of [...g.accessors[m.primitives[0].attributes.POSITION].min, ...g.accessors[m.primitives[0].attributes.POSITION].max]) assert.ok(Math.abs(lim) < 32500, `${p[when].file} ${m.name}: no corner near the edge of 16 bits, where rounding wraps it across the model`);
      assert.ok(g.materials.some((m) => m.name === "plinth"), "it stands on a plinth");
      for (const k of ["asphalt_m2", "trees", "shop_fronts"]) assert.ok(Number.isFinite(p[when].measures[k]));
    }
    assert.ok(p.shot && p.shot.stand.length === 2 && p.shot.look.length === 3, "a place to go in the walk");
    // What's baked onto the walls stays on the walls that were cut to the box: nothing floats past the plinth's edge.
    const half = p.box.size_m / 2 + 0.6;
    const models = ["before", "after"].map((when) => glb(new URL(p[when].file, SITE)).g);
    for (const g of models) {
      const s = g.nodes[0].scale[0];
      for (const m of g.meshes) {
        if (!["trim", "glass", "glass_lit", "door", "sign", "section", "building"].includes(m.name)) continue;
        const a = g.accessors[m.primitives[0].attributes.POSITION];
        for (const k of [0, 2]) assert.ok(Math.abs(a.min[k] * s) <= half && Math.abs(a.max[k] * s) <= half, `${p.id} ${m.name}: inside the box`);
      }
    }
    // The two models of a place share one bounding box, so a viewer frames them alike.
    const bounds = models.map((g) => {
      const s = g.nodes[0].scale[0], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const m of g.meshes) {
        const a = g.accessors[m.primitives[0].attributes.POSITION];
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], a.min[k] * s); hi[k] = Math.max(hi[k], a.max[k] * s); }
      }
      return [...lo, ...hi];
    });
    bounds[0].forEach((v, k) => assert.ok(Math.abs(v - bounds[1][k]) < 0.01, `${p.id}: the same bounds (${bounds[0]} vs ${bounds[1]})`));
    // The ground the table states, with the buildings standing on it, is no more than the box.
    for (const when of ["before", "after"]) {
      const m = p[when].measures;
      const ground = ["asphalt_m2", "soft_m2", "pavers_m2", "planting_m2", "court_m2", "lawn_m2", "footprint_m2"].reduce((a, k) => a + m[k], 0);
      assert.ok(m.footprint_m2 > 0 && ground <= p.box.size_m ** 2 * 1.01, `${p.id} ${when}: ${ground} m² of ground in a ${p.box.size_m} m square`);
    }
  }
  // The change shows: the street loses asphalt and gains trees; the courtyard gains Belgian block and shop fronts.
  const [st, ct] = c.places;
  assert.ok(st.after.measures.asphalt_m2 < st.before.measures.asphalt_m2 && st.after.measures.trees > st.before.measures.trees);
  assert.ok(ct.after.measures.court_m2 > 0 && ct.before.measures.court_m2 === 0);
  assert.ok(ct.after.measures.shop_fronts > ct.before.measures.shop_fronts);
});

test("the dioramas are current: cut from this changes.json, of places it has", () => {
  const c = json("closeup.json"), changes = readFileSync(new URL("changes.json", SITE));
  assert.equal(c.changes_sha256, createHash("sha256").update(changes).digest("hex"),
    "changes.json moved on: re-cut them (node tools/ghent/diorama.mjs --before <the baseline's model.glb>)");
  const ch = JSON.parse(changes);
  const [st, ct] = c.places;
  assert.equal(ch.streets.pieces[st.source].treatment, "walking");
  const k = +ct.source.split(":")[1];
  assert.ok(ch.courtyards[k], "its courtyard exists");
  const sc = json("showcase.json");
  assert.equal(sc.shots.find((s) => s.id === "courtyard").source, ct.source, "the same courtyard as the showcase");
});
