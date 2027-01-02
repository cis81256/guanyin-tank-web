import * as THREE from 'three';
import { createTankModel } from './TankModel.js';

const MAX_ROAD_SPEED = 14.5; // m/s (~52.2 km/h)
const MAX_REV_SPEED = 5.5;
const BASE_ACCEL = 6.2;

export class TankController {
  constructor(scene, chunkLoader, destruction, audio, { spawn = { x: 0, z: 100, yaw: 0 }, color = 0x4b5838 } = {}) {
    this.scene = scene;
    this.chunk = chunkLoader;
    this.destruction = destruction;
    this.audio = audio;

    this.model = createTankModel(color);
    this.scene.add(this.model.root);

    this.pos = new THREE.Vector3(spawn.x, chunkLoader.getGroundHeight(spawn.x, spawn.z), spawn.z);
    this.hullYaw = spawn.yaw || 0;
    this.turretRelYaw = 0;
    this.gunPitch = 0;
    this.speed = 0;
    this.rpmRatio = 0;
    this.surface = 'road';
    this.sink = 0;
    this.hp = 100;
    this.maxHp = 100;

    // Driver view mode: 'third' | 'first'
    this.driverView = 'third';
    this.orbitYaw = 0;
    this.orbitPitch = 0.22;
    this.camCurrent = new THREE.Vector3(spawn.x, this.pos.y + 5, spawn.z + 12);
    this.shake = 0;
    this.suspPitch = 0;
    this.suspRoll = 0;
    this.barrelRecoil = 0;
    this.prevSpeed = 0;
    this.bumpT = 0;
    this.raycaster = new THREE.Raycaster();

    // Stats for grading
    this.mudTime = 0;
    this.mudDist = 0;
    this.maxSpeedKmh = 0;
    this.mudParticles = [];
    this.mudMat = new THREE.MeshBasicMaterial({ color: 0x4e3922 });
    this.sandMat = new THREE.MeshBasicMaterial({ color: 0xd6c092 });
    this.foamMat = new THREE.MeshBasicMaterial({ color: 0xe6f7ff });
    this.dustMat = new THREE.MeshBasicMaterial({ color: 0x9e9a8e });
    this.mudAcc = 0;

    // Ground track tread marks pool (leaves realistic dual rubber/mud tracks on the ground as tank drives!)
    this.trackMarks = [];
    this.trackMarkGeo = new THREE.PlaneGeometry(0.72, 1.35);
    this.trackMarkGeo.rotateX(-Math.PI / 2);
    this.trackMarkMat = new THREE.MeshBasicMaterial({ color: 0x1e1d1a, transparent: true, opacity: 0.42, depthWrite: false });
    this.trackDistAcc = 0;

    // Gunner CM-11 3-Optic System (DAY 3x/10x, CVTTS W-HOT/B-HOT 3x/10x, GAS 8x)
    this.opticMode = 'DAY';
    this.opticZoom = 3;
    this.thermalPolarity = 'WHITE_HOT';

    this.syncModel();
  }

  reset(spawn) {
    this.pos.set(spawn.x, this.chunk.getGroundHeight(spawn.x, spawn.z), spawn.z);
    this.hullYaw = spawn.yaw || 0;
    this.turretRelYaw = 0;
    this.gunPitch = 0;
    this.speed = 0;
    this.hp = 100;
    this.mudTime = 0;
    this.mudDist = 0;
    this.maxSpeedKmh = 0;
    this.syncModel();
  }

  setOpticMode(m) {
    if (!['DAY', 'CVTTS', 'GAS'].includes(m)) return;
    this.opticMode = m;
    if (m === 'GAS') this.opticZoom = 8;
    else if (this.opticZoom === 8) this.opticZoom = 3;
  }

  cycleOpticMode() {
    const order = ['DAY', 'CVTTS', 'GAS'];
    this.setOpticMode(order[(order.indexOf(this.opticMode) + 1) % order.length]);
    return this.opticMode;
  }

  toggleZoom() {
    if (this.opticMode === 'GAS') return 8;
    this.opticZoom = this.opticZoom === 3 ? 10 : 3;
    return this.opticZoom;
  }

  toggleThermalPolarity() {
    this.thermalPolarity = this.thermalPolarity === 'WHITE_HOT' ? 'BLACK_HOT' : 'WHITE_HOT';
    return this.thermalPolarity;
  }

  getGunnerFov() {
    if (this.opticMode === 'GAS') return 8.5;
    return this.opticZoom === 10 ? 7.0 : 22.0;
  }

  toggleDriverView() {
    this.driverView = this.driverView === 'third' ? 'first' : 'third';
    return this.driverView;
  }

  orbitDriverCamera(dx, dy) {
    if (this.driverView !== 'third') return;
    this.orbitYaw -= dx * 0.005;
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.004, 0.05, 0.95);
  }

  aimTurret(deltaYaw, deltaPitch) {
    this.turretRelYaw -= deltaYaw;
    while (this.turretRelYaw > Math.PI) this.turretRelYaw -= Math.PI * 2;
    while (this.turretRelYaw < -Math.PI) this.turretRelYaw += Math.PI * 2;
    this.gunPitch = THREE.MathUtils.clamp(this.gunPitch + deltaPitch, -0.14, 0.34);
  }

  triggerFireRecoil() {
    this.shake = Math.max(this.shake, 0.42);
    this.barrelRecoil = 1.0;
    this.suspPitch += 0.045 * Math.cos(this.turretRelYaw);
    this.suspRoll += 0.035 * Math.sin(this.turretRelYaw);
  }

  update(dt, input, canDrive = true) {
    this.surface = this.chunk.sampleSurface(this.pos.x, this.pos.z);
    const inMud = this.surface === 'mud' || this.surface === 'water';
    const onSand = this.surface === 'sand';

    const speedMul = this.surface === 'road' ? 1.0 : (onSand ? 0.68 : (this.surface === 'mud' ? 0.40 : (this.surface === 'water' ? 0.32 : 0.80)));
    const accelMul = inMud ? 0.50 : (onSand ? 0.76 : (this.surface === 'road' ? 1.0 : 0.85));

    const keyThrottle = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const keySteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const throttle = canDrive ? THREE.MathUtils.clamp(keyThrottle || (input.joyThrottle || 0), -1, 1) : 0;
    const steer = canDrive ? THREE.MathUtils.clamp(keySteer || (input.joySteer || 0), -1, 1) : 0;

    // Differential track steering & neutral pivot turn (supports smooth analog joystick)
    const turnRate = (Math.abs(this.speed) < 0.8 ? 1.05 : 0.82) * (inMud ? 0.65 : 1.0);
    this.hullYaw += steer * turnRate * dt;

    const maxFwd = MAX_ROAD_SPEED * speedMul;
    const maxRev = MAX_REV_SPEED * speedMul;
    const targetSpeed = throttle > 0 ? maxFwd * throttle : throttle < 0 ? maxRev * throttle : 0;
    const accel = (Math.abs(throttle) < 0.05 ? 4.2 : BASE_ACCEL * accelMul);
    const step = accel * dt;
    this.speed += THREE.MathUtils.clamp(targetSpeed - this.speed, -step, step);

    const fx = -Math.sin(this.hullYaw);
    const fz = -Math.cos(this.hullYaw);
    const halfBound = this.chunk.size * 0.5 - 8;
    let nx = THREE.MathUtils.clamp(this.pos.x + fx * this.speed * dt, -halfBound, halfBound);
    let nz = THREE.MathUtils.clamp(this.pos.z + fz * this.speed * dt, -halfBound, halfBound);

    // Prevent driving into deep Taiwan Strait (allow shallow surf wading up to -28m past shoreline)
    const coastOff = this.chunk.meta?.coastOffset;
    if (coastOff != null) {
      const dCoast = (nx + nz) * Math.SQRT1_2 - coastOff;
      if (dCoast < -28) {
        const push = (-28 - dCoast) * Math.SQRT1_2;
        nx += push;
        nz += push;
        this.speed *= 0.6;
      }
    }

    const speedKmh = Math.abs(this.speed) * 3.6;
    if (speedKmh > this.maxSpeedKmh) this.maxSpeedKmh = speedKmh;

    // Building collisions & destructible ramming
    const col = this.destruction.resolveTankCollision(nx, nz, 2.6, speedKmh);
    this.pos.x = nx + col.pushX;
    this.pos.z = nz + col.pushZ;
    if (col.hitRc) {
      this.speed = -this.speed * 0.25;
      this.shake = Math.max(this.shake, 0.45);
    }
    if (col.destroyed) {
      this.speed *= 0.78;
      this.shake = Math.max(this.shake, 0.3);
    }

    // Bridge guardrails & knockable utility poles / trees (prevents clipping through tank!)
    if (this.chunk.checkGuardrailKnock(this.pos, speedKmh)) {
      this.audio?.playRcImpact();
    }
    if (this.chunk.checkKnockables && this.chunk.checkKnockables(this.pos, fx, fz)) {
      this.speed *= 0.88;
      this.shake = Math.max(this.shake, 0.22);
      this.audio?.playRcImpact();
    }

    // Sink in mud + mud spray particles
    const targetSink = inMud ? 0.15 : 0;
    this.sink += (targetSink - this.sink) * Math.min(1, dt * 6);
    const tileY = this.googleTiles?.getGroundHeight(this.pos.x, this.pos.z);
    const rawGroundY = tileY != null ? tileY : this.chunk.getGroundHeight(this.pos.x, this.pos.z, this.pos.y);
    // Smooth elevation clamp: never teleport vertically onto a bridge/ramp from the side
    const maxStep = Math.max(0.35, Math.abs(this.speed) * dt * 0.45 + 0.15);
    const targetY = rawGroundY - this.sink;
    if (targetY > this.pos.y + maxStep) {
      this.pos.y += maxStep;
    } else {
      this.pos.y = targetY;
    }

    // Track tread marks & rear track dust/sand/mud spray (gives unmistakable moving-track feedback!)
    const moveStep = Math.abs(this.speed) * dt + Math.abs(steer) * dt * 1.4;
    if (moveStep > 0.01) {
      this.trackDistAcc += moveStep;
      if (this.trackDistAcc >= 1.15) {
        this.trackDistAcc = 0;
        this._stampTrackMarks(fx, fz);
      }
      if (inMud) {
        this.mudTime += dt;
        this.mudDist += Math.abs(this.speed) * dt;
      }
      this.mudAcc += dt * (inMud || onSand ? (9 + Math.abs(this.speed) * 3) : (4 + Math.abs(this.speed) * 1.5));
      while (this.mudAcc >= 1) {
        this.mudAcc -= 1;
        const pMat = this.surface === 'water' ? this.foamMat : (onSand ? this.sandMat : (inMud ? this.mudMat : this.dustMat));
        this._spawnMudSpray(fx, fz, pMat);
      }
    }

    this.rpmRatio = THREE.MathUtils.clamp(Math.abs(this.speed) / MAX_ROAD_SPEED + Math.abs(steer) * 0.25, 0, 1);
    this.shake = Math.max(0, this.shake - dt * 1.8);

    // Suspension pitch/roll (acceleration squat, braking nose-dive, terrain & mud bounce)
    const accelVal = (this.speed - this.prevSpeed) / Math.max(dt, 1e-4);
    this.prevSpeed = this.speed;
    this.bumpT += dt * (1.2 + Math.abs(this.speed) * 0.9);
    const bumpAmp = inMud ? 0.022 : (this.surface === 'road' ? 0.004 : 0.012);
    const movingFactor = Math.min(1, Math.abs(this.speed) / 6);
    const targetPitch = THREE.MathUtils.clamp(accelVal * 0.006, -0.055, 0.055) + Math.sin(this.bumpT * 2.4) * bumpAmp * movingFactor;
    const targetRoll = THREE.MathUtils.clamp(steer * movingFactor * 0.035, -0.05, 0.05) + Math.cos(this.bumpT * 1.9) * bumpAmp * movingFactor;
    this.suspPitch += (targetPitch - this.suspPitch) * Math.min(1, dt * 7);
    this.suspRoll += (targetRoll - this.suspRoll) * Math.min(1, dt * 7);
    this.barrelRecoil *= Math.exp(-dt * 7.5);

    // Differential left/right track animation (forward, reverse & neutral pivot turn)
    if (this.model.animateTracks) {
      const turnLinear = steer * turnRate * 2.2;
      this.model.animateTracks(dt, this.speed - turnLinear, this.speed + turnLinear);
    }

    this._updateMudParticles(dt);
    this.syncModel();
    this.audio?.update(dt, { speedKmh, rpmRatio: this.rpmRatio, throttle, surface: this.surface });
  }

  _stampTrackMarks(fx, fz) {
    const rx = Math.cos(this.hullYaw), rz = -Math.sin(this.hullYaw);
    for (const side of [-1.48, 1.48]) {
      const mx = this.pos.x - fx * 1.8 + rx * side;
      const mz = this.pos.z - fz * 1.8 + rz * side;
      const m = new THREE.Mesh(this.trackMarkGeo, this.trackMarkMat);
      m.position.set(mx, this.pos.y + this.sink + 0.12, mz);
      m.rotation.y = this.hullYaw;
      this.scene.add(m);
      this.trackMarks.push(m);
      if (this.trackMarks.length > 160) {
        const old = this.trackMarks.shift();
        this.scene.remove(old);
      }
    }
  }

  _spawnMudSpray(fx, fz, mat = this.mudMat) {
    const rx = Math.cos(this.hullYaw), rz = -Math.sin(this.hullYaw);
    const side = Math.random() > 0.5 ? 1.8 : -1.8;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), mat);
    m.position.set(
      this.pos.x - fx * 3.1 + rx * side + (Math.random() - 0.5) * 0.3,
      this.pos.y + 0.35,
      this.pos.z - fz * 3.1 + rz * side + (Math.random() - 0.5) * 0.3,
    );
    this.scene.add(m);
    this.mudParticles.push({
      mesh: m,
      vel: new THREE.Vector3(-fx * 3.5 + (Math.random() - 0.5) * 2.2, 2.2 + Math.random() * 2.5, -fz * 3.5 + (Math.random() - 0.5) * 2.2),
      life: 0.65,
    });
  }

  _updateMudParticles(dt) {
    for (let i = this.mudParticles.length - 1; i >= 0; i--) {
      const p = this.mudParticles[i];
      p.life -= dt;
      p.vel.y -= 12 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.mudParticles.splice(i, 1);
      }
    }
  }

  syncModel() {
    this.model.root.position.copy(this.pos);
    this.model.root.rotation.order = 'YXZ';
    this.model.root.rotation.set(this.suspPitch, this.hullYaw, this.suspRoll);
    this.model.turret.rotation.y = this.turretRelYaw;
    this.model.barrelPivot.rotation.x = this.gunPitch;
    if (this.model.barrel) {
      this.model.barrel.position.z = this.barrelRecoil * 0.45 + (this.model.barrel.userData.baseZ ?? (this.model.barrel.userData.baseZ = this.model.barrel.position.z));
    }
    this.model.root.updateMatrixWorld(true);
  }

  getMuzzleWorld() {
    const pos = new THREE.Vector3();
    const dir = new THREE.Vector3(0, 0, -1);
    this.model.muzzlePoint.getWorldPosition(pos);
    const q = new THREE.Quaternion();
    this.model.barrelPivot.getWorldQuaternion(q);
    dir.applyQuaternion(q).normalize();
    return { pos, dir };
  }

  updateCamera(camera, role, dt) {
    const shakeX = (Math.random() - 0.5) * this.shake * 0.35;
    const shakeY = (Math.random() - 0.5) * this.shake * 0.35;

    if (role === 'gunner') {
      // Independent CM-11 3-Optic Turret Sight (DAY 3x/10x, CVTTS 3x/10x, GAS 8x)
      const sightPos = new THREE.Vector3(0.55, 0.55, -1.65);
      this.model.turret.localToWorld(sightPos);
      const q = new THREE.Quaternion();
      this.model.barrelPivot.getWorldQuaternion(q);
      camera.fov = this.getGunnerFov();
      camera.updateProjectionMatrix();
      camera.position.copy(sightPos);
      camera.position.x += shakeX * 0.4;
      camera.position.y += shakeY * 0.4;
      camera.quaternion.copy(q);
      return;
    }

    camera.fov = 60;
    camera.updateProjectionMatrix();

    if (this.driverView === 'first') {
      // Driver front armor periscope
      const pPos = new THREE.Vector3(0, 1.68, -2.75);
      this.model.root.localToWorld(pPos);
      const look = new THREE.Vector3(0, 1.55, -35);
      this.model.root.localToWorld(look);
      camera.position.copy(pPos);
      camera.position.y += shakeY * 0.25;
      camera.lookAt(look);
    } else {
      // 3rd-person damped chase camera (~10m back, 4.5m high) + RMB 360° orbit + anti-wall raycast
      const yaw = this.hullYaw + this.orbitYaw;
      const dist = 10.2;
      const height = 4.5 + Math.sin(this.orbitPitch) * 3.5;
      const target = new THREE.Vector3(this.pos.x, this.pos.y + 1.8, this.pos.z);
      const desired = new THREE.Vector3(
        target.x + Math.sin(yaw) * dist,
        target.y + height,
        target.z + Math.cos(yaw) * dist,
      );

      // Raycast anti-clip against buildings & terrain
      const dir = desired.clone().sub(target);
      const maxD = dir.length();
      dir.normalize();
      this.raycaster.set(target, dir);
      this.raycaster.far = maxD;
      const hits = this.raycaster.intersectObjects(this.chunk.cameraColliders, false);
      if (hits.length > 0 && hits[0].distance > 2.2) {
        desired.copy(target).addScaledVector(dir, hits[0].distance - 0.6);
      }
      const minY = this.chunk.getGroundHeight(desired.x, desired.z) + 1.0;
      if (desired.y < minY) desired.y = minY;

      this.camCurrent.lerp(desired, 1 - Math.exp(-dt * 8));
      camera.position.copy(this.camCurrent);
      camera.position.x += shakeX;
      camera.position.y += shakeY;
      camera.lookAt(target);
    }
  }
}
