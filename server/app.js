import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { TABLES } from './schema.js';
import { isId } from './db.js';
import { now, today } from './time.js';
import { makeAuth, hashPw, checkPw, newToken, goodPw, same, PW_RULE } from './auth.js';
import { runBackup } from './backup.js';
import { listCustomers, nextCode, importRows, importBundle, ITEMS } from './customers.js';

const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png' };
const MAX_JSON = 20 * 1024 * 1024, MAX_FILE = 50 * 1024 * 1024;
class Err extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const need = (c, msg, s = 400) => { if (!c) throw new Err(s, msg); };

const CHILD = Object.entries(TABLES).filter(([, d]) => d.child).map(([k]) => k);
const CUSTOMER_FIXED = ['id', 'code', 'created_at', 'created_by', 'updated_at', 'updated_by', 'deleted_at', 'deleted_by'];
const USER_COLS = 'id,login_id,name,dept,code,phone,ext,mobile,fax,email,role,active';
const PUBLIC_SETTINGS = ['companyName', 'asManualUrl', 'remoteUrl', 'ctiDial', 'ctiAnswer', 'ctiPickup', 'ctiTransfer', 'ctiForward', 'ctiRest', 'smsUrl', 'refreshSec'];
const ADMIN_SETTINGS = [...PUBLIC_SETTINGS, 'backupKeep'];
const STATES = ['미처리', '처리', '보류', '세무', '블루', '알파', '구매', '단종'];
const pick = (o, cols) => Object.fromEntries(cols.filter(c => o?.[c] !== undefined).map(c => [c, o[c]]));
const bizCols = name => Object.keys(TABLES[name].cols).filter(c => !/^(created|updated)_(at|by)$/.test(c));

export function makeApp(db, { storage, hosted = false, setupCode = '' } = {}) {
  const auth = makeAuth(db);
  const emit = (type, data = {}) => db.insert('events', { at: now(), type, data: JSON.stringify(data) }); // 실시간 알림. 각 화면이 /api/poll 로 가져갑니다
  const routes = [];
  const on = (method, pattern, fn, opt = {}) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, ...opt });
  const admin = { admin: true };
  const stamp = (u, isNew) => ({ updated_at: now(), updated_by: u.name, ...(isNew ? { created_at: now(), created_by: u.name } : {}) });
  const pwOk = pw => need(goodPw(pw), PW_RULE);

  // ── 로그인 ───────────────────────────────────────────
  const hasUsers = async () => !!(await db.one('SELECT 1 x FROM users LIMIT 1'));
  const cookie = (c, token) => c.res.setHeader('Set-Cookie', `tm_session=${token}; Path=/; HttpOnly; SameSite=Strict${hosted ? '; Secure' : ''}${token ? '' : '; Max-Age=0'}`);
  const setupCheck = async () => { // 처음 설정 화면에 보여 줄 연결 상태
    const list = [{ name: '데이터베이스', ok: true, msg: /pooler/.test(db.driver.info.host) && !/ap-northeast-2/.test(db.driver.info.host) ? '연결됨 (서울이 아닌 지역이라 느릴 수 있습니다)' : '연결됨' }];
    try { await storage.check(); list.push({ name: '파일 보관함', ok: true, msg: '연결됨' }); } catch (e) { console.error('보관함 확인 실패:', e.message); list.push({ name: '파일 보관함', ok: false, msg: 'SUPABASE_SECRET_KEY 값이 이 프로젝트의 Secret key가 맞는지 확인하세요. (' + e.message.slice(0, 120) + ')' }); }
    list.push(setupCode.length >= 8 ? { name: '설치 코드', ok: true, msg: '준비됨' } : { name: '설치 코드', ok: false, msg: 'Vercel 환경변수 SETUP_CODE에 8자 이상의 값을 넣고 다시 배포하세요.' });
    return list;
  };
  on('GET', '/api/state', async c => {
    const setup = !c.user && !(await hasUsers());
    return { setup, hosted, local: c.local, checks: setup && hosted ? await setupCheck() : undefined, user: c.user ? pick(c.user, USER_COLS.split(',')) : null, companyName: await db.setting('companyName') };
  }, { open: true });
  on('POST', '/api/setup', async c => {
    need(!(await hasUsers()), '이미 초기 설정이 끝났습니다.', 409);
    const b = c.body;
    if (hosted) {
      const keys = [[`s:${c.ip}`, 10], ['s:all', 50]]; need(!(await auth.blocked(keys)), '설치 코드를 여러 번 틀렸습니다. 10분 뒤에 다시 시도하세요.', 429);
      if (setupCode.length < 8 || !same(String(b.code || '').trim(), setupCode)) { await auth.fail(keys); throw new Err(403, '설치 코드가 맞지 않습니다. Vercel 환경변수 SETUP_CODE에 넣은 값을 입력하세요.'); }
    } else need(c.local, '초기 설정은 서버로 쓰는 PC에서만 할 수 있습니다.', 403);
    need(b.login_id && b.name, '아이디와 이름을 입력하세요.'); pwOk(b.password); const pw_hash = await hashPw(b.password);
    const id = await db.tx(async () => {
      await db.lock(); need(!(await hasUsers()), '이미 초기 설정이 끝났습니다.', 409);
      await db.setSetting('companyName', b.companyName || ''); await db.setSetting('ctiToken', newToken());
      return db.insert('users', { ...pick(b, ['login_id', 'name', 'dept', 'phone', 'ext', 'email', 'mobile']), role: 'admin', active: 1, pw_hash });
    });
    cookie(c, await auth.create(id)); return { ok: true };
  }, { open: true });
  on('POST', '/api/login', async c => {
    const id = String(c.body.login_id || '').slice(0, 100), mine = `u:${c.ip}|${id}`, keys = [[mine, 5], [`i:${c.ip}`, 40], [`n:${id}`, 60]];
    need(!(await auth.blocked(keys)), '로그인을 여러 번 실패했습니다. 10분 뒤에 다시 시도하세요.', 429);
    const u = await db.one('SELECT * FROM users WHERE login_id=? AND active=1', id);
    if (!(await checkPw(c.body.password || '', u?.pw_hash))) { await auth.fail(keys); throw new Err(401, '아이디 또는 비밀번호가 맞지 않습니다.'); }
    await auth.ok(mine); cookie(c, await auth.create(u.id)); return { ok: true };
  }, { open: true });
  on('POST', '/api/logout', async c => { await auth.drop(c.token); cookie(c, ''); return { ok: true }; });
  on('POST', '/api/password', async c => {
    const keys = [[`p:${c.user.id}`, 10]]; need(!(await auth.blocked(keys)), '비밀번호를 여러 번 틀렸습니다. 10분 뒤에 다시 시도하세요.', 429);
    if (!(await checkPw(c.body.old || '', c.user.pw_hash))) { await auth.fail(keys); throw new Err(400, '현재 비밀번호가 맞지 않습니다.'); }
    pwOk(c.body.password); await db.update('users', c.user.id, { pw_hash: await hashPw(c.body.password) }); await auth.dropUser(c.user.id, c.token); return { ok: true };
  });

  // ── 공통 정보 ─────────────────────────────────────────
  on('GET', '/api/boot', async c => {
    const [users, codes, set, modules] = await Promise.all([
      db.all(`SELECT ${USER_COLS} FROM users ORDER BY name,id`), db.all('SELECT * FROM codes ORDER BY grp,parent,sort,id'), db.settings([...PUBLIC_SETTINGS, 'ctiLast']),
      db.all(`SELECT DISTINCT i.value->>'product' product, i.value->>'module' module FROM product_orders o, ${ITEMS}`),
    ]);
    const { ctiLast, ...settings } = set; return { me: pick(c.user, USER_COLS.split(',')), users, codes, settings, cti: +ctiLast || 0, today: today(), modules };
  });
  on('GET', '/api/memo', async c => ({ body: (await db.one('SELECT body FROM memos WHERE user_id=?', c.user.id))?.body || '' }));
  on('PUT', '/api/memo', async c => {
    const m = await db.one('SELECT id FROM memos WHERE user_id=?', c.user.id);
    if (m) await db.update('memos', m.id, { body: c.body.body, updated_at: now() }); else await db.insert('memos', { user_id: c.user.id, body: c.body.body, updated_at: now() });
    return { ok: true };
  });

  // ── 고객 ─────────────────────────────────────────────
  on('GET', '/api/customers', async c => listCustomers(db, c.query));
  on('GET', '/api/customers/:id', async c => {
    const cu = await db.get('customers', c.p.id); need(cu, '고객을 찾을 수 없습니다.', 404);
    const out = { ...cu, children: {} };
    const [rows, files, parent, subs] = await Promise.all([
      Promise.all(CHILD.map(t => db.list(t, 'customer_id=? ORDER BY id', cu.id))),
      db.all("SELECT DISTINCT owner_type,owner_id FROM files WHERE (owner_type='histories' AND owner_id IN (SELECT id FROM histories WHERE customer_id=?)) OR (owner_type='visits' AND owner_id IN (SELECT id FROM visits WHERE customer_id=?))", cu.id, cu.id),
      db.one('SELECT code,name FROM customers WHERE code=?', cu.parent_code || cu.code),
      db.all("SELECT code,name,short_name,tel,contact,addr FROM customers WHERE parent_code=? AND code<>? AND deleted_at='' ORDER BY code", cu.code, cu.code),
    ]);
    CHILD.forEach((t, i) => { out.children[t] = rows[i]; }); const has = new Set(files.map(f => `${f.owner_type}|${f.owner_id}`));
    for (const t of ['histories', 'visits']) for (const r of out.children[t]) r.has_file = has.has(`${t}|${r.id}`);
    out.children.histories = out.children.histories.filter(h => h.scope === '사원' ? h.writer === c.user.name : h.scope === '부서' ? h.dept === c.user.dept || h.writer === c.user.name : true);
    out.parent = parent || null; out.subs = subs;
    return out;
  });
  on('GET', '/api/customer-find', async c => {
    const q = String(c.query.q || '').trim(); if (!q) return [];
    const d = q.replace(/\D/g, ''); const like = `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`;
    const tel = d.length >= 3 && /^[\d\s-]+$/.test(q) ? `%${d}%` : '없음';
    return await db.all(`SELECT DISTINCT c.id,c.code,c.name,c.tel,c.mobile,c.contact,c.biz_no,c.addr FROM customers c LEFT JOIN contacts k ON k.customer_id=c.id
      WHERE c.deleted_at='' AND (c.name LIKE ? ESCAPE '\\' OR c.short_name LIKE ? ESCAPE '\\' OR c.code LIKE ? ESCAPE '\\' OR c.contact LIKE ? ESCAPE '\\' OR k.name LIKE ? ESCAPE '\\'
      OR replace(c.tel,'-','') LIKE ? OR replace(c.mobile,'-','') LIKE ? OR replace(c.biz_no,'-','') LIKE ? OR replace(k.tel,'-','') LIKE ? OR replace(k.mobile,'-','') LIKE ?) ORDER BY c.name,c.id LIMIT 300`, like, like, like, like, like, tel, tel, tel, tel, tel);
  });
  const custData = b => { const o = pick(b, bizCols('customers').filter(k => !CUSTOMER_FIXED.includes(k))); need(o.name === undefined || String(o.name).trim(), '정식상호를 입력하세요.'); return o; };
  on('POST', '/api/customers', async c => await db.tx(async () => {
    need(String(c.body.name || '').trim(), '정식상호를 입력하세요.');
    await db.lock(); const code = await nextCode(db, c.body.reg_date || today());
    const id = await db.insert('customers', { parent_code: code, ...custData(c.body), code, deleted_at: '', ...stamp(c.user, true) });
    return { id, code };
  }));
  on('PUT', '/api/customers/:id', async c => await db.tx(async () => {
    const old = await db.get('customers', c.p.id, true); need(old && !old.deleted_at, '고객을 찾을 수 없습니다.', 404);
    if (c.body.updated_at !== undefined && !c.body.force && c.body.updated_at !== old.updated_at) throw new Err(409, `${old.updated_by}님이 ${old.updated_at}에 먼저 수정했습니다.`);
    await db.audit(c.user.name, 'update', 'customers', old.id, old);
    const s = stamp(c.user); await db.update('customers', old.id, { ...custData(c.body), ...s });
    return { id: old.id, code: old.code, ...s };
  }));
  on('DELETE', '/api/customers/:id', async c => {
    const old = await db.get('customers', c.p.id); need(old, '고객을 찾을 수 없습니다.', 404);
    await db.audit(c.user.name, 'delete', 'customers', old.id, null); await db.update('customers', old.id, { deleted_at: now(), deleted_by: c.user.name }); return { ok: true };
  });
  on('POST', '/api/customers/:id/restore', async c => { await db.update('customers', c.p.id, { deleted_at: '', deleted_by: '' }); await db.audit(c.user.name, 'restore', 'customers', c.p.id, null); return { ok: true }; });
  on('POST', '/api/customers-bulk', async c => {
    const allow = ['class_a', 'class_b', 'class_c', 'manager', 'status', 'stop_date', 'delivery_due', 'first_delivery', 'dept'];
    const set = pick(c.body.set, allow); need(Object.keys(set).length, '바꿀 항목이 없습니다.'); need(c.body.ids?.length, '선택한 고객이 없습니다.');
    await db.tx(async () => { for (const id of c.body.ids) { await db.audit(c.user.name, 'bulk', 'customers', id, pick(await db.get('customers', id), Object.keys(set))); await db.update('customers', id, { ...set, ...stamp(c.user) }); } });
    return { count: c.body.ids.length };
  });

  // ── 고객 하위자료 (명함·제품·유지보수·방문일지·견적·이력) ──
  const child = t => { need(CHILD.includes(t), '알 수 없는 자료입니다.', 404); return t; };
  on('GET', '/api/rows/:t', async c => c.query.customer_id ? db.list(child(c.p.t), 'customer_id=? ORDER BY id', c.query.customer_id)
    : (await db.all(`SELECT x.*, cu.name customer_name, cu.code customer_code FROM ${child(c.p.t)} x JOIN customers cu ON cu.id=x.customer_id WHERE cu.deleted_at='' ORDER BY x.id DESC LIMIT 20000`)).map(r => db.dec(c.p.t, r)));
  const saveRow = async (t, b, u) => {
    const data = pick(b, bizCols(t));
    if (b.id) {
      const old = await db.get(t, b.id); need(old, '다른 사용자가 이미 삭제한 자료입니다.', 404);
      await db.audit(u.name, 'update', t, old.id, old); await db.update(t, old.id, { ...data, ...stamp(u) }); return old.id;
    }
    need(await db.one('SELECT id FROM customers WHERE id=?', data.customer_id), '고객을 먼저 저장하세요.');
    if (t === 'quotes' && !data.no) { await db.lock(); data.no = await nextQuoteNo(data.quote_date); }
    return await db.insert(t, { ...data, ...stamp(u, true) });
  };
  const nextQuoteNo = async d => { const pre = (d || today()).slice(2).replace(/-/g, '') + '-'; const l = (await db.one('SELECT no FROM quotes WHERE no LIKE ? ORDER BY no DESC LIMIT 1', pre + '%'))?.no; return pre + String((l ? +l.slice(7) || 0 : 0) + 1).padStart(3, '0'); };
  const delRow = async (t, id, u) => { const old = await db.get(t, id); if (!old) return; await db.audit(u.name, 'delete', t, old.id, old); await db.run(`DELETE FROM ${t} WHERE id=?`, old.id); };
  on('POST', '/api/rows/:t', async c => ({ id: await db.tx(() => saveRow(child(c.p.t), { ...c.body, id: undefined }, c.user)) }));
  on('PUT', '/api/rows/:t/:id', async c => ({ id: await db.tx(() => saveRow(child(c.p.t), { ...c.body, id: +c.p.id }, c.user)) }));
  on('DELETE', '/api/rows/:t/:id', async c => { await db.tx(() => delRow(child(c.p.t), +c.p.id, c.user)); return { ok: true }; });
  on('POST', '/api/rows-bulk', async c => await db.tx(async () => {
    for (const [t, v] of Object.entries(c.body.tables)) { child(t); for (const id of v.deleted || []) await delRow(t, id, c.user); for (const r of v.rows || []) await saveRow(t, { ...r, customer_id: c.body.customer_id }, c.user); }
    const out = {}; for (const t of Object.keys(c.body.tables)) out[t] = await db.list(t, 'customer_id=? ORDER BY id', c.body.customer_id); return out;
  }));

  // ── 접수 ─────────────────────────────────────────────
  const RF = {
    거래처명: ['r.customer_name'], 전화번호: ['#r.tel'], 업체담당자: ['r.contact'], 접수자: ['r.receiver'], 처리자: ['r.handler'], 접수일자: ['r.received_at'],
    접수내용: ['r.content'], 처리내용: ['r.answer'], 상태: ['r.call_status'], '거래처명+처리내용': ['r.customer_name', 'r.answer'], '접수내용+처리내용': ['r.content', 'r.answer'],
  };
  on('GET', '/api/receipts', async c => {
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
    const sql = w.join(' AND ');
    const [total, cti, rows] = await Promise.all([
      db.one(`SELECT count(*) n FROM receipts r WHERE ${sql}`, ...a), db.setting('ctiLast'),
      db.all(`SELECT r.*, EXISTS(SELECT 1 FROM files f WHERE f.owner_type='receipts' AND f.owner_id=r.id) has_file FROM receipts r WHERE ${sql} ORDER BY r.received_at DESC, r.id DESC LIMIT ?`, ...a, limit),
    ]);
    return { total: total.n, cti: +cti || 0, rows };
  });
  on('GET', '/api/receipts/:id', async c => {
    const r = await db.get('receipts', c.p.id); need(r, '접수를 찾을 수 없습니다.', 404);
    await db.insert('receipt_views', { receipt_id: r.id, user: c.user.name, viewed_at: now() });
    r.views = await db.all('SELECT v.viewed_at, v."user", CASE WHEN v."user"=? THEN 1 ELSE 0 END done FROM receipt_views v WHERE v.receipt_id=? ORDER BY v.id DESC LIMIT 200', r.state === '미처리' ? '' : r.handler, r.id);
    return r;
  });
  const recv = (b, u, old) => {
    const o = pick(b, ['customer_id', 'customer_name', 'tel', 'call_status', 'contact', 'module', 'detail', 'content', 'receiver', 'handler', 'answer', 'result', 'kind', 'state', 'line', 'tosp']);
    if (o.state !== undefined) need(STATES.includes(o.state), '상태 값이 올바르지 않습니다.');
    if (o.state === '처리' && old?.state !== '처리') { o.handled_at = now(); if (!(o.handler ?? old?.handler)) o.handler = u.name; }
    return o;
  };
  on('POST', '/api/receipts', async c => {
    const id = await db.insert('receipts', { received_at: now(), state: '미처리', kind: '최초접수', receiver: c.user.name, line: c.user.phone, call_status: '', deleted_at: '', ...recv(c.body, c.user), ...stamp(c.user, true) });
    await emit('receipts', { id }); return { id };
  });
  on('PUT', '/api/receipts/:id', async c => {
    const out = await db.tx(async () => {
      const old = await db.get('receipts', c.p.id, true); need(old && !old.deleted_at, '접수를 찾을 수 없습니다.', 404);
      if (c.body.updated_at !== undefined && !c.body.force && c.body.updated_at !== old.updated_at) throw new Err(409, `${old.updated_by}님이 ${old.updated_at}에 먼저 수정했습니다.`);
      await db.audit(c.user.name, 'update', 'receipts', old.id, old); const s = stamp(c.user); await db.update('receipts', old.id, { ...recv(c.body, c.user, old), ...s }); return { id: old.id, ...s };
    });
    await emit('receipts', { id: out.id }); return out;
  });
  on('POST', '/api/receipts-state', async c => {
    need(STATES.includes(c.body.state), '상태 값이 올바르지 않습니다.');
    await db.tx(async () => { for (const id of c.body.ids || []) { const old = await db.get('receipts', id, true); if (!old) continue; await db.audit(c.user.name, 'state', 'receipts', id, { state: old.state }); await db.update('receipts', id, { ...recv({ state: c.body.state }, c.user, old), ...stamp(c.user) }); } });
    await emit('receipts'); return { ok: true };
  });
  on('DELETE', '/api/receipts/:id', async c => { await db.update('receipts', c.p.id, { deleted_at: now(), deleted_by: c.user.name }); await db.audit(c.user.name, 'delete', 'receipts', c.p.id, null); await emit('receipts'); return { ok: true }; });
  on('POST', '/api/work-orders', async c => {
    need(c.body.ids?.length && c.body.handler, '고객과 담당사원을 선택하세요.');
    await db.tx(async () => { for (const id of c.body.ids) { const cu = await db.get('customers', id); if (cu) await db.insert('receipts', { received_at: now(), state: '미처리', kind: '타부서전환', customer_id: id, customer_name: cu.name, tel: cu.tel, contact: cu.contact, content: c.body.content, receiver: c.user.name, handler: c.body.handler, call_status: '', deleted_at: '', ...stamp(c.user, true) }); } });
    await emit('receipts'); return { count: c.body.ids.length };
  });
  on('GET', '/api/faqs', async () => await db.list('faqs', '1=1 ORDER BY id DESC'));
  on('POST', '/api/faqs', async c => { need(c.body.question, '질문을 입력하세요.'); return { id: await db.insert('faqs', { ...pick(c.body, ['question', 'answer']), ...stamp(c.user, true) }) }; });
  on('PUT', '/api/faqs/:id', async c => { await db.update('faqs', c.p.id, { ...pick(c.body, ['question', 'answer']), ...stamp(c.user) }); return { ok: true }; });
  on('DELETE', '/api/faqs/:id', async c => { await db.run('DELETE FROM faqs WHERE id=?', c.p.id); return { ok: true }; });

  // ── 첨부파일 ─────────────────────────────────────────
  const OWNERS = ['customers', 'receipts', 'histories', 'visits', 'quotes'];
  const ownerOk = b => need(OWNERS.includes(b.owner_type) && +b.owner_id, '첨부할 자료를 먼저 저장하세요.');
  const tooBig = n => need(!(n > MAX_FILE), `파일은 한 개에 ${MAX_FILE / 1048576}MB까지 첨부할 수 있습니다.`, 413);
  on('GET', '/api/files', async c => db.all('SELECT id,name,size,created_at,created_by FROM files WHERE owner_type=? AND owner_id=? ORDER BY id', c.query.owner_type, isId(c.query.owner_id) ? c.query.owner_id : 0));
  // 첨부 순서: 올릴 주소 받기 → 화면에서 보관함으로 바로 올리기 → 등록 (Vercel은 4.5MB가 넘는 요청을 받지 못합니다)
  on('POST', '/api/files/begin', async c => { ownerOk(c.body); tooBig(+c.body.size); const key = `files/${crypto.randomUUID()}`; return { key, url: await storage.uploadUrl(key) }; });
  on('POST', '/api/files', async c => {
    const b = c.body; ownerOk(b); need(/^files\/[0-9a-f-]{36}$/.test(b.key || ''), '잘못된 요청입니다.');
    const size = await storage.size(b.key); need(size !== null, '파일이 올라가지 않았습니다. 다시 첨부하세요.'); need(!(await db.one('SELECT id FROM files WHERE path=?', b.key)), '이미 등록한 파일입니다.', 409);
    if (size > MAX_FILE) { await storage.remove([b.key]); tooBig(size); }
    const name = path.posix.basename(String(b.name || '첨부파일').replace(/\\/g, '/')).slice(0, 200) || '첨부파일';
    return { id: await db.insert('files', { owner_type: b.owner_type, owner_id: +b.owner_id, name, size, path: b.key, created_at: now(), created_by: c.user.name }) };
  });
  const sendFile = async (c, key, name) => {
    const url = await storage.downloadUrl(key, name); if (url) { c.res.writeHead(302, { Location: url, 'Cache-Control': 'no-store' }); return c.res.end(); }
    need((await storage.size(key)) !== null, '파일이 없습니다.', 404); const buf = storage.read(key);
    c.res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` }); c.res.end(buf);
  };
  if (storage.kind === 'folder') on('PUT', '/api/blob/files/:id', async c => { const key = `files/${c.p.id}`; need((await storage.size(key)) === null, '이미 올린 파일입니다.', 409); await storage.put(key, await readBody(c.req, MAX_FILE)); return { ok: true }; }, { rawBody: true });
  on('GET', '/api/files/:id', async c => { const f = isId(c.p.id) && await db.one('SELECT * FROM files WHERE id=?', c.p.id); need(f, '파일이 없습니다.', 404); await sendFile(c, f.path, f.name); return undefined; });
  on('DELETE', '/api/files/:id', async c => { const f = await db.one('SELECT * FROM files WHERE id=?', c.p.id); if (f) { await db.audit(c.user.name, 'delete', 'files', f.id, f); await db.run('DELETE FROM files WHERE id=?', f.id); } return { ok: true }; });

  // ── 시스템관리 ───────────────────────────────────────
  on('POST', '/api/import/bundle', async c => { const r = await importBundle(db, c.body, c.user); await emit('receipts'); return r; }, admin);
  on('POST', '/api/import/:kind', async c => { need(['customers', 'receipts', 'contacts'].includes(c.p.kind), '알 수 없는 종류입니다.'); need(Array.isArray(c.body.rows), '불러올 자료가 없습니다.'); const r = await importRows(db, c.p.kind, c.body.rows, c.user); await emit('receipts'); return r; }, admin);
  on('POST', '/api/users', async c => {
    const b = c.body; need(b.login_id && b.name, '아이디와 이름을 입력하세요.'); const data = pick(b, ['login_id', 'name', 'dept', 'code', 'phone', 'ext', 'mobile', 'fax', 'email', 'role', 'active']);
    need(!await db.one('SELECT id FROM users WHERE login_id=? AND id<>?', b.login_id, b.id || 0), '이미 쓰고 있는 아이디입니다.');
    if (b.password) { pwOk(b.password); data.pw_hash = await hashPw(b.password); }
    if (b.id) {
      const last = (await db.one("SELECT count(*) n FROM users WHERE role='admin' AND active=1 AND id<>?", b.id)).n === 0;
      need(!last || (data.role === 'admin' && +data.active === 1), '관리자가 한 명은 있어야 합니다.');
      await db.update('users', b.id, data); if (b.password || !+data.active) await auth.dropUser(b.id); return { id: b.id };
    }
    need(b.password || !+data.active, '비밀번호를 입력하세요.'); return { id: await db.insert('users', data) };
  }, admin);
  on('POST', '/api/codes', async c => await db.tx(async () => {
    const { grp, rows } = c.body; need(grp && Array.isArray(rows), '잘못된 요청입니다.');
    await db.run("DELETE FROM codes WHERE grp=? AND parent=''", grp); for (const r of rows.filter(r => r.name)) await db.addCode(grp, String(r.name).trim(), '', String(r.code || '').trim()); return { ok: true };
  }), admin);
  on('GET', '/api/settings', async () => ({ ...(await db.settings([...ADMIN_SETTINGS, 'ctiToken', 'backupLast'])), hosted }), admin);
  on('PUT', '/api/settings', async c => {
    for (const k of ADMIN_SETTINGS) if (c.body[k] !== undefined) {
      const v = String(c.body[k]).trim();
      if (/^(cti|sms|asManual|remote)/.test(k) && v) need(/^(https?|tel|callto|sip|sms):/i.test(v), '주소는 http:, https:, tel:, callto:, sip:, sms: 로 시작해야 합니다.');
      await db.setSetting(k, v);
    }
    if (c.body.newCtiToken) await db.setSetting('ctiToken', newToken());
    return { ok: true };
  }, admin);
  on('POST', '/api/backup', async () => runBackup(db, storage, true), admin);
  on('GET', '/api/backup/download', async c => { const last = await db.setting('backupLast'); need(last, '아직 만든 백업이 없습니다.', 404); const { file } = JSON.parse(last); await sendFile(c, `backup/${file}`, file); return undefined; }, admin);

  // ── 실시간 알림 + 전화 수신(CID) 연동 ─────────────────
  let day = ''; // 이 서버가 오늘 백업을 확인했는지
  on('GET', '/api/poll', async c => {
    const since = isId(c.query.since) ? +c.query.since : null;
    // 번호가 늦게 확정되는 알림을 놓치지 않도록 조금 겹쳐서 보내고, 화면에서 한 번만 처리합니다.
    const rows = since === null ? [] : await db.all('SELECT id,type,data FROM events WHERE id>? AND at>? ORDER BY id LIMIT 200', Math.max(since - 30, 0), now(new Date(Date.now() - 60e3)));
    const last = Math.max(since || 0, ...rows.map(r => r.id)) || (await db.one('SELECT coalesce(max(id),0) n FROM events')).n;
    if (day !== today()) { day = today(); await daily(); }
    return { last, events: rows.map(r => ({ id: r.id, type: r.type, data: JSON.parse(r.data || '{}') })) };
  });
  const daily = async () => { // 하루 첫 접속 때 한 번: 백업과 오래된 로그인 기록 정리
    const mine = await db.one("INSERT INTO settings(key,value) VALUES('backupDay',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE settings.value<>excluded.value RETURNING key", today()); if (!mine) return;
    try { await auth.sweep(); await runBackup(db, storage); } catch (e) { console.error('자동 백업 실패:', e.message); await db.setSetting('backupError', `${now()} ${e.message}`); }
  };
  const cti = async c => {
    const p = { ...c.query, ...(c.body || {}) }; const tok = await db.setting('ctiToken');
    need(tok && p.token && same(p.token, tok), '인증키가 맞지 않습니다.', 401);
    await db.setSetting('ctiLast', Date.now()); const ev = String(p.event || 'ring'); if (ev === 'ping') return { ok: true };
    const digits = String(p.from || '').replace(/\D/g, ''), line = String(p.to || '');
    const find = p.call_id ? await db.one('SELECT * FROM receipts WHERE call_id=? ORDER BY id DESC LIMIT 1', String(p.call_id)) : await db.one("SELECT * FROM receipts WHERE replace(tel,'-','')=? AND received_at>=? ORDER BY id DESC LIMIT 1", digits, now(new Date(Date.now() - 2 * 3600e3)));
    const who = line && (await db.one("SELECT name FROM users WHERE active=1 AND (replace(phone,'-','')=? OR ext=?)", line.replace(/\D/g, ''), line))?.name;
    if (ev === 'ring') {
      need(digits, '발신번호(from)가 없습니다.');
      const cu = await db.one("SELECT c.id,c.name,c.contact FROM customers c LEFT JOIN contacts k ON k.customer_id=c.id WHERE c.deleted_at='' AND (replace(c.tel,'-','')=?1 OR replace(c.mobile,'-','')=?1 OR replace(k.tel,'-','')=?1 OR replace(k.mobile,'-','')=?1) LIMIT 1", digits);
      const k = cu && await db.one("SELECT name FROM contacts WHERE customer_id=? AND (replace(tel,'-','')=? OR replace(mobile,'-','')=?)", cu.id, digits, digits);
      const r = { received_at: now(), tel: fmtTel(digits), customer_id: cu?.id, customer_name: cu?.name || '등록되지 않은고객', contact: k?.name || cu?.contact || '', call_status: '부재중', state: '미처리', kind: '최초접수', receiver: who || '', line, call_id: String(p.call_id || ''), deleted_at: '', created_at: now(), created_by: 'CID', updated_at: now(), updated_by: 'CID' };
      r.id = await db.insert('receipts', r); await emit('ring', { ...r, to: line, user: who || '' }); await emit('receipts', { id: r.id }); return { id: r.id };
    }
    need(find, '해당 통화를 찾을 수 없습니다.', 404);
    if (ev === 'answer') { await db.update('receipts', find.id, { call_status: '통화완료', ...(who ? { receiver: who } : {}), updated_at: now(), updated_by: 'CID' }); await emit('answer', { id: find.id, user: who || '' }); }
    await emit('receipts', { id: find.id }); return { id: find.id };
  };
  on('GET', '/api/cti/event', cti, { open: true }); on('POST', '/api/cti/event', cti, { open: true });

  // ── HTTP ─────────────────────────────────────────────
  const send = (c, status, obj) => {
    let buf = Buffer.from(JSON.stringify(obj)); const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (buf.length > 2048 && /gzip/.test(c.req.headers['accept-encoding'] || '')) { buf = zlib.gzipSync(buf, { level: 4 }); head['Content-Encoding'] = 'gzip'; }
    if (buf.length < 4e6) head['Content-Length'] = buf.length;
    c.res.writeHead(status, head); for (let i = 0; i < buf.length; i += 1e6) c.res.write(buf.subarray(i, i + 1e6)); c.res.end(); // 큰 목록은 나눠 보냅니다
  };
  const first = v => String(v || '').split(',')[0].trim();
  return async function handler(req, res) {
    const c = { req, res };
    try {
      const url = new URL(req.url, 'http://x'); let p = url.pathname;
      if (hosted && (p === '/api' || p === '/api/index') && url.searchParams.has('__path')) p = '/api/' + url.searchParams.get('__path'); // Vercel이 주소를 바꿔서 넘긴 경우
      res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'no-referrer');
      if (!p.startsWith('/api/')) return hosted ? (res.writeHead(404), res.end('Not found')) : serveStatic(req, res, p);
      c.query = Object.fromEntries(url.searchParams); delete c.query.__path;
      c.ip = (hosted && (first(req.headers['x-real-ip']) || first(req.headers['x-forwarded-for']))) || req.socket?.remoteAddress || '';
      c.local = !hosted && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(c.ip) && !req.headers['x-forwarded-for'];
      const r = routes.find(r => r.method === req.method && (c.m = r.re.exec(p))); need(r, '없는 주소입니다.', 404);
      c.p = c.m.groups || {};
      await db.ready();
      c.token = /(?:^|;\s*)tm_session=([^;]+)/.exec(req.headers.cookie || '')?.[1]; c.user = await auth.user(c.token);
      need(r.open || c.user, '로그인이 필요합니다.', 401); need(!r.admin || c.user.role === 'admin', '관리자만 할 수 있습니다.', 403);
      if (req.method !== 'GET' && !p.startsWith('/api/cti/')) {
        const o = req.headers.origin; need(!o || [req.headers.host, hosted && req.headers['x-forwarded-host']].includes(hostOf(o)), '허용되지 않은 요청입니다.', 403);
        if (!r.rawBody) need(/^application\/json/.test(req.headers['content-type'] || '') || req.method === 'DELETE', 'JSON 요청이 필요합니다.', 415);
      }
      if (req.method !== 'GET' && !r.rawBody) { const b = await readBody(req, MAX_JSON); try { c.body = b.length ? JSON.parse(b.toString('utf8')) : {}; } catch { throw new Err(400, 'JSON 형식이 잘못되었습니다.'); } need(c.body && typeof c.body === 'object', '잘못된 요청입니다.'); }
      const out = await r.fn(c); if (out !== undefined) send(c, 200, out);
    } catch (e) {
      const x = e.status ? { status: e.status, msg: e.message } : explain(e);
      if (!e.status) console.error(now(), req.method, String(req.url).split('?')[0], e.code || '', e.message, x.status === 500 ? e.stack : '');
      if (!res.headersSent) send(c, x.status, { error: x.msg }); else res.end();
    }
  };
}

const hostOf = o => { try { return new URL(o).host; } catch { return ''; } };
// 데이터베이스 오류를 사람이 고칠 수 있는 말로 바꿉니다.
export function explain(e) {
  const c = e.code || '', m = e.message || '', db = '데이터베이스에 연결할 수 없습니다.\n';
  if (c === 'TM_ENV') return { status: 503, msg: m };
  if (c === 'TM_URL') return { status: 503, msg: db + 'DATABASE_URL 값의 형식이 맞지 않습니다. Supabase의 Connect 화면에서 Transaction pooler 주소를 통째로 복사해 넣으세요.' };
  if (c === 'TM_PLACEHOLDER') return { status: 503, msg: db + 'DATABASE_URL 안의 [YOUR-PASSWORD] 자리를 데이터베이스 비밀번호로 바꾸세요. 대괄호도 지워야 합니다.' };
  if (c === '28P01' || /password authentication failed/i.test(m)) return { status: 503, msg: db + '데이터베이스 비밀번호가 맞지 않습니다. DATABASE_URL 안의 비밀번호를 확인하세요.' };
  if (/tenant.*not found|ENOIDENTIFIER|no tenant/i.test(m)) return { status: 503, msg: db + 'DATABASE_URL의 프로젝트 이름이나 지역이 맞지 않습니다. Supabase의 Connect 화면에서 주소를 다시 복사하세요.' };
  if (/^(ENOTFOUND|ENETUNREACH|EHOSTUNREACH|EAI_AGAIN)$/.test(c)) return { status: 503, msg: db + '주소를 찾을 수 없습니다. Supabase의 Connect 화면에서 Direct connection이 아니라 Transaction pooler 주소를 쓰고 있는지 확인하세요.' };
  if (/CERT|SSL|TLS|VERIFY|SELF_SIGNED/.test(c)) return { status: 503, msg: db + '서버 인증서를 확인하지 못했습니다. (' + c + ')' };
  if (/^(ECONN|ETIMEDOUT|EPIPE|08|53|57P|XX000)/.test(c) || /timeout|terminated|not queryable/i.test(m)) return { status: 503, msg: db + '잠시 뒤에 다시 시도하세요. 무료 요금제는 일주일 동안 쓰지 않으면 멈추므로 Supabase 화면에서 다시 켜야 할 수 있습니다.' };
  if (c === 'STORAGE') return { status: 502, msg: '파일 보관함 오류입니다. ' + m };
  if (c === '23505') return { status: 409, msg: '이미 있는 값입니다.' };
  if (/^22/.test(c)) return { status: 400, msg: '입력한 값의 형식이 맞지 않습니다.' };
  return { status: 500, msg: '서버 오류가 발생했습니다.' };
}

const fmtTel = d => d.startsWith('02') ? d.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3') : d.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
function readBody(req, max) {
  if (req.readableEnded) { const b = req.body; return Promise.resolve(Buffer.isBuffer(b) ? b : Buffer.from(typeof b === 'string' ? b : b === undefined ? '' : JSON.stringify(b))); } // Vercel이 이미 읽어 둔 경우
  return new Promise((ok, no) => {
    const a = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > max) { no(new Err(413, '파일이 너무 큽니다.')); req.destroy(); } else a.push(d); });
    req.on('end', () => ok(Buffer.concat(a))); req.on('error', no);
  });
}
const csp = p => { // Vercel에서는 vercel.json 의 headers 가 같은 일을 합니다
  const k = 'https://*.kakaocdn.net https://*.kakao.com https://*.daumcdn.net https://*.daum.net';
  return p === '/postcode.html' ? `default-src ${k}; script-src 'self' ${k} 'unsafe-inline' 'unsafe-eval'; style-src ${k} 'unsafe-inline'; img-src ${k} data:; frame-ancestors 'self'` // 카카오 우편번호 서비스만 이 페이지 안에서 허용
    : "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
};
function serveStatic(req, res, p) {
  if (p === '/postcode.html') res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Content-Security-Policy', csp(p));
  let f; try { f = path.normalize(path.join(PUBLIC, decodeURIComponent(p === '/' ? '/index.html' : p))); } catch { res.writeHead(400); return res.end(); }
  if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('Not found'); }
  const st = fs.statSync(f), tag = `"${st.size}-${Math.round(st.mtimeMs)}"`;
  if (req.headers['if-none-match'] === tag) { res.writeHead(304); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Content-Length': st.size, ETag: tag, 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
}
