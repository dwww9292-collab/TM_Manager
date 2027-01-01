import { now, today } from './db.js';

// 검색항목 → DB 컬럼 (원본 콤보와 같은 순서)
const FIELDS = {
  분류C: ['c.class_c'], 담당사원: ['c.manager'], 거래처명: ['c.name', 'c.short_name'], 모거래처: ['p.name'],
  사업자번호: ['#c.biz_no'], 대표자: ['c.ceo'], 담당자: ['c.contact', 'c.sub_contact'], 전화번호: ['#c.tel'], 팩스번호: ['#c.fax'],
  핸드폰: ['#c.mobile'], 이메일: ['c.email'], '본사주소|주소': ['c.addr'], '본사주소|상세주소': ['c.addr2'], 관리중지일: ['c.stop_date'],
  분류A: ['c.class_a'], 분류B: ['c.class_b'], 종목: ['c.biz_item'], 납품주소: ['c.daddr'], 납품상세: ['c.daddr2'], 특이사항: ['c.remark'], 업태: ['c.biz_type'],
};
FIELDS.통합검색 = [...new Set(Object.values(FIELDS).flat()), 'c.code'];

const DATES = {
  등록일자: 'c.reg_date', 관리중지일: 'c.stop_date', 계약일자: 'c.contract_date', 납품예정일: 'c.delivery_due', 최초납품일: 'c.first_delivery',
  최초등록일: 'substr(c.created_at,1,10)', 수정기간: 'substr(c.updated_at,1,10)', 삭제기간: 'substr(c.deleted_at,1,10)',
};
const esc = s => s.replace(/[\\%_]/g, m => '\\' + m);

function term(field, value, op) {
  const cols = FIELDS[field] || FIELDS.통합검색;
  const digits = value.replace(/[-\s]/g, '');
  const isNum = /^\d+$/.test(digits);
  const parts = [], args = [];
  for (const col of cols) {
    if (col[0] === '#') {
      if (!isNum) { if (cols.length === 1) { parts.push(`${col.slice(1)} LIKE ? ESCAPE '\\'`); args.push((op === '앞' ? '' : '%') + esc(value) + '%'); } continue; }
      parts.push(`replace(${col.slice(1)},'-','') LIKE ?`);
      args.push((op === '앞' ? '' : '%') + digits + '%');
    } else { parts.push(`${col} LIKE ? ESCAPE '\\'`); args.push((op === '앞' ? '' : '%') + esc(value) + '%'); }
  }
  return [`(${parts.join(' OR ') || '0'})`, args];
}

export function listCustomers(db, p) {
  const where = [], args = [];
  const add = (sql, ...a) => { where.push(sql); args.push(...a); };
  const deletedView = p.dateField === '삭제기간';
  add(deletedView ? "c.deleted_at<>''" : "c.deleted_at=''");

  const terms = [1, 2, 3].map(i => [p[`f${i}`], String(p[`q${i}`] || '').trim(), p[`o${i}`]]).filter(x => x[1]);
  const hasValue = terms.length || p.mgr || p.dept;
  for (const [f, v, o] of terms) { const [sql, a] = term(f, v, o); add(sql, ...a); }
  if (p.mgr) add('c.manager=?', p.mgr);
  if (p.dept) add('c.dept=?', p.dept);

  const useDate = p.dateField !== '조건없음' && !(hasValue && p.period !== 'in');
  if (useDate && p.from && p.to) {
    if (p.dateField === '매출기간') {
      add(`EXISTS(SELECT 1 FROM product_orders o WHERE o.customer_id=c.id AND o.contract_date BETWEEN ? AND ?)`, p.from, p.to);
    } else add(`${DATES[p.dateField] || 'c.reg_date'} BETWEEN ? AND ?`, p.from, p.to);
  }
  if (p.svc) add(`EXISTS(SELECT 1 FROM product_orders o, json_each(coalesce(o.items,'[]')) i WHERE o.customer_id=c.id AND json_extract(i.value,'$.product')=?)`, p.svc);
  if (p.cls) add('EXISTS(SELECT 1 FROM product_bases b WHERE b.customer_id=c.id AND b.cls=?)', p.cls);
  if (p.mod) add(`EXISTS(SELECT 1 FROM product_orders o, json_each(coalesce(o.items,'[]')) i WHERE o.customer_id=c.id AND json_extract(i.value,'$.module')=?)`, p.mod);
  if (p.stopped === '1') add("c.stop_date<>''");
  if (p.mobileOk === '1') add("replace(c.mobile,'-','') GLOB '01[016789][0-9][0-9][0-9][0-9][0-9][0-9][0-9]*' AND length(replace(c.mobile,'-','')) BETWEEN 10 AND 11");

  return db.all(`SELECT c.id,c.code,c.reg_date,c.status,c.class_a,c.class_b,c.class_c,c.first_sales,c.dept,c.manager,c.stop_date,
      c.name,coalesce(p.name,c.name) parent_name,c.biz_no,c.ceo,c.contact,c.tel,c.fax,c.mobile,c.email,c.zip,c.addr,c.addr2,c.dzip,
      c.biz_item,c.balance,c.created_by,c.updated_by,c.deleted_at,
      (SELECT max(CASE WHEN b.paid_end>coalesce(b.free_end,'') THEN b.paid_end ELSE b.free_end END) FROM product_bases b WHERE b.customer_id=c.id) end_date
    FROM customers c LEFT JOIN customers p ON p.code=c.parent_code AND p.code<>'' AND p.deleted_at=''
    WHERE ${where.join(' AND ')} ORDER BY c.reg_date, c.id`, ...args);
}

export function nextCode(db, date = today()) {
  const pre = date.slice(2).replace(/-/g, '') + '-';
  const last = db.one('SELECT code FROM customers WHERE code LIKE ? ORDER BY length(code) DESC, code DESC LIMIT 1', pre + '%')?.code;
  return pre + String((last ? parseInt(last.slice(pre.length), 10) || 0 : 0) + 1).padStart(3, '0');
}

export const normDate = v => {
  if (v == null || v === '') return '';
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  const s = String(v).trim();
  const m = s.match(/^(\d{4})\D{0,2}(\d{1,2})\D{0,2}(\d{1,2})/);
  return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
};
export const normDateTime = v => {
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 19).replace('T', ' ');
  const s = String(v ?? '').trim();
  const d = normDate(s);
  if (!d) return '';
  const m = s.slice(8).match(/(오전|오후|AM|PM)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!m) return d + ' 00:00:00';
  let h = +m[2];
  const ap = (m[1] || m[5] || '').toUpperCase();
  if ((ap === '오후' || ap === 'PM') && h < 12) h += 12;
  if ((ap === '오전' || ap === 'AM') && h === 12) h = 0;
  return `${d} ${String(h).padStart(2, '0')}:${m[3]}:${m[4] || '00'}`;
};

const DATE_COLS = new Set(['reg_date', 'contract_date', 'delivery_due', 'first_delivery', 'stop_date', 'birth', 'join_date', 'leave_date', 'wedding']);
const clean = row => {
  const o = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined || v === null || v === '') continue;
    const x = DATE_COLS.has(k) ? normDate(v) : typeof v === 'string' ? v.trim() : v;
    if (x !== '' && !/^[-\s_:]+$/.test(String(x))) o[k] = x;
  }
  return o;
};

// 원본 프로그램에서 저장한 엑셀을 불러옵니다. 고객번호가 같으면 갱신하고, 없으면 새로 등록합니다.
export function importRows(db, kind, rows, user) {
  const r = { inserted: 0, updated: 0, skipped: 0, unlinked: 0, errors: [] };
  const t = now();
  db.tx(() => {
    const byName = new Map(), dupName = new Set();
    const indexNames = () => { for (const c of db.all("SELECT id,name,short_name FROM customers WHERE deleted_at=''")) for (const k of new Set([c.name, c.short_name])) { if (!k) continue; if (byName.has(k) && byName.get(k) !== c.id) dupName.add(k); byName.set(k, c.id); } };
    if (kind !== 'customers') indexNames();
    const findCustomer = o => {
      if (o.customer_code) { const c = db.one('SELECT id FROM customers WHERE code=?', String(o.customer_code)); if (c) return c.id; }
      const nm = o.customer_name || o.company;
      if (nm && byName.has(nm) && !dupName.has(nm)) return byName.get(nm);
      const tel = String(o.tel || '').replace(/\D/g, '');
      if (tel.length >= 8) {
        const c = db.all("SELECT id,name FROM customers WHERE deleted_at='' AND (replace(tel,'-','')=? OR replace(mobile,'-','')=?) LIMIT 3", tel, tel);
        if (c.length === 1) return c[0].id;
        const same = c.find(x => x.name === nm); if (same) return same.id;
      }
      return null;
    };
    rows.forEach((raw, i) => {
      try {
        const o = clean(raw);
        if (kind === 'customers') {
          if (!o.name) { r.skipped++; return; }
          if (o.code) o.code = String(o.code);
          for (const [g, k] of [['분류A', 'class_a'], ['분류B', 'class_b'], ['분류C', 'class_c']]) if (o[k]) {
            const m = db.one("SELECT name FROM codes WHERE grp=? AND (name=? OR code||' '||name=?)", g, String(o[k]), String(o[k]));
            if (m) o[k] = m.name; else db.addCode(g, String(o[k]));
          }
          if (o.status) db.addCode('고객상태', o.status);
          const parentName = o.parent_name; delete o.parent_name;
          const ex = o.code ? db.one('SELECT id FROM customers WHERE code=?', o.code) : db.one("SELECT id FROM customers WHERE name=? AND biz_no=? AND deleted_at=''", o.name, o.biz_no || '');
          if (ex) { db.update('customers', ex.id, { ...o, updated_at: t, updated_by: o.updated_by || user.name }); r.updated++; } else {
            o.code ||= nextCode(db, o.reg_date || today());
            db.insert('customers', { status: '정상(수신동의)', reg_date: today(), short_name: o.name, parent_code: o.code, deleted_at: '', created_at: t, created_by: user.name, updated_at: t, updated_by: user.name, ...o });
            r.inserted++;
          }
          if (parentName && parentName !== o.name) {
            const p = db.all("SELECT code FROM customers WHERE name=? AND deleted_at='' LIMIT 2", parentName);
            if (p.length === 1 && o.code) db.run('UPDATE customers SET parent_code=? WHERE code=?', p[0].code, o.code);
          }
        } else if (kind === 'receipts') {
          o.received_at = normDateTime(raw.received_at);
          if (!o.received_at) { r.skipped++; return; }
          for (const k of ['updated_at', 'handled_at']) if (raw[k]) o[k] = normDateTime(raw[k]);
          if (db.one('SELECT id FROM receipts WHERE received_at=? AND tel=? AND customer_name=?', o.received_at, o.tel || '', o.customer_name || '')) { r.skipped++; return; }
          o.customer_id = findCustomer(o); if (!o.customer_id) r.unlinked++;
          o.state = (o.state || (o.handler || o.answer ? '처리' : '미처리')).replace(/^\d+\./, '');
          o.kind = (o.kind || '최초접수').replace(/^\d+\./, '');
          db.insert('receipts', { deleted_at: '', created_at: t, created_by: user.name, updated_at: o.received_at, updated_by: user.name, ...o });
          r.inserted++;
        } else if (kind === 'contacts') {
          if (!o.name) { r.skipped++; return; }
          const cid = findCustomer(o); if (!cid) { r.unlinked++; r.errors.push(`${i + 2}행: 고객을 찾지 못함 (${o.company || o.customer_code || '회사명 없음'})`); return; }
          const ex = db.one('SELECT id FROM contacts WHERE customer_id=? AND name=? AND mobile=?', cid, o.name, o.mobile || '');
          if (ex) { db.update('contacts', ex.id, { ...o, updated_at: t, updated_by: user.name }); r.updated++; } else {
            db.insert('contacts', { work: '근무', ...o, customer_id: cid, created_at: t, created_by: user.name, updated_at: t, updated_by: user.name }); r.inserted++;
          }
        } else throw new Error('알 수 없는 종류');
      } catch (e) { r.errors.push(`${i + 2}행: ${e.message}`); }
    });
  });
  r.errors = r.errors.slice(0, 100);
  return r;
}
