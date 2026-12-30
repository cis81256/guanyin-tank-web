import * as THREE from 'three';
import { createTankModel } from '../tank/TankModel.js';

export const AMMO_TYPES = {
  APFSDS: { key: 'APFSDS', label: 'APFSDS 穿甲', speed: 240, damage: 100, splash: 2.2, reload: 2.4, color: 0xffe484 },
  HEAT: { key: 'HEAT', label: 'HEAT 破甲', speed: 170, damage: 85, splash: 6.5, reload: 2.8, color: 0xff8c42 },
  HE: { key: 'HE', label: 'HE 高爆', speed: 135, damage: 65, splash: 12.0, reload: 3.1, color: 0xff4d4d },
};

export class CombatSystem {
  constructor(scene, chunkLoader, destruction, audio) {
    this.scene = scene;
    this.chunk = chunkLoader;
    this.destruction = destruction;
    this.audio = audio;

    this.ammo = 'APFSDS';
    this.reloadLeft = 0;
    this.projectiles = [];
    this.effects = [];
    this.targets = [];
    this.shots = 0;
    this.hits = 0;
    this.kills = 0;
  }

  setAmmo(key) {
    if (AMMO_TYPES[key]) this.ammo = key;
  }

  spawnTargets(spawns) {
    for (const t of this.targets) this.scene.remove(t.root);
    this.targets = [];
    this.shots = 0;
    this.hits = 0;
    this.kills = 0;

    for (const sp of spawns) {
      let root;
      if (sp.type === 'bunker_target') {
        root = new THREE.Group();
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(6, 2.4, 4.8),
          new THREE.MeshLambertMaterial({ color: 0x7c7668 }),
        );
        box.position.y = 1.2;
        root.add(box);
        const slit = new THREE.Mesh(
          new THREE.BoxGeometry(3.2, 0.45, 0.2),
          new THREE.MeshBasicMaterial({ color: 0x151515 }),
        );
        slit.position.set(0, 1.5, 2.45);
        root.add(slit);
      } else {
        const tm = createTankModel(0x7c4a38, 0x62392b);
        root = tm.root;
      }
      const y = this.chunk.getGroundHeight(sp.x, sp.z);
      root.position.set(sp.x, y, sp.z);
      this.scene.add(root);

      this.targets.push({
        id: sp.id,
        type: sp.type,
        root,
        x: sp.x,
        z: sp.z,
        baseX: sp.x,
        baseZ: sp.z,
        patrol: !!sp.patrol,
        phase: Math.random() * Math.PI * 2,
        hp: sp.type === 'bunker_target' ? 120 : 100,
        alive: true,
      });
    }
  }

  fire(muzzlePos, dir, owner = 'local', ammoKey = this.ammo) {
    if (owner === 'local' && this.reloadLeft > 0) return false;
    const spec = AMMO_TYPES[ammoKey] || AMMO_TYPES.APFSDS;
    if (owner === 'local') {
      this.reloadLeft = spec.reload;
      this.shots++;
    }
    this.audio?.playFire(spec.key);

    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 6, 6),
      new THREE.MeshBasicMaterial({ color: spec.color }),
    );
    mesh.position.copy(muzzlePos);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      pos: muzzlePos.clone(),
      vel: dir.clone().normalize().multiplyScalar(spec.speed),
      spec,
      owner,
      life: 4.0,
    });
    this._spawnExplosion(muzzlePos, 1.1, 0xffd275, 0.2);
    return true;
  }

  update(dt, rivalTank = null, onPvpHit = null) {
    if (this.reloadLeft > 0) this.reloadLeft = Math.max(0, this.reloadLeft - dt);

    // Move patrolling enemy target tanks
    for (const t of this.targets) {
      if (!t.alive || !t.patrol) continue;
      t.phase += dt * 0.55;
      t.x = t.baseX + Math.sin(t.phase) * 26;
      const y = this.chunk.getGroundHeight(t.x, t.z);
      t.root.position.set(t.x, y, t.z);
      t.root.rotation.y = Math.cos(t.phase) >= 0 ? -Math.PI / 2 : Math.PI / 2;
    }

    // Step projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vel.y -= 9.81 * dt * 0.55; // arcade light gravity
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      let hit = false;
      const gy = this.chunk.getGroundHeight(p.pos.x, p.pos.z);
      if (p.pos.y <= gy) {
        p.pos.y = gy;
        hit = true;
      }

      // Direct target check
      if (!hit) {
        for (const t of this.targets) {
          if (!t.alive) continue;
          const dist = Math.hypot(p.pos.x - t.x, p.pos.z - t.z);
          if (dist < 3.6 && Math.abs(p.pos.y - (t.root.position.y + 1.3)) < 2.4) {
            hit = true;
            break;
          }
        }
      }

      // Direct PvP rival tank check
      if (!hit && rivalTank && p.owner === 'local') {
        const dist = p.pos.distanceTo(rivalTank.pos);
        if (dist < 3.8) hit = true;
      }

      // Direct building check
      if (!hit) {
        for (const b of this.destruction.buildings) {
          if (b.destroyed) continue;
          if (
            Math.abs(p.pos.x - b.cx) <= b.halfW &&
            Math.abs(p.pos.z - b.cz) <= b.halfD &&
            p.pos.y <= b.baseY + b.height
          ) {
            hit = true;
            break;
          }
        }
      }

      if (hit || p.life <= 0) {
        if (hit) this._detonate(p, rivalTank, onPvpHit);
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Update explosion spheres
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= dt;
      const k = 1 - Math.max(0, fx.life / fx.maxLife);
      fx.mesh.scale.setScalar(1 + k * fx.grow);
      fx.mesh.material.opacity = Math.max(0, (1 - k) * 0.85);
      if (fx.life <= 0) {
        this.scene.remove(fx.mesh);
        this.effects.splice(i, 1);
      }
    }
  }

  _detonate(p, rivalTank, onPvpHit) {
    const { spec, pos, owner } = p;
    this._spawnExplosion(pos, spec.splash * 0.45, spec.color, 0.55);
    this.audio?.playExplosion(spec.key === 'HE');
    this.destruction.handleExplosion(pos, spec.key, spec.splash);

    let scoredHit = false;
    for (const t of this.targets) {
      if (!t.alive) continue;
      const d = Math.hypot(pos.x - t.x, pos.z - t.z);
      if (d <= spec.splash + 2.2) {
        scoredHit = true;
        const dmg = d < 3.5 ? spec.damage : spec.damage * Math.max(0.35, 1 - d / (spec.splash + 2.2));
        t.hp -= dmg;
        if (t.hp <= 0) {
          t.alive = false;
          this.kills++;
          t.root.traverse((o) => {
            if (o.isMesh) o.material = new THREE.MeshLambertMaterial({ color: 0x22201e });
          });
          t.root.rotation.z = 0.25;
          t.root.position.y -= 0.25;
          this._spawnExplosion(t.root.position.clone().add(new THREE.Vector3(0, 1.5, 0)), 3.2, 0xff7b29, 0.9);
        }
      }
    }

    if (rivalTank && owner === 'local') {
      const d = Math.hypot(pos.x - rivalTank.pos.x, pos.z - rivalTank.pos.z);
      if (d <= spec.splash + 2.5) {
        scoredHit = true;
        const dmg = Math.round(spec.damage * (d < 3.5 ? 0.5 : 0.3));
        onPvpHit?.(dmg);
      }
    }

    if (scoredHit && owner === 'local') this.hits++;
  }

  _spawnExplosion(pos, grow, color, duration) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 10, 8),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }),
    );
    m.position.copy(pos);
    this.scene.add(m);
    this.effects.push({ mesh: m, life: duration, maxLife: duration, grow });
  }

  get aliveTargetsCount() {
    return this.targets.filter((t) => t.alive).length;
  }
}
