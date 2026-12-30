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
      gunnerCanvas: document.getElementById('gunner-hud-canvas'),
      viewport: document.getElementById('viewport'),
      opticRow: document.getElementById('optic-row'),
      zoomBtn: document.getElementById('btn-optic-zoom'),
      polBtn: document.getElementById('btn-optic-pol'),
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
    this.gCtx = this.el.gunnerCanvas.getContext('2d');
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

    // Role specific overlays & CM-11 3-Optic Reticle + Thermal filter
    const isDriver = role === 'driver';
    this.el.driverPanel.classList.toggle('dimmed', !isDriver);
    this.el.gunnerPanel.classList.toggle('dimmed', isDriver);
    this.el.periscope.classList.toggle('hidden', !(isDriver && driverView === 'first'));
    this.el.gunnerCanvas.classList.toggle('hidden', isDriver);
    this.el.viewBtn.textContent = driverView === 'first' ? '視角：第一視角 (V)' : '視角：第三視角 (V)';
    this.el.hpWrap.classList.toggle('hidden', mode !== 'pvp');
    if (mode === 'pvp') this.el.hpVal.textContent = `${Math.max(0, tank.hp)}%`;

    const isCvtts = !isDriver && tank.opticMode === 'CVTTS';
    this.el.viewport.classList.toggle('cvtts-whot', isCvtts && tank.thermalPolarity === 'WHITE_HOT');
    this.el.viewport.classList.toggle('cvtts-bhot', isCvtts && tank.thermalPolarity === 'BLACK_HOT');

    // Sync optic buttons
    if (this.el.opticRow) {
      for (const b of this.el.opticRow.querySelectorAll('button[data-optic]')) {
        b.classList.toggle('active', b.dataset.optic === tank.opticMode);
      }
    }
    if (this.el.zoomBtn) this.el.zoomBtn.textContent = `${tank.opticZoom}X`;
    if (this.el.polBtn) this.el.polBtn.textContent = tank.thermalPolarity === 'WHITE_HOT' ? 'W-HOT' : 'B-HOT';

    if (!isDriver) this._drawGunnerOptic(tank, combat);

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

  /** CM-11 3-Optic Reticle HUD (DAY 3X/10X, CVTTS W-HOT/B-HOT, GAS 8X open-window stadia) */
  _drawGunnerOptic(tank, combat) {
    const cv = this.el.gunnerCanvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth, H = window.innerHeight;
    if (cv.width !== Math.floor(W * dpr) || cv.height !== Math.floor(H * dpr)) {
      cv.width = Math.floor(W * dpr);
      cv.height = Math.floor(H * dpr);
    }
    const ctx = this.gCtx;
    const cx = W * 0.5, cy = H * 0.5;
    const fovRad = (tank.getGunnerFov() * Math.PI) / 180;
    const pxPerMil = ((H * 0.5) / Math.tan(fovRad * 0.5)) / (3200 / Math.PI);
    const compact = W <= 960 || H <= 480;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);

    if (tank.opticMode === 'DAY') {
      const vig = ctx.createRadialGradient(cx, cy, H * 0.35, cx, cy, Math.hypot(cx, cy));
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,0.48)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = '#ff2b2b';
      ctx.fillStyle = '#ff2b2b';
      ctx.shadowColor = 'rgba(255,35,35,0.8)';
      ctx.shadowBlur = 4;
      ctx.lineWidth = 1.4;
      const gap = 8, arm = Math.min(W, H) * 0.28;
      ctx.beginPath();
      ctx.moveTo(cx - arm, cy); ctx.lineTo(cx - gap, cy);
      ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + arm, cy);
      ctx.moveTo(cx, cy - arm * 0.7); ctx.lineTo(cx, cy - gap);
      ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + arm * 0.7);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 2.2, 0, Math.PI * 2); ctx.fill();

      ctx.font = '10px Consolas, monospace';
      ctx.textAlign = 'center';
      for (let m = 5; m <= 30; m += 5) {
        const dx = m * pxPerMil;
        if (dx > arm - 10) break;
        const th = m % 10 === 0 ? 8 : 4;
        ctx.beginPath();
        ctx.moveTo(cx - dx, cy - th); ctx.lineTo(cx - dx, cy + th);
        ctx.moveTo(cx + dx, cy - th); ctx.lineTo(cx + dx, cy + th);
        ctx.stroke();
        if (m % 10 === 0) { ctx.fillText(String(m), cx - dx, cy + 18); ctx.fillText(String(m), cx + dx, cy + 18); }
      }
    } else if (tank.opticMode === 'CVTTS') {
      const isW = tank.thermalPolarity === 'WHITE_HOT';
      const col = isW ? '#39ff14' : '#e6ffff';
      ctx.fillStyle = isW ? 'rgba(0,255,70,0.03)' : 'rgba(0,0,0,0.03)';
      for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);

      const pad = 22, bw = 34;
      ctx.strokeStyle = col; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pad, pad + bw); ctx.lineTo(pad, pad); ctx.lineTo(pad + bw, pad);
      ctx.moveTo(W - pad - bw, pad); ctx.lineTo(W - pad, pad); ctx.lineTo(W - pad, pad + bw);
      ctx.moveTo(pad, H - pad - bw); ctx.lineTo(pad, H - pad); ctx.lineTo(pad + bw, H - pad);
      ctx.moveTo(W - pad - bw, H - pad); ctx.lineTo(W - pad, H - pad); ctx.lineTo(W - pad, H - pad - bw);
      ctx.stroke();

      const arm = Math.min(W, H) * 0.24, gap = 12;
      for (const [st, lw] of [['rgba(0,0,0,0.85)', 4.2], [col, 2.0]]) {
        ctx.strokeStyle = st; ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(cx - arm, cy); ctx.lineTo(cx - gap, cy);
        ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + arm, cy);
        ctx.moveTo(cx, cy - arm * 0.7); ctx.lineTo(cx, cy - gap);
        ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + arm * 0.7);
        ctx.strokeRect(cx - gap, cy - gap, gap * 2, gap * 2);
        ctx.stroke();
      }
      ctx.fillStyle = col; ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
    } else {
      // GAS 8X circular telescope + open-center stadia marks (4/8/12/16/20)
      const radius = Math.min(W, H) * 0.42;
      ctx.fillStyle = '#000000';
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(cx, cy, radius, 0, Math.PI * 2, true); ctx.fill('evenodd');

      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, radius - 2, 0, Math.PI * 2); ctx.clip();
      const centerGap = compact ? 10 : 14;
      const wingOut = centerGap + (compact ? 6 : 9);
      ctx.strokeStyle = 'rgba(255,224,130,0.8)';
      ctx.fillStyle = 'rgba(255,235,155,0.92)';
      ctx.lineWidth = 1.1;

      ctx.beginPath();
      ctx.moveTo(cx - radius * 0.72, cy); ctx.lineTo(cx - centerGap, cy);
      ctx.moveTo(cx + centerGap, cy); ctx.lineTo(cx + radius * 0.72, cy);
      ctx.moveTo(cx, cy - radius * 0.55); ctx.lineTo(cx, cy - centerGap);
      ctx.moveTo(cx, cy + 5.2 * pxPerMil + 8); ctx.lineTo(cx, cy + radius * 0.85);
      ctx.stroke();

      const marks = [[400, 0.9], [800, 1.8], [1200, 2.7], [1600, 3.6], [2000, 4.5]];
      ctx.font = compact ? 'bold 9px Consolas, monospace' : 'bold 11px Consolas, monospace';
      ctx.textBaseline = 'middle';
      marks.forEach(([r, mils], idx) => {
        const y = cy + mils * pxPerMil;
        ctx.beginPath();
        ctx.moveTo(cx - wingOut, y); ctx.lineTo(cx - centerGap, y);
        ctx.moveTo(cx + centerGap, y); ctx.lineTo(cx + wingOut, y);
        ctx.stroke();
        const onRight = idx % 2 === 1;
        ctx.textAlign = onRight ? 'left' : 'right';
        ctx.fillText(String(r / 100), onRight ? cx + wingOut + 4 : cx - wingOut - 4, y);
      });
      ctx.restore();
    }
    ctx.restore();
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
