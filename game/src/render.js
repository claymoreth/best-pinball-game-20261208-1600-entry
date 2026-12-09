// NEON ABYSS — render.js
// Three.js 2.5D renderer. The physics table is 2D (x right, y DOWN); this
// module maps it onto a 3D scene: the table lies in the XY plane, walls and
// bumpers are extruded, ramps are elevated tubes, the camera looks down the
// table at a shallow tilt so the relief reads. Meshes are a VIEW only — all
// state lives in the physics world and the game, and is copied onto meshes
// each frame (threejs-scene-setup pattern 5).
// Palette: midnight navy, electric cyan / turquoise, violet / magenta energy,
// warm gold for jackpots. No external assets: every texture is drawn on a
// canvas at runtime.

import * as THREE from 'three';

const W2X = (x) => x - 240;
const W2Y = (y) => 410 - y;

const CYAN = 0x00ffee;
const TURQUOISE = 0x19c8ff;
const MAGENTA = 0xff2fd6;
const VIOLET = 0x8b5cf6;
const GOLD = 0xffc94d;
const NAVY = 0x050816;

// ---------------------------------------------------------------- textures

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

function glowTexture() {
  return canvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
}

function tableTexture() {
  // Canvas maps 1:1 to table units (512x880 canvas, table 480x820).
  return canvasTexture(512, 880, (g) => {
    g.fillStyle = '#070d1f';
    g.fillRect(0, 0, 512, 880);
    // Faint cyan grid.
    g.strokeStyle = 'rgba(0,255,238,0.075)';
    g.lineWidth = 1;
    for (let x = 0; x <= 512; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 880); g.stroke(); }
    for (let y = 0; y <= 880; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
    // Warm gold glow at the flipper end, so the bottom of the table is not
    // a dead navy slab (Stage 2). Own variable: this runs before `let grad`
    // below, so it must not reuse that name.
    const gradGold = g.createRadialGradient(256, 800, 10, 256, 800, 200);
    gradGold.addColorStop(0, 'rgba(255,201,77,0.10)');
    gradGold.addColorStop(1, 'rgba(255,201,77,0)');
    g.fillStyle = gradGold;
    g.fillRect(40, 600, 432, 280);
    // Reactor glow at table (240,430) -> canvas (256,461).
    let grad = g.createRadialGradient(256, 461, 10, 256, 461, 190);
    grad.addColorStop(0, 'rgba(255,47,214,0.20)');
    grad.addColorStop(1, 'rgba(255,47,214,0)');
    g.fillStyle = grad;
    g.fillRect(60, 265, 392, 392);
    // Top glow.
    grad = g.createRadialGradient(256, 60, 10, 256, 60, 220);
    grad.addColorStop(0, 'rgba(25,200,255,0.14)');
    grad.addColorStop(1, 'rgba(25,200,255,0)');
    g.fillStyle = grad;
    g.fillRect(20, 0, 472, 300);
    // Vignette.
    grad = g.createRadialGradient(256, 440, 240, 256, 440, 520);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 880);
  });
}

function textTexture(text, color, font = 'bold 44px Consolas, monospace', back = false) {
  return canvasTexture(256, 96, (g) => {
    g.clearRect(0, 0, 256, 96);
    // Stage 2: optional dark backing so score popups stay readable over any
    // background (bright reactor, white ball glow, busy table).
    if (back) {
      g.fillStyle = 'rgba(2,6,16,0.72)';
      const r = 14, x = 8, y = 14, w = 240, h = 68;
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
      g.fill();
    }
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = color;
    g.shadowBlur = 18;
    g.fillStyle = color;
    g.fillText(text, 128, 50);
    g.shadowBlur = 0;
    g.fillStyle = '#ffffff';
    g.fillText(text, 128, 50);
  });
}

// ------------------------------------------------------------------ module

export function createRenderer(container, world) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(NAVY);

  const camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 1, 4000);
  // Stage 2: camera pulled closer so the portrait table dominates the
  // landscape frame (Stage 1: z=1230 left wide empty gutters each side).
  // Tuned so the whole table stays in frame with a small margin: z=1180
  // cropped the table's bottom edge off-screen.
  const camBase = new THREE.Vector3(0, -260, 1220);
  const camLook = new THREE.Vector3(0, 0, 0);
  camera.position.copy(camBase);
  camera.lookAt(camLook);

  // ---- lights ----
  scene.add(new THREE.AmbientLight(0x8899ff, 0.55));
  const dir = new THREE.DirectionalLight(0xffffff, 0.85);
  dir.position.set(200, -300, 600);
  scene.add(dir);
  const pCyan = new THREE.PointLight(CYAN, 900, 1600, 1.6);
  pCyan.position.set(-320, 320, 260);
  scene.add(pCyan);
  const pMag = new THREE.PointLight(MAGENTA, 700, 1600, 1.6);
  pMag.position.set(320, -320, 260);
  scene.add(pMag);
  const reactorLight = new THREE.PointLight(MAGENTA, 1400, 700, 1.7);
  reactorLight.position.set(W2X(240), W2Y(430), 90);
  scene.add(reactorLight);

  const glowTex = glowTexture();

  // ---- backdrop: radial gradient plane far behind the table ----
  const bgTex = canvasTexture(1024, 1024, (g) => {
    const grad = g.createRadialGradient(512, 512, 40, 512, 512, 520);
    grad.addColorStop(0, '#0a1230');
    grad.addColorStop(0.55, '#050816');
    grad.addColorStop(1, '#01020a');
    g.fillStyle = grad;
    g.fillRect(0, 0, 1024, 1024);
  });
  const bg = new THREE.Mesh(
    new THREE.PlaneGeometry(2600, 1500),
    new THREE.MeshBasicMaterial({ map: bgTex }),
  );
  bg.position.set(0, 0, -120);
  scene.add(bg);

  // ---- ambient dust + stars ----
  function makePoints(n, spread, zMin, zMax, color, size, opacity) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * spread.x;
      pos[i * 3 + 1] = (Math.random() - 0.5) * spread.y;
      pos[i * 3 + 2] = zMin + Math.random() * (zMax - zMin);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color, size, transparent: true, opacity,
      map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    scene.add(pts);
    return pts;
  }
  const dust = makePoints(380, { x: 1900, y: 1100 }, -60, 120, 0x66ffee, 3.5, 0.35);
  const stars = makePoints(260, { x: 2200, y: 1500 }, -110, -100, 0xaaccff, 2.5, 0.7);

  // ---- table base ----
  const tableGroup = new THREE.Group();
  scene.add(tableGroup);
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(480, 820, 24),
    new THREE.MeshStandardMaterial({ map: tableTexture(), roughness: 0.55, metalness: 0.35 }),
  );
  base.position.set(0, 0, -12);
  tableGroup.add(base);
  // Outer rim glow around the table edge.
  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(492, 832, 6),
    new THREE.MeshBasicMaterial({ color: 0x0a2a33 }),
  );
  rim.position.set(0, 0, -16);
  tableGroup.add(rim);

  // ---- helpers ----
  const std = (color, opts = {}) => new THREE.MeshStandardMaterial({
    color, roughness: 0.45, metalness: 0.4, ...opts,
  });
  const neon = (color) => new THREE.MeshBasicMaterial({ color });

  // ---- flanking energy conduits (Stage 2): the portrait table leaves wide
  // gutters in a landscape frame. Two glowing rails + soft side glows fill
  // them with meaningful cabinet art instead of flat navy.
  // (Placed here, after the std/neon helpers, so the materials exist.)
  const conduitPulses = [];
  for (const side of [-1, 1]) {
    const rail = new THREE.Group();
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(8, 824, 10),
      std(0x101c33, { roughness: 0.35, metalness: 0.6 }),
    );
    post.position.z = 0;
    rail.add(post);
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 824, 2),
      neon(side < 0 ? CYAN : MAGENTA),
    );
    strip.position.z = 6;
    rail.add(strip);
    rail.position.set(side * 272, 0, 0);
    scene.add(rail);
    for (let k = 0; k < 3; k++) {
      const pulse = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: side < 0 ? CYAN : MAGENTA, transparent: true,
        opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      pulse.scale.set(46, 46, 1);
      pulse.position.set(side * 272, 0, 12);
      scene.add(pulse);
      conduitPulses.push({ spr: pulse, side, phase: k / 3, speed: 0.24 + k * 0.03 });
    }
  }
  for (const side of [-1, 1]) {
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: side < 0 ? CYAN : MAGENTA, transparent: true,
      opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.scale.set(560, 560, 1);
    glow.position.set(side * 430, 0, -40);
    scene.add(glow);
  }

  // ---- ambient energy motes: slow-rising sparks in the gutters ----
  const MOTES_N = 70;
  const motesGeo = new THREE.BufferGeometry();
  const motesPos = new Float32Array(MOTES_N * 3);
  const motesVel = new Float32Array(MOTES_N);
  for (let i = 0; i < MOTES_N; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    motesPos[i * 3] = side * (300 + Math.random() * 420);
    motesPos[i * 3 + 1] = (Math.random() - 0.5) * 900;
    motesPos[i * 3 + 2] = 20 + Math.random() * 70;
    motesVel[i] = 10 + Math.random() * 22;
  }
  motesGeo.setAttribute('position', new THREE.BufferAttribute(motesPos, 3));
  const motes = new THREE.Points(motesGeo, new THREE.PointsMaterial({
    color: 0x8fe8ff, size: 4, map: glowTex, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  motes.frustumCulled = false;
  scene.add(motes);

  // ---- landscape-only cabinet side walls (Final Landscape Audit) ----
  // In a 16:9 landscape frame the 480x820 table is height-bound at ~30%
  // of the frame width (measured: 379 px / 1280 at 1280x720) — no camera
  // move can widen it without cropping the table or colliding with the
  // top HUD, so the gutters are made intentional instead of empty: two
  // cabinet side walls with neon inner trim + travelling pulses, and a
  // gradient tint plane per side that spans from the conduits to the
  // frame edge (sized in resize() from the visible half-width, so any
  // landscape aspect is covered). The whole group is hidden in portrait,
  // so the Stage 3 portrait screenshots are byte-for-byte the same
  // composition. No physics, no HUD, no camera change.
  const sideWalls = new THREE.Group();
  scene.add(sideWalls);
  const wallPulses = [];
  for (const side of [-1, 1]) {
    // Slim second rail (same visual language as the Stage 2 conduits at
    // +/-272): a thin dark post + bright neon strip + travelling pulses.
    // A solid 90-wide wall box was tried first and rendered as an opaque
    // black monolith (MeshStandardMaterial metalness + no env map) — rails
    // read as cabinet trim instead of black bars.
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(8, 824, 10),
      std(0x101c33, { roughness: 0.35, metalness: 0.6 }),
    );
    rail.position.set(side * 380, 0, 0);
    sideWalls.add(rail);
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 824, 2),
      neon(side < 0 ? CYAN : MAGENTA),
    );
    strip.position.set(side * 380, 0, 6);
    sideWalls.add(strip);
    const wglow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: side < 0 ? CYAN : MAGENTA, transparent: true,
      opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    wglow.scale.set(320, 320, 1);
    wglow.position.set(side * 380, 0, -30);
    sideWalls.add(wglow);
    for (let k = 0; k < 2; k++) {
      const pulse = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: side < 0 ? CYAN : MAGENTA, transparent: true,
        opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      pulse.scale.set(40, 40, 1);
      pulse.position.set(side * 380, 0, 10);
      sideWalls.add(pulse);
      wallPulses.push({ spr: pulse, phase: k / 2, speed: 0.2 + k * 0.04 });
    }
  }
  // Gradient tint planes: opaque dark blue at the table side, fading to
  // transparent at the frame edge. Left texture: transparent -> solid
  // (u=0 outer, u=1 near table); right texture mirrored.
  const gutterTexL = canvasTexture(256, 16, (g) => {
    const grad = g.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0, 'rgba(2,4,12,0)');
    grad.addColorStop(1, 'rgba(13,32,54,0.95)');
    g.fillStyle = grad; g.fillRect(0, 0, 256, 16);
  });
  const gutterTexR = canvasTexture(256, 16, (g) => {
    const grad = g.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0, 'rgba(13,32,54,0.95)');
    grad.addColorStop(1, 'rgba(2,4,12,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 256, 16);
  });
  const gutterPlanes = [];
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1000),
      new THREE.MeshBasicMaterial({
        map: side < 0 ? gutterTexL : gutterTexR, transparent: true, depthWrite: false,
      }),
    );
    p.position.set(side * 400, 0, -40);
    p.frustumCulled = false;
    sideWalls.add(p);
    gutterPlanes.push(p);
  }

  function wallMesh(ax, ay, bx, by, height = 26) {
    const dx = bx - ax, dy = by - ay;
    const length = Math.hypot(dx, dy);
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(length, 9, height), std(0x16233f, { roughness: 0.35, metalness: 0.6 }));
    body.position.z = height / 2;
    g.add(body);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(length, 2.4, 2), neon(CYAN));
    strip.position.z = height + 1;
    g.add(strip);
    g.position.set(W2X((ax + bx) / 2), W2Y((ay + by) / 2), 0);
    g.rotation.z = Math.atan2(-(by - ay), bx - ax);
    return g;
  }

  // ---- walls / targets / slings from the physics world ----
  const bumperMeshes = new Map();
  const targetMeshes = new Map();
  for (const seg of world.segments) {
    if (seg.kind === 'wall') {
      tableGroup.add(wallMesh(seg.ax, seg.ay, seg.bx, seg.by));
    } else if (seg.kind === 'target') {
      const dx = seg.bx - seg.ax, dy = seg.by - seg.ay;
      const length = Math.hypot(dx, dy);
      const g = new THREE.Group();
      const face = new THREE.Mesh(
        new THREE.BoxGeometry(6, length, 22),
        std(0x3a0f2e, { emissive: MAGENTA, emissiveIntensity: 0.55 }),
      );
      face.position.z = 11;
      g.add(face);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(2, length, 2), neon(0xff7ae2));
      cap.position.set(-4, 0, 22);
      g.add(cap);
      g.position.set(W2X((seg.ax + seg.bx) / 2), W2Y((seg.ay + seg.by) / 2), 0);
      g.rotation.z = Math.atan2(-(seg.by - seg.ay), seg.bx - seg.ax) + Math.PI / 2;
      tableGroup.add(g);
      targetMeshes.set(seg.id, face);
    } else if (seg.kind === 'sling') {
      const dx = seg.bx - seg.ax, dy = seg.by - seg.ay;
      const length = Math.hypot(dx, dy);
      const g = new THREE.Group();
      const face = new THREE.Mesh(
        new THREE.BoxGeometry(length, 12, 24),
        std(0x2a0a33, { emissive: VIOLET, emissiveIntensity: 0.7 }),
      );
      face.position.z = 12;
      g.add(face);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(length, 2.4, 2), neon(MAGENTA));
      strip.position.z = 25;
      g.add(strip);
      g.position.set(W2X((seg.ax + seg.bx) / 2), W2Y((seg.ay + seg.by) / 2), 0);
      g.rotation.z = Math.atan2(-(seg.by - seg.ay), seg.bx - seg.ax);
      tableGroup.add(g);
    }
  }

  // ---- bumpers ----
  for (const c of world.circles) {
    if (c.kind !== 'bumper') continue;
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(c.r, c.r + 2, 24, 28),
      std(0x101c33, { roughness: 0.3, metalness: 0.55 }),
    );
    body.rotation.x = Math.PI / 2;
    body.position.z = 12;
    g.add(body);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(c.r, 3.2, 10, 40),
      neon(CYAN),
    );
    ring.position.z = 25;
    g.add(ring);
    const cap = new THREE.Mesh(
      new THREE.CircleGeometry(c.r - 6, 28),
      new THREE.MeshBasicMaterial({ color: VIOLET, transparent: true, opacity: 0.9 }),
    );
    cap.position.z = 25.5;
    g.add(cap);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: CYAN, transparent: true, opacity: 0.35,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.set(110, 110, 1);
    halo.position.z = 10;
    g.add(halo);
    g.position.set(W2X(c.x), W2Y(c.y), 0);
    tableGroup.add(g);
    bumperMeshes.set(c.id, { group: g, ring, cap, halo, flash: 0 });
  }

  // ---- reactor: ring + plasma core + charge arc ----
  const reactor = world.circles.find((c) => c.kind === 'reactor');
  const reactorGroup = new THREE.Group();
  reactorGroup.position.set(W2X(reactor.x), W2Y(reactor.y), 0);
  const reactorRing = new THREE.Mesh(
    new THREE.TorusGeometry(reactor.r, 6, 12, 64),
    std(0x1a2438, { roughness: 0.3, metalness: 0.75, emissive: MAGENTA, emissiveIntensity: 0.35 }),
  );
  reactorRing.position.z = 12;
  reactorGroup.add(reactorRing);
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(33, 28, 20),
    new THREE.MeshBasicMaterial({ color: 0xff7ae2 }),
  );
  core.position.z = 18;
  core.scale.z = 0.55;
  reactorGroup.add(core);
  const coreHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: MAGENTA, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  coreHalo.scale.set(190, 190, 1);
  coreHalo.position.z = 20;
  reactorGroup.add(coreHalo);
  let chargeArc = null;
  const setChargeArc = (frac, overdrive) => {
    if (chargeArc) {
      reactorGroup.remove(chargeArc);
      chargeArc.geometry.dispose();
      chargeArc.material.dispose();
    }
    if (frac <= 0.01) { chargeArc = null; return; }
    const geo = new THREE.TorusGeometry(reactor.r + 9, 3, 8, 64, frac * Math.PI * 2);
    chargeArc = new THREE.Mesh(geo, neon(overdrive ? GOLD : 0x7dffce));
    chargeArc.position.z = 14;
    chargeArc.rotation.z = Math.PI / 2;
    reactorGroup.add(chargeArc);
  };
  setChargeArc(0, false);
  tableGroup.add(reactorGroup);

  // ---- energy pathways (Stage 3): the mid-table between the bumper row
  // and the reactor reads as empty dark space. Three flat conduits carry
  // energy from the bumpers down to the reactor ring — a focal path that
  // points the eye at the reactor. Visual only: drawn on the table surface
  // (z≈3, below the ball at z=11), no physics, no collision, nothing the
  // ball can hit. Each path ends exactly at the reactor ring edge
  // (radius 52 from the reactor centre) and starts at a bumper's rim.
  const pathways = [];
  const PATH_DEFS = [
    { pts: [[150, 318], [182, 352], [198, 372], [208, 388]], color: CYAN },
    { pts: [[330, 318], [298, 352], [282, 372], [272, 388]], color: MAGENTA },
    { pts: [[240, 218], [240, 270], [240, 322], [240, 374]], color: TURQUOISE },
  ];
  for (const def of PATH_DEFS) {
    const curve = new THREE.CatmullRomCurve3(
      def.pts.map(([x, y]) => new THREE.Vector3(W2X(x), W2Y(y), 3)),
    );
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 32, 2.2, 6, false),
      new THREE.MeshBasicMaterial({
        color: def.color, transparent: true, opacity: 0.34,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    tableGroup.add(tube);
    // One small node ring at the path midpoint: mechanical detail, not noise.
    const mid = curve.getPoint(0.5);
    const node = new THREE.Mesh(
      new THREE.TorusGeometry(6, 1.4, 6, 20),
      new THREE.MeshBasicMaterial({
        color: def.color, transparent: true, opacity: 0.55,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    node.position.set(mid.x, mid.y, 3);
    tableGroup.add(node);
    // Energy pulse travelling toward the reactor.
    const pulse = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: def.color, transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    pulse.scale.set(34, 34, 1);
    pulse.position.set(mid.x, mid.y, 10);
    scene.add(pulse);
    pathways.push({ curve, pulse, phase: Math.random(), speed: 0.22 + Math.random() * 0.1 });
  }

  // ---- ramps: elevated translucent tubes + mouth / exit rings ----
  const rampMeshes = new Map();
  for (const ramp of world.ramps) {
    const pts = ramp.path.pts.map(([x, y]) => new THREE.Vector3(W2X(x), W2Y(y), 42));
    const curve = new THREE.CatmullRomCurve3(pts);
    const g = new THREE.Group();
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 48, 13, 12, false),
      new THREE.MeshStandardMaterial({
        color: 0x0a3a44, transparent: true, opacity: 0.42,
        roughness: 0.25, metalness: 0.5, emissive: CYAN, emissiveIntensity: 0.25,
      }),
    );
    g.add(tube);
    const rail = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 48, 1.8, 8, false),
      neon(TURQUOISE),
    );
    rail.position.z = 13;
    g.add(rail);
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(15, 2.5, 8, 32), neon(CYAN));
    mouth.position.set(W2X(ramp.mouthX), W2Y(ramp.mouthY), 42);
    g.add(mouth);
    const exitPt = ramp.path.pts[ramp.path.pts.length - 1];
    const exitRing = new THREE.Mesh(new THREE.TorusGeometry(15, 2.5, 8, 32), neon(GOLD));
    exitRing.position.set(W2X(exitPt[0]), W2Y(exitPt[1]), 42);
    g.add(exitRing);
    // Support posts.
    for (const t of [0.35, 0.7]) {
      const p = curve.getPoint(t);
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(2.5, 2.5, 42, 8),
        std(0x16233f, { metalness: 0.6, roughness: 0.4 }),
      );
      post.position.set(p.x, p.y, 21);
      g.add(post);
    }
    tableGroup.add(g);
    rampMeshes.set(ramp.id, { group: g, tube, flash: 0 });
  }

  // Ramp flash (Stage 2): the tube lights up while a ball rides it.
  function flashRamp(id) {
    const m = rampMeshes.get(id);
    if (m) m.flash = 1;
  }

  // ---- flippers: thick cyan capsules, pivot at one end ----
  function flipperMesh(side) {
    const shape = new THREE.Shape();
    const len = 66, w = 11;
    shape.absarc(0, 0, w, Math.PI / 2, Math.PI * 1.5, false);
    shape.absarc(len, 0, w * 0.75, -Math.PI / 2, Math.PI / 2, false);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 14, bevelEnabled: true, bevelThickness: 2, bevelSize: 2, bevelSegments: 2 });
    const mesh = new THREE.Mesh(geo, std(0x0e2f38, { emissive: CYAN, emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.4 }));
    mesh.position.z = 2;
    const top = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: false }),
      neon(0xbffbff),
    );
    top.position.z = 17;
    top.scale.set(0.94, 0.82, 1);
    const g = new THREE.Group();
    g.add(mesh); g.add(top);
    return g;
  }
  const flipperL = flipperMesh('left');
  const flipperR = flipperMesh('right');
  flipperL.position.set(W2X(world.flippers[0].px), W2Y(world.flippers[0].py), 0);
  flipperR.position.set(W2X(world.flippers[1].px), W2Y(world.flippers[1].py), 0);
  tableGroup.add(flipperL);
  tableGroup.add(flipperR);

  // ---- spinner: free-spinning bar ----
  let spinnerMesh = null;
  if (world.spinner) {
    const sp = world.spinner;
    spinnerMesh = new THREE.Group();
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(sp.len, 8, 10),
      std(0x2a0a33, { emissive: GOLD, emissiveIntensity: 0.6 }),
    );
    bar.position.z = 8;
    spinnerMesh.add(bar);
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(7, 7, 12, 16),
      std(0x16233f, { metalness: 0.6, roughness: 0.35 }),
    );
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 8;
    spinnerMesh.add(hub);
    spinnerMesh.position.set(W2X(sp.x), W2Y(sp.y), 0);
    tableGroup.add(spinnerMesh);
  }

  // ---- ball: plasma sphere + glow + trail + soft shadow ----
  // Stage 2: the VISUAL ball is bigger than the physics ball (r=11 stays in
  // physics.js — gameplay untouched). Mesh radius 14 + wide double glow so
  // the ball reads instantly in every screenshot.
  const ballGroup = new THREE.Group();
  const ballMesh = new THREE.Mesh(
    new THREE.SphereGeometry(14, 24, 18),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xcfefff, emissiveIntensity: 1.4, roughness: 0.15, metalness: 0.1 }),
  );
  ballMesh.position.z = 0;
  ballGroup.add(ballMesh);
  const ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0x9ff6ff, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  ballGlow.scale.set(96, 96, 1);
  ballGroup.add(ballGlow);
  const ballHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0x19c8ff, transparent: true, opacity: 0.22,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  ballHalo.scale.set(170, 170, 1);
  ballGroup.add(ballHalo);
  const ballShadow = new THREE.Mesh(
    new THREE.CircleGeometry(12, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }),
  );
  ballShadow.position.z = -9;
  ballGroup.add(ballShadow);
  scene.add(ballGroup);
  // One ball mesh per ball is overkill for stage 1: reuse one group per ball.
  // Stage 2: each ball gets its own glow tint (cyan / magenta / gold) so the
  // three multiball balls are visually separable at a glance. Materials are
  // cloned per group for this; the core sphere stays shared-white.
  const ballGroups = [ballGroup];
  const BALL_TINTS = [0x9ff6ff, 0xff7ae2, 0xffc94d];
  const BALL_HALOS = [0x19c8ff, 0xff2fd6, 0xffc94d];
  for (let i = 1; i < 3; i++) {
    const g = ballGroup.clone();
    g.children[1].material = g.children[1].material.clone();
    g.children[1].material.color.set(BALL_TINTS[i]);
    g.children[2].material = g.children[2].material.clone();
    g.children[2].material.color.set(BALL_HALOS[i]);
    scene.add(g);
    ballGroups.push(g);
  }
  // Trail: a fading ribbon of glow sprites at the lead ball's last positions
  // (Stage 2 — the old 1px Line was invisible in screenshots).
  const TRAIL_N = 12;
  const trailSprites = [];
  for (let i = 0; i < TRAIL_N; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: CYAN, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    s.position.z = -999;
    scene.add(s);
    trailSprites.push(s);
  }
  const trailHist = [];

  // ---- particles: one Points pool ----
  const P_MAX = 420;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(P_MAX * 3);
  const pCol = new Float32Array(P_MAX * 3);
  for (let i = 0; i < P_MAX; i++) pPos[i * 3 + 2] = -999;
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({
    size: 7, vertexColors: true, map: glowTex, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  }));
  points.frustumCulled = false;
  scene.add(points);
  const parts = Array.from({ length: P_MAX }, () => ({ life: 0, vx: 0, vy: 0, vz: 0 }));
  let pNext = 0;
  const tmpColor = new THREE.Color();

  function spawnBurst(x, y, colorHex, n = 20, speed = 260) {
    tmpColor.set(colorHex);
    for (let k = 0; k < n; k++) {
      const i = pNext;
      pNext = (pNext + 1) % P_MAX;
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.8);
      pPos[i * 3] = W2X(x);
      pPos[i * 3 + 1] = W2Y(y);
      pPos[i * 3 + 2] = 24 + Math.random() * 14;
      pCol[i * 3] = tmpColor.r;
      pCol[i * 3 + 1] = tmpColor.g;
      pCol[i * 3 + 2] = tmpColor.b;
      parts[i] = { life: 0.5 + Math.random() * 0.45, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: 40 + Math.random() * 120 };
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.color.needsUpdate = true;
  }

  // ---- shockwaves: expanding glow rings for big hits (Stage 2) ----
  const shockwaves = [];
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffffff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    s.position.z = -999;
    scene.add(s);
    shockwaves.push({ spr: s, life: 0, max: 0.4, maxScale: 220 });
  }
  function spawnShockwave(x, y, colorHex, maxScale = 220) {
    const w = shockwaves.find((s) => s.life <= 0) || shockwaves[0];
    w.life = w.max;
    w.maxScale = maxScale;
    w.spr.material.color.set(colorHex);
    w.spr.position.set(W2X(x), W2Y(y), 60);
  }

  // ---- ramp rider glow: a bright marker that follows a ball on a ramp ----
  const rampGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0x19c8ff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  rampGlow.scale.set(110, 110, 1);
  scene.add(rampGlow);

  // ---- score popups: canvas-texture sprites that rise and fade ----
  const popups = [];
  const popupCache = new Map();
  function popup(text, x, y, colorHex = '#7dffce') {
    const key = `${text}|${colorHex}`;
    let tex = popupCache.get(key);
    if (!tex) {
      tex = textTexture(text, colorHex, 'bold 44px Consolas, monospace', true);
      popupCache.set(key, tex);
      if (popupCache.size > 40) {
        const first = popupCache.keys().next().value;
        popupCache.delete(first);
      }
    }
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const spr = new THREE.Sprite(mat);
    spr.position.set(W2X(x), W2Y(y), 70);
    spr.scale.set(170, 64, 1);
    scene.add(spr);
    popups.push({ spr, life: 0.95, max: 0.95 });
  }

  // ---- rollover letters ----
  const letterMeshes = new Map();
  const LETTERS = { rollN1: 'N', rollE: 'E', rollO: 'O', rollN2: 'N' };
  for (const s of world.sensors) {
    if (s.kind !== 'rollover') continue;
    const tex = textTexture(LETTERS[s.id], '#2a4a55', 'bold 52px Consolas, monospace');
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const spr = new THREE.Sprite(mat);
    spr.position.set(W2X((s.ax + s.bx) / 2), W2Y(s.ay) + 26, 30);
    spr.scale.set(44, 34, 1);
    scene.add(spr);
    letterMeshes.set(s.id, { spr, tex, lit: false });
  }
  function setRollover(id, lit) {
    const m = letterMeshes.get(id);
    if (!m || m.lit === lit) return;
    m.lit = lit;
    const color = lit ? '#00ffee' : '#2a4a55';
    m.spr.material.map = textTexture(LETTERS[id], color, 'bold 52px Consolas, monospace');
    m.spr.material.needsUpdate = true;
    m.spr.scale.set(lit ? 52 : 44, lit ? 40 : 34, 1);
  }

  // ---- camera shake (trauma-based, game-feel pattern) ----
  let trauma = 0;
  let shakeT = 0;
  let reactorPulseT = 0;
  function addTrauma(a) { trauma = Math.min(1, trauma + a); }

  // ---- per-frame update: copy state onto meshes ----
  let chargeShown = -1;
  let overdriveShown = false;
  function update(state, dt, time, frozen = false) {
    // Flippers: world angle flips sign (table y is down, world y is up).
    flipperL.rotation.z = -world.flippers[0].angle;
    flipperR.rotation.z = -world.flippers[1].angle;
    if (spinnerMesh && world.spinner) spinnerMesh.rotation.z = -world.spinner.angle;

    // Balls.
    const live = state.balls;
    for (let i = 0; i < ballGroups.length; i++) {
      const g = ballGroups[i];
      const b = live[i];
      if (!b || b.state === 'drained') { g.visible = false; continue; }
      g.visible = true;
      const z = b.state === 'ramp' ? 52 : 11;
      g.position.set(W2X(b.x), W2Y(b.y), z);
      const glow = g.children[1];
      if (glow) glow.material.opacity = b.state === 'ramp' ? 1 : 0.85;
    }
    // Trail follows the first live ball (fading glow sprites, Stage 2).
    // Positions are only recorded when the ball actually moved: in a frozen
    // staged shot the pre-filled trail (setTrail) survives instead of being
    // flushed by identical positions.
    const lead = live.find((b) => b.state === 'play' || b.state === 'ramp');
    if (lead) {
      const lx = W2X(lead.x), ly = W2Y(lead.y), lz = lead.state === 'ramp' ? 52 : 12;
      const last = trailHist[0];
      if (!last || Math.hypot(lx - last[0], ly - last[1]) > 2) {
        trailHist.unshift([lx, ly, lz]);
        if (trailHist.length > TRAIL_N) trailHist.pop();
      }
      for (let i = 0; i < TRAIL_N; i++) {
        const p = trailHist[Math.min(i, trailHist.length - 1)];
        const s = trailSprites[i];
        if (!p) { s.material.opacity = 0; continue; }
        const f = 1 - i / TRAIL_N;
        s.position.set(p[0], p[1], p[2]);
        // Stage 3: slightly larger/brighter so the streak still reads on a
        // real fast frame (the live 1010 u/s capture showed it too faint).
        const sc = 76 * f + 10;
        s.scale.set(sc, sc, 1);
        s.material.opacity = 0.72 * f;
      }
    } else {
      for (const s of trailSprites) s.material.opacity = 0;
    }

    // Ramp rider glow follows a ball riding a ramp.
    const rampBall = live.find((b) => b.state === 'ramp');
    if (rampBall) {
      rampGlow.position.set(W2X(rampBall.x), W2Y(rampBall.y), 60);
      rampGlow.material.opacity = 0.9;
    } else rampGlow.material.opacity = 0;

    // Reactor pulse: faster and brighter with charge and wave.
    const pulse = 1 + 0.12 * Math.sin(time * (2 + state.wave * 0.9 + state.reactorCharge / 25));
    core.scale.set(pulse, pulse, 0.55 * pulse);
    coreHalo.material.opacity = 0.4 + state.reactorCharge / 220 + (state.overdrive ? 0.35 : 0);
    core.material.color.set(state.overdrive ? 0xffd76a : 0xff7ae2);
    reactorLight.intensity = 1100 + state.reactorCharge * 9 + (state.overdrive ? 900 : 0);
    reactorLight.color.set(state.overdrive ? GOLD : MAGENTA);
    const chargeKey = Math.round(state.reactorCharge / 2);
    if (chargeKey !== chargeShown || state.overdrive !== overdriveShown) {
      chargeShown = chargeKey;
      overdriveShown = state.overdrive;
      setChargeArc(state.reactorCharge / 100, state.overdrive);
    }

    // Ramp flashes decay (tube glow flares while a ball rides it).
    for (const m of rampMeshes.values()) {
      if (m.flash > 0) {
        m.flash = Math.max(0, m.flash - dt * 1.4);
        m.tube.material.emissiveIntensity = 0.25 + m.flash * 1.3;
      }
    }

    // Bumper flashes decay (ring + halo both pulse, Stage 2).
    for (const m of bumperMeshes.values()) {
      if (m.flash > 0) {
        m.flash = Math.max(0, m.flash - dt * 3.2);
        const s = 1 + m.flash * 0.28;
        m.ring.scale.set(s, s, 1);
        m.cap.material.opacity = 0.9 + m.flash * 0.1;
        const hs = 110 * (1 + m.flash * 0.6);
        m.halo.scale.set(hs, hs, 1);
        m.halo.material.opacity = 0.35 + m.flash * 0.45;
      }
    }

    // Reactor pulse rings: a slow heartbeat that quickens with the wave
    // (Stage 2 — the reactor must feel alive even between hits).
    reactorPulseT += dt;
    const pulseInterval = Math.max(0.55, 1.5 - state.wave * 0.16);
    if (reactorPulseT >= pulseInterval) {
      reactorPulseT = 0;
      spawnShockwave(reactor.x, reactor.y, state.overdrive ? GOLD : MAGENTA, state.overdrive ? 320 : 240);
    }

    // Shockwaves expand and fade.
    for (const w of shockwaves) {
      if (w.life <= 0) continue;
      w.life -= dt;
      const f = Math.max(0, w.life / w.max);
      const sc = w.maxScale * (1 - f * 0.85);
      w.spr.scale.set(Math.max(20, sc), Math.max(20, sc), 1);
      w.spr.material.opacity = 0.75 * f;
      if (w.life <= 0) w.spr.position.z = -999;
    }

    // Particles.
    for (let i = 0; i < P_MAX; i++) {
      const p = parts[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { pPos[i * 3 + 2] = -999; continue; }
      pPos[i * 3] += p.vx * dt;
      pPos[i * 3 + 1] += p.vy * dt;
      pPos[i * 3 + 2] += p.vz * dt;
      p.vz -= 260 * dt;
      p.vx *= (1 - 1.4 * dt);
      p.vy *= (1 - 1.4 * dt);
    }
    pGeo.attributes.position.needsUpdate = true;

    // Popups rise and fade — except in a frozen staged shot, where the
    // popup must hold exactly as spawned: the gameplay "+1,000" and the
    // overdrive "OVERDRIVE!" popups decayed to near-invisible before the
    // screenshot was taken (verified by a timing probe), so they are held.
    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i];
      if (frozen) continue;
      p.life -= dt;
      if (p.life <= 0) {
        scene.remove(p.spr);
        p.spr.material.dispose();
        popups.splice(i, 1);
        continue;
      }
      p.spr.position.y += 46 * dt;
      p.spr.material.opacity = Math.min(1, p.life / (p.max * 0.6));
    }

    // Ambient drift.
    dust.rotation.z += dt * 0.004;
    stars.rotation.z -= dt * 0.001;
    // Conduit pulses travel up the side rails; motes rise and wrap.
    for (const p of conduitPulses) {
      const cyc = (time * p.speed + p.phase) % 1;
      p.spr.position.y = -410 + cyc * 820;
      p.spr.material.opacity = 0.4 + 0.45 * Math.sin(cyc * Math.PI);
    }
    // Cabinet side-wall pulses (landscape only — hidden with the group in
    // portrait, so this loop is a no-op there).
    for (const p of wallPulses) {
      const cyc = (time * p.speed + p.phase) % 1;
      p.spr.position.y = -410 + cyc * 820;
      p.spr.material.opacity = 0.35 + 0.4 * Math.sin(cyc * Math.PI);
    }
    // Energy-pathway pulses travel DOWN toward the reactor (Stage 3).
    for (const p of pathways) {
      p.phase = (p.phase + dt * p.speed) % 1;
      const pt = p.curve.getPoint(p.phase);
      p.pulse.position.set(pt.x, pt.y, 10);
      p.pulse.material.opacity = 0.3 + 0.5 * Math.sin(p.phase * Math.PI);
    }
    for (let i = 0; i < MOTES_N; i++) {
      motesPos[i * 3 + 1] += motesVel[i] * dt;
      if (motesPos[i * 3 + 1] > 460) motesPos[i * 3 + 1] = -460;
    }
    motesGeo.attributes.position.needsUpdate = true;

    // Camera shake: trauma^2, summed sines, real time.
    if (trauma > 0) {
      trauma = Math.max(0, trauma - 1.25 * dt);
      const sh = trauma * trauma;
      shakeT += dt * 30;
      camera.position.x = camBase.x + 11 * sh * Math.sin(shakeT * 1.7);
      camera.position.y = camBase.y + 8 * sh * Math.sin(shakeT * 2.3);
      camera.position.z = camBase.z;
      camera.lookAt(camLook);
      if (trauma === 0) camera.position.copy(camBase);
    }
  }

  function flashBumper(id) {
    const m = bumperMeshes.get(id);
    if (m) m.flash = 1;
  }

  // Pre-fill the trail behind a staged ball (screenshot staging only): the
  // streak follows the ball's velocity so a frozen shot still reads motion.
  function setTrail(x, y, vx, vy) {
    trailHist.length = 0;
    for (let i = 0; i < TRAIL_N; i++) {
      trailHist.push([W2X(x - vx * 0.016 * i), W2Y(y - vy * 0.016 * i), 12]);
    }
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    // Landscape-only cabinet side walls (Final Landscape Audit): hidden in
    // portrait so the Stage 3 portrait composition is unchanged. In
    // landscape the tint planes are sized from the visible half-width at
    // the table plane (tan(20deg) * ~1193 * aspect) so they span from the
    // conduits (x=+/-300) to just past the frame edge at any aspect.
    const landscape = w > h * 1.01;
    sideWalls.visible = landscape;
    if (landscape) {
      const halfW = Math.tan(THREE.MathUtils.degToRad(20)) * 1193 * camera.aspect;
      const inner = 300, outer = halfW + 80;
      const gw = Math.max(120, outer - inner);
      for (const side of [-1, 1]) {
        const p = gutterPlanes[side < 0 ? 0 : 1];
        p.scale.x = gw;
        p.position.x = side * (inner + gw / 2);
      }
    }
  }
  window.addEventListener('resize', resize);

  // Debug hooks (smoke test + Playwright checks).
  Object.assign(window, { __renderer: renderer, __scene: scene });

  return {
    renderer, scene, camera,
    update, resize, spawnBurst, spawnShockwave, popup, flashBumper, flashRamp, setRollover, setTrail, addTrauma,
  };
}
