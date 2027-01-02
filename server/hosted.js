import { attachDatabasePool } from '@vercel/functions';
import { makeDb } from './db.js';
import { pgDriver, parseUrl } from './driver-pg.js';
import { supabaseStorage } from './storage.js';
import { makeApp, explain } from './app.js';

const first = (env, ...keys) => keys.map(k => String(env[k] || '').trim().replace(/^["']|["']$/g, '')).find(Boolean) || '';
export function hostedConfig(env) {
  const db = first(env, 'DATABASE_URL', 'POSTGRES_URL'), key = first(env, 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'), setupCode = first(env, 'SETUP_CODE');
  const miss = [!db && 'DATABASE_URL', !key && 'SUPABASE_SECRET_KEY'].filter(Boolean);
  if (miss.length) throw Object.assign(new Error(`Vercel 환경변수가 빠졌습니다: ${miss.join(', ')}\nVercel의 Settings > Environment Variables 에 넣고 다시 배포(Redeploy)하세요.`), { code: 'TM_ENV' });
  const u = parseUrl(db), ref = u && (/^postgres\.([a-z0-9]+)$/.exec(u.user)?.[1] || /^db\.([a-z0-9]+)\.supabase\.co$/.exec(u.host)?.[1]); // 프로젝트 주소는 DB 주소에서 알아냅니다
  const url = first(env, 'SUPABASE_URL') || (ref ? `https://${ref}.supabase.co` : '');
  if (u && !url) throw Object.assign(new Error('Vercel 환경변수 SUPABASE_URL 을 넣어 주세요. (Supabase 프로젝트 주소)'), { code: 'TM_ENV' });
  return { db, key, setupCode, url };
}
export function hostedHandler(env, opt = {}) {
  let app;
  return async (req, res) => {
    try { if (!app) { const c = hostedConfig(env), driver = pgDriver(c.db); attachDatabasePool(driver.pool); app = makeApp(makeDb(driver), { storage: opt.storage || supabaseStorage(c), hosted: true, setupCode: c.setupCode }); } }
    catch (e) { const x = explain(e); console.error(e.code || '', e.message); res.writeHead(x.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ error: x.msg })); }
    return app(req, res);
  };
}
