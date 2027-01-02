import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { TABLES, INDEXES, CODES } from './schema.js';

export const now = (d = new Date()) => {
  const p = (v, l = 2) => String(v).padStart(l, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
export const today = () => now().slice(0, 10);

export function openDb(dir) {
  fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'backup'), { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'tm.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
  for (const [name, def] of Object.entries(TABLES)) {
    const type = k => (k === 'n' ? 'NUMERIC' : k === 'j' ? 'TEXT' : "TEXT DEFAULT ''"); // 빈 값은 NULL이 아니라 '' 로 통일 (검색 조건에서 빠지지 않도록)
    if (def.key) {
      db.exec(`CREATE TABLE IF NOT EXISTS ${name} (${Object.keys(def.cols).map(c => c === def.key ? `${c} TEXT PRIMARY KEY` : `${c} TEXT`).join(',')})`);
      continue;
    }
    db.exec(`CREATE TABLE IF NOT EXISTS ${name} (id INTEGER PRIMARY KEY AUTOINCREMENT)`);
    const have = new Set(db.prepare(`PRAGMA table_info(${name})`).all().map(r => r.name));
    for (const [c, k] of Object.entries(def.cols)) if (!have.has(c)) db.exec(`ALTER TABLE ${name} ADD COLUMN ${c} ${type(k)}`);
  }
  for (const sql of INDEXES) db.exec(sql);

  const cache = new Map();
  const q = sql => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
  const enc = (k, v) => {
    if (v === undefined || v === null || v === '') return k === 'j' && v == null ? null : (k === 'n' ? null : '');
    if (k === 'j') return JSON.stringify(v);
    if (k === 'n') { const x = Number(String(v).replace(/,/g, '')); return Number.isFinite(x) ? x : null; }
    return String(v);
  };
  const dec = (name, row) => {
    if (!row) return row;
    const o = { ...row };
    for (const [c, k] of Object.entries(TABLES[name].cols)) {
      if (k === 'j') { try { o[c] = o[c] ? JSON.parse(o[c]) : null; } catch { o[c] = null; } } else if (k === 't' && o[c] == null) o[c] = '';
    }
    return o;
  };
  const api = {
    raw: db, dir, q, dec,
    all: (sql, ...a) => q(sql).all(...a),
    one: (sql, ...a) => q(sql).get(...a),
    run: (sql, ...a) => q(sql).run(...a),
    get: (name, id) => dec(name, q(`SELECT * FROM ${name} WHERE id=?`).get(id)),
    list: (name, where = '1=1', ...a) => q(`SELECT * FROM ${name} WHERE ${where}`).all(...a).map(r => dec(name, r)),
    insert(name, data) {
      const cols = Object.keys(TABLES[name].cols).filter(c => data[c] !== undefined);
      if (!cols.length) return Number(q(`INSERT INTO ${name} DEFAULT VALUES`).run().lastInsertRowid);
      const r = q(`INSERT INTO ${name} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map(c => enc(TABLES[name].cols[c], data[c])));
      return Number(r.lastInsertRowid);
    },
    update(name, id, data) {
      const cols = Object.keys(TABLES[name].cols).filter(c => data[c] !== undefined);
      if (!cols.length) return;
      q(`UPDATE ${name} SET ${cols.map(c => `${c}=?`).join(',')} WHERE id=?`).run(...cols.map(c => enc(TABLES[name].cols[c], data[c])), id);
    },
    tx(fn) { // 이미 묶음 안이면 바깥 묶음에 합칩니다.
      if (db.isTransaction) return fn();
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    setting(key, def = '') { const r = q('SELECT value FROM settings WHERE key=?').get(key); return r ? r.value : def; },
    setSetting(key, value) { q('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value ?? '')); },
    audit(user, action, tbl, rowId, before) {
      q('INSERT INTO audit_log(at,user,action,tbl,row_id,before) VALUES(?,?,?,?,?,?)').run(now(), user, action, tbl, rowId, before ? JSON.stringify(before) : null);
    },
    addCode(grp, name, parent = '', code = '') {
      if (!name) return;
      const sort = (q('SELECT MAX(sort) m FROM codes WHERE grp=? AND parent=?').get(grp, parent)?.m ?? 0) + 1;
      q('INSERT OR IGNORE INTO codes(grp,parent,code,name,sort) VALUES(?,?,?,?,?)').run(grp, parent, code, name, sort);
    },
    backup(file) { db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); },
    close: () => { cache.clear(); db.close(); },
  };
  if (!api.setting('seeded')) {
    api.tx(() => {
      for (const [grp, items] of Object.entries(CODES)) for (const it of items) Array.isArray(it) ? api.addCode(grp, it[1], '', it[0]) : api.addCode(grp, it);
      api.setSetting('seeded', '1');
    });
  }
  return api;
}
