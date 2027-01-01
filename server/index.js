import path from 'node:path';
import os from 'node:os';
import { openDb } from './db.js';
import { makeApp, runBackup } from './app.js';

const dir = path.resolve(process.env.TM_DATA || path.join(import.meta.dirname, '..', 'data'));
const port = +(process.env.PORT || 8080);
const db = openDb(dir);
const server = makeApp(db);
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `\n포트 ${port}을(를) 이미 쓰고 있습니다. 이 프로그램이 이미 켜져 있는지 확인하세요.\n` : e); process.exit(1); });
server.listen(port, '0.0.0.0', () => {
  console.log('\n  TM 관리 시스템이 켜졌습니다. 이 창을 닫으면 프로그램이 꺼집니다.\n');
  console.log(`  이 PC에서       http://localhost:${port}`);
  for (const a of Object.values(os.networkInterfaces()).flat()) if (a.family === 'IPv4' && !a.internal) console.log(`  다른 PC에서     http://${a.address}:${port}`);
  console.log(`\n  자료 폴더       ${dir}\n`);
});
const backup = () => { try { runBackup(db); } catch (e) { console.error('자동 백업 실패:', e.message); } };
backup(); setInterval(backup, 3600e3);
const stop = () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 2000).unref(); server.closeAllConnections?.(); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
