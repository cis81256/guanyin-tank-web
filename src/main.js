import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import './style.css';
import { ChunkLoader } from './world/ChunkLoader.js';
import { GoogleTilesLayer } from './world/GoogleTilesLayer.js';
import { DestructionSystem } from './world/DestructionSystem.js';
import { TankController } from './tank/TankController.js';
import { preloadTankModel } from './tank/TankModel.js';
import { TankAudio } from './audio/TankAudio.js';
import { CombatSystem } from './combat/CombatSystem.js';
import { Multiplayer } from './net/Multiplayer.js';
import { HudManager } from './ui/HudManager.js';
import { ResultModal } from './ui/ResultModal.js';

const SKY_MODES = [
  { label: '☀ 正午', elev: 42, azim: 145, fog: 0xb9d2e8, hemiSky: 0xdff0ff, hemiGnd: 0x4f6139, sunCol: 0xfff5e0, sunInt: 2.3, exp: 1.05 },
  { label: '🌇 黃昏', elev: 9, azim: 245, fog: 0xd99b72, hemiSky: 0xffb380, hemiGnd: 0x3b3528, sunCol: 0xff8c42, sunInt: 2.5, exp: 0.96 },
  { label: '🌅 清晨', elev: 16, azim: 85, fog: 0xc2d8e4, hemiSky: 0xd4e8f8, hemiGnd: 0x46563b, sunCol: 0xffdfba, sunInt: 2.0, exp: 1.02 },
];
let skyModeIdx = 0;

const viewport = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9d2e8);
scene.fog = new THREE.FogExp2(0xb9d2e8, 0.00068);

const sky = new Sky();
sky.scale.setScalar(6500);
scene.add(sky);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.3, 2800);
const hemi = new THREE.HemisphereLight(0xdff0ff, 0x4f6139, 0.95);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff5e0, 2.3);
sun.position.set(-70, 110, 55);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 360;
sun.shadow.camera.left = -95;
sun.shadow.camera.right = 95;
sun.shadow.camera.top = 95;
sun.shadow.camera.bottom = -95;
sun.shadow.bias = -0.0008;
scene.add(sun);
scene.add(sun.target);

const sunDir = new THREE.Vector3();
function applySkyMode(idx) {
  skyModeIdx = idx % SKY_MODES.length;
  const m = SKY_MODES[skyModeIdx];
  const u = sky.material.uniforms;
  u.turbidity.value = m.elev < 15 ? 8.5 : 3.2;
  u.rayleigh.value = m.elev < 15 ? 2.6 : 1.4;
  u.mieCoefficient.value = 0.005;
  u.mieDirectionalG.value = 0.82;
  const phi = THREE.MathUtils.degToRad(90 - m.elev);
  const theta = THREE.MathUtils.degToRad(m.azim);
  sunDir.setFromSphericalCoords(1, phi, theta);
  u.sunPosition.value.copy(sunDir);
  scene.fog.color.setHex(m.fog);
  scene.background.setHex(m.fog);
  hemi.color.setHex(m.hemiSky);
  hemi.groundColor.setHex(m.hemiGnd);
  sun.color.setHex(m.sunCol);
  sun.intensity = m.sunInt;
  renderer.toneMappingExposure = m.exp;
  const btn = document.getElementById('btn-sky-time');
  if (btn) btn.textContent = m.label;
}
applySkyMode(0);

const audio = new TankAudio();
const chunk = new ChunkLoader(scene);
const googleTiles = new GoogleTilesLayer(scene, camera, renderer, (msg) => hud.setNetStatus(msg));
const destruction = new DestructionSystem(scene, chunk, audio);
const combat = new CombatSystem(scene, chunk, destruction, audio);
const hud = new HudManager();

let tank = null;
let rivalTank = null;
let mode = 'coop';
let role = 'driver';
let running = false;
let elapsedTime = 0;
let netAcc = 0;

const input = { forward: false, backward: false, left: false, right: false, joyThrottle: 0, joySteer: 0 };
const isTouchDevice = () => (
  window.matchMedia('(pointer: coarse)').matches ||
  'ontouchstart' in window ||
  navigator.maxTouchPoints > 0 ||
  window.innerWidth <= 960
);
const mobileControlsEl = document.getElementById('mobile-controls');
const touchFireEl = document.getElementById('touch-fire');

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
    tank.triggerFireRecoil();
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
      elapsedTime = msg.elapsedTime ?? elapsedTime;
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
  tank.googleTiles = googleTiles;
  combat.spawnTargets(meta.enemySpawns || []);

  // Load saved or ?gkey=... Google 3D Tiles API key
  const urlKey = new URLSearchParams(window.location.search).get('gkey') || '';
  const savedKey = urlKey || localStorage.getItem('guanyin_google_tiles_key') || '';
  const gkeyInput = document.getElementById('inp-gkey');
  if (gkeyInput && savedKey) gkeyInput.value = savedKey;

  const setMapEngine = (engineMode, keyOverride = null) => {
    const btn = document.getElementById('btn-google-3d');
    if (engineMode === 'nlsc') {
      const ok = googleTiles.enableNlscGov(meta.center.lat, meta.center.lon);
      if (ok) {
        chunk.group.visible = false;
        destruction.group.visible = false;
        if (btn) btn.textContent = '🇹🇼 政府3D (免費)';
        return true;
      }
    } else if (engineMode === 'google') {
      const k = (keyOverride ?? gkeyInput?.value ?? localStorage.getItem('guanyin_google_tiles_key') ?? '').trim();
      if (k) {
        localStorage.setItem('guanyin_google_tiles_key', k);
        const ok = googleTiles.enable(k, meta.center.lat, meta.center.lon);
        if (ok) {
          chunk.group.visible = false;
          destruction.group.visible = false;
          if (btn) btn.textContent = '🌍 Google 3D';
          return true;
        }
      }
    }
    googleTiles.disable();
    chunk.group.visible = true;
    destruction.group.visible = true;
    if (btn) btn.textContent = '🗺 觀音OSM / 切政府3D';
    return false;
  };

  // Lobby bindings
  document.getElementById('btn-start-game').addEventListener('click', () => {
    mode = document.getElementById('sel-mode').value;
    role = document.getElementById('sel-role').value;
    const netType = document.getElementById('sel-net').value;
    const room = (document.getElementById('inp-room').value || 'guanyin01').trim();
    const gkey = (gkeyInput?.value || '').trim();

    if (netType === 'broadcast') mp.connectBroadcast(room);
    else if (netType === 'peer_host') mp.hostPeer(room);
    else if (netType === 'peer_join') mp.joinPeer(room);
    else { mp.disconnect(); hud.setNetStatus('單人本機模式'); }

    if (gkey) setMapEngine('google', gkey);

    document.getElementById('lobby-overlay').classList.add('hidden');
    audio.init();
    startMatch();
  });

  // HUD controls: cycle OSM -> Free Taiwan Gov NLSC 3D Tiles -> (optional Google 3D) -> OSM
  document.getElementById('btn-google-3d')?.addEventListener('click', () => {
    if (googleTiles.mode === 'none') {
      setMapEngine('nlsc');
    } else if (googleTiles.mode === 'nlsc') {
      const existing = (gkeyInput?.value || localStorage.getItem('guanyin_google_tiles_key') || '').trim();
      if (existing) setMapEngine('google', existing);
      else setMapEngine('osm');
    } else {
      setMapEngine('osm');
    }
  });
  document.getElementById('btn-sky-time')?.addEventListener('click', () => applySkyMode(skyModeIdx + 1));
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
  for (const btn of document.querySelectorAll('#optic-row button[data-optic]')) {
    btn.addEventListener('click', () => tank.setOpticMode(btn.dataset.optic));
  }
  document.getElementById('btn-optic-zoom')?.addEventListener('click', () => tank.toggleZoom());
  document.getElementById('btn-optic-pol')?.addEventListener('click', () => tank.toggleThermalPolarity());

  bindInputs();
  animate();
}

function startMatch() {
  elapsedTime = 0;
  running = true;
  input.forward = input.backward = input.left = input.right = false;
  input.joyThrottle = 0;
  input.joySteer = 0;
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
  input.forward = input.backward = input.left = input.right = false;
  input.joyThrottle = 0;
  input.joySteer = 0;
  syncMobileControlsVisibility();
  if (document.pointerLockElement) document.exitPointerLock?.();
  resultModal.show({
    mode,
    shots: combat.shots,
    hits: combat.hits,
    kills: mode === 'pvp' ? (rivalTank && rivalTank.hp <= 0 ? 1 : 0) : combat.kills,
    totalTargets: mode === 'pvp' ? 1 : combat.targets.length,
    timeLeft: 0,
    timeLimit: 0,
    elapsedTime,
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
    if (e.code === 'F1') { e.preventDefault(); tank.setOpticMode('DAY'); }
    if (e.code === 'F2') { e.preventDefault(); tank.setOpticMode('CVTTS'); }
    if (e.code === 'F3') { e.preventDefault(); tank.setOpticMode('GAS'); }
    if (e.code === 'KeyZ') tank.toggleZoom();
    if (e.code === 'KeyT') tank.toggleThermalPolarity();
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

  // 左側類比虛擬搖桿（支援多指操作、平滑油門與差速轉向）
  const joyZone = document.getElementById('joystick-zone');
  const joyBase = document.getElementById('joystick-base');
  const joyKnob = document.getElementById('joystick-knob');
  let joyTouchId = null;

  const updateJoystick = (clientX, clientY) => {
    if (!joyBase || !joyKnob) return;
    const rect = joyBase.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    joyKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    const nx = dx / maxR;   // right = +1
    const ny = -dy / maxR;  // up = +1
    const dead = 0.12;
    input.joyThrottle = Math.abs(ny) < dead ? 0 : ny;
    input.joySteer = Math.abs(nx) < dead ? 0 : -nx; // left = +1, right = -1
  };

  const resetJoystick = () => {
    joyTouchId = null;
    input.joyThrottle = 0;
    input.joySteer = 0;
    if (joyKnob) joyKnob.style.transform = 'translate3d(0, 0, 0)';
  };

  if (joyZone) {
    joyZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      audio.init();
      for (const t of e.changedTouches) {
        if (joyTouchId === null) {
          joyTouchId = t.identifier;
          updateJoystick(t.clientX, t.clientY);
          break;
        }
      }
    }, { passive: false });

    joyZone.addEventListener('touchmove', (e) => {
      if (joyTouchId === null) return;
      for (const t of e.changedTouches) {
        if (t.identifier === joyTouchId) {
          e.preventDefault();
          e.stopPropagation();
          updateJoystick(t.clientX, t.clientY);
          break;
        }
      }
    }, { passive: false });

    const endJoy = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyTouchId) { resetJoystick(); break; }
      }
    };
    joyZone.addEventListener('touchend', endJoy, { passive: true });
    joyZone.addEventListener('touchcancel', endJoy, { passive: true });
  }

  const bindTap = (id, fn) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener('touchstart', (e) => {
      e.preventDefault(); e.stopPropagation();
      audio.init();
      fn();
    }, { passive: false });
  };
  bindTap('touch-optic', () => tank.cycleOpticMode());
  bindTap('touch-zoom', () => tank.toggleZoom());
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
  googleTiles.update();
  destruction.update(dt);

  if (tank && running) {
    sun.position.copy(tank.pos).addScaledVector(sunDir, 150);
    sun.target.position.copy(tank.pos);
    sun.target.updateMatrixWorld();
    elapsedTime += dt;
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
          mp.send({ type: 'hull', x: tank.pos.x, y: tank.pos.y, z: tank.pos.z, hullYaw: tank.hullYaw, speed: tank.speed, surface: tank.surface, elapsedTime });
        } else {
          mp.send({ type: 'turret', turretRelYaw: tank.turretRelYaw, gunPitch: tank.gunPitch });
        }
      } else {
        mp.send({ type: 'pvp_state', x: tank.pos.x, y: tank.pos.y, z: tank.pos.z, hullYaw: tank.hullYaw, turretRelYaw: tank.turretRelYaw, gunPitch: tank.gunPitch, hp: tank.hp });
      }
    }

    hud.update({ role, mode, driverView: tank.driverView, tank, combat, chunk, elapsedTime, rivalTank: mode === 'pvp' ? rivalTank : null });
    if (touchFireEl) {
      const loading = combat.reloadLeft > 0;
      touchFireEl.classList.toggle('reloading', loading);
      touchFireEl.textContent = loading ? `${combat.reloadLeft.toFixed(1)}s` : 'FIRE 開火';
    }

    if (mode === 'coop' && combat.targets.length > 0 && combat.aliveTargetsCount === 0) {
      finishMatch();
    }
  } else if (tank) {
    tank.updateCamera(camera, 'driver', dt);
  }

  renderer.render(scene, camera);
}

boot();
