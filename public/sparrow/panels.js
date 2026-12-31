// The walk's flyout panels: one open at a time, from the right on a wide
// screen, from the bottom on a phone. Every site has the map, the patterns
// or places you've met, the tours and how to play; a site's own panels (the
// money, say) are rendered by modules its site.json names.

const $ = (id) => document.getElementById(id);

/**
 * Wires the flyout (#flyout, its sections [data-panel], buttons [data-open]).
 * hooks: { open(name), close(name) }. Returns { open, close, toggle, get current }.
 */
export function setupPanels(hooks = {}) {
  const fly = $("flyout"), title = $("flyout-title");
  let current = null;
  const buttons = () => document.querySelectorAll("[data-open]");
  function open(name) {
    const sec = fly.querySelector(`[data-panel="${name}"]`);
    if (!sec) return;
    if (current && current !== name) close(true);
    for (const s of fly.querySelectorAll("[data-panel]")) s.hidden = s !== sec;
    title.textContent = sec.dataset.title || name;
    fly.hidden = false;
    fly.querySelector(".flyout-body").scrollTop = 0;
    current = name;
    for (const b of buttons()) b.setAttribute("aria-pressed", String(b.dataset.open === name));
    if (hooks.open) hooks.open(name, sec);
  }
  function close(switching = false) {
    if (!current) return;
    const was = current;
    current = null;
    if (!switching) fly.hidden = true;
    for (const b of buttons()) b.setAttribute("aria-pressed", "false");
    if (hooks.close) hooks.close(was);
  }
  const toggle = (name) => (current === name ? close() : open(name));
  for (const b of buttons()) b.addEventListener("click", () => toggle(b.dataset.open));
  $("flyout-close").addEventListener("click", () => close());
  return { open, close, toggle, get current() { return current; } };
}

/** The Tours panel, for a site with more than one: each tour's title and note, and a button to start it. */
export function renderTours(el, tours, start) {
  el.innerHTML = "";
  const ol = document.createElement("ol");
  ol.className = "tours";
  for (const def of tours) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "linklike";
    b.textContent = def.title;
    b.addEventListener("click", () => start(def));
    li.append(b);
    if (def.note) { const p = document.createElement("p"); p.className = "small"; p.textContent = def.note; li.append(p); }
    ol.append(li);
  }
  el.append(ol);
}

/** The Iterations panel: every archived version, newest first, each one walkable. */
export function renderIterations(el, its, currentId, page = "/eastside-commons/") {
  const short = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const li = (href, img, head, body, here) => `<li${here ? ' class="here"' : ""}>${img ? `<img src="${img}" alt="" loading="lazy">` : ""}<div><b>${head}</b>${body}${here ? ' <em>You&rsquo;re here.</em>' : ` <a href="${href}">Walk it</a>`}</div></li>`;
  const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  el.innerHTML = `<ol class="its">${li(page, null, "Now", " The plan as it is today.", !currentId)}${its.slice().reverse().map((it) => {
    const id = encodeURIComponent(it.id);
    // A site bundle's build (tools/sparrow/archive_site.py) names its folder and files; Eastside's milestones keep
    // the older layout (tools/vibe-render/archive_milestone.py).
    const href = iterationHref(it, page);
    const img = it.folder ? (it.thumb ? it.folder + it.thumb : null)
      : (it.files || []).includes("isometric.png") ? `/archive/${id}/isometric.png` : null;
    return li(href, img, `${short(it.date)} · ${esc(it.title)}`, ` ${esc(it.summary)}${it.pr ? ` (PR #${it.pr})` : ""}`, it.id === currentId);
  }).join("")}</ol>`;
}

/** The address that walks an archived build. */
export function iterationHref(it, page = "/eastside-commons/") {
  const id = encodeURIComponent(it.id);
  if (!it.folder) return `${page}?glb=/archive/${id}/clean_baseline.glb&chorus=/archive/${id}/chorus.json&iteration=${id}`;
  const q = [`glb=${it.folder}${it.model || "model.glb"}`];
  if (it.chorus) q.push(`chorus=${it.folder}${it.chorus}`);
  q.push(`iteration=${id}`);
  return `${it.page || page}?${q.join("&")}`;
}

/**
 * The menu: everything that isn't on the bar, one row each, with a line saying what it is. It's the same on every
 * screen. A row that's hidden (something the site or the moment doesn't offer) leaves no gap, nor does a section with
 * nothing in it (walk.css). Choosing a row closes it.
 */
export function setupHudMenu() {
  const btn = $("menu-btn"), menu = $("hud-menu");
  if (!btn || !menu) return;
  const show = (on) => { menu.hidden = !on; btn.setAttribute("aria-expanded", String(on)); };
  btn.addEventListener("click", () => {
    show(menu.hidden);
    if (!menu.hidden) menu.scrollTop = 0;
  });
  menu.addEventListener("click", (e) => { if (e.target.closest("button, a")) show(false); });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || menu.hidden) return;
    show(false);
    btn.focus();
  });
  addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) show(false); });
}

/**
 * A panel offered in context: a small card saying what one panel has to say about what you just touched or where
 * you are, with chips for the others that have something too. Tapping one opens its panel; nothing opens by itself.
 * It goes after a while, when a panel opens, or when dismissed. items: [{ panel, title, text, open? }]; `open` runs
 * before the panel does (the gallery uses it to turn to a shot).
 */
export function setupPeek(openPanel) {
  const el = document.createElement("div");
  el.id = "peek";
  el.className = "peek";
  el.hidden = true;
  el.setAttribute("role", "status");
  document.body.append(el);
  let timer = 0;
  const hide = () => { el.hidden = true; clearTimeout(timer); };
  const go = (it) => { hide(); if (it.open) it.open(); openPanel(it.panel); };
  function show(items, { linger = 14000 } = {}) {
    if (!items.length) return;
    const [lead, ...more] = items;
    el.replaceChildren();
    const main = document.createElement("button");
    main.type = "button";
    main.className = "peek-main";
    const b = document.createElement("b");
    b.textContent = lead.title;
    const s = document.createElement("span");
    s.textContent = lead.text;
    main.append(b, s);
    main.addEventListener("click", () => go(lead));
    const x = document.createElement("button");
    x.type = "button";
    x.className = "peek-close";
    x.setAttribute("aria-label", "Dismiss");
    x.textContent = "×";
    x.addEventListener("click", hide);
    el.append(main, x);
    if (more.length) {
      const row = document.createElement("p");
      row.className = "peek-more";
      row.append("Also: ");
      for (const it of more) {
        const c = document.createElement("button");
        c.type = "button";
        c.textContent = it.title;
        c.title = it.text;
        c.addEventListener("click", () => go(it));
        row.append(c);
      }
      el.append(row);
    }
    el.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(hide, linger);
  }
  return { show, hide, get shown() { return !el.hidden; } };
}
