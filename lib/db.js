'use strict';

const fs = require('fs');
const path = require('path');
const C = require('./content');

const DATA_DIR = process.env.GH_DATA_DIR ? path.resolve(process.env.GH_DATA_DIR) : path.join(__dirname, '..', 'data');
const SAVE_FILE = path.join(DATA_DIR, 'save.json');
const SAVE_VERSION = 1;

// 世界的初始状态 —— 一个空荡荡但充满可能的村庄。
function freshState() {
  return {
    version: SAVE_VERSION,
    createdReal: Date.now(),
    time: { minutes: C.START_MINUTES },   // 累计游戏分钟数
    weather: 'sunny',
    lastDay: 0,                            // 上一次处理"新的一天"的日序号
    villagers: {},                         // id -> villager
    tokens: {},                            // token -> villagerId
    chat: [],                              // 村庄广场的留言 [{id, villagerId, text, at, real, kind}]
    museum: { donated: {} },               // itemId -> { by, at }
    quests: [],                            // 告示板请求
    locationDaily: {},                     // "day:locId:villagerId" -> 次数（每日采集上限）
    seq: 0,
  };
}

let state = freshState();
let dirty = false;
let saveTimer = null;

function load() {
  try {
    if (fs.existsSync(SAVE_FILE)) {
      const raw = fs.readFileSync(SAVE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === SAVE_VERSION) {
        state = Object.assign(freshState(), parsed);
        console.log(`[db] 读取存档：${Object.keys(state.villagers).length} 位村民，游戏第 ${Math.floor(state.time.minutes / C.DAY_MINUTES) + 1} 天。`);
        return;
      }
      console.warn('[db] 存档版本不匹配，重新开始一个新村庄。');
    }
  } catch (e) {
    console.error('[db] 读取存档失败，重新开始：', e.message);
  }
  state = freshState();
}

function markDirty() {
  dirty = true;
  if (!saveTimer) {
    saveTimer = setTimeout(flush, 800);   // 防抖：最后一次改动 0.8 秒后落盘
  }
}

function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!dirty) return;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = SAVE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
    fs.renameSync(tmp, SAVE_FILE);        // 原子写入，避免存档损坏
    dirty = false;
  } catch (e) {
    console.error('[db] 保存失败：', e.message);
  }
}

function getState() { return state; }
function nextSeq() { state.seq = (state.seq || 0) + 1; return state.seq; }

module.exports = { load, flush, markDirty, getState, nextSeq, SAVE_FILE, DATA_DIR };
