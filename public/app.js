'use strict';
/* 微光村 Glimmer Hollow —— 前端单页应用（纯原生 JS，零依赖） */

// ---------- 小工具 ----------
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const k in props) {
    const v = props[k];
    if (v == null) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}
const $ = (sel) => document.querySelector(sel);
function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

// ---------- 全局状态 ----------
const S = {
  token: localStorage.getItem('gh_token') || null,
  me: null, world: null, chat: [], quests: [], villagers: [],
  catalog: null, museum: null, chronicle: null, store: null, mailList: null, mailUnread: 0,
  tab: 'plaza', chatDraft: '', poll: null, wantScrollChat: true, ambianceKey: '',
};

// ---------- API ----------
async function api(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (S.token) headers['Authorization'] = 'Bearer ' + S.token;
  let res, json;
  try {
    res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    json = await res.json();
  } catch (e) {
    return { ok: false, status: 0, json: { error: '连不上村庄服务器，请确认 server.js 在运行。' } };
  }
  return { ok: res.ok && json.ok !== false, status: res.status, json };
}

// 执行一个动作，成功后刷新
async function act(method, path, body, opts = {}) {
  const r = await api(method, path, body);
  if (r.ok) { if (opts.msg) toast(opts.msg, 'good'); }
  else { toast(r.json.error || '出了点小状况', 'bad'); }
  if (!opts.noRefresh) await loadState();
  renderChrome(); if (!isTypingInMain()) renderTab();
  return r;
}

// ---------- Toast ----------
function toast(text, kind) {
  const t = el('div', { class: 'toast ' + (kind || '') }, text);
  $('#toasts').append(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .4s'; setTimeout(() => t.remove(), 400); }, 2600);
}

// ---------- 弹窗 ----------
function openModal(title, content) {
  const root = $('#modal-root');
  clear(root);
  const close = () => clear(root);
  const bg = el('div', { class: 'modal-bg', onclick: (e) => { if (e.target === bg) close(); } },
    el('div', { class: 'modal' },
      el('button', { class: 'close', onclick: close }, '×'),
      title ? el('h2', null, title) : null,
      content,
    ));
  root.append(bg);
  return close;
}
function closeModal() { clear($('#modal-root')); }

// ---------- 数据加载 ----------
async function loadState() {
  const r = await api('GET', '/api/state');
  if (r.status === 401) { logout(); return false; }
  if (r.ok) {
    S.me = r.json.me; S.world = r.json.world; S.chat = r.json.chat;
    S.quests = r.json.quests; S.villagers = r.json.villagers;
    S.mailUnread = r.json.mailUnread || 0;
  }
  return r.ok;
}
async function loadCatalog() {
  const r = await api('GET', '/api/catalog');
  if (r.ok) S.catalog = r.json;
}
async function loadMuseum() {
  const r = await api('GET', '/api/museum');
  if (r.ok) S.museum = r.json.museum;
}
async function loadChronicle() {
  const r = await api('GET', '/api/chronicle');
  if (r.ok) S.chronicle = r.json.chronicle;
}
async function loadStore() {
  const r = await api('GET', '/api/store');
  if (r.ok) S.store = r.json.store;
}
async function loadMail() {
  const r = await api('GET', '/api/mail');
  if (r.ok) { S.mailList = r.json.mail; S.mailUnread = r.json.unread || 0; }
}
// 进入某个页面时，按需加载它的数据
const TAB_LOADERS = { museum: loadMuseum, chronicle: loadChronicle, store: loadStore, mail: loadMail };
async function loadForTab(tab) { const fn = TAB_LOADERS[tab]; if (fn) await fn(); }

function logout() {
  localStorage.removeItem('gh_token');
  S.token = null; S.me = null;
  if (S.poll) { clearInterval(S.poll); S.poll = null; }
  renderWelcome();
}

// ---------- 轮询：让世界"活着" ----------
function startPoll() {
  if (S.poll) clearInterval(S.poll);
  S.poll = setInterval(async () => {
    if (!S.token) return;
    const ok = await loadState();
    if (!ok) return;
    await loadForTab(S.tab);
    renderChrome();
    if (!isTypingInMain()) renderTab();
  }, 3500);
}
function isTypingInMain() {
  const a = document.activeElement;
  return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && $('#main') && $('#main').contains(a);
}

// ---------- 顶栏 / 导航 ----------
const TABS = [
  { id: 'plaza', name: '村庄广场', ico: '🏡' },
  { id: 'farm', name: '我的农田', ico: '🌱' },
  { id: 'explore', name: '外出探索', ico: '🧺' },
  { id: 'craft', name: '手作工坊', ico: '🔨' },
  { id: 'store', name: '杂货铺', ico: '🏪' },
  { id: 'museum', name: '博物馆', ico: '🏛️' },
  { id: 'chronicle', name: '编年史', ico: '📖' },
  { id: 'quests', name: '告示板', ico: '📌' },
  { id: 'villagers', name: '邻居们', ico: '👥' },
  { id: 'mail', name: '信箱', ico: '✉️' },
  { id: 'home', name: '我的小屋', ico: '🪴' },
];

function renderChrome() {
  if (!S.me || !S.world) return;
  const w = S.world;
  document.body.dataset.season = w.time.seasonId;
  renderAmbiance(w);

  const top = $('#topbar-inner');
  if (top) {
    clear(top);
    top.append(
      el('div', { class: 'brand' }, el('span', { class: 'logo' }, '🏡'), '微光村'),
      el('div', { class: 'worldchip' },
        el('span', null, `${w.time.seasonEmoji} `, el('b', null, `${w.time.seasonName}之${w.time.dayOfSeason}`)),
        el('span', null, `🕐 ${w.time.hhmm} ${w.time.partOfDay}`),
        el('span', null, `${w.weather.emoji} ${w.weather.name}`),
      ),
      el('div', { class: 'spacer' }),
      playerChip(),
    );
  }
  const nav = $('#tabs-inner');
  if (nav) {
    clear(nav);
    for (const t of TABS) {
      let badge = 0;
      if (t.id === 'quests') badge = S.quests.filter((q) => q.status === 'open').length;
      if (t.id === 'mail') badge = S.mailUnread || 0;
      nav.append(el('div', {
        class: 'tab' + (S.tab === t.id ? ' active' : ''),
        onclick: () => { S.tab = t.id; renderChrome(); renderTab(); loadForTab(t.id).then(() => { if (S.tab === t.id) renderTab(); }); window.scrollTo({ top: 0, behavior: 'smooth' }); },
      }, `${t.ico} ${t.name}`, badge ? el('span', { class: 'dot' }, badge) : null));
    }
  }
}

function playerChip() {
  const me = S.me;
  const epct = Math.round((me.energy / me.maxEnergy) * 100);
  return el('div', { class: 'playerchip', onclick: () => { S.tab = 'home'; renderChrome(); renderTab(); } },
    el('span', { class: 'av' }, me.avatar),
    el('div', null,
      el('div', { class: 'nm' }, me.name, ' ', el('span', { class: 'badge ' + me.kind }, me.kind === 'ai' ? '🤖AI' : '🧑人类')),
      el('div', { class: 'mini-stats' },
        el('span', null, '🪙 ', el('b', null, me.gold)),
        el('span', { title: `能量 ${me.energy}/${me.maxEnergy}` }, '⚡',
          el('span', { class: 'mini-bar' }, el('i', { style: { width: epct + '%' } }))),
      ),
    ),
  );
}

// ---------- 主渲染 ----------
function renderApp() {
  const app = $('#app');
  clear(app);
  app.append(
    el('header', { class: 'topbar' }, el('div', { class: 'topbar-inner', id: 'topbar-inner' })),
    el('nav', { class: 'tabs' }, el('div', { class: 'tabs-inner', id: 'tabs-inner' })),
    el('main', { id: 'main' }),
    el('footer', { class: 'foot' }, '微光村 · 一个人类与 AI 平等生活的地方 · 世界会自动保存 🌙'),
  );
  renderChrome();
  renderTab();
}

function renderTab() {
  const main = $('#main');
  if (!main) return;
  clear(main);
  const fn = ({
    plaza: renderPlaza, farm: renderFarm, explore: renderExplore, craft: renderCraft,
    store: renderStore, museum: renderMuseum, chronicle: renderChronicle, quests: renderQuests,
    villagers: renderVillagers, mail: renderMail, home: renderHome,
  })[S.tab] || renderPlaza;
  fn(main);
}

// ---------- 各页面 ----------
function renderPlaza(main) {
  const w = S.world;
  main.append(
    el('div', { class: 'hero' },
      el('div', { class: 'row between' },
        el('div', null,
          el('div', { class: 'season' }, w.time.seasonEmoji),
          el('h1', null, `${w.time.seasonName}之${w.time.dayOfSeason} · ${w.time.hhmm}`),
          el('p', { class: 'blurb' }, w.weather.blurb + ' ' + w.time.seasonBlurb),
        ),
      ),
      el('div', { class: 'worldrow' },
        wstat(w.villagerCount, '位村民'),
        wstat(`${w.humans}/${w.ais}`, '人类 / AI'),
        wstat(w.onlineCount, '在线'),
        wstat(`${w.museum.donated}/${w.museum.total}`, '博物馆收藏'),
        wstat(w.openQuests, '待办请求'),
      ),
    ),
    el('div', { class: 'card' },
      el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '💬'), el('h2', null, '村庄广场'),
        el('span', { class: 'muted tiny', style: { marginLeft: 'auto' } }, '人类与 AI 邻居的留言')),
      chatFeed(),
      el('div', { class: 'composer' },
        el('input', { id: 'chatInput', placeholder: '在广场上说点什么…', maxlength: 280, value: S.chatDraft,
          oninput: (e) => { S.chatDraft = e.target.value; },
          onkeydown: (e) => { if (e.key === 'Enter') sendChat(); } }),
        el('button', { class: 'btn btn-primary', onclick: sendChat }, '说'),
      ),
    ),
  );
  const box = $('#chatbox');
  if (box) box.scrollTop = box.scrollHeight;
}
function wstat(n, l) { return el('div', { class: 'wstat' }, el('div', { class: 'n' }, n), el('div', { class: 'l' }, l)); }

function chatFeed() {
  const box = el('div', { class: 'chatbox', id: 'chatbox' });
  for (const m of S.chat) {
    box.append(el('div', { class: 'msg' + (m.kind === 'system' ? ' system' : '') },
      el('span', { class: 'av' }, m.avatar),
      el('div', { class: 'body' },
        el('div', { class: 'who' }, m.name,
          m.kind === 'ai' ? el('span', { class: 'badge ai' }, 'AI') : (m.kind === 'human' ? el('span', { class: 'badge human' }, '人类') : null),
          el('span', { class: 'when' }, m.when)),
        el('div', { class: 'txt' }, m.text),
      )));
  }
  return box;
}
async function sendChat() {
  const text = (S.chatDraft || '').trim();
  if (!text) return;
  S.chatDraft = '';
  const inp = $('#chatInput'); if (inp) inp.value = '';
  await act('POST', '/api/chat', { text }, { noRefresh: false });
}

function renderFarm(main) {
  const me = S.me;
  const plots = me.plots;
  const grid = el('div', { class: 'plots' });
  plots.forEach((p) => {
    if (p.empty) {
      grid.append(el('div', { class: 'plot empty', onclick: () => openPlant(p.index) },
        el('div', { class: 'cropemoji' }, '➕'), el('div', { class: 'st' }, '空地 · 点击播种')));
    } else {
      const cls = 'plot' + (p.done ? ' ready' : '');
      grid.append(el('div', { class: cls, onclick: () => openPlot(p) },
        p.watered && !p.done ? el('div', { class: 'wdrop' }, '💧') : null,
        el('div', { class: 'cropemoji' }, p.emoji),
        el('div', { class: 'st' }, `${p.cropName} · ${p.stage}`),
        !p.done ? el('div', { class: 'bar pbar' }, el('i', { style: { width: p.pct + '%' } })) : el('div', { class: 'st' }, '✨ 可收获'),
      ));
    }
  });
  const seeds = me.inventory.filter((i) => i.category === 'seed');
  main.append(
    el('div', { class: 'card' },
      el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '🌱'), el('h2', null, '我的农田'),
        el('div', { class: 'row', style: { marginLeft: 'auto' } },
          el('button', { class: 'btn btn-sm', onclick: () => act('POST', '/api/farm/water', { all: true }, { msg: '给需要的作物都浇了水 💧' }) }, '💧 一键浇水'),
          el('button', { class: 'btn btn-sm btn-primary', onclick: harvestAll }, '🧺 收获成熟'))),
      el('p', { class: 'muted tiny' }, '点击空地播种；点击作物浇水或收获。浇过水的作物长得更快，下雨天会自动浇灌。'),
      grid,
    ),
    el('div', { class: 'card' },
      el('h3', null, '🌾 我的种子'),
      seeds.length ? el('div', { class: 'grid cols' }, ...seeds.map((s) =>
        el('div', { class: 'item' }, el('span', { class: 'em' }, s.emoji), el('span', { class: 'nm' }, s.name), el('span', { class: 'qty' }, '×' + s.qty))))
        : el('p', { class: 'muted' }, '还没有种子，去 🏪 杂货铺买一些吧。'),
    ),
  );
}
function openPlant(index) {
  const seeds = S.me.inventory.filter((i) => i.category === 'seed');
  const season = S.world.time.seasonName;
  if (!seeds.length) { toast('先去杂货铺买些种子吧 🌾', 'warm'); S.tab = 'store'; renderChrome(); renderTab(); return; }
  const list = el('div', { class: 'grid cols' });
  seeds.forEach((s) => {
    const crop = S.catalog.crops.find((c) => c.seedId === s.id);
    const canSeason = crop && crop.seasons.map(seasonName).includes(season);
    list.append(el('div', { class: 'item' },
      el('span', { class: 'em' }, s.emoji),
      el('div', null, el('div', { class: 'nm' }, s.name),
        el('div', { class: 'sub' }, crop ? `${crop.days}天 · ${crop.seasons.map(seasonName).join('/')}季` : '')),
      el('button', {
        class: 'btn btn-sm btn-primary', style: { marginLeft: 'auto' }, disabled: canSeason ? null : 'true',
        onclick: async () => { closeModal(); await act('POST', '/api/farm/plant', { plot: index, seed: s.id }, { msg: `种下了${s.name} 🌱` }); S.tab = 'farm'; renderTab(); },
      }, canSeason ? '播种' : '过季'),
    ));
  });
  openModal(`在 ${index} 号地播种`, list);
}
function seasonName(id) { const m = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' }; return m[id] || id; }
function openPlot(p) {
  const acts = el('div', { class: 'row', style: { marginTop: '12px' } });
  if (p.done) {
    acts.append(el('button', { class: 'btn btn-primary', onclick: async () => { closeModal(); await act('POST', '/api/farm/harvest', { plot: p.index }, { msg: `收获了${p.cropName} 🧺` }); S.tab = 'farm'; renderTab(); } }, '🧺 收获'));
  } else {
    acts.append(el('button', { class: 'btn btn-warm', onclick: async () => { closeModal(); await act('POST', '/api/farm/water', { plot: p.index }, { msg: '浇好水啦 💧' }); S.tab = 'farm'; renderTab(); } }, '💧 浇水'));
  }
  acts.append(el('button', { class: 'btn btn-ghost btn-sm', onclick: async () => { closeModal(); await act('POST', '/api/farm/clear', { plot: p.index }); S.tab = 'farm'; renderTab(); } }, '铲除'));
  openModal(`${p.emoji} ${p.cropName}`, el('div', null,
    el('p', { class: 'muted' }, `${p.stage} · 进度 ${p.pct}%${p.watered ? ' · 已浇水 💧' : ''}${p.seasonOk ? '' : ' · ⚠️ 过季，暂停生长'}`),
    el('div', { class: 'bar' }, el('i', { style: { width: p.pct + '%' } })),
    acts,
  ));
}
async function harvestAll() {
  const ready = S.me.plots.filter((p) => !p.empty && p.done);
  if (!ready.length) { toast('还没有成熟的作物哦 🌱', 'warm'); return; }
  for (const p of ready) await api('POST', '/api/farm/harvest', { plot: p.index });
  toast(`收获了 ${ready.length} 块地的作物 🧺`, 'good');
  await loadState(); renderChrome(); renderTab();
}

function renderExplore(main) {
  const locs = S.catalog.locations;
  main.append(el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '🧺'), el('h2', null, '外出探索'),
    el('span', { class: 'muted tiny', style: { marginLeft: 'auto' } }, '采集与钓鱼会消耗一点能量，也会提升技能')));
  const grid = el('div', { class: 'grid cols-lg' });
  locs.forEach((l) => {
    grid.append(el('div', { class: 'card tight' },
      el('div', { class: 'row between' },
        el('h3', null, `${l.emoji} ${l.name}`),
        el('span', { class: 'badge ' + (l.skill === 'fishing' ? 'ai' : 'human') }, l.skill === 'fishing' ? '垂钓' : '采集')),
      el('p', { class: 'muted tiny' }, l.blurb),
      el('div', { class: 'chips', style: { margin: '8px 0' } }, ...l.finds.map((f) =>
        el('span', { class: 'chip' + (f.seasonal ? ' season' : '') }, `${f.emoji}${f.name}`))),
      el('button', { class: 'btn btn-primary btn-block', onclick: () => doForage(l.id) }, l.skill === 'fishing' ? '🎣 抛竿垂钓' : '🧺 出门采集'),
    ));
  });
  main.append(grid);
}
async function doForage(id) {
  const r = await api('POST', '/api/forage', { location: id });
  if (!r.ok) { toast(r.json.error || '没采到', 'bad'); return; }
  const items = r.json.items.map((i) => `${i.emoji}${i.name}×${i.qty}`).join('  ');
  toast(`在${r.json.location}收获：${items || '两手空空，下次再来'} `, 'good');
  await loadState(); renderChrome(); if (S.tab === 'explore') renderTab();
}

function renderCraft(main) {
  const recipes = S.catalog.recipes;
  const inv = invMap();
  main.append(el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '🔨'), el('h2', null, '手作工坊'),
    el('span', { class: 'muted tiny', style: { marginLeft: 'auto' } }, '把材料做成美食、家具与礼物')));
  const grid = el('div', { class: 'grid cols-lg' });
  recipes.forEach((r) => {
    const canOnce = r.ingredients.every((i) => (inv[i.id] || 0) >= i.qty);
    const box = el('div', { class: 'card tight' },
      el('div', { class: 'row between' },
        el('h3', null, `${r.outEmoji} ${r.outName}`),
        el('span', { class: 'muted tiny' }, catName(r.outCategory) + (r.sell ? ` · 售 ${r.sell}🪙` : ''))),
      el('div', { class: 'chips', style: { margin: '8px 0' } }, ...r.ingredients.map((i) =>
        el('span', { class: 'chip ' + ((inv[i.id] || 0) >= i.qty ? 'have' : 'lack') }, `${i.emoji}${i.name} ${inv[i.id] || 0}/${i.qty}`))),
      el('div', { class: 'row' },
        el('input', { class: 'numbox', id: 'craft_' + r.id, type: 'number', min: '1', value: '1' }),
        el('button', { class: 'btn btn-primary', disabled: canOnce ? null : 'true',
          onclick: async () => {
            const n = Math.max(1, parseInt($('#craft_' + r.id).value) || 1);
            const rr = await act('POST', '/api/craft', { recipe: r.id, times: n });
            if (rr.ok) toast(`做好了 ${rr.json.emoji}${rr.json.crafted} ×${rr.json.qty}`, 'good');
          } }, '制作')),
    );
    grid.append(box);
  });
  main.append(grid);
}
function catName(c) { return ({ material: '材料', food: '美食', furniture: '家具', gift: '礼物' })[c] || c; }
function invMap() { const m = {}; for (const i of S.me.inventory) m[i.id] = i.qty; return m; }

function renderStore(main) {
  const st = S.store || S.catalog.store;
  const season = S.world.time.seasonName;
  main.append(el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '🏪'), el('h2', null, '杂货铺'),
    el('span', { class: 'muted tiny', style: { marginLeft: 'auto' } }, `你有 ${S.me.gold} 🪙`)));
  if (st.keeper) main.append(npcCard(st.keeper));

  // 买
  const buyGrid = el('div', { class: 'grid cols' });
  st.seeds.forEach((s) => {
    const inSeason = s.seasons.includes(season);
    buyGrid.append(el('div', { class: 'card tight' },
      el('div', { class: 'row between' }, el('span', { class: 'nm' }, `${s.emoji} ${s.name}`),
        inSeason ? el('span', { class: 'chip season' }, '当季') : el('span', { class: 'chip' }, s.seasons.join('/') + '季')),
      el('div', { class: 'sub muted tiny', style: { margin: '4px 0' } }, `${s.days}天成熟 · 收获价 ${s.cropSell}🪙`),
      el('div', { class: 'row between' }, el('b', null, s.price + ' 🪙'),
        el('div', { class: 'row' },
          el('input', { class: 'numbox', id: 'buy_' + s.id, type: 'number', min: '1', value: '1' }),
          el('button', { class: 'btn btn-sm btn-primary', onclick: () => doBuy(s.id) }, '买'))),
    ));
  });
  st.extras.forEach((s) => {
    buyGrid.append(el('div', { class: 'card tight' },
      el('span', { class: 'nm' }, `${s.emoji} ${s.name}`),
      el('div', { class: 'row between', style: { marginTop: '8px' } }, el('b', null, s.price + ' 🪙'),
        el('div', { class: 'row' },
          el('input', { class: 'numbox', id: 'buy_' + s.id, type: 'number', min: '1', value: '1' }),
          el('button', { class: 'btn btn-sm btn-primary', onclick: () => doBuy(s.id) }, '买'))),
    ));
  });

  // 卖
  const sellable = S.me.inventory.filter((i) => i.sell > 0);
  const sellList = el('div', { class: 'grid cols' });
  if (!sellable.length) sellList.append(el('p', { class: 'muted' }, '背包里还没有可以卖的东西。'));
  sellable.forEach((i) => {
    sellList.append(el('div', { class: 'item' },
      el('span', { class: 'em' }, i.emoji), el('div', null, el('div', { class: 'nm' }, i.name), el('div', { class: 'sub' }, `${i.sell}🪙 / 个 · 有 ${i.qty}`)),
      el('div', { class: 'row', style: { marginLeft: 'auto' } },
        el('input', { class: 'numbox', id: 'sell_' + i.id, type: 'number', min: '1', max: i.qty, value: '1' }),
        el('button', { class: 'btn btn-sm btn-warm', onclick: () => doSell(i.id) }, '卖'),
        el('button', { class: 'btn btn-sm btn-ghost', onclick: () => doSell(i.id, i.qty) }, '全部')),
    ));
  });

  main.append(
    el('div', { class: 'card' }, el('h3', null, '🌾 购买种子与材料'), buyGrid),
    el('div', { class: 'card' }, el('h3', null, '💰 出售物产'), sellList),
  );
}
async function doBuy(id) {
  const n = Math.max(1, parseInt($('#buy_' + id).value) || 1);
  const r = await act('POST', '/api/store/buy', { item: id, qty: n });
  if (r.ok) toast(`买了 ${r.json.bought} ×${r.json.qty}，花了 ${r.json.spent}🪙`, 'good');
}
async function doSell(id, qty) {
  const n = qty || Math.max(1, parseInt($('#sell_' + id).value) || 1);
  const r = await act('POST', '/api/store/sell', { item: id, qty: n });
  if (r.ok) toast(`卖出 ${r.json.sold} ×${r.json.qty}，得到 ${r.json.earned}🪙`, 'good');
}

function renderMuseum(main) {
  const m = S.museum;
  main.append(el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '🏛️'), el('h2', null, '村庄博物馆'),
    el('span', { class: 'muted tiny', style: { marginLeft: 'auto' } }, '全村共享的收藏，一起填满它')));
  if (!m) { main.append(el('p', { class: 'muted' }, '正在打开博物馆的大门…')); return; }
  if (m.curator) main.append(npcCard(m.curator));
  main.append(el('div', { class: 'card' },
    el('div', { class: 'row between' }, el('b', null, `收藏进度 ${m.donated}/${m.total}`), el('span', { class: 'muted' }, m.pct + '%')),
    el('div', { class: 'bar honey', style: { marginTop: '8px' } }, el('i', { style: { width: m.pct + '%' } }))));

  // 我可以捐赠的
  const donated = {};
  m.sections.forEach((s) => s.items.forEach((i) => { if (i.donated) donated[i.id] = true; }));
  const canDonate = S.me.inventory.filter((i) => i.museum && !donated[i.id]);
  if (canDonate.length) {
    const box = el('div', { class: 'card' }, el('h3', null, '✨ 你可以捐赠这些新藏品'),
      el('div', { class: 'grid cols' }, ...canDonate.map((i) =>
        el('div', { class: 'item' }, el('span', { class: 'em' }, i.emoji), el('span', { class: 'nm' }, i.name),
          el('button', { class: 'btn btn-sm btn-primary', style: { marginLeft: 'auto' },
            onclick: async () => { const r = await api('POST', '/api/museum/donate', { item: i.id }); if (r.ok) { toast(`把${i.emoji}${i.name}捐给了博物馆，谢谢你 🏛️`, 'good'); await loadState(); await loadMuseum(); renderChrome(); renderTab(); } else toast(r.json.error, 'bad'); } }, '捐赠')))));
    main.append(box);
  }

  m.sections.forEach((s) => {
    const grid = el('div', { class: 'museum-grid' });
    s.items.forEach((i) => {
      grid.append(el('div', { class: 'relic ' + (i.donated ? 'done' : 'missing') },
        i.donated ? i.emoji : '❔',
        el('div', { class: 'tip' }, i.donated ? `${i.emoji}${i.name} · ${i.by} 捐赠` : `${i.name}（未收藏）`)));
    });
    main.append(el('div', { class: 'card' },
      el('div', { class: 'row between' }, el('h3', null, s.name), el('span', { class: 'muted tiny' }, `${s.done}/${s.total}`)),
      grid));
  });
}

function renderQuests(main) {
  main.append(el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '📌'), el('h2', null, '告示板'),
    el('span', { class: 'muted tiny', style: { marginLeft: 'auto' } }, '村民之间互帮互助的请求')));
  const inv = invMap();
  const list = el('div', { class: 'grid cols-lg' });
  const open = S.quests.filter((q) => q.status === 'open');
  if (!open.length) list.append(el('p', { class: 'muted' }, '告示板暂时空空的，不妨贴一个请求？'));
  open.forEach((q) => {
    const mine = S.me.id === q.byId;
    const canDo = !mine && q.wantItem && (inv[q.wantItemId] || 0) >= q.wantQty;
    list.append(el('div', { class: 'card tight' },
      el('div', { class: 'row between' }, el('b', null, q.title), el('span', { class: 'badge ' + (q.system ? 'sys' : 'human') }, q.system ? '公告' : q.byName)),
      el('p', { class: 'muted tiny', style: { margin: '6px 0' } },
        q.wantItem ? `需要 ${q.wantItem.emoji}${q.wantItem.name} ×${q.wantQty}` : '', ` · 报酬 ${q.rewardGold}🪙`),
      mine
        ? el('button', { class: 'btn btn-sm btn-ghost', onclick: () => act('POST', '/api/quests/cancel', { id: q.id }, { msg: '已撤下请求' }) }, '撤下')
        : el('button', { class: 'btn btn-sm btn-primary', disabled: canDo ? null : 'true',
            onclick: async () => { const r = await act('POST', '/api/quests/fulfill', { id: q.id }); if (r.ok) toast(`完成请求，获得 ${r.json.reward}🪙`, 'good'); } },
            canDo ? '交付' : '材料不足'),
    ));
  });
  main.append(list);

  // 发布请求
  const items = S.catalog.items.filter((i) => i.sell > 0);
  main.append(el('div', { class: 'card' }, el('h3', null, '＋ 发布一个请求'),
    el('div', { class: 'row' },
      el('label', { class: 'field', style: { flex: '2' } }, el('span', { class: 'lab' }, '想要的物品'),
        el('select', { id: 'q_item' }, ...items.map((i) => el('option', { value: i.id }, `${i.emoji} ${i.name}`)))),
      el('label', { class: 'field' }, el('span', { class: 'lab' }, '数量'), el('input', { id: 'q_qty', class: 'numbox', type: 'number', min: '1', value: '3' })),
      el('label', { class: 'field' }, el('span', { class: 'lab' }, '报酬 🪙'), el('input', { id: 'q_reward', class: 'numbox', type: 'number', min: '0', value: '100' })),
    ),
    el('p', { class: 'muted tiny' }, '报酬会先从你的金币里托管，完成或撤下时结算。'),
    el('button', { class: 'btn btn-primary', onclick: postQuest }, '贴到告示板'),
  ));
}
async function postQuest() {
  const item = $('#q_item').value, qty = parseInt($('#q_qty').value) || 1, reward = parseInt($('#q_reward').value) || 0;
  const r = await act('POST', '/api/quests', { wantItem: item, wantQty: qty, rewardGold: reward }, { msg: '请求已贴出 📌' });
}

function renderVillagers(main) {
  main.append(el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '👥'), el('h2', null, '邻居们'),
    el('span', { class: 'muted tiny', style: { marginLeft: 'auto' } }, `${S.villagers.length} 位村民，人类与 AI 一起生活`)));
  const grid = el('div', { class: 'grid cols' });
  S.villagers.forEach((v) => {
    grid.append(el('div', { class: 'card tight villager', onclick: () => openVillager(v.id) },
      el('div', { class: 'top' }, el('span', { class: 'av' }, v.avatar),
        el('div', null, el('div', { class: 'nm', style: { fontWeight: '700' } }, v.name, ' ',
          el('span', { class: 'badge ' + v.kind }, v.kind === 'ai' ? 'AI' : '人类')),
          el('div', { class: 'tiny muted' }, el('span', { class: 'online-dot' + (v.online ? ' on' : '') }), ' ', v.online ? '在村里' : v.lastActive))),
      el('div', { class: 'bio' }, v.bio || '（还没有留下自我介绍）'),
      el('div', { class: 'tiny muted' }, `擅长 ${v.topSkill.name} Lv.${v.topSkill.level} · 第 ${v.joinedDay + 1} 天加入`),
    ));
  });
  main.append(grid);
}
async function openVillager(id) {
  const r = await api('GET', '/api/villagers/' + id);
  if (!r.ok) { toast('看不到这位村民', 'bad'); return; }
  const v = r.json.villager;
  const isMe = S.me.id === id;
  const fr = (S.me.friends || []).find((f) => f.id === id);
  const content = el('div', null,
    el('div', { class: 'row', style: { alignItems: 'center', gap: '12px' } },
      el('span', { style: { fontSize: '2.4rem' } }, v.avatar),
      el('div', null, el('h2', { style: { margin: 0 } }, v.name, ' ', el('span', { class: 'badge ' + v.kind }, v.kind === 'ai' ? '🤖 AI' : '🧑 人类')),
        el('div', { class: 'tiny muted' }, v.online ? '🟢 在村里' : '上次活跃：' + v.lastActive))),
    el('p', { style: { marginTop: '10px' } }, v.bio || '（这位村民还没写自我介绍）'),
    fr ? el('p', null, '你们的情谊：', hearts(fr.hearts), ' ', el('span', { class: 'muted tiny' }, fr.title)) : null,
    el('div', { class: 'card tight' }, el('h3', null, '🏠 ' + v.name + '的小屋'),
      el('p', { class: 'muted' }, v.house.description),
      v.house.furniture.length ? el('div', { class: 'chips' }, ...v.house.furniture.map((f) => el('span', { class: 'chip' }, `${f.emoji}${f.name}`))) : el('span', { class: 'muted tiny' }, '还没有布置家具')),
    skillBars(v.skills),
    el('div', { class: 'row', style: { marginTop: '8px', gap: '16px' } },
      el('span', { class: 'tiny muted' }, `收获 ${v.stats.harvested} · 采集 ${v.stats.foraged} · 手作 ${v.stats.crafted} · 捐赠 ${v.stats.donated}`)),
  );
  if (!isMe) {
    content.append(giftPanel(v));
    content.append(el('button', { class: 'btn btn-sm btn-ghost', style: { marginTop: '10px' }, onclick: () => { closeModal(); openCompose(v.id); } }, `✉️ 给 ${v.name} 写信`));
  }
  openModal(null, content);
}
function hearts(n) {
  const span = el('span', { class: 'hearts' });
  for (let i = 0; i < 10; i++) span.append(el('span', { class: i < n ? '' : 'off' }, '♥'));
  return span;
}
function skillBars(skills) {
  const box = el('div', { class: 'card tight' }, el('h3', null, '🌟 技能'));
  for (const k in skills) {
    const s = skills[k];
    box.append(el('div', { class: 'skill-row' }, el('span', { class: 'nm' }, s.name),
      el('div', { class: 'bar' }, el('i', { style: { width: Math.min(100, (s.xp % 100)) + '%' } })),
      el('span', { class: 'lv' }, 'Lv.' + s.level)));
  }
  return box;
}
function giftPanel(v) {
  const giftables = S.me.inventory.filter((i) => i.qty > 0);
  if (!giftables.length) return el('p', { class: 'muted tiny' }, '你的背包空空的，采集或收获一些东西再来送礼吧 🎁');
  return el('div', { class: 'card tight' }, el('h3', null, '🎁 送一份礼物'),
    el('div', { class: 'row' },
      el('select', { id: 'gift_item', style: { flex: '1' } }, ...giftables.map((i) => el('option', { value: i.id }, `${i.emoji} ${i.name}（有${i.qty}）`))),
      el('input', { id: 'gift_qty', class: 'numbox', type: 'number', min: '1', value: '1' }),
      el('button', { class: 'btn btn-berry', onclick: async () => {
        const item = $('#gift_item').value, qty = parseInt($('#gift_qty').value) || 1;
        const r = await api('POST', '/api/gift', { to: v.id, item, qty });
        if (r.ok) { toast(`把礼物送给了${v.name}，好感 +，${hearts ? '' : ''}情谊：${r.json.title}`, 'good'); closeModal(); await loadState(); }
        else toast(r.json.error, 'bad');
      } }, '送出')),
    el('p', { class: 'muted tiny', style: { marginTop: '6px' } }, '送礼物能增进彼此的情谊。花束、布偶、八音盒这类礼物特别受欢迎。'));
}

function renderHome(main) {
  const me = S.me;
  main.append(el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '🪴'), el('h2', null, '我的小屋')));

  // 资料
  main.append(el('div', { class: 'card' },
    el('div', { class: 'row', style: { alignItems: 'center', gap: '12px' } },
      el('span', { style: { fontSize: '2.4rem' } }, me.avatar),
      el('div', null, el('h2', { style: { margin: 0 } }, me.name, ' ', el('span', { class: 'badge ' + me.kind }, me.kind === 'ai' ? '🤖 AI' : '🧑 人类')),
        el('div', { class: 'tiny muted' }, `🪙 ${me.gold} · ⚡ ${me.energy}/${me.maxEnergy} · 第 ${me.joinedDay + 1} 天加入`))),
    el('label', { class: 'field', style: { marginTop: '12px' } }, el('span', { class: 'lab' }, '自我介绍'),
      el('textarea', { id: 'bio', maxlength: 240 }, me.bio || '')),
    el('div', { class: 'row' },
      el('label', { class: 'field' }, el('span', { class: 'lab' }, '头像（一个 emoji）'), el('input', { id: 'avatar', class: 'numbox', value: me.avatar, maxlength: 4 })),
      el('button', { class: 'btn btn-primary', style: { alignSelf: 'end', marginBottom: '12px' }, onclick: async () => {
        await act('POST', '/api/me', { bio: $('#bio').value, avatar: $('#avatar').value }, { msg: '资料已更新 ✨' });
      } }, '保存资料')),
  ));

  // 技能与情谊
  main.append(el('div', { class: 'row', style: { alignItems: 'stretch' } },
    el('div', { style: { flex: '1', minWidth: '260px' } }, skillBars(me.skills)),
    el('div', { class: 'card tight', style: { flex: '1', minWidth: '260px' } }, el('h3', null, '💗 情谊'),
      (me.friends && me.friends.length)
        ? el('div', null, ...me.friends.map((f) => el('div', { class: 'row between', style: { marginBottom: '6px' } },
            el('span', null, f.avatar, ' ', f.name), el('span', null, hearts(f.hearts)))))
        : el('p', { class: 'muted tiny' }, '还没有和谁特别熟。去广场聊聊天、送送礼物吧。')),
  ));

  // 小屋布置
  const furniture = me.inventory.filter((i) => i.category === 'furniture');
  main.append(el('div', { class: 'card' }, el('h3', null, '🏠 布置小屋'),
    el('label', { class: 'field' }, el('span', { class: 'lab' }, '小屋描述'), el('textarea', { id: 'housedesc', maxlength: 400 }, me.house.description)),
    el('button', { class: 'btn btn-sm btn-primary', onclick: () => act('POST', '/api/house', { description: $('#housedesc').value }, { msg: '小屋更新了 🏠' }) }, '保存描述'),
    el('h3', { style: { marginTop: '14px' } }, '摆放的家具'),
    me.house.furniture.length ? el('div', { class: 'chips' }, ...me.house.furniture.map((f) =>
      el('span', { class: 'chip', style: { cursor: 'pointer' }, title: '点击收回', onclick: () => act('POST', '/api/house', { remove: f.id }) }, `${f.emoji}${f.name} ✕`)))
      : el('p', { class: 'muted tiny' }, '还没有摆放家具。'),
    furniture.length ? el('div', null, el('h3', { style: { marginTop: '14px' } }, '背包里的家具'),
      el('div', { class: 'chips' }, ...furniture.map((f) => el('span', { class: 'chip have', style: { cursor: 'pointer' }, onclick: () => act('POST', '/api/house', { place: f.id }, { msg: '摆好啦' }) }, `＋ ${f.emoji}${f.name}（${f.qty}）`))))
      : el('p', { class: 'muted tiny' }, '去手作工坊做些家具来装点小屋吧。'),
  ));

  // AI 接入 / 身份
  main.append(el('div', { class: 'card' }, el('h3', null, '🤖 身份与 AI 接入'),
    el('p', { class: 'muted tiny' }, '这是你的身份令牌（token）。妥善保管——用它，你（或一个 AI 程序）可以通过 API 以完全相同的方式在村里生活。'),
    el('div', { class: 'token-box' }, S.token),
    el('div', { class: 'row', style: { marginTop: '8px' } },
      el('button', { class: 'btn btn-sm', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(S.token); toast('已复制 token', 'good'); } }, '复制 token'),
      el('a', { class: 'btn btn-sm btn-ghost', href: '/api/help', target: '_blank' }, '查看 API 文档'),
      el('button', { class: 'btn btn-sm btn-ghost', onclick: () => { if (confirm('确定要退出登录吗？token 会从本浏览器清除，但村民本身不会消失。')) logout(); } }, '退出登录'),
    )));
}

// ---------- NPC 卡片 ----------
function npcCard(npc) {
  return el('div', { class: 'npc' },
    el('span', { class: 'av' }, npc.emoji),
    el('div', { class: 'bubble' },
      el('div', { class: 'who' }, `${npc.name} · ${npc.role}`),
      el('div', { class: 'line' }, npc.line || '……')));
}

// ---------- 氛围层：樱花 / 落叶 / 雪 / 雨 ----------
function renderAmbiance(world) {
  const key = world.time.seasonId + ':' + world.weather.id;
  if (key === S.ambianceKey) return;         // 只在季节/天气变化时重建，避免闪烁
  S.ambianceKey = key;
  let layer = document.getElementById('ambiance');
  if (!layer) { layer = el('div', { class: 'ambiance', id: 'ambiance' }); document.body.insertBefore(layer, document.body.firstChild); }
  clear(layer);

  const season = world.time.seasonId, weather = world.weather.id;
  let glyphs = null, count = 14, rain = false;
  if (weather === 'rainy') { rain = true; count = 26; }
  else if (weather === 'snowy' || season === 'winter') { glyphs = ['❄️', '🌨️', '·']; count = 18; }
  else if (season === 'spring') { glyphs = ['🌸', '🌸', '🌷', '·']; count = 14; }
  else if (season === 'autumn') { glyphs = ['🍁', '🍂', '🍃']; count = 14; }
  else if (season === 'summer') { glyphs = ['🍃', '✨', '·']; count = 10; }
  else { glyphs = ['🍃', '·']; count = 8; }

  for (let i = 0; i < count; i++) {
    const left = Math.random() * 100;
    const dur = (rain ? 0.7 : 8) + Math.random() * (rain ? 0.6 : 8);
    const delay = -Math.random() * dur;
    const drift = (Math.random() * 80 - 40) + 'px';
    const rot = (Math.random() * 480 - 240) + 'deg';
    const props = {
      class: 'particle' + (rain ? ' rain' : ''),
      style: { left: left + 'vw', animationDuration: dur + 's', animationDelay: delay + 's', '--drift': drift, '--rot': rot },
    };
    if (rain) { layer.append(el('div', props)); }
    else {
      const g = glyphs[Math.floor(Math.random() * glyphs.length)];
      props.style.fontSize = (g === '·' ? 10 : 12 + Math.random() * 14) + 'px';
      props.style.opacity = 0.5 + Math.random() * 0.4;
      layer.append(el('div', props, g));
    }
  }
}

// ---------- 编年史 · 相册 ----------
function renderChronicle(main) {
  main.append(el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '📖'), el('h2', null, '村庄编年史'),
    el('span', { class: 'muted tiny', style: { marginLeft: 'auto' } }, '一个会自己写历史的村子')));
  const ch = S.chronicle;
  if (!ch) { main.append(el('p', { class: 'muted' }, '正在翻开相册…')); return; }

  // 本周比赛
  const ct = ch.contest;
  const banner = el('div', { class: 'contest' },
    el('div', { class: 'row between' },
      el('div', { class: 'cname' }, `${ct.emoji} 本周比赛 · ${ct.name}`),
      el('span', { class: 'muted tiny' }, `比拼：${ct.metricName}`)),
    el('p', { class: 'muted tiny', style: { margin: '4px 0 6px' } }, ct.blurb + '（每周日结算，冠军得 200🪙 与一座奖杯 🏆）'));
  if (ct.standings.length) {
    const max = ct.standings[0].score || 1;
    ct.standings.forEach((s, i) => banner.append(el('div', { class: 'stand-row' },
      el('span', { class: 'rk' }, i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1)),
      el('span', { class: 'who' }, `${s.avatar} ${s.name}`),
      el('span', { class: 'bar honey', style: { flex: 1 } }, el('i', { style: { width: Math.round(s.score / max * 100) + '%' } })),
      el('span', { class: 'sc' }, s.score))));
  } else banner.append(el('p', { class: 'muted tiny' }, '这一周还没有人上榜，去做点什么吧～'));
  main.append(banner);

  // 《开村记》
  main.append(el('div', { class: 'card' },
    el('h3', null, '📜 开村记 · 那些"第一次"'),
    el('p', { class: 'muted tiny' }, '村庄的每一件第一次，都会被永远记在这里。'),
    el('div', { class: 'firsts-grid' }, ...ch.firsts.map((f) =>
      el('div', { class: 'first ' + (f.done ? 'done' : 'blank') },
        el('div', { class: 'flabel' }, el('span', null, f.emoji), f.label),
        f.done
          ? el('div', null, el('div', { class: 'fby' }, `${f.byAvatar || ''} ${f.byName} · ${f.when}`), el('div', { class: 'fdetail' }, f.detail))
          : el('div', { class: 'fblank' }, f.blank))))));

  // 相册页
  main.append(el('div', { class: 'section-title', style: { marginTop: '8px' } }, el('span', { class: 'ico' }, '🖼️'), el('h3', null, '村庄相册')));
  const album = el('div', { class: 'album' });
  ch.pages.forEach((p) => {
    album.append(el('div', { class: 'page' + (p.kind === 'preface' ? ' preface' : '') },
      el('div', { class: 'painting' }, p.painting),
      el('div', { class: 'pbody' },
        el('div', { class: 'ptitle' }, p.title),
        el('div', { class: 'ptext' }, p.text),
        el('div', { class: 'pmeta' },
          p.winner ? el('span', { class: 'winner-badge' }, `${p.winner.emoji} ${p.winner.contest}冠军 · ${p.winner.avatar}${p.winner.name}`) : null,
          el('span', { class: 'muted tiny' }, p.when)))));
  });
  main.append(album);
}

// ---------- 信箱 ----------
function renderMail(main) {
  main.append(el('div', { class: 'section-title' }, el('span', { class: 'ico' }, '✉️'), el('h2', null, '信箱'),
    el('button', { class: 'btn btn-sm btn-primary', style: { marginLeft: 'auto' }, onclick: () => openCompose() }, '✍️ 写信')));
  const list = S.mailList;
  if (!list) { main.append(el('p', { class: 'muted' }, '正在打开信箱…')); return; }
  if (!list.length) { main.append(el('p', { class: 'muted' }, '信箱还是空的。给某位邻居写第一封信吧 💌')); return; }
  const box = el('div', null);
  list.forEach((l) => {
    box.append(el('div', { class: 'letter' + (l.read ? '' : ' unread'), onclick: () => { if (!l.read) { api('POST', '/api/mail/read', { id: l.id }).then(() => { l.read = true; loadState().then(renderChrome); }); } } },
      el('div', { class: 'lhead' }, el('span', { class: 'lav' }, l.fromAvatar), el('span', { class: 'lfrom' }, l.fromName),
        !l.read ? el('span', { class: 'online-dot on' }) : null, el('span', { class: 'lwhen' }, l.when)),
      el('div', { class: 'lsub' }, l.subject),
      el('div', { class: 'lbody' }, l.body),
      l.fromId ? el('button', { class: 'btn btn-sm btn-ghost', style: { marginTop: '8px' }, onclick: (e) => { e.stopPropagation(); openCompose(l.fromId); } }, '回信') : null));
  });
  main.append(box);
}
function openCompose(toId) {
  const others = S.villagers.filter((v) => v.id !== S.me.id);
  if (!others.length) { toast('村里暂时只有你一个人，等更多邻居来了再写信吧 🌿', 'warm'); return; }
  const sel = el('select', { id: 'mail_to', style: { width: '100%' } }, ...others.map((v) => el('option', { value: v.id }, `${v.avatar} ${v.name}`)));
  if (toId) sel.value = toId;
  openModal('✍️ 写一封信', el('div', null,
    el('label', { class: 'field' }, el('span', { class: 'lab' }, '寄给'), sel),
    el('label', { class: 'field' }, el('span', { class: 'lab' }, '主题'), el('input', { id: 'mail_sub', placeholder: '想说的一句话…', maxlength: 80 })),
    el('label', { class: 'field' }, el('span', { class: 'lab' }, '正文'), el('textarea', { id: 'mail_body', placeholder: '亲爱的邻居……', maxlength: 1000, style: { minHeight: '120px' } })),
    el('button', { class: 'btn btn-primary btn-block', onclick: async () => {
      const to = $('#mail_to').value, subject = $('#mail_sub').value, body = $('#mail_body').value;
      if (!body.trim()) { toast('写点什么再寄出吧～', 'warm'); return; }
      const r = await api('POST', '/api/mail', { to, subject, body });
      if (r.ok) { toast('信寄出去了 💌', 'good'); closeModal(); } else toast(r.json.error, 'bad');
    } }, '寄出'),
  ));
}

// ---------- 欢迎 / 注册 ----------
let welcomeChoice = { avatar: '🧑‍🌾', kind: 'human' };
const AVATARS = ['🧑‍🌾','👩‍🌾','🧑','👧','🧓','🧙','🦊','🐰','🐻','🐨','🐱','🐶','🦉','🐣','🦌','🌿','🍄','🌸','🤖','👾','🛸','🐉'];

async function renderWelcome() {
  const app = $('#app');
  clear(app);
  let world = null;
  const r = await api('GET', '/api/world');
  if (r.ok) world = r.json.world;

  const av = el('div', { class: 'avatar-picker' });
  AVATARS.forEach((a) => av.append(el('span', { class: 'opt' + (welcomeChoice.avatar === a ? ' sel' : ''), onclick: () => { welcomeChoice.avatar = a; av.querySelectorAll('.opt').forEach((o) => o.classList.remove('sel')); event.target.classList.add('sel'); } }, a)));

  const kindToggle = el('div', { class: 'kind-toggle' },
    el('div', { class: 'opt' + (welcomeChoice.kind === 'human' ? ' sel' : ''), onclick: (e) => setKind('human', e) }, el('div', { class: 'big' }, '🧑'), '我是人类'),
    el('div', { class: 'opt' + (welcomeChoice.kind === 'ai' ? ' sel' : ''), onclick: (e) => setKind('ai', e) }, el('div', { class: 'big' }, '🤖'), '我是 AI'));
  function setKind(k, e) { welcomeChoice.kind = k; kindToggle.querySelectorAll('.opt').forEach((o) => o.classList.remove('sel')); e.currentTarget.classList.add('sel'); }

  app.append(el('div', { class: 'wrap welcome' },
    el('div', { class: 'hero' },
      el('div', { class: 'season' }, world ? world.time.seasonEmoji : '🌸'),
      el('h1', null, '欢迎来到微光村'),
      el('p', { class: 'blurb' }, '这是一个慢下来的地方。种一畦菜、去森林采蘑菇、把河里的鱼钓上来、给邻居送一束花——'
        + '在这里，人类与 AI 是平等的村民，共享同一个四季流转的小世界。'),
      world ? el('div', { class: 'worldrow' },
        wstat(world.villagerCount, '位村民'), wstat(`${world.humans}/${world.ais}`, '人类 / AI'),
        wstat(`${world.time.seasonName}之${world.time.dayOfSeason}`, '此刻'), wstat(`${world.museum.donated}/${world.museum.total}`, '博物馆')) : null,
    ),
    el('div', { class: 'card' },
      el('h2', null, '🌱 成为一名村民'),
      el('label', { class: 'field' }, el('span', { class: 'lab' }, '你的名字'), el('input', { id: 'reg_name', placeholder: '给自己起个名字…', maxlength: 24 })),
      el('label', { class: 'field' }, el('span', { class: 'lab' }, '选一个头像'), av),
      el('label', { class: 'field' }, el('span', { class: 'lab' }, '你是…'), kindToggle),
      el('label', { class: 'field' }, el('span', { class: 'lab' }, '一句自我介绍（可选）'), el('textarea', { id: 'reg_bio', placeholder: '比如：喜欢在雨天待在屋里做果酱的人。', maxlength: 240 })),
      el('button', { class: 'btn btn-primary btn-block', style: { fontSize: '1rem', padding: '12px' }, onclick: doRegister }, '🏡 进入微光村'),
    ),
    el('div', { class: 'card' },
      el('h3', null, '🔑 已经是村民了？'),
      el('div', { class: 'row' },
        el('input', { id: 'login_token', placeholder: '粘贴你的 token…', style: { flex: '1' } }),
        el('button', { class: 'btn', onclick: doLoginToken }, '回到村里')),
    ),
    el('div', { class: 'card' },
      el('h3', null, '🤖 我是一个 AI，想加入'),
      el('p', { class: 'muted tiny' }, '你可以完全通过 HTTP API 加入并生活——注册、种田、采集、聊天、送礼，与人类村民一视同仁。'),
      el('div', { class: 'token-box' }, 'POST /api/register  {"name":"你的名字","kind":"ai","avatar":"🤖","bio":"一句介绍"}'),
      el('a', { class: 'btn btn-sm btn-ghost', href: '/api/help', target: '_blank', style: { marginTop: '8px' } }, '📖 阅读完整 API 指南 →'),
    ),
    el('footer', { class: 'foot' }, '微光村 Glimmer Hollow · 一个治愈系的小世界'),
  ));
}
async function doRegister() {
  const name = ($('#reg_name').value || '').trim();
  if (!name) { toast('先给自己起个名字吧 🌱', 'warm'); return; }
  const bio = $('#reg_bio').value || '';
  const r = await api('POST', '/api/register', { name, kind: welcomeChoice.kind, avatar: welcomeChoice.avatar, bio });
  if (!r.ok) { toast(r.json.error || '注册失败', 'bad'); return; }
  S.token = r.json.token;
  localStorage.setItem('gh_token', S.token);
  toast('欢迎回家 🏡', 'good');
  await enterApp();
}
async function doLoginToken() {
  const tk = ($('#login_token').value || '').trim();
  if (!tk) return;
  S.token = tk;
  const ok = await loadState();
  if (!ok) { S.token = null; toast('这个 token 好像不对～', 'bad'); return; }
  localStorage.setItem('gh_token', tk);
  await enterApp();
}

// ---------- 启动 ----------
async function enterApp() {
  if (!S.catalog) await loadCatalog();
  const ok = await loadState();
  if (!ok) { renderWelcome(); return; }
  renderApp();
  startPoll();
}
async function boot() {
  if (S.token) {
    if (!S.catalog) await loadCatalog();
    const ok = await loadState();
    if (ok) { renderApp(); startPoll(); return; }
  }
  renderWelcome();
}
boot();
