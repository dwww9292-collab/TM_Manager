import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { TABLES } from './schema.js';
import { now, today } from './time.js';

const gzip = promisify(zlib.gzip), gunzip = promisify(zlib.gunzip);
const SKIP = new Set(['sessions', 'throttle', 'events']); // 로그인 상태처럼 되돌릴 필요가 없는 것

// 하루 한 번 자동 백업. 모든 표를 한 파일로 묶어 보관함의 backup 폴더에 넣습니다.
export async function runBackup(db, storage, force) {
  const file = `tm-${today()}${force ? '-' + now().slice(11).replace(/:/g, '') : ''}.json.gz`, tables = {};
  await db.tx(async () => { await db.run('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'); for (const t of Object.keys(TABLES)) if (!SKIP.has(t)) tables[t] = await db.all(`SELECT * FROM ${t}${TABLES[t].key ? '' : ' ORDER BY id'}`); });
  const buf = await gzip(JSON.stringify({ format: 'tm-backup', version: 1, at: now(), tables }));
  await storage.put(`backup/${file}`, buf);
  await db.setSetting('backupLast', JSON.stringify({ file, at: now(), size: buf.length })); await db.setSetting('backupError', '');
  const keep = Math.max(+(await db.setting('backupKeep')) || 30, 3), all = (await storage.list('backup')).filter(f => /^tm-\d{4}-\d\d-\d\d(-\d{6})?\.json\.gz$/.test(f)).sort();
  await storage.remove(all.slice(0, -keep).map(f => `backup/${f}`));
  return { file, size: buf.length };
}

// 백업 되돌리기: 지금 자료를 모두 지우고 백업 시점으로 바꿉니다.
export async function restoreBackup(db, buf) {
  const d = JSON.parse((await gunzip(buf)).toString('utf8')); if (d.format !== 'tm-backup' || !d.tables?.users?.length) throw new Error('백업 파일이 아닙니다.');
  await db.ready(); const count = {};
  await db.tx(async () => {
    for (const t of Object.keys(TABLES)) {
      await db.run(`DELETE FROM ${t}`); const rows = d.tables[t]; if (!rows?.length) continue;
      await db.insertMany(t, rows); count[t] = rows.length;
      if (!TABLES[t].key) await db.run(`SELECT setval(pg_get_serial_sequence('tm.${t}','id'), ?)`, Math.max(...rows.map(r => r.id)));
    }
  });
  return { at: d.at, count };
}
