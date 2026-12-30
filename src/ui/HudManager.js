import { AMMO_TYPES } from '../combat/CombatSystem.js';

export class HudManager {
  constructor() {
    this.el = {
      roleBadge: document.getElementById('hud-role'),
      timer: document.getElementById('hud-timer'),
      targets: document.getElementById('hud-targets'),
      speed: document.getElementById('hud-speed'),
      rpmBar: document.getElementById('hud-rpm-bar'),
      surface: document.getElementById('hud-surface'),
      mudAlert: document.getElementById('mud-alert'),
      viewBtn: document.getElementById('btn-driver-view'),
      roleBtn: document.getElementById('btn-switch-role'),
      muteBtn: document.getElementById('btn-mute'),
      periscope: document.getElementById('periscope-overlay'),
      gunnerSight: document.getElementById('gunner-sight'),
      ammoRow: document.getElementById('ammo-row'),
      reloadFill: document.getElementById('reload-fill'),
      reloadText: document.getElementById('reload-text'),
      driverPanel: document.getElementById('driver-panel'),
      gunnerPanel: document.getElementById('gunner-panel'),
      compass: document.getElementById('compass-canvas'),
      minimap: document.getElementById('minimap-canvas'),
      netStatus: document.getElementById('net-status'),
      hpWrap: document.getElementById('pvp-hp-wrap'),
      hpVal: document.getElementById('pvp-hp-val'),
    };
    this.cCtx = this.el.compass.getContext('2d');
    this.mCtx = this.el.minimap.getContext('2d');
  }

  setNetStatus(text) {
    if (this.el.netStatus) this.el.netStatus.textContent = text;
  }

  update({ role, mode, driverView, tank, combat, chunk, elapsedTime, rivalTank }) {
    this.el.roleBadge.textContent = `${mode === 'pvp' ? 'PvP 對戰' : 'Co-op 協作'} · ${role === 'driver' ? '駕駛兵' : '射擊士'}`;
    const mins = Math.floor(elapsedTime / 60);
    const secs = Math.floor(elapsedTime % 60);
    this.el.timer.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')} 自由`;
    this.el.targets.textContent = mode === 'pvp'
      ? `對手 HP ${rivalTank ? Math.max(0, rivalTank.hp) : 100}%`
      : `剩餘標靶 ${combat.aliveTargetsCount}/${combat.targets.length}`;

    // Role specific overlays
    const isDriver = role === 'driver';
    this.el.driverPanel.classList.toggle('dimmed', !isDriver);
    this.el.gunnerPanel.classList.toggle('dimmed', isDriver);
    this.el.periscope.classList.toggle('hidden', !(isDriver && driverView === 'first'));
    this.el.gunnerSight.classList.toggle('hidden', isDriver);
    this.el.viewBtn.textContent = driverView === 'first' ? '視角：第一視角 (V)' : '視角：第三視角 (V)';
    this.el.hpWrap.classList.toggle('hidden', mode !== 'pvp');
    if (mode === 'pvp') this.el.hpVal.textContent = `${Math.max(0, tank.hp)}%`;

    // Speed, RPM & Terrain
    const kmh = Math.abs(tank.speed) * 3.6;
    this.el.speed.textContent = kmh.toFixed(1);
    this.el.rpmBar.style.width = `${Math.round(tank.rpmRatio * 100)}%`;

    const surfMap = {
      road: { label: '柏油幹道 (100%)', cls: 'surf-road' },
      sand: { label: '觀音海灘沙地 (68%)', cls: 'surf-sand' },
      mud: { label: '農田泥濘 (40%)', cls: 'surf-mud' },
      water: { label: '濱海淺灘／水溝 (32%)', cls: 'surf-water' },
      grass: { label: '草地防風林 (80%)', cls: 'surf-grass' },
    };
    const s = surfMap[tank.surface] || surfMap.grass;
    this.el.surface.textContent = s.label;
    this.el.surface.className = `surface-pill ${s.cls}`;
    this.el.mudAlert.classList.toggle('hidden', tank.surface !== 'mud' && tank.surface !== 'water');

    // Ammo & reload
    for (const btn of this.el.ammoRow.querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.ammo === combat.ammo);
    }
    const spec = AMMO_TYPES[combat.ammo];
    const pct = combat.reloadLeft <= 0 ? 100 : Math.round((1 - combat.reloadLeft / spec.reload) * 100);
    this.el.reloadFill.style.width = `${pct}%`;
    this.el.reloadText.textContent = combat.reloadLeft <= 0 ? `READY · ${spec.label}` : `裝填 ${combat.reloadLeft.toFixed(1)}s`;

    this._drawCompass(tank.hullYaw, tank.turretRelYaw);
    this._drawMinimap(chunk, tank, combat.targets, rivalTank);
  }

  _drawCompass(hullYaw, turretRelYaw) {
    const ctx = this.cCtx;
    const w = this.el.compass.width, h = this.el.compass.height;
    const cx = w / 2, cy = h / 2, r = w * 0.42;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(110,220,140,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();

    // Hull rect (up = hull forward)
    ctx.fillStyle = 'rgba(92,160,104,0.45)';
    ctx.strokeStyle = '#d4f3d8';
    ctx.fillRect(cx - 8, cy - 13, 16, 26);
    ctx.strokeRect(cx - 8, cy - 13, 16, 26);

    // Turret line relative to hull
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-turretRelYaw);
    ctx.strokeStyle = '#ffd447';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -r + 4); ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#9ac5a3';
    ctx.font = '10px Consolas, monospace';
    ctx.textAlign = 'center';
    const deg = Math.round((((-hullYaw * 180) / Math.PI) % 360 + 360) % 360);
    ctx.fillText(`HDG ${String(deg).padStart(3, '0')}°`, cx, h - 4);
  }

  /** GTA / Taipei Rush style heading-up rotating radar centered on player */
  _drawMinimap(chunk, tank, targets, rivalTank) {
    const ctx = this.mCtx;
    const w = this.el.minimap.width, h = this.el.minimap.height;
    const cx = w * 0.5, cy = h * 0.5;
    const radarR = Math.min(w, h) * 0.48;
    const viewMeters = Math.min(540, chunk.size * 0.28); // crisp zoom radius around player
    const pxPerMeter = radarR / viewMeters;

    ctx.clearRect(0, 0, w, h);

    // Clip to rounded tactical viewport
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radarR, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#0c1510';
    ctx.fillRect(0, 0, w, h);

    // Draw zoomed & heading-up rotated aerial/road map centered on player
    if (chunk.minimapBaseCanvas) {
      const mapPxSize = chunk.size * pxPerMeter;
      const pMapX = ((tank.pos.x + chunk.size * 0.5) / chunk.size) * mapPxSize;
      const pMapY = ((tank.pos.z + chunk.size * 0.5) / chunk.size) * mapPxSize;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tank.hullYaw);
      ctx.drawImage(chunk.minimapBaseCanvas, -pMapX, -pMapY, mapPxSize, mapPxSize);
      ctx.restore();
    }

    // Helper: world offset -> heading-up radar coordinates
    const cosY = Math.cos(tank.hullYaw), sinY = Math.sin(tank.hullYaw);
    const toRadar = (wx, wz) => {
      const dx = wx - tank.pos.x;
      const dz = wz - tank.pos.z;
      const rx = (dx * cosY - dz * sinY) * pxPerMeter;
      const ry = (dx * sinY + dz * cosY) * pxPerMeter;
      return [cx + rx, cy + ry, Math.hypot(rx, ry)];
    };

    // Enemy targets (clamped to radar edge if farther than viewMeters so direction is always visible)
    let nearest = null;
    let nearestD = Infinity;
    for (const t of targets) {
      if (!t.alive) continue;
      const [tx, ty, distPx] = toRadar(t.x, t.z);
      if (distPx < nearestD) { nearestD = distPx; nearest = [tx, ty, distPx]; }
      let bx = tx, by = ty;
      const outOfView = distPx > radarR - 7;
      if (outOfView) {
        const k = (radarR - 7) / distPx;
        bx = cx + (tx - cx) * k;
        by = cy + (ty - cy) * k;
      }
      ctx.fillStyle = '#ff3b3b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(bx, by, outOfView ? 3.2 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Dashed bearing line to nearest target
    if (nearest) {
      const k = nearest[2] > radarR - 7 ? (radarR - 7) / nearest[2] : 1;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 95, 95, 0.55)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + (nearest[0] - cx) * k, cy + (nearest[1] - cy) * k);
      ctx.stroke();
      ctx.restore();
    }

    if (rivalTank) {
      const [rx, ry, distPx] = toRadar(rivalTank.pos.x, rivalTank.pos.z);
      const k = distPx > radarR - 7 ? (radarR - 7) / distPx : 1;
      ctx.fillStyle = '#ff9f1c';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx + (rx - cx) * k, cy + (ry - cy) * k, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Pulsing cyan beacon at center
    const pulse = (performance.now() * 0.0028) % 1;
    ctx.strokeStyle = `rgba(0, 245, 255, ${(1 - pulse) * 0.85})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cx, cy, 7 + pulse * 16, 0, Math.PI * 2); ctx.stroke();

    // Turret view cone (relative to hull, since hull is always UP!)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-tank.turretRelYaw);
    ctx.fillStyle = 'rgba(255, 212, 71, 0.30)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 32, -Math.PI * 0.5 - 0.32, -Math.PI * 0.5 + 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffd447';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -28); ctx.stroke();
    ctx.restore();

    // Fixed center cyan player arrow (always pointing UP = forward!)
    ctx.fillStyle = '#00f5ff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8); ctx.lineTo(cx + 6, cy + 6); ctx.lineTo(cx, cy + 3); ctx.lineTo(cx - 6, cy + 6); ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    // Outer tactical ring + orbiting North ('N') marker
    ctx.strokeStyle = 'rgba(92, 225, 230, 0.6)';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(cx, cy, radarR, 0, Math.PI * 2); ctx.stroke();

    const nx = cx + Math.sin(tank.hullYaw) * (radarR - 8);
    const ny = cy - Math.cos(tank.hullYaw) * (radarR - 8);
    ctx.fillStyle = '#09110d';
    ctx.beginPath(); ctx.arc(nx, ny, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd447';
    ctx.font = 'bold 9px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);
    ctx.textBaseline = 'alphabetic';
  }
}
