'use strict';

/*
 * content.js —— 微光村的世界设定（The world of Glimmer Hollow）
 *
 * 所有游戏内容都集中在这里：季节、天气、物品、作物、地点物产、配方。
 * 内部标识符用英文（id），展示名用中文 —— 人类与 AI 看到一致的世界。
 */

// ---------------------------------------------------------------------------
// 时间与季节 Time & seasons
// ---------------------------------------------------------------------------

const MINUTES_PER_TICK = 5;      // 每一次真实秒的 tick 推进 5 个游戏分钟
const DAY_MINUTES = 24 * 60;     // 一个游戏日 = 1440 游戏分钟 ≈ 4.8 真实分钟
const DAYS_PER_SEASON = 28;
const START_MINUTES = 8 * 60;    // 世界从春季第 1 天早上 8:00 开始

const SEASONS = [
  { id: 'spring', name: '春', emoji: '🌸', blurb: '万物初醒，泥土松软，适合播种。' },
  { id: 'summer', name: '夏', emoji: '🌞', blurb: '阳光慷慨，河水清凉，作物疯长。' },
  { id: 'autumn', name: '秋', emoji: '🍁', blurb: '林间满是果实，是丰收与储备的季节。' },
  { id: 'winter', name: '冬', emoji: '❄️', blurb: '田地歇息。围炉、手作与闲聊的日子。' },
];

const WEATHERS = {
  sunny:  { id: 'sunny',  name: '晴',   emoji: '☀️', blurb: '好天气，出门走走吧。' },
  cloudy: { id: 'cloudy', name: '多云', emoji: '⛅', blurb: '云朵慢慢飘过村庄。' },
  rainy:  { id: 'rainy',  name: '雨',   emoji: '🌧️', blurb: '下雨了，田里的作物今天都被浇过了。', waters: true },
  windy:  { id: 'windy',  name: '风',   emoji: '🍃', blurb: '风把远处的花香带了过来。' },
  snowy:  { id: 'snowy',  name: '雪',   emoji: '🌨️', blurb: '雪落下来，整个村庄安静又柔软。' },
};

// ---------------------------------------------------------------------------
// 物品目录 Item catalog
// ---------------------------------------------------------------------------

const ITEMS = {};
function def(id, name, emoji, category, sell, extra) {
  ITEMS[id] = Object.assign(
    { id, name, emoji, category, sell: sell || 0, museum: false },
    extra || {}
  );
  return ITEMS[id];
}

// -- 作物与种子 Crops & seeds ------------------------------------------------
const CROPS = [
  { id: 'turnip',     name: '芜菁',   emoji: '🥬', seasons: ['spring'],           days: 1, seedCost: 20,  sell: 45  },
  { id: 'potato',     name: '土豆',   emoji: '🥔', seasons: ['spring'],           days: 2, seedCost: 25,  sell: 60  },
  { id: 'strawberry', name: '草莓',   emoji: '🍓', seasons: ['spring'],           days: 2, seedCost: 40,  sell: 95  },
  { id: 'carrot',     name: '胡萝卜', emoji: '🥕', seasons: ['spring', 'autumn'], days: 2, seedCost: 20,  sell: 48  },
  { id: 'tomato',     name: '番茄',   emoji: '🍅', seasons: ['summer'],           days: 3, seedCost: 30,  sell: 78  },
  { id: 'blueberry',  name: '蓝莓',   emoji: '🫐', seasons: ['summer'],           days: 3, seedCost: 40,  sell: 88  },
  { id: 'pepper',     name: '甜椒',   emoji: '🫑', seasons: ['summer'],           days: 2, seedCost: 30,  sell: 66  },
  { id: 'corn',       name: '玉米',   emoji: '🌽', seasons: ['summer', 'autumn'], days: 3, seedCost: 35,  sell: 82  },
  { id: 'wheat',      name: '小麦',   emoji: '🌾', seasons: ['summer', 'autumn'], days: 2, seedCost: 15,  sell: 36  },
  { id: 'pumpkin',    name: '南瓜',   emoji: '🎃', seasons: ['autumn'],           days: 4, seedCost: 50,  sell: 180 },
  { id: 'grape',      name: '葡萄',   emoji: '🍇', seasons: ['autumn'],           days: 3, seedCost: 30,  sell: 78  },
  { id: 'eggplant',   name: '茄子',   emoji: '🍆', seasons: ['autumn'],           days: 2, seedCost: 25,  sell: 58  },
];

const SEEDS = {};   // seedItemId -> crop
for (const c of CROPS) {
  def(c.id, c.name, c.emoji, 'crop', c.sell, { museum: true });
  const seedId = c.id + '_seed';
  def(seedId, c.name + '种子', c.emoji, 'seed', Math.floor(c.seedCost / 2), {
    cropId: c.id, seasons: c.seasons, seedCost: c.seedCost,
  });
  SEEDS[seedId] = c;
  c.itemId = c.id;
  c.seedId = seedId;
  c.growHours = c.days * 24;   // 未浇水 +1/时，浇水 +2/时
}
const CROP_BY_ID = {};
for (const c of CROPS) CROP_BY_ID[c.id] = c;

// -- 采集物 / 材料 Forage & materials ---------------------------------------
def('wood',       '木头',   '🪵', 'material', 10, { museum: false });
def('stone',      '石头',   '🪨', 'material', 8,  { museum: false });
def('fiber',      '纤维',   '🧵', 'material', 5,  { museum: false });
def('clay',       '黏土',   '🟤', 'material', 8,  { museum: false });
def('coal',       '煤炭',   '⚫', 'material', 15, { museum: false });

def('mushroom',   '蘑菇',   '🍄', 'forage', 42, { museum: true });
def('chestnut',   '栗子',   '🌰', 'forage', 30, { museum: true });
def('wildberry',  '野莓',   '🍒', 'forage', 26, { museum: true });
def('leaf',       '枫叶',   '🍁', 'forage', 9,  { museum: true });
def('herb',       '香草',   '🌿', 'forage', 16, { museum: true });
def('flower',     '野花',   '🌼', 'forage', 20, { museum: true });
def('clover',     '四叶草', '🍀', 'forage', 24, { museum: true });
def('honey',      '蜂蜜',   '🍯', 'forage', 52, { museum: true });

def('shell',      '贝壳',   '🐚', 'forage', 20, { museum: true });
def('seaweed',    '海藻',   '🍃', 'forage', 12, { museum: true });
def('starfish',   '海星',   '⭐', 'forage', 46, { museum: true });
def('coral',      '珊瑚',   '🪸', 'forage', 58, { museum: true });
def('pearl',      '珍珠',   '🫧', 'forage', 130, { museum: true });

def('ore',        '矿石',   '⛏️', 'material', 35, { museum: false });
def('amber',      '琥珀',   '🔶', 'mineral', 92, { museum: true });
def('gem',        '宝石',   '💎', 'mineral', 155, { museum: true });
def('crystal',    '水晶',   '🔮', 'mineral', 135, { museum: true });

def('fish',       '河鱼',   '🐟', 'fish', 46, { museum: true });
def('shrimp',     '河虾',   '🦐', 'fish', 30, { museum: true });
def('tropicalfish','热带鱼','🐠', 'fish', 72, { museum: true });
def('crab',       '螃蟹',   '🦀', 'fish', 62, { museum: true });
def('pufferfish', '河豚',   '🐡', 'fish', 96, { museum: true });

// -- 加工品：食物 / 家具 / 礼物 Crafted goods --------------------------------
def('plank',      '木板',   '🟫', 'material', 24, {});
def('ingot',      '金属锭', '🔩', 'material', 90, {});

def('bread',      '面包',       '🍞', 'food', 92,  { museum: true });
def('jam',        '果酱',       '🫙', 'food', 96,  { museum: true });
def('juice',      '草莓汁',     '🧃', 'food', 128, { museum: true });
def('popcorn',    '爆米花',     '🍿', 'food', 132, { museum: true });
def('salad',      '田园沙拉',   '🥗', 'food', 165, { museum: true });
def('bluepie',    '蓝莓派',     '🥧', 'food', 205, { museum: true });
def('pumpkinsoup','南瓜浓汤',   '🍲', 'food', 255, { museum: true });

def('chair',      '木椅',       '🪑', 'furniture', 60,  {});
def('table',      '木桌',       '🛋️', 'furniture', 90,  {});
def('bookshelf',  '书架',       '📚', 'furniture', 120, {});
def('lamp',       '台灯',       '🪔', 'furniture', 140, {});
def('carpet',     '地毯',       '🟥', 'furniture', 80,  {});
def('fountain',   '小喷泉',     '⛲', 'furniture', 400, {});
def('trophy',     '奖杯',       '🏆', 'furniture', 0,   { keepsake: true }); // 每周比赛冠军的纪念

def('bouquet',    '花束',       '💐', 'gift', 70,  { giftBonus: 40 });
def('necklace',   '贝壳项链',   '📿', 'gift', 90,  { giftBonus: 45 });
def('teddy',      '布偶',       '🧸', 'gift', 110, { giftBonus: 55 });
def('lantern',    '灯笼',       '🏮', 'gift', 150, { giftBonus: 60 });
def('musicbox',   '八音盒',     '🎶', 'gift', 220, { giftBonus: 90 });

// ---------------------------------------------------------------------------
// 配方 Recipes（材料 -> 成品）
// ---------------------------------------------------------------------------
const RECIPES = [
  { id: 'r_plank',   out: 'plank',   qty: 1, in: { wood: 2 },                         skill: 'crafting', xp: 3  },
  { id: 'r_ingot',   out: 'ingot',   qty: 1, in: { ore: 2, coal: 1 },                 skill: 'crafting', xp: 8  },
  { id: 'r_bread',   out: 'bread',   qty: 1, in: { wheat: 3 },                        skill: 'crafting', xp: 6  },
  { id: 'r_jam',     out: 'jam',     qty: 1, in: { wildberry: 2, honey: 1 },          skill: 'crafting', xp: 7  },
  { id: 'r_juice',   out: 'juice',   qty: 1, in: { strawberry: 2 },                   skill: 'crafting', xp: 7  },
  { id: 'r_popcorn', out: 'popcorn', qty: 1, in: { corn: 2 },                         skill: 'crafting', xp: 7  },
  { id: 'r_salad',   out: 'salad',   qty: 1, in: { tomato: 1, carrot: 1, herb: 1 },   skill: 'crafting', xp: 10 },
  { id: 'r_bluepie', out: 'bluepie', qty: 1, in: { blueberry: 3, wheat: 1 },          skill: 'crafting', xp: 12 },
  { id: 'r_soup',    out: 'pumpkinsoup', qty: 1, in: { pumpkin: 1, herb: 1 },         skill: 'crafting', xp: 14 },
  { id: 'r_chair',   out: 'chair',   qty: 1, in: { plank: 2 },                        skill: 'crafting', xp: 8  },
  { id: 'r_table',   out: 'table',   qty: 1, in: { plank: 3, fiber: 2 },              skill: 'crafting', xp: 10 },
  { id: 'r_shelf',   out: 'bookshelf', qty: 1, in: { plank: 3 },                      skill: 'crafting', xp: 10 },
  { id: 'r_lamp',    out: 'lamp',    qty: 1, in: { ingot: 1, wood: 1 },               skill: 'crafting', xp: 12 },
  { id: 'r_carpet',  out: 'carpet',  qty: 1, in: { fiber: 5 },                        skill: 'crafting', xp: 9  },
  { id: 'r_fountain',out: 'fountain',qty: 1, in: { stone: 8, gem: 1 },                skill: 'crafting', xp: 30 },
  { id: 'r_bouquet', out: 'bouquet', qty: 1, in: { flower: 3 },                       skill: 'crafting', xp: 6  },
  { id: 'r_necklace',out: 'necklace',qty: 1, in: { shell: 3, fiber: 1 },              skill: 'crafting', xp: 8  },
  { id: 'r_teddy',   out: 'teddy',   qty: 1, in: { fiber: 4, clover: 1 },             skill: 'crafting', xp: 10 },
  { id: 'r_lantern', out: 'lantern', qty: 1, in: { plank: 1, ingot: 1 },             skill: 'crafting', xp: 12 },
  { id: 'r_musicbox',out: 'musicbox',qty: 1, in: { ingot: 1, gem: 1, plank: 1 },      skill: 'crafting', xp: 25 },
];
const RECIPE_BY_ID = {};
for (const r of RECIPES) RECIPE_BY_ID[r.id] = r;

// ---------------------------------------------------------------------------
// 地点与物产 Locations & forage tables
// ---------------------------------------------------------------------------
// w = 基础权重；seasons = 在这些季节权重翻倍（更常见）；skill 决定练什么技能。
const LOCATIONS = [
  {
    id: 'forest', name: '低语森林', emoji: '🌲', skill: 'foraging',
    blurb: '高大的树木之间，落着木头、蘑菇与季节的馈赠。',
    table: [
      { item: 'wood', w: 30 }, { item: 'fiber', w: 18 }, { item: 'herb', w: 12 },
      { item: 'mushroom', w: 10, seasons: ['autumn'] }, { item: 'chestnut', w: 9, seasons: ['autumn'] },
      { item: 'wildberry', w: 9, seasons: ['summer'] }, { item: 'leaf', w: 10, seasons: ['autumn'] },
      { item: 'clay', w: 6 },
    ],
  },
  {
    id: 'meadow', name: '花语草地', emoji: '🌾', skill: 'foraging',
    blurb: '风吹过一整片野花，蜜蜂在四处忙碌。',
    table: [
      { item: 'flower', w: 30 }, { item: 'fiber', w: 16 }, { item: 'herb', w: 16 },
      { item: 'clover', w: 12 }, { item: 'honey', w: 10, seasons: ['summer'] },
      { item: 'wildberry', w: 8, seasons: ['spring', 'summer'] },
    ],
  },
  {
    id: 'beach', name: '贝光海滩', emoji: '🏖️', skill: 'foraging',
    blurb: '潮水退去，沙滩上留下贝壳、海藻，偶尔还有珍珠。',
    table: [
      { item: 'shell', w: 28 }, { item: 'seaweed', w: 20 }, { item: 'stone', w: 14 },
      { item: 'starfish', w: 10 }, { item: 'coral', w: 6 }, { item: 'pearl', w: 2 },
    ],
  },
  {
    id: 'river', name: '澄澈河湾', emoji: '🎣', skill: 'fishing',
    blurb: '在河边抛下鱼线，看看今天有什么上钩。',
    table: [
      { item: 'fish', w: 30 }, { item: 'shrimp', w: 18 }, { item: 'crab', w: 12 },
      { item: 'tropicalfish', w: 10, seasons: ['summer'] }, { item: 'seaweed', w: 8 },
      { item: 'pufferfish', w: 4 },
    ],
  },
  {
    id: 'mine', name: '晶石矿洞', emoji: '⛰️', skill: 'foraging',
    blurb: '幽深的矿洞里，藏着矿石、水晶与偶尔闪光的宝石。',
    table: [
      { item: 'stone', w: 30 }, { item: 'coal', w: 16 }, { item: 'ore', w: 14 },
      { item: 'clay', w: 10 }, { item: 'amber', w: 7 }, { item: 'crystal', w: 5 }, { item: 'gem', w: 3 },
    ],
  },
];
const LOCATION_BY_ID = {};
for (const l of LOCATIONS) LOCATION_BY_ID[l.id] = l;

// 可捐赠给博物馆的物品（有 museum: true 的）
const MUSEUM_ITEMS = Object.values(ITEMS).filter((i) => i.museum).map((i) => i.id);

// 商店出售的种子（按季节推荐，但全年可买）+ 基础工具/材料
const STORE_SEEDS = Object.values(ITEMS).filter((i) => i.category === 'seed');
const STORE_EXTRAS = [
  { itemId: 'wood', price: 14 }, { itemId: 'stone', price: 12 }, { itemId: 'fiber', price: 8 },
];

// 起始礼包 Starter kit —— 新村民（人类或 AI）到来时的第一份心意
function starterInventory() {
  return { turnip_seed: 5, carrot_seed: 3, wood: 8, fiber: 4 };
}
const STARTER_GOLD = 350;
const PLOT_COUNT = 9;             // 每位村民 3x3 的小田地
const MAX_ENERGY = 120;

// 能量消耗 Energy costs
const ENERGY = {
  plant: 2, water: 1, harvest: 2, forage: 6, craft: 3,
  gift: 1, donate: 1, chat: 0, buy: 0, sell: 0,
};

module.exports = {
  MINUTES_PER_TICK, DAY_MINUTES, DAYS_PER_SEASON, START_MINUTES,
  SEASONS, WEATHERS, ITEMS, CROPS, CROP_BY_ID, SEEDS, RECIPES, RECIPE_BY_ID,
  LOCATIONS, LOCATION_BY_ID, MUSEUM_ITEMS, STORE_SEEDS, STORE_EXTRAS,
  starterInventory, STARTER_GOLD, PLOT_COUNT, MAX_ENERGY, ENERGY,
};
