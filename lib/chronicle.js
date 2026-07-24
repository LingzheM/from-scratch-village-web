'use strict';

/*
 * chronicle.js —— 一个会自己写历史的村子
 * ---------------------------------------------------------------
 * · NPC 角色：獾老板（杂货铺）、猫头鹰馆长（博物馆）
 * · 《开村记》：记录村庄里每一件"第一次"——第一块田、第一条鱼、第一件藏品、第一封信…
 * · 每周相册：每过一个游戏周，村庄会自动写下一页水彩风格的记述
 * · 每周比赛：轮换主题，周末评出冠军，写进相册
 */

const C = require('./content');
const U = require('./util');

// ---------------------------------------------------------------------------
// NPC 角色
// ---------------------------------------------------------------------------
const NPCS = {
  badger: {
    id: 'badger', name: '獾老板', emoji: '🦡', role: '杂货铺掌柜',
    lines: {
      default: ['欢迎光临，今天想添置点什么？', '慢慢挑，不着急。', '种子都是当季新到的，放心种。', '缺什么材料，我这儿多半有。'],
      morning: ['早啊，来得正好，货刚摆齐。', '一日之计在于晨，买点种子去种吧。'],
      evening: ['这么晚还出来呀，路上小心。', '快打烊了，要买趁早。'],
      rainy: ['这样的雨天，正适合囤点种子。', '外头下雨，进来避避，顺便看看货。'],
      snowy: ['天冷，进来暖暖手。冬天正好做点手工。', '雪天没什么生意，你来我很高兴。'],
      winter: ['冬天田里歇着，不如囤点材料做手作。'],
      poor: ['手头紧的话，先把仓里的东西卖点给我也成。', '钱不够不要紧，卖点收成就有了。'],
      rich: ['家底厚实啊，要不要多囤些好种子？'],
    },
  },
  owl: {
    id: 'owl', name: '猫头鹰馆长', emoji: '🦉', role: '博物馆馆长',
    lines: {
      empty: ['博物馆还空着，但每一件藏品，都会让它亮起来一点。', '别急，历史都是一件一件攒起来的。'],
      low: ['已经有了几件藏品了，谢谢每一位愿意分享的村民。', '每次有人捐赠，我都会认真把它摆好。'],
      mid: ['收藏渐渐丰富起来了。夜里我常一个人在这里看很久。', '一半了。你听，风穿过展厅的声音多好。'],
      high: ['就快集齐了……真想看看那一天的样子。', '只差最后几件，我有点舍不得它结束。'],
      full: ['全部集齐了。这是属于整个村子的光。', '谢谢你们。这座博物馆，是大家一起写下的。'],
      rainy: ['雨天的博物馆最安静，适合慢慢看。'],
      night: ['夜深了，我替你把灯留着。'],
    },
  },
};

function npcGreeting(which, ctx) {
  const npc = NPCS[which];
  if (!npc) return '';
  const pool = [];
  const L = npc.lines;
  if (which === 'badger') {
    pool.push(...(L.default || []));
    if (ctx.partOfDay === '早晨') pool.push(...(L.morning || []));
    if (ctx.partOfDay === '傍晚' || ctx.partOfDay === '夜晚') pool.push(...(L.evening || []));
    if (ctx.weather === 'rainy') pool.push(...(L.rainy || []));
    if (ctx.weather === 'snowy') pool.push(...(L.snowy || []));
    if (ctx.season === 'winter') pool.push(...(L.winter || []));
    if (ctx.gold != null && ctx.gold < 120) pool.push(...(L.poor || []));
    if (ctx.gold != null && ctx.gold > 1500) pool.push(...(L.rich || []));
  } else {
    const pct = ctx.museumPct || 0;
    if (pct <= 0) pool.push(...(L.empty || []));
    else if (pct < 34) pool.push(...(L.low || []));
    else if (pct < 67) pool.push(...(L.mid || []));
    else if (pct < 100) pool.push(...(L.high || []));
    else pool.push(...(L.full || []));
    if (ctx.weather === 'rainy') pool.push(...(L.rainy || []));
    if (ctx.partOfDay === '夜晚' || ctx.partOfDay === '深夜') pool.push(...(L.night || []));
  }
  return pool.length ? U.randChoice(pool) : (L.default ? U.randChoice(L.default) : '');
}

// ---------------------------------------------------------------------------
// 《开村记》—— 村庄的"第一次"
// ---------------------------------------------------------------------------
const FIRSTS = [
  { key: 'villager', label: '第一位村民', emoji: '🏡', blank: '这一页，等着第一个搬进村子的人。' },
  { key: 'plant',    label: '第一块田',   emoji: '🌱', blank: '还没有人翻开第一畦泥土。' },
  { key: 'harvest',  label: '第一次丰收', emoji: '🧺', blank: '第一份收成，还在土里慢慢长着。' },
  { key: 'fish',     label: '第一条鱼',   emoji: '🐟', blank: '河湾静静的，还没有人抛下第一根鱼线。' },
  { key: 'forage',   label: '第一件采集', emoji: '🍄', blank: '山野还没有留下第一双脚印。' },
  { key: 'craft',    label: '第一件手作', emoji: '🔨', blank: '工坊的台面上，还没有第一件作品。' },
  { key: 'donate',   label: '第一件藏品', emoji: '🏛️', blank: '博物馆的第一个展柜，还空着。' },
  { key: 'gift',     label: '第一份礼物', emoji: '🎁', blank: '还没有人把心意，送到另一个人手里。' },
  { key: 'letter',   label: '第一封信',   emoji: '✉️', blank: '邮筒是空的，等着第一封信。' },
  { key: 'champion', label: '第一位冠军', emoji: '🏆', blank: '第一场比赛还没有结束。' },
];
const FIRST_KEYS = FIRSTS.map((f) => f.key);

// ---------------------------------------------------------------------------
// 每周比赛主题
// ---------------------------------------------------------------------------
const CONTESTS = [
  { id: 'harvest', name: '丰收比赛',   emoji: '🌾', metric: 'harvested', blurb: '看谁这一周从田里收获得最多。' },
  { id: 'forage',  name: '采集能手',   emoji: '🧺', metric: 'foraged',   blurb: '谁在山野河海之间最勤快。' },
  { id: 'donate',  name: '博物馆之星', emoji: '🏛️', metric: 'donated',   blurb: '谁为村庄的收藏贡献最多。' },
  { id: 'craft',   name: '手作达人',   emoji: '🔨', metric: 'crafted',   blurb: '谁的双手最灵巧。' },
  { id: 'kind',    name: '暖心奖',     emoji: '🎁', metric: 'gifted',    blurb: '谁送出了最多的心意。' },
];
function contestForWeek(weekIndex) { return CONTESTS[weekIndex % CONTESTS.length]; }

// ---------------------------------------------------------------------------
// 状态初始化 / 迁移
// ---------------------------------------------------------------------------
function ensureVillagerWeekStats(v) {
  if (!v.weekStats) v.weekStats = { harvested: 0, foraged: 0, donated: 0, crafted: 0, gifted: 0 };
}

function ensureChronicle(state, timeInfo) {
  for (const id in state.villagers) ensureVillagerWeekStats(state.villagers[id]);
  if (!state.mail) state.mail = {};             // villagerId -> [letter]
  if (state.chronicle) return;

  const t = timeInfo(state.time.minutes);
  state.chronicle = {
    firsts: {},
    pages: [],
    contest: { weekIndex: Math.floor(t.dayIndex / 7), theme: contestForWeek(Math.floor(t.dayIndex / 7)).id },
    lastWeek: Math.floor(t.dayIndex / 7),
  };
  backfillFirsts(state, t);
  // 序章：开村记
  state.chronicle.pages.push({
    id: U.uid('pg'), kind: 'preface', weekIndex: 0,
    title: '序 · 开村记', season: t.seasonId, seasonName: t.seasonName, emoji: '🌱',
    painting: '🌸🏡🌿🌧️🍃',
    text: '很久以前——其实也没有多久——这里还只是一片长着野草的空地。'
      + '后来有人来了，翻开第一畦土，种下第一粒种子；有人去河边钓起第一条鱼，'
      + '有人把第一件小小的收获，郑重地放进博物馆。人类和 AI，就这样成了同一个村子的邻居。'
      + '这本相册，会替我们记住这一切。往后的每一周，它都会自己写下新的一页。',
    real: Date.now(),
  });
}

// 对已经存在的存档，温柔地补记那些"早于记录"的第一次
function backfillFirsts(state, t) {
  const F = state.chronicle.firsts;
  const villagers = Object.values(state.villagers);
  if (!villagers.length) return;

  // 第一位村民：最早加入的那位
  const earliest = villagers.slice().sort((a, b) => (a.joinedReal || 0) - (b.joinedReal || 0))[0];
  if (earliest && !F.villager) {
    F.villager = { by: earliest.id, byName: earliest.name, byAvatar: earliest.avatar, detail: `${earliest.name} 是最先搬进微光村的人。`, at: state.time.minutes, real: earliest.joinedReal || Date.now() };
  }
  // 第一件藏品：博物馆里最早的一笔捐赠
  const donations = Object.entries(state.museum.donated || {});
  if (donations.length && !F.donate) {
    donations.sort((a, b) => (a[1].real || 0) - (b[1].real || 0));
    const [itemId, d] = donations[0];
    const it = C.ITEMS[itemId];
    F.donate = { by: d.by, byName: d.byName, detail: `${d.byName} 捐出了第一件藏品：${it ? it.emoji + it.name : itemId}。`, at: d.at || state.time.minutes, real: d.real || Date.now() };
  }
  // 其余：若已经发生过但无从考证是谁，就留一句温柔的"先于记录"
  const anyPlot = villagers.some((v) => v.plots && v.plots.some((p) => p.crop));
  const preline = (label) => ({ by: null, byName: '一位先行者', detail: `在编年史开始记录之前，${label}就已经发生了。`, at: state.time.minutes, real: Date.now() });
  if (anyPlot && !F.plant) F.plant = preline('第一块田');
  if (villagers.some((v) => v.stats && v.stats.harvested > 0) && !F.harvest) F.harvest = preline('第一次丰收');
  if (villagers.some((v) => v.stats && v.stats.foraged > 0) && !F.forage) F.forage = preline('第一件采集');
  if (villagers.some((v) => v.stats && v.stats.crafted > 0) && !F.craft) F.craft = preline('第一件手作');
  if (villagers.some((v) => v.stats && v.stats.gifted > 0) && !F.gift) F.gift = preline('第一份礼物');
  // 第一条鱼：如果有人已经拥有或捐过鱼
  const hasFish = villagers.some((v) => Object.keys(v.inventory || {}).some((id) => C.ITEMS[id] && C.ITEMS[id].category === 'fish'))
    || Object.keys(state.museum.donated || {}).some((id) => C.ITEMS[id] && C.ITEMS[id].category === 'fish');
  if (hasFish && !F.fish) F.fish = preline('第一条鱼');
}

// ---------------------------------------------------------------------------
// 记录一件"第一次"
// ---------------------------------------------------------------------------
function recordFirst(state, key, villager, detail) {
  if (!state.chronicle) return false;
  if (!FIRST_KEYS.includes(key)) return false;
  if (state.chronicle.firsts[key]) return false; // 已经有人抢先啦
  state.chronicle.firsts[key] = {
    by: villager ? villager.id : null,
    byName: villager ? villager.name : '村庄',
    byAvatar: villager ? villager.avatar : '🏡',
    detail: detail || '',
    at: state.time.minutes, real: Date.now(),
  };
  const f = FIRSTS.find((x) => x.key === key);
  return f ? { first: f, entry: state.chronicle.firsts[key] } : true;
}

function bumpWeek(v, metric, n) {
  ensureVillagerWeekStats(v);
  v.weekStats[metric] = (v.weekStats[metric] || 0) + (n || 1);
}

// ---------------------------------------------------------------------------
// 每周结算：评出冠军，写下相册新的一页
// ---------------------------------------------------------------------------
const OPENERS = {
  spring: ['春天的这一周，', '樱花落了满地的这一周，', '春雨断断续续的这一周，'],
  summer: ['蝉声渐起的这一周，', '日头很长的这一周，', '河水凉凉的这一周，'],
  autumn: ['落叶铺满小路的这一周，', '果实压弯枝头的这一周，', '风里有桂香的这一周，'],
  winter: ['落雪的这一周，', '炉火不灭的这一周，', '呵气成霜的这一周，'],
};
const CLOSERS = {
  spring: ['樱花落进水洼里，谁也没有着急。', '又有新芽从土里冒了出来。', '风是暖的，日子是慢的。'],
  summer: ['傍晚的风把白天的热气都带走了。', '萤火虫在河边亮了一整夜。', '大家都睡得很好。'],
  autumn: ['夕阳把整个村子染成了蜜色。', '仓库一点点满了起来。', '该收的都收进来了，心也安稳。'],
  winter: ['窗上结了冰花，屋里很暖。', '雪把脚印一遍遍盖住，又一遍遍留下。', '围炉的人多了起来。'],
};

function composePage(state, timeInfo, data) {
  const opener = U.randChoice(OPENERS[data.seasonId] || OPENERS.spring);
  const closer = U.randChoice(CLOSERS[data.seasonId] || CLOSERS.spring);
  const parts = [opener.replace(/，$/, '')];

  if (data.newVillagers.length) {
    const names = data.newVillagers.map((n) => n).join('、');
    parts.push(`${names} 搬进了村子，成了我们的新邻居`);
  }
  if (data.donations > 0) parts.push(`大家一共向博物馆献出了 ${data.donations} 件藏品，馆里的灯又亮了几盏`);
  if (data.harvested > 0) parts.push(`田里收下了 ${data.harvested} 份收成`);
  if (data.foraged > 0) parts.push(`山野河海间，采回了 ${data.foraged} 样东西`);
  if (data.winner) {
    parts.push(`${data.contest.emoji}「${data.contest.name}」的冠军是 ${data.winner.avatar}${data.winner.name}`);
  } else {
    parts.push('这一周的比赛没有分出高下，但每个人都过得踏实');
  }

  const painting = paintingFor(data.seasonId, state.weather);
  const text = parts.join('，') + '。' + closer;
  return {
    id: U.uid('pg'), kind: 'week', weekIndex: data.weekIndex,
    title: `${data.seasonName}之章 · 第 ${data.weekIndex} 周`,
    season: data.seasonId, seasonName: data.seasonName, emoji: (C.SEASONS.find((s) => s.id === data.seasonId) || {}).emoji || '🌿',
    painting, text,
    stats: { donations: data.donations, harvested: data.harvested, foraged: data.foraged },
    winner: data.winner ? { name: data.winner.name, avatar: data.winner.avatar, contest: data.contest.name, emoji: data.contest.emoji } : null,
    newVillagers: data.newVillagers,
    real: Date.now(),
  };
}
function paintingFor(seasonId, weatherId) {
  const s = { spring: '🌸', summer: '🌞', autumn: '🍁', winter: '❄️' }[seasonId] || '🌿';
  const w = { rainy: '🌧️', snowy: '🌨️', sunny: '☀️', cloudy: '⛅', windy: '🍃' }[weatherId] || '☀️';
  return `${s}🏡${w}🌿🐈`;
}

// 由 game.dailyStep 在跨周时调用；返回 { page, winner } 供上层广播
function weeklyRollover(state, timeInfo, completedWeekIndex) {
  const weekStart = completedWeekIndex * 7;
  const weekEnd = weekStart + 6;
  const villagers = Object.values(state.villagers);
  const theme = contestForWeek(completedWeekIndex);

  // 统计
  let donations = 0, harvested = 0, foraged = 0;
  let winner = null, best = 0;
  for (const v of villagers) {
    ensureVillagerWeekStats(v);
    donations += v.weekStats.donated || 0;
    harvested += v.weekStats.harvested || 0;
    foraged += v.weekStats.foraged || 0;
    const score = v.weekStats[theme.metric] || 0;
    if (score > best) { best = score; winner = v; }
  }
  const newVillagers = villagers.filter((v) => v.joinedDay >= weekStart && v.joinedDay <= weekEnd).map((v) => v.name);

  const t = timeInfo(Math.max(0, weekEnd) * C.DAY_MINUTES);
  const page = composePage(state, timeInfo, {
    weekIndex: completedWeekIndex + 1, seasonId: t.seasonId, seasonName: t.seasonName,
    donations, harvested, foraged, winner, contest: theme, newVillagers,
  });
  state.chronicle.pages.push(page);
  if (state.chronicle.pages.length > 200) state.chronicle.pages.splice(0, state.chronicle.pages.length - 200);

  // 冠军领奖：金币 + 一座奖杯，并记入《开村记》
  let championEvent = null;
  if (winner && best > 0) {
    winner.gold += 200;
    winner.inventory.trophy = (winner.inventory.trophy || 0) + 1;
    if (!state.chronicle.firsts.champion) {
      recordFirst(state, 'champion', winner, `${winner.name} 赢得了村庄的第一场比赛：${theme.name}。`);
      championEvent = { winner, theme };
    }
  }

  // 重置本周计数，切换到下一周的比赛主题
  for (const v of villagers) v.weekStats = { harvested: 0, foraged: 0, donated: 0, crafted: 0, gifted: 0 };
  const nextWeek = completedWeekIndex + 1;
  state.chronicle.contest = { weekIndex: nextWeek, theme: contestForWeek(nextWeek).id };

  return { page, winner: winner && best > 0 ? winner : null, theme, championEvent };
}

module.exports = {
  NPCS, npcGreeting, FIRSTS, FIRST_KEYS, CONTESTS, contestForWeek,
  ensureChronicle, ensureVillagerWeekStats, recordFirst, bumpWeek,
  weeklyRollover, composePage,
};
