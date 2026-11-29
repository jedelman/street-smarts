// Ghent Streets' "Up close" panel: one street and one courtyard, before and after the first two changes to the baseline,
// as models you can turn in the hand (Jason, 2026-11-28). Each place is two small GLBs cut to the same box from two
// builds (tools/ghent/diorama.mjs): the baseline proposal and this build. They're stacked in two <model-viewer>s whose
// cameras move together, and a slider moves the line between them. What changed inside the box is measured from the
// geometry itself and stated under each.
// Google's <model-viewer> loads only when the panel first opens (pinned, as public/read.html pins it).

const MV = "https://unpkg.com/@google/model-viewer@4.3.1/dist/model-viewer.min.js";
const ENV = "/env/evening_road_01_puresky_1k.hdr";
const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const n0 = (v) => Math.round(v).toLocaleString("en-US");

let data = null;
const load = () => data || (data = fetch(new URL("./closeup.json", import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null));
let viewer = null;
function loadViewer() {
  if (customElements.get("model-viewer")) return Promise.resolve();
  return viewer || (viewer = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.type = "module";
    s.src = MV;
    s.onload = () => customElements.whenDefined("model-viewer").then(resolve);
    s.onerror = () => { viewer = null; reject(new Error("the model viewer didn't load")); };
    document.head.appendChild(s);
  }));
}

// What the panel states about each box, in this order, when either side has any.
const ROWS = [
  ["asphalt_m2", "Asphalt", "m²"],
  ["soft_m2", "Soft surface to walk on", "m²"],
  ["pavers_m2", "Pavers", "m²"],
  ["planting_m2", "Planted beds and strips", "m²"],
  ["court_m2", "Courtyard brick", "m²"],
  ["lawn_m2", "Lawns and yards", "m²"],
  ["trees", "Trees", ""],
  ["shop_fronts", "Shop fronts", ""],
];

/** Touching the street or the courtyard shown here offers it, up close. */
export async function peek(ctx) {
  const el = ctx.reason === "touch" && ctx.touched;
  if (!el || !el.source) return null;
  const d = await load();
  const p = d && d.places.find((q) => q.source === el.source);
  if (!p) return null;
  return { key: `closeup:${p.id}`, text: `See this ${p.id === "street" ? "street" : "courtyard"} before and after, as a model you can turn.` };
}

export async function render(el, ctx) {
  el.textContent = "Loading…";
  const d = await load();
  if (!d) { el.textContent = "The models for this panel couldn't load."; return; }
  const base = new URL(".", import.meta.url);
  el.innerHTML = `<p class="lede">One street and one courtyard, before and after the first two changes to the baseline. Drag to turn, pinch (or hold Ctrl and scroll) to zoom, and slide the line to compare.</p>`
    + d.places.map((p, i) => {
      const m = (k) => [p.before.measures[k], p.after.measures[k]];
      const rows = ROWS.filter(([k]) => m(k)[0] || m(k)[1]).map(([k, label, unit]) => {
        const [a, b] = m(k);
        return `<tr><th scope="row">${label}</th><td>${n0(a)}${unit ? `&nbsp;${unit}` : ""}</td><td>${n0(b)}${unit ? `&nbsp;${unit}` : ""}</td></tr>`;
      }).join("");
      return `<section class="closeup" data-i="${i}">
        <h3>${esc(p.title)}</h3>
        <div class="closeup-stage" style="--split:50%">
          <model-viewer class="after" src="${new URL(p.after.file, base)}" alt="${esc(p.title)}, after the change: a model you can turn" camera-controls disable-tap touch-action="pan-y" interaction-prompt="none"
            camera-orbit="${p.orbit}" camera-target="0m 3m 0m" field-of-view="30deg" min-camera-orbit="auto 15deg auto" max-camera-orbit="auto 88deg auto"
            environment-image="${ENV}" exposure="1.05" shadow-intensity="0.7" loading="eager"></model-viewer>
          <model-viewer class="before" src="${new URL(p.before.file, base)}" alt="${esc(p.title)}, before the change: a model you can turn" camera-controls disable-tap touch-action="pan-y" interaction-prompt="none"
            camera-orbit="${p.orbit}" camera-target="0m 3m 0m" field-of-view="30deg" min-camera-orbit="auto 15deg auto" max-camera-orbit="auto 88deg auto"
            environment-image="${ENV}" exposure="1.05" shadow-intensity="0.7" loading="eager"></model-viewer>
          <span class="tag before-tag">Before</span><span class="tag after-tag">After</span>
          <div class="closeup-line" aria-hidden="true"></div>
          <p class="closeup-wait small">Loading the models…</p>
        </div>
        <label class="closeup-slider">
          <input type="range" min="0" max="100" value="50" aria-label="Move the line between before (left) and after (right)"></label>
        <table class="everyday closeup-table"><caption>Inside this ${n0(p.box.size_m)} m square, as drawn</caption>
          <thead><tr><th scope="col"></th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody>${rows}</tbody></table>
        <p class="small">${esc(p.why)}</p>
        <p><button type="button" class="linklike" data-go="${i}">Go there in the walk</button></p>
      </section>`;
    }).join("")
    + `<p class="small">Before: ${esc(d.before.title)} (the archived build). After: ${esc(d.after.title)}. ${esc(d.note)}</p>`;

  for (const b of el.querySelectorAll("[data-go]")) b.addEventListener("click", () => ctx.warp(d.places[+b.dataset.go].shot));
  try { await loadViewer(); } catch (e) {
    for (const w of el.querySelectorAll(".closeup-wait")) w.textContent = `The model viewer couldn't load (${e.message}). The table still says what changed.`;
    return;
  }
  for (const sec of el.querySelectorAll("section.closeup")) {
    const stage = sec.querySelector(".closeup-stage");
    const [after, before] = [sec.querySelector("model-viewer.after"), sec.querySelector("model-viewer.before")];
    const slider = sec.querySelector("input[type=range]");
    // The line: before to its left, after to its right. Near either end only one model shows, so only its tag does.
    slider.addEventListener("input", () => {
      const v = +slider.value;
      stage.style.setProperty("--split", `${v}%`);
      stage.classList.toggle("all-after", v < 10);
      stage.classList.toggle("all-before", v > 90);
    });
    // Scrolling over a model scrolls the panel (Ctrl and scroll, or a trackpad's pinch, still zooms), and the arrow keys
    // that turn a model don't also steer the walk behind the panel. Escape still closes it.
    stage.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); }, { capture: true });
    stage.addEventListener("keydown", (e) => { if (e.code !== "Escape") e.stopPropagation(); });
    // The two cameras move as one: whichever you drag, the other follows. A viewer narrower than its model's aspect
    // widens its field of view (model-viewer's adjustedFoV), so the follower is given the field of view that widens to
    // the same one, not the leader's widened value.
    const widen = (mv) => Math.max(1, (mv.getIdealAspect ? mv.getIdealAspect() : 0) / (mv.clientWidth / mv.clientHeight || 1));
    const follow = (from, to) => (e) => {
      if (!e.detail || e.detail.source !== "user-interaction") return;
      const o = from.getCameraOrbit(), t = from.getCameraTarget();
      to.cameraOrbit = `${o.theta}rad ${o.phi}rad ${o.radius}m`;
      to.cameraTarget = `${t.x}m ${t.y}m ${t.z}m`;
      const shown = (from.getFieldOfView() * Math.PI) / 360;
      to.fieldOfView = `${(2 * Math.atan(Math.tan(shown) / widen(to)) * 180) / Math.PI}deg`;
      to.jumpCameraToGoal();
    };
    after.addEventListener("camera-change", follow(after, before));
    before.addEventListener("camera-change", follow(before, after));
    let loaded = 0;
    const wait = sec.querySelector(".closeup-wait");
    for (const mv of [after, before]) {
      mv.addEventListener("load", () => { if (++loaded === 2) wait.remove(); }, { once: true });
      // If one fails, show the other alone and say which it is (they're stacked, so the survivor would show under both tags).
      mv.addEventListener("error", () => {
        const failed = mv === before ? "before" : "after", shown = mv === before ? "after" : "before";
        stage.classList.add("closeup-failed");
        stage.style.setProperty("--split", mv === before ? "0%" : "100%");
        sec.querySelector(".closeup-slider").style.display = "none";
        wait.textContent = `The ${failed} model couldn't load, so this shows the ${shown} one only.`;
      }, { once: true });
    }
  }
}
