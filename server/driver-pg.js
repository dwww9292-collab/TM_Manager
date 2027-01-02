import pg from 'pg';
import { SUPABASE_CA } from './supabase-ca.js';

const num = v => (v === null ? null : Number(v));
pg.types.setTypeParser(20, num); // int8 → 숫자

// 비밀번호에 @ : / # 같은 글자가 그대로 들어 있어도 읽습니다.
export function parseUrl(s) {
  const m = /^\s*["']?postgres(?:ql)?:\/\/([^:@/]+):(.*)@([^@/:?]+)(?::(\d+))?(?:\/([^?"']*))?(?:\?[^"']*)?["']?\s*$/.exec(s || '');
  if (!m) return null;
  let password = m[2]; if (/%[0-9a-f]{2}/i.test(password)) { try { password = decodeURIComponent(password); } catch { /* 원래 글자 그대로 */ } }
  password = password.trim().replace(/^\[(.+)\]$/, '$1'); // [YOUR-PASSWORD] 에서 글자만 바꾸고 대괄호를 남긴 경우
  return { user: decodeURIComponent(m[1]), password, host: m[3], port: +(m[4] || 5432), database: m[5] || 'postgres' };
}

export function pgDriver(url) {
  const cfg = typeof url === 'string' ? parseUrl(url) : url; if (!cfg) throw Object.assign(new Error('DATABASE_URL 형식 오류'), { code: 'TM_URL' });
  if (/YOUR-(DATABASE-)?PASSWORD/i.test(cfg.password) || !cfg.password) throw Object.assign(new Error('비밀번호 자리 미입력'), { code: 'TM_PLACEHOLDER' });
  const local = /^(localhost|127\.0\.0\.1|::1)$/.test(cfg.host);
  const supabase = /\.supabase\.(com|co)$/.test(cfg.host); // 이름 대신 Supabase 전용 인증기관으로 확인 (Supabase 공식 도구와 같은 방식)
  const ssl = local ? false : supabase ? { ca: SUPABASE_CA, rejectUnauthorized: true, checkServerIdentity: () => undefined } : { rejectUnauthorized: true };
  const pool = new pg.Pool({ ...cfg, ssl, max: 5, idleTimeoutMillis: 5e3, connectionTimeoutMillis: 10e3, allowExitOnIdle: true });
  pool.on('error', e => console.error('DB 연결 끊김:', e.message));
  // 쉬는 동안 끊긴 연결을 집었을 때만 한 번 더 시도합니다. 저장은 두 번 될 수 있으므로 다시 하지 않습니다.
  const gone = e => /^(ECONNRESET|EPIPE|57P01)$/.test(e.code) || /connection terminated/i.test(e.message);
  const again = async fn => { try { return await fn(); } catch (e) { if (!gone(e)) throw e; return fn(); } };
  const begin = async () => { const c = await pool.connect(); try { await c.query('BEGIN'); return c; } catch (e) { c.release(e); throw e; } };
  return {
    pool, info: { host: cfg.host, user: cfg.user },
    query: (sql, args) => (/^\s*SELECT\b/i.test(sql) ? again(() => pool.query(sql, args)) : pool.query(sql, args)),
    async tx(run) {
      const c = await again(begin); let bad;
      try { const r = await run({ query: (s, a) => c.query(s, a) }); await c.query('COMMIT'); return r; }
      catch (e) { try { await c.query('ROLLBACK'); } catch (x) { bad = x; } throw e; }
      finally { c.release(bad); }
    },
    close: () => pool.end(),
  };
}
