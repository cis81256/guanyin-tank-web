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
    this.bridges = [];
    this.guardrails = [];
    this.turbines = [];
    this.cameraColliders = [];
    this.meta = null;
    this.buildingsData = [];
  }

  async load(chunkPath = './chunks/chunk_0_0') {
    const [meta, buildings, bridges, props, hImg, mImg, orthoTex] = await Promise.all([
      fetch(`${chunkPath}/chunk_meta.json`).then((r) => r.json()),
      fetch(`${chunkPath}/buildings.json`).then((r) => r.json()),
      fetch(`${chunkPath}/bridges.json`).then((r) => r.json()),
      fetch(`${chunkPath}/props_manifest.json`).then((r) => r.json()).catch(() => ({ proceduralProps: [] })),
      loadImage(`${chunkPath}/terrain_height.png`),
      loadImage(`${chunkPath}/surface_mask.png`),
      new THREE.TextureLoader().loadAsync(`${chunkPath}/ortho_texture.jpg`),
    ]);

    this.meta = meta;
    this.size = meta.sizeMeters || 500;
    this.hMin = meta.heightRange?.min ?? -4;
    this.hMax = meta.heightRange?.max ?? 4;
    this.buildingsData = buildings;
    this.heightData = getImageData(hImg);
    this.maskData = getImageData(mImg);
    this.maskImage = mImg;

    this._buildTerrain(orthoTex);
    this._buildBridges(bridges);
    this._buildWindTurbines(meta.windTurbines || []);
    this._buildProps(props.proceduralProps || []);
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

  /** Returns bridge/culvert deck elevation when over a bridge, otherwise terrain height. */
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
    const mat = new THREE.MeshLambertMaterial({ map: orthoTex });
    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.receiveShadow = true;
    this.group.add(this.terrainMesh);
    this.cameraColliders.push(this.terrainMesh);

    // Subtle irrigation water plane inside carved ditches
    const waterGeo = new THREE.PlaneGeometry(this.size, this.size);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshLambertMaterial({ color: 0x2b4a46, transparent: true, opacity: 0.72 });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.y = -1.15;
    this.group.add(water);
  }

  _buildBridges(list) {
    const concreteMat = new THREE.MeshLambertMaterial({ color: 0x9b9d98 });
    const deckMat = new THREE.MeshLambertMaterial({ color: 0x52555a });
    const railMat = new THREE.MeshLambertMaterial({ color: 0xcbd0c8 });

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

      // Deck slab
      const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, len + 2.0), deckMat);
      deck.position.y = deckY - 0.275;
      deck.receiveShadow = true;
      g.add(deck);

      if (item.type === 'culvert') {
        // Half-buried concrete culvert pipe underneath
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, w + 1.8, 12), concreteMat);
        pipe.rotation.z = Math.PI / 2;
        pipe.position.y = deckY - 1.35;
        g.add(pipe);
      } else {
        // Bridge piers
        for (const pz of [-len * 0.32, len * 0.32]) {
          for (const px of [-w * 0.36, w * 0.36]) {
            const pier = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.2, 0.9), concreteMat);
            pier.position.set(px, deckY - 1.8, pz);
            g.add(pier);
          }
        }
        // Knockable guardrails
        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.85, len), railMat);
          rail.position.set(side * (w * 0.5 - 0.2), deckY + 0.42, 0);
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
    const towerMat = new THREE.MeshLambertMaterial({ color: 0xe8ecef });
    const hubMat = new THREE.MeshLambertMaterial({ color: 0xd0d6db });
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
    const barrierMat = new THREE.MeshLambertMaterial({ color: 0xb2b5ae });
    const crateMat = new THREE.MeshLambertMaterial({ color: 0x6f5a3e });
    for (const p of list) {
      const y = this.getGroundHeight(p.x, p.z);
      const mesh = p.kind === 'concrete_barrier'
        ? new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.0, 0.75), barrierMat)
        : new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 1.8), crateMat);
      mesh.position.set(p.x, y + (p.kind === 'concrete_barrier' ? 0.5 : 0.7), p.z);
      mesh.rotation.y = p.rotY || 0;
      this.group.add(mesh);
    }
  }

  update(dt) {
    for (const rotor of this.turbines) rotor.rotation.z -= dt * 1.15;
  }
}
