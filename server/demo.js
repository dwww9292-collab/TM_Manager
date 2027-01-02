// 시험용 가상 데이터. 실제 고객이 아니며, 번호는 모두 0000번대 가짜 번호입니다.
// 실행: npm run demo  → data-demo 폴더에 만들어지고 http://localhost:8090 으로 열립니다. (demo / demo1234)
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { openLocal } from './local.js';
import { now, today } from './time.js';
import { makeApp } from './app.js';
import { hashPw } from './auth.js';
import { nextCode } from './customers.js';

export async function fill(db) {
  let s = 7; const rnd = n => Math.floor((s = (s * 48271) % 2147483647) / 7) % n; const pick = a => a[rnd(a.length)]; const t4 = () => String(rnd(10000)).padStart(4, '0');
  const day = d => now(new Date(Date.now() + d * 864e5)).slice(0, 10); const a = { created_at: now(), created_by: '시험사원', updated_at: now(), updated_by: '시험사원' };
  const staff = ['시험사원', '가사원', '나사원', '다사원', '라사원'], dept = ['영업1팀', '교육지원팀'];
  const pw_hash = await hashPw('demo1234');
  await db.insert('users', { login_id: 'demo', name: '시험사원', dept: '영업1팀', code: 'T001', phone: '070-0000-0000', ext: '100', role: 'admin', active: 1, pw_hash });
  for (const [i, n] of staff.slice(1).entries()) await db.insert('users', { login_id: 'demo' + (i + 2), name: n, dept: dept[(i + 1) % 2], code: 'T00' + (i + 2), phone: `070-0000-000${i + 1}`, ext: String(101 + i), role: 'user', active: 1, pw_hash });
  await db.setSetting('companyName', '서버1(시험회사(주))'); await db.setSetting('ctiToken', 'demo-token');
  const A = ['가나', '다라', '마바', '사아', '자차', '카타', '파하', '한빛', '새봄', '푸른'], B = ['문화재단', '산업', '테크', '건설', '유통', '상사', '식품', '물류'], st = ['정상(수신동의)', '정상(수신동의)', '정상(수신동의)', '대리점전출', '무상기간', '영업기회중', '폐업'];
  for (let i = 0; i < 80; i++) {
    const nm = (i % 3 ? '주식회사 ' : '재단법인 ') + pick(A) + pick(B) + (i > 40 ? i : ''), reg = day(-rnd(3000)), code = await nextCode(db, reg); const end = [-400, -45, -12, 9, 25, 300, 700][i % 7];
    const id = await db.insert('customers', { code, parent_code: code, reg_date: reg, status: st[i % st.length], class_a: pick(['Amaranth 10(구축)', 'G20', 'ICUBE', 'SmartA']), class_c: pick(['10유저', '5유저', '20유저미만', '3유저']), manager: pick(staff), first_sales: pick(staff), dept: pick(dept), name: nm, short_name: nm, tel: `02-0000-${t4()}`, fax: `02-0000-${t4()}`, mobile: `010-0000-${t4()}`, contact: pick(['담당가', '담당나', '담당다']), ceo: pick(['대표가', '대표나']), biz_no: `000-00-${t4()}0`, zip: '00000', addr: '서울 시험구 시험로 ' + (i + 1), addr2: `${1 + rnd(9)}층`, dzip: '00000', email: `test${i}@example.com`, biz_type: '서비스', biz_item: pick(['소프트웨어', '도소매', '제조']), remark: i % 4 ? '' : '매월 25일 정산\n원격 접속은 담당자에게 먼저 연락', mgmt: {}, deleted_at: '', ...a });
    for (let k = 0; k < 1 + rnd(4); k++) await db.insert('contacts', { customer_id: id, work: k === 3 ? '퇴사' : '근무', name: '담당' + '가나다라'[k], title: pick(['과장', '대리', '사원', '차장']), tel: `02-0000-${t4()}`, mobile: `010-0000-${t4()}`, dept: pick(['재무팀', '총무팀', '전산팀']), company: nm, fax: `02-0000-${t4()}`, email: `c${i}${k}@example.com`, duty: pick(['회계관리', '인사관리']), ...a });
    const p = pick(['G20', 'Amaranth 10 C/S', 'SmartA']);
    await db.insert('product_bases', { customer_id: id, code: '05', cls: p, license_no: p, first_date: reg, free_end: '', paid_end: day(end), tosp: 165000, keylocks: [{ no: 'K-' + t4(), type: 'USB', lan: 'Y', first: reg, mods: ['회계'] }], ...a });
    await db.insert('product_orders', { customer_id: id, contract_date: reg, license_no: p, order_type: '신규', items: [{ no: '20010', product: p, module: '회계', users: 8, amount: 1700000, m_users: 6, m_amount: 0 }, { no: '20011', product: p, module: '인사', users: 6, amount: 1100000, m_users: 2, m_amount: 165000 }], keylocks: [], ...a });
    for (let y = 0; y < 3; y++) await db.insert('maintenances', { customer_id: id, product: p, state: '계약', contract_date: day(end - 365 * (y + 1) + 1), end_date: day(end - 365 * y), type: y === 2 ? '신규' : '재계약', pay_method: pick(['지로', '무통장']), pay_cycle: '년납', back_fee: 0, amount: 2200000 - y * 100000, manager: pick(staff), note: '', items: [{ product: p, module: '회계', users: 8, amount: 1200000 }, { product: p, module: '인사', users: 6, amount: 800000 }], keylocks: [], ...a });
    if (i % 3 === 0) await db.insert('histories', { customer_id: id, reg_date: reg, writer: pick(staff), dept: dept[0], scope: '전체', title: '사업자등록증', memo: '사본 받음', ...a });
  }
  const Q = ['예산 편성 방법 문의', '급여 명세서 메일 발송이 안 됩니다.\n오류 화면 첨부', '연차 일수 계산 기준 문의', '결의서 승인 오류', '프린터 설정 문의'], R = ['환경설정에서 기준일을 바꾸도록 안내함', '업데이트 후 정상 확인', '원격으로 처리 완료', ''];
  const cs = await db.all('SELECT id,name,tel,contact FROM customers');
  for (let i = 0; i < 260; i++) { const c = pick(cs), call = pick(['통화완료', '통화완료', '통화완료', '부재중', '']), state = i < 63 ? '미처리' : pick(['처리', '처리', '처리', '보류', '세무', '블루', '알파', '구매', '단종']); const at = now(new Date(Date.now() - i * 2.3 * 3600e3 - rnd(3000) * 1e3)); await db.insert('receipts', { received_at: at, customer_id: c.id, customer_name: c.name, tel: c.tel, contact: c.contact, call_status: call, module: call ? '' : 'A10', detail: call ? '' : pick(['예산', '회계', '인사']), content: call === '부재중' ? '' : pick(Q), receiver: pick(staff), handler: state === '처리' ? pick(staff) : '', answer: state === '처리' ? pick(R) : '', kind: '최초접수', state, line: '070-0000-0000', deleted_at: '', created_at: at, created_by: '시험사원', updated_at: at, updated_by: '시험사원' }); }
  await db.insert('faqs', { question: '비밀번호를 잊어버렸을 때', answer: '관리자에게 사용자관리에서 초기화를 요청하세요.', ...a });
}
if (process.argv[1] && import.meta.filename === fs.realpathSync(process.argv[1])) {
  const dir = path.resolve(process.env.TM_DATA || path.join(import.meta.dirname, '..', 'data-demo')), port = +(process.env.PORT || 8090); fs.rmSync(dir, { recursive: true, force: true });
  const { db, storage } = await openLocal(dir); await db.tx(() => fill(db));
  http.createServer(makeApp(db, { storage })).listen(port, '127.0.0.1', () => console.log(`\n  시험용 화면: http://localhost:${port}   (사용자 demo / 비밀번호 demo1234)\n  가상 데이터이며, 다시 실행하면 처음으로 돌아갑니다. (${today()})\n`));
}
