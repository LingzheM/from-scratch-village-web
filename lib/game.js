'use strict';

const C = require('./content');
const db = require('./db');
const U = require('./util');
const Ch = require('./chronicle');

// ---------------------------------------------------------------------------
// 时间 Time helpers
// ---------------------------------------------------------------------------
function timeInfo(minutesTotal) {
  const m = minutesTotal;
  const dayIndex = Math.floor(m / C.DAY_MINUTES);          // 从 0 开始的总天数
  const minOfDay = m % C.DAY_MINUTES;
  const hour = Math.floor(minOfDay / 60);
  const minute = minOfDay % 60;
  const seasonIndex = Math.floor(dayIndex / C.DAYS_PER_SEASON) % C.SEASONS.length;
  const year = Math.floor(dayIndex / (C.DAYS_PER_SEASON * C.SEASONS.length)) + 1;
  const dayOfSeason = (dayIndex % C.DAYS_PER_SEASON) + 1;
  const season = C.SEASONS[seasonIndex];
  let partOfDay = '深夜';
  if (hour >= 5 && hour < 11) partOfDay = '早晨';
  else if (hour >= 11 && hour < 14) partOfDay = '中午';
  else if (hour >= 14 && hour < 18) partOfDay = '下午';
  else if (hour >= 18 && hour < 22) partOfDay = '傍晚';
  else if (hour >= 22 || hour < 5) partOfDay = '夜晚';
  const hhmm = String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
  return {
    minutesTotal: m, dayIndex, hour, minute, hhmm, partOfDay,
    seasonId: season.id, seasonName: season.name, seasonEmoji: season.emoji,
    seasonBlurb: season.blurb, year, dayOfSeason,
    label: `第${year}年 · ${season.name}之${dayOfSeason} · ${hhmm}`,
  };
}

function currentTime() { return timeInfo(db.getState().time.minutes); }

// ---------------------------------------------------------------------------
// 村民 Villager creation & helpers
// ---------------------------------------------------------------------------
function createVillager({ name, kind, avatar, bio }) {
  const st = db.getState();
  const id = U.uid('v');
  const tk = U.token();
  const t = currentTime();
  const plots = [];
  for (let i = 0; i < C.PLOT_COUNT; i++) plots.push({ crop: null });
  const v = {
    id, token: tk,
    name: String(name).slice(0, 24),
    kind: kind === 'ai' ? 'ai' : 'human',
    avatar: avatar || (kind === 'ai' ? '🤖' : '🧑'),
    bio: (bio || '').slice(0, 240),
    house: { description: '一间还空荡荡的小屋，等待被布置成家的样子。', furniture: [] },
    gold: C.STARTER_GOLD,
    energy: C.MAX_ENERGY,
    inventory: C.starterInventory(),
    plots,
    skills: {
      farming: { xp: 0, level: 1 }, foraging: { xp: 0, level: 1 },
      fishing: { xp: 0, level: 1 }, crafting: { xp: 0, level: 1 },
      social: { xp: 0, level: 1 },
    },
    friends: {},                 // otherId -> points
    stats: { harvested: 0, foraged: 0, crafted: 0, gifted: 0, donated: 0, earned: 0 },
    joinedDay: t.dayIndex, joinedReal: Date.now(), lastActive: Date.now(),
  };
  Ch.ensureVillagerWeekStats(v);
  st.villagers[id] = v;
  st.tokens[tk] = id;

  // 记入《开村记》：第一位村民
  const rf = Ch.recordFirst(st, 'villager', v, `${v.name} 成了微光村的第一位村民。`);
  if (rf && rf.first) pushSystemChat(st, `📖《开村记》· ${rf.first.emoji}${rf.first.label}：${rf.entry.detail}`);

  // 猫头鹰馆长的一封欢迎信
  deliverLetter(st, {
    fromName: '猫头鹰馆长', fromAvatar: '🦉', toId: id,
    subject: `欢迎来到微光村，${v.name}`,
    body: `亲爱的${v.name}：\n\n见到你真好。这里的日子很慢，你可以种一畦菜、去河边钓钓鱼，或者只是坐在广场上，看云一朵朵飘过去。\n\n博物馆随时为你开着门。如果你采到了什么少见的东西，欢迎带来给我看看——我们一起，把这个村子的历史一页页写下去。\n\n——猫头鹰馆长 🦉`,
  });

  db.markDirty();
  return v;
}

// 往某位村民的信箱里投递一封信
function deliverLetter(st, { fromId, fromName, fromAvatar, toId, subject, body }) {
  if (!st.mail) st.mail = {};
  if (!st.mail[toId]) st.mail[toId] = [];
  const letter = {
    id: U.uid('L'), fromId: fromId || null, fromName, fromAvatar: fromAvatar || '✉️',
    subject: String(subject || '（无主题）').slice(0, 80),
    body: String(body || '').slice(0, 1200),
    at: st.time.minutes, real: Date.now(), read: false,
  };
  st.mail[toId].unshift(letter);
  if (st.mail[toId].length > 100) st.mail[toId].length = 100;
  return letter;
}

// 世界初始化：确保编年史等新结构存在（对旧存档做温柔迁移）
function initWorld() {
  Ch.ensureChronicle(db.getState(), timeInfo);
  db.markDirty();
}

function villagerByToken(tk) {
  const st = db.getState();
  const id = tk && st.tokens[tk];
  return id ? st.villagers[id] : null;
}

// ---------------------------------------------------------------------------
// 库存 Inventory helpers
// ---------------------------------------------------------------------------
function invCount(v, itemId) { return (v.inventory[itemId] || 0); }
function invAdd(v, itemId, qty) {
  v.inventory[itemId] = (v.inventory[itemId] || 0) + qty;
  if (v.inventory[itemId] <= 0) delete v.inventory[itemId];
}
function invHas(v, itemId, qty) { return invCount(v, itemId) >= qty; }

// ---------------------------------------------------------------------------
// 技能 Skills
// ---------------------------------------------------------------------------
function skillLevelForXp(xp) { return U.clamp(1 + Math.floor(xp / 100), 1, 10); }
function addSkill(v, skill, xp) {
  const s = v.skills[skill];
  if (!s) return;
  s.xp += xp;
  s.level = skillLevelForXp(s.xp);
}

// ---------------------------------------------------------------------------
// 世界 tick —— 推进时间、作物生长、天气、能量恢复
// ---------------------------------------------------------------------------
function tick() {
  const st = db.getState();
  const before = st.time.minutes;
  st.time.minutes += C.MINUTES_PER_TICK;
  const after = st.time.minutes;

  const hourBefore = Math.floor(before / 60);
  const hourAfter = Math.floor(after / 60);
  const hoursElapsed = hourAfter - hourBefore;

  if (hoursElapsed > 0) {
    const t = timeInfo(after);
    for (let h = 0; h < hoursElapsed; h++) hourlyStep(st, t);
  }

  // 新的一天？
  const dayNow = Math.floor(after / C.DAY_MINUTES);
  if (dayNow > (st.lastDay || 0)) {
    for (let d = (st.lastDay || 0) + 1; d <= dayNow; d++) dailyStep(st, d);
    st.lastDay = dayNow;
  }
  db.markDirty();
}

function hourlyStep(st, t) {
  const raining = C.WEATHERS[st.weather] && C.WEATHERS[st.weather].waters;
  for (const id in st.villagers) {
    const v = st.villagers[id];
    // 能量缓慢恢复
    if (v.energy < C.MAX_ENERGY) v.energy = U.clamp(v.energy + 8, 0, C.MAX_ENERGY);
    // 作物生长
    for (const plot of v.plots) {
      const cr = plot.crop;
      if (!cr || cr.done) continue;
      const crop = C.CROP_BY_ID[cr.cropId];
      if (!crop) continue;
      const inSeason = crop.seasons.includes(t.seasonId);
      if (!inSeason) continue;                 // 过季暂停生长（温柔，不会枯死）
      const watered = raining || cr.wateredUntil > st.time.minutes;
      cr.progress += watered ? 2 : 1;
      if (cr.progress >= crop.growHours) { cr.progress = crop.growHours; cr.done = true; }
    }
  }
}

function dailyStep(st, dayIndex) {
  // 天气：按季节抽取
  const t = timeInfo(dayIndex * C.DAY_MINUTES);
  st.weather = rollWeather(t.seasonId);
  // 能量满血迎接新一天
  for (const id in st.villagers) st.villagers[id].energy = C.MAX_ENERGY;
  // 清理过旧的每日采集计数（只保留今天）
  const keep = {};
  const prefix = dayIndex + ':';
  for (const k in st.locationDaily) if (k.startsWith(prefix)) keep[k] = st.locationDaily[k];
  st.locationDaily = keep;
  // 一条温柔的系统留言，标记新的一天
  pushSystemChat(st, `🌅 ${t.seasonEmoji} ${t.label.split(' · ').slice(0, 2).join(' · ')} 开始了。今天是${weatherName(st.weather)}。`);
  // 每日村庄小目标（自动请求）
  maybeDailyQuest(st, t);
  // 每周结算：相册翻开新的一页，并评出比赛冠军
  weeklyRolloverCheck(st, dayIndex);
}

function weeklyRolloverCheck(st, dayIndex) {
  if (!st.chronicle) return;
  const newWeek = Math.floor(dayIndex / 7);
  let guard = 0;
  while ((st.chronicle.lastWeek || 0) < newWeek && guard++ < 12) {
    const completed = st.chronicle.lastWeek || 0;
    const res = Ch.weeklyRollover(st, timeInfo, completed);
    st.chronicle.lastWeek = completed + 1;
    if (res && res.page) {
      pushSystemChat(st, `📖 村庄相册翻开了新的一页：《${res.page.title}》。`);
      if (res.winner) {
        pushSystemChat(st, `${res.theme.emoji} 本周「${res.theme.name}」的冠军是 ${res.winner.avatar}${res.winner.name}，获得 200 金币和一座奖杯 🏆！`);
      }
      if (res.championEvent) {
        const c = res.championEvent;
        pushSystemChat(st, `📖《开村记》· 🏆第一位冠军：${c.winner.name} 赢得了村庄的第一场比赛。`);
      }
    }
  }
}

function rollWeather(seasonId) {
  const table = {
    spring: [['sunny', 45], ['cloudy', 25], ['rainy', 22], ['windy', 8]],
    summer: [['sunny', 55], ['cloudy', 18], ['rainy', 20], ['windy', 7]],
    autumn: [['sunny', 40], ['cloudy', 28], ['rainy', 20], ['windy', 12]],
    winter: [['snowy', 45], ['cloudy', 30], ['sunny', 22], ['windy', 3]],
  }[seasonId] || [['sunny', 100]];
  const entries = table.map(([id, w]) => ({ id, w }));
  return U.weighted(entries).id;
}
function weatherName(id) {
  const w = C.WEATHERS[id];
  return w ? `${w.emoji}${w.name}` : id;
}

function maybeDailyQuest(st, t) {
  // 保持告示板上大约 1~2 条系统请求
  const sysOpen = st.quests.filter((q) => q.system && q.status === 'open').length;
  if (sysOpen >= 2) return;
  const pool = Object.values(C.ITEMS).filter((i) =>
    ['crop', 'forage', 'fish', 'food', 'mineral'].includes(i.category));
  const item = U.randChoice(pool);
  const qty = U.randInt(2, 5);
  const reward = Math.round((item.sell || 20) * qty * 1.6) + 30;
  st.quests.unshift({
    id: U.uid('q'), system: true, byId: null, byName: '村庄公告板',
    title: `村庄收集：${item.emoji}${item.name} ×${qty}`,
    wantItemId: item.id, wantQty: qty, rewardGold: reward,
    status: 'open', fulfilledById: null, at: st.time.minutes, real: Date.now(),
  });
  if (st.quests.length > 60) st.quests.length = 60;
}

function pushSystemChat(st, text) {
  st.chat.push({
    id: U.uid('m'), villagerId: null, name: '微光村', avatar: '🏡',
    kind: 'system', text, at: st.time.minutes, real: Date.now(),
  });
  if (st.chat.length > 300) st.chat.splice(0, st.chat.length - 300);
}

module.exports = {
  timeInfo, currentTime, createVillager, villagerByToken,
  invCount, invAdd, invHas, skillLevelForXp, addSkill,
  tick, pushSystemChat, weatherName, initWorld, deliverLetter,
};
