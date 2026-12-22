# Building Track House

Blender 5.2 makes everything in `office3d/assets/house` and `office3d/assets/people`. The downloaded
art is not in git: the owner's copy is in `Playground/output/pixel-track-house`.

    blender -b --python house.py -- plan.json <art folder> house.blend     # the building, about 15 s
    blender -b house.blend --python bake.py -- <bake folder>               # its light, about 3 min on an RTX 5060
    python pack.py <bake folder> ../../assets/house                        # needs numpy and Pillow
    node pack.mjs <node_modules folder> <bake folder>/house-raw.glb ../../assets/house/house.glb house

    blender -b --python people.py -- <work folder> [look ...]              # needs MPFB and its asset packs
    node pack.mjs <node_modules folder> <work folder>/people/<look>.glb ../../assets/people/<look>.glb person

- `bake.py` takes `quick` for a 20 second preview, and layer names to redo only those.
- `plan.json` is `track-layout.mjs` written out (`W D STADIUM ROOMS PODS POD WALLS DOORWAYS OBSTACLES SEATS PAD ENTRANCE`); write it again after changing the plan.
- `cast.py` says who looks like what. `<work folder>/axes.json` holds the bone directions all 18 people share: keep it when rebuilding one person.
- `pack.mjs` needs `@gltf-transform/core`, `extensions`, `functions`, `meshoptimizer` and `sharp`.
- Use absolute paths for output: Blender changes its working folder.
