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

function makeAsphaltTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3a3d42';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle tarmac grain
  for (let i = 0; i < 4500; i++) {
    const v = 46 + ((i * 37) % 28);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect((i * 73) % 256, (i * 139) % 256, 2, 2);
  }
  // White shoulder edge lines
  ctx.fillStyle = 'rgba(235, 240, 235, 0.85)';
  ctx.fillRect(14, 0, 6, 256);
  ctx.fillRect(236, 0, 6, 256);
  // Double yellow Taiwan rural road center line
  ctx.fillStyle = '#e5b832';
  ctx.fillRect(122, 0, 4, 256);
  ctx.fillRect(130, 0, 4, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const DEFAULT_ROADS = [
  { pts: [[-250, 18], [-80, 14], [20, 8], [120, -4], [250, -15]], width: 9.2 },
  { pts: [[-15, -250], [-12, -90], [-8, 12], [-2, 115], [6, 250]], width: 7.8 },
  { pts: [[95, -250], [92, -60], [96, 80], [105, 250]], width: 5.8 },
];

export class ChunkLoader {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.size = 500;
    this.hMin = -4;
    this.hMax = 4;
    this.heightData = null;
    this.maskData = null;
    this.minimapBaseCanvas = null;
    this.bridges = [];
    this.guardrails = [];
    this.turbines = [];
    this.cameraColliders = [];
    this.meta = null;
    this.buildingsData = [];
    this.grassMesh = null;
    this.windTime = 0;
  }

  async load(chunkPath = './chunks/chunk_0_0') {
    const [meta, buildings, bridges, props, hImg, mImg, orthoImg] = await Promise.all([
      fetch(`${chunkPath}/chunk_meta.json`).then((r) => r.json()),
      fetch(`${chunkPath}/buildings.json`).then((r) => r.json()),
      fetch(`${chunkPath}/bridges.json`).then((r) => r.json()),
      fetch(`${chunkPath}/props_manifest.json`).then((r) => r.json()).catch(() => ({ proceduralProps: [] })),
      loadImage(`${chunkPath}/terrain_height.png`),
      loadImage(`${chunkPath}/surface_mask.png`),
      loadImage(`${chunkPath}/ortho_texture.jpg`),
    ]);

    this.meta = meta;
    this.size = meta.sizeMeters || 500;
    this.hMin = meta.heightRange?.min ?? -4;
    this.hMax = meta.heightRange?.max ?? 4;
    this.buildingsData = buildings;
    this.heightData = getImageData(hImg);
    this.maskData = getImageData(mImg);
    this.maskImage = mImg;
    this.orthoImage = orthoImg;

    const orthoTex = new THREE.Texture(orthoImg);
    orthoTex.needsUpdate = true;

    this._buildTerrain(orthoTex);
    this._buildBridges(bridges);
    this._build3DRoads(meta.roads || DEFAULT_ROADS);
    this._buildVegetation(buildings, meta.enemySpawns || []);
    this._buildWindTurbines(meta.windTurbines || []);
    this._buildProps(props.proceduralProps || []);
    this._buildMinimapBase(orthoImg, buildings, bridges);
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

  getGroundHeight(x, z) {
    for (const b of this.bridges) {
      const dx = x - b.cx;
      const dz = z - b.cz;
      const along = dx * b.ux + dz * b.uz;
      const across = -dx * b.uz + dz * b.ux;
      if (Math.abs(along) <= b.halfLen + 1.5 && Math.abs(across) <= b.halfW + 0.5) {
        const edgeBlend = Math.abs(along) > b.halfLen ? 1 - (Math.abs(along) - b.halfLen) / 1.5 : 1;
        const raw = this._sampleHeightRaw(x, z);
        return Math.max(raw, THREE.MathUtils.lerp(raw, b.deckY, edgeBlend));
      }
    }
    return this._sampleHeightRaw(x, z);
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
    if (r > 150) return 'road';
    if (g > 235 && b > 235) return 'water';
    if (g > 150) return 'mud';
    return 'grass';
  }

  _buildTerrain(orthoTex) {
    orthoTex.colorSpace = THREE.SRGBColorSpace;
    orthoTex.anisotropy = 8;
    const segs = 160;
    const geo = new THREE.PlaneGeometry(this.size, this.size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, this._sampleHeightRaw(pos.getX(i), pos.getZ(i)));
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: orthoTex, roughness: 0.94, metalness: 0.02 });
    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.receiveShadow = true;
    this.group.add(this.terrainMesh);
    this.cameraColliders.push(this.terrainMesh);

    const waterGeo = new THREE.PlaneGeometry(this.size, this.size);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({ color: 0x264844, roughness: 0.25, metalness: 0.2, transparent: true, opacity: 0.78 });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.y = -1.15;
    this.group.add(water);
  }

  /** Raised 3D asphalt road strips with double-yellow center lines, white shoulders & roadside utility poles. */
  _build3DRoads(roads) {
    const baseTex = makeAsphaltTexture();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x7c807c, roughness: 0.85 });
    const armMat = new THREE.MeshStandardMaterial({ color: 0x4b4e50, roughness: 0.7 });
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 8.2, 6);
    const armGeo = new THREE.BoxGeometry(1.8, 0.14, 0.14);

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

        // Subdivide ribbon along terrain so road hugs elevation and bridges cleanly
        const steps = Math.max(4, Math.ceil(len / 8));
        const positions = [];
        const uvs = [];
        const indices = [];
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const cx = x1 + dx * t;
          const cz = z1 + dz * t;
          const lx = cx - rx * (w * 0.5), lz = cz - rz * (w * 0.5);
          const rxp = cx + rx * (w * 0.5), rzp = cz + rz * (w * 0.5);
          const ly = this.getGroundHeight(lx, lz) + 0.08;
          const ry = this.getGroundHeight(rxp, rzp) + 0.08;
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
        const mat = new THREE.MeshStandardMaterial({ map: baseTex, roughness: 0.88, metalness: 0.05 });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.receiveShadow = true;
        this.group.add(mesh);

        // Taiwan roadside utility poles every ~45m
        const poleCount = Math.floor(len / 48);
        for (let k = 1; k <= poleCount; k++) {
          const t = k / (poleCount + 1);
          const px = x1 + dx * t + rx * (w * 0.5 + 1.8);
          const pz = z1 + dz * t + rz * (w * 0.5 + 1.8);
          if (this.sampleSurface(px, pz) === 'road' || this.sampleSurface(px, pz) === 'water') continue;
          const py = this.getGroundHeight(px, pz);
          const pg = new THREE.Group();
          pg.position.set(px, py, pz);
          pg.rotation.y = Math.atan2(dx, dz);
          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.position.y = 4.1;
          pole.castShadow = true;
          const arm = new THREE.Mesh(armGeo, armMat);
          arm.position.y = 7.4;
          pg.add(pole, arm);
          this.group.add(pg);
        }
      }
    }
  }

  /** 3D instanced grass tufts, rice paddy crops, coastal windbreak trees & shrubs. */
  _buildVegetation(buildings, spawns) {
    // Deterministic RNG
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

    // 1. 3D Crossed Grass & Rice Paddy Tufts (2,800 instances)
    const blade1 = new THREE.PlaneGeometry(0.95, 0.72);
    blade1.translate(0, 0.36, 0);
    const blade2 = blade1.clone();
    blade2.rotateY(Math.PI / 2);
    // Merge 2 crossed quads into one tuft geometry
    const tuftGeo = new THREE.BufferGeometry();
    const p1 = blade1.attributes.position.array, p2 = blade2.attributes.position.array;
    const mergedPos = new Float32Array(p1.length + p2.length);
    mergedPos.set(p1, 0);
    mergedPos.set(p2, p1.length);
    tuftGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
    tuftGeo.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
    tuftGeo.computeVertexNormals();

    // Grass blade alpha texture
    const gc = document.createElement('canvas');
    gc.width = 64; gc.height = 64;
    const gctx = gc.getContext('2d');
    gctx.clearRect(0, 0, 64, 64);
    for (let i = 0; i < 11; i++) {
      const bx = 6 + i * 5;
      const tipX = bx + (i - 5) * 1.4;
      const h = 36 + (i % 3) * 10;
      gctx.fillStyle = i % 2 === 0 ? '#5b8a36' : '#73a642';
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

    const grassMat = new THREE.MeshLambertMaterial({
      map: gTex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
    });
    const maxGrass = 2800;
    const grassMesh = new THREE.InstancedMesh(tuftGeo, grassMat, maxGrass);
    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();

    let count = 0;
    for (let tries = 0; tries < 9000 && count < maxGrass; tries++) {
      const x = (rand() - 0.5) * (this.size - 16);
      const z = (rand() - 0.5) * (this.size - 16);
      const surf = this.sampleSurface(x, z);
      if (surf === 'road' || surf === 'water') continue;
      if (isBlocked(x, z, 2)) continue;
      const y = this.getGroundHeight(x, z);
      const sc = surf === 'mud' ? (0.75 + rand() * 0.5) : (0.9 + rand() * 0.85);
      pos.set(x, y - 0.04, z);
      quat.setFromAxisAngle(up, rand() * Math.PI);
      scl.set(sc, sc * (0.85 + rand() * 0.45), sc);
      mat4.compose(pos, quat, scl);
      grassMesh.setMatrixAt(count, mat4);
      if (surf === 'mud') {
        col.setRGB(0.55 + rand() * 0.15, 0.78 + rand() * 0.16, 0.30 + rand() * 0.08);
      } else {
        col.setRGB(0.45 + rand() * 0.15, 0.62 + rand() * 0.14, 0.28 + rand() * 0.08);
      }
      grassMesh.setColorAt(count, col);
      count++;
    }
    grassMesh.count = count;
    grassMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    this.group.add(grassMesh);
    this.grassMesh = grassMesh;

    // 2. Coastal Windbreak Trees & Shrubs (160 trees)
    const maxTrees = 160;
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 3.4, 6);
    trunkGeo.translate(0, 1.7, 0);
    const crownGeo = new THREE.ConeGeometry(2.3, 6.2, 7);
    crownGeo.translate(0, 5.6, 0);
    const trunkMesh = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x523f2c, roughness: 0.92 }), maxTrees);
    const crownMesh = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0x2f5327, roughness: 0.88 }), maxTrees);
    trunkMesh.castShadow = true;
    crownMesh.castShadow = true;

    let tCount = 0;
    for (let tries = 0; tries < 3000 && tCount < maxTrees; tries++) {
      const x = (rand() - 0.5) * (this.size - 24);
      const z = (rand() - 0.5) * (this.size - 24);
      const surf = this.sampleSurface(x, z);
      // Place trees on embankments/grass or outer field borders (not in middle of roads/paddies)
      if (surf !== 'grass' && Math.abs(x) < 185 && Math.abs(z) < 185) continue;
      if (surf === 'road' || surf === 'water') continue;
      if (isBlocked(x, z, 6)) continue;
      const y = this.getGroundHeight(x, z);
      const sc = 0.75 + rand() * 0.7;
      pos.set(x, y - 0.1, z);
      quat.setFromAxisAngle(up, rand() * Math.PI * 2);
      scl.set(sc, sc * (0.85 + rand() * 0.35), sc);
      mat4.compose(pos, quat, scl);
      trunkMesh.setMatrixAt(tCount, mat4);
      crownMesh.setMatrixAt(tCount, mat4);
      tCount++;
    }
    trunkMesh.count = tCount;
    crownMesh.count = tCount;
    trunkMesh.instanceMatrix.needsUpdate = true;
    crownMesh.instanceMatrix.needsUpdate = true;
    this.group.add(trunkMesh, crownMesh);
  }

  /** Pre-renders a crisp tactical minimap background combining aerial ortho + clear roads + buildings + bridges. */
  _buildMinimapBase(orthoImg, buildings, bridges) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0c1410';
    ctx.fillRect(0, 0, 256, 256);

    // Subtle aerial ortho map base
    ctx.globalAlpha = 0.62;
    ctx.drawImage(orthoImg, 0, 0, 256, 256);
    ctx.globalAlpha = 1;

    // Dark tactical tint so icons pop
    ctx.fillStyle = 'rgba(8, 16, 12, 0.38)';
    ctx.fillRect(0, 0, 256, 256);

    const toPx = (x, z) => [((x + this.size * 0.5) / this.size) * 256, ((z + this.size * 0.5) / this.size) * 256];

    // Highlight roads clearly
    const roads = this.meta?.roads || DEFAULT_ROADS;
    ctx.strokeStyle = 'rgba(215, 222, 228, 0.78)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const rd of roads) {
      ctx.lineWidth = Math.max(2.5, (rd.width / this.size) * 256);
      ctx.beginPath();
      rd.pts.forEach(([x, z], idx) => {
        const [px, py] = toPx(x, z);
        if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // Bridges in bright amber
    ctx.strokeStyle = '#ffd447';
    ctx.lineWidth = 4;
    for (const b of bridges) {
      const [x1, y1] = toPx(b.start[0], b.start[1]);
      const [x2, y2] = toPx(b.end[0], b.end[1]);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    // Buildings
    for (const b of buildings) {
      if (!b.pts || b.pts.length < 3) continue;
      ctx.fillStyle = b.destructible ? 'rgba(205, 130, 82, 0.85)' : 'rgba(175, 185, 195, 0.9)';
      ctx.beginPath();
      b.pts.forEach(([x, z], idx) => {
        const [px, py] = toPx(x, z);
        if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    }

    // 100m tactical grid lines
    ctx.strokeStyle = 'rgba(110, 220, 140, 0.16)';
    ctx.lineWidth = 1;
    for (let g = 1; g < 5; g++) {
      const p = (g / 5) * 256;
      ctx.beginPath();
      ctx.moveTo(p, 0); ctx.lineTo(p, 256);
      ctx.moveTo(0, p); ctx.lineTo(256, p);
      ctx.stroke();
    }

    this.minimapBaseCanvas = c;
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

      const bRec = { cx, cz, ux, uz, halfLen: len * 0.5, halfW: w * 0.5, deckY, type: item.type };
      this.bridges.push(bRec);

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
    const towerMat = new THREE.MeshStandardMaterial({ color: 0xecf0f3, roughness: 0.5, metalness: 0.1 });
    const hubMat = new THREE.MeshStandardMaterial({ color: 0xd0d6db, roughness: 0.5 });
    for (const wt of list) {
      const g = new THREE.Group();
      const y = this._sampleHeightRaw(wt.x, wt.z);
      g.position.set(wt.x, y, wt.z);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.3, 58, 10), towerMat);
      tower.position.y = 29;
      g.add(tower);
      const nacelle = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 6.2), hubMat);
      nacelle.position.set(0, 58.5, 0.8);
      g.add(nacelle);

      const rotor = new THREE.Group();
      rotor.position.set(0, 58.5, 4.2);
      for (let i = 0; i < 3; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(1.1, 22, 0.35), towerMat);
        blade.position.y = 11;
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

  update(dt) {
    this.windTime += dt;
    for (const rotor of this.turbines) rotor.rotation.z -= dt * 1.15;
  }
}
