// The birds of the walk: residents and winter guests of Norfolk, as they'd be in the second week of November.
//
// Which birds, their sizes, their voices and most of their lines are from Dawn Chorus (jason-edelman.org/dawn-chorus):
// its list for Norfolk, summer visitors left out. The sizes (`mm`: grams, then bill, bill depth, leg, wing and tail in
// millimetres) are averages from AVONET (Tobias et al. 2022, Ecology Letters, doi 10.1111/ele.13898), as Dawn Chorus has them. The colors are Dawn Chorus's where it paints the bird
// by hand; the mates, the goldfinch's winter coat and the six birds it draws by family are ours, from what they look like.
// The lines for the warbler, robin, dove, mallard and bufflehead are from their Wikipedia articles, and the sparrow's is from
// Cornell's All About Birds (both read December 2026); its song is ours, after Cornell's "Oh-sweet-canada".
//
// `at`: where it lives here (birds.js finds the places). `fresh`: only on fresh water. `flocks`, `size`: how many, together. `habit`: how it moves.
// `sings`: how readily it sings in winter, 0 to 1, from Dawn Chorus. `voice`: [kind, from Hz, to Hz, seconds, gap after];
// w a whistle, b a buzz, t a trill, n a knock or rattle, h a harsh call.
export const BIRDS = {
  "House Sparrow": {
    sci: "Passer domesticus", mm: [26.5, 13.5, 7.4, 17.9, 74.9, 57.2], guest: false, at: "crumbs", flocks: 6, size: 4, habit: "hop", sings: 0.6,
    look: { shape: "song", back: "#8f6238", belly: "#cfc9bc", head: "#8a4a26", wing: "#7a5230", tail: "#5e4630", bill: "#22201e", cap: "#878b90", bib: "#1c1a18", cheek: "#d8d4c8", bars: "#f0ece0" },
    mate: { back: "#8c7355", belly: "#c8c0b0", head: "#94806a", wing: "#79634a", tail: "#66543f", bill: "#a08a62", cap: "#8a7660", bib: "#c8c0b0", cheek: "#ab9b85", brow: "#dccdab", bars: "#d9ccb2" },
    line: "A hundred birds from England were released in Brooklyn in 1851. It lives where people do, and it evicts native birds from their nests.",
    voice: [["w", 5040, 5460, 0.13, 0.2], ["b", 4240, 2860, 0.16, 0.2], ["w", 5250, 3350, 0.2, 0]],
  },
  "Carolina Wren": {
    sci: "Thryothorus ludovicianus", mm: [19, 16.9, 3.9, 21.4, 59.4, 50.7], guest: false, at: "foot", flocks: 6, size: 2, habit: "hop", sings: 1,
    look: { shape: "song", back: "#a8582a", belly: "#e8c38a", head: "#a8582a", wing: "#8a4520", tail: "#7c3f1e", bill: "#4a3a2c", brow: "#fff4dc", throat: "#f6e7c8", tailUp: 1 },
    line: "A pair sings back and forth all year and nests in nearly anything. A hard winter cuts their numbers sharply.",
    voice: [["w", 3980, 2440, 0.17, 0.02], ["w", 2880, 2770, 0.1, 0.02], ["w", 3440, 2810, 0.15, 0.04], ["w", 3980, 2440, 0.17, 0.02], ["w", 2880, 2770, 0.1, 0.02], ["w", 3440, 2810, 0.15, 0.04], ["w", 3980, 2440, 0.17, 0.02], ["w", 2880, 2770, 0.1, 0.02], ["w", 3440, 2810, 0.15, 0.04]],
  },
  "Northern Cardinal": {
    sci: "Cardinalis cardinalis", mm: [42.6, 17.6, 12.3, 24.5, 93.5, 101.8], guest: false, at: "shrub", flocks: 6, size: 2, habit: "perch", sings: 1,
    look: { shape: "song", back: "#c8222a", belly: "#dd3a36", head: "#d1262b", wing: "#a51d24", tail: "#9c1b22", bill: "#f08a2a", mask: "#1c1414", crest: 1 },
    mate: { back: "#a98a68", belly: "#cfae86", head: "#b08f6a", wing: "#a4563f", tail: "#a04a38", mask: "#4a3a34" },
    line: "Both the male and the female sing, and they stay the whole year.",
    voice: [["w", 1810, 2860, 0.17, 0.2], ["w", 1830, 2900, 0.17, 0.12], ["w", 3380, 2160, 0.43, 0.13], ["w", 1760, 2180, 0.08, 0.06], ["w", 1760, 2180, 0.08, 0.06], ["w", 1760, 2180, 0.08, 0.06], ["w", 1760, 2180, 0.08, 0.06], ["w", 1760, 2180, 0.08, 0.06]],
  },
  "Carolina Chickadee": {
    sci: "Poecile carolinensis", mm: [10, 8.9, 3.7, 14.8, 58.8, 49.6], guest: false, at: "tree", flocks: 5, size: 3, habit: "perch", sings: 0.5,
    look: { shape: "song", back: "#8e9499", belly: "#efe9dc", head: "#efe9dc", wing: "#70767c", tail: "#666c72", bill: "#22201e", cap: "#1b1c1f", bib: "#1b1c1f", flank: "#e0c9a6" },
    line: "In winter, downy woodpeckers, nuthatches and other woodland birds travel in roving flocks with chickadees.",
    voice: [["w", 7010, 6380, 0.26, 0.05], ["w", 4270, 4400, 0.3, 0.04], ["w", 6520, 6050, 0.26, 0.06], ["w", 3980, 3890, 0.3, 0]],
  },
  "Downy Woodpecker": {
    sci: "Dryobates pubescens", mm: [25.6, 17.4, 4.8, 15.8, 91.3, 58.6], guest: false, at: "trunk", flocks: 7, size: 1, habit: "cling", sings: 0.5,
    look: { shape: "song", back: "#1e1e1e", belly: "#f1efe8", head: "#f1efe8", wing: "#1e1e1e", tail: "#1e1e1e", bill: "#3b3a38", cap: "#1e1e1e", mask: "#1e1e1e", nape: "#c62828", bars: "#f1efe8", saddle: "#f1efe8" },
    line: "Woodpeckers dig the holes that bluebirds, wrens and prothonotary warblers move into afterward.",
    voice: [["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["n", 1100, 900, 0.022, 0.018], ["b", 5980, 4880, 0.05, 0]],
  },
  "Blue Jay": {
    sci: "Cyanocitta cristata", mm: [88, 29.9, 8.9, 34.7, 130, 121.4], guest: false, at: "oak", flocks: 4, size: 2, habit: "perch", sings: 0.5,
    look: { shape: "song", back: "#3f73c8", belly: "#eeeae2", head: "#3f73c8", wing: "#2f62b8", tail: "#2854a6", bill: "#1a1a1c", throat: "#eeeae2", band: "#16161a", bars: "#ffffff", tip: "#ffffff", crest: 1 },
    line: "It gathers acorns in autumn and stores them in holes in the ground. The ones it forgets probably help the trees spread.",
    voice: [["h", 1770, 1570, 0.41, 0.2], ["h", 1760, 1590, 0.4, 0]],
  },
  "Northern Mockingbird": {
    sci: "Mimus polyglottos", mm: [48.5, 22.1, 5.3, 32.2, 112.3, 117.6], guest: false, at: "holly", flocks: 6, size: 1, habit: "perch", sings: 0.5,
    look: { shape: "song", back: "#8f959a", belly: "#eceae4", head: "#8f959a", wing: "#3d4045", tail: "#34373c", bill: "#19191c", bars: "#f6f5f0", edge: "#f6f5f0" },
    line: "It repeats each phrase three or more times, regularly sings at night, and attacks cats that come near its nest.",
    voice: [["b", 4450, 3700, 0.12, 0.02], ["b", 4400, 3350, 0.07, 0.022], ["b", 4400, 3350, 0.07, 0.022], ["b", 4400, 3350, 0.07, 0.022], ["b", 4400, 3350, 0.07, 0.022], ["w", 3660, 4310, 0.3, 0.2], ["w", 3750, 4080, 0.3, 0.2], ["w", 3330, 3680, 0.2, 0]],
  },
  "Eastern Bluebird": {
    sci: "Sialia sialis", mm: [27.5, 15.4, 4.5, 19.7, 95.8, 62.5], guest: false, at: "tree", flocks: 3, size: 2, habit: "perch", sings: 0.3,
    look: { shape: "song", back: "#3f7fd6", belly: "#f2efe8", head: "#3f7fd6", wing: "#2f6ac0", tail: "#2c63b3", bill: "#1e1e22", throat: "#c9682f", breast: "#c9682f" },
    line: "It declined as tree cavities and wooden fence posts disappeared and starlings and house sparrows competed for the holes left. Many now nest in boxes along bluebird trails.",
    voice: [["w", 2860, 2110, 0.22, 0.07], ["w", 2160, 2300, 0.14, 0.03], ["w", 2300, 1970, 0.22, 0.08], ["w", 2840, 2230, 0.13, 0.04], ["w", 2200, 2480, 0.2, 0]],
  },
  "American Goldfinch": {
    sci: "Spinus tristis", mm: [12.8, 11.5, 6.3, 13.5, 69.8, 48.3], guest: false, at: "switchgrass", flocks: 3, size: 4, habit: "perch", sings: 0.3,
    look: { shape: "song", back: "#8d8054", belly: "#c9bf9a", head: "#a5964f", wing: "#1c1c1e", tail: "#1c1c1e", bill: "#7d6a5c", throat: "#cdb74a", bars: "#e6dcc0" },
    line: "In its drab winter coat; in summer the male is bright yellow. It waits for thistle to go to seed, and feeds its young almost nothing but seed.",
    voice: [["b", 5300, 4310, 0.05, 0.05], ["w", 4730, 4970, 0.13, 0.03], ["w", 6140, 4360, 0.07, 0.03], ["w", 5840, 4550, 0.085, 0.03], ["w", 6520, 4240, 0.085, 0.03], ["w", 3090, 5110, 0.085, 0.03], ["w", 6230, 5270, 0.13, 0.03], ["w", 3190, 5300, 0.075, 0.035], ["w", 6470, 5300, 0.145, 0.03], ["w", 6420, 5160, 0.145, 0]],
  },
  "Cedar Waxwing": {
    sci: "Bombycilla cedrorum", mm: [31.6, 15.1, 4.9, 16.7, 95.4, 59.8], guest: false, at: "berries", flocks: 3, size: 5, habit: "perch", sings: 0.5,
    look: { shape: "song", back: "#a9865a", belly: "#e7d98e", head: "#c09a62", wing: "#77777c", tail: "#5d5d63", bill: "#1f1c1a", mask: "#141214", tip: "#f2d21f", crest: 1 },
    line: "It passes a berry down a row of birds on a branch until one swallows it.",
    voice: [["t", 7700, 7570, 0.4, 0.1], ["w", 7080, 7220, 0.45, 0]],
  },
  "Red-winged Blackbird": {
    sci: "Agelaius phoeniceus", mm: [50.8, 22.7, 8.8, 28, 118, 88.9], guest: false, at: "cattail", flocks: 4, size: 3, habit: "perch", sings: 0.15,
    look: { shape: "song", back: "#141416", belly: "#141416", head: "#141416", wing: "#141416", tail: "#141416", bill: "#111114", epaulet: "#d8281e" },
    line: "Several will go up together after a hawk or a crow that flies over the marsh, and they scold a person who walks in.",
    voice: [["w", 2020, 1970, 0.06, 0.1], ["w", 2600, 2350, 0.06, 0.04], ["t", 3000, 3700, 0.62, 0]],
  },
  "Belted Kingfisher": {
    sci: "Megaceryle alcyon", mm: [148, 58.6, 13.4, 12.5, 158.8, 94.3], guest: false, at: "bank", flocks: 2, size: 1, habit: "perch", sings: 0.5,
    look: { shape: "song", back: "#587a9c", belly: "#f3f1ea", head: "#587a9c", wing: "#4b6c8c", tail: "#42607e", bill: "#25252a", collar: "#f3f1ea", band: "#587a9c", crest: 1.5, bigHead: 1.3 },
    line: "It digs a tunnel several feet into a dirt bank and dives headfirst for fish. The female is the one with the rust belt.",
    voice: [["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035], ["n", 3700, 2600, 0.065, 0.035]],
  },
  "Wood Duck": {
    sci: "Aix sponsa", mm: [657.6, 38.6, 11.4, 32.9, 220.5, 106.8], guest: false, at: "water", fresh: true, flocks: 2, size: 2, habit: "float", sings: 0.15,
    look: { shape: "duck", back: "#3a3340", belly: "#e9d6a6", head: "#1f6a50", wing: "#2b3a66", tail: "#25222c", bill: "#d8452a", throat: "#f6f4ee", breast: "#7a2f2a", crest: 0.8 },
    mate: { back: "#6b6258", belly: "#cfc6b4", head: "#7d766c", wing: "#4d5260", breast: "#8d7f6e", bill: "#6a6a6e" },
    line: "Early in the 1900s it was thought to be heading for extinction, from hunting and the cutting of big trees. Legal protection and nest boxes brought it back.",
    voice: [["b", 1690, 3280, 0.34, 0.33], ["b", 1730, 3280, 0.36, 0]],
  },
  "White-throated Sparrow": {
    sci: "Zonotrichia albicollis", mm: [24.4, 13.6, 6.3, 23, 72.8, 70.4], guest: true, at: "foot", flocks: 6, size: 4, habit: "hop", sings: 0.5,
    look: { shape: "song", back: "#7d5a36", belly: "#cfcac0", head: "#2a2320", wing: "#6c4a2b", tail: "#5c4b3b", bill: "#6b6460", stripe: "#f3efe4", brow: "#f3efe4", throat: "#f6f3ea", lores: "#eec832" },
    mate: { head: "#4a3828", stripe: "#c7ab80", brow: "#c7ab80", throat: "#e6e0d2" },
    line: "It sings in winter too, a wavering whistle people hear as \"Oh-sweet-canada\". Chirp at a flock and it comes to see who's there.",
    voice: [["w", 3300, 3280, 0.42, 0.05], ["w", 3900, 3880, 0.46, 0.07], ["w", 3890, 3850, 0.13, 0.03], ["w", 3890, 3850, 0.13, 0.03], ["w", 3890, 3850, 0.16, 0.08], ["w", 3870, 3830, 0.13, 0.03], ["w", 3870, 3830, 0.13, 0.03], ["w", 3870, 3820, 0.18, 0]],
  },
  "Yellow-rumped Warbler": {
    sci: "Setophaga coronata", mm: [11.9, 13.1, 3.4, 18.7, 73.8, 56.5], guest: true, at: "myrtle", flocks: 5, size: 3, habit: "perch", sings: 0.15,
    look: { shape: "song", back: "#7a6b58", belly: "#ece6d8", head: "#7f705c", wing: "#5a5046", tail: "#4a4139", bill: "#1e1e22", bars: "#e9e4d8", rump: "#f0cf2a", flank: "#e6c437", throat: "#f3efe4" },
    line: "It's the only warbler that can digest wax myrtle's waxy berries, so it can winter farther north than the others.",
    voice: [["w", 3734, 4995, 0.139, 0.035], ["w", 4610, 4589, 0.129, 0.035], ["w", 4482, 3488, 0.159, 0.035], ["w", 4856, 3516, 0.131, 0.035], ["w", 4501, 3768, 0.102, 0.035], ["w", 4177, 3977, 0.127, 0.035], ["w", 4976, 4353, 0.132, 0.035], ["w", 4146, 4259, 0.133, 0.035], ["w", 4351, 4954, 0.104, 0.035], ["w", 4047, 4893, 0.107, 0]],
  },
  "American Robin": {
    sci: "Turdus migratorius", mm: [78.5, 23.4, 6.8, 32.7, 127, 95.7], guest: false, at: "lawn", flocks: 5, size: 3, habit: "run", sings: 0.5,
    look: { shape: "song", back: "#504e4a", belly: "#b05125", head: "#1f1e1c", wing: "#464440", tail: "#2b2a28", bill: "#d9a83a", throat: "#d8d2c6" },
    line: "It runs, stops, and cocks its head to catch its prey moving. In winter, big flocks roost together at night.",
    voice: [["w", 2250, 2591, 0.225, 0.1], ["w", 2250, 2591, 0.225, 0.1], ["w", 2250, 2591, 0.225, 0.1], ["w", 2250, 2591, 0.225, 0]],
  },
  "Mourning Dove": {
    sci: "Zenaida macroura", mm: [119, 19.6, 3.4, 19.6, 144, 122], guest: false, at: "lawn", flocks: 4, size: 2, habit: "walk", sings: 0.5,
    look: { shape: "dove", back: "#a08a7a", belly: "#cdb3a4", head: "#b59a8a", wing: "#8f7d70", tail: "#7d6d62", bill: "#2a2624", edge: "#efe9e0", spots: "#2f2826", leg: "#b0524a" },
    line: "Its wings whistle when it takes off. It eats almost nothing but seeds.",
    voice: [["w", 628, 838, 0.34, 0.12], ["w", 698, 670, 0.36, 0.18], ["w", 698, 670, 0.36, 0]],
  },
  "Mallard": {
    sci: "Anas platyrhynchos", mm: [843, 58.5, 17.8, 40.6, 263, 86.9], guest: false, at: "water", flocks: 3, size: 3, habit: "float", sings: 0.5,
    look: { shape: "duck", back: "#8d8a84", belly: "#c9c6bf", head: "#1f6b46", wing: "#7a6f64", tail: "#e8e4da", bill: "#d9b93a", collar: "#f3f0e8", breast: "#5a3222" },
    mate: { back: "#7f6243", belly: "#a88a63", head: "#a48a66", wing: "#6f5539", tail: "#a08a68", bill: "#b9772e", collar: "#a48a66", breast: "#8c6c49" },
    line: "Most breeds of farm duck come from it.",
    voice: [["h", 832, 676, 0.12, 0.07], ["h", 832, 676, 0.12, 0.07], ["h", 832, 676, 0.12, 0]],
  },
  "Bufflehead": {
    sci: "Bucephala albeola", mm: [398, 28.8, 9.9, 30.1, 161, 65.4], guest: true, at: "water", flocks: 2, size: 4, habit: "float", sings: 0.15,
    look: { shape: "duck", back: "#17171a", belly: "#f4f2ec", head: "#2a2636", wing: "#1d1d20", tail: "#5a5a5e", bill: "#7d8790", cap: "#2a2636", nape: "#f7f5ef", breast: "#f4f2ec", bigHead: 1.25, dives: 1 },
    mate: { back: "#4a4540", belly: "#a7a19a", head: "#3a3431", nape: "#3a3431", cap: "#3a3431", cheek: "#f1eee8", breast: "#8d867e" },
    line: "It dives for its food almost without a break, and nests in old woodpecker holes. No American duck but the green-winged teal is as small.",
    voice: [["h", 977, 820, 0.12, 0.07], ["h", 977, 820, 0.12, 0.07], ["h", 977, 820, 0.12, 0.07], ["h", 977, 820, 0.12, 0.07], ["h", 977, 820, 0.12, 0]],
  },
};

/**
 * Which place to fly to from `p` when (bx, bz) comes too close: the nearest free one at least `min` metres off, not back past what
 * scared it, that `clear(place)` says it can reach. -1 if there's none (it settles back where it was).
 */
export function nextPlace(places, taken, p, bx, bz, min = 9, clear = () => true) {
  const near = [];
  places.forEach((q, i) => {
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (taken.has(i) || d < min || d > 90) return;
    if ((q.x - p.x) * (p.x - bx) + (q.z - p.z) * (p.z - bz) < 0 && Math.hypot(q.x - bx, q.z - bz) < min) return;
    near.push([d, i]);
  });
  near.sort((a, b) => a[0] - b[0]);
  for (const [, i] of near.slice(0, 24)) if (clear(places[i])) return i;
  return -1;
}
