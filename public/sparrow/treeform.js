// From a tree as the model holds it (its crown's instance, in glTF axes, and its element) to what grove.js's growTree takes.
// Kept apart from trees.js so the before-and-after models (tools/ghent/diorama.mjs) grow the same trees as the walk.

import { TREES } from "./species.js";

// Each form's bark (ours), as the Ghent Streets explorer has it.
const BARK = { plane: "#b9ae94", maple: "#5f4d3d", crape: "#a08770", pine: "#6a5240", evergreen: "#4f4134", cypress: "#7a6656" };
// Pattern 171's tree places, each grown to its nature: the avenues and the rings round squares are pruned to walk under, a
// grove's trees grow as they like, a square's one spreading tree is low, wide and crooked, as a live oak is, and the marsh's
// bald cypress is a narrow spire. The habits are ours. The pattern names no species; where local pattern G5 has, a tree
// grows as its kind does instead (species.js).
const PLACES = { avenue: "street", square: "street", grove: "round", umbrella: "evergreen", cypress: "cone" };
const CROWN_LOW = 0.6835; // how far the model's crown hangs below its middle, in half-heights (pack_glb.CROWN_DEPTH - 1)

/**
 * at, half: the crown's middle and half-extents, [x, y, z]; kind: its element's; dbh: its trunk's diameter in inches, if the
 * inventory gives it; species: its kind, for one of 171's trees; clumps: the laser's, if it saw any. Gives { spec (growTree's), bark }.
 */
export function treeOf({ at: [cx, cy, cz], half, kind, dbh, species, clumps }) {
  const is = PLACES[kind] ? TREES[species] : null; // a surveyed tree's form already comes from its kind
  const H = cy + half[1], own = clumps && clumps.length > 1 ? clumps : null;
  // Its form: the inventory's; "new" is a tree this change plants, pruned up; one the inventory doesn't have, or that was there before the plan, grows by its size.
  const form = kind === "new" ? "street" : kind === "found" || kind === "existing" || !kind ? (H < 6 ? "small" : "round") : is ? is.form : PLACES[kind] || kind;
  const R = own ? Math.max(...own.map((c) => Math.hypot(c[0], c[1]) + c[3])) : half[0];
  return {
    spec: { x: cx, y: -cz, H, R, base: Math.max(0.4, cy - CROWN_LOW * half[1]), form, T: dbh ? (dbh * 0.0254 / 2) * 1.15 : (kind === "cypress" ? 0.14 : 0.05) + 0.03 * R, clumps: own, seed: `${cx.toFixed(2)},${(-cz).toFixed(2)}` },
    bark: is ? is.bark : BARK[kind] || BARK[form] || "#5a4636",
  };
}
