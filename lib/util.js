'use strict';

// 一些小工具函数 —— small shared helpers.

let _counter = 0;
function uid(prefix) {
  _counter = (_counter + 1) % 1e6;
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 8);
  const c = _counter.toString(36);
  return `${prefix || 'id'}_${t}${r}${c}`;
}

function token() {
  // 32 hex chars, plenty for a cozy village.
  let s = '';
  for (let i = 0; i < 4; i++) s += Math.random().toString(16).slice(2, 10);
  return s.slice(0, 32);
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// entries: [{ ...anything, w: <weight> }] -> returns a chosen entry (or null)
function weighted(entries) {
  let total = 0;
  for (const e of entries) total += Math.max(0, e.w || 0);
  if (total <= 0) return null;
  let roll = Math.random() * total;
  for (const e of entries) {
    roll -= Math.max(0, e.w || 0);
    if (roll <= 0) return e;
  }
  return entries[entries.length - 1];
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function nowReal() {
  return Date.now();
}

// Round to a clean number for display of gold etc.
function money(n) {
  return Math.round(n);
}

module.exports = { uid, token, randInt, randChoice, weighted, clamp, nowReal, money };
