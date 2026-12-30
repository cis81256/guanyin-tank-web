import html2canvas from 'html2canvas';
import QRCode from 'qrcode';
import { evaluateMatch, buildRecruitmentUrl } from '../config/rankConfig.js';

export class ResultModal {
  constructor(onRestart) {
    this.overlay = document.getElementById('result-overlay');
    this.card = document.getElementById('result-card');
    this.rankEl = document.getElementById('res-rank');
    this.titleEl = document.getElementById('res-title');
    this.scoreEl = document.getElementById('res-score');
    this.commentEl = document.getElementById('res-comment');
    this.badgesEl = document.getElementById('res-badges');
    this.metricsEl = document.getElementById('res-metrics');
    this.qrCanvas = document.getElementById('res-qr');
    this.ctaLink = document.getElementById('res-cta');
    this.dlBtn = document.getElementById('btn-download-card');
    this.restartBtn = document.getElementById('btn-restart-match');

    this.dlBtn.addEventListener('click', () => this.downloadImage());
    this.restartBtn.addEventListener('click', () => {
      this.hide();
      onRestart?.();
    });
  }

  async show(stats) {
    const res = evaluateMatch(stats);
    const recruitUrl = buildRecruitmentUrl(res.tier.rank, stats.mode);

    this.rankEl.textContent = res.tier.rank;
    this.rankEl.style.color = res.tier.color;
    this.rankEl.style.borderColor = res.tier.color;
    this.titleEl.textContent = res.tier.title;
    this.scoreEl.textContent = `${res.score} / 100`;
    this.commentEl.textContent = res.tier.comment;

    this.badgesEl.innerHTML = res.badges
      .map((b) => `<span class="badge-chip">★ ${b}</span>`)
      .join('');

    this.metricsEl.innerHTML = `
      <div class="res-col">
        <div class="res-col-title">P1 駕駛數據</div>
        <div>最高時速：<strong>${stats.maxSpeedKmh.toFixed(1)} km/h</strong></div>
        <div>泥濘通過效率：<strong>${res.mudEffPct}%</strong></div>
        <div>輾壓／摧毀建物：<strong>${stats.buildingsDestroyed} 座</strong></div>
      </div>
      <div class="res-col">
        <div class="res-col-title">P2 射擊數據</div>
        <div>命中率：<strong>${res.accuracyPct}%</strong> (${stats.hits}/${stats.shots})</div>
        <div>摧毀標靶：<strong>${stats.kills}/${stats.totalTargets}</strong></div>
        <div>${stats.timeLimit > 0 ? `剩餘時間：<strong>${stats.timeLeft.toFixed(1)}s</strong>` : `探索耗時：<strong>${(stats.elapsedTime || 0).toFixed(1)}s</strong>`}</div>
      </div>
    `;

    this.ctaLink.textContent = res.tier.cta;
    this.ctaLink.href = recruitUrl;

    try {
      await QRCode.toCanvas(this.qrCanvas, recruitUrl, {
        width: 96,
        margin: 1,
        color: { dark: '#0b110d', light: '#e8f5ea' },
      });
    } catch (_) { /* ignore */ }

    this.overlay.classList.remove('hidden');
  }

  hide() {
    this.overlay.classList.add('hidden');
  }

  async downloadImage() {
    const canvas = await html2canvas(this.card, { backgroundColor: '#090e0b', scale: 2, useCORS: true });
    const a = document.createElement('a');
    a.download = `guanyin-tank-result-${this.rankEl.textContent}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  }
}
