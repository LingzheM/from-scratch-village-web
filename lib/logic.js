'use strict';

const C = require('./content');
const db = require('./db');
const G = require('./game');
const U = require('./util');
const Ch = require('./chronicle');

// 记录一件"第一次"，并在广场上翻开《开村记》的新一页
function maybeFirst(st, key, v, detail) {
  const r = Ch.recordFirst(st, key, v, detail);
  if (r && r.first) G.pushSystemChat(st, `📖《开村记》· ${r.first.emoji}${r.first.label}：${detail}`);
}

// 统一的可预期错误：api 层会把它变成 400 + 友好中文提示。
class GameError extends Error {
  constructor(msg) { super(msg); this.game = true; }
}
function fail(msg) { throw new GameError(msg); }

function touch(v) { v.lastActive = Date.now(); }

function spendEnergy(v, action) {
  const cost = C.ENERGY[action] || 0;
  if (v.energy < cost) {
    fail('今天有点累了，能量不够啦。歇一会儿能量会慢慢恢复，睡一觉（新的一天）就满血了 🌙');
  }
  v.energy -= cost;
}

function requireItemId(id) {
  const it = C.ITEMS[id];
  if (!it) fail(`没有叫「${id}」的东西哦。`);
  return it;
}

// ---------------------------------------------------------------------------
// 农田 Farming
// ---------------------------------------------------------------------------
function plant(v, plotIndex, seedId) {
  plotIndex = Number(plotIndex);
  const plot = v.plots[plotIndex];
  if (!plot) fail('没有这块田地。田地编号是 0 到 ' + (v.plots.length - 1) + '。');
  if (plot.crop) fail('这块地已经种着东西了。');
  const seed = C.ITEMS[seedId];
  if (!seed || seed.category !== 'seed') fail('这不是种子。');
  if (!G.invHas(v, seedId, 1)) fail(`你没有${seed.name}，先去杂货铺买一些吧。`);
  const crop = C.CROP_BY_ID[seed.cropId];
  const t = G.currentTime();
  if (!crop.seasons.includes(t.seasonId)) {
    const s = crop.seasons.map((x) => C.SEASONS.find((ss) => ss.id === x).name).join('/');
    fail(`现在是${t.seasonName}季，${crop.name}要在${s}季才能种。`);
  }
  spendEnergy(v, 'plant');
  G.invAdd(v, seedId, -1);
  plot.crop = { cropId: crop.id, progress: 0, wateredUntil: 0, done: false, plantedAt: db.getState().time.minutes };
  maybeFirst(db.getState(), 'plant', v, `${v.name} 翻开第一畦土，种下了${crop.name}。`);
  touch(v); db.markDirty();
  return { plotIndex, planted: crop.name };
}

function water(v, plotIndex) {
  plotIndex = Number(plotIndex);
  const plot = v.plots[plotIndex];
  if (!plot) fail('没有这块田地。');
  if (!plot.crop) fail('这块地是空的，没有需要浇水的作物。');
  if (plot.crop.done) fail('这作物已经熟啦，直接收获吧。');
  spendEnergy(v, 'water');
  plot.crop.wateredUntil = db.getState().time.minutes + 20 * 60; // 浇一次水管约 20 游戏小时
  touch(v); db.markDirty();
  return { plotIndex, watered: true };
}

function waterAll(v) {
  let n = 0;
  const st = db.getState();
  for (let i = 0; i < v.plots.length; i++) {
    const cr = v.plots[i].crop;
    if (cr && !cr.done && cr.wateredUntil <= st.time.minutes) {
      if (v.energy < C.ENERGY.water) break;
      v.energy -= C.ENERGY.water;
      cr.wateredUntil = st.time.minutes + 20 * 60;
      n++;
    }
  }
  touch(v); db.markDirty();
  return { watered: n };
}

function harvest(v, plotIndex) {
  plotIndex = Number(plotIndex);
  const plot = v.plots[plotIndex];
  if (!plot) fail('没有这块田地。');
  if (!plot.crop) fail('这块地是空的。');
  if (!plot.crop.done) fail('这作物还没长好，再等等（可以浇水让它长快一点）。');
  spendEnergy(v, 'harvest');
  const crop = C.CROP_BY_ID[plot.crop.cropId];
  let qty = 1;
  const lvl = v.skills.farming.level;
  if (Math.random() < lvl * 0.03) qty += 1;   // 农艺越高，越可能多收一份
  G.invAdd(v, crop.id, qty);
  G.addSkill(v, 'farming', crop.days * 5);
  v.stats.harvested += qty;
  Ch.bumpWeek(v, 'harvested', qty);
  maybeFirst(db.getState(), 'harvest', v, `${v.name} 迎来了第一次丰收：${crop.name}。`);
  plot.crop = null;
  touch(v); db.markDirty();
  return { harvested: crop.name, qty, item: crop.id };
}

function clearPlot(v, plotIndex) {
  plotIndex = Number(plotIndex);
  const plot = v.plots[plotIndex];
  if (!plot) fail('没有这块田地。');
  if (!plot.crop) fail('这块地本来就是空的。');
  plot.crop = null;
  touch(v); db.markDirty();
  return { cleared: plotIndex };
}

// ---------------------------------------------------------------------------
// 采集 / 钓鱼 Foraging & fishing
// ---------------------------------------------------------------------------
const DAILY_LOCATION_CAP = 15;

function forage(v, locationId) {
  const loc = C.LOCATION_BY_ID[locationId];
  if (!loc) fail('没有这个地方。可以去的地方：' + C.LOCATIONS.map((l) => l.id).join('、'));
  spendEnergy(v, 'forage');
  const st = db.getState();
  const t = G.currentTime();
  const day = t.dayIndex;
  const key = `${day}:${loc.id}:${v.id}`;
  const used = st.locationDaily[key] || 0;
  if (used >= DAILY_LOCATION_CAP) {
    v.energy += C.ENERGY.forage; // 退还能量，因为没采成
    fail(`今天在${loc.name}已经转了好几圈啦，换个地方看看，或者明天再来吧。`);
  }
  st.locationDaily[key] = used + 1;

  const skill = loc.skill; // foraging / fishing
  const lvl = v.skills[skill].level;
  let count = 1 + U.randInt(0, 1);
  if (lvl >= 3) count += 1;
  if (lvl >= 7) count += 1;

  const entries = loc.table.map((e) => {
    let w = e.w;
    if (e.seasons && e.seasons.includes(t.seasonId)) w *= 2.5;
    return { item: e.item, w };
  });

  const found = {};
  for (let i = 0; i < count; i++) {
    const pick = U.weighted(entries);
    if (!pick) break;
    found[pick.item] = (found[pick.item] || 0) + 1;
  }
  for (const id in found) G.invAdd(v, id, found[id]);
  G.addSkill(v, skill, 5 + count);
  v.stats.foraged += count;
  Ch.bumpWeek(v, 'foraged', count);
  maybeFirst(st, 'forage', v, `${v.name} 在${loc.name}留下了第一串脚印。`);
  if (Object.keys(found).some((id) => C.ITEMS[id] && C.ITEMS[id].category === 'fish')) {
    maybeFirst(st, 'fish', v, `${v.name} 从${loc.name}钓起了第一条鱼。`);
  }
  touch(v); db.markDirty();

  const items = Object.keys(found).map((id) => ({
    item: id, name: C.ITEMS[id].name, emoji: C.ITEMS[id].emoji, qty: found[id],
  }));
  return { location: loc.name, skill, items, remaining: DAILY_LOCATION_CAP - (used + 1) };
}

// ---------------------------------------------------------------------------
// 制作 Crafting
// ---------------------------------------------------------------------------
function craft(v, recipeId, times) {
  const r = C.RECIPE_BY_ID[recipeId];
  if (!r) fail('没有这个配方。');
  times = U.clamp(Math.floor(Number(times) || 1), 1, 50);
  // 检查材料是否足够做 times 次
  for (const mat in r.in) {
    if (!G.invHas(v, mat, r.in[mat] * times)) {
      const it = C.ITEMS[mat];
      fail(`材料不够：需要 ${r.in[mat] * times} 个${it.emoji}${it.name}，你只有 ${G.invCount(v, mat)} 个。`);
    }
  }
  if (v.energy < C.ENERGY.craft * times) {
    // 能做几次就做几次
    times = Math.max(1, Math.floor(v.energy / C.ENERGY.craft));
    if (times < 1) fail('能量不够做手工啦，歇一会儿吧。');
  }
  let madeQty = 0;
  for (let n = 0; n < times; n++) {
    for (const mat in r.in) G.invAdd(v, mat, -r.in[mat]);
    let out = r.qty;
    const lvl = v.skills.crafting.level;
    if (Math.random() < lvl * 0.02) out += 1; // 熟能生巧，偶尔多做一个
    G.invAdd(v, r.out, out);
    madeQty += out;
    v.energy -= C.ENERGY.craft;
    G.addSkill(v, 'crafting', r.xp);
  }
  v.stats.crafted += madeQty;
  Ch.bumpWeek(v, 'crafted', madeQty);
  const it = C.ITEMS[r.out];
  maybeFirst(db.getState(), 'craft', v, `${v.name} 做出了第一件手作：${it.emoji}${it.name}。`);
  touch(v); db.markDirty();
  return { crafted: it.name, item: r.out, qty: madeQty, emoji: it.emoji };
}

// ---------------------------------------------------------------------------
// 商店 Store（买 / 卖）
// ---------------------------------------------------------------------------
function buyPrice(itemId) {
  const it = C.ITEMS[itemId];
  if (it.category === 'seed') return it.seedCost;
  const extra = C.STORE_EXTRAS.find((e) => e.itemId === itemId);
  if (extra) return extra.price;
  return null; // 不出售
}

function buy(v, itemId, qty) {
  const it = requireItemId(itemId);
  qty = U.clamp(Math.floor(Number(qty) || 1), 1, 999);
  const price = buyPrice(itemId);
  if (price == null) fail(`杂货铺不卖${it.name}。`);
  const total = price * qty;
  if (v.gold < total) fail(`金币不够：需要 ${total} 金，你有 ${v.gold} 金。`);
  v.gold -= total;
  G.invAdd(v, itemId, qty);
  touch(v); db.markDirty();
  return { bought: it.name, qty, spent: total, gold: v.gold };
}

function sell(v, itemId, qty) {
  const it = requireItemId(itemId);
  qty = U.clamp(Math.floor(Number(qty) || 1), 1, 99999);
  if (!it.sell || it.sell <= 0) fail(`${it.name}没法卖出。`);
  if (!G.invHas(v, itemId, qty)) fail(`你没有那么多${it.name}（只有 ${G.invCount(v, itemId)} 个）。`);
  const total = it.sell * qty;
  G.invAdd(v, itemId, -qty);
  v.gold += total;
  v.stats.earned += total;
  touch(v); db.markDirty();
  return { sold: it.name, qty, earned: total, gold: v.gold };
}

// ---------------------------------------------------------------------------
// 社交 Chat & 礼物 & 好感
// ---------------------------------------------------------------------------
function chat(v, text) {
  text = String(text == null ? '' : text).trim().slice(0, 280);
  if (!text) fail('说点什么呢？');
  const st = db.getState();
  st.chat.push({
    id: U.uid('m'), villagerId: v.id, name: v.name, avatar: v.avatar,
    kind: v.kind, text, at: st.time.minutes, real: Date.now(),
  });
  if (st.chat.length > 300) st.chat.splice(0, st.chat.length - 300);
  G.addSkill(v, 'social', 2);
  touch(v); db.markDirty();
  return { posted: true };
}

function friendshipTitle(points) {
  if (points >= 900) return { hearts: 10, title: '挚友' };
  const hearts = U.clamp(Math.floor(points / 100), 0, 10);
  if (hearts >= 9) return { hearts, title: '挚友' };
  if (hearts >= 6) return { hearts, title: '好友' };
  if (hearts >= 3) return { hearts, title: '朋友' };
  if (hearts >= 1) return { hearts, title: '熟人' };
  return { hearts: 0, title: '刚认识' };
}

function gift(v, toId, itemId, qty) {
  const st = db.getState();
  const to = st.villagers[toId];
  if (!to) fail('找不到这位村民。');
  if (to.id === v.id) fail('不用给自己送礼物啦，善待自己有很多别的方式 🌿');
  const it = requireItemId(itemId);
  qty = U.clamp(Math.floor(Number(qty) || 1), 1, 99);
  if (!G.invHas(v, itemId, qty)) fail(`你没有那么多${it.name}。`);
  spendEnergy(v, 'gift');
  G.invAdd(v, itemId, -qty);
  G.invAdd(to, itemId, qty);
  // 好感度：基于礼物价值 + 礼物类别加成
  const value = (it.sell || 5) + (it.giftBonus || 0);
  const gain = Math.round(value / 6) * qty + qty;
  v.friends[to.id] = (v.friends[to.id] || 0) + gain;
  to.friends[v.id] = (to.friends[v.id] || 0) + gain;
  G.addSkill(v, 'social', 4);
  v.stats.gifted += qty;
  Ch.bumpWeek(v, 'gifted', qty);
  maybeFirst(st, 'gift', v, `${v.name} 把第一份礼物送到了${to.name}手里。`);
  touch(v); db.markDirty();
  // 广场上留下一条温柔的记录
  G.pushSystemChat(st, `🎁 ${v.avatar}${v.name} 送给 ${to.avatar}${to.name} ${qty} 个${it.emoji}${it.name}。`);
  const fr = friendshipTitle(v.friends[to.id]);
  return { gifted: it.name, qty, to: to.name, friendship: v.friends[to.id], hearts: fr.hearts, title: fr.title };
}

// ---------------------------------------------------------------------------
// 博物馆 Museum（村庄共享收藏）
// ---------------------------------------------------------------------------
function donate(v, itemId) {
  const it = requireItemId(itemId);
  if (!it.museum) fail(`${it.name}不能捐给博物馆（博物馆收集作物、采集品、鱼、矿石和美食）。`);
  const st = db.getState();
  if (st.museum.donated[itemId]) fail(`${it.name}已经在博物馆里展出啦，换一件没捐过的吧。`);
  if (!G.invHas(v, itemId, 1)) fail(`你手上没有${it.name}。`);
  spendEnergy(v, 'donate');
  G.invAdd(v, itemId, -1);
  st.museum.donated[itemId] = { by: v.id, byName: v.name, at: st.time.minutes, real: Date.now() };
  v.stats.donated += 1;
  Ch.bumpWeek(v, 'donated', 1);
  maybeFirst(st, 'donate', v, `${v.name} 献出了第一件藏品：${it.emoji}${it.name}。`);
  G.addSkill(v, 'social', 3);
  const total = C.MUSEUM_ITEMS.length;
  const have = Object.keys(st.museum.donated).length;
  touch(v); db.markDirty();
  G.pushSystemChat(st, `🏛️ ${v.avatar}${v.name} 向博物馆捐赠了${it.emoji}${it.name}！村庄收藏进度 ${have}/${total}。`);
  return { donated: it.name, progress: have, total };
}

// ---------------------------------------------------------------------------
// 告示板 Quests / requests
// ---------------------------------------------------------------------------
function postQuest(v, { title, wantItemId, wantQty, rewardGold }) {
  const it = requireItemId(wantItemId);
  wantQty = U.clamp(Math.floor(Number(wantQty) || 1), 1, 99);
  rewardGold = U.clamp(Math.floor(Number(rewardGold) || 0), 0, 1000000);
  if (v.gold < rewardGold) fail('你的金币不足以支付这份报酬（报酬会先托管在告示板）。');
  const open = db.getState().quests.filter((q) => q.byId === v.id && q.status === 'open').length;
  if (open >= 5) fail('你已经贴了不少请求啦，先等一些被完成或撤下吧。');
  v.gold -= rewardGold; // 托管
  const q = {
    id: U.uid('q'), system: false, byId: v.id, byName: v.name, byAvatar: v.avatar,
    title: (title || `求购 ${it.emoji}${it.name} ×${wantQty}`).slice(0, 80),
    wantItemId: it.id, wantQty, rewardGold,
    status: 'open', fulfilledById: null, at: db.getState().time.minutes, real: Date.now(),
  };
  db.getState().quests.unshift(q);
  touch(v); db.markDirty();
  return { posted: true, quest: q };
}

function fulfillQuest(v, questId) {
  const st = db.getState();
  const q = st.quests.find((x) => x.id === questId);
  if (!q) fail('找不到这条请求。');
  if (q.status !== 'open') fail('这条请求已经被完成或撤下了。');
  if (q.byId === v.id) fail('这是你自己贴的请求哦。');
  const it = requireItemId(q.wantItemId);
  if (!G.invHas(v, q.wantItemId, q.wantQty)) {
    fail(`需要 ${q.wantQty} 个${it.emoji}${it.name}，你只有 ${G.invCount(v, q.wantItemId)} 个。`);
  }
  G.invAdd(v, q.wantItemId, -q.wantQty);
  v.gold += q.rewardGold;
  v.stats.earned += q.rewardGold;
  q.status = 'done';
  q.fulfilledById = v.id;
  q.fulfilledByName = v.name;
  // 交付给发布者（系统请求则物品并入博物馆式的"村庄仓库"——这里直接消失，视作上交村庄）
  if (q.byId) {
    const poster = st.villagers[q.byId];
    if (poster) {
      G.invAdd(poster, q.wantItemId, q.wantQty);
      // 发布者与完成者互相增加一点好感
      poster.friends[v.id] = (poster.friends[v.id] || 0) + q.wantQty * 2;
      v.friends[poster.id] = (v.friends[poster.id] || 0) + q.wantQty * 2;
    }
  }
  G.addSkill(v, 'social', 5);
  touch(v); db.markDirty();
  G.pushSystemChat(st, `✅ ${v.avatar}${v.name} 完成了「${q.title}」，获得 ${q.rewardGold} 金。`);
  return { fulfilled: q.title, reward: q.rewardGold, gold: v.gold };
}

function cancelQuest(v, questId) {
  const st = db.getState();
  const q = st.quests.find((x) => x.id === questId);
  if (!q) fail('找不到这条请求。');
  if (q.byId !== v.id) fail('只能撤下自己贴的请求。');
  if (q.status !== 'open') fail('这条请求已经结束了。');
  q.status = 'cancelled';
  v.gold += q.rewardGold; // 退还托管的报酬
  touch(v); db.markDirty();
  return { cancelled: true, refunded: q.rewardGold };
}

// ---------------------------------------------------------------------------
// 个人资料与小屋 Profile & house
// ---------------------------------------------------------------------------
function updateProfile(v, { bio, avatar, name }) {
  if (typeof bio === 'string') v.bio = bio.slice(0, 240);
  if (typeof avatar === 'string' && avatar.trim()) v.avatar = Array.from(avatar.trim())[0] || v.avatar;
  if (typeof name === 'string' && name.trim()) v.name = name.trim().slice(0, 24);
  touch(v); db.markDirty();
  return { updated: true };
}

function decorateHouse(v, { description, place, remove }) {
  if (typeof description === 'string') v.house.description = description.slice(0, 400);
  if (place) {
    const it = C.ITEMS[place];
    if (!it || it.category !== 'furniture') fail('这不是可以摆放的家具。');
    if (!G.invHas(v, place, 1)) fail(`你没有${it ? it.name : '这件家具'}。`);
    G.invAdd(v, place, -1);
    v.house.furniture.push(place);
  }
  if (remove) {
    const idx = v.house.furniture.indexOf(remove);
    if (idx >= 0) {
      v.house.furniture.splice(idx, 1);
      G.invAdd(v, remove, 1); // 收回背包
    }
  }
  touch(v); db.markDirty();
  return { house: v.house };
}

// ---------------------------------------------------------------------------
// 信件 Mail —— 比广场聊天更私密的一封信
// ---------------------------------------------------------------------------
function sendLetter(v, toId, subject, body) {
  const st = db.getState();
  const to = st.villagers[toId];
  if (!to) fail('找不到这位收信人。');
  if (to.id === v.id) fail('给自己写信……也不是不行，不过不如去广场上和大家说说话？');
  body = String(body == null ? '' : body).trim();
  if (!body) fail('信的内容还空着呢。');
  const letter = G.deliverLetter(st, {
    fromId: v.id, fromName: v.name, fromAvatar: v.avatar, toId: to.id,
    subject: subject || `来自${v.name}的一封信`, body,
  });
  G.addSkill(v, 'social', 4);
  v.friends[to.id] = (v.friends[to.id] || 0) + 3;
  to.friends[v.id] = (to.friends[v.id] || 0) + 3;
  maybeFirst(st, 'letter', v, `${v.name} 给${to.name}寄出了第一封信。`);
  touch(v); db.markDirty();
  return { sent: true, to: to.name, letterId: letter.id };
}

function readLetter(v, letterId) {
  const st = db.getState();
  const box = (st.mail && st.mail[v.id]) || [];
  const letter = box.find((l) => l.id === letterId);
  if (!letter) fail('找不到这封信。');
  letter.read = true;
  db.markDirty();
  return { read: true };
}

module.exports = {
  GameError,
  plant, water, waterAll, harvest, clearPlot,
  forage, craft, buy, sell, buyPrice,
  chat, gift, donate, friendshipTitle,
  postQuest, fulfillQuest, cancelQuest,
  updateProfile, decorateHouse,
  sendLetter, readLetter,
};
