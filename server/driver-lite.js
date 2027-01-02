// 인터넷 연결 없이 이 PC에서 시험할 때 쓰는 내장 Postgres (PGlite)
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

export async function liteDriver(dir) {
  if (dir) fs.mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir ? { dataDir: dir } : {});
  const q = x => async (sql, args) => { const r = await x.query(sql, args); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; };
  return { info: { host: 'local', user: '' }, query: q(db), tx: run => db.transaction(t => run({ query: q(t) })), close: () => db.close() };
}
