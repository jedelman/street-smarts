# Libraries served from here

The walks load these from this site, not from a CDN, so no other site can stop them.

| Folder | Package | Licence |
|---|---|---|
| `three-0.185.1/` | [three](https://www.npmjs.com/package/three/v/0.185.1): `build/three.module.min.js`, `build/three.core.min.js`, and four files from `examples/jsm/` (in `addons/`); one of them, `meshopt_decoder.module.js`, is part of [meshoptimizer](https://github.com/zeux/meshoptimizer), also MIT | MIT |
| `three-mesh-bvh-0.9.18/` | [three-mesh-bvh](https://www.npmjs.com/package/three-mesh-bvh/v/0.9.18): `build/index.module.js` | MIT |

They're the published files, unchanged. Browsers keep them for a year (`public/_headers`), so to update one, add a
new folder with the new version in its name and point the three pages' import maps at it.
