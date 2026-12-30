import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import './style.css';
import { ChunkLoader } from './world/ChunkLoader.js';
import { DestructionSystem } from './world/DestructionSystem.js';
import { TankController } from './tank/TankController.js';
import { preloadTankModel } from './tank/TankModel.js';
import { TankAudio } from './audio/TankAudio.js';
import { CombatSystem } from './combat/CombatSystem.js';
import { Multiplayer } from './net/Multiplayer.js';
import { HudManager } from './ui/HudManager.js';
import { ResultModal } from './ui/ResultModal.js';

const MATCH_TIME = 120;

const viewport = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb8cad8);
scene.fog = new THREE.FogExp2(0xb8cad8, 0.0022);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.3, 1200);
scene.add(new THREE.HemisphereLight(0xeef5ff, 0x4c5838, 0.95));
const sun = new THREE.DirectionalLight(0xfff4df, 2.1);
sun.position.set(-70, 110, 55);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 320;
sun.shadow.camera.left = -85;
sun.shadow.camera.right = 85;
sun.shadow.camera.top = 85;
sun.shadow.camera.bottom = -85;
sun.shadow.bias = -0.0008;
scene.add(sun);
scene.add(sun.target);

const audio = new TankAudio();
const chunk = new ChunkLoader(scene);
const destruction = new DestructionSystem(scene, chunk, audio);
const combat = new CombatSystem(scene, chunk, destruction, audio);
const hud = new HudManager();

let tank = null;
let rivalTank = null;
let mode = 'coop';
let role = 'driver';
let running = false;
let timeLeft = MATCH_TIME;
let netAcc = 0;

const input = { forward: false, backward: false, left: false, right: false };
let cruiseActive = false;
const isTouchDevice = () => (
  window.matchMedia('(pointer: coarse)').matches ||
  'ontouchstart' in window ||
  navigator.maxTouchPoints > 0 ||
  window.innerWidth <= 960
);
const mobileControlsEl = document.getElementById('mobile-controls');
const touchFireEl = document.getElementById('touch-fire');
const touchCruiseEl = document.getElementById('touch-cruise');

function syncMobileControlsVisibility() {
  if (mobileControlsEl) {
    mobileControlsEl.classList.toggle('active', isTouchDevice() && running);
  }
}

function fireCurrentGun() {
  if (!running || !tank) return;
  audio.init();
  const { pos, dir } = tank.getMuzzleWorld();
  if (combat.fire(pos, dir, 'local', combat.ammo)) {
    tank.shake = Math.max(tank.shake, 0.35);
    mp.send({ type: 'fire', pos: pos.toArray(), dir: dir.toArray(), ammo: combat.ammo });
  }
}

const mp = new Multiplayer(
  (msg) => handleNetMessage(msg),
  (status) => hud.setNetStatus(status),
);

const resultModal = new ResultModal(() => startMatch());

function handleNetMessage(msg) {
  if (!tank) return;
  if (mode === 'coop') {
    if (msg.type === 'hull' && role === 'gunner') {
      tank.pos.set(msg.x, msg.y, msg.z);
      tank.hullYaw = msg.hullYaw;
      tank.speed = msg.speed;
      tank.surface = msg.surface;
      timeLeft = msg.timeLeft;
      tank.syncModel();
    } else if (msg.type === 'turret' && role === 'driver') {
      tank.turretRelYaw = msg.turretRelYaw;
      tank.gunPitch = msg.gunPitch;
      tank.syncModel();
    } else if (msg.type === 'fire') {
      combat.fire(new THREE.Vector3(...msg.pos), new THREE.Vector3(...msg.dir), 'remote', msg.ammo);
    }
  } else if (mode === 'pvp' && rivalTank) {
    if (msg.type === 'pvp_state') {
      rivalTank.pos.set(msg.x, msg.y, msg.z);
      rivalTank.hullYaw = msg.hullYaw;
      rivalTank.turretRelYaw = msg.turretRelYaw;
      rivalTank.gunPitch = msg.gunPitch;
      rivalTank.hp = msg.hp;
      rivalTank.syncModel();
    } else if (msg.type === 'fire') {
      combat.fire(new THREE.Vector3(...msg.pos), new THREE.Vector3(...msg.dir), 'remote', msg.ammo);
    } else if (msg.type === 'pvp_hit') {
      tank.hp = Math.max(0, tank.hp - msg.dmg);
      tank.shake = 0.6;
      if (tank.hp <= 0 && running) finishMatch();
    }
  }
}

async function boot() {
  const [{ meta, buildings }] = await Promise.all([
    chunk.load('./chunks/chunk_0_0'),
    preloadTankModel('./models/cm11.glb'),
  ]);
  destruction.loadBuildings(buildings);
  tank = new TankController(scene, chunk, destruction, audio, { spawn: meta.playerSpawn });
  combat.spawnTargets(meta.enemySpawns || []);

  // Lobby bindings
  document.getElementById('btn-start-game').addEventListener('click', () => {
    mode = document.getElementById('sel-mode').value;
    role = document.getElementById('sel-role').value;
    const netType = document.getElementById('sel-net').value;
    const room = (document.getElementById('inp-room').value || 'guanyin01').trim();

    if (netType === 'broadcast') mp.connectBroadcast(room);
    else if (netType === 'peer_host') mp.hostPeer(room);
    else if (netType === 'peer_join') mp.joinPeer(room);
    else { mp.disconnect(); hud.setNetStatus('單人本機模式'); }

    document.getElementById('lobby-overlay').classList.add('hidden');
    audio.init();
    startMatch();
  });

  // HUD controls
  hud.el.viewBtn.addEventListener('click', () => tank.toggleDriverView());
  hud.el.roleBtn.addEventListener('click', () => { role = role === 'driver' ? 'gunner' : 'driver'; });
  document.getElementById('btn-finish-now').addEventListener('click', () => finishMatch());
  hud.el.muteBtn.addEventListener('click', () => {
    const m = audio.toggleMute();
    hud.el.muteBtn.textContent = m ? '🔇 靜音' : '🔊 音效';
  });
  for (const btn of hud.el.ammoRow.querySelectorAll('button')) {
    btn.addEventListener('click', () => combat.setAmmo(btn.dataset.ammo));
  }

  bindInputs();
  animate();
}

function startMatch() {
  timeLeft = MATCH_TIME;
  running = true;
  cruiseActive = false;
  input.forward = input.backward = input.left = input.right = false;
  touchCruiseEl?.classList.remove('cruise-on');
  syncMobileControlsVisibility();
  if (mode === 'pvp') {
    const spawns = chunk.meta.pvpSpawns || [{ x: -12, z: 140, yaw: 0 }, { x: 96, z: -140, yaw: Math.PI }];
    const myIdx = role === 'driver' ? 0 : 1;
    tank.reset(spawns[myIdx]);
    if (!rivalTank) {
      rivalTank = new TankController(scene, chunk, destruction, null, { spawn: spawns[1 - myIdx], color: 0x7c4536 });
    } else {
      rivalTank.model.root.visible = true;
      rivalTank.reset(spawns[1 - myIdx]);
    }
    combat.spawnTargets([]);
  } else {
    if (rivalTank) rivalTank.model.root.visible = false;
    tank.reset(chunk.meta.playerSpawn);
    combat.spawnTargets(chunk.meta.enemySpawns || []);
  }
}

function finishMatch() {
  if (!running) return;
  running = false;
  cruiseActive = false;
  input.forward = input.backward = input.left = input.right = false;
  touchCruiseEl?.classList.remove('cruise-on');
  syncMobileControlsVisibility();
  if (document.pointerLockElement) document.exitPointerLock?.();
  resultModal.show({
    mode,
    shots: combat.shots,
    hits: combat.hits,
    kills: mode === 'pvp' ? (rivalTank && rivalTank.hp <= 0 ? 1 : 0) : combat.kills,
    totalTargets: mode === 'pvp' ? 1 : combat.targets.length,
    timeLeft,
    timeLimit: MATCH_TIME,
    mudTime: tank.mudTime,
    mudDist: tank.mudDist,
    maxSpeedKmh: tank.maxSpeedKmh,
    buildingsDestroyed: destruction.destroyedCount,
    isMultiplayer: mp.connected,
  });
}

function bindInputs() {
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyW') input.forward = true;
    if (e.code === 'KeyS') input.backward = true;
    if (e.code === 'KeyA') input.left = true;
    if (e.code === 'KeyD') input.right = true;
    if (!running) return;
    if (e.code === 'KeyV') tank.toggleDriverView();
    if (e.code === 'Tab') { e.preventDefault(); role = role === 'driver' ? 'gunner' : 'driver'; }
    if (e.code === 'Digit1') combat.setAmmo('APFSDS');
    if (e.code === 'Digit2') combat.setAmmo('HEAT');
    if (e.code === 'Digit3') combat.setAmmo('HE');
    if (e.code === 'KeyM') {
      const m = audio.toggleMute();
      hud.el.muteBtn.textContent = m ? '🔇 靜音' : '🔊 音效';
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyW') input.forward = false;
    if (e.code === 'KeyS') input.backward = false;
    if (e.code === 'KeyA') input.left = false;
    if (e.code === 'KeyD') input.right = false;
  });

  let rmbDown = false;
  viewport.addEventListener('contextmenu', (e) => e.preventDefault());
  viewport.addEventListener('mousedown', (e) => {
    if (!running || isTouchDevice()) return;
    audio.init();
    if (e.button === 2) rmbDown = true;
    if (e.button === 0 && role === 'gunner') {
      if (document.pointerLockElement !== viewport) {
        viewport.requestPointerLock?.();
      }
      fireCurrentGun();
    }
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 2) rmbDown = false; });
  window.addEventListener('mousemove', (e) => {
    if (!running) return;
    if (role === 'driver' && rmbDown) {
      tank.orbitDriverCamera(e.movementX, e.movementY);
    } else if (role === 'gunner' && (document.pointerLockElement === viewport || e.buttons === 1)) {
      tank.aimTurret(e.movementX * 0.0018, -e.movementY * 0.0014);
    }
  });

  // 手機 / 平板觸控：單指滑動畫面（駕駛模式 360° 環視 / 射擊士模式砲塔瞄準）
  let dragTouchId = null;
  let dragLastX = 0;
  let dragLastY = 0;
  viewport.addEventListener('touchstart', (e) => {
    if (!running) return;
    audio.init();
    for (const t of e.changedTouches) {
      if (dragTouchId === null) {
        dragTouchId = t.identifier;
        dragLastX = t.clientX;
        dragLastY = t.clientY;
        break;
      }
    }
  }, { passive: true });

  viewport.addEventListener('touchmove', (e) => {
    if (dragTouchId === null || !running) return;
    for (const t of e.changedTouches) {
      if (t.identifier === dragTouchId) {
        e.preventDefault();
        const dx = t.clientX - dragLastX;
        const dy = t.clientY - dragLastY;
        dragLastX = t.clientX;
        dragLastY = t.clientY;
        if (role === 'driver') {
          tank.orbitDriverCamera(dx * 1.4, dy * 1.4);
        } else {
          tank.aimTurret(dx * 0.0028, -dy * 0.0022);
        }
        break;
      }
    }
  }, { passive: false });

  const endDragTouch = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === dragTouchId) { dragTouchId = null; break; }
    }
  };
  viewport.addEventListener('touchend', endDragTouch, { passive: true });
  viewport.addEventListener('touchcancel', endDragTouch, { passive: true });

  // 觸控按鈕綁定
  const setCruise = (on) => {
    cruiseActive = !!on;
    input.forward = cruiseActive;
    touchCruiseEl?.classList.toggle('cruise-on', cruiseActive);
  };
  const bindHold = (id, key, clearCruise = false) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    const onDown = (e) => {
      e.preventDefault(); e.stopPropagation();
      audio.init();
      if (clearCruise && cruiseActive) setCruise(false);
      input[key] = true;
      btn.classList.add('pressed');
    };
    const onUp = (e) => {
      e.preventDefault(); e.stopPropagation();
      input[key] = false;
      btn.classList.remove('pressed');
    };
    btn.addEventListener('touchstart', onDown, { passive: false });
    btn.addEventListener('touchend', onUp, { passive: false });
    btn.addEventListener('touchcancel', onUp, { passive: false });
  };
  bindHold('touch-fwd', 'forward', true);
  bindHold('touch-rev', 'backward', true);
  bindHold('touch-left', 'left');
  bindHold('touch-right', 'right');

  const bindTap = (id, fn) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener('touchstart', (e) => {
      e.preventDefault(); e.stopPropagation();
      audio.init();
      fn();
    }, { passive: false });
  };
  bindTap('touch-cruise', () => setCruise(!cruiseActive));
  bindTap('touch-stop', () => {
    setCruise(false);
    input.forward = input.backward = input.left = input.right = false;
  });
  bindTap('touch-view', () => tank.toggleDriverView());
  bindTap('touch-role', () => { role = role === 'driver' ? 'gunner' : 'driver'; });
  bindTap('touch-fire', () => fireCurrentGun());

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    syncMobileControlsVisibility();
  });
}

let lastT = performance.now();
function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;

  chunk.update(dt);
  destruction.update(dt);

  if (tank && running) {
    sun.position.set(tank.pos.x - 65, tank.pos.y + 105, tank.pos.z + 55);
    sun.target.position.copy(tank.pos);
    sun.target.updateMatrixWorld();
    timeLeft = Math.max(0, timeLeft - dt);
    const canDrive = (mode === 'pvp') || (role === 'driver') || !mp.connected;
    tank.update(dt, input, canDrive);
    combat.update(dt, mode === 'pvp' ? rivalTank : null, (dmg) => {
      if (rivalTank) rivalTank.hp = Math.max(0, rivalTank.hp - dmg);
      mp.send({ type: 'pvp_hit', dmg });
      if (rivalTank && rivalTank.hp <= 0) finishMatch();
    });
    tank.updateCamera(camera, role, dt);

    // Network sync (~20 Hz)
    netAcc += dt;
    if (mp.connected && netAcc >= 0.05) {
      netAcc = 0;
      if (mode === 'coop') {
        if (role === 'driver') {
          mp.send({ type: 'hull', x: tank.pos.x, y: tank.pos.y, z: tank.pos.z, hullYaw: tank.hullYaw, speed: tank.speed, surface: tank.surface, timeLeft });
        } else {
          mp.send({ type: 'turret', turretRelYaw: tank.turretRelYaw, gunPitch: tank.gunPitch });
        }
      } else {
        mp.send({ type: 'pvp_state', x: tank.pos.x, y: tank.pos.y, z: tank.pos.z, hullYaw: tank.hullYaw, turretRelYaw: tank.turretRelYaw, gunPitch: tank.gunPitch, hp: tank.hp });
      }
    }

    hud.update({ role, mode, driverView: tank.driverView, tank, combat, chunk, timeLeft, rivalTank: mode === 'pvp' ? rivalTank : null });
    if (touchFireEl) {
      const loading = combat.reloadLeft > 0;
      touchFireEl.classList.toggle('reloading', loading);
      touchFireEl.textContent = loading ? `${combat.reloadLeft.toFixed(1)}s` : 'FIRE 開火';
    }

    if (timeLeft <= 0 || (mode === 'coop' && combat.targets.length > 0 && combat.aliveTargetsCount === 0)) {
      finishMatch();
    }
  } else if (tank) {
    tank.updateCamera(camera, 'driver', dt);
  }

  renderer.render(scene, camera);
}

boot();
