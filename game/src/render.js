// LUMEN DEEP — Three.js 2.5D rendering (vendored three.module.min.js).
// The simulation lives in table units (x 0..100, y 0..180, y down); this
// module only maps it onto meshes. Camera tilts ~50 deg down the table.
// Lit vs unlit states are always visually different: lamps, targets and
// bumpers change colour AND brightness when lit.

import * as THREE from 'three';
import { TABLE, WALLS, BUMPERS, TARGETS, ROLLOVERS, SPINNER, FLIPPERS, RAMP_MOUTHS } from './table.js';
import { RAMP_SPLINES, sampleSpline } from './ramps.js';

const S = 0.09; // table unit -> world unit
const toWorldX = (x) => (x - TABLE.width / 2) * S;
const toWorldZ = (y) => (y - TABLE.height / 2) * S;
const BALL_WORLD_R = TABLE.ballRadius * S;

function makeLetterTexture(letter, lit, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fillStyle = lit ? color : 'rgba(10, 26, 46, 0.92)';
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = lit ? '#ffffff' : color;
  g.stroke();
  g.fillStyle = lit ? '#04121f' : color;
  g.font = 'bold 68px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, 64, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.background = null; // the page's deep-sea gradient shows around the table

  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 100);
  const camBase = new THREE.Vector3(0, 13.0, 11.6);
  const camLook = new THREE.Vector3(0, 0, 1.6);
  camera.position.copy(camBase);
  camera.lookAt(camLook);

  // ---- lights ----
  scene.add(new THREE.HemisphereLight(0x8fb8ff, 0x0a1420, 0.7));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(4, 12, 6);
  scene.add(key);

  // ---- table ----
  const tableTop = new THREE.Mesh(
    new THREE.BoxGeometry(TABLE.width * S + 0.5, 0.3, TABLE.height * S + 0.5),
    new THREE.MeshStandardMaterial({ color: 0x0a1a2e, roughness: 0.35, metalness: 0.25 }),
  );
  tableTop.position.y = -0.15;
  scene.add(tableTop);

  // A faint abyss glow ring under the table edge.
  const glowRing = new THREE.Mesh(
    new THREE.BoxGeometry(TABLE.width * S + 0.9, 0.06, TABLE.height * S + 0.9),
    new THREE.MeshBasicMaterial({ color: 0x0a2a44 }),
  );
  glowRing.position.y = -0.32;
  scene.add(glowRing);

  // ---- rails: one glowing bar per wall segment ----
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x0e2a3a, emissive: 0x18c8ff, emissiveIntensity: 1.5, roughness: 0.4, metalness: 0.1,
  });
  for (const wall of WALLS) {
    const dx = wall.x2 - wall.x1;
    const dy = wall.y2 - wall.y1;
    const len = Math.hypot(dx, dy) * S;
    if (len < 0.05) continue;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.14), railMat);
    bar.position.set(toWorldX((wall.x1 + wall.x2) / 2), 0.11, toWorldZ((wall.y1 + wall.y2) / 2));
    bar.rotation.y = -Math.atan2(dy, dx);
    scene.add(bar);
  }

  // ---- bumpers: glowing jellyfish domes with a point light each ----
  const bumperMeshes = {};
  for (const bumper of BUMPERS) {
    const group = new THREE.Group();
    group.position.set(toWorldX(bumper.x), 0, toWorldZ(bumper.y));
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(bumper.r * S, bumper.r * S * 1.05, 0.22, 28),
      new THREE.MeshStandardMaterial({ color: 0x2a0f3d, roughness: 0.4, metalness: 0.2 }),
    );
    base.position.y = 0.11;
    group.add(base);
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0xff4fd8, emissive: 0xff4fd8, emissiveIntensity: 0.7,
      transparent: true, opacity: 0.6, roughness: 0.15, metalness: 0,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(bumper.r * S, 28, 18, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
    dome.position.y = 0.2;
    group.add(dome);
    const light = new THREE.PointLight(0xff4fd8, 0.4, 4.5, 1.8);
    light.position.y = 0.7;
    group.add(light);
    scene.add(group);
    bumperMeshes[bumper.id] = { group, domeMat, light };
  }

  // ---- targets: standing letter plates (D-E-E-P) ----
  const targetMeshes = {};
  for (const target of TARGETS) {
    const litTex = makeLetterTexture(target.letter, true, '#39ff88');
    const unlitTex = makeLetterTexture(target.letter, false, '#ffb347');
    const mat = new THREE.MeshBasicMaterial({ map: unlitTex, transparent: true, side: THREE.DoubleSide });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), mat);
    plate.position.set(toWorldX(target.x), 0.32, toWorldZ(target.y));
    plate.rotation.x = -0.35; // lean back slightly toward the camera
    scene.add(plate);
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.3, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x123043, roughness: 0.5 }),
    );
    post.position.set(toWorldX(target.x), 0.05, toWorldZ(target.y) + 0.06);
    scene.add(post);
    targetMeshes[target.id] = { mat, litTex, unlitTex, lit: false };
  }

  // ---- rollover lane lamps (L-U-M): flat glowing discs on the table ----
  const rolloverMeshes = {};
  for (const roll of ROLLOVERS) {
    const litTex = makeLetterTexture(roll.letter, true, '#ffe14d');
    const unlitTex = makeLetterTexture(roll.letter, false, '#3d6a8a');
    const mat = new THREE.MeshBasicMaterial({ map: unlitTex, transparent: true });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(roll.r * S, 28), mat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(toWorldX(roll.x), 0.02, toWorldZ(roll.y));
    scene.add(disc);
    rolloverMeshes[roll.id] = { mat, litTex, unlitTex, lit: false };
  }

  // ---- spinner: a rotating bar in a mid lane ----
  const spinnerGroup = new THREE.Group();
  spinnerGroup.position.set(toWorldX(SPINNER.x), 0.25, toWorldZ(SPINNER.y));
  const spinnerBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.72, 0.08, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xffb347, emissiveIntensity: 0.9, roughness: 0.3 }),
  );
  spinnerGroup.add(spinnerBar);
  const spinnerPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 0.5, 10),
    new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.4, metalness: 0.8 }),
  );
  spinnerPost.position.y = -0.1;
  spinnerGroup.add(spinnerPost);
  scene.add(spinnerGroup);

  // ---- ramps: raised translucent tubes along the splines ----
  const rampMeshes = {};
  for (const mouth of RAMP_MOUTHS) {
    const spline = RAMP_SPLINES[mouth.id];
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const p = sampleSpline(spline.points, t);
      pts.push(new THREE.Vector3(toWorldX(p.x), 0.25 + Math.sin(t * Math.PI) * 1.45, toWorldZ(p.y)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0x0e4a66, emissive: 0x1fb6d9, emissiveIntensity: 0.55,
      transparent: true, opacity: 0.85, roughness: 0.25, metalness: 0.1, side: THREE.DoubleSide,
    });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.26, 10, false), tubeMat);
    scene.add(tube);
    // Mouth arch: a glowing half-torus marking where the ball enters.
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0x2ee6ff });
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 8, 20, Math.PI), mouthMat);
    arch.position.set(toWorldX(mouth.x), 0.25, toWorldZ(mouth.y));
    arch.rotation.x = 0;
    arch.rotation.z = 0;
    scene.add(arch);
    rampMeshes[mouth.id] = { tubeMat, baseIntensity: 0.55 };
  }

  // ---- slingshot triangles (visual bodies for the kick faces) ----
  const slingMat = new THREE.MeshStandardMaterial({
    color: 0x14324a, emissive: 0x2ee6ff, emissiveIntensity: 0.35, roughness: 0.4,
  });
  const slingDefs = [
    { x1: 28, y1: 122, x2: 40, y2: 138, x3: 42, y3: 122 },
    { x1: 64, y1: 122, x2: 52, y2: 138, x3: 50, y3: 122 },
  ];
  for (const s of slingDefs) {
    const shape = new THREE.Shape();
    shape.moveTo(toWorldX(s.x1), -toWorldZ(s.y1));
    shape.lineTo(toWorldX(s.x2), -toWorldZ(s.y2));
    shape.lineTo(toWorldX(s.x3), -toWorldZ(s.y3));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, slingMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0;
    scene.add(mesh);
  }

  // ---- plunger: a small glowing rod in the lane ----
  const plungerMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 0.5, 12),
    new THREE.MeshStandardMaterial({ color: 0xdddddd, emissive: 0x66eaff, emissiveIntensity: 0.6, metalness: 0.7, roughness: 0.3 }),
  );
  plungerMesh.rotation.x = Math.PI / 2;
  scene.add(plungerMesh);

  // ---- ball: a pearl of light, with its own light and a fading trail ----
  const ballMesh = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_WORLD_R, 24, 16),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x9ff3ff, emissiveIntensity: 2.0, roughness: 0.15, metalness: 0 }),
  );
  scene.add(ballMesh);
  const ballLight = new THREE.PointLight(0x66eaff, 1.8, 3.5, 1.8);
  scene.add(ballLight);
  const trailPool = [];
  for (let i = 0; i < 12; i++) {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_WORLD_R * (0.7 - i * 0.045), 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x66eaff, transparent: true, opacity: 0.5 - i * 0.04 }),
    );
    dot.visible = false;
    scene.add(dot);
    trailPool.push(dot);
  }
  const trail = [];

  // ---- marine snow: slow-drifting glowing motes ----
  const snowCount = 260;
  const snowPos = new Float32Array(snowCount * 3);
  const snowSeed = [];
  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (Math.random() - 0.5) * 11;
    snowPos[i * 3 + 1] = Math.random() * 6;
    snowPos[i * 3 + 2] = (Math.random() - 0.5) * 18;
    snowSeed.push(Math.random() * 10);
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
    color: 0x9fd8ff, size: 0.07, transparent: true, opacity: 0.55, sizeAttenuation: true,
  }));
  scene.add(snow);

  // ---- drain: a dark glowing mouth at the bottom centre ----
  const drain = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000 }),
  );
  drain.rotation.x = -Math.PI / 2;
  drain.position.set(0, 0.015, toWorldZ(174));
  scene.add(drain);
  const drainRing = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.68, 24),
    new THREE.MeshBasicMaterial({ color: 0xff4d6a, side: THREE.DoubleSide }),
  );
  drainRing.rotation.x = -Math.PI / 2;
  drainRing.position.set(0, 0.02, toWorldZ(174));
  scene.add(drainRing);

  let trauma = 0;
  let shakeT = 0;

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  function addTrauma(amount) {
    trauma = Math.min(1, trauma + amount);
  }

  // Sync every mesh from the game state, then draw. dt is real frame time.
  function update(game, dt) {
    // Flippers.
    for (const flipper of game.flippers) {
      const pivot = flipper.def.side === 'left' ? 'left' : 'right';
      const group = flipperGroups[pivot];
      group.rotation.y = -flipper.angle;
    }

    // Balls: first active ball drives the hero mesh + light + trail.
    const activeBalls = game.balls.filter((b) => b.active);
    if (activeBalls.length > 0) {
      const b0 = activeBalls[0];
      const h = (b0.height || 0) * S;
      ballMesh.visible = true;
      ballMesh.position.set(toWorldX(b0.x), BALL_WORLD_R + h, toWorldZ(b0.y));
      ballLight.position.set(toWorldX(b0.x), 0.8 + h, toWorldZ(b0.y));
      ballLight.visible = true;
      trail.unshift({ x: b0.x, y: b0.y, h });
      if (trail.length > 12) trail.pop();
      trail.forEach((p, i) => {
        const dot = trailPool[i];
        dot.visible = i > 0;
        dot.position.set(toWorldX(p.x), BALL_WORLD_R + p.h * S, toWorldZ(p.y));
      });
    } else {
      ballMesh.visible = false;
      ballLight.visible = false;
      trail.length = 0;
      trailPool.forEach((d) => { d.visible = false; });
    }
    // Extra balls (multiball) get their own small meshes from the pool.
    extraBallMeshes.forEach((mesh, i) => {
      const b = activeBalls[i + 1];
      if (b) {
        const h = (b.height || 0) * S;
        mesh.visible = true;
        mesh.position.set(toWorldX(b.x), BALL_WORLD_R + h, toWorldZ(b.y));
      } else {
        mesh.visible = false;
      }
    });

    // Plunger rod follows the charge.
    const charge = game.plungerCharge || 0;
    plungerMesh.position.set(toWorldX(92), 0.12, toWorldZ(166 + charge * 4));

    // Bumper flash: bright for 0.25 s after a hit, then settles.
    for (const bumper of BUMPERS) {
      const m = bumperMeshes[bumper.id];
      const flash = game.bumperFlash[bumper.id] ?? -10;
      const age = game.time - flash;
      const lit = age < 0.25 ? 1 - age / 0.25 : 0;
      m.domeMat.emissiveIntensity = 0.7 + lit * 2.2;
      m.light.intensity = 0.4 + lit * 3.2;
    }

    // Targets and rollovers swap textures on lit change.
    for (const target of TARGETS) {
      const m = targetMeshes[target.id];
      const key = { 'target-d': 'D', 'target-e1': 'E1', 'target-e2': 'E2', 'target-p': 'P' }[target.id];
      const lit = !!game.lit.targets[key];
      if (lit !== m.lit) {
        m.lit = lit;
        m.mat.map = lit ? m.litTex : m.unlitTex;
        m.mat.needsUpdate = true;
      }
    }
    for (const roll of ROLLOVERS) {
      const m = rolloverMeshes[roll.id];
      const key = { 'roll-l': 'L', 'roll-u': 'U', 'roll-m': 'M' }[roll.id];
      const lit = !!game.lit.rollovers[key];
      if (lit !== m.lit) {
        m.lit = lit;
        m.mat.map = lit ? m.litTex : m.unlitTex;
        m.mat.needsUpdate = true;
      }
    }

    // Spinner spins with its velocity.
    spinnerGroup.rotation.y = game.spinnerAngle || 0;

    // Ramp flash on a ramp exit.
    for (const mouth of RAMP_MOUTHS) {
      const m = rampMeshes[mouth.id];
      const flash = game.rampFlash[mouth.id] ?? -10;
      const age = game.time - flash;
      m.tubeMat.emissiveIntensity = m.baseIntensity + (age < 0.4 ? (1 - age / 0.4) * 1.6 : 0);
    }

    // Marine snow drifts down and wraps.
    const pos = snowGeo.attributes.position;
    for (let i = 0; i < snowCount; i++) {
      let y = pos.getY(i) - dt * (0.12 + (snowSeed[i] % 1) * 0.1);
      if (y < 0) y = 6;
      pos.setY(i, y);
      pos.setX(i, pos.getX(i) + Math.sin(game.time * 0.3 + snowSeed[i]) * dt * 0.05);
    }
    pos.needsUpdate = true;

    // Camera trauma shake (visual only): summed sines, decays in real time.
    trauma = Math.max(0, trauma - dt * 1.4);
    shakeT += dt * 30;
    const shake = trauma * trauma;
    camera.position.set(
      camBase.x + Math.sin(shakeT * 1.7) * 0.12 * shake,
      camBase.y + Math.sin(shakeT * 2.3) * 0.1 * shake,
      camBase.z,
    );
    camera.lookAt(camLook);

    renderer.render(scene, camera);
  }

  // Flipper pivot groups (built after update references them — hoisted below).
  const flipperGroups = {};
  for (const def of FLIPPERS) {
    const group = new THREE.Group();
    group.position.set(toWorldX(def.pivotX), 0.16, toWorldZ(def.pivotY));
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(def.length * S, 0.16, 0.36),
      new THREE.MeshStandardMaterial({ color: 0x1a3a5a, emissive: 0x2ee6ff, emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.3 }),
    );
    mesh.position.x = (def.length * S) / 2;
    group.add(mesh);
    const tipCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.16, 16),
      mesh.material,
    );
    tipCap.position.x = def.length * S;
    group.add(tipCap);
    scene.add(group);
    flipperGroups[def.side] = group;
  }

  // Spare ball meshes for multiball balls 2 and 3.
  const extraBallMeshes = [];
  for (let i = 0; i < 2; i++) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_WORLD_R, 24, 16),
      ballMesh.material,
    );
    mesh.visible = false;
    scene.add(mesh);
    extraBallMeshes.push(mesh);
  }

  return { renderer, scene, camera, update, resize, addTrauma };
}
