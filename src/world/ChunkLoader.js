import * as THREE from 'three';

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function getImageData(img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height);
}

function makeAsphaltTexture(pbrImg = null) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (pbrImg) {
    ctx.drawImage(pbrImg, 0, 0, 512, 512);
    ctx.fillStyle = 'rgba(20, 22, 26, 0.25)';
    ctx.fillRect(0, 0, 512, 512);
  } else {
    ctx.fillStyle = '#383b40';
    ctx.fillRect(0, 0, 512, 512);
  }
  // White shoulder lines
  ctx.fillStyle = 'rgba(240, 245, 240, 0.88)';
  ctx.fillRect(24, 0, 10, 512);
  ctx.fillRect(478, 0, 10, 512);
  // Double yellow Taiwan center lines
  ctx.fillStyle = '#f0be2e';
  ctx.fillRect(244, 0, 8, 512);
  ctx.fillRect(260, 0, 8, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeRoadSignTexture(line1, line2) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0d6e42';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 116);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(line1, 128, 46);
  ctx.font = 'bold 26px "Microsoft JhengHei", sans-serif';
  ctx.fillStyle = '#e8fff2';
  ctx.fillText(line2, 128, 90);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCrosswalkTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 64);
  ctx.fillStyle = 'rgba(245,248,245,0.88)';
  for (let x = 6; x < 122; x += 20) ctx.fillRect(x, 6, 10, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Detailed Taiwanese commercial flatbed truck (中華菱利／藍白發財車) */
function createBlueTruck() {
  const g = new THREE.Group();
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x1d5ca8, roughness: 0.35, metalness: 0.3 });
  const darkBlueMat = new THREE.MeshStandardMaterial({ color: 0x144178, roughness: 0.45, metalness: 0.25 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf0f3f6, roughness: 0.55 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x182b3a, roughness: 0.1, metalness: 0.75 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8dee4, roughness: 0.2, metalness: 0.85 });
  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x25282c, roughness: 0.85 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x191a1c, roughness: 0.92 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6cc });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2e2e });
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xffa61a });
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x9c784c, roughness: 0.88 });

  // Steel chassis frame + front/rear bumpers
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.24, 4.35), chassisMat);
  frame.position.set(0, 0.48, -0.05);
  g.add(frame);
  const fBumper = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.26, 0.24), chassisMat);
  fBumper.position.set(0, 0.52, 2.22);
  g.add(fBumper);

  // Lower cab + sloped upper cab
  const cabLow = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.78, 1.52), blueMat);
  cabLow.position.set(0, 0.96, 1.44);
  cabLow.castShadow = true;
  g.add(cabLow);
  const cabTop = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.68, 1.24), blueMat);
  cabTop.position.set(0, 1.66, 1.28);
  cabTop.castShadow = true;
  g.add(cabTop);

  // Sloped windshield + side windows
  const wind = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.58, 0.08), glassMat);
  wind.position.set(0, 1.64, 1.94);
  wind.rotation.x = -0.24;
  g.add(wind);
  for (const sx of [-0.88, 0.88]) {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.48, 0.75), glassMat);
    sw.position.set(sx, 1.66, 1.32);
    g.add(sw);
    // Wing mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.1), chassisMat);
    mirror.position.set(sx * 1.15, 1.55, 1.72);
    g.add(mirror);
  }

  // Front grille, headlights & turn signals
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.26, 0.06), chromeMat);
  grille.position.set(0, 0.98, 2.21);
  g.add(grille);
  for (const lx of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.06), headMat);
    hl.position.set(lx, 0.96, 2.21);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.06), tailMat);
    tl.position.set(lx, 0.62, -2.28);
    const amb = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.06), amberMat);
    amb.position.set(lx * 1.18, 0.96, 2.21);
    g.add(hl, tl, amb);
  }

  // Flatbed deck + side rails + white canvas cargo frame
  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.16, 2.86), darkBlueMat);
  bedFloor.position.set(0, 0.72, -0.82);
  bedFloor.castShadow = true;
  g.add(bedFloor);
  for (const sx of [-0.94, 0.94]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 2.86), blueMat);
    rail.position.set(sx, 0.98, -0.82);
    g.add(rail);
  }
  const tailGate = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.42, 0.08), blueMat);
  tailGate.position.set(0, 0.98, -2.22);
  g.add(tailGate);

  // Cargo: canvas canopy + crates inside
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.78, 1.05, 1.95), whiteMat);
  canopy.position.set(0, 1.56, -0.45);
  canopy.castShadow = true;
  g.add(canopy);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.65, 0.65), crateMat);
  crate.position.set(0, 1.12, -1.8);
  g.add(crate);

  // Wheels with silver rims
  const tireGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.26, 12);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.28, 10);
  rimGeo.rotateZ(Math.PI / 2);
  for (const wx of [-0.88, 0.88]) {
    for (const wz of [-1.42, 1.38]) {
      const t = new THREE.Mesh(tireGeo, tireMat);
      t.position.set(wx, 0.37, wz);
      const r = new THREE.Mesh(rimGeo, chromeMat);
      r.position.set(wx, 0.37, wz);
      g.add(t, r);
    }
  }
  return g;
}

export class ChunkLoader {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.size = 1000;
    this.hMin = -4;
    this.hMax = 4;
    this.heightData = null;
    this.maskData = null;
    this.minimapBaseCanvas = null;
    this.bridges = [];
    this.guardrails = [];
    this.knockables = [];
    this.turbines = [];
    this.clouds = [];
    this.traffic = [];
    this.lighthouseBeam = null;
    this.oceanTex = null;
    this.surfMesh = null;
    this.oceanTime = 0;
    this.cameraColliders = [];
    this.meta = null;
    this.buildingsData = [];
  }

  async load(chunkPath = './chunks/chunk_0_0') {
    const v = '?v=20270102';
    const tl = new THREE.TextureLoader();
    const loadOptTex = (u, srgb = true) => tl.loadAsync(u).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }).catch(() => null);

    const [meta, buildings, bridges, props, hImg, mImg, orthoImg, asphaltImg, asphaltNor, mudDiff, sandDiff, grassDiff, grassNor] = await Promise.all([
      fetch(`${chunkPath}/chunk_meta.json${v}`).then((r) => r.json()),
      fetch(`${chunkPath}/buildings.json${v}`).then((r) => r.json()),
      fetch(`${chunkPath}/bridges.json${v}`).then((r) => r.json()),
      fetch(`${chunkPath}/props_manifest.json${v}`).then((r) => r.json()).catch(() => ({ proceduralProps: [] })),
      loadImage(`${chunkPath}/terrain_height.png${v}`),
      loadImage(`${chunkPath}/surface_mask.png${v}`),
      loadImage(`${chunkPath}/ortho_texture.jpg${v}`),
      loadImage(`./textures/pbr/asphalt_diff.jpg${v}`).catch(() => null),
      loadOptTex(`./textures/pbr/asphalt_nor.jpg${v}`, false),
      loadOptTex(`./textures/pbr/mud_diff.jpg${v}`, true),
      loadOptTex(`./textures/pbr/sand_diff.jpg${v}`, true),
      loadOptTex(`./textures/pbr/grass_diff.jpg${v}`, true),
      loadOptTex(`./textures/pbr/grass_nor.jpg${v}`, false),
    ]);

    this.pbr = { asphaltImg, asphaltNor, mudDiff, sandDiff, grassDiff, grassNor };

    this.meta = meta;
    this.size = meta.sizeMeters || 1000;
    this.hMin = meta.heightRange?.min ?? -4;
    this.hMax = meta.heightRange?.max ?? 4;
    this.buildingsData = buildings;
    this.heightData = getImageData(hImg);
    this.maskData = getImageData(mImg);
    this.maskImage = mImg;
    this.orthoImage = orthoImg;

    const orthoTex = new THREE.Texture(orthoImg);
    orthoTex.needsUpdate = true;

    const roads = meta.roads || [];
    this._buildTerrain(orthoTex);
    this._buildOceanAndBeach(meta);
    this._buildBridges(bridges);
    this._buildElevatedExpressway(meta);
    this._build3DRoads(roads);
    this._buildStreetFurniture(roads);
    this._buildLighthouse(meta.lighthouse);
    this._buildVegetation(buildings, meta.enemySpawns || []);
    this._buildWindTurbines(meta.windTurbines || []);
    this._buildClouds();
    this._buildTraffic(roads);
    this._buildProps(props.proceduralProps || []);
    this._buildMinimapBase(orthoImg, roads, buildings, bridges);
    return { meta, buildings, bridges };
  }

  _sampleHeightRaw(x, z) {
    if (!this.heightData) return 0;
    const { width, height, data } = this.heightData;
    const u = THREE.MathUtils.clamp((x + this.size * 0.5) / this.size, 0, 1);
    const v = THREE.MathUtils.clamp((z + this.size * 0.5) / this.size, 0, 1);
    const fx = u * (width - 1);
    const fz = v * (height - 1);
    const x0 = Math.floor(fx), z0 = Math.floor(fz);
    const x1 = Math.min(width - 1, x0 + 1), z1 = Math.min(height - 1, z0 + 1);
    const tx = fx - x0, tz = fz - z0;
    const at = (ix, iz) => data[(iz * width + ix) * 4] / 255;
    const h00 = at(x0, z0), h10 = at(x1, z0), h01 = at(x0, z1), h11 = at(x1, z1);
    const h = (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
    return this.hMin + h * (this.hMax - this.hMin);
  }

  /** Ground height for surface roads (ignores elevated expressway viaducts & ramps so ground roads never rip upward!) */
  _getGroundBridgeHeight(x, z) {
    const raw = this._sampleHeightRaw(x, z);
    let best = raw;
    for (const b of this.bridges) {
      if (b.elevated || b.type === 'ramp') continue;
      const dx = x - b.cx;
      const dz = z - b.cz;
      const along = dx * b.ux + dz * b.uz;
      const across = -dx * b.uz + dz * b.ux;
      if (Math.abs(along) <= b.halfLen + 1.5 && Math.abs(across) <= b.halfW + 0.5) {
        const edgeBlend = Math.abs(along) > b.halfLen ? 1 - (Math.abs(along) - b.halfLen) / 1.5 : 1;
        best = Math.max(best, THREE.MathUtils.lerp(raw, b.deckY, edgeBlend));
      }
    }
    return best;
  }

  getGroundHeight(x, z, currentY = null) {
    const raw = this._sampleHeightRaw(x, z);
    let best = raw;
    for (const b of this.bridges) {
      const dx = x - b.cx;
      const dz = z - b.cz;
      const along = dx * b.ux + dz * b.uz;
      const across = -dx * b.uz + dz * b.ux;
      if (Math.abs(along) <= b.halfLen + 1.5 && Math.abs(across) <= b.halfW + 0.5) {
        let deckH = b.deckY;
        if (b.startY != null && b.endY != null) {
          const t = THREE.MathUtils.clamp((along + b.halfLen) / (b.halfLen * 2), 0, 1);
          deckH = THREE.MathUtils.lerp(b.startY, b.endY, t);
        }
        // Prevent teleporting onto ANY bridge/ramp from the side if deck is > 1.1m above current tank Y!
        if (currentY != null && deckH > currentY + 1.1) continue;
        const edgeBlend = Math.abs(along) > b.halfLen ? 1 - (Math.abs(along) - b.halfLen) / 1.5 : 1;
        best = Math.max(best, THREE.MathUtils.lerp(raw, deckH, edgeBlend));
      }
    }
    return best;
  }

  isOnBridge(x, z) {
    for (const b of this.bridges) {
      const dx = x - b.cx;
      const dz = z - b.cz;
      const along = dx * b.ux + dz * b.uz;
      const across = -dx * b.uz + dz * b.ux;
      if (Math.abs(along) <= b.halfLen + 1.0 && Math.abs(across) <= b.halfW + 0.4) return true;
    }
    return false;
  }

  sampleSurface(x, z) {
    if (this.isOnBridge(x, z)) return 'road';
    if (!this.maskData) return 'grass';
    const { width, height, data } = this.maskData;
    const u = THREE.MathUtils.clamp((x + this.size * 0.5) / this.size, 0, 1);
    const v = THREE.MathUtils.clamp((z + this.size * 0.5) / this.size, 0, 1);
    const ix = Math.round(u * (width - 1));
    const iz = Math.round(v * (height - 1));
    const idx = (iz * width + ix) * 4;
    const r = data[idx], g = data[idx + 1], b = data[idx + 2];
    if (r > 180 && g > 170 && b < 100) return 'sand';
    if (r > 150) return 'road';
    if (g > 235 && b > 235 && r < 80) return 'water';
    if (g > 150) return 'mud';
    return 'grass';
  }

  /** Animated Taiwan Strait ocean + washing white shoreline surf + coastal tetrapods (消波塊) */
  _buildOceanAndBeach(meta) {
    const coastOffset = meta.coastOffset ?? -this.size * 0.28;
    const wc = document.createElement('canvas');
    wc.width = 256; wc.height = 256;
    const wctx = wc.getContext('2d');
    wctx.fillStyle = '#1b5d78';
    wctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 14) {
      wctx.fillStyle = 'rgba(140, 215, 240, 0.22)';
      wctx.fillRect(0, y, 256, 3);
      wctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      for (let x = (y * 7) % 64; x < 256; x += 64) wctx.fillRect(x, y + 1, 28, 2);
    }
    const oceanTex = new THREE.CanvasTexture(wc);
    oceanTex.wrapS = oceanTex.wrapT = THREE.RepeatWrapping;
    oceanTex.repeat.set(36, 36);
    oceanTex.colorSpace = THREE.SRGBColorSpace;
    this.oceanTex = oceanTex;

    // Position sea plane strictly on the NW ocean side (d <= 0) so it NEVER floods inland farmland!
    const oceanDepth = this.size * 0.9;
    const seaMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.size * 1.8, oceanDepth),
      new THREE.MeshStandardMaterial({
        map: oceanTex,
        color: 0x267494,
        roughness: 0.16,
        metalness: 0.45,
        transparent: true,
        opacity: 0.88,
      }),
    );
    seaMesh.rotation.order = 'YXZ';
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.rotation.z = -Math.PI / 4; // parallel to NW coastline
    // Center of sea plane sits oceanDepth/2 strictly seaward of coastOffset (so its inland edge stops at d = +6m!)
    const seaCenterD = coastOffset - oceanDepth * 0.5 + 6;
    const seaC = seaCenterD / Math.SQRT2;
    seaMesh.position.set(seaC, 0.04, seaC);
    this.group.add(seaMesh);

    const fc = document.createElement('canvas');
    fc.width = 256; fc.height = 64;
    const fctx = fc.getContext('2d');
    const grad = fctx.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.42, 'rgba(240,250,255,0.78)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.92)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    fctx.fillStyle = grad;
    fctx.fillRect(0, 0, 256, 64);
    const foamTex = new THREE.CanvasTexture(fc);
    foamTex.wrapS = THREE.RepeatWrapping;
    foamTex.repeat.set(28, 1);

    const surf = new THREE.Mesh(
      new THREE.PlaneGeometry(this.size * 1.45, 22),
      new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    surf.rotation.order = 'YXZ';
    surf.rotation.x = -Math.PI / 2;
    surf.rotation.z = -Math.PI / 4;
    const sc = coastOffset / Math.SQRT2;
    surf.position.set(sc, 0.14, sc);
    this.group.add(surf);
    this.surfMesh = surf;
    this.surfBase = sc;

    const tetraGeo = new THREE.OctahedronGeometry(1.55, 0);
    const tetraMat = new THREE.MeshStandardMaterial({ color: 0x8f928d, roughness: 0.92 });
    const tetraCount = 56;
    const tetraMesh = new THREE.InstancedMesh(tetraGeo, tetraMat, tetraCount);
    tetraMesh.castShadow = true;
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sv = new THREE.Vector3(1, 0.85, 1);
    const e = new THREE.Euler();
    let idx = 0;
    for (let k = -28; k < 28; k++) {
      if (Math.abs(k) < 5) continue;
      const along = k * 14;
      const dTarget = 18 + (k % 3) * 4;
      const sSum = (coastOffset + dTarget) * Math.SQRT2;
      const x = (sSum + along * Math.SQRT2) * 0.5;
      const z = (sSum - along * Math.SQRT2) * 0.5;
      if (Math.abs(x) > this.size * 0.48 || Math.abs(z) > this.size * 0.48) continue;
      p.set(x, this.getGroundHeight(x, z) + 0.65, z);
      e.set(k * 0.7, k * 1.1, k * 0.5);
      q.setFromEuler(e);
      m4.compose(p, q, sv);
      tetraMesh.setMatrixAt(idx++, m4);
    }
    tetraMesh.count = idx;
    tetraMesh.instanceMatrix.needsUpdate = true;
    this.group.add(tetraMesh);
  }

  /** Baishajia Lighthouse (白沙岬燈塔) */
  _buildLighthouse(lh) {
    if (!lh) return;
    const g = new THREE.Group();
    const y = this.getGroundHeight(lh.x, lh.z);
    g.position.set(lh.x, y, lh.z);

    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf7f9fa, roughness: 0.55 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.4, metalness: 0.6 });
    const redRoofMat = new THREE.MeshStandardMaterial({ color: 0xa8382b, roughness: 0.78 });
    const glassMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.8, 3.0, 14), whiteMat);
    base.position.y = 1.5; base.castShadow = true;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 3.6, 30, 16), whiteMat);
    tower.position.y = 17.5; tower.castShadow = true;
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 2.7, 0.9, 16), darkMat);
    gallery.position.y = 32.8;
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 3.0, 12), glassMat);
    lantern.position.y = 34.6;
    const dome = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2.4, 12), darkMat);
    dome.position.y = 37.3;
    g.add(base, tower, gallery, lantern, dome);

    const beamPivot = new THREE.Group();
    beamPivot.position.y = 34.6;
    const beamGeo = new THREE.ConeGeometry(16, 140, 14, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, -70);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe896, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
    const beam1 = new THREE.Mesh(beamGeo, beamMat);
    const beam2 = new THREE.Mesh(beamGeo, beamMat);
    beam2.rotation.y = Math.PI;
    beamPivot.add(beam1, beam2);
    g.add(beamPivot);
    this.lighthouseBeam = beamPivot;

    const house = new THREE.Mesh(new THREE.BoxGeometry(10, 4.2, 7.5), whiteMat);
    house.position.set(10, 2.1, 4); house.castShadow = true;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.4, 4), redRoofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(10, 5.4, 4);
    g.add(house, roof);

    this.group.add(g);
  }

  _buildTerrain(orthoTex) {
    orthoTex.colorSpace = THREE.SRGBColorSpace;
    orthoTex.anisotropy = 8;
    const segs = 180;
    const geo = new THREE.PlaneGeometry(this.size, this.size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, this._sampleHeightRaw(pos.getX(i), pos.getZ(i)));
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: orthoTex,
      roughness: 0.90,
      metalness: 0.04,
    });
    if (this.pbr?.grassNor) {
      this.pbr.grassNor.repeat.set(160, 160);
      mat.normalMap = this.pbr.grassNor;
      mat.normalScale = new THREE.Vector2(0.85, 0.85);
    }
    if (this.pbr?.mudDiff && this.pbr?.sandDiff && this.pbr?.grassDiff && this.maskImage) {
      const maskTex = new THREE.Texture(this.maskImage);
      maskTex.needsUpdate = true;
      const { mudDiff, sandDiff, grassDiff } = this.pbr;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uMask = { value: maskTex };
        shader.uniforms.uMudDiff = { value: mudDiff };
        shader.uniforms.uSandDiff = { value: sandDiff };
        shader.uniforms.uGrassDiff = { value: grassDiff };
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <map_pars_fragment>',
            `#include <map_pars_fragment>
            uniform sampler2D uMask;
            uniform sampler2D uMudDiff;
            uniform sampler2D uSandDiff;
            uniform sampler2D uGrassDiff;`,
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            vec3 msk = texture2D(uMask, vMapUv).rgb;
            vec2 dUv = vMapUv * 180.0;
            vec3 mudC = texture2D(uMudDiff, dUv).rgb;
            vec3 sandC = texture2D(uSandDiff, dUv).rgb;
            vec3 grassC = texture2D(uGrassDiff, dUv).rgb;
            float isSand = step(0.7, msk.r) * step(0.65, msk.g);
            float isMud = (1.0 - isSand) * step(0.55, msk.g) * (1.0 - step(0.85, msk.b));
            vec3 detail = mix(grassC, mudC, isMud);
            detail = mix(detail, sandC, isSand);
            diffuseColor.rgb = mix(diffuseColor.rgb, detail, 0.56);`,
          );
      };
    }
    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.receiveShadow = true;
    this.group.add(this.terrainMesh);
    this.cameraColliders.push(this.terrainMesh);

    // Reflective canal water
    const waterGeo = new THREE.PlaneGeometry(this.size, this.size);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({ color: 0x244f54, roughness: 0.14, metalness: 0.55, transparent: true, opacity: 0.82 });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.y = -1.1;
    this.group.add(water);
  }

  _build3DRoads(roads) {
    const baseTex = makeAsphaltTexture(this.pbr?.asphaltImg || null);
    const roadMat = new THREE.MeshStandardMaterial({
      map: baseTex,
      normalMap: this.pbr?.asphaltNor || null,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.84,
      metalness: 0.06,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x7a7e7b, roughness: 0.85 });
    const armMat = new THREE.MeshStandardMaterial({ color: 0x45494b, roughness: 0.7 });
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.21, 8.6, 6);
    const armGeo = new THREE.BoxGeometry(1.9, 0.14, 0.14);

    for (const rd of roads) {
      const pts = rd.pts;
      const w = rd.width || 8.0;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[i + 1];
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 1) continue;
        const ux = dx / len, uz = dz / len;
        const rx = -uz, rz = ux;

        const steps = Math.max(6, Math.ceil(len / 10));
        const positions = [];
        const uvs = [];
        const indices = [];
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const cx = x1 + dx * t;
          const cz = z1 + dz * t;
          const lx = cx - rx * (w * 0.5), lz = cz - rz * (w * 0.5);
          const rxp = cx + rx * (w * 0.5), rzp = cz + rz * (w * 0.5);
          const ly = this._getGroundBridgeHeight(lx, lz) + 0.09;
          const ry = this._getGroundBridgeHeight(rxp, rzp) + 0.09;
          positions.push(lx, ly, lz, rxp, ry, rzp);
          uvs.push(0, (t * len) / 14, 1, (t * len) / 14);
          if (s < steps) {
            const b = s * 2;
            indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, roadMat);
        mesh.receiveShadow = true;
        this.group.add(mesh);

        // Roadside utility poles every ~60m
        const poleCount = Math.floor(len / 60);
        for (let k = 1; k <= poleCount; k++) {
          const t = k / (poleCount + 1);
          const px = x1 + dx * t + rx * (w * 0.5 + 2.0);
          const pz = z1 + dz * t + rz * (w * 0.5 + 2.0);
          if (this.sampleSurface(px, pz) === 'road' || this.sampleSurface(px, pz) === 'water') continue;
          const py = this._getGroundBridgeHeight(px, pz);
          const pg = new THREE.Group();
          pg.position.set(px, py, pz);
          pg.rotation.y = Math.atan2(dx, dz);
          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.position.y = 4.3;
          pole.castShadow = true;
          const arm = new THREE.Mesh(armGeo, armMat);
          arm.position.y = 7.8;
          pg.add(pole, arm);
          this.group.add(pg);
          this.knockables.push({ group: pg, x: px, z: pz, radius: 2.2, knocked: false, fallAngle: 0, fallAxisX: 1, fallAxisZ: 0 });
        }
      }
    }
  }

  /** Taiwanese coastal & highway signs placed cleanly off-road (no misaligned hardcoded crosswalks). */
  _buildStreetFurniture() {
    const postMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a5, roughness: 0.4, metalness: 0.7 });
    const signs = [
      { x: 35, z: 25, ry: Math.PI * 0.25, l1: '白沙岬燈塔 ▲', l2: '觀音海灘方向' },
      { x: -165, z: -135, ry: Math.PI * 0.25, l1: '台61線 西濱快速', l2: '◀ 草漯沙丘 | 觀音海灘 ▲' },
      { x: 260, z: 220, ry: Math.PI * 0.25, l1: '台15線 觀音區', l2: '農田泥濘區注意' },
      { x: -455, z: -435, ry: Math.PI * 0.25, l1: '觀音海水浴場', l2: '前方海灘沙地' },
    ];
    for (const sg of signs) {
      if (this.sampleSurface(sg.x, sg.z) === 'road' || this.sampleSurface(sg.x, sg.z) === 'water') continue;
      const g = new THREE.Group();
      g.position.set(sg.x, this.getGroundHeight(sg.x, sg.z), sg.z);
      g.rotation.y = sg.ry;
      for (const px of [-1.4, 1.4]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.6, 6), postMat);
        p.position.set(px, 2.3, 0);
        g.add(p);
      }
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(4.2, 2.1, 0.12),
        new THREE.MeshStandardMaterial({ map: makeRoadSignTexture(sg.l1, sg.l2), roughness: 0.45 }),
      );
      board.position.y = 4.2;
      board.castShadow = true;
      g.add(board);
      this.group.add(g);
    }
  }

  /** Fluffy drifting 3D coastal clouds */
  _buildClouds() {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 });
    const geo = new THREE.DodecahedronGeometry(1, 1);
    let seed = 777123;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 24; i++) {
      const cg = new THREE.Group();
      const puffs = 3 + Math.floor(rand() * 3);
      for (let k = 0; k < puffs; k++) {
        const m = new THREE.Mesh(geo, mat);
        const r = 14 + rand() * 16;
        m.scale.set(r * 1.6, r * 0.55, r * 1.1);
        m.position.set((k - puffs * 0.5) * 16, (rand() - 0.5) * 5, (rand() - 0.5) * 10);
        cg.add(m);
      }
      cg.position.set((rand() - 0.5) * this.size * 1.8, 125 + rand() * 65, (rand() - 0.5) * this.size * 1.8);
      this.group.add(cg);
      this.clouds.push({ group: cg, speed: 2.5 + rand() * 3.5 });
    }
  }

  /** Ambient rural Taiwanese blue trucks cruising on main roads */
  _buildTraffic(roads) {
    const valid = roads.filter((r) => r.pts && r.pts.length >= 2).slice(0, 4);
    valid.forEach((rd, idx) => {
      const mesh = createBlueTruck();
      this.group.add(mesh);
      this.traffic.push({
        mesh,
        pts: rd.pts,
        t: (idx * 0.27) % 1,
        dir: idx % 2 === 0 ? 1 : -1,
        speed: 9 + (idx % 3) * 2.5,
      });
    });
  }

  _buildVegetation(buildings, spawns) {
    let seed = 20261230;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

    const isBlocked = (x, z, pad = 4) => {
      for (const b of buildings) {
        if (!b.pts || b.pts.length < 3) continue;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const [bx, bz] of b.pts) {
          if (bx < minX) minX = bx; if (bx > maxX) maxX = bx;
          if (bz < minZ) minZ = bz; if (bz > maxZ) maxZ = bz;
        }
        if (x >= minX - pad && x <= maxX + pad && z >= minZ - pad && z <= maxZ + pad) return true;
      }
      for (const sp of spawns) {
        if (Math.hypot(x - sp.x, z - sp.z) < 10) return true;
      }
      return false;
    };

    // 1. 4,500 3D Grass & Rice Paddy Tufts across 1000m x 1000m
    const blade1 = new THREE.PlaneGeometry(1.15, 0.85);
    blade1.translate(0, 0.42, 0);
    const blade2 = blade1.clone();
    blade2.rotateY(Math.PI / 2);
    const tuftGeo = new THREE.BufferGeometry();
    const p1 = blade1.attributes.position.array, p2 = blade2.attributes.position.array;
    const mergedPos = new Float32Array(p1.length + p2.length);
    mergedPos.set(p1, 0);
    mergedPos.set(p2, p1.length);
    tuftGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
    tuftGeo.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
    tuftGeo.computeVertexNormals();

    const gc = document.createElement('canvas');
    gc.width = 64; gc.height = 64;
    const gctx = gc.getContext('2d');
    gctx.clearRect(0, 0, 64, 64);
    for (let i = 0; i < 11; i++) {
      const bx = 6 + i * 5;
      const tipX = bx + (i - 5) * 1.4;
      const h = 38 + (i % 3) * 10;
      gctx.fillStyle = i % 2 === 0 ? '#5c9134' : '#7cb342';
      gctx.beginPath();
      gctx.moveTo(bx - 2.4, 64);
      gctx.lineTo(tipX, 64 - h);
      gctx.lineTo(bx + 2.4, 64);
      gctx.closePath();
      gctx.fill();
    }
    const gTex = new THREE.CanvasTexture(gc);
    gTex.colorSpace = THREE.SRGBColorSpace;
    const uvs = new Float32Array([0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0]);
    tuftGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

    const grassMat = new THREE.MeshLambertMaterial({ map: gTex, alphaTest: 0.35, side: THREE.DoubleSide });
    const maxGrass = 5500;
    const grassMesh = new THREE.InstancedMesh(tuftGeo, grassMat, maxGrass);
    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();

    let count = 0;
    for (let tries = 0; tries < 18000 && count < maxGrass; tries++) {
      const x = (rand() - 0.5) * (this.size - 24);
      const z = (rand() - 0.5) * (this.size - 24);
      const surf = this.sampleSurface(x, z);
      if (surf === 'road' || surf === 'water' || surf === 'sand') continue;
      if (isBlocked(x, z, 2.5)) continue;
      const y = this._getGroundBridgeHeight(x, z);
      const sc = surf === 'mud' ? (0.8 + rand() * 0.55) : (0.95 + rand() * 0.9);
      pos.set(x, y - 0.04, z);
      quat.setFromAxisAngle(up, rand() * Math.PI);
      scl.set(sc, sc * (0.85 + rand() * 0.45), sc);
      mat4.compose(pos, quat, scl);
      grassMesh.setMatrixAt(count, mat4);
      if (surf === 'mud') col.setRGB(0.54 + rand() * 0.16, 0.8 + rand() * 0.16, 0.28 + rand() * 0.08);
      else col.setRGB(0.42 + rand() * 0.15, 0.64 + rand() * 0.14, 0.26 + rand() * 0.08);
      grassMesh.setColorAt(count, col);
      count++;
    }
    grassMesh.count = count;
    grassMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    this.group.add(grassMesh);

    // 2. 200 Realistic Multi-Canopy Taiwanese Coastal Trees (irregular clustered foliage, knockable!)
    const maxTrees = 200;
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 3.4, 7);
    trunkGeo.translate(0, 1.7, 0);
    const leafGeo = new THREE.IcosahedronGeometry(1.75, 1);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x574230, roughness: 0.94 });
    const leafMats = [
      new THREE.MeshStandardMaterial({ color: 0x2f5e2c, roughness: 0.86 }),
      new THREE.MeshStandardMaterial({ color: 0x3d6e32, roughness: 0.84 }),
      new THREE.MeshStandardMaterial({ color: 0x274d26, roughness: 0.88 }),
    ];

    let tCount = 0;
    for (let tries = 0; tries < 5000 && tCount < maxTrees; tries++) {
      const x = (rand() - 0.5) * (this.size - 28);
      const z = (rand() - 0.5) * (this.size - 28);
      const surf = this.sampleSurface(x, z);
      if (surf !== 'grass' && Math.abs(x) < this.size * 0.36 && Math.abs(z) < this.size * 0.36) continue;
      if (surf === 'road' || surf === 'water' || surf === 'sand') continue;
      if (isBlocked(x, z, 7)) continue;
      const y = this._getGroundBridgeHeight(x, z);
      const sc = 0.78 + rand() * 0.65;
      const tg = new THREE.Group();
      tg.position.set(x, y - 0.1, z);
      tg.rotation.y = rand() * Math.PI * 2;
      tg.scale.set(sc, sc * (0.88 + rand() * 0.28), sc);

      const tr = new THREE.Mesh(trunkGeo, trunkMat);
      tr.castShadow = true;
      tg.add(tr);

      // 3 overlapping organic leafy canopy puffs (replaces cartoon cones!)
      const offsets = [[0, 4.4, 0, 1.15], [1.05, 3.7, 0.55, 0.82], [-0.95, 3.85, -0.5, 0.86]];
      offsets.forEach(([ox, oy, oz, os], idx) => {
        const puff = new THREE.Mesh(leafGeo, leafMats[(tCount + idx) % leafMats.length]);
        puff.position.set(ox, oy, oz);
        puff.scale.set(os * 1.15, os * 0.82, os);
        puff.castShadow = true;
        tg.add(puff);
      });

      this.group.add(tg);
      this.knockables.push({ group: tg, x, z, radius: 2.5, knocked: false, fallAngle: 0, fallAxisX: 1, fallAxisZ: 0 });
      tCount++;
    }
  }

  _buildMinimapBase(orthoImg, roads, buildings, bridges) {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0c1410';
    ctx.fillRect(0, 0, S, S);

    ctx.globalAlpha = 0.65;
    ctx.drawImage(orthoImg, 0, 0, S, S);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(8, 16, 12, 0.36)';
    ctx.fillRect(0, 0, S, S);

    const toPx = (x, z) => [((x + this.size * 0.5) / this.size) * S, ((z + this.size * 0.5) / this.size) * S];

    ctx.strokeStyle = 'rgba(225, 232, 238, 0.82)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const rd of roads) {
      ctx.lineWidth = Math.max(4, (rd.width / this.size) * S);
      ctx.beginPath();
      rd.pts.forEach(([x, z], idx) => {
        const [px, py] = toPx(x, z);
        if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    ctx.strokeStyle = '#ffd447';
    ctx.lineWidth = 6;
    for (const b of bridges) {
      const [x1, y1] = toPx(b.start[0], b.start[1]);
      const [x2, y2] = toPx(b.end[0], b.end[1]);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    for (const b of buildings) {
      if (!b.pts || b.pts.length < 3) continue;
      ctx.fillStyle = b.destructible ? 'rgba(215, 136, 82, 0.88)' : 'rgba(190, 200, 210, 0.92)';
      ctx.beginPath();
      b.pts.forEach(([x, z], idx) => {
        const [px, py] = toPx(x, z);
        if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    }

    this.minimapBaseCanvas = c;
  }

  /** Iconic 台61線西濱快速道路高架橋 (elevated coastal expressway + piers + gantry sign + drivable ramp) */
  _buildElevatedExpressway(meta) {
    const coastOffset = meta.coastOffset ?? -this.size * 0.28;
    const deckY = 8.6;
    const width = 18.0;
    const len = 1850;
    // Place viaduct parallel to the NW coastline at dCoast = +320m (between town & dunes)
    const dViaduct = coastOffset + 320;
    const vc = dViaduct / Math.SQRT2;
    // Direction SW -> NE: ux = +1/sqrt2, uz = -1/sqrt2
    const ux = Math.SQRT1_2, uz = -Math.SQRT1_2;

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xa4a8a5, roughness: 0.88 });
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x8c908e, roughness: 0.9 });
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0xc2c6c2, roughness: 0.82 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.7 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff3d0 });
    const deckTex = makeAsphaltTexture(this.pbr?.asphaltImg || null);
    deckTex.repeat.set(2, len / 18);
    const deckMat = new THREE.MeshStandardMaterial({
      map: deckTex,
      normalMap: this.pbr?.asphaltNor || null,
      roughness: 0.82,
    });

    const g = new THREE.Group();
    g.position.set(vc, 0, vc);
    g.rotation.y = Math.PI * 0.75; // local +Z aligns with SW->NE (+1/sqrt2, -1/sqrt2)

    // Elevated box girder + asphalt top deck
    const girder = new THREE.Mesh(new THREE.BoxGeometry(width - 1.2, 1.8, len), concreteMat);
    girder.position.y = deckY - 1.05;
    girder.castShadow = true;
    girder.receiveShadow = true;
    g.add(girder);

    const topDeck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.25, len), deckMat);
    topDeck.position.y = deckY - 0.125;
    topDeck.receiveShadow = true;
    g.add(topDeck);

    // Outer parapets & central Jersey barrier
    for (const bx of [-width * 0.5 + 0.35, 0, width * 0.5 - 0.35]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(bx === 0 ? 0.8 : 0.65, 1.05, len), barrierMat);
      b.position.set(bx, deckY + 0.52, 0);
      b.castShadow = true;
      g.add(b);
    }

    // T-shaped concrete bridge piers + median highway streetlights every 48m
    for (let z = -len * 0.46; z <= len * 0.46; z += 48) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(2.4, deckY - 1.4, 2.4), pierMat);
      col.position.set(0, (deckY - 1.4) * 0.5, z);
      col.castShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(width - 2.6, 1.2, 2.6), concreteMat);
      cap.position.set(0, deckY - 2.2, z);
      g.add(col, cap);

      // Dual-arm expressway lamp post
      const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 6.2, 6), poleMat);
      lp.position.set(0, deckY + 3.6, z);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.12, 0.12), poleMat);
      arm.position.set(0, deckY + 6.6, z);
      const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.25), lampMat);
      l1.position.set(-2.0, deckY + 6.5, z);
      const l2 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.25), lampMat);
      l2.position.set(2.0, deckY + 6.5, z);
      g.add(lp, arm, l1, l2);
    }

    // Overhead Taiwan Expressway Gantry Sign (台61線 西濱快速公路 / 觀音交流道)
    const gantry = new THREE.Group();
    gantry.position.set(0, deckY, 20);
    for (const gx of [-width * 0.5 + 0.5, width * 0.5 - 0.5]) {
      const gp = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 7.6, 8), poleMat);
      gp.position.set(gx, 3.8, 0);
      gantry.add(gp);
    }
    const gBeam = new THREE.Mesh(new THREE.BoxGeometry(width, 0.5, 0.5), poleMat);
    gBeam.position.set(0, 7.3, 0);
    const gSign = new THREE.Mesh(
      new THREE.BoxGeometry(9.5, 2.8, 0.22),
      new THREE.MeshStandardMaterial({ map: makeRoadSignTexture('台61線 西濱快速', '觀音交流道 ▲ 草漯'), roughness: 0.4 }),
    );
    gSign.position.set(0, 6.9, 0.25);
    gantry.add(gBeam, gSign);
    g.add(gantry);

    this.group.add(g);

    // Register elevated deck in bridges (with elevated=true so tanks can drive underneath OR on top!)
    this.bridges.push({
      cx: vc, cz: vc, ux, uz, halfLen: len * 0.5, halfW: width * 0.5, deckY, elevated: true, type: 'expressway',
    });

    // Drivable sloping access ramp (觀音交流道匝道) rising from ground (+1.2m) up to deckY (8.6m)
    const rampLen = 96;
    const rampW = 9.0;
    const rampOffsetAcross = width * 0.5 + rampW * 0.5 - 0.5;
    // Across normal pointing SE inland: nx = +1/sqrt2, nz = +1/sqrt2
    const rx = vc + rampOffsetAcross * Math.SQRT1_2 + ux * 60;
    const rz = vc + rampOffsetAcross * Math.SQRT1_2 + uz * 60;
    const startH = this._sampleHeightRaw(rx - ux * rampLen * 0.5, rz - uz * rampLen * 0.5);
    const rampSlope = Math.atan2(deckY - startH, rampLen);
    const rampGroup = new THREE.Group();
    rampGroup.position.set(rx, (startH + deckY) * 0.5, rz);
    rampGroup.rotation.order = 'YXZ';
    rampGroup.rotation.y = Math.PI * 0.75;
    rampGroup.rotation.x = -rampSlope;
    const rampDeck = new THREE.Mesh(new THREE.BoxGeometry(rampW, 0.6, rampLen), concreteMat);
    rampDeck.castShadow = true;
    rampDeck.receiveShadow = true;
    rampGroup.add(rampDeck);
    this.group.add(rampGroup);

    this.bridges.push({
      cx: rx, cz: rz, ux, uz, halfLen: rampLen * 0.5, halfW: rampW * 0.5,
      deckY, startY: startH, endY: deckY, elevated: false, type: 'ramp',
    });
  }

  _buildBridges(list) {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x9b9d98, roughness: 0.88 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x4b4e53, roughness: 0.86 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xd0d5cd, roughness: 0.8 });

    for (const item of list) {
      const [x1, z1] = item.start;
      const [x2, z2] = item.end;
      const dx = x2 - x1, dz = z2 - z1;
      const len = Math.max(8, Math.hypot(dx, dz));
      const ux = dx / len, uz = dz / len;
      const cx = (x1 + x2) * 0.5, cz = (z1 + z2) * 0.5;
      const yaw = Math.atan2(dx, dz);
      const deckY = item.deck_height ?? (item.type === 'culvert' ? 0.15 : 0.45);
      const w = item.width || 8.5;

      this.bridges.push({ cx, cz, ux, uz, halfLen: len * 0.5, halfW: w * 0.5, deckY, type: item.type });

      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      g.rotation.y = yaw;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, len + 2.0), deckMat);
      deck.position.y = deckY - 0.275;
      deck.receiveShadow = true;
      g.add(deck);

      if (item.type === 'culvert') {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, w + 1.8, 12), concreteMat);
        pipe.rotation.z = Math.PI / 2;
        pipe.position.y = deckY - 1.35;
        g.add(pipe);
      } else {
        for (const pz of [-len * 0.32, len * 0.32]) {
          for (const px of [-w * 0.36, w * 0.36]) {
            const pier = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.2, 0.9), concreteMat);
            pier.position.set(px, deckY - 1.8, pz);
            g.add(pier);
          }
        }
        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.85, len), railMat);
          rail.position.set(side * (w * 0.5 - 0.2), deckY + 0.42, 0);
          rail.castShadow = true;
          g.add(rail);
          const worldPos = new THREE.Vector3(
            cx - uz * side * (w * 0.5 - 0.2),
            deckY + 0.42,
            cz + ux * side * (w * 0.5 - 0.2),
          );
          this.guardrails.push({ mesh: rail, pos: worldPos, knocked: false });
        }
      }
      this.group.add(g);
    }
  }

  checkGuardrailKnock(tankPos, speedKmh) {
    if (Math.abs(speedKmh) < 10) return false;
    let knocked = false;
    for (const gr of this.guardrails) {
      if (gr.knocked) continue;
      if (gr.pos.distanceTo(tankPos) < 4.2) {
        gr.knocked = true;
        gr.mesh.rotation.z = (Math.random() > 0.5 ? 1 : -1) * 1.45;
        gr.mesh.position.y -= 0.45;
        knocked = true;
      }
    }
    return knocked;
  }

  _buildWindTurbines(list) {
    const towerMat = new THREE.MeshStandardMaterial({ color: 0xf0f4f7, roughness: 0.45, metalness: 0.1 });
    const hubMat = new THREE.MeshStandardMaterial({ color: 0xd0d6db, roughness: 0.5 });
    const coastOffset = this.meta?.coastOffset ?? -this.size * 0.28;
    for (const wt of list) {
      let wx = wt.x, wz = wt.z;
      // Ensure wind turbines NEVER spawn on asphalt roads or inland villages — place strictly on offshore sea / open beach
      const surf = this.sampleSurface(wx, wz);
      const dCoast = (wx + wz) * Math.SQRT1_2 - coastOffset;
      if (surf === 'road' || dCoast > 85) {
        const shift = (dCoast + 45) * Math.SQRT1_2; // push cleanly offshore into shallow Taiwan Strait
        wx -= shift;
        wz -= shift;
      }
      if (Math.abs(wx) > this.size * 0.48 || Math.abs(wz) > this.size * 0.48) continue;

      const g = new THREE.Group();
      const y = Math.max(0.0, this._sampleHeightRaw(wx, wz));
      g.position.set(wx, y, wz);
      // Offshore concrete monopile foundation
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.2, 5.0, 10), new THREE.MeshStandardMaterial({ color: 0xd9a826, roughness: 0.6 }));
      base.position.y = 2.0;
      g.add(base);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.4, 64, 10), towerMat);
      tower.position.y = 34;
      g.add(tower);
      const nacelle = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.8, 6.5), hubMat);
      nacelle.position.set(0, 66.5, 0.8);
      g.add(nacelle);

      const rotor = new THREE.Group();
      rotor.position.set(0, 66.5, 4.4);
      for (let i = 0; i < 3; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(1.2, 24, 0.38), towerMat);
        blade.position.y = 12;
        const pivot = new THREE.Group();
        pivot.rotation.z = (i * Math.PI * 2) / 3;
        pivot.add(blade);
        rotor.add(pivot);
      }
      rotor.rotation.z = Math.random() * Math.PI * 2;
      g.add(rotor);
      this.group.add(g);
      this.turbines.push(rotor);
    }
  }

  _buildProps(list) {
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0xb2b5ae, roughness: 0.88 });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x6f5a3e, roughness: 0.85 });
    for (const p of list) {
      const y = this.getGroundHeight(p.x, p.z);
      const mesh = p.kind === 'concrete_barrier'
        ? new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.0, 0.75), barrierMat)
        : new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 1.8), crateMat);
      mesh.position.set(p.x, y + (p.kind === 'concrete_barrier' ? 0.5 : 0.7), p.z);
      mesh.rotation.y = p.rotY || 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  checkKnockables(tankPos, fwdX, fwdZ) {
    let hit = false;
    for (const k of this.knockables) {
      if (k.knocked) continue;
      const dx = k.x - tankPos.x;
      const dz = k.z - tankPos.z;
      if (dx * dx + dz * dz < (k.radius + 1.8) * (k.radius + 1.8)) {
        k.knocked = true;
        // Fall away in tank's forward direction
        k.fallDirX = fwdX || dx;
        k.fallDirZ = fwdZ || dz;
        hit = true;
      }
    }
    return hit;
  }

  update(dt) {
    this.oceanTime += dt;
    for (const rotor of this.turbines) rotor.rotation.z -= dt * 1.15;
    // Animate toppling poles & trees
    for (const k of this.knockables) {
      if (!k.knocked || k.fallAngle >= Math.PI * 0.48) continue;
      k.fallAngle = Math.min(Math.PI * 0.48, k.fallAngle + dt * 2.8);
      k.group.rotation.order = 'YXZ';
      k.group.rotation.y = Math.atan2(k.fallDirX, k.fallDirZ);
      k.group.rotation.x = k.fallAngle;
    }
    if (this.lighthouseBeam) this.lighthouseBeam.rotation.y += dt * 0.55;
    if (this.oceanTex) {
      this.oceanTex.offset.y -= dt * 0.14;
      this.oceanTex.offset.x -= dt * 0.04;
    }
    if (this.surfMesh) {
      const wash = Math.sin(this.oceanTime * 1.4) * 5.5;
      this.surfMesh.position.x = this.surfBase + wash;
      this.surfMesh.position.z = this.surfBase + wash;
      this.surfMesh.material.opacity = 0.55 + Math.sin(this.oceanTime * 1.4) * 0.3;
    }

    // Drift clouds across sky
    const bound = this.size * 0.95;
    for (const c of this.clouds) {
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > bound) c.group.position.x = -bound;
    }

    // Move ambient blue trucks along road segments
    for (const tr of this.traffic) {
      const p0 = tr.pts[0];
      const p1 = tr.pts[tr.pts.length - 1];
      const totalLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
      tr.t += (tr.dir * tr.speed * dt) / totalLen;
      if (tr.t > 0.96) { tr.t = 0.96; tr.dir = -1; }
      if (tr.t < 0.04) { tr.t = 0.04; tr.dir = 1; }
      const x = p0[0] + (p1[0] - p0[0]) * tr.t;
      const z = p0[1] + (p1[1] - p0[1]) * tr.t;
      const dx = (p1[0] - p0[0]) * tr.dir;
      const dz = (p1[1] - p0[1]) * tr.dir;
      const l = Math.hypot(dx, dz) || 1;
      // Stay in right lane
      const rx = -dz / l, rz = dx / l;
      const lx = x + rx * 2.4, lz = z + rz * 2.4;
      tr.mesh.position.set(lx, this.getGroundHeight(lx, lz) + 0.09, lz);
      tr.mesh.rotation.y = Math.atan2(dx, dz);
    }
  }
}
