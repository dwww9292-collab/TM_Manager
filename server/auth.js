import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { now } from './time.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_HOURS = 16; // 로그인하고 이 시간이 지나면 다시 로그인합니다
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const ago = ms => now(new Date(Date.now() - ms));
export const hashPw = async pw => { const salt = crypto.randomBytes(16); return `${salt.toString('hex')}:${(await scrypt(String(pw), salt, 64)).toString('hex')}`; };
const DUMMY = `${'00'.repeat(16)}:${'00'.repeat(64)}`; // 없는 아이디도 같은 시간이 걸리게
export const checkPw = async (pw, stored) => {
  const ok = /^[0-9a-f]{32}:[0-9a-f]{128}$/.test(stored || ''), [s, h] = (ok ? stored : DUMMY).split(':');
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), await scrypt(String(pw), Buffer.from(s, 'hex'), 64)) && ok;
};
export const PW_RULE = '비밀번호는 영문과 숫자를 섞어 10자 이상이어야 합니다.';
export const goodPw = pw => { const s = String(pw || ''); return s.length >= 10 && s.length <= 200 && /[a-z]/i.test(s) && /\d/.test(s); };
export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());

export function makeAuth(db) {
  return {
    async create(userId) { const token = newToken(); await db.insert('sessions', { token_hash: sha(token), user_id: userId, created_at: now() }); return token; },
    user: async token => (token ? await db.one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.created_at>? AND u.active=1', sha(token), ago(SESSION_HOURS * 3600e3)) : null) || null,
    drop: async token => { if (token) await db.run('DELETE FROM sessions WHERE token_hash=?', sha(token)); },
    dropUser: (id, keep) => db.run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', id, keep ? sha(keep) : ''),
    // 비밀번호 대입 공격 방지: [이름표, 10분 동안 허용 횟수]
    async blocked(keys) { for (const [k, max] of keys) if (await db.one('SELECT 1 x FROM throttle WHERE name=? AND n>=? AND at>?', k, max, ago(600e3))) return true; return false; },
    async fail(keys) { for (const [k] of keys) await db.run('INSERT INTO throttle(name,n,at) VALUES(?,1,?) ON CONFLICT(name) DO UPDATE SET n=CASE WHEN throttle.at<? THEN 1 ELSE throttle.n+1 END, at=CASE WHEN throttle.at<? THEN excluded.at ELSE throttle.at END', k, now(), ago(600e3), ago(600e3)); },
    ok: key => db.run('DELETE FROM throttle WHERE name=?', key),
    sweep: async () => { await db.run('DELETE FROM sessions WHERE created_at<?', ago(SESSION_HOURS * 3600e3)); await db.run('DELETE FROM throttle WHERE at<?', ago(3600e3)); await db.run('DELETE FROM events WHERE at<?', ago(3600e3)); },
  };
}
