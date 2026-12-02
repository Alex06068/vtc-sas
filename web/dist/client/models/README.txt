Player / enemy aircraft models
==============================

jet.glb    F-15 Eagle        (~5.1 MB, glTF 2.0 binary)  -> player aircraft
enemy.glb  Su-35 Flanker     (~4.9 MB, glTF 2.0 binary)  -> enemy aircraft (stands in for Su-30)

Source: the public "3D-Airforce-Simulator" demo model set
        https://huggingface.co/spaces/cutechicken/3D-Airforce-Simulator
        (downloaded as a placeholder for the FYP demo)

IMPORTANT — licensing: the licence of this model set is not stated on that
page, so treat these two files as DEMO PLACEHOLDERS. Before the final
submission replace them with assets whose licence you can cite (CC0 / CC BY),
e.g. from a CC0 asset store, and update this note. The code does not care
which file you use as long as the names stay the same.

How the game uses them
----------------------
* Both models are loaded at runtime with GLTFLoader from this folder.
* Each model is auto-scaled so its longest side is 2.9 units (player) or
  2.7 units (enemy), then re-centred on the group origin.
* The player model gets rotation.y = PI (most flight models face +Z, and the
  player flies toward -Z). The enemy keeps rotation.y = 0 so its nose points
  at the player. If your replacement model faces the other way, change those
  two lines in src/components/minigame/Game3DScene.jsx.
* If a file is missing or fails to load, the procedural F-15EX / Su-30 built
  in the same file is used instead, so the game never breaks.
* Cast/receive shadows are enabled automatically; animations, if the model
  has any, are played for the player aircraft.

To use your own models
----------------------
1. Replace these files, keeping the names jet.glb and enemy.glb.
2. Reload the page (Ctrl + Shift + R).
3. If the model looks too small/large, adjust the 2.9 / 2.7 numbers above.
