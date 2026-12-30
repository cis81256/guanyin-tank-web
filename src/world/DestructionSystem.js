import * as THREE from 'three';

function makeBuildingTexture(kind) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (kind === 'rc') {
    // Classic Taiwanese townhouse ceramic tile facade + ground-floor rolling shutter
    ctx.fillStyle = '#d4cec2';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(110,104,96,0.22)';
    for (let y = 0; y < 256; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
    for (let x = 0; x < 256; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke(); }
    // Floor slabs
    ctx.fillStyle = '#9c978d';
    ctx.fillRect(0, 82, 256, 8);
    ctx.fillRect(0, 168, 256, 8);
    // Upper windows with aluminum frames
    for (const wy of [22, 108]) {
      for (const wx of [22, 102, 182]) {
        ctx.fillStyle = '#d8dee4';
        ctx.fillRect(wx - 3, wy - 3, 52, 44);
        ctx.fillStyle = '#253948';
        ctx.fillRect(wx, wy, 46, 38);
        ctx.fillStyle = 'rgba(180,220,245,0.25)';
        ctx.fillRect(wx + 3, wy + 3, 18, 32);
      }
    }
    // Ground floor arcade / metal rolling shutter (鐵捲門)
    ctx.fillStyle = '#5c666e';
    ctx.fillRect(16, 186, 224, 70);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let y = 190; y < 256; y += 6) ctx.fillRect(16, y, 224, 2);
  } else if (kind === 'tin') {
    ctx.fillStyle = '#6c7d8a';
    ctx.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 12) {
      ctx.fillStyle = x % 24 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.18)';
      ctx.fillRect(x, 0, 6, 256);
    }
    // Weathering rust at bottom
    ctx.fillStyle = 'rgba(138,72,38,0.34)';
    ctx.fillRect(0, 198, 256, 58);
  } else {
    ctx.fillStyle = '#9e4d38';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#cab9a2';
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
      const off = (y / 16) % 2 ? 16 : 0;
      for (let x = off; x < 256; x += 32) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 16); ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeShopSignTexture(text, bg, fg = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 192;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 64, 192);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 56, 184);
  ctx.fillStyle = fg;
  ctx.font = 'bold 30px "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  chars.forEach((ch, idx) => ctx.fillText(ch, 32, 34 + idx * 38));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const SHOP_SIGNS = [
  ['觀音五金', '#1e5aa8', '#fff'],
  ['農會超市', '#1f7a3e', '#fff'],
  ['古早便當', '#c9382b', '#ffeb85'],
  ['輪胎保養', '#d97706', '#111'],
  ['冷飲冰品', '#0e7490', '#fff'],
];

export class DestructionSystem {
  constructor(scene, chunkLoader, audio) {
    this.scene = scene;
    this.chunk = chunkLoader;
    this.audio = audio;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.rcMat = new THREE.MeshStandardMaterial({ map: makeBuildingTexture('rc'), roughness: 0.82, metalness: 0.05 });
    this.tinMat = new THREE.MeshStandardMaterial({ map: makeBuildingTexture('tin'), roughness: 0.55, metalness: 0.45 });
    this.brickMat = new THREE.MeshStandardMaterial({ map: makeBuildingTexture('brick'), roughness: 0.9, metalness: 0.04 });
    this.roofMat = new THREE.MeshStandardMaterial({ color: 0x5c6268, roughness: 0.88 });
    this.rubbleMat = new THREE.MeshStandardMaterial({ color: 0x6b6257, roughness: 0.95 });
    this.steelMat = new THREE.MeshStandardMaterial({ color: 0xd8e0e6, roughness: 0.25, metalness: 0.85 });
    this.acMat = new THREE.MeshStandardMaterial({ color: 0xe3e5e0, roughness: 0.7 });
    this.tinRoofMat = new THREE.MeshStandardMaterial({ color: 0x2e6048, roughness: 0.5, metalness: 0.4 });

    this.buildings = [];
    this.debris = [];
    this.sparks = [];
    this.destroyedCount = 0;
  }

  loadBuildings(list) {
    let signIdx = 0;
    for (const b of list) {
      if (!b.pts || b.pts.length < 3) continue;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of b.pts) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      const w = Math.max(1.2, maxX - minX);
      const d = Math.max(1.2, maxZ - minZ);
      const h = b.height || 3.2;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const baseY = this.chunk.getGroundHeight(cx, cz);

      const bGroup = new THREE.Group();
      bGroup.position.set(cx, baseY, cz);

      const mat = !b.destructible ? this.rcMat : (b.material === 'tin' ? this.tinMat : this.brickMat);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [mat, mat, this.roofMat, mat, mat, mat]);
      mesh.position.y = h * 0.5;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      bGroup.add(mesh);
      this.chunk.cameraColliders.push(mesh);

      if (!b.destructible && h >= 6.5) {
        // Taiwanese townhouse rooftop details: corrugated green tin awning + stainless water tower + AC units
        const tinAdd = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 2.2, d * 0.65), this.tinRoofMat);
        tinAdd.position.set(-w * 0.08, h + 1.1, 0);
        tinAdd.castShadow = true;
        bGroup.add(tinAdd);

        // Shiny stainless steel rooftop water tower (不鏽鋼水塔)
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.9, 10), this.steelMat);
        tank.position.set(w * 0.28, h + 1.3, d * 0.22);
        tank.castShadow = true;
        bGroup.add(tank);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.78, 0.35, 10), this.steelMat);
        cap.position.set(w * 0.28, h + 2.4, d * 0.22);
        bGroup.add(cap);

        // AC outdoor units on front wall
        for (const ax of [-w * 0.25, w * 0.25]) {
          const ac = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.65, 0.45), this.acMat);
          ac.position.set(ax, h * 0.48, d * 0.5 + 0.24);
          bGroup.add(ac);
        }

        // Taiwanese vertical commercial signboard (直式招牌)
        if (b.kind === 'commercial' || b.kind === 'apartments') {
          const [txt, bg, fg] = SHOP_SIGNS[signIdx++ % SHOP_SIGNS.length];
          const signMat = new THREE.MeshStandardMaterial({ map: makeShopSignTexture(txt, bg, fg), roughness: 0.4 });
          const sign = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.6, 1.1), signMat);
          sign.position.set(w * 0.5 + 0.65, h * 0.55, d * 0.32);
          bGroup.add(sign);
        }
      } else if (b.destructible && b.kind !== 'low_wall' && b.kind !== 'tin_fence') {
        // Sloped corrugated roof for rural sheds / barns
        const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.22, d + 0.6), this.tinRoofMat);
        roof.position.y = h + 0.14;
        roof.rotation.z = 0.08;
        roof.castShadow = true;
        bGroup.add(roof);
      }

      this.group.add(bGroup);

      const rec = {
        mesh: bGroup,
        destructible: !!b.destructible,
        destroyed: false,
        cx, cz, baseY,
        halfW: w * 0.5,
        halfD: d * 0.5,
        height: h,
        material: b.material || 'rc',
      };
      mesh.userData.building = rec;
      this.buildings.push(rec);
    }
  }

  resolveTankCollision(x, z, radius, speedKmh) {
    let pushX = 0, pushZ = 0, hitRc = false, destroyed = false;
    for (const b of this.buildings) {
      if (b.destroyed) continue;
      const dx = x - b.cx;
      const dz = z - b.cz;
      const ox = b.halfW + radius - Math.abs(dx);
      const oz = b.halfD + radius - Math.abs(dz);
      if (ox > 0 && oz > 0) {
        if (b.destructible && Math.abs(speedKmh) > 15) {
          this.destroyBuilding(b, new THREE.Vector3(x, b.baseY + 1, z));
          destroyed = true;
          continue;
        }
        if (ox < oz) pushX += (dx >= 0 ? ox : -ox);
        else pushZ += (dz >= 0 ? oz : -oz);
        if (!b.destructible) {
          hitRc = true;
          this.spawnSparks(new THREE.Vector3(x - Math.sign(dx) * radius * 0.6, b.baseY + 1.2, z - Math.sign(dz) * radius * 0.6));
          this.audio?.playRcImpact();
        }
      }
    }
    return { hitRc, destroyed, pushX, pushZ };
  }

  handleExplosion(point, ammo, splashRadius) {
    let collapsed = 0;
    for (const b of this.buildings) {
      if (b.destroyed) continue;
      const dx = Math.max(0, Math.abs(point.x - b.cx) - b.halfW);
      const dz = Math.max(0, Math.abs(point.z - b.cz) - b.halfD);
      const dist = Math.hypot(dx, dz);
      if (dist <= splashRadius) {
        if (b.destructible && (ammo === 'HEAT' || ammo === 'HE')) {
          this.destroyBuilding(b, point);
          collapsed++;
        } else if (!b.destructible && dist < 2.5) {
          this.spawnSparks(point);
        }
      }
    }
    return collapsed;
  }

  destroyBuilding(b, impactPoint) {
    if (b.destroyed) return;
    b.destroyed = true;
    b.mesh.visible = false;
    this.destroyedCount++;
    this.audio?.playCollapse();

    const rubble = new THREE.Mesh(
      new THREE.BoxGeometry(b.halfW * 2.05, 0.55, b.halfD * 2.05),
      this.rubbleMat,
    );
    rubble.position.set(b.cx, b.baseY + 0.22, b.cz);
    this.group.add(rubble);

    const chunkMat = b.material === 'tin' ? this.tinMat : this.brickMat;
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.45 + Math.random() * 0.6, 0.35 + Math.random() * 0.4, 0.45 + Math.random() * 0.6),
        chunkMat,
      );
      m.position.set(
        b.cx + (Math.random() - 0.5) * b.halfW * 1.6,
        b.baseY + 0.5 + Math.random() * b.height,
        b.cz + (Math.random() - 0.5) * b.halfD * 1.6,
      );
      const dir = m.position.clone().sub(impactPoint).normalize();
      this.group.add(m);
      this.debris.push({
        mesh: m,
        vel: new THREE.Vector3(dir.x * (5 + Math.random() * 7), 4 + Math.random() * 7, dir.z * (5 + Math.random() * 7)),
        rot: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        life: 3.5 + Math.random() * 1.5,
      });
    }

    const dustMat = new THREE.MeshBasicMaterial({ color: 0xb7ab99, transparent: true, opacity: 0.7 });
    for (let i = 0; i < 10; i++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.9 + Math.random() * 1.1, 6, 6), dustMat.clone());
      d.position.set(b.cx + (Math.random() - 0.5) * b.halfW * 2, b.baseY + 0.8 + Math.random() * 1.5, b.cz + (Math.random() - 0.5) * b.halfD * 2);
      this.group.add(d);
      this.sparks.push({
        mesh: d,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3, 2.2 + Math.random() * 2.5, (Math.random() - 0.5) * 3),
        life: 1.6,
        maxLife: 1.6,
        grow: 2.2,
      });
    }
  }

  spawnSparks(pos) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffc857 });
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), mat);
      s.position.copy(pos);
      this.group.add(s);
      this.sparks.push({
        mesh: s,
        vel: new THREE.Vector3((Math.random() - 0.5) * 10, 3 + Math.random() * 6, (Math.random() - 0.5) * 10),
        life: 0.45,
        maxLife: 0.45,
        grow: 0,
        gravity: true,
      });
    }
  }

  update(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vel.y -= 14 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rot.x * dt;
      d.mesh.rotation.y += d.rot.y * dt;
      const gy = this.chunk.getGroundHeight(d.mesh.position.x, d.mesh.position.z) + 0.2;
      if (d.mesh.position.y < gy) {
        d.mesh.position.y = gy;
        d.vel.multiplyScalar(0.35);
        d.vel.y = Math.abs(d.vel.y) * 0.2;
      }
      if (d.life <= 0) {
        this.group.remove(d.mesh);
        this.debris.splice(i, 1);
      }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.gravity) s.vel.y -= 16 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      if (s.grow) s.mesh.scale.addScalar(s.grow * dt);
      if (s.mesh.material.transparent) s.mesh.material.opacity = Math.max(0, (s.life / s.maxLife) * 0.7);
      if (s.life <= 0) {
        this.group.remove(s.mesh);
        this.sparks.splice(i, 1);
      }
    }
  }
}
