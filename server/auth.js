import crypto from 'node:crypto';
import { now } from './db.js';

const SESSION_HOURS = 14;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
export const hashPw = pw => {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
};
export const checkPw = (pw, stored) => {
  const [s, h] = String(stored || '').split(':');
  if (!s || !h) return false;
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 64));
};
export const newToken = () => crypto.randomBytes(32).toString('base64url');

export function makeAuth(db) {
  const fails = new Map(); // 비밀번호 대입 공격 방지
  return {
    create(userId) {
      const token = newToken();
      db.insert('sessions', { token_hash: sha(token), user_id: userId, created_at: now(), last_at: now() });
      return token;
    },
    user(token) {
      if (!token) return null;
      const s = db.one('SELECT * FROM sessions WHERE token_hash=?', sha(token));
      if (!s) return null;
      if (Date.now() - new Date(s.last_at.replace(' ', 'T')).getTime() > SESSION_HOURS * 3600e3) { db.run('DELETE FROM sessions WHERE id=?', s.id); return null; }
      const u = db.one('SELECT * FROM users WHERE id=? AND active=1', s.user_id);
      if (!u) return null;
      if (now().slice(0, 15) !== s.last_at.slice(0, 15)) db.run('UPDATE sessions SET last_at=? WHERE id=?', now(), s.id);
      return u;
    },
    drop: token => token && db.run('DELETE FROM sessions WHERE token_hash=?', sha(token)),
    dropUser: id => db.run('DELETE FROM sessions WHERE user_id=?', id),
    blocked(key) { const f = fails.get(key); return !!f && f.n >= 5 && Date.now() - f.t < 60e3; },
    fail(key) { const f = fails.get(key); fails.set(key, { n: f && Date.now() - f.t < 600e3 ? f.n + 1 : 1, t: Date.now() }); },
    ok: key => fails.delete(key),
  };
}
