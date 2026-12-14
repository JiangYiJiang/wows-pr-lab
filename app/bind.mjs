/**
 * QQ 号 ↔ 战舰世界账号 的绑定存储
 *
 * 只给机器人用：`wws bind asia 昵称` 写入，`wws me` 读取。
 * 存成单个 JSON 文件（默认 `data/bindings.json`），路径可用 BIND_FILE 覆盖。
 * 部署流水线的 rsync 排除了 `data/`，所以线上绑定不会被下次部署冲掉。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.BIND_FILE || path.join(HERE, '..', 'data', 'bindings.json');

/** 目前只有亚服有评分基准，别的区服先记下来但不做查询 */
export const REGIONS = { asia: '亚服', eu: '欧服', com: '美服', ru: '俄服' };
export const REGION_KEYS = new Set(Object.keys(REGIONS));

export function regionName(code) {
  return REGIONS[String(code || '').toLowerCase()] || null;
}

let cache = null;

function load() {
  if (cache) return cache;
  try {
    const raw = fs.readFileSync(FILE, 'utf8');
    const obj = JSON.parse(raw);
    cache = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch {
    cache = {};
  }
  return cache;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, FILE);
    return true;
  } catch (e) {
    console.error('[bind] save failed:', (e && e.message) || e);
    return false;
  }
}

/** @returns {{id:number,name:string,region:string,t:number}|null} */
export function getBinding(userId) {
  const key = String(userId || '');
  if (!key) return null;
  const rec = load()[key];
  return rec && rec.id ? rec : null;
}

export function setBinding(userId, { id, name, region }) {
  const key = String(userId || '');
  if (!key || !id) return null;
  const data = load();
  data[key] = { id: Number(id), name: String(name || ''), region: String(region || 'asia'), t: Date.now() };
  if (!save()) return null;
  return data[key];
}

export function delBinding(userId) {
  const key = String(userId || '');
  const data = load();
  if (!key || !data[key]) return false;
  delete data[key];
  save();
  return true;
}

/** 只是给日志/统计用 */
export function bindingCount() {
  return Object.keys(load()).length;
}

export const BIND_FILE = FILE;

export function canKeep(userId) {
  return /^\d+$/.test(userId) && (process.env.RECENT_KEEP_QQS || '').split(/[,，\s]+/).includes(String(userId));
}

export function trackedPlayers() {
  return Object.values(load()).filter(b => b?.recent);
}

export function toggleRecent(userId, binding, enabled) {
  if (getBinding(userId) !== binding) return false;
  const previous = binding.recent;
  binding.recent = enabled;
  if (save()) return true;
  binding.recent = previous;
  return false;
}
