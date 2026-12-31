// Eastside Commons' money model (public/sites/eastside-commons/economics.js): rent only on usable floor, the ground
// between the buildings priced by hand, and grants that rise when the buildings have to carry it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { A, SF, whole, siteWorks, freeShare, borrowFactor } from "../../public/sites/eastside-commons/economics.js";

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} vs ${b}`);
const plan = { floor_area_m2: 10000, upper_floor_area_m2: 8000, live_m2: 6000, work_m2: 2000, shop_fronts: 10, trees: 20 };
const site = { area_m2: 40000, main_street_m: 304.8, lane_m2: 100, square_m2: 200, court_m2: 300, green_m2: 4000, edge_m2: 500, roof_m2: 2000, held_roof_m2: 1500, paving_today_m2: 9000 };

test("a home's rent is the city's average for a home its size, not more", () => {
  const w = whole(plan);
  const rentAYear = w.noi.homes / ((1 - A.aptVac) * (1 - A.aptOpex)) / w.homes;
  close(rentAYear, A.aptPsfMo * 12 * A.homeSf);
  close(w.noi.work, 2000 * SF * A.usable * A.officeRent * (1 - A.officeVac) * (1 - A.officeOpex));
});

test("shops pay rent on the floor behind their fronts, not on a guess at it", () => {
  const w = whole({ ...plan, shop_floor_m2: 700 });
  close(w.noi.shops, 700 * SF * A.shopNet * (1 - A.shopVac));
  close(w.shopSf * plan.shop_fronts, 700 * SF);
  close(w.noi.homes, whole(plan).noi.homes);
  assert.ok(w.freeNeed > whole({ ...plan, shop_floor_m2: 800 }).freeNeed, "less shop to rent, more to raise");
  close(whole(plan).noi.shops, 10 * A.shopSf * A.shopNet * (1 - A.shopVac)); // a plan archived before it was measured
});

test("the ground: by hand, low under high, and nothing without measurements", () => {
  assert.equal(siteWorks(plan), null);
  const s = siteWorks({ ...plan, site });
  close(s.parts.streets[0], 1000 * 16285973 / 2750);
  close(s.parts.paving[1], 600 * SF * 32.51);
  close(s.parts.planting[0], 500 * SF * 7 + 20 * 566);
  close(s.total[0], Object.values(s.parts).reduce((t, p) => t + p[0], 0));
  for (const p of Object.values(s.parts)) assert.ok(p[0] < p[1]);
});

test("grants fill exactly what the income can't carry", () => {
  const w = whole({ ...plan, site });
  close(w.noi.total, borrowFactor(0.35) * w.cost.total * (1 - w.freeNeed));
  assert.ok(freeShare(w.noi.total, w.cost.total + w.site.total[0]) > w.freeNeed);
});
