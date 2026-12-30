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

    if (chunk.minimapBaseCanvas) {
      ctx.drawImage(chunk.minimapBaseCanvas, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#0e1812';
      ctx.fillRect(0, 0, w, h);
    }

    const toMini = (x, z) => [((x + chunk.size * 0.5) / chunk.size) * w, ((z + chunk.size * 0.5) / chunk.size) * h];
    const [px, py] = toMini(tank.pos.x, tank.pos.z);

    // Draw enemy targets + dashed bearing line to nearest target
    let nearest = null;
    let nearestD = Infinity;
    for (const t of targets) {
      if (!t.alive) continue;
      const [mx, my] = toMini(t.x, t.z);
      const d = Math.hypot(t.x - tank.pos.x, t.z - tank.pos.z);
      if (d < nearestD) { nearestD = d; nearest = [mx, my]; }

      ctx.fillStyle = '#ff3b3b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(mx, my, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    if (nearest) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 90, 90, 0.55)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nearest[0], nearest[1]); ctx.stroke();
      ctx.restore();
    }

    if (rivalTank) {
      const [rx, ry] = toMini(rivalTank.pos.x, rivalTank.pos.z);
      ctx.fillStyle = '#ff9f1c';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(rx, ry, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Pulsing beacon ring around player so position is unmistakable
    const pulse = (performance.now() * 0.003) % 1;
    ctx.strokeStyle = `rgba(92, 225, 230, ${(1 - pulse) * 0.9})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(px, py, 6 + pulse * 14, 0, Math.PI * 2); ctx.stroke();

    // Turret view cone (bright amber)
    const turretWorldYaw = tank.hullYaw + tank.turretRelYaw;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-turretWorldYaw);
    ctx.fillStyle = 'rgba(255, 212, 71, 0.28)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 28, -Math.PI * 0.5 - 0.32, -Math.PI * 0.5 + 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffd447';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -24); ctx.stroke();
    ctx.restore();

    // High-contrast player hull arrow (bright cyan fill + thick white outline)
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-tank.hullYaw);
    ctx.fillStyle = '#00f5ff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(0, 3); ctx.lineTo(-6, 6); ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North badge & live coordinates
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(3, 3, 16, 14);
    ctx.fillRect(3, h - 16, w - 6, 13);
    ctx.fillStyle = '#ffd447';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', 11, 13);
    ctx.fillStyle = '#00f5ff';
    ctx.font = '9px Consolas, monospace';
    ctx.fillText(`YOU (${Math.round(tank.pos.x)}, ${Math.round(-tank.pos.z)})`, w * 0.5, h - 6);
  }
}
