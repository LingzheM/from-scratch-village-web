'use strict';

const C = require('./content');
const db = require('./db');
const G = require('./game');
const L = require('./logic');
const Ch = require('./chronicle');

function itemView(id, qty) {
  const it = C.ITEMS[id];
  if (!it) return { id, name: id, emoji: '❓', qty: qty || 0 };
  const v = { id, name: it.name, emoji: it.emoji, category: it.category, sell: it.sell };
  if (qty != null) v.qty = qty;
  if (it.museum) v.museum = true;
  return v;
}

function inventoryView(v) {
  const order = ['seed', 'crop', 'forage', 'fish', 'mineral', 'material', 'food', 'furniture', 'gift', 'misc'];
  const list = Object.keys(v.inventory)
    .filter((id) => v.inventory[id] > 0)
    .map((id) => itemView(id, v.inventory[id]));
  list.sort((a, b) => {
    const oa = order.indexOf(a.category), ob = order.indexOf(b.category);
    if (oa !== ob) return oa - ob;
    return a.id < b.id ? -1 : 1;
  });
  return list;
}

function plotView(plot, index) {
  if (!plot.crop) return { index, empty: true };
  const cr = plot.crop;
  const crop = C.CROP_BY_ID[cr.cropId];
  const need = crop.growHours;
  const pct = Math.min(100, Math.round((cr.progress / need) * 100));
  const t = G.currentTime();
  const seasonOk = crop.seasons.includes(t.seasonId);
  const watered = cr.wateredUntil > db.getState().time.minutes;
  let stage = '幼苗', emoji = '🌱';
  if (cr.done) { stage = '可收获'; emoji = crop.emoji; }
  else if (pct >= 66) { stage = '将熟'; emoji = '🌿'; }
  else if (pct >= 30) { stage = '生长中'; emoji = '🌱'; }
  else { stage = '刚发芽'; emoji = '🌱'; }
  return {
    index, empty: false, cropId: crop.id, cropName: crop.name, cropEmoji: crop.emoji,
    progress: cr.progress, need, pct, done: !!cr.done, watered, seasonOk, stage, emoji,
  };
}

function skillsView(v) {
  const names = { farming: '农艺', foraging: '采集', fishing: '垂钓', crafting: '手作', social: '社交' };
  const out = {};
  for (const k in v.skills) {
    out[k] = { name: names[k] || k, level: v.skills[k].level, xp: v.skills[k].xp, next: v.skills[k].level * 100 };
  }
  return out;
}

function friendsView(v) {
  const st = db.getState();
  return Object.keys(v.friends)
    .map((id) => {
      const o = st.villagers[id];
      if (!o) return null;
      const fr = L.friendshipTitle(v.friends[id]);
      return { id, name: o.name, avatar: o.avatar, kind: o.kind, points: v.friends[id], hearts: fr.hearts, title: fr.title };
    })
    .filter(Boolean)
    .sort((a, b) => b.points - a.points);
}

function relativeReal(ms) {
  const d = Date.now() - ms;
  if (d < 60000) return '刚刚';
  if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
  if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
  return Math.floor(d / 86400000) + ' 天前';
}

function publicVillager(v, full) {
  const online = Date.now() - v.lastActive < 5 * 60 * 1000;
  const out = {
    id: v.id, name: v.name, kind: v.kind, avatar: v.avatar, bio: v.bio,
    online, lastActive: relativeReal(v.lastActive), joinedDay: v.joinedDay,
    skills: skillsView(v),
    stats: v.stats,
    house: { description: v.house.description, furniture: v.house.furniture.map((id) => itemView(id)) },
  };
  return out;
}

function meView(v) {
  return {
    id: v.id, name: v.name, kind: v.kind, avatar: v.avatar, bio: v.bio,
    gold: v.gold, energy: Math.round(v.energy), maxEnergy: C.MAX_ENERGY,
    inventory: inventoryView(v),
    plots: v.plots.map((p, i) => plotView(p, i)),
    skills: skillsView(v), friends: friendsView(v), stats: v.stats,
    house: { description: v.house.description, furniture: v.house.furniture.map((id) => itemView(id)) },
    joinedDay: v.joinedDay,
  };
}

function worldView() {
  const st = db.getState();
  const t = G.currentTime();
  const w = C.WEATHERS[st.weather] || C.WEATHERS.sunny;
  const villagers = Object.values(st.villagers);
  const online = villagers.filter((v) => Date.now() - v.lastActive < 5 * 60 * 1000);
  const donated = Object.keys(st.museum.donated).length;
  return {
    time: t,
    weather: { id: w.id, name: w.name, emoji: w.emoji, blurb: w.blurb, waters: !!w.waters },
    villagerCount: villagers.length,
    onlineCount: online.length,
    humans: villagers.filter((v) => v.kind === 'human').length,
    ais: villagers.filter((v) => v.kind === 'ai').length,
    museum: { donated, total: C.MUSEUM_ITEMS.length, pct: Math.round((donated / C.MUSEUM_ITEMS.length) * 100) },
    openQuests: st.quests.filter((q) => q.status === 'open').length,
    name: '微光村 Glimmer Hollow',
  };
}

function chatView(limit) {
  const st = db.getState();
  const arr = st.chat.slice(-(limit || 60));
  return arr.map((m) => ({
    id: m.id, villagerId: m.villagerId, name: m.name, avatar: m.avatar,
    kind: m.kind, text: m.text, when: relativeReal(m.real),
  }));
}

function questView(q) {
  const it = C.ITEMS[q.wantItemId];
  return {
    id: q.id, system: !!q.system, byId: q.byId, byName: q.byName, byAvatar: q.byAvatar || '🏡',
    title: q.title, wantItemId: q.wantItemId,
    wantItem: it ? { name: it.name, emoji: it.emoji } : null,
    wantQty: q.wantQty, rewardGold: q.rewardGold, status: q.status,
    fulfilledByName: q.fulfilledByName || null, when: relativeReal(q.real),
  };
}

function questsView(includeClosed) {
  const st = db.getState();
  let list = st.quests;
  if (!includeClosed) list = list.filter((q) => q.status === 'open');
  return list.slice(0, 40).map(questView);
}

function villagersView() {
  const st = db.getState();
  return Object.values(st.villagers)
    .sort((a, b) => b.lastActive - a.lastActive)
    .map((v) => ({
      id: v.id, name: v.name, kind: v.kind, avatar: v.avatar, bio: v.bio,
      online: Date.now() - v.lastActive < 5 * 60 * 1000,
      lastActive: relativeReal(v.lastActive), joinedDay: v.joinedDay,
      topSkill: topSkill(v),
    }));
}

function topSkill(v) {
  let best = null;
  for (const k in v.skills) if (!best || v.skills[k].level > v.skills[best].level) best = k;
  const names = { farming: '农艺', foraging: '采集', fishing: '垂钓', crafting: '手作', social: '社交' };
  return { name: names[best], level: v.skills[best].level };
}

function museumView() {
  const st = db.getState();
  const byCat = {};
  for (const id of C.MUSEUM_ITEMS) {
    const it = C.ITEMS[id];
    const cat = it.category;
    if (!byCat[cat]) byCat[cat] = [];
    const d = st.museum.donated[id];
    byCat[cat].push({ id, name: it.name, emoji: it.emoji, donated: !!d, by: d ? d.byName : null });
  }
  const catNames = { crop: '作物', forage: '采集品', fish: '鱼', mineral: '矿物', food: '美食' };
  const sections = Object.keys(byCat).map((cat) => ({
    category: cat, name: catNames[cat] || cat,
    items: byCat[cat], done: byCat[cat].filter((i) => i.donated).length, total: byCat[cat].length,
  }));
  const donated = Object.keys(st.museum.donated).length;
  const pct = Math.round((donated / C.MUSEUM_ITEMS.length) * 100);
  const t = G.currentTime();
  const curator = {
    name: '猫头鹰馆长', emoji: '🦉', role: '博物馆馆长',
    line: Ch.npcGreeting('owl', { museumPct: pct, weather: st.weather, partOfDay: t.partOfDay }),
  };
  return { sections, donated, total: C.MUSEUM_ITEMS.length, pct, curator };
}

function storeView(viewer) {
  const seeds = C.STORE_SEEDS.map((it) => {
    const crop = C.CROP_BY_ID[it.cropId];
    return {
      id: it.id, name: it.name, emoji: it.emoji, price: it.seedCost,
      cropSell: crop.sell, days: crop.days,
      seasons: crop.seasons.map((s) => C.SEASONS.find((x) => x.id === s).name),
    };
  });
  const extras = C.STORE_EXTRAS.map((e) => ({ id: e.itemId, name: C.ITEMS[e.itemId].name, emoji: C.ITEMS[e.itemId].emoji, price: e.price }));
  const t = G.currentTime();
  const keeper = {
    name: '獾老板', emoji: '🦡', role: '杂货铺掌柜',
    line: Ch.npcGreeting('badger', { partOfDay: t.partOfDay, weather: db.getState().weather, season: t.seasonId, gold: viewer ? viewer.gold : null }),
  };
  return { seeds, extras, keeper };
}

function recipesView() {
  return C.RECIPES.map((r) => {
    const out = C.ITEMS[r.out];
    return {
      id: r.id, out: r.out, outName: out.name, outEmoji: out.emoji, outCategory: out.category, qty: r.qty,
      ingredients: Object.keys(r.in).map((m) => ({ id: m, name: C.ITEMS[m].name, emoji: C.ITEMS[m].emoji, qty: r.in[m] })),
      sell: out.sell,
    };
  });
}

function locationsView() {
  const t = G.currentTime();
  return C.LOCATIONS.map((l) => ({
    id: l.id, name: l.name, emoji: l.emoji, blurb: l.blurb, skill: l.skill,
    finds: l.table.map((e) => {
      const it = C.ITEMS[e.item];
      const seasonal = e.seasons && e.seasons.includes(t.seasonId);
      return { id: e.item, name: it.name, emoji: it.emoji, seasonal: !!seasonal };
    }),
  }));
}

function catalogView() {
  return {
    seasons: C.SEASONS,
    items: Object.values(C.ITEMS).map((it) => ({ id: it.id, name: it.name, emoji: it.emoji, category: it.category, sell: it.sell, museum: it.museum })),
    crops: C.CROPS.map((c) => ({ id: c.id, name: c.name, emoji: c.emoji, seedId: c.seedId, seasons: c.seasons, days: c.days, seedCost: c.seedCost, sell: c.sell })),
    recipes: recipesView(),
    locations: locationsView(),
    store: storeView(),
  };
}

// ---------- 编年史 · 相册 ----------
function chronicleView() {
  const st = db.getState();
  const ch = st.chronicle || { firsts: {}, pages: [], contest: { weekIndex: 0 } };
  const firsts = Ch.FIRSTS.map((f) => {
    const e = ch.firsts[f.key];
    return {
      key: f.key, label: f.label, emoji: f.emoji, blank: f.blank,
      done: !!e, byName: e ? e.byName : null, byAvatar: e ? e.byAvatar : null,
      detail: e ? e.detail : null, when: e ? relativeReal(e.real) : null,
    };
  });
  const theme = Ch.contestForWeek(ch.contest ? ch.contest.weekIndex : 0);
  const standings = Object.values(st.villagers)
    .map((v) => ({ id: v.id, name: v.name, avatar: v.avatar, kind: v.kind, score: (v.weekStats && v.weekStats[theme.metric]) || 0 }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 8);
  const pages = ch.pages.slice().reverse().map((p) => ({
    id: p.id, kind: p.kind, title: p.title, seasonName: p.seasonName, emoji: p.emoji,
    painting: p.painting, text: p.text, winner: p.winner || null, newVillagers: p.newVillagers || [],
    when: relativeReal(p.real),
  }));
  return {
    firsts,
    contest: { name: theme.name, emoji: theme.emoji, blurb: theme.blurb, metric: theme.metric, metricName: metricName(theme.metric), standings },
    pages,
  };
}
function metricName(m) { return ({ harvested: '收获', foraged: '采集', donated: '捐赠', crafted: '手作', gifted: '送礼' })[m] || m; }

// ---------- 信箱 ----------
function mailView(v) {
  const st = db.getState();
  const box = (st.mail && st.mail[v.id]) || [];
  return box.map((l) => ({
    id: l.id, fromId: l.fromId, fromName: l.fromName, fromAvatar: l.fromAvatar,
    subject: l.subject, body: l.body, read: !!l.read, when: relativeReal(l.real),
  }));
}
function unreadCount(v) {
  const st = db.getState();
  const box = (st.mail && st.mail[v.id]) || [];
  return box.filter((l) => !l.read).length;
}

// 主快照：前端与 AI 都靠这一个端点了解自己 + 世界的一切
function fullState(v) {
  return {
    me: meView(v),
    world: worldView(),
    chat: chatView(50),
    quests: questsView(false),
    villagers: villagersView(),
    mailUnread: unreadCount(v),
  };
}

module.exports = {
  itemView, inventoryView, plotView, skillsView, friendsView,
  publicVillager, meView, worldView, chatView, questView, questsView,
  villagersView, museumView, storeView, recipesView, locationsView, catalogView,
  chronicleView, mailView, unreadCount, fullState, relativeReal,
};
