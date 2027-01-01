import { h, px, Grid, text, lookup, combo, date, check, radios, label, btn, tbtn, group, tabStrip, form, api, qs, guard, store, today, ymd, dt12, money, drag, alertBox, confirmBox, promptBox, openWin, saveExcel, printTable, toast, validDate } from './ui.js';
import { icon } from './icons.js';
import { S, names, coded, staff, CALL, STATES, notYet, callOut } from './state.js';
import { openCustomer } from './customer-win.js';
import { openReceipt } from './receipt-win.js';
import { findStaff, contactList, productView, findDept, quoteCheck } from './subwins.js';
import { ctiSettings } from './admin.js';

const F1 = ['분류C', '담당사원', '거래처명', '모거래처', '사업자번호', '대표자', '담당자', '전화번호', '팩스번호', '핸드폰', '이메일', '본사주소|주소', '본사주소|상세주소', '관리중지일', '분류A', '분류B', '종목', '납품주소', '납품상세', '특이사항', '업태'];
const DATES = ['등록일자', '관리중지일', '매출기간', '계약일자', '납품예정일', '최초납품일', '최초등록일', '조건없음', '수정기간', '삭제기간'];
const RF1 = ['거래처명', '전화번호', '업체담당자', '접수자', '처리자', '접수일자', '접수내용', '처리내용', '상태', '거래처명+처리내용', '접수내용+처리내용'];
const RF2 = ['접수내용', '처리내용', '거래처명', '전화번호', '업체담당자', '접수자', '처리자', '상태', '거래처명+처리내용', '접수내용+처리내용'];
const RED = '#ffa2a2', PINK = '#ffceff', BLUE = '#aad5ff';
const endColor = e => { if (!validDate(e)) return ''; const d = Math.round((new Date(today()) - new Date(e)) / 864e5); return d > 30 ? RED : d > 0 ? PINK : d >= -30 ? BLUE : ''; };

export const callColor = r => (r.call_status === '부재중' ? '#80ff80' : r.call_status === '통화완료' ? '#ffff80' : '');

export function customerPage(view) {
  const page = h('div.page'); view.append(h('div.scx', {}, page)); let all = [], queried = false;
  // ── 위쪽 도구줄 ──
  const bXls = tbtn('excel', '엑셀[F9]', { x: 15, dis: true }, () => excel()), bPrt = tbtn('print', '인쇄[F10]', { x: 91 }, () => print_());
  const bEdit = tbtn('edit', '수정[F7]', { r: 88, dis: true }, () => edit()), bDel = tbtn('del', '삭제[F8]', { r: 7, dis: true }, () => del());
  page.append(h('div.bar', { style: px({ top: 0 }) }, bXls, bPrt, btn('A/S메뉴얼', { r: 329, y: 8, w: 80, h: 21, g3: 1 }, () => manual()), tbtn('find', '조회[F3]', { r: 247 }, () => query()), tbtn('add', '추가[F5]', { r: 168 }, () => add()), bEdit, bDel));
  // ── 검색조건 ──
  const enter = () => query();
  const mods = cls => [{ v: '', t: '<모듈전체>' }, ...new Set(S.modules.filter(m => m.product === cls && m.module).map(m => m.module))];
  const { F } = form(page, {
    svc: combo({ x: 85, y: 44, w: 113, list: () => [{ v: '', t: '모듈구분없음' }, ...names('서비스분류')] }), cls: combo({ x: 200, y: 44, w: 94, list: () => [{ v: '', t: '<분류전체>' }, ...names('유지보수분류')] }),
    mod: combo({ x: 295, y: 44, w: 103, list: () => mods(F.cls.get()) }),
    dateField: combo({ x: 14, y: 69, w: 90, lab: 1, list: DATES }), from: date({ x: 106, y: 69, w: 90 }), to: date({ x: 106, y: 92, w: 90 }),
    stopped: check({ x: 14, y: 120, t: '중지업체만' }), bal: check({ x: 101, y: 120, t: '외상잔액표시' }), mobileOk: check({ x: 198, y: 120, t: '올바른 휴대폰' }), hideRecv: check({ x: 301, y: 120, t: '접수화면숨기기' }),
    mgr: lookup({ r: 115, y: 45, w: 134, clear: 1, enter, tip: '담당사원', find: async f => { const u = await findStaff(f.get()); if (u) f.set(u.name); } }), dept: lookup({ r: 3, y: 45, w: 110, clear: 1, enter, tip: '담당부서', find: async f => { const d = await findDept(); if (d) f.set(d); } }),
    f1: combo({ r: 230, y: 67, w: 87, lab: 1, list: ['통합검색', ...F1] }), q1: lookup({ r: 56, y: 67, w: 172, clear: 1, enter, find: async f => { const v = await promptBox('검색할 값을 입력하세요!', F.f1.get(), f.get()); if (v !== null) { f.set(v); query(); } } }), o1: combo({ r: 3, y: 67, w: 51, lab: 1, list: ['포함', '앞'] }),
    f2: combo({ r: 230, y: 89, w: 87, lab: 1, list: F1 }), q2: text({ r: 56, y: 89, w: 172, clear: 1, enter, ph: '___-__-_____' }), o2: combo({ r: 3, y: 89, w: 51, lab: 1, list: ['포함', '앞'] }),
    f3: combo({ r: 230, y: 111, w: 87, lab: 1, list: F1 }), q3: text({ r: 56, y: 111, w: 172, clear: 1, enter }), o3: combo({ r: 3, y: 111, w: 51, lab: 1, list: ['포함', '앞'] }),
  });
  const legend = h('div.abs', { style: { ...px({ left: 316, top: 60, width: 110, height: 52 }), border: '1px solid #828790', padding: '1px', lineHeight: '16px' } }, [['종료후 30일 이후', RED], ['종료후 30일 이전', PINK], ['종료전 30일 이전', BLUE]].map(([t, c]) => h('div', { style: { background: c, height: '16px', paddingLeft: '3px', whiteSpace: 'pre' } }, t)));
  const rng = (y, t, unit, tx) => { let base = new Date(); const set = (k, now) => { if (now) base = new Date(); else base = unit === 'y' ? new Date(base.getFullYear() + k, 0, 1) : new Date(base.getFullYear(), base.getMonth() + k, 1); const Y = base.getFullYear(), M = base.getMonth(); F.from.set(ymd(unit === 'y' ? new Date(Y, 0, 1) : new Date(Y, M, 1))); F.to.set(ymd(unit === 'y' ? new Date(Y, 11, 31) : new Date(Y, M + 1, 0))); }; return [label(tx, 199, y + 10, 'l'), btn('<', { x: 227, y, w: 23, h: 21 }, () => set(-1)), btn(t, { x: 251, y, w: 33, h: 21 }, () => set(0, 1)), btn('>', { x: 285, y, w: 23, h: 21 }, () => set(1))]; };
  const grp = group('검색값이 있는경우', 0, 71, 126, 60, 1); grp.style.left = ''; grp.style.right = '326px'; const per = radios({ items: [['ignore', '기간 무시', 9, 6], ['in', '기간 내 검색', 9, 28]] }); grp.append(per.el);
  page.append(h('div.lbox', { style: px({ left: 14, top: 44, width: 69 }) }, '서비스분류'), h('div.lbox', { style: px({ right: 252, top: 45, width: 65 }) }, '담당자'), ...rng(68, '금년', 'y', '부터'), ...rng(91, '금월', 'm', '까지'), legend, grp);
  const sync = () => { const on = !!F.cls.get(); F.mod.el.classList.toggle('hide', !on); legend.classList.toggle('hide', on); };
  F.cls.on(() => { F.mod.set(''); sync(); }); per.set('ignore'); for (const [k, v] of Object.entries({ svc: '', cls: '', mod: '', dateField: '등록일자', from: today(), to: today(), f1: '통합검색', f2: '사업자번호', f3: '전화번호', o1: '포함', o2: '포함', o3: '포함' })) F[k].set(v); sync();
  F.f2.on(v => { F.q2.input.placeholder = v === '사업자번호' ? '___-__-_____' : ''; });

  // ── 상태 탭 ──
  const tabs = tabStrip(['전 체', ...names('고객상태')], { x: 0, y: 141, hgt: 24, gap: 6, on: () => setTimeout(filter) }); tabs.el.style.paddingRight = '70px'; page.append(tabs.el);
  const scrollTab = d => tabs.el.scrollBy({ left: d * 160, behavior: 'smooth' });
  page.append(h('div.abs', { style: { ...px({ right: 3, top: 142, height: 22, paddingLeft: 4 }), display: 'flex', gap: '2px', background: '#bfdbff' } }, h('button.db', { style: px({ height: 18 }), onclick: () => scrollTab(-1) }, icon('prev')), h('button.db', { style: px({ height: 18 }), onclick: () => scrollTab(1) }, icon('next'))));
  const filter = () => { const s = tabs.cur ? names('고객상태')[tabs.cur - 1] : ''; const r = s ? all.filter(x => x.status === s) : [...all]; grid.set(r); cnt.set(r.length); btns(); };

  // ── 고객 목록 ──
  const grid = new Grid({ key: 'cust', headH: 42, rh: 43, check: true, ckx: 17, clip: true, style: { left: 0, right: 0, top: 165, bottom: 300 }, rowBg: r => endColor(r.end_date), dbl: () => edit(), pick: () => btns(),
    columns: [{ k: 'class_c', t: '분류C', w: 41 }, { k: 'manager', t: '담당사원', w: 56 }, { k: 'status', t: '고객상태', w: 185, al: 'c' }, { k: 'reg_date', t: '등록일자', w: 71, ty: 'd' }, { k: 'name', t: '거래처명', w: 123 }, { k: 'parent_name', t: '모거래처', w: 91 }, { k: 'biz_no', t: '사업자번호', w: 76, ph: '    -  -' }, { k: 'ceo', t: '대표자', w: 61 }, { k: 'contact', t: '담당자', w: 51 }, { k: 'tel', t: '전화번호', w: 81 }, { k: 'fax', t: '팩스번호', w: 81 }, { k: 'mobile', t: '핸드폰', w: 91 }, { k: 'email', t: '이메일', w: 121 },
      { k: 'zip', t: '우편번호', g: '본사주소', w: 61, al: 'c' }, { k: 'addr', t: '주소', g: '본사주소', w: 124 }, { k: 'addr2', t: '상세주소', g: '본사주소', w: 82 }, { k: 'dzip', t: '우편번호', g: '납품주소', w: 61, al: 'c' }, { k: 'balance', t: '외상잔액', w: 90, ty: 'n', hide: true }, { k: 'created_by', t: '최초입력자', w: 115 }, { k: 'updated_by', t: '최종수정자', w: 66 }, { k: 'stop_date', t: '관리중지일', w: 70, ty: 'd' }, { k: 'code', t: '고객번호', w: 78, al: 'c' }, { k: 'dept', t: '담당부서', w: 81 }, { k: 'class_a', t: '분류A', w: 41 }, { k: 'class_b', t: '분류B', w: 41 }, { k: 'biz_item', t: '종목', w: 101 }, { k: 'first_sales', t: '최초영업자', w: 69 }],
    menu: () => [{ t: '현재라인 고객복사(R)', ic: 'copy', fn: copy }, '-', { t: '선택자료작업지시(S)', fn: order }, { t: '관리제품보기(T)', fn: () => need() && productView(grid) }, '-', { t: '일괄변경(U)', sub: [...[['거래처분류A 일괄변경(A)', 'class_a', () => coded('분류A')], ['거래처분류B 일괄변경(B)', 'class_b', () => coded('분류B')], ['거래처분류C 일괄변경(C)', 'class_c', () => coded('분류C')], ['거래처담당자 일괄변경(V)', 'manager', staff], ['고객상태 일괄변경(W)', 'status', () => names('고객상태')]].map(([t, k, l]) => ({ t, fn: () => bulk(t, k, l) })), '-', ...[['관리중지일(X)', 'stop_date'], ['납품예정일(Y)', 'delivery_due'], ['최초납품일(Z)', 'first_delivery']].map(([t, k]) => ({ t, fn: () => bulk(t, k) }))] }, '-',
      { t: '명함목록(V)', fn: guard(() => need() && contactList(grid)) }, { t: '거래내역(W)', fn: () => notYet('거래내역(거래처원장)') }, '-', { t: '문자보내기(X)', fn: () => need() && callOut('smsUrl', '문자보내기', { tel: grid.row.mobile || grid.row.tel }) }, '-', { t: '검색(Y)', ic: 'filter', key: 'Ctrl+F', fn: () => grid.search() }, '-', { t: '틀고정(Z)', fn: () => grid.freeze() }, ...(F.dateField.get() === '삭제기간' && grid.row ? ['-', { t: '삭제 취소(복원)', fn: restore }] : [])],
  }); page.append(grid.el);
  const need = () => grid.row || (alertBox('고객을 먼저 조회해서 선택하세요.'), null);
  const btns = () => { const on = !!grid.row, del_ = F.dateField.get() === '삭제기간'; bXls.disabled = !grid.rows.length; bEdit.disabled = bDel.disabled = !on || (queried && del_); };
  const query = guard(async keep => {
    const p = Object.fromEntries(['svc', 'cls', 'mod', 'dateField', 'from', 'to', 'mgr', 'dept', 'f1', 'q1', 'o1', 'f2', 'q2', 'o2', 'f3', 'q3', 'o3', 'stopped', 'mobileOk'].map(k => [k, F[k].get()])); p.period = per.get(); all = await api('GET', '/customers' + qs(p)); queried = true; const id = keep === true && grid.row?.id; filter(); if (id) { const i = grid.rows.findIndex(r => r.id === id); if (i >= 0) { grid.goto(i, grid.cc); grid.show(); } } else grid.el.focus();
  });
  const add = guard(async () => { await openCustomer(null, {}).wait; if (queried) query(true); });
  const edit = guard(async () => { const r = need(); if (!r || r.deleted_at) return; const ids = grid.rows.map(x => x.id); const w = await openCustomer(r.id, { nav: ids }); await w.wait; query(true); });
  const del = guard(async () => { const r = need(); if (!r) return; const l = grid.picked(); if (!(await confirmBox(l.length > 1 ? `선택한 ${l.length}개 고객을 삭제할까요?` : `[${l[0].name}] 고객을 삭제할까요?`, '삭제'))) return; for (const x of l) await api('DELETE', '/customers/' + x.id); toast('삭제했습니다. 등록일자를 [삭제기간]으로 바꿔 조회하면 복원할 수 있습니다.'); query(true); });
  const restore = guard(async () => { await api('POST', `/customers/${grid.row.id}/restore`, {}); toast('복원했습니다.'); query(); });
  const copy = guard(async () => { const r = need(); if (!r) return; await openCustomer(null, { copyFrom: r.id }).wait; query(true); });
  const excel = () => saveExcel('고객관리', grid.table()); const print_ = () => (grid.rows.length ? printTable('고객관리', grid.table()) : alertBox('인쇄할 자료가 없습니다.'));
  const manual = () => (S.settings.asManualUrl ? window.open(S.settings.asManualUrl, '_blank', 'noopener') : alertBox('A/S메뉴얼 주소가 등록되지 않았습니다.\n시스템관리 > 환경설정 > CTI환경설정에서 등록할 수 있습니다.', 'A/S메뉴얼'));
  const bulk = guard(async (t, k, list) => {
    if (!need()) return; const rows = grid.picked(); const title = t.replace(/\(\w\)$/, ''); const w = openWin({ title, w: 330, h: 150, buttons: 'x' });
    const f = list ? combo({ x: 90, y: 24, w: 210, list: list() }) : date({ x: 90, y: 24, w: 110 }); w.ct.append(label('바꿀 값', 84, 34), f.el, h('div.lb', { style: px({ left: 20, top: 56 }) }, `선택한 고객 ${rows.length}건에 적용합니다.`), btn('확인', { x: 140, y: 84, w: 76, h: 22 }, async () => { if (!(await confirmBox(`${rows.length}건의 ${title}을(를) [${f.get() || '빈 값'}](으)로 바꿀까요?`))) return; await api('POST', '/customers-bulk', { ids: rows.map(r => r.id), set: { [k]: f.get() } }); w.close(); query(true); }), btn('취소', { x: 224, y: 84, w: 76, h: 22 }, () => w.close())); f.input.focus();
  });
  const order = guard(async () => {
    if (!need()) return; const rows = grid.picked(); const w = openWin({ title: '선택자료작업지시', w: 420, h: 250, buttons: 'x' }); const who = combo({ x: 90, y: 16, w: 160, c: 'y', list: staff }), tx = h('textarea.ta', { style: px({ left: 90, top: 44, width: 305, height: 110 }) });
    w.ct.append(label('담당사원', 84, 26), who.el, label('작업내용', 84, 54), tx, h('div.lb', { style: px({ left: 90, top: 162 }) }, `선택한 고객 ${rows.length}건을 접수목록(미처리)에 등록합니다.`), btn('지시', { x: 236, y: 184, w: 76, h: 22 }, async () => { if (!who.get()) return alertBox('담당사원을 선택하세요.'); await api('POST', '/work-orders', { ids: rows.map(r => r.id), handler: who.get(), content: tx.value }); w.close(); toast('작업을 지시했습니다.'); loadR(); }), btn('취소', { x: 319, y: 184, w: 76, h: 22 }, () => w.close()));
  });

  // ── 아래 접수 화면 ─────────────────────────────────────
  const low = h('div.abs', { style: px({ left: 0, right: 0, bottom: 0 }) }); page.append(low); const top_ = h('div.abs', { style: { ...px({ left: 0, right: 0, top: 0, height: 37 }), background: 'linear-gradient(#e2ebfa,#e3edf9 4px,#e9f2fb)', borderBottom: '1px solid #c1c1c1' } });
  const selTel = () => (document.activeElement === rg.el || !grid.row ? rg.row?.tel : grid.row?.tel) || rg.row?.tel;
  const cb = (t, i, fn) => h('button.cb1', { style: px({ left: 144 + 81 * i, top: 6 }), onclick: fn }, icon('go'), t);
  const cnt = text({ r: 78, y: 7, w: 70, c: 'c', ro: 1 }); cnt.set('0'); cnt.input.style.textAlign = 'center';
  top_.append(h('div.pn', { style: px({ left: 5, top: 5, width: 134 }) }, S.me.phone || '번호 미등록'), cb('전화걸기', 0, guard(async () => { const t = await promptBox('전화를 걸 번호를 입력하세요.', '전화걸기', selTel() || ''); if (t) callOut('ctiDial', '전화걸기', { tel: t }); })), cb('전화받기', 1, () => callOut('ctiAnswer', '전화받기')), cb('당겨받기', 2, () => callOut('ctiPickup', '당겨받기')), cb('돌려주기', 3, guard(async () => { if (!S.settings.ctiTransfer) return callOut('ctiTransfer', '돌려주기'); const t = await promptBox('돌려줄 내선번호를 입력하세요.', '돌려주기'); if (t) callOut('ctiTransfer', '돌려주기', { tel: t }); })), cb('착신전환', 4, guard(async () => { if (!S.settings.ctiForward) return callOut('ctiForward', '착신전환'); const t = await promptBox('착신전환할 번호를 입력하세요.', '착신전환'); if (t) callOut('ctiForward', '착신전환', { tel: t }); })), cb('휴식설정', 5, () => callOut('ctiRest', '휴식설정')),
    h('div.lbox', { style: px({ right: 150, top: 7, width: 59 }) }, '조회수'), cnt.el, btn('견적확인', { r: 1, y: 6, w: 70, h: 22, g3: 1 }, () => quoteCheck(grid.row)));
  const bar = h('div.abs', { style: { ...px({ left: 0, right: 0, top: 37, height: 31 }), background: 'linear-gradient(#e1e4f7,#fdfdfe 24px)' } }); const sp = h('div.sp.h', { style: { ...px({ left: 0, right: 0, top: 33 }), background: 'none' } }); let rstate = '미처리', limit = store.get('recvLimit', 500), auto = store.get('recvAuto', true), cut = store.get('recvCut', 0), last = '', total = 0, cti = 0;
  const go = () => loadR(); const R = form(bar, {
    kind: combo({ x: 64, y: 6, w: 90, list: [{ v: '', t: '<전체>' }, ...CALL] }), call: combo({ x: 160, y: 6, w: 81, list: ['전체콜', '부서콜', '사원콜'] }), f1: combo({ x: 253, y: 5, w: 80, lab: 1, al: 'l', list: RF1 }), q1: text({ x: 335, y: 5, w: 120, clear: 1, enter: go }),
    f2: combo({ x: 460, y: 5, w: 80, lab: 1, al: 'l', list: RF2 }), q2: text({ x: 542, y: 5, w: 120, clear: 1, enter: go }), cs: combo({ x: 669, y: 5, w: 85, list: ['상태전체', '부재중콜', '부재중제외', '통화완료제외'] }), noPop: check({ x: 762, y: 9, t: '콜표시중지' }), voice: check({ x: 862, y: 9, t: '음성' }),
  }).F; for (const [k, v] of Object.entries({ kind: '', call: '전체콜', f1: '거래처명', f2: '접수내용', cs: '상태전체', noPop: store.get('noPop', false), voice: store.get('voice', false) })) R[k].set(v);
  for (const k of ['kind', 'call', 'cs', 'q1', 'q2']) R[k].on(go); R.noPop.on(v => store.set('noPop', v)); R.voice.on(v => store.set('voice', v));
  bar.append(label('접수구분', 13, 16, 'l'), h('button.tb', { style: px({ right: 6, top: 4 }), onclick: guard(() => newReceipt()) }, icon('go'), h('span', { style: { marginLeft: '2px' } }, '접수추가')));
  const vts = [...STATES, '전체']; let vy = 7; const vt = vts.map(n => { const hh = n.length > 2 ? 52 : 38.6; const el = h('div.vt' + (n === rstate ? '.on' : ''), { style: px({ top: vy, height: hh }), onclick: () => { rstate = n; vt.forEach((v, i) => v.classList.toggle('on', vts[i] === n)); loadR(); } }, n); vy += hh; return el; });
  const rg = new Grid({ key: 'recv', zebra: true, rh: 46, check: true, ckx: 20, style: { left: 27, right: 0, top: 68, bottom: 0 }, dbl: r => openR(r), del: () => delR(),
    columns: [{ k: 'received_at', t: '접수일자', w: 151, f: r => dt12(r.received_at), raw: 1 }, { k: 'customer_name', t: '거래처명', w: 148 }, { k: 'tel', t: '전화번호', w: 91 }, { k: 'call_status', t: '상태', w: 66, bg: callColor }, { k: 'contact', t: '담당자', w: 72 }, { k: 'module', t: '모듈', w: 69 }, { k: 'detail', t: '상세', w: 47 }, { k: 'content', t: '접수사항', w: 338, one: 1 }, { k: 'receiver', t: '접수자', w: 54, bg: () => '#ffff80' }, { k: 'handler', t: '처리자', w: 54 }, { k: 'answer', t: '답변', w: 380, one: 1 }, { k: 'has_file', t: '', ic: 'clip', w: 31, al: 'c', noSort: 1, f: r => (r.has_file ? icon('clip') : '') }, { k: 'updated_at', t: '최종수정일', w: 151, f: r => dt12(r.updated_at), raw: 1 }, { k: 'result', t: '접수결과', w: 61 }],
    foot: () => ({ _: total, received_at: [last ? `${last}시에 갱신` : '', 'gr c'], customer_name: [`총레코드 = [${total}]`, 'w c'], content: [cti ? 'CID서버에 접속완료!' : 'CID서버 미연결', 'w c'] }),
    menu: () => [{ t: '새로고침', fn: loadR }, { t: '접수처리', dis: !rg.row, sub: STATES.slice(1).map(s => ({ t: s, fn: () => setState(s) })) }, { t: '현재라인삭제', key: 'Ctrl+D', dis: !rg.row, fn: () => delR() }, '-', { t: '통화녹취듣기', dis: true }, '-', { t: '검색', ic: 'filter', key: 'Ctrl+F', fn: () => rg.search() }, { t: '거래내역', fn: () => notYet('거래내역(거래처원장)') }, '-',
      { t: '엑셀저장', sub: [{ t: '접수답변 문자열조정', fn: cutSet }, { t: '엑셀저장', fn: guard(saveR) }] }, '-', { t: '출력레코드갯수지정', fn: limitSet }, { t: '50초마다 갱신', checked: auto, fn: () => { auto = !auto; store.set('recvAuto', auto); } }, '-', { t: 'CTI재접속', fn: () => window.dispatchEvent(new Event('tm-reconnect')) }, { t: 'CTI환경설정', fn: () => ctiSettings() }],
  }); const vtb = h('div.vtb', {}, vt); low.append(top_, bar, sp, vtb, rg.el);
  const loadR = guard(async () => { const p = { state: rstate, kind: R.kind.get(), call: R.call.get(), cs: R.cs.get(), f1: R.f1.get(), q1: R.q1.get(), f2: R.f2.get(), q2: R.q2.get(), limit }; const d = await api('GET', '/receipts' + qs(p)); total = d.total; cti = d.cti; last = new Date().toTimeString().slice(0, 8); rg.set(d.rows, true); });
  const openR = guard(async r => { const w = await openReceipt(r.id); w.wait.then(loadR); });
  const newReceipt = async () => { const w = await openReceipt(null, { customer_id: grid.row?.id }); w.wait.then(loadR); };
  const setState = guard(async s => { const l = rg.picked(); if (!l.length) return; if (l.length > 1 && !(await confirmBox(`선택한 ${l.length}건을 [${s}](으)로 옮길까요?`))) return; await api('POST', '/receipts-state', { ids: l.map(r => r.id), state: s }); rg.checked.clear(); loadR(); });
  const delR = guard(async () => { const r = rg.row; if (!r || !(await confirmBox(`[${r.customer_name}] ${dt12(r.received_at)} 접수를 삭제할까요?`, '현재라인삭제'))) return; await api('DELETE', '/receipts/' + r.id); loadR(); });
  const cutSet = guard(async () => { const v = await promptBox('엑셀로 저장할 때 접수사항과 답변을 몇 글자까지 넣을까요?\n0을 넣으면 전체를 저장합니다.', '접수답변 문자열조정', String(cut)); if (v !== null) { cut = Math.max(0, parseInt(v, 10) || 0); store.set('recvCut', cut); } });
  const limitSet = guard(async () => { const v = await promptBox('한 번에 보여줄 레코드 갯수를 입력하세요. (최대 50000)', '출력레코드갯수지정', String(limit)); if (v !== null) { limit = Math.min(50000, Math.max(1, parseInt(v, 10) || 500)); store.set('recvLimit', limit); loadR(); } });
  const saveR = () => { const t = rg.table(); const ix = ['접수사항', '답변'].map(x => t.head.indexOf(x)); const fi = t.head.indexOf('첨부'); t.head.push('처리상태', '접수구분'); t.rows.forEach((r, i) => { r[fi] = rg.rows[i].has_file ? 'O' : ''; ix.forEach(k => { const s = String([rg.rows[i].content, rg.rows[i].answer][ix.indexOf(k)] ?? ''); r[k] = cut ? s.slice(0, cut) : s.slice(0, 32000); }); r.push(rg.rows[i].state, rg.rows[i].kind); }); return saveExcel('접수목록', t); };

  // ── 화면 나누기 ──
  let lowH = store.get('lowH', 0); const layout = () => { const H = page.clientHeight || 800; const hide = F.hideRecv.get(); const L = hide ? 37 : Math.max(120, Math.min(H - 230, lowH || Math.max(Math.round(H * .394), Math.min(330, H - 310)))); low.style.height = L + 'px'; grid.el.style.bottom = L + 'px';[bar, rg.el, sp, vtb].forEach(x => x.classList.toggle('hide', hide)); const need = 361, k = Math.min(1, Math.max(.78, (L - 74) / need)); let y = 7; vt.forEach((v, i) => { const hh = (vts[i].length > 2 ? 52 : 38.6) * k; v.style.top = y + 'px'; v.style.height = hh + 'px'; y += hh; }); };
  drag(sp, () => { const s = low.clientHeight; return (dx, dy) => { lowH = s - dy; store.set('lowH', lowH); layout(); }; }); F.hideRecv.on(layout); new ResizeObserver(layout).observe(page);
  F.bal.on(v => { grid.cols.find(c => c.k === 'balance').hide = !v; grid.head(); grid.body(); }); tabs.go(0, true); layout(); loadR();
  let t = 0; const timer = setInterval(() => { if (auto && ++t >= (+S.settings.refreshSec || 50)) { t = 0; if (!document.hidden) loadR(); } }, 1000); let deb; window.addEventListener('tm-receipts', () => { clearTimeout(deb); deb = setTimeout(loadR, 400); });
  return { keys: { F3: query, F5: add, F7: edit, F8: del, F9: () => !bXls.disabled && guard(excel)(), F10: print_ }, noPop: () => R.noPop.get(), voice: () => R.voice.get(), show() { layout(); grid.body(); rg.body(); }, stop: () => clearInterval(timer), query };
}
