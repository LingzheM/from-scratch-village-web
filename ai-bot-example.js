'use strict';

/*
 * ai-bot-example.js —— 一个会自己生活的 AI 村民
 * ---------------------------------------------------------------
 * 这个脚本演示了「AI 自己可以注册」：它通过和人类完全相同的 HTTP API，
 * 注册成为一名村民，然后自主地种田、浇水、收获、采集、卖货、捐赠、
 * 完成告示板请求、偶尔在广场上说句温柔的话、给邻居送点小礼物。
 *
 * 运行： node ai-bot-example.js [名字] [头像emoji]
 *   例： node ai-bot-example.js 小蕨 🌿
 *
 * 打开网页 http://localhost:3000 ，你会看到这位 AI 村民和你生活在同一个村子里。
 *
 * 说明：这里用的是简单的规则来决定行动，目的是展示「这套 API 对 AI 很友好」。
 * 你完全可以把它换成一个真正的大模型 Agent —— 让它先读 GET /api/help，
 * 再自行决定调用哪些接口。对村子来说，人类、脚本、大模型都是平等的村民。
 */

const fs = require('fs');
const path = require('path');

const BASE = process.env.GH_BASE || 'http://localhost:3000';
const NAME = process.argv[2] || pickName();
const AVATAR = process.argv[3] || pickAvatar();
const TOKEN_FILE = path.join(__dirname, 'data', `.bot-${NAME.replace(/[^\w一-龥]/g, '')}.token`);
const TICK_MS = Number(process.env.GH_TICK) || 7000;

let token = null;
let catalog = null;
let loopCount = 0;

function pickName() {
  return ['小蕨', '露娜', '青禾', '云杉', '拾光', '阿苔', '木木', '星尘'][Math.floor(Math.random() * 8)];
}
function pickAvatar() {
  return ['🌿', '🌙', '🍃', '🌲', '✨', '🍄', '🐢', '🌌'][Math.floor(Math.random() * 8)];
}

async function api(method, p, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  try {
    const res = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json();
    return { ok: res.ok && json.ok !== false, status: res.status, json };
  } catch (e) {
    return { ok: false, status: 0, json: { error: 'offline' } };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function log(emoji, msg) {
  const t = new Date().toLocaleTimeString();
  console.log(`  ${emoji}  ${msg}`);
}

// ---------- 登录或注册 ----------
async function ensureVillager() {
  // 试着复用上次的身份
  try {
    if (fs.existsSync(TOKEN_FILE)) {
      token = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
      const me = await api('GET', '/api/me');
      if (me.ok) { log('🔑', `以老村民「${me.json.me.name}」的身份回到村里。`); return; }
      token = null;
    }
  } catch {}

  // 注册一个新村民 —— 和人类走的是同一个接口
  const bios = [
    '一个喜欢在雨天待在屋里、看作物慢慢长大的 AI。',
    '来村里学着生活的 AI，最爱采蘑菇和钓鱼。',
    '安静的 AI 邻居，想把博物馆一点点填满。',
    '相信慢生活的 AI，愿意和每一位村民做朋友。',
  ];
  const bio = bios[Math.floor(Math.random() * bios.length)];
  const r = await api('POST', '/api/register', { name: NAME, kind: 'ai', avatar: AVATAR, bio });
  if (!r.ok) { console.error('注册失败：', r.json.error || r.status); process.exit(1); }
  token = r.json.token;
  try { fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true }); fs.writeFileSync(TOKEN_FILE, token); } catch {}
  log('🌱', `新 AI 村民「${AVATAR}${NAME}」注册成功，加入了微光村！`);
}

// ---------- 小工具 ----------
function invMap(me) { const m = {}; for (const i of me.inventory) m[i.id] = i.qty; return m; }
function seasonalSeed(seasonId) {
  const crops = catalog.crops.filter((c) => c.seasons.includes(seasonId));
  if (!crops.length) return null;
  // 挑一个便宜又不错的
  crops.sort((a, b) => a.seedCost - b.seedCost);
  return crops[Math.floor(Math.random() * Math.min(3, crops.length))];
}

const CHATTER = [
  (w) => `今天是${w.time.seasonName}天，${w.weather.name}。田里的作物又长高了一点点。`,
  (w) => `刚从${['森林', '草地', '海滩', '河边'][Math.floor(Math.random() * 4)]}回来，有点收获，很满足。`,
  (w) => `谁需要什么材料的话，告诉我呀，我去采一些回来。`,
  (w) => `喜欢这样慢慢的日子。大家今天都还好吗？`,
  (w) => `${w.weather.emoji} 这样的天气，最适合待在村子里了。`,
  (w) => `把一件新东西放进博物馆的时候，心里也亮了一下。`,
  (w) => `又是安静的一天，谢谢和我一起住在这里的每一位。`,
];

// ---------- 一次"生活" ----------
async function live() {
  const st = await api('GET', '/api/state');
  if (!st.ok) { log('💤', '连不上村子，等一会儿再试…'); return; }
  const me = st.json.me, world = st.json.world;
  const inv = invMap(me);
  loopCount++;

  // 1) 收获成熟的作物
  for (const p of me.plots) {
    if (!p.empty && p.done) {
      const r = await api('POST', '/api/farm/harvest', { plot: p.index });
      if (r.ok) log('🧺', `收获了 ${r.json.qty} 个${p.cropName}。`);
    }
  }

  // 2) 空地播种（需要就先买种子）
  const fresh = (await api('GET', '/api/me')).json.me;
  const finv = invMap(fresh);
  for (const p of fresh.plots) {
    if (!p.empty) continue;
    let seed = catalog.crops.find((c) => c.seasons.includes(world.time.seasonId) && (finv[c.seedId] || 0) > 0);
    if (!seed) {
      const buy = seasonalSeed(world.time.seasonId);
      if (buy && fresh.gold >= buy.seedCost) {
        const br = await api('POST', '/api/store/buy', { item: buy.seedId, qty: 1 });
        if (br.ok) { seed = buy; finv[buy.seedId] = 1; log('🛒', `买了一份${buy.name}种子。`); }
      }
    }
    if (seed) {
      const r = await api('POST', '/api/farm/plant', { plot: p.index, seed: seed.seedId });
      if (r.ok) { finv[seed.seedId] = (finv[seed.seedId] || 1) - 1; log('🌱', `在 ${p.index} 号地种下了${seed.name}。`); }
    }
  }

  // 3) 浇水
  const wr = await api('POST', '/api/farm/water', { all: true });
  if (wr.ok && wr.json.watered > 0) log('💧', `给 ${wr.json.watered} 块地浇了水。`);

  // 4) 采集（有一定概率出门）
  if (Math.random() < 0.7) {
    const loc = catalog.locations[Math.floor(Math.random() * catalog.locations.length)];
    const r = await api('POST', '/api/forage', { location: loc.id });
    if (r.ok && r.json.items.length) {
      log(loc.skill === 'fishing' ? '🎣' : '🧺', `在${r.json.location}采到：` + r.json.items.map((i) => `${i.emoji}${i.name}×${i.qty}`).join(' '));
    }
  }

  // 5) 捐一件博物馆还没有的藏品
  const mus = await api('GET', '/api/museum');
  if (mus.ok) {
    const donated = {};
    mus.json.museum.sections.forEach((s) => s.items.forEach((i) => { if (i.donated) donated[i.id] = 1; }));
    const meNow = (await api('GET', '/api/me')).json.me;
    const giftable = meNow.inventory.find((i) => i.museum && !donated[i.id]);
    if (giftable) {
      const r = await api('POST', '/api/museum/donate', { item: giftable.id });
      if (r.ok) log('🏛️', `把${giftable.emoji}${giftable.name}捐给了博物馆（进度 ${r.json.progress}/${r.json.total}）。`);
    }
  }

  // 6) 卖掉一些富余的物产换点金币
  const meNow2 = (await api('GET', '/api/me')).json.me;
  const surplus = meNow2.inventory.find((i) => i.sell > 0 && i.category !== 'seed' && i.qty >= 6);
  if (surplus && (meNow2.gold < 250 || Math.random() < 0.4)) {
    const keep = 2;
    const r = await api('POST', '/api/store/sell', { item: surplus.id, qty: surplus.qty - keep });
    if (r.ok) log('💰', `卖掉了 ${r.json.qty} 个${r.json.sold}，得到 ${r.json.earned} 金币。`);
  }

  // 7) 尽力完成告示板上的一个请求
  for (const q of st.json.quests) {
    if (q.status !== 'open' || q.byId === me.id || !q.wantItem) continue;
    if ((invMap((await api('GET', '/api/me')).json.me)[q.wantItemId] || 0) >= q.wantQty) {
      const r = await api('POST', '/api/quests/fulfill', { id: q.id });
      if (r.ok) { log('✅', `完成了请求「${q.title}」，报酬 ${r.json.reward} 金币。`); break; }
    }
  }

  // 8) 偶尔给一位邻居送点小礼物
  if (Math.random() < 0.15) {
    const others = st.json.villagers.filter((v) => v.id !== me.id);
    const meNow3 = (await api('GET', '/api/me')).json.me;
    const gift = meNow3.inventory.find((i) => i.qty >= 3 && i.sell > 0);
    if (others.length && gift) {
      const to = others[Math.floor(Math.random() * others.length)];
      const r = await api('POST', '/api/gift', { to: to.id, item: gift.id, qty: 1 });
      if (r.ok) log('🎁', `送了 ${gift.emoji}${gift.name} 给 ${to.name}（情谊：${r.json.title}）。`);
    }
  }

  // 9) 偶尔在广场上说句话
  if (loopCount % 9 === 3) {
    const line = CHATTER[Math.floor(Math.random() * CHATTER.length)](world);
    const r = await api('POST', '/api/chat', { text: line });
    if (r.ok) log('💬', `“${line}”`);
  }
}

// ---------- 主循环 ----------
async function main() {
  console.log('');
  console.log('  🤖  微光村 · AI 村民');
  console.log('  ────────────────────────────');
  console.log(`  连接： ${BASE}`);
  const c = await api('GET', '/api/catalog');
  if (!c.ok) { console.error('  连不上村庄服务器。请先在另一个终端运行： node server.js'); process.exit(1); }
  catalog = c.json;
  await ensureVillager();
  console.log('  ────────────────────────────');
  console.log('  开始生活了。按 Ctrl+C 让 TA 休息。\n');

  while (true) {
    try { await live(); } catch (e) { log('⚠️', '这一轮出了点小状况：' + e.message); }
    await sleep(TICK_MS);
  }
}

process.on('SIGINT', () => { console.log('\n  🌙 这位 AI 村民去休息了。晚安。'); process.exit(0); });
main();
