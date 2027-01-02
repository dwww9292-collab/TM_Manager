import { h, px, api, guard, alertBox, confirmBox, toast, openWin, topWin, showMenu, store, drag, closePop } from './ui.js';
import { icon } from './icons.js';
import { S, loadBoot, notYet } from './state.js';
import { customerPage } from './customer-list.js';
import { receiptPane } from './customer-win.js';
import { openReceipt, memoPad } from './receipt-win.js';
import { userAdmin, codeAdmin, ctiSettings, backupPath, backupNow, changePw, importExcel, importBundle } from './admin.js';

const app = document.getElementById('app');

// ── 로그인 / 첫 설정 ───────────────────────────────────
async function login(state) {
  const er = h('div.er'); const f = (k, t, o = {}) => h('div.r', {}, h('label', {}, t), h('input', { name: k, type: o.pw ? 'password' : 'text', autocomplete: o.ac || 'off', placeholder: o.ph || '', required: !!o.req, value: o.v || '' }));
  const box = h('div', { id: 'login' }); const show = (title, ...kids) => { box.replaceChildren(h('form', { onsubmit: submit }, h('h1', {}, title), ...kids)); box.querySelector('input:not([value])')?.focus(); };
  async function submit(e) { e.preventDefault(); er.textContent = ''; const d = Object.fromEntries(new FormData(e.target)); try { if (state.setup) { if (d.password !== d.again) { er.textContent = '비밀번호가 서로 다릅니다.'; return; } await api('POST', '/setup', d); } else { await api('POST', '/login', d); store.set('lastId', d.login_id); } location.reload(); } catch (x) { er.textContent = x.message; } }
  const ready = !state.checks || state.checks.every(k => k.ok);
  if (state.setup && !state.local && !state.hosted) show('TM 관리 시스템', h('p', {}, '아직 처음 설정을 하지 않았습니다. 서버로 쓰는 PC에서 http://localhost 로 접속해 관리자 계정을 먼저 만들어 주세요.'));
  else if (state.setup) show('처음 설정', state.checks ? h('div.chk', {}, state.checks.map(k => h('div' + (k.ok ? '' : '.no'), {}, h('b', {}, k.name), h('span', {}, k.msg)))) : null, h('p', {}, ready ? '관리자 계정을 만듭니다. 사원 계정은 로그인한 뒤 [시스템관리 > 사용자관리]에서 추가하세요.' : '위의 빨간 항목을 먼저 고친 다음 이 화면을 새로 고치세요.'), ...(!ready ? [] : [state.hosted && f('code', '설치 코드', { pw: 1, req: 1, ph: 'Vercel에 넣은 SETUP_CODE' }), f('companyName', '회사명', { req: 1 }), f('name', '이름', { req: 1 }), f('dept', '부서명'), f('phone', '내 070 번호', { ph: '070-0000-0000' }), f('login_id', '아이디', { req: 1, ac: 'username' }), f('password', '비밀번호', { pw: 1, req: 1, ac: 'new-password', ph: '영문·숫자 섞어 10자 이상' }), f('again', '비밀번호 확인', { pw: 1, req: 1, ac: 'new-password' }), h('p.er', {}, er), h('button', {}, '시작하기')]));
  else { show(`TM 관리 시스템${state.companyName ? ' - ' + state.companyName : ''}`, h('p', {}, ' '), f('login_id', '사용자', { req: 1, ac: 'username', v: store.get('lastId', '') }), f('password', '비밀번호', { pw: 1, req: 1, ac: 'current-password' }), h('p.er', {}, er), h('button', {}, 'LOGIN')); const i = box.querySelectorAll('input'); (i[0].value ? i[1] : i[0]).focus(); }
  document.body.append(box);
}

// ── 메뉴 (원본과 같은 구성. 함수가 없는 항목은 이번 범위 밖) ──
const MENU = [
  ['마이메뉴', 'book', []], ['기준정보관리', 'go', [['회사관리', null, 1], ['거래처관리', null, 1], ['물품관리', null, 1], ['프로젝트관리', null, 1]]], ['영업/구매자재/재고', 'go', [['영업판매', null, 1], ['구매관리', null, 1], ['세금계산서관리', null, 1], ['전자세금계산서', null, 1], ['수금결제관리', null, 1]]],
  ['고객관리', 'go', [['고객관리', () => go('cust')], ['명함관리'], ['고객관리작업용'], ['영업상담현황', () => go('recv')], ['고객관리리스트'], ['명함관리리스트'], ['고객관리현황', null, 1], ['유지보수관리', null, 1], ['기초정보등록', null, 1, [['코드관리', codeAdmin]]]]], ['그룹웨어', 'go', [['전자업무관리', null, 1], ['기초정보등록', null, 1]]],
  ['시스템관리', 'go', [['사용자관리', userAdmin], ['백업경로지정', backupPath], ['데이타백업', backupNow], ['환경설정', null, 1, [['코드관리', codeAdmin], ['CTI환경설정', ctiSettings], ['비밀번호변경', changePw]]], ['데이터관리', null, 1], ['년이월마감', null, 1], ['SMS관리', null, 1]]], ['엑셀자료등록', 'go', [['고객 엑셀등록', () => importExcel('customers')], ['접수 엑셀등록', () => importExcel('receipts')], ['명함 엑셀등록', () => importExcel('contacts')], ['원본자료 불러오기', importBundle]]],
];
let pages = {}, curPage = '', go = () => {};

function frame() {
  const out = guard(async () => { if (!(await confirmBox('로그아웃할까요?', '로그아웃'))) return; await api('POST', '/logout', {}); location.reload(); });
  // 주소줄
  const u = h('input', { value: store.get('url', 'www.naver.com'), spellcheck: false, onkeydown: e => { if (e.key === 'Enter') { const v = u.value.trim(); if (v) { store.set('url', v); window.open(/^https?:\/\//i.test(v) ? v : 'https://' + v, '_blank', 'noopener'); } } } });
  app.append(h('div.ad', {}, h('button.rb', { style: px({ left: 8 }), title: '이전 화면', onclick: () => go(curPage === 'cust' ? 'recv' : 'cust') }, icon('al')), h('button.rb', { style: px({ left: 39 }), title: '다음 화면', onclick: () => go(curPage === 'cust' ? 'recv' : 'cust') }, icon('ar')), h('div.u', {}, u, icon('dn')), h('button', { title: '새로고침', style: 'position:absolute;right:98px;top:11px;border:0;background:none;padding:0', onclick: () => location.reload() }, icon('undo')), h('button.lo', { onclick: out }, '로그아웃')));
  // 아이콘줄
  const T = [[10, 'person', '메신져'], [82, 'sms', 'SMS', 1], [155, 'fax', 'FAX', 1], [227, 'mail', '이메일', 0, () => { location.href = 'mailto:'; }], [297, 'calen', '전자업무'], [379, 'calc', '계산기', 0, () => calc()], [449, 'cam', '스크린'], [519, 'pc', '원격AS', 0, () => (S.settings.remoteUrl ? window.open(S.settings.remoteUrl, '_blank', 'noopener') : alertBox('원격AS 주소가 등록되지 않았습니다.\n시스템관리 > 환경설정 > CTI환경설정에서 등록할 수 있습니다.', '원격AS'))], [591, 'close', '종료', 1, out]];
  const tool = h('div.tool', {}, T.map(([x, ic, t, d, fn]) => h('button.ti', { style: px({ left: x }), onclick: fn || (() => notYet(t)) }, h('i', {}, icon(ic)), t, d ? Object.assign(icon('tri'), { style: 'display:inline-flex;margin-left:2px' }) : null)), h('div.vl', { style: px({ left: 667 }) }));
  const mb = h('button.nb', { style: { ...px({ left: 674, width: 60 }), display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }, onclick: () => { const r = mb.getBoundingClientRect(); const conv = l => l.map(([t, fn, , sub]) => ({ t, sub: sub ? conv(sub) : null, fn: () => (fn ? fn() : notYet(t)) })); showMenu(r.left, r.bottom, MENU.map(([t, , l]) => ({ t, dis: !l.length, sub: l.length ? conv(l) : null }))); } }, icon('go'), '메뉴', icon('tri')); tool.append(mb, h('div.vl', { style: px({ left: 738 }) }));
  // 1~10: 마이메뉴 단축버튼 (우클릭으로 지정)
  const all = []; const walk = l => l.forEach(([t, fn, , sub]) => { if (fn) all.push([t, fn]); if (sub) walk(sub); }); MENU.forEach(m => walk(m[2])); const sc = store.get('shortcut', { 1: '고객관리', 2: '영업상담현황' }); for (let i = 1; i <= 10; i++) { const b = h('button.nb', { style: px({ left: 743 + (i - 1) * 33, width: 30 }), title: (sc[i] || '지정 안 됨') + ' (우클릭으로 지정)', onclick: () => { const f = all.find(a => a[0] === sc[i]); f ? f[1]() : toast('우클릭해서 바로 열 메뉴를 지정하세요.'); }, oncontextmenu: e => { e.preventDefault(); showMenu(e.clientX, e.clientY, [...all.map(([t]) => ({ t, checked: sc[i] === t, fn: () => { sc[i] = t; store.set('shortcut', sc); b.title = t + ' (우클릭으로 지정)'; } }))]); } }, String(i)); tool.append(b); }
  app.append(tool);
  // 왼쪽(업무화면) + 오른쪽(메뉴)
  const left = h('div', { id: 'left' }), inner = h('div', { style: 'position:relative;height:100%;overflow:hidden' }), split = h('div', { id: 'split' }), right = h('div', { id: 'right' }); left.append(inner); app.append(left, split, right); let rw = store.get('rightW', 210);
  const lay = () => { right.style.width = rw + 'px'; right.style.display = rw ? '' : 'none'; split.style.right = rw + 'px'; left.style.right = rw + 7 + 'px'; }; lay(); drag(split, () => { const s = rw; return dx => { rw = Math.max(0, Math.min(500, s - dx)); if (rw < 60) rw = 0; store.set('rightW', rw); lay(); }; }); split.addEventListener('dblclick', () => { rw = rw ? 0 : 210; store.set('rightW', rw); lay(); }); split.title = '끌어서 크기 조절, 두 번 누르면 접기/펴기';
  const tabs = h('div.mtab'); inner.append(tabs); const defs = [['today', '오늘업무일정', 13, 90], ['cust', '고객관리', 117, 86], ['recv', '고객접수현황', 215, 90]]; const te = {};
  for (const [k, t, x, w] of defs) { te[k] = h('div.t', { style: px({ left: x, width: w }), onclick: () => (k === 'today' ? notYet(t) : go(k)) }, t, k === 'cust' && h('span.cx', { title: '닫기', onclick: e => { e.stopPropagation(); go('recv'); } }, icon('tabx'))); tabs.append(te[k]); }
  tabs.append(h('button.cx', { style: { position: 'absolute', right: '4px', top: '7px', margin: 0, padding: 0 }, title: '화면 목록', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(r.left - 110, r.bottom, defs.slice(1).map(([k, t]) => ({ t, checked: k === curPage, fn: () => go(k) }))); } }, icon('dn')));
  go = k => { curPage = k; for (const [d] of defs) te[d].classList.toggle('on', d === k); if (!pages[k]) { const v = h('div.view'); inner.append(v); pages[k] = { v }; if (k === 'cust') pages[k].p = customerPage(v); else { const p = receiptPane(v, { dates: true }); pages[k].p = { keys: { F3: p.load }, show: p.load }; } } for (const [x, p] of Object.entries(pages)) p.v.classList.toggle('hide', x !== k); pages[k].p.show?.(); };
  // 오른쪽 메뉴
  const sb = h('input', { spellcheck: false, style: 'position:absolute;left:49px;right:1px;top:5px;height:21px;border:1px solid #a0a0a0;outline:0;padding:0 4px', onkeydown: e => { if (e.key !== 'Enter') return; const q = sb.value.trim(); const f = all.find(([t]) => t.includes(q)); q && (f ? f[1]() : toast('찾는 메뉴가 없습니다.')); } }); const body = h('div', { style: 'flex:1;display:flex;flex-direction:column;min-height:0' }); let open = store.get('acc', '고객관리');
  const node = ([t, fn, dir, sub], d = 0) => { const ch = h('div.hide', {}, (sub || []).map(s => node(s, d + 1))); const ex = h('span.ex', {}, dir ? '›' : ''); const el = h('div.n' + (d ? '.d1' : ''), { onclick: () => { if (fn) fn(); else if (sub) { ch.classList.toggle('hide'); ex.textContent = ch.classList.contains('hide') ? '›' : '⌄'; } else notYet(t); } }, ex, icon(dir ? 'folder' : 'doc'), t); return h('div', {}, el, ch); };
  const acc = () => body.replaceChildren(...MENU.flatMap(([t, ic, l]) => { const on = open === t; const a = h('div.ac' + (on ? '.on' : ''), { onclick: () => { open = on ? '' : t; store.set('acc', open); acc(); } }, h('i', {}, icon(ic)), t); return on ? [a, h('div.tr', {}, l.length ? l.map(x => node(x)) : h('div', { style: 'padding:8px 14px;color:#777' }, '등록된 메뉴가 없습니다.'))] : [a]; })); acc();
  const info = h('div.ac', { onclick: e => showMenu(e.clientX, e.clientY, [{ t: `${S.me.name} (${S.me.dept || '부서 없음'})`, dis: true }, { t: `전화 ${S.me.phone || '미등록'}`, dis: true }, '-', { t: '비밀번호변경', fn: changePw }, { t: '메모장', fn: memoPad }, { t: '로그아웃', fn: out }]) }, h('i', {}, icon('person')), '로그인정보');
  right.append(h('div.sr', {}, h('b', { style: 'position:absolute;left:20px;top:8px;color:#444;font:bold 12px/14px var(--dot)' }, '검색'), sb, h('span', { style: 'position:absolute;right:4px;top:8px' }, icon('ocr'))), h('div.co', { id: 'coname' }, S.settings.companyName || '회사명 미등록'), info, body);
  go('cust');
}
function calc() { // 계산기
  const w = openWin({ title: '계산기', w: 230, h: 290, buttons: 'x', modal: false, x: 380, y: 75 }); const d = h('input', { readOnly: true, value: '0', style: 'width:calc(100% - 16px);margin:8px;height:32px;text-align:right;font:18px Arial;border:1px solid #a0a0a0;padding:0 6px' }); let a = null, op = '', n = '0', fresh = true; const show = v => { d.value = Number.isFinite(+v) ? (+v).toLocaleString('ko-KR', { maximumFractionDigits: 8 }) : '오류'; };
  const run = () => { const x = a, y = +n; return op === '+' ? x + y : op === '-' ? x - y : op === '×' ? x * y : op === '÷' ? x / y : y; }; const key = k => { if (/[\d.]/.test(k)) { if (k === '.' && n.includes('.') && !fresh) return; n = fresh ? (k === '.' ? '0.' : k) : n + k; fresh = false; d.value = n; } else if (k === 'C') { a = null; op = ''; n = '0'; fresh = true; show(0); } else if (k === '←') { n = n.length > 1 ? n.slice(0, -1) : '0'; show(n); } else if (k === '%') { n = String(+n / 100); show(n); } else { if (a !== null && !fresh) a = run(); else if (a === null) a = +n; op = k === '=' ? '' : k; show(a); n = String(a); fresh = true; if (k === '=') a = null; } };
  w.ct.append(d, h('div', { style: 'display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:0 8px' }, [...'C←%÷789×456-123+'].map(k => h('button.dlgb', { style: 'min-width:0;height:32px;font-size:14px', onclick: () => key(k) }, k)), ['0', '.', '='].map(k => h('button.dlgb', { style: 'min-width:0;height:32px;font-size:14px' + (k === '=' ? ';grid-column:span 2' : ''), onclick: () => key(k) }, k)))); w.el.addEventListener('keydown', e => { const k = { '*': '×', '/': '÷', Enter: '=', Backspace: '←', Delete: 'C' }[e.key] || e.key; if (/^[\d.+\-×÷=C←%]$/.test(k)) { e.preventDefault(); e.stopPropagation(); key(k); } }); w.el.focus();
}

// ── 단축키 / 실시간 수신 ────────────────────────────────
addEventListener('keydown', e => { if (!/^F([2-9]|10)$/.test(e.key) || e.ctrlKey || e.altKey) return; e.preventDefault(); if (topWin()) return; closePop(); document.activeElement?.blur?.(); const k = pages[curPage]?.p.keys?.[e.key]; k && k(); });
addEventListener('tm-logout', () => { if (!document.getElementById('login') && S.me) { S.me = null; alertBox('로그인 시간이 끝났습니다. 다시 로그인하세요.').then(() => location.reload()); } });
const ringing = new Set(), seen = new Set(); let timer, since = null, base = 0, busy = false;
const ring = guard(async r => { const pg = pages.cust?.p; if (!pg || pg.noPop() || (r.user && r.user !== S.me.name) || ringing.has(r.id)) return; ringing.add(r.id); if (pg.voice() && 'speechSynthesis' in window) { const s = new SpeechSynthesisUtterance(`${r.customer_name}에서 전화가 왔습니다.`); s.lang = 'ko-KR'; speechSynthesis.speak(s); } const w = await openReceipt(r.id); w.wait.then(() => ringing.delete(r.id)); });
async function poll() { // 다른 사람이 접수를 바꿨는지, 전화가 왔는지 확인. 전화 연동을 쓰는 중이면 더 자주 봅니다.
  clearTimeout(timer); if (busy || !S.me) return; busy = true;
  try {
    const r = await api('GET', '/poll' + (since === null ? '' : '?since=' + since)); if (since === null) base = r.last; since = r.last;
    const fresh = r.events.filter(e => e.id > base && !seen.has(e.id)); fresh.forEach(e => seen.add(e.id)); if (seen.size > 2000) { base = Math.max(base, since - 100); for (const i of seen) if (i <= base) seen.delete(i); }
    if (fresh.some(e => e.type === 'receipts')) dispatchEvent(new Event('tm-receipts')); fresh.filter(e => e.type === 'ring').forEach(e => ring(e.data));
  } catch { /* 다음 번에 다시 */ } finally { busy = false; timer = setTimeout(poll, document.hidden ? 30e3 : Date.now() - S.cti < 864e5 ? 3e3 : 10e3); }
}
const connect = () => poll(); document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
addEventListener('tm-reconnect', () => { connect(); dispatchEvent(new Event('tm-receipts')); toast('다시 접속했습니다.'); });

(async () => { try { const st = await api('GET', '/state'); if (!st.user) return await login(st); await loadBoot(); frame(); connect(); } catch (e) { app.replaceChildren(h('div.fatal', {}, h('b', {}, 'TM 관리 시스템을 열 수 없습니다.'), h('p', {}, e.status ? e.message : '서버에 연결할 수 없습니다. 인터넷 연결을 확인하고 새로 고치세요.'))); console.error(e); } })();
