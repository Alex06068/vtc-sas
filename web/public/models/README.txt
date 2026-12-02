jet.glb  — player aircraft model
=================================

File: jet.glb  (F-15C Eagle, glTF 2.0 binary, ~3.9 MB)
Source: Summer Engine asset store (CC0 1.0 — public domain, free for any use)
         https://www.summerengine.com/asset-store/f-15c-eagle-usa-1-glb-33906159

The game loads this file at runtime from /models/jet.glb.
If the file is missing or fails to load, the scene falls back to the
procedural F-15EX built in Game3DScene.jsx — nothing breaks.

To use your own aircraft model:
  1. Replace this file with your model, keeping the name jet.glb
  2. The model is auto-scaled so its longest side is 2.9 scene units
     and auto-centred on the group origin
  3. If your model faces the opposite way, change this line in
     src/components/minigame/Game3DScene.jsx:
         model.rotation.y = Math.PI;
     to 0 (or Math.PI / 2) until the nose points away from the camera
  4. If the model contains animations, they play automatically.
