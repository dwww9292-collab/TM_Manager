import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { TABLES, INDEXES, CODES } from './schema.js';
import { now } from './time.js';

// 표는 모두 tm 이라는 별도 공간에 만듭니다. Supabase의 공개 API는 이 공간을 볼 수 없습니다.
const NAMES = Object.keys(TABLES).join('|');
const QUALIFY = new RegExp(`\\b(FROM|JOIN|INTO|UPDATE)(\\s+)(${NAMES})\\b`, 'g');
const TYPE = (c, k) => (k === 'j' ? 'JSON' : k === 'n' ? (/_id$/.test(c) ? 'BIGINT' : 'DOUBLE PRECISION') : `TEXT COLLATE "C" DEFAULT ''`); // 빈 값은 NULL이 아니라 '' 로 통일 (검색 조건에서 빠지지 않도록)
const VERSION = crypto.createHash('sha256').update(JSON.stringify([TABLES, INDEXES, 'pg-1'])).digest('hex').slice(0, 16);
const LOCK = 727001; // 표 만들기·번호 매기기가 동시에 일어나지 않게 하는 잠금 번호
export const isId = v => /^\d{1,15}$/.test(String(v ?? ''));

const noNul = s => (s.includes('\0') ? s.replace(/\0/g, '') : s);
const enc = (c, k, v) => {
  if (v === undefined || v === null || v === '') return k === 't' ? '' : null;
  if (k === 'j') return JSON.stringify(v, (_, x) => (typeof x === 'string' ? noNul(x) : x));
  if (k === 'n') { const x = Number(String(v).replace(/,/g, '')); return !Number.isFinite(x) || (/_id$/.test(c) && !Number.isSafeInteger(x)) ? null : String(x); }
  return noNul(String(v));
};

export function makeDb(driver) {
  const cur = new AsyncLocalStorage(), cache = new Map();
  const conv = sql => { // ? → $1, $2 … / 표 이름 앞에 tm.
    let s = cache.get(sql);
    if (!s) { let n = 0; s = sql.replace(QUALIFY, '$1$2tm.$3').replace(/\?(\d*)/g, (_, d) => '$' + (d || ++n)); if (cache.size < 2000) cache.set(sql, s); }
    return s;
  };
  const q = (sql, ...a) => (cur.getStore() || driver).query(conv(sql), a.map(v => (v === null || v === undefined ? null : noNul(String(v)))));
  const dec = (name, row) => {
    if (!row) return row;
    const o = { ...row };
    for (const [c, k] of Object.entries(TABLES[name].cols)) {
      if (k === 'j') { if (typeof o[c] === 'string') { try { o[c] = JSON.parse(o[c]); } catch { o[c] = null; } } } else if (k === 't' && o[c] == null) o[c] = '';
    }
    return o;
  };
  const colsOf = (name, data) => Object.keys(TABLES[name].cols).filter(c => data[c] !== undefined);
  const api = {
    driver, dec,
    all: async (sql, ...a) => (await q(sql, ...a)).rows,
    one: async (sql, ...a) => (await q(sql, ...a)).rows[0],
    run: async (sql, ...a) => (await q(sql, ...a)).rowCount,
    get: async (name, id, lock) => (isId(id) ? dec(name, (await q(`SELECT * FROM ${name} WHERE id=?${lock ? ' FOR UPDATE' : ''}`, id)).rows[0]) : undefined),
    list: async (name, where = 'true ORDER BY id', ...a) => (await q(`SELECT * FROM ${name} WHERE ${where}`, ...a)).rows.map(r => dec(name, r)),
    async insert(name, data) {
      const cols = colsOf(name, data);
      const r = await q(cols.length ? `INSERT INTO ${name} (${cols.map(c => `"${c}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')}) RETURNING id` : `INSERT INTO ${name} DEFAULT VALUES RETURNING id`, ...cols.map(c => enc(c, TABLES[name].cols[c], data[c])));
      return Number(r.rows[0].id);
    },
    async update(name, id, data) {
      const cols = colsOf(name, data); if (!cols.length || !isId(id)) return;
      await q(`UPDATE ${name} SET ${cols.map(c => `"${c}"=?`).join(',')} WHERE id=?`, ...cols.map(c => enc(c, TABLES[name].cols[c], data[c])), id);
    },
    tx: fn => (cur.getStore() ? fn() : driver.tx(t => cur.run(t, fn))), // 이미 묶음 안이면 바깥 묶음에 합칩니다.
    async attempt(fn) { // 묶음 안에서 한 줄만 실패해도 나머지는 계속하도록
      await q('SAVEPOINT one'); try { const r = await fn(); await q('RELEASE SAVEPOINT one'); return r; } catch (e) { await q('ROLLBACK TO SAVEPOINT one'); throw e; }
    },
    rowError: e => !e.code || /^2[23]/.test(e.code), // 그 줄의 값이 잘못된 경우만 (연결이 끊긴 경우는 전체 취소)
    lock: () => q('SELECT pg_advisory_xact_lock(?)', LOCK),
    async setting(key, def = '') { const r = await api.one('SELECT value FROM settings WHERE key=?', key); return r ? r.value : def; },
    async settings(keys) { const m = Object.fromEntries((await api.all('SELECT key,value FROM settings')).map(r => [r.key, r.value])); return Object.fromEntries(keys.map(k => [k, m[k] ?? ''])); },
    setSetting: (key, value) => q('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, value ?? ''),
    audit: (user, action, tbl, rowId, before) => api.insert('audit_log', { at: now(), user, action, tbl, row_id: rowId, before: before ? JSON.stringify(before) : '' }),
    async addCode(grp, name, parent = '', code = '') {
      if (name) await q('INSERT INTO codes(grp,parent,code,name,sort) SELECT ?::text,?::text,?::text,?::text,coalesce(max(sort),0)+1 FROM codes WHERE grp=? AND parent=? ON CONFLICT DO NOTHING', grp, parent, code, name, grp, parent);
    },
    async insertMany(name, rows) { // 백업 되돌리기·처음 자료용 (값을 그대로 넣음)
      const all = { id: 'i', ...TABLES[name].cols }; if (TABLES[name].key) delete all.id;
      for (let i = 0; i < rows.length; i += 500) {
        const part = rows.slice(i, i + 500), cols = Object.keys(all).filter(c => part[0][c] !== undefined);
        const ty = c => (all[c] === 'i' || (all[c] === 'n' && /_id$/.test(c)) ? 'bigint' : all[c] === 'n' ? 'float8' : all[c] === 'j' ? 'json' : 'text'), list = cols.map(c => `"${c}"`).join(',');
        await q(`INSERT INTO ${name}(${list}) SELECT ${list} FROM json_to_recordset(?::json) AS x(${cols.map(c => `"${c}" ${ty(c)}`).join(',')}) ON CONFLICT DO NOTHING`, JSON.stringify(part, (_, x) => (typeof x === 'string' ? noNul(x) : x)));
      }
    },
    close: () => driver.close(),
  };

  // 처음 연결했을 때, 또는 프로그램이 바뀌었을 때 표를 만듭니다.
  async function migrate() {
    try { if ((await api.setting('schema')) === VERSION) return; } catch (e) { if (!['42P01', '3F000'].includes(e.code)) throw e; }
    await api.tx(async () => {
      await api.lock();
      await q('CREATE SCHEMA IF NOT EXISTS tm'); await q('REVOKE ALL ON SCHEMA tm FROM PUBLIC');
      const have = new Set((await api.all("SELECT table_name||'.'||column_name c FROM information_schema.columns WHERE table_schema='tm'")).map(r => r.c));
      for (const [name, def] of Object.entries(TABLES)) {
        if (def.key) await q(`CREATE TABLE IF NOT EXISTS tm.${name} (${Object.keys(def.cols).map(c => `"${c}" TEXT${c === def.key ? ' PRIMARY KEY' : ''}`).join(',')})`);
        else {
          await q(`CREATE TABLE IF NOT EXISTS tm.${name} (id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY)`);
          const add = Object.entries(def.cols).filter(([c]) => !have.has(`${name}.${c}`)); if (add.length) await q(`ALTER TABLE tm.${name} ${add.map(([c, k]) => `ADD COLUMN "${c}" ${TYPE(c, k)}`).join(', ')}`);
        }
        await q(`ALTER TABLE tm.${name} ENABLE ROW LEVEL SECURITY`); // 이 프로그램(소유자) 말고는 읽을 수 없게
      }
      for (const sql of INDEXES) await q(sql.replace(/ ON (\w+)\(/, ' ON tm.$1('));
      if (!(await api.setting('seeded'))) {
        await api.insertMany('codes', Object.entries(CODES).flatMap(([grp, items]) => items.map((it, i) => ({ grp, parent: '', code: Array.isArray(it) ? it[0] : '', name: Array.isArray(it) ? it[1] : it, sort: i + 1 }))));
        await api.setSetting('seeded', '1');
      }
      await api.setSetting('schema', VERSION);
    });
  }
  let ready; api.ready = () => (ready ||= migrate().catch(e => { ready = null; throw e; }));
  return api;
}
