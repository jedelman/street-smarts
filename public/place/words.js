// What there is to read in a walk in Unreal. The game only knows names: it says whose wall, tree or ground somebody is looking at, whose they're standing on, when they press E, and when they've walked away
// from it ("street-smarts-met", from unreal/Source/StreetSmarts/PlaceGiven.cpp). The words are the web walk's own (../sparrow/answers.js), out of the same model, so they're written once and change with the plan.
import { answerOf, arrivalOf, promptOf, readElements } from "../sparrow/answers.js";

let about = null, rows = new Map();   // a name -> its line in the model's table
/** What the model says of everything in it. page.js brings it, and brings it again when the plan changes. */
export function learn(now) {
  const source = now.fields.indexOf("source"); about = now; rows = new Map();
  for (const row of now.elements) { const name = now.strings[row[source]]; if (name && !rows.has(name)) rows.set(name, row); }   // a street is many pieces under one name, and they all say the same
  if (reading) show(reading, true);
  offer();
}

const upper = (text) => text[0].toUpperCase() + text.slice(1);
/** What there is to say about something: { prompt, title, lines, arrival }, or null if we don't know it. Somebody walks here, so nobody perches in a tree. */
export function wordsFor(who) {
  if (!rows.has(who)) return null;
  const [el] = readElements({ ...about, elements: [rows.get(who)] }), name = el.facts?.name, lines = answerOf(el); let title = lines.shift();
  if (title.length > 90) {   // too much for a heading: "White Oak, 21 inches across the trunk: in the City's tree inventory, with…"
    const cut = title.indexOf(": "), short = cut > 0 && cut <= 90; lines.unshift(short ? upper(title.slice(cut + 2)) : title); title = short ? title.slice(0, cut) : upper(name ?? "Here");
  }
  const prompt = el.group === "sidewalks" ? null   // it's along every street, and there's one thing to say about all of it
    : el.group === "trees" ? "Look at this tree" : el.facts?.prompt ?? (name ? `Look at ${name}` : promptOf(el));
  return { prompt, title, lines, arrival: el.group === "trees" ? null : arrivalOf(el) };
}

// The same look as the web walks (../sparrow/walk.css), which has the whole page to itself and so can't be used on the game's.
const LOOK = `
#street-words { position: fixed; inset: 0; width: auto; height: auto; margin: 0; padding: 0; border: 0; overflow: hidden; background: none; pointer-events: none; color: #fbf6ec; font: 16px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
#street-words [hidden] { display: none; }
#street-words .dot { position: absolute; left: 50%; top: 50%; width: 6px; height: 6px; margin: -3px; border-radius: 50%; background: #fbf6ec; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55); opacity: 0.5; transition: transform 0.15s, opacity 0.15s; }
#street-words .dot.on { opacity: 1; transform: scale(1.5); }
#street-words .left { position: absolute; left: max(0.9rem, env(safe-area-inset-left)); bottom: max(0.9rem, env(safe-area-inset-bottom)); width: min(31rem, calc(100vw - 1.8rem)); display: flex; flex-direction: column; gap: 0.5rem; }
#street-words .arrival { margin: 0; font-style: italic; text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9), 0 0 10px rgba(0, 0, 0, 0.6); transition: opacity 0.8s; }
#street-words .arrival.old { opacity: 0; }
#street-words .card { max-height: calc(100vh - 9rem); overflow: auto; scrollbar-width: none; padding: 0.8rem 1rem; border-radius: 12px; background: rgba(29, 25, 21, 0.92); border: 1px solid rgba(251, 246, 236, 0.22); }
#street-words .card h2 { margin: 0; font-size: 1.05rem; font-weight: 650; line-height: 1.3; }
#street-words .card p { margin: 0.45rem 0 0; font-size: 0.92rem; color: #e6dccb; }
#street-words .prompt { position: absolute; right: max(0.9rem, env(safe-area-inset-right)); bottom: max(0.9rem, env(safe-area-inset-bottom)); max-width: calc(100vw - 1.8rem); pointer-events: auto; cursor: pointer; font: inherit; color: inherit; text-align: left; padding: 0.6rem 1rem; border-radius: 999px; background: rgba(29, 25, 21, 0.85); border: 1px solid #ffd27a; }
#street-words .prompt b { color: #ffd27a; margin-right: 0.4rem; }
@media (max-width: 720px) { #street-words .left { bottom: calc(max(0.9rem, env(safe-area-inset-bottom)) + 3.4rem); } #street-words .card { max-height: 55vh; } }
@media (prefers-reduced-motion: reduce) { #street-words * { transition: none !important; } }`;

const STAY = 6000, SETTLE = 350, AGAIN = 12000;   // ms a street's name stays up, how long you have to be on it first, and how soon it may be said twice
let page = null, looking = "", reading = "", said = { line: "", at: -Infinity }, settling = 0, fading = 0;

const make = (tag, className, inside) => { const it = document.createElement(tag); it.className = className; inside.append(it); return it; };
function build() {
  const style = document.createElement("style"); style.textContent = LOOK; document.head.append(style);
  const all = document.createElement("div"); all.id = "street-words"; const left = make("div", "left", all);
  page = { all, dot: make("i", "dot", all), arrival: make("p", "arrival old", left), card: make("article", "card", left), prompt: make("button", "prompt", all) };
  page.arrival.setAttribute("role", "status"); page.card.setAttribute("aria-live", "polite"); page.card.hidden = page.prompt.hidden = true; page.prompt.type = "button"; page.prompt.tabIndex = -1;
  page.key = make("b", "", page.prompt); page.key.textContent = "E"; page.what = make("span", "", page.prompt);
  page.prompt.addEventListener("pointerdown", (e) => e.preventDefault());   // a click would take the keys away from the game
  page.prompt.addEventListener("click", () => touch(looking));
  document.body.append(all);
  // A popover is drawn over everything, even a game that has the whole screen. The last one to go up is on top, so it goes up again after that. (Nobody can click it there: a browser allows that only for the game.)
  if (all.showPopover) { all.popover = "manual"; all.showPopover(); document.addEventListener("fullscreenchange", () => { all.hidePopover(); all.showPopover(); }); }
  else all.style.zIndex = 1000;
}

const more = () => page.card.scrollHeight - page.card.clientHeight - page.card.scrollTop > 4;
/** Whether E is about the card that's up: somebody's looking at what it's about, or at nothing else to read. */
const still = (who) => reading && (who === reading || !wordsFor(who)?.prompt);
/** Say what E would do now. */
function offer() {
  if (!page) return;
  const here = wordsFor(looking)?.prompt, text = still(looking) ? (more() ? "Read on" : "Close") : here;
  page.dot.classList.toggle("on", !!here); page.prompt.hidden = !text; if (text) page.what.textContent = text;
}
function show(who, again = false) {
  const words = wordsFor(who); reading = words ? who : ""; page.card.hidden = !words;
  if (words) {
    const at = again ? page.card.scrollTop : 0;
    page.card.replaceChildren(); make("h2", "", page.card).textContent = words.title; for (const line of words.lines) make("p", "", page.card).textContent = line;
    page.card.scrollTop = at;
  }
  offer();
}
/** E: read it, read on, or put it away. */
function touch(who) {
  if (!still(who)) show(who);
  else if (more()) { page.card.scrollTop += page.card.clientHeight * 0.85; offer(); }
  else show("");
}
function stand(who) {
  clearTimeout(settling);
  settling = setTimeout(() => {
    const line = wordsFor(who)?.arrival, now = performance.now(); if (!line || (line === said.line && now - said.at < AGAIN)) return;
    said = { line, at: now }; page.arrival.textContent = line; page.arrival.classList.remove("old"); clearTimeout(fading); fading = setTimeout(() => page.arrival.classList.add("old"), STAY);
  }, SETTLE);
}

addEventListener("street-smarts-met", ({ detail: { what, who } }) => {
  if (!about) return; if (!page) build();
  if (what === "look") { looking = who; offer(); } else if (what === "touch") touch(who); else if (what === "stand") stand(who); else if (what === "leave") show("");
});
