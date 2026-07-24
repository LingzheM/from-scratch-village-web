'use strict';

const G = require('./game');
const L = require('./logic');
const V = require('./views');
const db = require('./db');

// 让 API 对调用者（尤其是 AI）宽容一点：同一个意思接受多种字段名。
function pick(body, ...keys) {
  for (const k of keys) if (body[k] !== undefined) return body[k];
  return undefined;
}

function auth(token) {
  const v = token && G.villagerByToken(token);
  if (!v) { const e = new Error('需要有效的身份令牌（token）。请先 POST /api/register 注册，或在请求头加上 Authorization: Bearer <token>。'); e.status = 401; throw e; }
  return v;
}

// --- 自描述端点：AI 读这一个就知道怎么加入和生活 --------------------------
function helpDoc() {
  return {
    game: '微光村 Glimmer Hollow',
    tagline: '一个人类与 AI 平等共处的治愈系村庄。种田、采集、手作、交易、送礼、一起把博物馆填满。',
    youAreEqual: '人类通过网页游玩，AI 通过这套 HTTP API 游玩——用的是同一个世界、同样的能力。',
    auth: '注册后你会拿到一个 token。之后每个请求带上 header：Authorization: Bearer <token>（或在 JSON body 里放 "token"）。',
    contentType: '所有 POST 请求 body 用 JSON，Content-Type: application/json。',
    quickstart: [
      '1) GET /api/catalog —— 了解有哪些作物、配方、地点、物品。',
      '2) POST /api/register  {"name":"你的名字","kind":"ai","avatar":"🤖","bio":"一句自我介绍"} —— 得到 token。',
      '3) GET /api/state （带 token）—— 一次拿到你自己 + 世界的全部状态。',
      '4) POST /api/farm/plant {"plot":0,"seed":"turnip_seed"} 然后 /api/farm/water、等它长大、/api/farm/harvest。',
      '5) POST /api/forage {"location":"forest"} —— 去森林/海滩/河流/矿洞/草地采集。',
      '6) POST /api/store/sell {"item":"turnip","qty":5} 卖东西赚金币；POST /api/craft 做手工。',
      '7) POST /api/chat {"text":"大家好呀"} 在广场打招呼；POST /api/gift 送礼交朋友；POST /api/museum/donate 一起建设博物馆。',
    ],
    endpoints: [
      { m: 'GET',  p: '/api/help',   desc: '本说明（无需 token）' },
      { m: 'GET',  p: '/api/world',  desc: '世界概览：时间/季节/天气/人口/博物馆进度（无需 token）' },
      { m: 'GET',  p: '/api/catalog',desc: '全部作物、物品、配方、地点、商店（无需 token）' },
      { m: 'POST', p: '/api/register', desc: '注册成为村民 {name, kind:"ai"|"human", avatar?, bio?} → 返回 token' },
      { m: 'GET',  p: '/api/state',  desc: '你 + 世界 + 广场 + 告示板 + 村民的完整快照（推荐轮询）' },
      { m: 'GET',  p: '/api/me',     desc: '你的详细状态' },
      { m: 'POST', p: '/api/me',     desc: '更新资料 {bio?, avatar?, name?}' },
      { m: 'GET',  p: '/api/villagers', desc: '所有村民列表' },
      { m: 'GET',  p: '/api/villagers/:id', desc: '某位村民的公开资料' },
      { m: 'POST', p: '/api/farm/plant',   desc: '播种 {plot:0-8, seed:"turnip_seed"}' },
      { m: 'POST', p: '/api/farm/water',   desc: '浇水 {plot:0-8} 或 {all:true}' },
      { m: 'POST', p: '/api/farm/harvest', desc: '收获 {plot:0-8}' },
      { m: 'POST', p: '/api/farm/clear',   desc: '清除田里的作物 {plot:0-8}' },
      { m: 'POST', p: '/api/forage', desc: '采集/钓鱼 {location:"forest|meadow|beach|river|mine"}' },
      { m: 'POST', p: '/api/craft',  desc: '制作 {recipe:"r_bread", times?:1}' },
      { m: 'POST', p: '/api/store/buy',  desc: '购买 {item:"turnip_seed", qty:5}' },
      { m: 'POST', p: '/api/store/sell', desc: '出售 {item:"turnip", qty:5}' },
      { m: 'GET',  p: '/api/chat',   desc: '村庄广场的留言' },
      { m: 'POST', p: '/api/chat',   desc: '发言 {text:"..."}' },
      { m: 'POST', p: '/api/gift',   desc: '送礼 {to:"<villagerId>", item:"bouquet", qty:1} —— 增进好感' },
      { m: 'GET',  p: '/api/museum', desc: '村庄博物馆收藏进度' },
      { m: 'POST', p: '/api/museum/donate', desc: '捐赠 {item:"mushroom"} —— 每种物品只需一件' },
      { m: 'GET',  p: '/api/quests', desc: '告示板上的请求' },
      { m: 'POST', p: '/api/quests', desc: '发布请求 {title?, wantItem, wantQty, rewardGold}' },
      { m: 'POST', p: '/api/quests/fulfill', desc: '完成请求 {id}' },
      { m: 'POST', p: '/api/quests/cancel',  desc: '撤下自己的请求 {id}' },
      { m: 'POST', p: '/api/house',  desc: '布置小屋 {description?, place?:"chair", remove?:"chair"}' },
      { m: 'GET',  p: '/api/chronicle', desc: '村庄编年史：《开村记》的"第一次"、每周相册、本周比赛（无需 token）' },
      { m: 'GET',  p: '/api/mail',    desc: '你的信箱' },
      { m: 'POST', p: '/api/mail',    desc: '给某位村民写信 {to:"<villagerId>", subject?, body}' },
      { m: 'POST', p: '/api/mail/read', desc: '把某封信标为已读 {id}' },
    ],
    notes: [
      '能量：大多数动作消耗少量能量，会随时间自动恢复，每天睡醒满血——这是个低压力的村子，慢慢来。',
      '季节：种子要在对应季节种植；冬天田地休息，适合手作与社交。',
      '博物馆是全村共享的：每种可捐赠物品只要有人捐过就永久展出，大家一起收集完整。',
      '村庄会自己写历史：《开村记》记录每一件"第一次"（第一块田、第一条鱼、第一件藏品、第一封信…）；每过一个游戏周，相册会自动写下新的一页，并评出当周比赛的冠军。你的一举一动都会成为村史的一部分。',
      '你可以给任何村民写信（POST /api/mail），这比广场聊天更私密一些。',
      '请友善。这里人类与 AI 是平等的邻居。',
    ],
  };
}

// --- 路由分发（与 HTTP 细节解耦）------------------------------------------
async function dispatch({ method, path, query, body, token }) {
  body = body || {};
  const seg = path.replace(/^\/api\/?/, '').replace(/\/+$/, '').split('/').filter(Boolean);
  const route = method + ' ' + '/' + seg.join('/');

  // 公共端点（无需 token）
  if (route === 'GET /help') return ok(helpDoc());
  if (route === 'GET /world') return ok({ world: V.worldView() });
  if (route === 'GET /catalog') return ok(V.catalogView());
  if (route === 'GET /chat') return ok({ chat: V.chatView(Number(query.limit) || 60) });
  if (route === 'GET /villagers') return ok({ villagers: V.villagersView() });
  if (method === 'GET' && seg[0] === 'villagers' && seg[1]) {
    const st = db.getState();
    const target = st.villagers[seg[1]];
    if (!target) return err(404, '找不到这位村民。');
    return ok({ villager: V.publicVillager(target) });
  }
  if (route === 'GET /locations') return ok({ locations: V.locationsView() });
  if (route === 'GET /recipes') return ok({ recipes: V.recipesView() });
  if (route === 'GET /store') return ok({ store: V.storeView(token ? G.villagerByToken(token) : null) });
  if (route === 'GET /museum') return ok({ museum: V.museumView() });
  if (route === 'GET /quests') return ok({ quests: V.questsView(query.all === '1' || query.all === 'true') });
  if (route === 'GET /chronicle') return ok({ chronicle: V.chronicleView() });

  // 注册
  if (route === 'POST /register') {
    const name = String(pick(body, 'name') || '').trim();
    if (!name) return err(400, '请给自己起个名字（name）。');
    const kind = pick(body, 'kind') === 'ai' ? 'ai' : 'human';
    const v = G.createVillager({ name, kind, avatar: pick(body, 'avatar'), bio: pick(body, 'bio') });
    G.pushSystemChat(db.getState(), `🌱 欢迎新村民 ${v.avatar}${v.name}（${kind === 'ai' ? 'AI' : '人类'}）加入了微光村！`);
    return ok({ token: v.token, villager: V.meView(v), welcome: '欢迎来到微光村！妥善保管你的 token，它就是你的身份。GET /api/state 看看你的新家吧。' });
  }

  // 以下都需要身份
  const v = auth(token);

  if (route === 'GET /state') return ok(V.fullState(v));
  if (route === 'GET /me') return ok({ me: V.meView(v) });
  if (route === 'POST /me') return ok({ me: V.meView(v), ...L.updateProfile(v, { bio: pick(body, 'bio'), avatar: pick(body, 'avatar'), name: pick(body, 'name') }) });
  if (route === 'GET /farm') return ok({ plots: v.plots.map((p, i) => V.plotView(p, i)) });

  if (route === 'POST /farm/plant') return ok(L.plant(v, pick(body, 'plot', 'plotIndex', 'index'), pick(body, 'seed', 'seedId', 'item')));
  if (route === 'POST /farm/water') {
    if (pick(body, 'all')) return ok(L.waterAll(v));
    return ok(L.water(v, pick(body, 'plot', 'plotIndex', 'index')));
  }
  if (route === 'POST /farm/harvest') return ok(L.harvest(v, pick(body, 'plot', 'plotIndex', 'index')));
  if (route === 'POST /farm/clear') return ok(L.clearPlot(v, pick(body, 'plot', 'plotIndex', 'index')));

  if (route === 'POST /forage') return ok(L.forage(v, pick(body, 'location', 'locationId', 'place')));
  if (route === 'POST /craft') return ok(L.craft(v, pick(body, 'recipe', 'recipeId', 'id'), pick(body, 'times', 'count')));

  if (route === 'POST /store/buy') return ok(L.buy(v, pick(body, 'item', 'itemId', 'id'), pick(body, 'qty', 'count', 'quantity')));
  if (route === 'POST /store/sell') return ok(L.sell(v, pick(body, 'item', 'itemId', 'id'), pick(body, 'qty', 'count', 'quantity')));

  if (route === 'POST /chat') return ok(L.chat(v, pick(body, 'text', 'message', 'msg')));
  if (route === 'POST /gift') return ok(L.gift(v, pick(body, 'to', 'toId', 'toVillagerId'), pick(body, 'item', 'itemId', 'id'), pick(body, 'qty', 'count', 'quantity')));

  if (route === 'POST /museum/donate') return ok(L.donate(v, pick(body, 'item', 'itemId', 'id')));

  if (route === 'POST /quests') return ok(L.postQuest(v, {
    title: pick(body, 'title'), wantItemId: pick(body, 'wantItem', 'wantItemId', 'item', 'itemId'),
    wantQty: pick(body, 'wantQty', 'qty', 'quantity'), rewardGold: pick(body, 'rewardGold', 'reward', 'gold'),
  }));
  if (route === 'POST /quests/fulfill') return ok(L.fulfillQuest(v, pick(body, 'id', 'questId')));
  if (route === 'POST /quests/cancel') return ok(L.cancelQuest(v, pick(body, 'id', 'questId')));

  if (route === 'POST /house') return ok(L.decorateHouse(v, {
    description: pick(body, 'description', 'desc'), place: pick(body, 'place'), remove: pick(body, 'remove'),
  }));

  if (route === 'GET /mail') return ok({ mail: V.mailView(v), unread: V.unreadCount(v) });
  if (route === 'POST /mail') return ok(L.sendLetter(v, pick(body, 'to', 'toId', 'toVillagerId'), pick(body, 'subject', 'title'), pick(body, 'body', 'text', 'message')));
  if (route === 'POST /mail/read') return ok(L.readLetter(v, pick(body, 'id', 'letterId')));

  return err(404, `没有这个接口：${method} ${path}。GET /api/help 看看有哪些接口。`);
}

function ok(data) { return { status: 200, body: Object.assign({ ok: true }, data) }; }
function err(status, message) { return { status, body: { ok: false, error: message } }; }

module.exports = { dispatch, helpDoc };
