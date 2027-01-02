import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, today } from '../server/db.js';
import { makeApp, runBackup } from '../server/app.js';
import { normDate, normDateTime } from '../server/customers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-')); const db = openDb(dir); const srv = makeApp(db); let base;
const client = () => { let ck = ''; return async (m, u, b, h = {}) => { const r = await fetch(base + u, { method: m, headers: { cookie: ck, ...(b !== undefined ? { 'content-type': 'application/json' } : {}), ...h }, body: b === undefined ? undefined : typeof b === 'string' ? b : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0]; const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d, h: r.headers }; }; };
const A = client(), B = client(), X = client();
test.before(async () => { await new Promise(r => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`; });
test.after(() => { srv.closeAllConnections(); srv.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('처음 설정과 로그인', async () => {
  assert.equal((await X('GET', '/api/customers')).s, 401); assert.equal((await A('GET', '/api/state')).d.setup, true);
  assert.equal((await A('POST', '/api/setup', { name: '가', login_id: 'a', password: '123' })).s, 400);
  assert.equal((await A('POST', '/api/setup', { name: '가', login_id: 'a', password: 'password1', companyName: '시험' })).s, 200); assert.equal((await X('POST', '/api/setup', { name: 'x', login_id: 'x', password: 'password1' })).s, 409);
  assert.equal((await A('POST', '/api/users', { name: '나', login_id: 'b', password: 'password2', role: 'user', active: 1, dept: '영업', phone: '070-0000-0002' })).s, 200);
  assert.equal((await B('POST', '/api/login', { login_id: 'b', password: 'nope' })).s, 401); assert.equal((await B('POST', '/api/login', { login_id: 'b', password: 'password2' })).s, 200);
  const boot = (await B('GET', '/api/boot')).d; assert.equal(boot.me.name, '나'); assert.ok(!JSON.stringify(boot).includes('pw_hash')); assert.ok(!JSON.stringify(boot).includes('ctiToken'));
  for (const [m, u, b] of [['POST', '/api/users', {}], ['GET', '/api/settings'], ['GET', '/api/backup/download'], ['POST', '/api/codes', {}], ['POST', '/api/import/customers', { rows: [] }]]) assert.equal((await B(m, u, b)).s, 403, u);
});
test('다른 사이트에서 온 요청과 폼 전송은 거부', async () => { assert.equal((await A('POST', '/api/customers', { name: 'x' }, { origin: 'http://evil.example' })).s, 403); assert.equal((await A('POST', '/api/customers', '{"name":"x"}', { 'content-type': 'text/plain' })).s, 415); });
test('비밀번호 대입 차단', async () => { for (let i = 0; i < 5; i++) await X('POST', '/api/login', { login_id: 'zz', password: 'x' }); assert.equal((await X('POST', '/api/login', { login_id: 'zz', password: 'x' })).s, 429); });
let c1;
test('고객 등록·수정·동시수정·검색', async () => {
  assert.equal((await A('POST', '/api/customers', { name: ' ' })).s, 400);
  c1 = (await A('POST', '/api/customers', { name: '시험(주)_100%', short_name: '시험', tel: '02-0000-1234', mobile: '010-0000-5678', biz_no: '000-00-12345', manager: '가', reg_date: '2020-05-01', status: '정상(수신동의)', code: 'HACK', remark: '메모' })).d;
  assert.match(c1.code, /^200501-001$/); const g = (await A('GET', '/api/customers/' + c1.id)).d; assert.equal(g.created_by, '가'); assert.equal(g.parent.code, c1.code);
  assert.equal((await B('PUT', '/api/customers/' + c1.id, { ceo: '대표', updated_at: g.updated_at })).s, 200); await new Promise(r => setTimeout(r, 1100)); assert.equal((await B('PUT', '/api/customers/' + c1.id, { ceo: '대표2' })).s, 200);
  const conf = await A('PUT', '/api/customers/' + c1.id, { ceo: 'x', updated_at: g.updated_at }); assert.equal(conf.s, 409); assert.match(conf.d.error, /나님/); assert.equal((await A('PUT', '/api/customers/' + c1.id, { ceo: 'x', updated_at: g.updated_at, force: true })).s, 200);
  const q = async o => (await A('GET', '/api/customers?' + new URLSearchParams({ dateField: '등록일자', from: '2027-01-01', to: '2027-01-01', period: 'ignore', ...o }))).d.length;
  assert.equal(await q({}), 0, '검색값이 없으면 기간 적용'); assert.equal(await q({ f1: '통합검색', q1: '시험' }), 1, '검색값이 있으면 기간 무시'); assert.equal(await q({ f1: '통합검색', q1: '시험', period: 'in' }), 0, '기간 내 검색');
  assert.equal(await q({ f3: '전화번호', q3: '00001234' }), 1, '하이픈 없이 검색'); assert.equal(await q({ f3: '전화번호', q3: '0000-1234', o3: '앞' }), 0); assert.equal(await q({ f2: '사업자번호', q2: '000-00' }), 1); assert.equal(await q({ f1: '거래처명', q1: '%' }), 1, '특수문자'); assert.equal(await q({ f1: '거래처명', q1: '시%험' }), 0);
  assert.equal(await q({ mobileOk: 1, mgr: '가' }), 1); assert.equal(await q({ stopped: 1, mgr: '가' }), 0); assert.equal(await q({ dateField: '조건없음' }), 1); assert.equal(await q({ f1: "통합검색", q1: "' OR 1=1 --" }), 0);
});
test('삭제와 복원', async () => { await A('DELETE', '/api/customers/' + c1.id); const l = async f => (await A('GET', '/api/customers?' + new URLSearchParams({ dateField: f, from: today(), to: today() }))).d.length; assert.equal(await l('조건없음'), 0); assert.equal(await l('삭제기간'), 1); await A('POST', `/api/customers/${c1.id}/restore`, {}); assert.equal(await l('조건없음'), 1); });
test('제품·유지보수·견적·서비스분류 검색', async () => {
  const d = (await A('POST', '/api/rows-bulk', { customer_id: c1.id, tables: { product_bases: { rows: [{ cls: 'G20', paid_end: '2026-12-20', keylocks: [{ no: 'K1' }] }] }, product_orders: { rows: [{ contract_date: '2026-01-01', items: [{ product: 'G20', module: '회계', users: 3 }] }] } } })).d; assert.equal(d.product_bases[0].keylocks[0].no, 'K1');
  const q = async o => (await A('GET', '/api/customers?' + new URLSearchParams({ dateField: '조건없음', ...o }))).d; assert.equal((await q({ cls: 'G20' }))[0].end_date, '2026-12-20'); assert.equal((await q({ cls: 'APO' })).length, 0); assert.equal((await q({ svc: 'G20', mod: '회계' })).length, 1); assert.equal((await q({ mod: '인사' })).length, 0);
  const no = async () => { const id = (await A('POST', '/api/rows/quotes', { customer_id: c1.id, quote_date: '2027-01-01', items: [{ name: 'a', qty: 1 }] })).d.id; return (await A('GET', '/api/rows/quotes?customer_id=' + c1.id)).d.find(x => x.id === id).no; }; assert.equal(await no(), '270101-001'); assert.equal(await no(), '270101-002');
  assert.equal((await A('GET', '/api/rows/users')).s, 404); assert.equal((await A('POST', '/api/rows/quotes', { customer_id: 99999 })).s, 400);
  const id = d.product_bases[0].id; await A('DELETE', '/api/rows/product_bases/' + id); assert.ok(db.one("SELECT before FROM audit_log WHERE tbl='product_bases' AND action='delete'").before.includes('K1'), '지운 자료는 기록에 남음');
});
let r1;
test('접수 등록·처리·열람', async () => {
  r1 = (await A('POST', '/api/receipts', { customer_id: c1.id, customer_name: '시험', tel: '02-0000-1234', content: '문의', state: '미처리', kind: '최초접수', receiver: '가' })).d.id; const l = async o => (await B('GET', '/api/receipts?' + new URLSearchParams(o))).d;
  assert.equal((await l({ state: '미처리' })).total, 1); assert.equal((await l({ state: '처리' })).total, 0); assert.equal((await l({ call: '사원콜' })).total, 0); assert.equal((await l({ f2: '접수내용', q2: '문의' })).total, 1);
  await B('GET', '/api/receipts/' + r1); await B('POST', '/api/receipts-state', { ids: [r1], state: '처리' }); const r = (await A('GET', '/api/receipts/' + r1)).d; assert.equal(r.state, '처리'); assert.equal(r.handler, '나'); assert.ok(r.handled_at); assert.ok(r.views.some(v => v.user === '나' && v.done)); assert.equal((await A('POST', '/api/receipts-state', { ids: [r1], state: '없음' })).s, 400);
});
test('이력 조회권한', async () => { for (const scope of ['전체', '부서', '사원']) await A('POST', '/api/rows/histories', { customer_id: c1.id, title: scope, scope, writer: '가', dept: '총무', reg_date: today() }); const t = async u => (await u('GET', '/api/customers/' + c1.id)).d.children.histories.map(h => h.title); assert.deepEqual(await t(A), ['전체', '부서', '사원']); assert.deepEqual(await t(B), ['전체']); });
test('전화 수신 연동', async () => {
  const tok = db.setting('ctiToken'); assert.equal((await X('GET', '/api/cti/event?token=bad&event=ring&from=0200001234')).s, 401);
  const r = (await X('GET', `/api/cti/event?token=${tok}&event=ring&from=0200001234&to=07000000002&call_id=c1`)).d; let x = db.get('receipts', r.id); assert.equal(x.customer_id, c1.id); assert.equal(x.call_status, '부재중'); assert.equal(x.receiver, '나'); assert.equal(x.tel, '02-0000-1234');
  await X('GET', `/api/cti/event?token=${tok}&event=answer&call_id=c1`); assert.equal(db.get('receipts', r.id).call_status, '통화완료'); const u = (await X('POST', '/api/cti/event', { token: tok, event: 'ring', from: '01099998888' })).d; assert.equal(db.get('receipts', u.id).customer_name, '등록되지 않은고객');
});
test('엑셀 불러오기', async () => {
  const rows = [{ code: '1600000901', name: '가져온고객', tel: '02-0000-9999', reg_date: '2016-12-22', class_a: '1002 Amaranth 10(구축)', class_c: '새등급', stop_date: ' -  - ', biz_no: '   -  -', updated_by: '다' }, { name: '' }, { name: '자회사', parent_name: '가져온고객', reg_date: 42726 }];
  let r = (await A('POST', '/api/import/customers', { rows })).d; assert.deepEqual([r.inserted, r.skipped], [2, 1]); const c = db.one("SELECT * FROM customers WHERE code='1600000901'"); assert.equal(c.class_a, 'Amaranth 10(구축)'); assert.equal(c.stop_date, ''); assert.equal(c.biz_no, ''); assert.equal(c.updated_by, '다'); assert.ok(db.one("SELECT 1 FROM codes WHERE grp='분류C' AND name='새등급'")); const s = db.one("SELECT * FROM customers WHERE name='자회사'"); assert.equal(s.parent_code, '1600000901'); assert.equal(s.reg_date, '2016-12-22');
  r = (await A('POST', '/api/import/customers', { rows: [{ code: '1600000901', name: '가져온고객', ceo: '대표' }] })).d; assert.equal(r.updated, 1); assert.equal(db.one("SELECT tel FROM customers WHERE code='1600000901'").tel, '02-0000-9999', '빈 칸은 기존 값을 지우지 않음');
  const rc = [{ received_at: '2026-12-31 오후 6:04:14', customer_name: '가져온고객', tel: '02-0000-9999', call_status: '부재중', receiver: '가' }, { received_at: '2026-12-31 오전 12:04:14', customer_name: '모르는곳', tel: '010-1', handler: '나', answer: 'ok' }]; r = (await A('POST', '/api/import/receipts', { rows: rc })).d; assert.deepEqual([r.inserted, r.unlinked], [2, 1]); const x = db.one("SELECT * FROM receipts WHERE customer_name='가져온고객'"); assert.equal(x.received_at, '2026-12-31 18:04:14'); assert.equal(x.customer_id, c.id); assert.equal(x.state, '미처리'); assert.equal(db.one("SELECT state FROM receipts WHERE customer_name='모르는곳'").state, '처리'); assert.equal((await A('POST', '/api/import/receipts', { rows: rc })).d.skipped, 2, '두 번 올려도 중복 없음');
  r = (await A('POST', '/api/import/contacts', { rows: [{ name: '담당', company: '가져온고객', mobile: '010-0000-1111' }, { name: '담당', company: '없는회사' }] })).d; assert.deepEqual([r.inserted, r.unlinked], [1, 1]);
  assert.equal(normDate('2026/1/5'), '2026-01-05'); assert.equal(normDate('2026-13-01'), ''); assert.equal(normDateTime('2026-12-31 오전 9:04:52'), '2026-12-31 09:04:52');
});
test('원본자료 묶음 불러오기', async () => {
  const b = { customers: [{ code: '1600009001', name: '묶음고객', tel: '02-0000-7001', remark: '메모 1\n메모 2', details: {
    product_bases: [{ code: '05', cls: 'G20', license_no: 'G20', first_date: '2017-01-01', free_end: '2017-12-31', paid_end: '2026.12.31', tosp: '165,000', keylocks: [] }],
    product_orders: [{ contract_date: '2017-01-01', license_no: 'G20', order_type: '신규', items: [{ no: '20010', product: 'G20', module: '회계', users: 8 }] }],
    maintenances: [{ product: 'G20', state: '계약', contract_date: '2022-01-01', end_date: '2026-12-31', amount: 0, items: [] }, { product: 'G20', state: '계약', contract_date: '2021-01-01', end_date: '2021-12-31', items: [] }],
    histories: [{ reg_date: '2023-02-06', writer: '가', title: '사본', memo: 'a' }, { reg_date: '2023-02-06', writer: '가', title: '사본', memo: 'b' }] } }],
    receipts: [{ received_at: '2026-12-31 오전 9:39:21', customer_code: '1600009001', customer_name: '묶음고객', tel: '02-0000-7001', content: '문의', state: '처리', receiver: '가', handler: '나' }] };
  assert.equal((await B('POST', '/api/import/bundle', b)).s, 403);
  let r = (await A('POST', '/api/import/bundle', b)).d; assert.equal(r.customers.inserted, 1); assert.deepEqual(Object.values(r.details).map(d => d.inserted), [1, 1, 2, 2]); assert.equal(r.receipts.inserted, 1);
  const id = db.one("SELECT id FROM customers WHERE code='1600009001'").id, g = (await A('GET', '/api/customers/' + id)).d; assert.equal(g.remark, '메모 1\n메모 2'); assert.equal(g.children.product_bases[0].paid_end, '2026-12-31'); assert.equal(g.children.product_bases[0].tosp, 165000); assert.equal(g.children.product_orders[0].items[0].module, '회계'); assert.deepEqual(g.children.histories.map(x => x.memo), ['a', 'b']); assert.equal(db.one('SELECT count(*) n FROM receipts WHERE customer_id=?', id).n, 1);
  await A('PUT', '/api/rows/maintenances/' + g.children.maintenances[0].id, { ...g.children.maintenances[0], note: '직접 수정' }); b.customers[0].details.maintenances[0].note = '원본값'; b.customers[0].details.histories[0].memo = 'a2';
  r = (await A('POST', '/api/import/bundle', b)).d; assert.deepEqual(Object.values(r.details).map(d => d.inserted), [0, 0, 0, 0], '다시 넣어도 중복 없음'); assert.equal(r.details.유지보수.kept, 1); assert.equal(r.receipts.skipped, 1); assert.equal(db.get('maintenances', g.children.maintenances[0].id).note, '직접 수정'); assert.equal(db.get('histories', g.children.histories[0].id).memo, 'a2');
  const n = db.one('SELECT count(*) n FROM customers').n; const bad = { customers: [{ code: '1600009002', name: '실패고객', details: { users: [{}] } }] }; assert.equal((await A('POST', '/api/import/bundle', bad)).s, 400); assert.equal(db.one('SELECT count(*) n FROM customers').n, n, '오류가 나면 전부 취소'); assert.equal((await A('POST', '/api/import/bundle', { customers: [{ name: 'x' }] })).s, 400); assert.equal((await A('POST', '/api/import/bundle', {})).s, 400);
});
test('첨부파일과 경로 보호', async () => { const f = await A('POST', `/api/files?owner_type=customers&owner_id=${c1.id}&name=${encodeURIComponent('../../사본.txt')}`, '내용', { 'content-type': 'application/octet-stream' }); assert.equal(f.s, 200); const g = await A('GET', '/api/files/' + f.d.id); assert.equal(g.d, '내용'); assert.match(g.h.get('content-disposition'), /^attachment; filename\*=UTF-8''%EC%82%AC/); assert.equal((await X('GET', '/api/files/' + f.d.id)).s, 401); assert.equal((await X('GET', '/..%2fserver%2fapp.js')).s, 404); });
test('일괄변경·백업', async () => { await A('POST', '/api/customers-bulk', { ids: [c1.id], set: { status: '폐업', code: 'x' } }); const c = db.get('customers', c1.id); assert.equal(c.status, '폐업'); assert.notEqual(c.code, 'x'); const b = runBackup(db); assert.ok(fs.statSync(b.file).size > 10000); assert.ok(runBackup(db).skipped); assert.equal(fs.readdirSync(path.join(dir, 'backup', 'uploads')).length, 1); });
test('마지막 관리자 보호', async () => { const me = (await A('GET', '/api/boot')).d.me; assert.equal((await A('POST', '/api/users', { ...me, role: 'user' })).s, 400); });
