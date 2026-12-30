# A room, lit once

Stands a finished room in its real street, works out the light of one evening in it, and packs the result for the walk. It made `/carriage-house/`, and it should do
for any small place worth lighting properly.

| Step | Does |
|---|---|
| `street.mjs` | takes the ground, houses and trees round one spot out of the Ghent walk, as they stand today |
| `street.py` | sorts them into a street: no people, no birds, nothing the proposal would change, and summer leaves |
| `light.py` | follows the light of the sky and the lamps round the room and the street, with Blender's Cycles, on the processor. About twenty minutes for two hours of the evening |
| `paint.py` | turns light into finished colours, one for each hour at every corner, and packs `model.glb` with every piece's name on it |
| `check_light.py` | tests that `light.py`'s units are real (lux and candelas), and that the sky hangs the right way round |
| `words.json` | what each thing says when you touch it, and the places the tour stands |
| `words.mjs` | puts those words on the model, by the pieces' names. Changing a sentence takes a second and needs none of the rest |

```
python ../ghent/build.py && python ../ghent/build.py --baseline work/base.glb
node street.mjs work/ X Z TURN && python street.py work/today.json work/street.npz --clear 3.1 -4.07 6 4.07
python light.py room.glb work/ --around work/street.npz --turn TURN --sky 730=evening-730.exr:0.617 746=evening-746.exr:0.973
python paint.py work/ ../../public/sites/carriage-house/model.glb && node words.mjs
```

Needs `bpy`, `numpy` and `meshoptimizer`. `room.glb` and the skies in real light units aren't in this repo. The room is a drawing that nobody measured, and the skies
were made in Unreal from an airport's weather report. Each `.exr` sky comes with a `.sun.json`: the sun's bearing, height and lux, kept apart from the picture.

**What it can't do:** nothing here casts a new shadow or changes with the hour except by crossing from one lit moment to the other. If the furniture moves, light it again: `--again` with the last run's folder
keeps the light wherever nothing changed. `--clear` is the courtyard, where the room brings its own paving and the street's lawn has to make way.
