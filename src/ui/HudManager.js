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

  update({ role, mode, driverView, tank, combat, chunk, timeLeft, rivalTank }) {
    this.el.roleBadge.textContent = `${mode === 'pvp' ? 'PvP 對戰' : 'Co-op 協作'} · ${role === 'driver' ? '駕駛兵' : '射擊士'}`;
    this.el.timer.textContent = `${Math.max(0, timeLeft).toFixed(1)}s`;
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
      road: { label: '柏油路 (100%)', cls: 'surf-road' },
      mud: { label: '農田泥濘 (40%)', cls: 'surf-mud' },
      water: { label: '灌溉水溝 (極高阻力)', cls: 'surf-mud' },
      grass: { label: '草地土堤 (78%)', cls: 'surf-grass' },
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

  _drawMinimap(chunk, tank, targets, rivalTank) {
    const ctx = this.mCtx;
    const w = this.el.minimap.width, h = this.el.minimap.height;
    ctx.clearRect(0, 0, w, h);
    if (chunk.maskImage) {
      ctx.globalAlpha = 0.55;
      ctx.drawImage(chunk.maskImage, 0, 0, w, h);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#142018';
      ctx.fillRect(0, 0, w, h);
    }

    const toMini = (x, z) => [((x + chunk.size * 0.5) / chunk.size) * w, ((z + chunk.size * 0.5) / chunk.size) * h];

    // Targets
    for (const t of targets) {
      if (!t.alive) continue;
      const [mx, my] = toMini(t.x, t.z);
      ctx.fillStyle = '#ff4d4d';
      ctx.beginPath(); ctx.arc(mx, my, 3.5, 0, Math.PI * 2); ctx.fill();
    }

    // Rival tank (PvP)
    if (rivalTank) {
      const [rx, ry] = toMini(rivalTank.pos.x, rivalTank.pos.z);
      ctx.fillStyle = '#ff9f1c';
      ctx.beginPath(); ctx.arc(rx, ry, 4.5, 0, Math.PI * 2); ctx.fill();
    }

    // Player tank
    const [px, py] = toMini(tank.pos.x, tank.pos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-tank.hullYaw);
    ctx.fillStyle = '#39ff14';
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(4.5, 5); ctx.lineTo(-4.5, 5); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
