import * as THREE from 'three';

function makeBuildingTexture(kind) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (kind === 'rc') {
    ctx.fillStyle = '#aeb3b6';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(70,76,82,0.35)';
    for (let y = 0; y < 128; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke(); }
    for (let x = 0; x < 128; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 128); ctx.stroke(); }
    ctx.fillStyle = '#33424d';
    for (let y = 20; y < 110; y += 36) {
      for (let x = 10; x < 115; x += 32) ctx.fillRect(x, y, 16, 18);
    }
  } else if (kind === 'tin') {
    ctx.fillStyle = '#6f7e8a';
    ctx.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 8) {
      ctx.fillStyle = x % 16 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.16)';
      ctx.fillRect(x, 0, 4, 128);
    }
    ctx.fillStyle = 'rgba(138,76,42,0.28)';
    ctx.fillRect(0, 96, 128, 32);
  } else {
    ctx.fillStyle = '#9c4b37';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#cbbba6';
    ctx.lineWidth = 2;
    for (let y = 0; y < 128; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
      const off = (y / 16) % 2 ? 16 : 0;
      for (let x = off; x < 128; x += 32) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 16); ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class DestructionSystem {
  constructor(scene, chunkLoader, audio) {
    this.scene = scene;
    this.chunk = chunkLoader;
    this.audio = audio;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.rcMat = new THREE.MeshLambertMaterial({ map: makeBuildingTexture('rc') });
    this.tinMat = new THREE.MeshLambertMaterial({ map: makeBuildingTexture('tin') });
    this.brickMat = new THREE.MeshLambertMaterial({ map: makeBuildingTexture('brick') });
    this.roofMat = new THREE.MeshLambertMaterial({ color: 0x585e64 });
    this.rubbleMat = new THREE.MeshLambertMaterial({ color: 0x6b6257 });

    this.buildings = [];
    this.debris = [];
    this.sparks = [];
    this.destroyedCount = 0;
  }

  loadBuildings(list) {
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

      const mat = !b.destructible ? this.rcMat : (b.material === 'tin' ? this.tinMat : this.brickMat);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [mat, mat, this.roofMat, mat, mat, mat]);
      mesh.position.set(cx, baseY + h * 0.5, cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.chunk.cameraColliders.push(mesh);

      const rec = {
        mesh,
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

  /** Resolves tank collision against buildings; returns { hitRc, destroyed, pushX, pushZ }. */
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

  /** Projectile hit or splash against buildings. */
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

    // Low rubble pile
    const rubble = new THREE.Mesh(
      new THREE.BoxGeometry(b.halfW * 2.05, 0.55, b.halfD * 2.05),
      this.rubbleMat,
    );
    rubble.position.set(b.cx, b.baseY + 0.22, b.cz);
    this.group.add(rubble);

    // Debris chunks + dust puffs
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

    // Dust puffs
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
