// Choosing your bird: nineteen small plates, like a field guide's, in the intro and in a panel of their own. Each is the
// bird itself, photographed once by the walk's own renderer. The page only has to load the walk; this puts itself in.
import * as THREE from "three";
import { BIRDS } from "./birdlist.js";
import { birdGeometry } from "./birdbody.js";
import { buildSparrow } from "./sparrow.js";

const W = 168, H = 132;
/** A portrait of each bird, as a canvas: { name: canvas }. */
function portraits(renderer) {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, W / H, 0.01, 20), out = {};
  scene.add(new THREE.HemisphereLight("#fff8ea", "#9a8f7c", 2.4));
  const sun = new THREE.DirectionalLight("#fff3dc", 2.6);
  sun.position.set(2, 3, 2.4);
  scene.add(sun);
  const target = new THREE.WebGLRenderTarget(W * 2, H * 2, { colorSpace: renderer.outputColorSpace, samples: 4 });
  const was = renderer.getRenderTarget(), clear = new THREE.Color(), alpha = renderer.getClearAlpha(), buf = new Uint8Array(W * H * 16), box = new THREE.Box3(), mid = new THREE.Vector3(), size = new THREE.Vector3();
  renderer.getClearColor(clear);
  renderer.setClearColor(0x000000, 0);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  for (const [name, B] of Object.entries(BIRDS)) {
    const own = name === "House Sparrow", it = own ? buildSparrow().root : new THREE.Mesh(birdGeometry(B.mm, B.look, false), material);
    it.rotation.y = 0.95; // three-quarters on, the way a guide shows them
    scene.add(it);
    it.updateMatrixWorld(true);
    box.setFromObject(it).getCenter(mid); box.getSize(size);
    // Bigger birds fill more of their plate, though nothing like as much more as they are.
    const fill = 0.6 + 0.26 * Math.min(1, Math.log(B.mm[0] / 9) / Math.log(95)), far = Math.max(size.y, Math.hypot(size.x, size.z) * (H / W) * 0.92) / (2 * Math.tan((12 * Math.PI) / 180) * fill);
    cam.position.set(mid.x, mid.y + far * 0.14, mid.z + far);
    cam.lookAt(mid);
    renderer.setRenderTarget(target); // each time: reading the last one back leaves the renderer drawing elsewhere
    renderer.clear();
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(target, 0, 0, W * 2, H * 2, buf);
    const c = document.createElement("canvas");
    c.width = W * 2; c.height = H * 2;
    const g = c.getContext("2d"), d = g.createImageData(W * 2, H * 2);
    for (let y = 0; y < H * 2; y++) d.data.set(buf.subarray((H * 2 - 1 - y) * W * 8, (H * 2 - y) * W * 8), y * W * 8);
    for (let i = 0; i < d.data.length; i += 4) { const a = d.data[i + 3]; if (a && a < 255) for (let k = 0; k < 3; k++) d.data[i + k] = Math.min(255, (d.data[i + k] * 255) / a); } // soft edges come darkened
    g.putImageData(d, 0, 0);
    out[name] = c;
    scene.remove(it);
    if (!own) it.geometry.dispose();
  }
  renderer.setRenderTarget(was);
  renderer.setClearColor(clear, alpha);
  target.dispose(); material.dispose();
  return out;
}

const an = (name) => (/^[AEIOU]/.test(name) ? "an" : "a");
/** "You're a mallard": a kind's name mid-sentence, its proper nouns kept. */
export const asYou = (name) => `${an(name)} ${name.split(" ").map((w) => (/^(American|Carolina)$/.test(w) ? w : w.toLowerCase())).join(" ")}`;

/**
 * Put the choice in the intro and the menu (before setupPanels, which wires the menu's rows). `current`: who you are; `choose(name)`: be another; `here()`: the kinds that live
 * on this site. Returns { set(name) }, which redraws the words when you change.
 */
export function setupBirdPicker(renderer, { current, choose, here, when = "They all spend November in Norfolk." }) {
  const $ = (id) => document.getElementById(id), pics = portraits(renderer), groups = [], heads = [];
  const plate = (group, name) => {
    const label = document.createElement("label"), radio = document.createElement("input"), words = document.createElement("span"), pic = document.createElement("canvas");
    label.className = "bird";
    radio.type = "radio"; radio.name = group; radio.value = name; radio.checked = name === current;
    radio.addEventListener("change", () => { if (radio.checked) choose(name); });
    // Picked by hand: give the keys back to the walk.
    label.addEventListener("pointerup", () => setTimeout(() => radio.blur(), 0));
    pic.width = W * 2; pic.height = H * 2; pic.getContext("2d").drawImage(pics[name], 0, 0);
    pic.setAttribute("aria-hidden", "true");
    words.textContent = name;
    label.append(radio, pic, words);
    return label;
  };
  const guide = (group, className) => {
    const set = document.createElement("fieldset"), legend = document.createElement("legend");
    set.className = className; legend.className = "sr-only"; legend.textContent = "Which bird to be";
    set.append(legend, ...Object.keys(BIRDS).map((n) => plate(group, n)));
    groups.push(set);
    return set;
  };

  const h = $("intro-h");
  if (h) {
    heads.push(h);
    const pick = document.createElement("p");
    pick.className = "pick"; pick.textContent = `Or be another. ${when}`;
    h.after(pick, guide("intro-bird", "birds strip"));
  }
  // Its own panel, and its row in the menu, first under "Look around".
  const about = document.createElement("div"), body = document.querySelector("#flyout .flyout-body"), row = document.createElement("button");
  about.className = "about-bird";
  if (body) {
    const panel = document.createElement("section");
    panel.dataset.panel = "bird"; panel.dataset.title = "Your bird"; panel.hidden = true;
    panel.append(about, guide("panel-bird", "birds"));
    body.prepend(panel);
    row.type = "button"; row.dataset.open = "bird"; row.setAttribute("aria-pressed", "false");
    const first = document.querySelector("#hud-menu h2");
    if (first) first.after(row);
  }
  const set = (name) => {
    const B = BIRDS[name], line = document.createElement("p"), who = document.createElement("p"), sci = document.createElement("i"), others = document.createElement("p");
    for (const g of groups) for (const r of g.querySelectorAll("input")) { r.checked = r.value === name; if (r.checked && g.classList.contains("strip")) r.parentElement.scrollIntoView({ block: "nearest", inline: "center" }); }
    for (const el of heads) el.textContent = `You're ${asYou(name)}`;
    const help = document.querySelector('[data-panel="help"]');
    if (help) help.dataset.title = `You're ${asYou(name)}`;
    who.className = "lede"; sci.textContent = B.sci;
    who.append(`You're ${asYou(name)}, `, sci, B.guest ? ", here for the winter." : ".");
    line.textContent = B.line;
    others.textContent = here().includes(name) ? "There are others about. Sing (E with nothing in reach, or tap yourself) and one may answer." : "There aren't any others near here just now.";
    about.replaceChildren(who, line, others);
    row.innerHTML = `<b>Your bird</b><small>You're ${asYou(name)}. Be another</small>`;
  };
  set(current);
  return { set };
}
