// What the first two changes to the baseline (the streets and the courtyards) would cost the city: the model's quantities (changes.json, from build.py) at
// sourced unit prices (streetprices.json), as ranges. Pure, so Node can test it; money.js renders it.
//   - A remade street line: its asphalt taken up (wherever pavers, a soft surface or planting go), then each surface
//     laid, then its trees.
//   - A courtyard: its land at the City's FY26 assessment, pro rata by area, then its paving, its bed and its tree.
//     The back yards' present surfaces aren't taken up (not priced: we don't know them).
//   - Upkeep a year: pavers and planting only (the only upkeep figures found).

export const SQFT_PER_M2 = 10.7639104;
export const SQYD_PER_M2 = 1.19599005;

/** A unit price per square metre (or per tree), [low, high]. */
export function perUnit(p) {
  const k = /^sq yd/.test(p.unit) ? SQYD_PER_M2 : /^sq ft/.test(p.unit) ? SQFT_PER_M2 : 1;
  return [p.low * k, p.high * k];
}

const zero = () => [0, 0];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const times = (q, r) => [q * r[0], q * r[1]];

/** A remade street line's (or the paved corners') cost by part: {remove, pavers, soft, planting, trees}, each [low, high]. */
export function streetCost(piece, prices) {
  const P = prices.prices;
  const laid = piece.pavers_m2 + piece.soft_m2 + piece.planting_m2;
  return {
    remove: times(laid, perUnit(P.remove)),
    pavers: times(piece.pavers_m2, perUnit(P.pavers)),
    soft: times(piece.soft_m2, perUnit(P.soft)),
    planting: times(piece.planting_m2, perUnit(P.planting)),
    trees: times(piece.trees, perUnit(P.trees)),
  };
}

/** A courtyard's cost by part: {land, pavers, planting, trees}, and the lots whose land has no assessment to go by. */
export function courtyardCost(c, prices) {
  const P = prices.prices;
  let land = 0, unassessed = 0;
  for (const lot of Object.values(c.lots)) {
    if (lot.land_per_sqft == null) unassessed++;
    else land += lot.m2 * SQFT_PER_M2 * lot.land_per_sqft;
  }
  return {
    parts: {
      land: [land, land],
      pavers: times(c.paved_m2, perUnit(P.pavers)),
      planting: times(c.planting_m2 || 0, perUnit(P.planting)),
      trees: times(c.trees || 0, perUnit(P.trees)),
    },
    unassessed,
  };
}

/** The sum of a cost's parts, [low, high]. */
export const sum = (parts) => Object.values(parts).reduce(add, zero());

/**
 * Everything: the streets by part, the courtyards by part, upkeep a year, and the quantities each part prices.
 * Lows are added to lows and highs to highs.
 */
export function totals(changes, prices) {
  const P = prices.prices;
  const streets = { remove: zero(), pavers: zero(), soft: zero(), planting: zero(), trees: zero() };
  const q = { removed_m2: 0, pavers_m2: 0, soft_m2: 0, planting_m2: 0, trees: 0, court_pavers_m2: 0, court_planting_m2: 0, court_trees: 0, land_m2: 0 };
  for (const piece of Object.values(changes.streets.pieces)) {
    const c = streetCost(piece, prices);
    for (const k in streets) streets[k] = add(streets[k], c[k]);
    q.removed_m2 += piece.pavers_m2 + piece.soft_m2 + piece.planting_m2;
    q.pavers_m2 += piece.pavers_m2;
    q.soft_m2 += piece.soft_m2;
    q.planting_m2 += piece.planting_m2;
    q.trees += piece.trees;
  }
  const courts = { land: zero(), pavers: zero(), planting: zero(), trees: zero() };
  let unassessed = 0;
  for (const c of changes.courtyards) {
    const r = courtyardCost(c, prices);
    for (const k in courts) courts[k] = add(courts[k], r.parts[k]);
    unassessed += r.unassessed;
    q.court_pavers_m2 += c.paved_m2;
    q.court_planting_m2 += c.planting_m2 || 0;
    q.court_trees += c.trees || 0;
    q.land_m2 += Object.values(c.lots).reduce((s, l) => s + l.m2, 0);
  }
  const upkeep = add(times(q.pavers_m2 + q.court_pavers_m2, perUnit(P.upkeep_pavers)), times(q.planting_m2 + q.court_planting_m2, perUnit(P.upkeep_planting)));
  return { streets, courts, upkeep, unassessed, quantities: q, all: add(sum(streets), sum(courts)) };
}

/** Dollars, short: $940k, $23.4M (three figures at most). */
export function dollars(v) {
  const k = Math.round(v / 1e3); // rounded first, so $999,600 is "$1M", never "$1000k"
  if (v >= 1e4 && k < 1000) return `$${k}k`;
  if (v >= 1e4) return `$${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1).replace(/\.0$/, "")}M`;
  return `$${Math.round(v).toLocaleString("en-US")}`;
}

/** A range, short: "$23M–$57M", or one figure when both ends round the same. */
export function span([lo, hi]) {
  const a = dollars(lo), b = dollars(hi);
  return a === b ? a : `${a}&ndash;${b}`;
}
