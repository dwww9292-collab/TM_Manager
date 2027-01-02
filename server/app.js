import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { TABLES } from './schema.js';
import { now, today } from './db.js';
import { makeAuth, hashPw, checkPw, newToken } from './auth.js';
import { listCustomers, nextCode, importRows, importBundle } from './customers.js';

const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png' };
const MAX_JSON = 120 * 1024 * 1024, MAX_FILE = 100 * 1024 * 1024;
class Err extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const need = (c, msg, s = 400) => { if (!c) throw new Err(s, msg); };

const CHILD = Object.entries(TABLES).filter(([, d]) => d.child).map(([k]) => k);
const CUSTOMER_FIXED = ['id', 'code', 'created_at', 'created_by', 'updated_at', 'updated_by', 'deleted_at', 'deleted_by'];
const USER_COLS = 'id,login_id,name,dept,code,phone,ext,mobile,fax,email,role,active';
const PUBLIC_SETTINGS = ['companyName', 'asManualUrl', 'remoteUrl', 'ctiDial', 'ctiAnswer', 'ctiPickup', 'ctiTransfer', 'ctiForward', 'ctiRest', 'smsUrl', 'refreshSec'];
const ADMIN_SETTINGS = [...PUBLIC_SETTINGS, 'backupDir', 'backupKeep'];
const STATES = ['미처리', '처리', '보류', '세무', '블루', '알파', '구매', '단종'];
const pick = (o, cols) => Object.fromEntries(cols.filter(c => o?.[c] !== undefined).map(c => [c, o[c]]));
const bizCols = name => Object.keys(TABLES[name].cols).filter(c => !/^(created|updated)_(at|by)$/.test(c));

export function makeApp(db) {
  const auth = makeAuth(db);
  const clients = new Set();
  let ctiLast = 0;
  const broadcast = (type, data) => { for (const c of clients) c.res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`); };
  const routes = [];
  const on = (method, pattern, fn, opt = {}) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, ...opt });
  const admin = { admin: true };
  const stamp = (u, isNew) => ({ updated_at: now(), updated_by: u.name, ...(isNew ? { created_at: now(), created_by: u.name } : {}) });

  // ── 로그인 ───────────────────────────────────────────
  const hasUsers = () => db.one('SELECT count(*) n FROM users').n > 0;
  const cookie = (c, token) => c.res.setHeader('Set-Cookie', `tm_session=${token}; Path=/; HttpOnly; SameSite=Strict${token ? '' : '; Max-Age=0'}`);
  on('GET', '/api/state', c => ({ setup: !hasUsers(), local: c.local, user: c.user ? pick(c.user, USER_COLS.split(',')) : null, companyName: db.setting('companyName', '') }), { open: true });
  on('POST', '/api/setup', c => {
    need(!hasUsers(), '이미 초기 설정이 끝났습니다.', 409);
    need(c.local, '초기 설정은 서버로 쓰는 PC에서만 할 수 있습니다.', 403);
    const b = c.body;
    need(b.login_id && b.name, '아이디와 이름을 입력하세요.'); need(String(b.password || '').length >= 8, '비밀번호는 8자 이상이어야 합니다.');
    const id = db.insert('users', { ...pick(b, ['login_id', 'name', 'dept', 'phone', 'ext', 'email', 'mobile']), role: 'admin', active: 1, pw_hash: hashPw(b.password) });
    db.setSetting('companyName', b.companyName || ''); db.setSetting('ctiToken', newToken());
    cookie(c, auth.create(id)); return { ok: true };
  }, { open: true });
  on('POST', '/api/login', c => {
    const key = `${c.ip}|${c.body.login_id}`;
    need(!auth.blocked(key), '로그인을 여러 번 실패했습니다. 1분 뒤에 다시 시도하세요.', 429);
    const u = db.one('SELECT * FROM users WHERE login_id=? AND active=1', String(c.body.login_id || ''));
    if (!u || !checkPw(c.body.password || '', u.pw_hash)) { auth.fail(key); throw new Err(401, '아이디 또는 비밀번호가 맞지 않습니다.'); }
    auth.ok(key); cookie(c, auth.create(u.id)); return { ok: true };
  }, { open: true });
  on('POST', '/api/logout', c => { auth.drop(c.token); cookie(c, ''); return { ok: true }; });
  on('POST', '/api/password', c => {
    need(checkPw(c.body.old || '', c.user.pw_hash), '현재 비밀번호가 맞지 않습니다.'); need(String(c.body.password || '').length >= 8, '비밀번호는 8자 이상이어야 합니다.');
    db.update('users', c.user.id, { pw_hash: hashPw(c.body.password) }); return { ok: true };
  });

  // ── 공통 정보 ─────────────────────────────────────────
  on('GET', '/api/boot', c => ({
    me: pick(c.user, USER_COLS.split(',')),
    users: db.all(`SELECT ${USER_COLS} FROM users ORDER BY name`),
    codes: db.all('SELECT * FROM codes ORDER BY grp,parent,sort,id'),
    settings: Object.fromEntries(PUBLIC_SETTINGS.map(k => [k, db.setting(k)])),
    cti: ctiLast, today: today(),
    modules: db.all(`SELECT DISTINCT json_extract(i.value,'$.product') product, json_extract(i.value,'$.module') module FROM product_orders o, json_each(coalesce(o.items,'[]')) i`),
  }));
  on('GET', '/api/memo', c => ({ body: db.one('SELECT body FROM memos WHERE user_id=?', c.user.id)?.body || '' }));
  on('PUT', '/api/memo', c => {
    const m = db.one('SELECT id FROM memos WHERE user_id=?', c.user.id);
    m ? db.update('memos', m.id, { body: c.body.body, updated_at: now() }) : db.insert('memos', { user_id: c.user.id, body: c.body.body, updated_at: now() });
    return { ok: true };
  });

  // ── 고객 ─────────────────────────────────────────────
  on('GET', '/api/customers', c => listCustomers(db, c.query));
  on('GET', '/api/customers/:id', c => {
    const cu = db.get('customers', c.p.id); need(cu, '고객을 찾을 수 없습니다.', 404);
    const out = { ...cu, children: {} };
    for (const t of CHILD) out.children[t] = db.list(t, 'customer_id=? ORDER BY id', cu.id);
    const names = Object.fromEntries(['histories', 'visits'].map(t => [t, new Set(db.all('SELECT DISTINCT owner_id FROM files WHERE owner_type=?', t).map(r => r.owner_id))]));
    for (const t of ['histories', 'visits']) for (const r of out.children[t]) r.has_file = names[t].has(r.id);
    out.children.histories = out.children.histories.filter(h => h.scope === '사원' ? h.writer === c.user.name : h.scope === '부서' ? h.dept === c.user.dept || h.writer === c.user.name : true);
    out.parent = db.one('SELECT code,name FROM customers WHERE code=?', cu.parent_code || cu.code) || null;
    out.subs = db.all("SELECT code,name,short_name,tel,contact,addr FROM customers WHERE parent_code=? AND code<>? AND deleted_at=''", cu.code, cu.code);
    return out;
  });
  on('GET', '/api/customer-find', c => {
    const q = String(c.query.q || '').trim(); if (!q) return [];
    const d = q.replace(/\D/g, ''); const like = `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`;
    const tel = d.length >= 3 && /^[\d\s-]+$/.test(q) ? `%${d}%` : '\u0000';
    return db.all(`SELECT DISTINCT c.id,c.code,c.name,c.tel,c.mobile,c.contact,c.biz_no,c.addr FROM customers c LEFT JOIN contacts k ON k.customer_id=c.id
      WHERE c.deleted_at='' AND (c.name LIKE ? ESCAPE '\\' OR c.short_name LIKE ? ESCAPE '\\' OR c.code LIKE ? ESCAPE '\\' OR c.contact LIKE ? ESCAPE '\\' OR k.name LIKE ? ESCAPE '\\'
      OR replace(c.tel,'-','') LIKE ? OR replace(c.mobile,'-','') LIKE ? OR replace(c.biz_no,'-','') LIKE ? OR replace(k.tel,'-','') LIKE ? OR replace(k.mobile,'-','') LIKE ?) ORDER BY c.name LIMIT 300`, like, like, like, like, like, tel, tel, tel, tel, tel);
  });
  const custData = b => { const o = pick(b, bizCols('customers').filter(k => !CUSTOMER_FIXED.includes(k))); need(o.name === undefined || String(o.name).trim(), '정식상호를 입력하세요.'); return o; };
  on('POST', '/api/customers', c => db.tx(() => {
    need(String(c.body.name || '').trim(), '정식상호를 입력하세요.');
    const code = nextCode(db, c.body.reg_date || today());
    const id = db.insert('customers', { parent_code: code, ...custData(c.body), code, deleted_at: '', ...stamp(c.user, true) });
    return { id, code };
  }));
  on('PUT', '/api/customers/:id', c => db.tx(() => {
    const old = db.get('customers', c.p.id); need(old && !old.deleted_at, '고객을 찾을 수 없습니다.', 404);
    if (c.body.updated_at !== undefined && !c.body.force && c.body.updated_at !== old.updated_at) throw new Err(409, `${old.updated_by}님이 ${old.updated_at}에 먼저 수정했습니다.`);
    db.audit(c.user.name, 'update', 'customers', old.id, old);
    const s = stamp(c.user); db.update('customers', old.id, { ...custData(c.body), ...s });
    return { id: old.id, code: old.code, ...s };
  }));
  on('DELETE', '/api/customers/:id', c => {
    const old = db.get('customers', c.p.id); need(old, '고객을 찾을 수 없습니다.', 404);
    db.audit(c.user.name, 'delete', 'customers', old.id, null); db.update('customers', old.id, { deleted_at: now(), deleted_by: c.user.name }); return { ok: true };
  });
  on('POST', '/api/customers/:id/restore', c => { db.update('customers', c.p.id, { deleted_at: '', deleted_by: '' }); db.audit(c.user.name, 'restore', 'customers', c.p.id, null); return { ok: true }; });
  on('POST', '/api/customers-bulk', c => {
    const allow = ['class_a', 'class_b', 'class_c', 'manager', 'status', 'stop_date', 'delivery_due', 'first_delivery', 'dept'];
    const set = pick(c.body.set, allow); need(Object.keys(set).length, '바꿀 항목이 없습니다.'); need(c.body.ids?.length, '선택한 고객이 없습니다.');
    db.tx(() => { for (const id of c.body.ids) { db.audit(c.user.name, 'bulk', 'customers', id, pick(db.get('customers', id), Object.keys(set))); db.update('customers', id, { ...set, ...stamp(c.user) }); } });
    return { count: c.body.ids.length };
  });

  // ── 고객 하위자료 (명함·제품·유지보수·방문일지·견적·이력) ──
  const child = t => { need(CHILD.includes(t), '알 수 없는 자료입니다.', 404); return t; };
  on('GET', '/api/rows/:t', c => c.query.customer_id ? db.list(child(c.p.t), 'customer_id=? ORDER BY id', c.query.customer_id)
    : db.all(`SELECT x.*, cu.name customer_name, cu.code customer_code FROM ${child(c.p.t)} x JOIN customers cu ON cu.id=x.customer_id WHERE cu.deleted_at='' ORDER BY x.id DESC LIMIT 20000`).map(r => db.dec(c.p.t, r)));
  const saveRow = (t, b, u) => {
    const data = pick(b, bizCols(t));
    if (b.id) {
      const old = db.get(t, b.id); need(old, '다른 사용자가 이미 삭제한 자료입니다.', 404);
      db.audit(u.name, 'update', t, old.id, old); db.update(t, old.id, { ...data, ...stamp(u) }); return old.id;
    }
    need(db.one('SELECT id FROM customers WHERE id=?', data.customer_id), '고객을 먼저 저장하세요.');
    if (t === 'quotes' && !data.no) data.no = nextQuoteNo(data.quote_date);
    return db.insert(t, { ...data, ...stamp(u, true) });
  };
  const nextQuoteNo = d => { const pre = (d || today()).slice(2).replace(/-/g, '') + '-'; const l = db.one('SELECT no FROM quotes WHERE no LIKE ? ORDER BY no DESC LIMIT 1', pre + '%')?.no; return pre + String((l ? +l.slice(7) || 0 : 0) + 1).padStart(3, '0'); };
  const delRow = (t, id, u) => { const old = db.get(t, id); if (!old) return; db.audit(u.name, 'delete', t, old.id, old); db.run(`DELETE FROM ${t} WHERE id=?`, old.id); };
  on('POST', '/api/rows/:t', c => ({ id: db.tx(() => saveRow(child(c.p.t), { ...c.body, id: undefined }, c.user)) }));
  on('PUT', '/api/rows/:t/:id', c => ({ id: db.tx(() => saveRow(child(c.p.t), { ...c.body, id: +c.p.id }, c.user)) }));
  on('DELETE', '/api/rows/:t/:id', c => { db.tx(() => delRow(child(c.p.t), +c.p.id, c.user)); return { ok: true }; });
  on('POST', '/api/rows-bulk', c => db.tx(() => {
    for (const [t, v] of Object.entries(c.body.tables)) { child(t); for (const id of v.deleted || []) delRow(t, id, c.user); for (const r of v.rows || []) saveRow(t, { ...r, customer_id: c.body.customer_id }, c.user); }
    return Object.fromEntries(Object.keys(c.body.tables).map(t => [t, db.list(t, 'customer_id=? ORDER BY id', c.body.customer_id)]));
  }));

  // ── 접수 ─────────────────────────────────────────────
  const RF = {
    거래처명: ['r.customer_name'], 전화번호: ['#r.tel'], 업체담당자: ['r.contact'], 접수자: ['r.receiver'], 처리자: ['r.handler'], 접수일자: ['r.received_at'],
    접수내용: ['r.content'], 처리내용: ['r.answer'], 상태: ['r.call_status'], '거래처명+처리내용': ['r.customer_name', 'r.answer'], '접수내용+처리내용': ['r.content', 'r.answer'],
  };
  on('GET', '/api/receipts', c => {
    const p = c.query, w = ["r.deleted_at=''"], a = [];
    if (p.customer_id) { w.push('r.customer_id=?'); a.push(p.customer_id); }
    if (p.state && p.state !== '전체') { w.push('r.state=?'); a.push(p.state); }
    if (p.kind) { w.push('r.kind=?'); a.push(p.kind); }
    if (p.call === '부서콜') { w.push('(r.receiver IN (SELECT name FROM users WHERE dept=?) OR r.handler IN (SELECT name FROM users WHERE dept=?))'); a.push(c.user.dept, c.user.dept); }
    if (p.call === '사원콜') { w.push('(r.receiver=? OR r.handler=?)'); a.push(c.user.name, c.user.name); }
    if (p.cs === '부재중콜') w.push("r.call_status='부재중'");
    if (p.cs === '부재중제외') w.push("r.call_status<>'부재중'");
    if (p.cs === '통화완료제외') w.push("r.call_status<>'통화완료'");
    for (const i of [1, 2]) {
      const v = String(p[`q${i}`] || '').trim(); if (!v) continue;
      w.push('(' + (RF[p[`f${i}`]] || RF.거래처명).map(k => { if (k[0] === '#') { a.push(`%${v.replace(/[-\s]/g, '')}%`); return `replace(${k.slice(1)},'-','') LIKE ?`; } a.push(`%${v.replace(/[\\%_]/g, m => '\\' + m)}%`); return `${k} LIKE ? ESCAPE '\\'`; }).join(' OR ') + ')');
    }
    if (p.from) { w.push('r.received_at>=?'); a.push(p.from); } if (p.to) { w.push('r.received_at<=?'); a.push(p.to + ' 99'); }
    const limit = Math.min(Math.max(+p.limit || 500, 1), 50000);
    return {
      total: db.one(`SELECT count(*) n FROM receipts r WHERE ${w.join(' AND ')}`, ...a).n, cti: ctiLast,
      rows: db.all(`SELECT r.*, EXISTS(SELECT 1 FROM files f WHERE f.owner_type='receipts' AND f.owner_id=r.id) has_file FROM receipts r WHERE ${w.join(' AND ')} ORDER BY r.received_at DESC, r.id DESC LIMIT ?`, ...a, limit),
    };
  });
  on('GET', '/api/receipts/:id', c => {
    const r = db.get('receipts', c.p.id); need(r, '접수를 찾을 수 없습니다.', 404);
    db.insert('receipt_views', { receipt_id: r.id, user: c.user.name, viewed_at: now() });
    r.views = db.all('SELECT v.viewed_at, v.user, CASE WHEN v.user=? THEN 1 ELSE 0 END done FROM receipt_views v WHERE v.receipt_id=? ORDER BY v.id DESC LIMIT 200', r.state === '미처리' ? '' : r.handler, r.id);
    return r;
  });
  const recv = (b, u, old) => {
    const o = pick(b, ['customer_id', 'customer_name', 'tel', 'call_status', 'contact', 'module', 'detail', 'content', 'receiver', 'handler', 'answer', 'result', 'kind', 'state', 'line', 'tosp']);
    if (o.state !== undefined) need(STATES.includes(o.state), '상태 값이 올바르지 않습니다.');
    if (o.state === '처리' && old?.state !== '처리') { o.handled_at = now(); if (!(o.handler ?? old?.handler)) o.handler = u.name; }
    return o;
  };
  on('POST', '/api/receipts', c => {
    const id = db.insert('receipts', { received_at: now(), state: '미처리', kind: '최초접수', receiver: c.user.name, line: c.user.phone, call_status: '', deleted_at: '', ...recv(c.body, c.user), ...stamp(c.user, true) });
    broadcast('receipts', { id }); return { id };
  });
  on('PUT', '/api/receipts/:id', c => {
    const old = db.get('receipts', c.p.id); need(old && !old.deleted_at, '접수를 찾을 수 없습니다.', 404);
    if (c.body.updated_at !== undefined && !c.body.force && c.body.updated_at !== old.updated_at) throw new Err(409, `${old.updated_by}님이 ${old.updated_at}에 먼저 수정했습니다.`);
    db.audit(c.user.name, 'update', 'receipts', old.id, old); const s = stamp(c.user);
    db.update('receipts', old.id, { ...recv(c.body, c.user, old), ...s }); broadcast('receipts', { id: old.id }); return { id: old.id, ...s };
  });
  on('POST', '/api/receipts-state', c => {
    need(STATES.includes(c.body.state), '상태 값이 올바르지 않습니다.');
    db.tx(() => { for (const id of c.body.ids || []) { const old = db.get('receipts', id); if (!old) continue; db.audit(c.user.name, 'state', 'receipts', id, { state: old.state }); db.update('receipts', id, { ...recv({ state: c.body.state }, c.user, old), ...stamp(c.user) }); } });
    broadcast('receipts', {}); return { ok: true };
  });
  on('DELETE', '/api/receipts/:id', c => { db.update('receipts', c.p.id, { deleted_at: now(), deleted_by: c.user.name }); db.audit(c.user.name, 'delete', 'receipts', c.p.id, null); broadcast('receipts', {}); return { ok: true }; });
  on('POST', '/api/work-orders', c => {
    need(c.body.ids?.length && c.body.handler, '고객과 담당사원을 선택하세요.');
    db.tx(() => { for (const id of c.body.ids) { const cu = db.get('customers', id); if (cu) db.insert('receipts', { received_at: now(), state: '미처리', kind: '타부서전환', customer_id: id, customer_name: cu.name, tel: cu.tel, contact: cu.contact, content: c.body.content, receiver: c.user.name, handler: c.body.handler, call_status: '', deleted_at: '', ...stamp(c.user, true) }); } });
    broadcast('receipts', {}); return { count: c.body.ids.length };
  });
  on('GET', '/api/faqs', () => db.list('faqs', '1=1 ORDER BY id DESC'));
  on('POST', '/api/faqs', c => { need(c.body.question, '질문을 입력하세요.'); return { id: db.insert('faqs', { ...pick(c.body, ['question', 'answer']), ...stamp(c.user, true) }) }; });
  on('PUT', '/api/faqs/:id', c => { db.update('faqs', c.p.id, { ...pick(c.body, ['question', 'answer']), ...stamp(c.user) }); return { ok: true }; });
  on('DELETE', '/api/faqs/:id', c => { db.run('DELETE FROM faqs WHERE id=?', c.p.id); return { ok: true }; });

  // ── 첨부파일 ─────────────────────────────────────────
  const OWNERS = ['customers', 'receipts', 'histories', 'visits', 'quotes'];
  on('GET', '/api/files', c => db.all('SELECT id,name,size,created_at,created_by FROM files WHERE owner_type=? AND owner_id=? ORDER BY id', c.query.owner_type, c.query.owner_id));
  on('POST', '/api/files', async c => {
    need(OWNERS.includes(c.query.owner_type) && +c.query.owner_id, '첨부할 자료를 먼저 저장하세요.');
    const name = path.basename(String(c.query.name || '첨부파일').replace(/[\\/]/g, '/')).slice(0, 200);
    const rel = crypto.randomUUID(); const buf = await readBody(c.req, MAX_FILE);
    fs.writeFileSync(path.join(db.dir, 'uploads', rel), buf);
    return { id: db.insert('files', { owner_type: c.query.owner_type, owner_id: +c.query.owner_id, name, size: buf.length, path: rel, created_at: now(), created_by: c.user.name }) };
  }, { rawBody: true });
  on('GET', '/api/files/:id', c => {
    const f = db.one('SELECT * FROM files WHERE id=?', c.p.id); need(f, '파일이 없습니다.', 404);
    const p = path.join(db.dir, 'uploads', f.path); need(fs.existsSync(p), '파일이 없습니다.', 404);
    c.res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(p).size, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
    fs.createReadStream(p).pipe(c.res); return undefined;
  });
  on('DELETE', '/api/files/:id', c => { const f = db.one('SELECT * FROM files WHERE id=?', c.p.id); if (f) { db.audit(c.user.name, 'delete', 'files', f.id, f); db.run('DELETE FROM files WHERE id=?', f.id); } return { ok: true }; });

  // ── 시스템관리 ───────────────────────────────────────
  on('POST', '/api/import/bundle', c => { const r = importBundle(db, c.body, c.user); broadcast('receipts', {}); return r; }, admin);
  on('POST', '/api/import/:kind', c => { need(['customers', 'receipts', 'contacts'].includes(c.p.kind), '알 수 없는 종류입니다.'); need(Array.isArray(c.body.rows), '불러올 자료가 없습니다.'); const r = importRows(db, c.p.kind, c.body.rows, c.user); broadcast('receipts', {}); return r; }, admin);
  on('POST', '/api/users', c => {
    const b = c.body; need(b.login_id && b.name, '아이디와 이름을 입력하세요.'); const data = pick(b, ['login_id', 'name', 'dept', 'code', 'phone', 'ext', 'mobile', 'fax', 'email', 'role', 'active']);
    need(!db.one('SELECT id FROM users WHERE login_id=? AND id<>?', b.login_id, b.id || 0), '이미 쓰고 있는 아이디입니다.');
    if (b.password) { need(String(b.password).length >= 8, '비밀번호는 8자 이상이어야 합니다.'); data.pw_hash = hashPw(b.password); }
    if (b.id) {
      const last = db.one("SELECT count(*) n FROM users WHERE role='admin' AND active=1 AND id<>?", b.id).n === 0;
      need(!last || (data.role === 'admin' && +data.active === 1), '관리자가 한 명은 있어야 합니다.');
      db.update('users', b.id, data); if (b.password || !+data.active) auth.dropUser(b.id); return { id: b.id };
    }
    need(b.password || !+data.active, '비밀번호를 입력하세요.'); return { id: db.insert('users', data) };
  }, admin);
  on('POST', '/api/codes', c => db.tx(() => {
    const { grp, rows } = c.body; need(grp && Array.isArray(rows), '잘못된 요청입니다.');
    db.run("DELETE FROM codes WHERE grp=? AND parent=''", grp); rows.filter(r => r.name).forEach(r => db.addCode(grp, String(r.name).trim(), '', String(r.code || '').trim())); return { ok: true };
  }), admin);
  on('GET', '/api/settings', () => ({ ...Object.fromEntries(ADMIN_SETTINGS.map(k => [k, db.setting(k)])), ctiToken: db.setting('ctiToken'), defaultBackupDir: path.join(db.dir, 'backup') }), admin);
  on('PUT', '/api/settings', c => {
    for (const k of ADMIN_SETTINGS) if (c.body[k] !== undefined) {
      const v = String(c.body[k]).trim();
      if (/^(cti|sms|asManual|remote)/.test(k) && v) need(/^(https?|tel|callto|sip|sms):/i.test(v), '주소는 http:, https:, tel:, callto:, sip:, sms: 로 시작해야 합니다.');
      if (k === 'backupDir' && v) { try { fs.mkdirSync(v, { recursive: true }); fs.accessSync(v, fs.constants.W_OK); } catch { throw new Err(400, '백업 폴더에 쓸 수 없습니다: ' + v); } }
      db.setSetting(k, v);
    }
    if (c.body.newCtiToken) db.setSetting('ctiToken', newToken());
    return { ok: true };
  }, admin);
  on('POST', '/api/backup', () => runBackup(db, true), admin);
  on('GET', '/api/backup/download', c => {
    const tmp = path.join(db.dir, `dl-${crypto.randomUUID()}.sqlite`); db.backup(tmp);
    c.res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(tmp).size, 'Content-Disposition': `attachment; filename="tm-backup-${today()}.sqlite"` });
    const s = fs.createReadStream(tmp); s.pipe(c.res); c.res.on('close', () => fs.rm(tmp, () => {})); return undefined;
  }, admin);

  // ── 실시간 알림 + 전화 수신(CID) 연동 ─────────────────
  on('GET', '/api/events', c => {
    c.res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    c.res.write('retry: 5000\n\n'); const cl = { res: c.res }; clients.add(cl);
    const t = setInterval(() => c.res.write(': ping\n\n'), 25e3); c.res.on('close', () => { clearInterval(t); clients.delete(cl); }); return undefined;
  });
  const cti = c => {
    const p = { ...c.query, ...(c.body || {}) }; const tok = db.setting('ctiToken');
    need(tok && p.token && p.token.length === tok.length && crypto.timingSafeEqual(Buffer.from(p.token), Buffer.from(tok)), '인증키가 맞지 않습니다.', 401);
    ctiLast = Date.now(); const ev = String(p.event || 'ring'); if (ev === 'ping') return { ok: true };
    const digits = String(p.from || '').replace(/\D/g, ''), line = String(p.to || '');
    const find = p.call_id ? db.one('SELECT * FROM receipts WHERE call_id=? ORDER BY id DESC LIMIT 1', String(p.call_id)) : db.one("SELECT * FROM receipts WHERE replace(tel,'-','')=? AND received_at>=? ORDER BY id DESC LIMIT 1", digits, now(new Date(Date.now() - 2 * 3600e3)));
    const who = line && db.one("SELECT name FROM users WHERE active=1 AND (replace(phone,'-','')=? OR ext=?)", line.replace(/\D/g, ''), line)?.name;
    if (ev === 'ring') {
      need(digits, '발신번호(from)가 없습니다.');
      const cu = db.one("SELECT c.id,c.name,c.contact FROM customers c LEFT JOIN contacts k ON k.customer_id=c.id WHERE c.deleted_at='' AND (replace(c.tel,'-','')=?1 OR replace(c.mobile,'-','')=?1 OR replace(k.tel,'-','')=?1 OR replace(k.mobile,'-','')=?1) LIMIT 1", digits);
      const k = cu && db.one("SELECT name FROM contacts WHERE customer_id=? AND (replace(tel,'-','')=? OR replace(mobile,'-','')=?)", cu.id, digits, digits);
      const r = { received_at: now(), tel: fmtTel(digits), customer_id: cu?.id, customer_name: cu?.name || '등록되지 않은고객', contact: k?.name || cu?.contact || '', call_status: '부재중', state: '미처리', kind: '최초접수', receiver: who || '', line, call_id: String(p.call_id || ''), deleted_at: '', created_at: now(), created_by: 'CID', updated_at: now(), updated_by: 'CID' };
      r.id = db.insert('receipts', r); broadcast('ring', { ...r, to: line, user: who || '' }); broadcast('receipts', { id: r.id }); return { id: r.id };
    }
    need(find, '해당 통화를 찾을 수 없습니다.', 404);
    if (ev === 'answer') { db.update('receipts', find.id, { call_status: '통화완료', ...(who ? { receiver: who } : {}), updated_at: now(), updated_by: 'CID' }); broadcast('answer', { id: find.id, user: who || '' }); }
    broadcast('receipts', { id: find.id }); return { id: find.id };
  };
  on('GET', '/api/cti/event', cti, { open: true }); on('POST', '/api/cti/event', cti, { open: true });

  // ── HTTP ─────────────────────────────────────────────
  const send = (c, status, obj) => {
    let buf = Buffer.from(JSON.stringify(obj)); const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (buf.length > 2048 && /gzip/.test(c.req.headers['accept-encoding'] || '')) { buf = zlib.gzipSync(buf, { level: 4 }); head['Content-Encoding'] = 'gzip'; }
    c.res.writeHead(status, { ...head, 'Content-Length': buf.length }); c.res.end(buf);
  };
  const server = http.createServer(async (req, res) => {
    const c = { req, res };
    try {
      const url = new URL(req.url, 'http://x');
      res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      if (url.pathname === '/postcode.html') { // 카카오 우편번호 서비스만 이 페이지 안에서 허용
        const k = 'https://*.kakaocdn.net https://*.kakao.com https://*.daumcdn.net https://*.daum.net';
        res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Content-Security-Policy', `default-src ${k}; script-src 'self' ${k} 'unsafe-inline' 'unsafe-eval'; style-src ${k} 'unsafe-inline'; img-src ${k} data:; frame-ancestors 'self'`);
      }
      if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
      c.query = Object.fromEntries(url.searchParams); c.ip = req.socket.remoteAddress || '';
      c.local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(c.ip) && !req.headers['x-forwarded-for'];
      c.token = /(?:^|;\s*)tm_session=([^;]+)/.exec(req.headers.cookie || '')?.[1]; c.user = auth.user(c.token);
      const r = routes.find(r => r.method === req.method && (c.m = r.re.exec(url.pathname))); need(r, '없는 주소입니다.', 404);
      c.p = c.m.groups || {};
      need(r.open || c.user, '로그인이 필요합니다.', 401); need(!r.admin || c.user.role === 'admin', '관리자만 할 수 있습니다.', 403);
      if (req.method !== 'GET' && !url.pathname.startsWith('/api/cti/')) {
        const o = req.headers.origin; need(!o || new URL(o).host === req.headers.host, '허용되지 않은 요청입니다.', 403);
        if (!r.rawBody) need(/^application\/json/.test(req.headers['content-type'] || '') || req.method === 'DELETE', 'JSON 요청이 필요합니다.', 415);
      }
      if (req.method !== 'GET' && !r.rawBody) { const b = await readBody(req, MAX_JSON); try { c.body = b.length ? JSON.parse(b.toString('utf8')) : {}; } catch { throw new Err(400, 'JSON 형식이 잘못되었습니다.'); } need(c.body && typeof c.body === 'object', '잘못된 요청입니다.'); }
      const out = await r.fn(c); if (out !== undefined) send(c, 200, out);
    } catch (e) {
      if (!e.status) console.error(now(), req.method, req.url, e);
      if (!res.headersSent) send(c, e.status || 500, { error: e.status ? e.message : '서버 오류가 발생했습니다.' }); else res.end();
    }
  });
  server.on('close', () => { for (const cl of clients) cl.res.end(); });
  return server;
}

const fmtTel = d => d.startsWith('02') ? d.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3') : d.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
function readBody(req, max) {
  return new Promise((ok, no) => {
    const a = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > max) { no(new Err(413, '파일이 너무 큽니다.')); req.destroy(); } else a.push(d); });
    req.on('end', () => ok(Buffer.concat(a))); req.on('error', no);
  });
}
function serveStatic(req, res, p) {
  let f; try { f = path.normalize(path.join(PUBLIC, decodeURIComponent(p === '/' ? '/index.html' : p))); } catch { res.writeHead(400); return res.end(); }
  if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('Not found'); }
  const st = fs.statSync(f), tag = `"${st.size}-${Math.round(st.mtimeMs)}"`;
  if (req.headers['if-none-match'] === tag) { res.writeHead(304); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Content-Length': st.size, ETag: tag, 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
}

// 하루 한 번 자동 백업 (DB 전체 + 새 첨부파일)
export function runBackup(db, force) {
  const dir = db.setting('backupDir') || path.join(db.dir, 'backup'); fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
  const file = path.join(dir, `tm-${today()}${force ? '-' + now().slice(11).replace(/:/g, '') : ''}.sqlite`);
  if (fs.existsSync(file)) return { file, skipped: true };
  db.backup(file);
  for (const f of fs.readdirSync(path.join(db.dir, 'uploads'))) { const to = path.join(dir, 'uploads', f); if (!fs.existsSync(to)) fs.copyFileSync(path.join(db.dir, 'uploads', f), to); }
  const keep = Math.max(+db.setting('backupKeep') || 30, 3); const all = fs.readdirSync(dir).filter(f => /^tm-\d{4}-\d\d-\d\d(-\d{6})?\.sqlite$/.test(f)).sort();
  for (const f of all.slice(0, -keep)) fs.rmSync(path.join(dir, f));
  return { file };
}
