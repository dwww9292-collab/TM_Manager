// 백업 되돌리기:  npm run restore -- 백업파일.json.gz --yes
// 인터넷 자료를 되돌릴 때는 DATABASE_URL 환경변수에 Supabase 주소를 넣고 실행합니다. 지금 자료는 모두 지워집니다.
import fs from 'node:fs';
import path from 'node:path';
import { openLocal } from './local.js';
import { restoreBackup } from './backup.js';

const [file, yes] = process.argv.slice(2);
if (!file || yes !== '--yes') { console.log('쓰는 법: npm run restore -- 백업파일.json.gz --yes\n지금 자료를 모두 지우고 백업 시점으로 되돌립니다.'); process.exit(1); }
const { db } = await openLocal(path.resolve(process.env.TM_DATA || path.join(import.meta.dirname, '..', 'data')), process.env.DATABASE_URL);
const r = await restoreBackup(db, fs.readFileSync(file)); console.log(`되돌렸습니다. 백업 시각 ${r.at}`, r.count); await db.close();
