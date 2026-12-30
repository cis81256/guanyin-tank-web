export const RECRUITMENT_BASE_URL = 'https://rdrc.mnd.gov.tw/';

export const RANK_TIERS = [
  {
    rank: 'S',
    min: 90,
    color: '#ffd447',
    title: '迅雷王牌車組',
    comment: '泥濘地形如履平地、彈無虛發，天生就是裝甲兵的料！',
    cta: '預約實車體驗 / 了解招募',
  },
  {
    rank: 'A',
    min: 75,
    color: '#4dff88',
    title: '精銳裝甲先鋒',
    comment: '機動與火力配合到位，距離王牌只差最後一發精準校正。',
    cta: '解鎖完整戰力 / 諮詢招募',
  },
  {
    rank: 'B',
    min: 60,
    color: '#5ce1e6',
    title: '合格戰術車長',
    comment: '順利突破觀音田區防線，基本功穩健，再多練幾趟就能封神。',
    cta: '查看裝甲部隊招募資訊',
  },
  {
    rank: 'C',
    min: 0,
    color: '#ff6b6b',
    title: '泥濘求生新兵',
    comment: '觀音的農田泥巴不好惹吧？車陷進去沒關係，至少人平安回來了！',
    cta: '從零開始 / 聯絡招募員',
  },
];

export function evaluateMatch(stats) {
  const accuracy = stats.shots > 0 ? stats.hits / stats.shots : 0;
  const destroyRatio = stats.totalTargets > 0 ? stats.kills / stats.totalTargets : 0;
  const timeRatio = stats.timeLimit > 0
    ? Math.max(0, stats.timeLeft / stats.timeLimit)
    : Math.max(0.4, 1 - (stats.elapsedTime || 0) / 300);
  // Mud passing efficiency: average speed in mud vs mud time penalty
  const mudEff = stats.mudTime < 1 ? 1.0 : Math.min(1.0, (stats.mudDist / stats.mudTime) / 5.5);

  const score = Math.round(
    Math.min(
      100,
      accuracy * 30 + destroyRatio * 40 + mudEff * 15 + timeRatio * 15,
    ),
  );

  const tier = RANK_TIERS.find((t) => score >= t.min) || RANK_TIERS[RANK_TIERS.length - 1];

  const badges = [];
  if (stats.shots > 0 && accuracy >= 0.85) badges.push('一發入魂');
  if (stats.mudTime >= 4 && mudEff >= 0.72) badges.push('泥巴戰神');
  if (stats.maxSpeedKmh >= 45) badges.push('秋名山履帶王');
  if (stats.shots >= 10) badges.push('彈藥大戶');
  if (stats.buildingsDestroyed >= 2) badges.push('觀音農田推土機');
  if (stats.isMultiplayer && score >= 75) badges.push('最佳拍檔');
  if (badges.length === 0) badges.push(stats.kills > 0 ? '一發入魂' : '泥巴戰神');

  return {
    score,
    accuracyPct: Math.round(accuracy * 100),
    mudEffPct: Math.round(mudEff * 100),
    tier,
    badges: badges.slice(0, 2),
  };
}

export function buildRecruitmentUrl(rank, mode) {
  const url = new URL(RECRUITMENT_BASE_URL);
  url.searchParams.set('rank', rank);
  url.searchParams.set('mode', mode);
  return url.toString();
}
