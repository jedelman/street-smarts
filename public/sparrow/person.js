// What a person here is made of, for whoever draws one: this walk's crowd (people.js), and the one in Unreal (public/place/people.js).
// The palettes and the proportions are Ghent Streets' explorer's (jason-edelman.org, ghent-streets/explorer/explorer.js).
import * as THREE from "three";

export const TOPS = [0x8a2b1f, 0x2f4a3a, 0x3d4f7a, 0xd9b46a, 0x5b3a5e, 0xe9dfc7, 0x6b5a46, 0x7a8f9a, 0xb5653a];
export const BOTTOMS = [0x2b2b2b, 0x3d4f7a, 0x5a4a3a, 0x1f2a44, 0x7a6a55, 0x8c8478];
export const SKINS = [0xe2b996, 0xc68a62, 0x8d5a3b, 0xf1d0b0, 0xa86f4c, 0x6b4430];
export const HAIRS = [0x2a1d14, 0x4a3324, 0x8a6a3a, 0x1a1714, 0xc9b8a0];

// A 1.7 m body; each person scales it to their height.
export const H = 1.7, LEG = H * 0.47, TORSO = H * 0.31, HEAD_R = H * 0.062;
/** Where a leg, an arm and the head hang from: how far to the side, and how far above the hips. */
export const HIP = [0.09, 0], SHOULDER = [0.24, TORSO - 0.05], NECK = [0, TORSO + HEAD_R + 0.04];

/** The six shapes, each about its own middle. */
export const limbs = () => ({
  thigh: new THREE.BoxGeometry(0.13, LEG / 2, 0.15), shin: new THREE.BoxGeometry(0.11, LEG / 2, 0.13), torso: new THREE.BoxGeometry(0.38, TORSO, 0.22),
  arm: new THREE.CylinderGeometry(0.05, 0.045, H * 0.32, 6), head: new THREE.SphereGeometry(HEAD_R, 10, 8), hair: new THREE.SphereGeometry(HEAD_R * 1.04, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
});

// Walking together, side by side: where each companion keeps to, relative to whoever leads
// (x to the leader's right, z ahead), by the group's size.
export const SLOTS = {
  2: [[0.7, 0]],
  3: [[0.7, 0], [-0.7, 0]],
  4: [[0.7, 0], [-0.7, 0], [0.35, -0.9]],
};
// How walkers come: alone, in twos, threes and fours (ours).
export const SIZES = [[1, 0.34], [2, 0.4], [3, 0.17], [4, 0.09]];
export const sizeOf = (rng) => { let r = rng(); for (const [n, w] of SIZES) { if ((r -= w) <= 0) return n; } return 1; };
export const pick = (rng, xs) => xs[Math.floor(rng() * xs.length)];
