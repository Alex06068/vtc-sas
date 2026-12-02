import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const TARGET_COUNT = 4;
const TARGET_Z = -13;
// ---------------------------------------------------------------- model yaw
// The GLB aircraft point their nose along +X. Yaw turns them into the scene:
//   player  +90deg -> nose away from the camera (-Z)
//   enemy   -90deg -> nose toward the player (+Z)
// If a replacement model faces the other way, flip the sign here only.
const MODEL_YAW = { player: Math.PI / 2, enemy: Math.PI / 2 };

// Lateral dodge feel: lower accel = softer start, higher maxSpeed = stronger dodge.
const LANE = { maxSpeed: 19, accel: 90 };

// Cobra timing (seconds / degrees per second). The pull alone is 3 s.
const COBRA = { pullDur: 3.0, recoverDur: 2.0, aimHold: 0.9 };

const TARGET_X = [-5.2, -1.75, 1.75, 5.2];
const TARGET_Y = [1.45, 1.75, 1.75, 1.45];

function makeLabelTexture(letter, color) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 128, 128);
  ctx.font = "bold 84px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.shadowColor = "rgba(0,0,0,0.7)";
  ctx.shadowBlur = 8;
  ctx.fillText(letter, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function buildF15EX() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x8a919e, metalness: 0.5, roughness: 0.45 });
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xb4b9c4, metalness: 0.45, roughness: 0.5 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x23262b, metalness: 0.5, roughness: 0.5 });
  const intakeMat = new THREE.MeshStandardMaterial({ color: 0x1c1e23, metalness: 0.4, roughness: 0.6 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xc6403a, metalness: 0.3, roughness: 0.5 });

  // Fuselage
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 1.85, 18), bodyMat);
  fuse.rotation.x = Math.PI / 2;
  g.add(fuse);

  // Radome
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 18), lightMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 0, -1.17);
  g.add(nose);

  // Canopy
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 14, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x3a5a8a, metalness: 0.75, roughness: 0.08, transparent: true, opacity: 0.85 })
  );
  canopy.position.set(0, 0.1, -0.44);
  canopy.scale.set(1, 1.85, 0.75);
  g.add(canopy);

  // Large rectangular air intakes (F-15 signature)
  for (const s of [-1, 1]) {
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.18, 0.52), intakeMat);
    intake.position.set(s * 0.21, -0.07, -0.52);
    g.add(intake);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.19, 0.07), lightMat);
    lip.position.set(s * 0.21, -0.07, -0.77);
    g.add(lip);
  }

  // Wings + lighter wing tips
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.05, 0.8), bodyMat);
  wing.position.set(0, -0.03, 0.18);
  g.add(wing);
  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.52), lightMat);
    tip.position.set(s * 1.12, -0.03, 0.26);
    g.add(tip);
  }

  // Twin canted vertical stabilizers with red markings + horizontal stabs
  for (const s of [-1, 1]) {
    const stab = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.46, 0.36), bodyMat);
    stab.position.set(s * 0.32, 0.24, 0.62);
    stab.rotation.z = s * 0.16;
    g.add(stab);
    const tipMark = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.13, 0.36), accentMat);
    tipMark.position.set(s * 0.34, 0.42, 0.62);
    tipMark.rotation.z = s * 0.16;
    g.add(tipMark);
    const hStab = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.04, 0.3), bodyMat);
    hStab.position.set(s * 0.5, 0.02, 0.64);
    g.add(hStab);
  }

  // Centerline fuel tank
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.7, 14), lightMat);
  tank.rotation.x = Math.PI / 2;
  tank.position.set(0, -0.16, 0.05);
  g.add(tank);
  const tankCap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), darkMat);
  tankCap.position.set(0, -0.16, -0.3);
  g.add(tankCap);

  // Under-wing missile loadout: white AIM-120 style on racks + wingtip Sidewinders
  const missileMat = new THREE.MeshStandardMaterial({ color: 0xeef2f6, metalness: 0.3, roughness: 0.5 });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0xc6403a, metalness: 0.3, roughness: 0.5 });
  const finMat = new THREE.MeshStandardMaterial({ color: 0x8a919e, metalness: 0.3, roughness: 0.6 });
  const mounts = [];
  for (const s of [-1, 1]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.18), finMat);
    pylon.position.set(s * 0.62, -0.07, 0.2);
    g.add(pylon);
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.46, 10), missileMat);
      body.rotation.x = Math.PI / 2;
      m.add(body);
      const mNose = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.13, 10), tipMat);
      mNose.rotation.x = -Math.PI / 2;
      mNose.position.set(0, 0, -0.29);
      m.add(mNose);
      for (const f of [-1, 1]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.08, 0.08), finMat);
        fin.position.set(f * 0.05, 0, 0.16);
        m.add(fin);
      }
      m.position.set(s * (0.62 + (k - 1) * 0.12), -0.13, 0.2);
      g.add(m);
      mounts.push(m);
    }
    const w = new THREE.Group();
    const wb = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.38, 10), missileMat);
    wb.rotation.x = Math.PI / 2;
    w.add(wb);
    const wn = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 10), tipMat);
    wn.rotation.x = -Math.PI / 2;
    wn.position.set(0, 0, -0.25);
    w.add(wn);
    for (const f of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.07, 0.07), finMat);
      fin.position.set(f * 0.045, 0, 0.14);
      w.add(fin);
    }
    w.position.set(s * 1.05, -0.06, 0.2);
    g.add(w);
    mounts.push(w);
  }
  g.userData.missiles = mounts;

  // Twin engine nozzles with afterburner glow
  const glows = [];
  for (const s of [-1, 1]) {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.32, 12), darkMat);
    eng.rotation.x = Math.PI / 2;
    eng.position.set(s * 0.19, -0.03, 1.0);
    g.add(eng);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.1, 12), lightMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(s * 0.19, -0.03, 1.18);
    g.add(nozzle);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), new THREE.MeshBasicMaterial({ color: 0x99ddff }));
    glow.position.set(s * 0.19, -0.03, 1.26);
    g.add(glow);
    glows.push(glow);
  }
  g.userData.glows = glows;
  g.scale.setScalar(0.85);
  return g;
}

function buildSu30() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x56657a, metalness: 0.45, roughness: 0.45 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2b3644, metalness: 0.5, roughness: 0.4 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xc6403a, metalness: 0.3, roughness: 0.5 });

  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 1.8, 14), bodyMat);
  fuse.rotation.x = Math.PI / 2;
  g.add(fuse);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.46, 14), bodyMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 0, -1.13);
  g.add(nose);

  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x3a6fa5, metalness: 0.7, roughness: 0.1, transparent: true, opacity: 0.85 })
  );
  canopy.position.set(0, 0.1, -0.4);
  canopy.scale.set(1, 1.7, 0.7);
  g.add(canopy);

  for (const s of [-1, 1]) {
    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.04, 0.22), bodyMat);
    canard.position.set(s * 0.3, 0.02, -0.56);
    canard.rotation.y = s * 0.25;
    g.add(canard);
  }

  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.05, 0.86), bodyMat);
  wing.position.set(0, -0.02, 0.2);
  g.add(wing);

  for (const s of [-1, 1]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.48, 0.36), bodyMat);
    tail.position.set(s * 0.3, 0.25, 0.64);
    tail.rotation.z = s * 0.26;
    g.add(tail);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.32), accentMat);
    tip.position.set(s * 0.3, 0.44, 0.64);
    g.add(tip);
    const stab = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.04, 0.3), bodyMat);
    stab.position.set(s * 0.5, 0, 0.66);
    g.add(stab);
  }

  for (const s of [-1, 1]) {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 10), darkMat);
    eng.rotation.x = Math.PI / 2;
    eng.position.set(s * 0.2, -0.02, 1.04);
    g.add(eng);
  }
  g.scale.setScalar(0.78);
  return g;
}

const Game3DScene = forwardRef(function Game3DScene(_props, ref) {
  const mountRef = useRef(null);
  const apiRef = useRef({});

  useImperativeHandle(
    ref,
    () => ({
      fireAt: (i, correct) => apiRef.current.fireAt && apiRef.current.fireAt(i, correct),
      reset: () => apiRef.current.reset && apiRef.current.reset(),
      shake: () => apiRef.current.shake && apiRef.current.shake(),
      lockOn: (i) => apiRef.current.lockOn && apiRef.current.lockOn(i),
      enemyAttack: (i) => apiRef.current.enemyAttack && apiRef.current.enemyAttack(i),
      resetView: () => apiRef.current.resetView && apiRef.current.resetView(),
    }),
    []
  );

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let width = mount.clientWidth || 600;
    let height = mount.clientHeight || 400;

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x0a1a30, 26, 72);

    const bgCanvas = document.createElement("canvas");
    bgCanvas.width = 16;
    bgCanvas.height = 256;
    const bctx = bgCanvas.getContext("2d");
    const grad = bctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#173474");
    grad.addColorStop(0.55, "#2c5d96");
    grad.addColorStop(1, "#08121f");
    bctx.fillStyle = grad;
    bctx.fillRect(0, 0, 16, 256);
    scene.background = new THREE.CanvasTexture(bgCanvas);

    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 120);
    camera.position.set(0, 1.35, 5.4);
    camera.lookAt(0, 0.5, -8);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      stencil: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    // Colour + tone mapping: makes the additive glows and metal materials look
    // photographic instead of flat/washed out.
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    // Soft contact shadows (disabled automatically on slow devices, see qualityTick)
    renderer.shadowMap.enabled = false; // nothing receives ground shadows: skip the extra pass
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);

    // Bloom post-processing: energy in the explosions and engine glows starts to
    // bleed like real light. Kept optional so an older GPU still gets the game.
    let composer = null;
    let bloomPass = null;
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.55, 0.7, 0.85);
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    } catch (err) {
      composer = null;
      console.warn("[minigame] post-processing unavailable, rendering directly", err);
    }
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.cursor = "grab";

    // Free orbit camera state + drag handling (full 360° view)
    let orbitTheta = 0;
    let orbitPhi = 0.08;
    const orbitR = 12.8;
    const orbitCenter = new THREE.Vector3(0, 0.6, -4);
    // Damped camera state: the camera eases toward the orbit target instead of
    // snapping, which removes the jerk when the user drags or a cue fires.
    const camPosSmooth = new THREE.Vector3();
    const camLookSmooth = new THREE.Vector3();
    const _camTarget = new THREE.Vector3();
    const _camLookAt = new THREE.Vector3();
    let camInit = false;
    let cameraCue = null;
    let dragging = false;
    let lastPX = 0;
    let lastPY = 0;
    const onPointerDown = (e) => {
      dragging = true;
      lastPX = e.clientX;
      lastPY = e.clientY;
      renderer.domElement.style.cursor = "grabbing";
    };
    const onPointerMove = (e) => {
      if (!dragging) return;
      orbitTheta += (e.clientX - lastPX) * 0.005;
      orbitPhi = Math.max(-0.32, Math.min(0.72, orbitPhi - (e.clientY - lastPY) * 0.004));
      lastPX = e.clientX;
      lastPY = e.clientY;
    };
    const onPointerUp = () => {
      dragging = false;
      renderer.domElement.style.cursor = "grab";
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    scene.add(new THREE.AmbientLight(0x88aaff, 0.55));
    // Sky/ground fill light: cheap image-based-lighting substitute, gives the
    // metal a soft gradient instead of a flat shade.
    scene.add(new THREE.HemisphereLight(0x9ec7ff, 0x0b1a2a, 0.75));
    const dir = new THREE.DirectionalLight(0xffffff, 2.1);
    dir.position.set(3, 6, 4);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.near = 0.5;
    dir.shadow.camera.far = 40;
    dir.shadow.camera.left = -12;
    dir.shadow.camera.right = 12;
    dir.shadow.camera.top = 12;
    dir.shadow.camera.bottom = -12;
    dir.shadow.bias = -0.0008;
    dir.shadow.normalBias = 0.02;
    scene.add(dir);

    // Model-orientation overrides, in degrees: ?px=180&pz=90&ey=90
    // Lets a mis-oriented model be corrected from the browser, no rebuild.
    const _qs = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const tuneOn = _qs.has("tune");
    const _deg = (key, fallback) => {
      const raw = _qs.get(key);
      if (raw === null || raw === "") return fallback;
      const value = parseFloat(raw);
      return Number.isFinite(value) ? (value * Math.PI) / 180 : fallback;
    };
    const PLAYER_ROT = { x: _deg("px", 0), y: _deg("py", MODEL_YAW.player), z: _deg("pz", 0) };
    const ENEMY_YAW = Math.PI / 2;   // nose is +X, so +90 deg points it away from the camera (same as the player)
const ENEMY_ROT = { x: _deg("ex", 0), y: _deg("ey", ENEMY_YAW), z: _deg("ez", 0) };
    // Player aircraft. A procedural F-15EX is built immediately so the scene is
    // never empty; if `web/public/models/jet.glb` exists it replaces it on load.
    const jet = new THREE.Group();
    const proceduralChassis = buildF15EX();
    jet.add(proceduralChassis);
    jet.position.set(0, 0.35, 1.4);
    scene.add(jet);

    let jetMixer = null;
    const disposeTree = (root) => {
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose?.();
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        mats.forEach((m) => m.dispose?.());
      });
    };
    new GLTFLoader().load(
      "/models/jet.glb",
      (gltf) => {
        const model = gltf.scene;
        model.updateMatrixWorld(true);
        // Normalise: scale so the longest side is ~2.9 units (the old jet size),
        // then re-centre it on the group origin.
        const bounds = new THREE.Box3().setFromObject(model);
        const size = bounds.getSize(new THREE.Vector3());
        const scale = 2.9 / Math.max(size.x, size.y, size.z || 1);
        model.scale.setScalar(scale);
        model.updateMatrixWorld(true);
        const scaledBox = new THREE.Box3().setFromObject(model);
        const center = scaledBox.getCenter(new THREE.Vector3());
        model.position.sub(center);
        // This model's nose points along +X, so +90° turns it to -Z (away from the camera).
        model.rotation.set(PLAYER_ROT.x, PLAYER_ROT.y, PLAYER_ROT.z);
        model.traverse((child) => {
          if (!child.isMesh) return;
          child.castShadow = true;
          child.receiveShadow = true;
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m) => {
            if (!m) return;
            m.envMapIntensity = 1.15;
            m.needsUpdate = true;
          });
        });
        jet.remove(proceduralChassis);
        disposeTree(proceduralChassis);
        jet.userData.glows = [];
        jet.add(model);
        if (gltf.animations && gltf.animations.length) {
          jetMixer = new THREE.AnimationMixer(model);
          gltf.animations.forEach((clip) => jetMixer.clipAction(clip).play());
        }
      },
      undefined,
      // No model file: keep the procedural aircraft, no console noise.
      () => {}
    );

    // Muzzle flash at the nose (additive glow)
    const muzzle = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending })
    );
    muzzle.position.set(0, 0.02, -1.25);
    jet.add(muzzle);
    jet.userData.muzzle = muzzle;

    // 3D lock-on bracket (stationary, on the target) + aiming diamond (moves to overlap)
    const bracketTex = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const ctx = c.getContext("2d");
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      const m = 16, l = 34;
      ctx.beginPath();
      ctx.moveTo(m, m + l); ctx.lineTo(m, m); ctx.lineTo(m + l, m);
      ctx.moveTo(128 - m - l, m); ctx.lineTo(128 - m, m); ctx.lineTo(128 - m, m + l);
      ctx.moveTo(128 - m, 128 - m - l); ctx.lineTo(128 - m, 128 - m); ctx.lineTo(128 - m - l, 128 - m);
      ctx.moveTo(m + l, 128 - m); ctx.lineTo(m, 128 - m); ctx.lineTo(m, 128 - m - l);
      ctx.stroke();
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    })();
    const diamondTex = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const ctx = c.getContext("2d");
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(64, 10); ctx.lineTo(118, 64); ctx.lineTo(64, 118); ctx.lineTo(10, 64); ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(64, 64, 4, 0, Math.PI * 2); ctx.fill();
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    })();
    const lockReticle = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: bracketTex, color: 0x34d399, transparent: true, depthTest: false, opacity: 0 })
    );
    lockReticle.scale.set(0.5, 0.5, 1);
    lockReticle.visible = false;
    lockReticle.renderOrder = 5;
    scene.add(lockReticle);
    const aimReticle = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: diamondTex, color: 0x34d399, transparent: true, depthTest: false, opacity: 0 })
    );
    aimReticle.scale.set(0.5, 0.5, 1);
    aimReticle.visible = false;
    aimReticle.renderOrder = 6;
    scene.add(aimReticle);

    // aim animation state
    let aimActive = false;
    let aimT = 0;
    const aimDur = 0.34;
    let overlapped = false;
    const aimStart = new THREE.Vector3();
    const aimEnd = new THREE.Vector3();

    // Smooth banking / pitch state for the player jet
    const jetTarget = { roll: 0, pitch: -0.08, yaw: 0 };
    const jetState = { roll: 0, pitch: -0.08, yaw: 0 };
    let recoil = 0;
    let missileIndex = 0;
    let attackCount = 0;        // every third attack is the cobra manoeuvre
    const _pitchEuler = new THREE.Euler(0, 0, 0, "YXZ");
    let jetPosX = 0;  // current lateral position
    let jetVelX = 0;  // lateral velocity, integrated with a capped acceleration

    // Enemy Su-30 targets (procedural now, replaced by models/enemy.glb when present)
    const targets = [];
    const enemyModelSlots = [];
    for (let i = 0; i < TARGET_COUNT; i++) {
      const chassis = buildSu30();
      chassis.rotation.y = 0; // facing forward: nose points away from the player (-z)
      const g = new THREE.Group();
      g.add(chassis);
      enemyModelSlots.push({ group: g, chassis });
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: makeLabelTexture(String.fromCharCode(65 + i), "#ffd9a0"), transparent: true })
      );
      sprite.position.set(0, 1.0, 0);
      sprite.scale.set(0.9, 0.9, 0.9);
      g.add(sprite);
      g.position.set(TARGET_X[i], TARGET_Y[i], TARGET_Z);
      g.userData = { baseY: TARGET_Y[i], alive: true, spin: 0.25 + i * 0.04, bob: i * 0.7, posX: TARGET_X[i], label: sprite };
      targets.push(g);
      scene.add(g);
    }

    // Replace the procedural Su-30 with models/enemy.glb once it is available.
    // Each target gets its own clone (geometry/material are shared by reference).
    new GLTFLoader().load(
      "/models/enemy.glb",
      (gltf) => {
        const source = gltf.scene;
        source.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(source);
        const size = bounds.getSize(new THREE.Vector3());
        const scale = 2.7 / Math.max(size.x, size.y, size.z || 1);
        source.scale.setScalar(scale);
        source.updateMatrixWorld(true);
        const scaledBox = new THREE.Box3().setFromObject(source);
        const center = scaledBox.getCenter(new THREE.Vector3());
        source.position.sub(center);
        source.rotation.set(ENEMY_ROT.x, ENEMY_ROT.y, ENEMY_ROT.z);
        source.traverse((child) => {
          if (!child.isMesh) return;
          child.castShadow = true;
          child.receiveShadow = true;
        });
        enemyModelSlots.forEach((slot) => {
          const clone = source.clone(true);
          slot.group.remove(slot.chassis);
          disposeTree(slot.chassis);
          slot.group.add(clone);
          slot.model = clone;   // kept for the live orientation tuner
        });
      },
      undefined,
      () => {}
    );

    // Streaming starfield
    const starCount = 450;
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 46;
      starPos[i * 3 + 1] = (Math.random() - 0.5) * 24;
      starPos[i * 3 + 2] = -Math.random() * 46 - 2;
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xbbddff, size: 0.09, transparent: true, opacity: 0.85 }));
    scene.add(stars);

    // ------------------------------------------------------------------
    // Snow-capped ranges: cone meshes displaced by ridge noise, coloured per
    // vertex (rock gradient + snow above the snow line), two depth layers for
    // parallax, and fog so the far ridges fade into the haze instead of
    // looking like flat pyramids.
    // ------------------------------------------------------------------
    scene.fog = new THREE.Fog(0x9db6d3, 46, 130);
    const mountains = new THREE.Group();
    const peaks = [];

    const snowColor = new THREE.Color(0xf4f8fc);
    const rockLow = new THREE.Color(0x243349);
    const rockHigh = new THREE.Color(0x46596f);

    function makeMountainGeometry(baseRadius, height, seed) {
      const geo = new THREE.ConeGeometry(baseRadius, height, 18, 10);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const rand = (a, b = 0) => {
        const s = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453;
        return s - Math.floor(s);
      };
      const tmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const angle = Math.atan2(z, x);
        const t = (y + height / 2) / height; // 0 base .. 1 apex
        const radius = Math.hypot(x, z);
        if (radius > 1e-4) {
          // Sharp ridges near the top, broader gullies near the base.
          const ridge =
            0.76 +
            0.36 * rand(angle * 1.9 + 0.4) +
            0.16 * Math.sin(angle * 5 + seed) +
            0.10 * rand(angle * 7.3, t * 4);
          const jitter = (rand(angle * 3.1, t * 9) - 0.5) * height * 0.04;
          const k = ridge * (1 - 0.25 * t);
          pos.setX(i, x * k);
          pos.setZ(i, z * k);
          pos.setY(i, y + jitter * (1 - t));
        }
        const snowLine = 0.66 + 0.10 * rand(angle * 2.7);
        const flattness = 1 - Math.min(1, radius / (baseRadius + 0.001));
        const isSnow = t > snowLine && flattness > 0.18;
        if (isSnow) {
          tmp.copy(snowColor).offsetHSL(0, 0, (rand(i + 3) - 0.5) * 0.06);
        } else {
          tmp.copy(rockLow).lerp(rockHigh, Math.min(1, t * 1.3));
          tmp.offsetHSL(0, 0, (rand(i + 11) - 0.5) * 0.07);
        }
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;
      }
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      return geo;
    }

    const mountainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    });

    function addPeak(x, z, h, speed) {
      const baseRadius = 2.5 + h * 0.26;
      const mesh = new THREE.Mesh(makeMountainGeometry(baseRadius, h, x * 3.7 + z * 1.3), mountainMat);
      mesh.position.set(x, h / 2 - 9, z);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      mesh.receiveShadow = false;
      mountains.add(mesh);
      peaks.push({ mesh, radius: baseRadius * 0.78, speed, farH: h });
    }

    const sideX = () => (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 24);
    for (let i = 0; i < 16; i++) {
      const h = 10 + Math.random() * 11;
      addPeak(sideX(), -46 + (Math.random() - 0.5) * 9, h, 6);
    }
    for (let i = 0; i < 10; i++) {
      const h = 5.5 + Math.random() * 5;
      addPeak(sideX(), -34 + (Math.random() - 0.5) * 6, h, 9);
    }
    scene.add(mountains);

    // Speed streaks (motion lines)
    const streakCount = 140;
    const streakGeo = new THREE.BufferGeometry();
    const sPos = new Float32Array(streakCount * 6);
    const sVel = new Float32Array(streakCount);
    for (let i = 0; i < streakCount; i++) {
      const x = (Math.random() - 0.5) * 46;
      const y = (Math.random() - 0.5) * 22 + 1;
      const z = -Math.random() * 46 - 2;
      const len = 1.2 + Math.random() * 1.8;
      sPos[i * 6] = x;
      sPos[i * 6 + 1] = y;
      sPos[i * 6 + 2] = z;
      sPos[i * 6 + 3] = x;
      sPos[i * 6 + 4] = y;
      sPos[i * 6 + 5] = z - len;
      sVel[i] = 26 + Math.random() * 30;
    }
    streakGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
    const streaks = new THREE.LineSegments(
      streakGeo,
      new THREE.LineBasicMaterial({ color: 0xaad6ff, transparent: true, opacity: 0.55 })
    );
    scene.add(streaks);

    const projectiles = [];
    const explosions = [];
    let shakeAmt = 0;

    // --- shared VFX textures & scratch (built once, reused by every explosion & missile) ---
    function makeRadialTex(inner, outer, size = 64) {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      g.addColorStop(0, inner);
      g.addColorStop(1, outer);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    }
    function makeRingTex(size = 128) {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = size * 0.1;
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size * 0.36, 0, Math.PI * 2);
      ctx.stroke();
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    }
    const vfxGlowTex = makeRadialTex("rgba(255,255,255,1)", "rgba(255,255,255,0)");
    const vfxSmokeTex = makeRadialTex("rgba(220,226,232,1)", "rgba(220,226,232,0)");
    const vfxRingTex = makeRingTex();
    const _grav = new THREE.Vector3(0, -0.0009, 0);

    // ------------------------------------------------------------------
    // Rapier physics — real rigid bodies for explosion debris, loaded
    // lazily so the scene still works if the WASM cannot be fetched.
    // ------------------------------------------------------------------
    let RAPIER = null;
    let physWorld = null;
    const debris = [];
    const debrisGeo = new THREE.BoxGeometry(0.075, 0.075, 0.075);
    (async () => {
      try {
        const mod = await import("@dimforge/rapier3d-compat");
        RAPIER = mod.default ?? mod;
        await RAPIER.init();
        physWorld = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      } catch (err) {
        console.warn("[minigame] physics engine unavailable, visual effects only", err);
      }
    })();

    // One material per debris colour, created once. Allocating a material per
    // fragment forced a shader recompile on every explosion (visible stutter).
    const debrisMaterials = new Map();
    function debrisMaterial(color) {
      if (!debrisMaterials.has(color)) {
        debrisMaterials.set(
          color,
          new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.4 })
        );
      }
      return debrisMaterials.get(color);
    }

    function spawnDebris(pos, color) {
      if (!physWorld || !RAPIER) return;
      for (let i = 0; i < 6; i++) {
        const mesh = new THREE.Mesh(debrisGeo, debrisMaterial(color));
        mesh.castShadow = true;
        mesh.position.set(pos.x, pos.y, pos.z);
        scene.add(mesh);
        const body = physWorld.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(pos.x, pos.y, pos.z)
            .setLinearDamping(0.2)
            .setAngularDamping(0.35)
        );
        physWorld.createCollider(
          RAPIER.ColliderDesc.cuboid(0.037, 0.037, 0.037).setRestitution(0.45).setFriction(0.7),
          body
        );
        body.setLinvel(
          { x: (Math.random() - 0.5) * 6, y: 1.5 + Math.random() * 5, z: (Math.random() - 0.5) * 6 },
          true
        );
        body.setAngvel(
          { x: (Math.random() - 0.5) * 12, y: (Math.random() - 0.5) * 12, z: (Math.random() - 0.5) * 12 },
          true
        );
        debris.push({ mesh, body, life: 0, max: 2.4 });
      }
    }

    // Fixed timestep for the physics world (deterministic, stutter-free),
    // while visuals keep using the real frame delta.
    const FIXED_DT = 1 / 120;
    let physAcc = 0;
    function stepPhysics(frameDt) {
      if (!physWorld) return;
      physAcc = Math.min(physAcc + frameDt, 0.15);
      let steps = 0;
      while (physAcc >= FIXED_DT && steps < 6) {
        physWorld.step();
        physAcc -= FIXED_DT;
        steps += 1;
      }
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.life += frameDt;
        const t = d.body.translation();
        d.mesh.position.set(t.x, t.y, t.z);
        const q = d.body.rotation();
        d.mesh.quaternion.set(q.x, q.y, q.z, q.w);
        d.mesh.scale.setScalar(Math.max(0.05, 1 - d.life / d.max));
        if (d.life >= d.max || t.y < -14) {
          scene.remove(d.mesh);
          physWorld.removeRigidBody(d.body);
          debris.splice(i, 1);
        }
      }
    }

    function explode(pos, correct) {
      const exp = new THREE.Group();
      const flashColor = correct ? 0x66ff88 : 0xff5a3c;
      const sparkColor = correct ? 0xc8ffd8 : 0xffd06a;
      // bright white core flash (additive)
      const flash = new THREE.Mesh(
        new THREE.SphereGeometry(0.34, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
      );
      exp.add(flash);
      // large soft colored glow halo
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: vfxGlowTex, color: flashColor, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      glow.scale.setScalar(1.4);
      exp.add(glow);
      // shockwave ring (billboard sprite that expands & thins)
      const ring = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: vfxRingTex, color: 0xffffff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      ring.scale.setScalar(0.5);
      exp.add(ring);
      // hot sparks: fast, gravity, additive
      const pcount = 40;
      const pGeo = new THREE.BufferGeometry();
      const pPos = new Float32Array(pcount * 3);
      const pVel = [];
      for (let i = 0; i < pcount; i++) {
        pPos[i * 3] = pos.x;
        pPos[i * 3 + 1] = pos.y;
        pPos[i * 3 + 2] = pos.z;
        pVel.push(
          new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
            .normalize()
            .multiplyScalar(0.04 + Math.random() * 0.12)
        );
      }
      pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
      const pts = new THREE.Points(
        pGeo,
        new THREE.PointsMaterial({ color: sparkColor, size: 0.16, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      exp.add(pts);
      // smoke puffs: slow, drift up, fade late, textured
      const scount = 22;
      const sGeo = new THREE.BufferGeometry();
      const sPos = new Float32Array(scount * 3);
      const sVel = [];
      for (let i = 0; i < scount; i++) {
        sPos[i * 3] = pos.x + (Math.random() - 0.5) * 0.2;
        sPos[i * 3 + 1] = pos.y + (Math.random() - 0.5) * 0.2;
        sPos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.2;
        sVel.push(new THREE.Vector3((Math.random() - 0.5) * 0.03, 0.02 + Math.random() * 0.04, (Math.random() - 0.5) * 0.03));
      }
      sGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
      const smoke = new THREE.Points(
        sGeo,
        new THREE.PointsMaterial({ map: vfxSmokeTex, color: 0xb8c0c8, size: 0.5, transparent: true, opacity: 0.6, depthWrite: false })
      );
      exp.add(smoke);
      exp.userData = { flash, glow, ring, pts, pVel, smoke, sVel, life: 0, max: 0.95 };
      scene.add(exp);
      explosions.push(exp);
      spawnDebris(pos, flashColor);
    }

    // Shared, reusable missile resources — created once, never per shot
    const missileBodyGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8);
    const missileBodyMat = new THREE.MeshStandardMaterial({ color: 0xe8eef5, metalness: 0.4, roughness: 0.5 });
    const missileNoseGeo = new THREE.ConeGeometry(0.05, 0.16, 8);
    const missileNoseMat = new THREE.MeshStandardMaterial({ color: 0xc6403a, metalness: 0.3, roughness: 0.5 });
    const finGeo = new THREE.BoxGeometry(0.02, 0.12, 0.12);
    const finMat = new THREE.MeshStandardMaterial({ color: 0x9aa6b3, metalness: 0.3, roughness: 0.6 });
    const exhaustGeo = new THREE.SphereGeometry(0.07, 8, 8);
    const exhaustMat = new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending });
    const exhaustGlowMat = new THREE.SpriteMaterial({ map: vfxGlowTex, color: 0xffb060, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const trailMat = new THREE.LineBasicMaterial({ color: 0xffd49a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending });
    const launchFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending })
    );
    launchFlash.visible = false;
    scene.add(launchFlash);
    const sharedMissileResources = [
      missileBodyGeo, missileBodyMat, missileNoseGeo, missileNoseMat,
      finGeo, finMat, exhaustGeo, exhaustMat, exhaustGlowMat, trailMat, launchFlash.geometry, launchFlash.material,
      vfxGlowTex, vfxSmokeTex, vfxRingTex,
    ];
    // scratch vectors to avoid per-frame allocations
    const _dir = new THREE.Vector3();
    const _tangent = new THREE.Vector3();
    const _tangent2 = new THREE.Vector3();
    const _tmpV = new THREE.Vector3();
    const _tmpU = new THREE.Vector3();
    const _tmpW = new THREE.Vector3();
    const WORLD_UP = new THREE.Vector3(0, 1, 0);
    const ALT_UP = new THREE.Vector3(0, 0, 1);

    // Point an aircraft along `dir`. lookAt is unstable when the heading is
    // almost vertical (up vector parallel to the heading) - that produced the
    // unwanted 360-degree spin during a steep climb - so swap the reference
    // "up" axis in that case.
    const _aim = new THREE.Object3D();
    function orientAlong(obj, dir, roll = 0, dt = 1 / 60) {
      _tangent2.copy(dir);
      if (_tangent2.lengthSq() < 1e-8) return;
      _tangent2.normalize();
      // Reference "up" swaps near vertical headings, and a Bézier tangent can
      // flip 180 degrees at the very end. Solve both by aiming a helper object
      // and easing the real one toward it with a slerp instead of snapping.
      _aim.position.copy(obj.position);
      _aim.up.copy(Math.abs(_tangent2.y) > 0.96 ? ALT_UP : WORLD_UP);
      _lookAt.copy(obj.position).add(_tangent2);
      _aim.lookAt(_lookAt);
      if (roll) _aim.rotateZ(roll);
      obj.quaternion.slerp(_aim.quaternion, Math.min(1, 12 * dt));
    }
    const _lookAt = new THREE.Vector3();
    const _fwd = new THREE.Vector3(0, 0, -1);

    // Collision avoidance. Forward is -Z, so a peak is only dangerous while its
    // Z is NEGATIVE relative to the jet. Only the nearest such peak inside the
    // jet's lane is considered, which stops the jet from weaving for mountains
    // that are beside or behind it. Returns the safe X, or 0 when clear.
    function computeAvoid(px, py, pz) {
      let nearestDz = -Infinity;
      let safe = 0;
      for (let i = 0; i < peaks.length; i++) {
        const peak = peaks[i];
        const p = peak.mesh.position;
        const dz = p.z - pz;                  // < 0 = ahead of the jet
        if (dz > -1.2 || dz < -18) continue;  // ignore behind us and far away
        const dx = p.x - px;
        const adx = Math.abs(dx);
        // The visible rock near the flight level is much narrower than the base
        // radius, so use a slimmer collider; otherwise side mountains trigger
        // dodges for no reason.
        const clearance = peak.radius * 0.5 + 0.9;
        if (adx > clearance) continue;        // this lane is clear of the rock
        if (dz <= nearestDz) continue;        // a closer peak already decided
        nearestDz = dz;
        safe = p.x + (dx >= 0 ? -1 : 1) * (clearance + 0.9);
      }
      return safe;
    }

    function fireAt(i, correct) {
      const t = targets[i];
      if (!t || !t.userData.alive) return;
      lockReticle.visible = false;
      aimReticle.visible = false;
      aimActive = false;

      // The airframe holds steady — only a subtle glance toward the target
      const dx = t.position.x - jet.position.x;
      const dy = t.position.y - jet.position.y;
      jetTarget.yaw = Math.sign(dx) * Math.min(0.12, Math.abs(dx) * 0.04);
      jetTarget.pitch = -0.08 + Math.min(0.06, Math.abs(dy) * 0.05) * Math.sign(dy);

      // Muzzle flash at the nose
      muzzle.material.opacity = 1;
      muzzle.scale.setScalar(1.1);
      (jet.userData.glows || []).forEach((gl) => gl.scale.setScalar(1.5));

      // Launch a missile from a wing pylon (cycle through mounts)
      const mounts = jet.userData.missiles || [];
      const mount = mounts[missileIndex % Math.max(1, mounts.length)] || null;
      missileIndex++;
      const start = new THREE.Vector3();
      if (mount) mount.getWorldPosition(start);
      else { start.copy(jet.position); start.y += 0.1; start.z -= 1.0; }

      // Reusable ignition flash at the pylon (no per-shot allocation)
      launchFlash.position.copy(start);
      launchFlash.material.opacity = 1;
      launchFlash.scale.setScalar(0.6);
      launchFlash.visible = true;

      const end = t.position.clone();

      // Missile body reusing shared geometry + material (per-instance transform only)
      const missile = new THREE.Group();
      const mBody = new THREE.Mesh(missileBodyGeo, missileBodyMat);
      mBody.rotation.x = Math.PI / 2;
      missile.add(mBody);
      const mNose = new THREE.Mesh(missileNoseGeo, missileNoseMat);
      mNose.rotation.x = -Math.PI / 2;
      mNose.position.set(0, 0, -0.33);
      missile.add(mNose);
      for (const s of [-1, 1]) {
        const fin = new THREE.Mesh(finGeo, finMat);
        fin.position.set(s * 0.06, 0, 0.2);
        missile.add(fin);
      }
      const exhaust = new THREE.Mesh(exhaustGeo, exhaustMat);
      exhaust.position.set(0, 0, 0.28);
      exhaust.scale.setScalar(0.1); // dim during the drop phase
      missile.add(exhaust);
      missile.userData.exhaust = exhaust;
      // additive tail glow billboard
      const tailGlow = new THREE.Sprite(exhaustGlowMat);
      tailGlow.position.set(0, 0, 0.32);
      tailGlow.scale.setScalar(0.5);
      missile.add(tailGlow);
      missile.userData.tailGlow = tailGlow;

      // Release orientation matches the jet; it re-orients toward the target on ignition
      missile.position.copy(start);
      missile.quaternion.copy(jet.quaternion);
      scene.add(missile);

      const trailLen = 16;
      const trailPos = new Float32Array(trailLen * 3);
      for (let k = 0; k < trailLen; k++) {
        trailPos[k * 3] = start.x;
        trailPos[k * 3 + 1] = start.y;
        trailPos[k * 3 + 2] = start.z;
      }
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
      const trail = new THREE.Line(trailGeo, trailMat);
      trail.visible = false; // hidden until ignition
      scene.add(trail);

      projectiles.push({
        bullet: missile, trail, trailGeo, trailLen, end, correct, target: t, index: i,
        speed: 42 + Math.random() * 8,
        birth: clock.elapsedTime,
        dropDur: 0.14,
        ignited: false,
        dropDir: new THREE.Vector3(0, -0.6, 0.8).normalize(),
      });
    }

    function enemyFire(from) {
      const end = jet.position.clone();
      const missile = new THREE.Group();
      const mBody = new THREE.Mesh(missileBodyGeo, missileBodyMat);
      mBody.rotation.x = Math.PI / 2;
      missile.add(mBody);
      const mNose = new THREE.Mesh(missileNoseGeo, missileNoseMat);
      mNose.rotation.x = -Math.PI / 2;
      mNose.position.set(0, 0, -0.33);
      missile.add(mNose);
      for (const s of [-1, 1]) {
        const fin = new THREE.Mesh(finGeo, finMat);
        fin.position.set(s * 0.06, 0, 0.2);
        missile.add(fin);
      }
      const exhaust = new THREE.Mesh(exhaustGeo, exhaustMat);
      exhaust.position.set(0, 0, 0.28);
      missile.add(exhaust);
      missile.userData.exhaust = exhaust;
      const tailGlow = new THREE.Sprite(exhaustGlowMat);
      tailGlow.position.set(0, 0, 0.32);
      tailGlow.scale.setScalar(0.5);
      missile.add(tailGlow);
      missile.userData.tailGlow = tailGlow;
      _dir.copy(end).sub(from).normalize();
      missile.quaternion.setFromUnitVectors(_fwd, _dir);
      missile.position.copy(from);
      scene.add(missile);
      const trailLen = 14;
      const trailPos = new Float32Array(trailLen * 3);
      for (let k = 0; k < trailLen; k++) {
        trailPos[k * 3] = from.x;
        trailPos[k * 3 + 1] = from.y;
        trailPos[k * 3 + 2] = from.z;
      }
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
      const trail = new THREE.Line(trailGeo, trailMat);
      scene.add(trail);
      projectiles.push({
        bullet: missile, trail, trailGeo, trailLen, end, correct: false, target: null, index: -1,
        speed: 14 + Math.random() * 4, birth: clock.elapsedTime, ignited: true, dropDur: 0, dropDir: new THREE.Vector3(),
      });
    }

    function enemyAttack(i) {
      const t = targets[i];
      if (!t || !t.userData.alive) return;
      const start = t.position.clone();
      // Keep the firing position in FRONT of the camera (it orbits near z = 5.5),
      // otherwise the enemy flies straight through the lens.
      const behind = new THREE.Vector3(jet.position.x * 0.4, 1.3, 3.0);
      const base = new THREE.Vector3(TARGET_X[i], TARGET_Y[i], TARGET_Z);
      const side = Math.sign(start.x - jet.position.x) || 1;

      // ------------------------------------------------------------------
      // Attack manoeuvre library (real BFM vocabulary). Each entry is a cubic
      // Bézier: start -> entry point -> apex -> firing position behind the
      // player. `dur` = seconds, `energy` = easing exponent (higher bleeds
      // speed first), `roll` = how much bank/roll is applied during the pass.
      //   p1 = start + [side*x, y, z]      p2 = jet.x + side*x, height, z
      // ------------------------------------------------------------------
      const table = {
        "high-yoyo":   { p1: [0.4, 3.0, -1.4],  ap: [4.2, 3.2, -6.4], dur: 1.55, energy: 1.35, roll: 0.45 },
        "low-yoyo":    { p1: [0.8, -2.8, -2.4], ap: [3.2, -0.9, -5.0], dur: 1.35, energy: 0.92, roll: 0.45 },
        "immelmann":   { p1: [0.2, 3.4, -0.8],  ap: [-1.4, 2.6, -5.6], dur: 1.70, energy: 1.20, roll: 0.80 },
        "split-s":     { p1: [0.3, -2.4, -1.2], ap: [2.2, -1.2, -6.0], dur: 1.40, energy: 0.92, roll: -0.80 },
        "barrel-roll": { p1: [1.6, 1.8, -2.0],  ap: [3.4, 1.6, -5.4],  dur: 1.60, energy: 1.10, roll: 2.40 },
        "chandelle":   { p1: [2.6, 3.4, -1.0],  ap: [2.0, 3.0, -5.2],  dur: 1.75, energy: 1.30, roll: 0.80 },
        "slice":       { p1: [0.6, -1.8, -3.0], ap: [1.6, 1.8, -4.4],  dur: 1.30, energy: 0.85, roll: 0.40 },
        "zoom-climb":  { p1: [0.2, 3.8, -0.6],  ap: [2.4, 3.6, -6.2],  dur: 1.60, energy: 1.45, roll: 0.30 },
        "scissors":    { p1: [-2.4, 1.8, -1.8], ap: [-1.8, 1.2, -5.0], dur: 1.50, energy: 1.00, roll: -0.90 },
        "break-turn":  { p1: [3.2, 1.2, -1.4],  ap: [1.2, 0.8, -4.6],  dur: 1.45, energy: 1.15, roll: 0.70 },
        "lag-pursuit": { p1: [1.2, 0.6, -3.2],  ap: [2.8, 0.4, -4.2],  dur: 1.40, energy: 1.05, roll: 0.35 },
        "lead-snap":   { p1: [0.8, 1.4, -3.8],  ap: [1.4, 1.0, -3.2],  dur: 1.25, energy: 0.80, roll: 0.50 },
      };
      const ids = Object.keys(table);
      // Every third attack is the signature "cobra" (Pugachev) manoeuvre: a hard
      // nose-up pull that bleeds speed, points the aircraft back at the player,
      // fires, then recovers to level flight. Ported from the Unity
      // CobraAttackManeuver state machine.
      attackCount += 1;
      // Cobra is now the only attack pattern: the enemy never flies behind the
      // player. It flips its nose back at them, fires, then levels out and keeps
      // flying forward. (The Bézier table is kept for future patterns.)
      const maneuver = "cobra";
      if (maneuver === "cobra") {
        t.userData.attack = {
          phase: "cobra-pull",
          t0: clock.elapsedTime,
          maneuver,
          k: 0,              // 0..1 progress through the pull
          speed: 7.0,        // units/s along -Z while the nose is up
          fired: false,
          side,
          behindPos: behind,
          base,
          returnDur: 0.85,
        };
        cameraCue = {
          t0: clock.elapsedTime,
          dur: 2.8,
          pos: new THREE.Vector3(start.x + side * 3.2, start.y + 1.4, start.z + 5.0),
          look: start.clone(),
        };
        return;
      }
      const spec = table[maneuver];

      const p1 = start.clone().add(new THREE.Vector3(side * spec.p1[0], spec.p1[1], spec.p1[2]));
      const p2 = new THREE.Vector3(
        jet.position.x + side * spec.ap[0],
        Math.max(start.y, 1.2) + spec.ap[1],
        behind.z + spec.ap[2]
      );

      const returnCtrl = behind.clone().lerp(base, 0.5);
      returnCtrl.y += 4.2;   // extension: climb away before rejoining
      returnCtrl.x += 4.6;
      t.userData.attack = {
        phase: "run",
        t0: clock.elapsedTime,
        maneuver,
        runDur: spec.dur,
        energy: spec.energy,
        rollAmt: spec.roll,
        returnDur: 0.85,
        p0: start,
        p1,
        p2,
        p3: behind,
        side,
        behindPos: behind,
        base,
        returnCtrl,
      };
      // Cinematic rear close-up on the attacking enemy
      cameraCue = {
        t0: clock.elapsedTime,
        dur: 3,
        pos: new THREE.Vector3(behind.x + 2.2, behind.y + 1.6, behind.z + 3.6),
        look: behind.clone(),
      };
    }

    function reset() {
      cameraCue = null;
      projectiles.forEach((p) => {
        scene.remove(p.bullet);
        scene.remove(p.trail);
        p.trailGeo.dispose();
      });
      projectiles.length = 0;
      launchFlash.visible = false;
      launchFlash.material.opacity = 0;
      jetTarget.roll = 0;
      jetTarget.pitch = -0.08;
      jetTarget.yaw = 0;
      recoil = 0;
      muzzle.material.opacity = 0;
      lockReticle.visible = false;
      lockReticle.material.opacity = 0;
      lockReticle.material.color.setHex(0x34d399);
      lockReticle.scale.set(0.5, 0.5, 1);
      aimReticle.visible = false;
      aimReticle.material.opacity = 0;
      aimReticle.material.color.setHex(0x34d399);
      aimActive = false;
      overlapped = false;
      explosions.forEach((e) => scene.remove(e));
      explosions.length = 0;
      targets.forEach((t, idx) => {
        t.visible = true;
        t.userData.alive = true;
        t.userData.attack = null;
        t.userData.posX = TARGET_X[idx];
        t.position.set(TARGET_X[idx], TARGET_Y[idx], TARGET_Z);
      });
      jetPosX = 0;
    }

    function shake() {
      shakeAmt = 0.45;
    }

    function resetView() {
      orbitTheta = 0;
      orbitPhi = 0.08;
      cameraCue = null;
    }

    function lockOn(i) {
      const t = targets[i];
      if (!t) return;
      lockReticle.userData = { target: t };
      lockReticle.visible = true;
      lockReticle.material.opacity = 0;
      lockReticle.material.color.setHex(0x34d399);
      lockReticle.scale.set(0.5, 0.5, 1);
      aimStart.set(jet.position.x, jet.position.y, jet.position.z - 0.6);
      aimEnd.copy(t.position);
      aimReticle.position.copy(aimStart);
      aimReticle.visible = true;
      aimReticle.material.opacity = 0;
      aimReticle.material.color.setHex(0x34d399);
      aimReticle.scale.set(0.5, 0.5, 1);
      aimActive = true;
      aimT = 0;
      overlapped = false;
    }

    apiRef.current = { fireAt, reset, shake, lockOn, enemyAttack, resetView };

    // Shadow flags: only opaque meshes cast/receive, so additive glows and
    // sparks do not cast solid black shapes.
    scene.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const opaque = mats.every((m) => m && !m.transparent && (m.opacity ?? 1) >= 0.99);
      if (opaque) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    // ---------------------------------------------------------------- debug
    // Open /minigame?debug=1 to get a live overlay: fps, draw calls, the
    // attacking manoeuvre, and how close each enemy gets to the camera.
    const debugOn = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("debug");
    let debugEl = null;
    const debugErrors = [];
    if (debugOn) {
      debugEl = document.createElement("pre");
      debugEl.style.cssText =
        "position:absolute;left:8px;bottom:8px;z-index:40;margin:0;padding:10px 12px;" +
        "font:14px/1.5 ui-monospace,Menlo,Consolas,monospace;color:#cfefff;background:rgba(2,8,16,.92);" +
        "border:1px solid rgba(120,220,255,.5);border-radius:8px;pointer-events:none;white-space:pre";
      mount.appendChild(debugEl);
      window.addEventListener("error", (e) => {
        debugErrors.push(String(e.message || "error").slice(0, 120));
        if (debugErrors.length > 3) debugErrors.shift();
      });
      // Press S to copy the debug text to the clipboard, ready to paste back here.
      window.addEventListener("keydown", (e) => {
        if (e.key.toLowerCase() !== "s" || !debugEl) return;
        const text = debugEl.textContent;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).catch(() => {});
        }
        debugEl.style.borderColor = "#ffe08a";
        setTimeout(() => { debugEl.style.borderColor = "rgba(120,220,255,.5)"; }, 500);
      });
    }
    // Live orientation tuner (debug only): 1/2 yaw, 3/4 pitch, 5/6 roll.
    // Press keys until the enemy aircraft looks right, then read the numbers off
    // the overlay — those become the shipped defaults.
    let debugRot = null;
    if (debugOn) {
      const rot = { x: ENEMY_ROT.x, y: ENEMY_ROT.y, z: ENEMY_ROT.z };
      debugRot = rot;
      const applyRot = () => {
        enemyModelSlots.forEach((slot) => {
          if (slot.model) slot.model.rotation.set(rot.x, rot.y, rot.z);
        });
      };
      const onKey = (e) => {
        const step = Math.PI / 12; // 15 degrees
        if (e.key === "1") rot.y -= step;
        else if (e.key === "2") rot.y += step;
        else if (e.key === "3") rot.x -= step;
        else if (e.key === "4") rot.x += step;
        else if (e.key === "5") rot.z -= step;
        else if (e.key === "6") rot.z += step;
        else return;
        applyRot();
      };
      window.addEventListener("keydown", onKey);
    }
    let dbgFrames = 0;
    let dbgTime = 0;
    let dbgFps = 0;

    const clock = new THREE.Clock();
    // Dynamic resolution: start at the monitor's real pixel ratio (crisp on 4K),
    // then step down one level at a time only if the frame rate cannot hold.
    const DPR_STEPS = [Math.min(window.devicePixelRatio || 1, 2), 1.75, 1.5, 1.25, 1];
    let dprIndex = 0;
    renderer.setPixelRatio(DPR_STEPS[0]);
    const perf = { frames: 0, time: 0, good: 0 };
    function qualityTick(dt) {
      perf.frames += 1;
      perf.time += dt;
      if (perf.frames < 90) return;
      const fps = perf.frames / perf.time;
      perf.frames = 0;
      perf.time = 0;

      if (fps < 50 && dprIndex < DPR_STEPS.length - 1) {
        // too slow: render fewer pixels
        dprIndex += 1;
        renderer.setPixelRatio(DPR_STEPS[dprIndex]);
        composer?.setSize(width, height);
        bloomPass?.setSize(width, height);
        perf.good = 0;
      } else if (fps > 58 && dprIndex > 0) {
        // headroom again: creep back up, but only after three solid windows so
        // it cannot oscillate between two levels
        perf.good += 1;
        if (perf.good >= 3) {
          dprIndex -= 1;
          renderer.setPixelRatio(DPR_STEPS[dprIndex]);
          composer?.setSize(width, height);
          bloomPass?.setSize(width, height);
          perf.good = 0;
        }
      } else {
        perf.good = 0;
      }
    }

    function animate() {
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.elapsedTime;
      if (jetMixer) jetMixer.update(dt);

      // Smoothly ease the jet toward the target bank, then relax back to neutral
      const ease = 1 - Math.pow(0.0015, dt);
      jetState.roll += (jetTarget.roll - jetState.roll) * ease;
      jetState.pitch += (jetTarget.pitch - jetState.pitch) * ease;
      jetState.yaw += (jetTarget.yaw - jetState.yaw) * ease;
      jetTarget.roll += (0 - jetTarget.roll) * (1 - Math.pow(0.2, dt));
      jetTarget.pitch += (-0.08 - jetTarget.pitch) * (1 - Math.pow(0.2, dt));
      jetTarget.yaw += (0 - jetTarget.yaw) * (1 - Math.pow(0.2, dt));

      // Recoil pushes the jet back, then settles
      recoil *= Math.pow(0.02, dt);

      // Lateral dodge with capped acceleration: the jet eases into and out of the
      // turn (no snapping), yet the top speed is high enough to clear the rock.
      const safeX = computeAvoid(0, 0.35, jet.position.z);
      const laneX = safeX !== 0 ? THREE.MathUtils.clamp(safeX, -6, 6) : 0;
      const desiredVel = THREE.MathUtils.clamp((laneX - jetPosX) * 7, -LANE.maxSpeed, LANE.maxSpeed);
      const accelStep = LANE.accel * dt;
      jetVelX += THREE.MathUtils.clamp(desiredVel - jetVelX, -accelStep, accelStep);
      jetPosX = THREE.MathUtils.clamp(jetPosX + jetVelX * dt, -8.5, 8.5);
      if (Math.abs(laneX - jetPosX) < 0.02 && Math.abs(jetVelX) < 0.05) jetVelX = 0;
      jet.position.x = jetPosX;
      jet.position.y = 0.35 + Math.sin(t * 1.5) * 0.05;
      jet.position.z = 1.4 + recoil;
      jet.rotation.z = jetState.roll + Math.sin(t * 0.8) * 0.03 + jetPosX * 0.06 + jetVelX * 0.02;
      jet.rotation.x = jetState.pitch + Math.sin(t * 1.2) * 0.015;
      jet.rotation.y = jetState.yaw;
      (jet.userData.glows || []).forEach((gl) => gl.scale.setScalar(1 + Math.sin(t * 18) * 0.2));

      // Fade the muzzle flash
      muzzle.material.opacity = Math.max(0, muzzle.material.opacity - dt * 7);
      muzzle.scale.setScalar(1.1 + (1 - muzzle.material.opacity) * 0.6);

      // Fade the reusable launch flash
      if (launchFlash.visible) {
        launchFlash.material.opacity = Math.max(0, launchFlash.material.opacity - dt * 6);
        launchFlash.scale.setScalar(0.6 + (1 - launchFlash.material.opacity) * 1.4);
        if (launchFlash.material.opacity <= 0) launchFlash.visible = false;
      }

      // Lock-on bracket: stationary on the target (fade in only)
      if (lockReticle.visible) {
        const tg = lockReticle.userData.target;
        if (tg && tg.userData.alive) lockReticle.position.copy(tg.position);
        lockReticle.material.opacity = Math.min(1, lockReticle.material.opacity + dt * 8);
      }
      // Aiming diamond: moves from the player to overlap the lock bracket, then both turn red
      if (aimActive) {
        aimT += dt / aimDur;
        const k = Math.min(1, aimT);
        const e = 1 - Math.pow(1 - k, 2);
        aimReticle.position.lerpVectors(aimStart, aimEnd, e);
        aimReticle.material.opacity = Math.min(1, aimReticle.material.opacity + dt * 8);
        if (k >= 1 && !overlapped) {
          overlapped = true;
          lockReticle.material.color.setHex(0xff3030);
          aimReticle.material.color.setHex(0xff3030);
        }
      }

      const sp = starGeo.attributes.position.array;
      for (let i = 0; i < starCount; i++) {
        sp[i * 3 + 2] += dt * 22;
        if (sp[i * 3 + 2] > 8) sp[i * 3 + 2] -= 48;
      }
      starGeo.attributes.position.needsUpdate = true;

      peaks.forEach((p) => {
        const nz = p.mesh.position.z + dt * p.speed;
        if (nz > -6) {
          const nx = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 24);
          const h = p.farH;
          p.mesh.position.set(nx, h / 2 - 9, -52 - Math.random() * 8);
          p.mesh.rotation.y = Math.random() * Math.PI * 2;
        } else {
          p.mesh.position.z = nz;
        }
      });

      const stp = streakGeo.attributes.position.array;
      for (let i = 0; i < streakCount; i++) {
        const nz = stp[i * 6 + 2] + dt * sVel[i];
        const nl = stp[i * 6 + 5] - stp[i * 6 + 2];
        stp[i * 6 + 2] = nz;
        stp[i * 6 + 5] = nz + nl;
        if (nz > 9) {
          const x = (Math.random() - 0.5) * 46;
          const y = (Math.random() - 0.5) * 22 + 1;
          const z = -46 - Math.random() * 6;
          const len = 1.2 + Math.random() * 1.8;
          stp[i * 6] = x;
          stp[i * 6 + 1] = y;
          stp[i * 6 + 2] = z;
          stp[i * 6 + 3] = x;
          stp[i * 6 + 4] = y;
          stp[i * 6 + 5] = z - len;
          sVel[i] = 26 + Math.random() * 30;
        }
      }
      streakGeo.attributes.position.needsUpdate = true;

      targets.forEach((tg, i) => {
        if (!tg.userData.alive) return;
        const atk = tg.userData.attack;
        if (atk && atk.phase) {
          // Enemy attack run: climb → accelerate → C-turn → fire from behind → return
          const a = t - atk.t0;
          if (atk.phase === "cobra-pull") {
            // Nose (group -Z) sweeps from straight ahead, up over the top, to
            // the player: forward (-Z) -> straight up -> player. Belly is shown
            // at the top via a roll that peaks mid-pull. Eased over COBRA.pullDur.
            atk.k = Math.min(1, atk.k + dt / COBRA.pullDur);
            const kk = atk.k * atk.k * (3 - 2 * atk.k);
            const toPlayer = _tmpV.copy(jet.position).sub(tg.position);
            let aimDir;
            if (kk < 0.5) {
              aimDir = _tmpW.set(0, 0, -1).lerp(_tmpU.set(0, 1, 0), kk * 2).normalize();
            } else {
              aimDir = _tmpU.set(0, 1, 0).lerp(toPlayer, (kk - 0.5) * 2).normalize();
            }
            orientAlong(tg, aimDir, -atk.side * Math.sin(kk * Math.PI), dt);
            atk.speed = Math.max(1.6, atk.speed - 1.6 * dt);
            tg.position.z -= atk.speed * 0.3 * dt;
            if (atk.k >= 1) { atk.phase = "cobra-aim"; atk.t0 = t; }
          } else if (atk.phase === "cobra-aim") {
            // Lock the nose onto the player and fire.
            const toPlayer = _tmpV.copy(jet.position).sub(tg.position);
            orientAlong(tg, toPlayer, 0, dt);
            tg.position.z -= atk.speed * 0.2 * dt;
            if (!atk.fired && a > 0.35) {
              atk.fired = true;
              enemyFire(tg.position);
              atk.t0 = t;
            }
            if (atk.fired && a > COBRA.aimHold) { atk.phase = "cobra-recover"; atk.t0 = t; }
          } else if (atk.phase === "cobra-recover") {
            // Swing the nose back to straight ahead and resume normal flight.
            orientAlong(tg, _tmpW.set(0, 0, -1), 0, dt);
            atk.k = Math.max(0, atk.k - dt / COBRA.recoverDur);
            atk.speed = Math.min(7.0, atk.speed + 1.6 * dt);
            tg.position.z -= atk.speed * 0.3 * dt;
            if (atk.k <= 0.001) {
              atk.phase = null;
            }
          } else if (atk.phase === "run") {
            const k = Math.min(1, a / atk.runDur);
            // Energy profile: a high yo-yo bleeds speed on the climb and
            // accelerates through the dive; a low yo-yo builds speed first and
            // spends it on the pull-up behind the target.
            const u = Math.pow(k, atk.energy);
            const iu = 1 - u;
            const p0 = atk.p0, p1 = atk.p1, p2 = atk.p2, p3 = atk.p3;
            tg.position.set(
              iu * iu * iu * p0.x + 3 * iu * iu * u * p1.x + 3 * iu * u * u * p2.x + u * u * u * p3.x,
              iu * iu * iu * p0.y + 3 * iu * iu * u * p1.y + 3 * iu * u * u * p2.y + u * u * u * p3.y,
              iu * iu * iu * p0.z + 3 * iu * iu * u * p1.z + 3 * iu * u * u * p2.z + u * u * u * p3.z
            );
            // Tangent of the curve = flight direction, so the nose leads the turn.
            _tangent.set(
              3 * iu * iu * (p1.x - p0.x) + 6 * iu * u * (p2.x - p1.x) + 3 * u * u * (p3.x - p2.x),
              3 * iu * iu * (p1.y - p0.y) + 6 * iu * u * (p2.y - p1.y) + 3 * u * u * (p3.y - p2.y),
              3 * iu * iu * (p1.z - p0.z) + 6 * iu * u * (p2.z - p1.z) + 3 * u * u * (p3.z - p2.z)
            );
            orientAlong(tg, _tangent, -atk.rollAmt * atk.side * Math.sin(Math.PI * k), dt);
            if (k >= 1) { atk.phase = "fire"; atk.t0 = t; enemyFire(tg.position); }
          } else if (atk.phase === "fire") {
            tg.position.copy(atk.behindPos);
            _tangent.copy(jet.position).sub(tg.position);
            orientAlong(tg, _tangent, -0.18 * atk.side, dt);
            if (a > 0.45) { atk.phase = "return"; atk.t0 = t; atk.startPos = tg.position.clone(); }
          } else if (atk.phase === "return") {
            const k = Math.min(1, a / atk.returnDur);
            const e = k * k * (3 - 2 * k); // smoothstep — smoother in/out
            const u = 1 - e;
            const s = atk.startPos, c = atk.returnCtrl, b = atk.base;
            tg.position.set(
              u * u * s.x + 2 * u * e * c.x + e * e * b.x,
              u * u * s.y + 2 * u * e * c.y + e * e * b.y,
              u * u * s.z + 2 * u * e * c.z + e * e * b.z
            );
            // Fly the return leg nose-first too, otherwise the jet slides home
            // backwards with the nose still pointing at the player.
            _tangent.set(
              2 * u * (c.x - s.x) + 2 * e * (b.x - c.x),
              2 * u * (c.y - s.y) + 2 * e * (b.y - c.y),
              2 * u * (c.z - s.z) + 2 * e * (b.z - c.z)
            );
            orientAlong(tg, _tangent, 0.3 * atk.side * Math.sin(Math.PI * k), dt);
            if (k >= 1) {
              tg.position.copy(atk.base);
              tg.userData.posX = atk.base.x;
              tg.rotation.set(0, 0, 0); // neutral heading: nose points away from the player (-Z)
              atk.phase = null;
            }
          }
        } else {
          const safeTargetX = computeAvoid(TARGET_X[i], tg.userData.baseY, TARGET_Z);
          const tx = safeTargetX !== 0
            ? THREE.MathUtils.clamp(safeTargetX, TARGET_X[i] - 2.4, TARGET_X[i] + 2.4)
            : TARGET_X[i];
          tg.userData.posX += (tx - tg.userData.posX) * (1 - Math.pow(0.02, dt));
          tg.position.x = tg.userData.posX;
          tg.position.y = tg.userData.baseY + Math.sin(t * 1.4 + tg.userData.bob) * 0.22;
          // Rebuild the idle heading from scratch instead of patching Euler
          // angles: after an attack the quaternion still points at the player,
          // which made the enemy sit facing the camera. Re-aiming a helper at
          // -Z every frame guarantees the nose stays pointed away from us.
          _aim.position.copy(tg.position);
          _aim.up.copy(WORLD_UP);
          _lookAt.set(tg.position.x, tg.position.y, tg.position.z - 1);
          _aim.lookAt(_lookAt);
          _aim.rotateY(Math.sin(t * 0.5 + i) * 0.08);
          _aim.rotateZ(Math.sin(t * 0.6 + i) * 0.08 + (tg.userData.posX - TARGET_X[i]) * 0.14);
          tg.quaternion.copy(_aim.quaternion);
        }
        // Keep the A/B/C/D tag readable: shrink it as the camera gets close, so a
        // passing enemy cannot fill the screen with one giant letter.
        if (tg.userData.label) {
          const camDist = tg.position.distanceTo(camera.position);
          tg.userData.label.scale.setScalar(THREE.MathUtils.clamp(camDist * 0.075, 0.18, 0.9));
        }
      });

      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        const age = t - p.birth;
        // --- drop phase: missile falls away from the pylon before ignition ---
        if (!p.ignited) {
          if (age < p.dropDur) {
            p.bullet.position.addScaledVector(p.dropDir, 2.4 * dt);
            if (p.bullet.userData.exhaust) p.bullet.userData.exhaust.scale.setScalar(0.1 + (age / p.dropDur) * 0.3);
            continue;
          }
          // ignition: exhaust flares, trail ignites, re-orient toward target
          p.ignited = true;
          if (p.bullet.userData.exhaust) p.bullet.userData.exhaust.scale.setScalar(1);
          p.trail.visible = true;
        }
        // --- cruise / homing phase ---
        _dir.copy(p.end).sub(p.bullet.position);
        const dist = _dir.length();
        if (dist < 0.45) {
          explode(p.end, p.correct);
          if (p.correct && p.target) {
            p.target.visible = false;
            p.target.userData.alive = false;
          } else {
            shake();
          }
          scene.remove(p.bullet);
          scene.remove(p.trail);
          p.trailGeo.dispose();
          projectiles.splice(i, 1);
        } else {
          _dir.normalize();
          p.bullet.position.addScaledVector(_dir, Math.max(0.4, p.speed * dt));
          p.bullet.quaternion.setFromUnitVectors(_fwd, _dir);
          if (p.bullet.userData.exhaust) p.bullet.userData.exhaust.scale.setScalar(1 + Math.sin(t * 40) * 0.35);
          if (p.bullet.userData.tailGlow) p.bullet.userData.tailGlow.scale.setScalar(0.5 + Math.sin(t * 40) * 0.18);
          // Update the trail: shift older points, push current
          const arr = p.trail.geometry.attributes.position.array;
          for (let k = p.trailLen - 1; k > 0; k--) {
            arr[k * 3] = arr[(k - 1) * 3];
            arr[k * 3 + 1] = arr[(k - 1) * 3 + 1];
            arr[k * 3 + 2] = arr[(k - 1) * 3 + 2];
          }
          arr[0] = p.bullet.position.x;
          arr[1] = p.bullet.position.y;
          arr[2] = p.bullet.position.z;
          p.trail.geometry.attributes.position.needsUpdate = true;
        }
      }

      for (let i = explosions.length - 1; i >= 0; i--) {
        const e = explosions[i];
        const u = e.userData;
        u.life += dt;
        const k = u.life / u.max;
        // core flash: quick bright pop then fast fade
        u.flash.scale.setScalar(1 + k * 3.4);
        u.flash.material.opacity = Math.max(0, 0.95 * Math.pow(1 - k, 1.6));
        // soft glow halo: swells then fades
        u.glow.scale.setScalar(1.4 + k * 4.5);
        u.glow.material.opacity = Math.max(0, 0.9 * (1 - k));
        // shockwave ring: expands fast, thins out
        u.ring.scale.setScalar(0.5 + k * 6.5);
        u.ring.material.opacity = Math.max(0, 0.85 * Math.pow(1 - k, 1.4));
        // sparks: fly out + gravity + fade
        const pp = u.pts.geometry.attributes.position.array;
        u.pVel.forEach((v, j) => {
          v.add(_grav);
          pp[j * 3] += v.x;
          pp[j * 3 + 1] += v.y;
          pp[j * 3 + 2] += v.z;
        });
        u.pts.geometry.attributes.position.needsUpdate = true;
        u.pts.material.opacity = Math.max(0, 1 - k * 1.15);
        // smoke: drift up, expand, fade late
        const sp = u.smoke.geometry.attributes.position.array;
        u.sVel.forEach((v, j) => {
          sp[j * 3] += v.x;
          sp[j * 3 + 1] += v.y;
          sp[j * 3 + 2] += v.z;
        });
        u.smoke.geometry.attributes.position.needsUpdate = true;
        u.smoke.material.opacity = Math.max(0, 0.55 * (1 - k));
        u.smoke.scale.setScalar(1 + k * 1.6);
        if (u.life >= u.max) {
          scene.remove(e);
          explosions.splice(i, 1);
        }
      }

      // Free orbit camera + cinematic cue on enemy attack + shake
      const ox = orbitR * Math.cos(orbitPhi) * Math.sin(orbitTheta);
      const oy = orbitR * Math.sin(orbitPhi);
      const oz = orbitR * Math.cos(orbitPhi) * Math.cos(orbitTheta);
      let desX = ox;
      let desY = orbitCenter.y + oy;
      let desZ = orbitCenter.z + oz;
      let lookX = orbitCenter.x;
      let lookY = orbitCenter.y;
      let lookZ = orbitCenter.z;
      if (cameraCue) {
        const a = t - cameraCue.t0;
        const k = Math.min(1, a / cameraCue.dur);
        let blend;
        if (k < 0.3) blend = k / 0.3;
        else if (k > 0.75) blend = Math.max(0, (1 - k) / 0.25);
        else blend = 1;
        desX = desX * (1 - blend) + cameraCue.pos.x * blend;
        desY = desY * (1 - blend) + cameraCue.pos.y * blend;
        desZ = desZ * (1 - blend) + cameraCue.pos.z * blend;
        lookX = lookX * (1 - blend) + cameraCue.look.x * blend;
        lookY = lookY * (1 - blend) + cameraCue.look.y * blend;
        lookZ = lookZ * (1 - blend) + cameraCue.look.z * blend;
        if (k >= 1) cameraCue = null;
      }
      const swayX = Math.sin(t * 0.5) * 0.05;
      const swayY = Math.sin(t * 0.72) * 0.04;
      let sx = 0;
      let sy = 0;
      if (shakeAmt > 0.01) {
        sx = (Math.random() - 0.5) * shakeAmt;
        sy = (Math.random() - 0.5) * shakeAmt;
        shakeAmt *= Math.pow(0.02, dt);
      } else {
        shakeAmt = 0;
      }
      // Damped follow: exponential smoothing that is frame-rate independent.
      const camDamp = 1 - Math.pow(0.0009, dt);
      _camTarget.set(desX + swayX + sx, desY + swayY + sy, desZ);
      _camLookAt.set(lookX, lookY, lookZ);
      if (!camInit) {
        camPosSmooth.copy(_camTarget);
        camLookSmooth.copy(_camLookAt);
        camInit = true;
      }
      camPosSmooth.lerp(_camTarget, camDamp);
      camLookSmooth.lerp(_camLookAt, camDamp);
      camera.position.copy(camPosSmooth);
      camera.lookAt(camLookSmooth);

      if (debugOn && debugEl) {
        dbgFrames += 1;
        dbgTime += dt;
        if (dbgTime >= 0.5) {
          dbgFps = Math.round(dbgFrames / dbgTime);
          dbgFrames = 0;
          dbgTime = 0;
          let closest = Infinity;
          let closestName = "-";
          targets.forEach((tg, idx) => {
            const d = tg.position.distanceTo(camera.position);
            if (d < closest) { closest = d; closestName = String.fromCharCode(65 + idx); }
          });
          const attacker = targets.find((tg) => tg.userData.attack)?.userData.attack;
          debugEl.textContent = [
            `fps        ${dbgFps}`,
            `calls/tris ${renderer.info.render.calls} / ${renderer.info.render.triangles}`,
            `pixelRatio ${renderer.getPixelRatio().toFixed(2)}`,
            `bloom      ${bloomPass?.enabled ?? false}   shadows ${renderer.shadowMap.enabled}`,
            `nearest    ${closestName} @ ${closest.toFixed(1)}u`,
            `manoeuvre  ${attacker ? attacker.maneuver + " / " + attacker.phase : "-"}`,
            `lane       ${jetPosX.toFixed(2)} (vel ${jetVelX.toFixed(1)})`,
            debugRot
              ? `enemyrot   x=${Math.round(THREE.MathUtils.radToDeg(debugRot.x))} y=${Math.round(THREE.MathUtils.radToDeg(debugRot.y))} z=${Math.round(THREE.MathUtils.radToDeg(debugRot.z))}  (1/2 yaw 3/4 pitch 5/6 roll)`
              : "",
            debugErrors.length ? `errors     ${debugErrors.join(" | ")}` : "errors     none",
          ].join("\n");
        }
      }

      stepPhysics(dt);
      if (composer) composer.render();
      else renderer.render(scene, camera);
      qualityTick(dt);
    }
    // setAnimationLoop is tied to the display refresh (vsync), which keeps the
    // motion smooth on 120 Hz screens and pauses cleanly when the tab is hidden.
    renderer.setAnimationLoop(animate);

    const ro = new ResizeObserver(() => {
      width = mount.clientWidth;
      height = mount.clientHeight;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      composer?.setSize(width, height);
      bloomPass?.setSize(width, height);
    });
    ro.observe(mount);

    return () => {
      renderer.setAnimationLoop(null);
      debugEl?.remove();
      ro.disconnect();
      debris.forEach((d) => {
        scene.remove(d.mesh);
        d.mesh.material.dispose();
      });
      debris.length = 0;
      physWorld?.free?.();
      physWorld = null;
      composer?.dispose?.();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.dispose();
      if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose?.();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
      sharedMissileResources.forEach((r) => r.dispose?.());
    };
  }, []);

  return <div ref={mountRef} className="absolute inset-0 h-full w-full" />;
});

export default Game3DScene;