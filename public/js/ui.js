import { icon } from './icons.js';

// ── 기본 도구 ──────────────────────────────────────────
export function h(tag, props = {}, ...kids) {
  const [t, ...cls] = tag.split('.'); const el = document.createElement(t || 'div'); if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c);
  return el;
}
export const px = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => [k, typeof v === 'number' ? v + 'px' : v]));
export const store = { get(k, d) { try { const v = localStorage.getItem('tm.' + k); return v ? JSON.parse(v) : d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('tm.' + k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } } };
const p2 = v => String(v).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const today = () => ymd(new Date());
export const num = v => Number(String(v ?? '').replace(/,/g, '')) || 0;
export const money = v => (v === '' || v == null ? '' : num(v).toLocaleString('ko-KR'));
export const dt12 = s => { // 2026-12-31 18:04:14 → 2026-12-31 오후 6:04:14
  const m = /^(\d{4}-\d\d-\d\d) (\d\d):(\d\d):(\d\d)/.exec(s || ''); if (!m) return s || '';
  const H = +m[2]; return `${m[1]} ${H < 12 ? '오전' : '오후'} ${H % 12 || 12}:${m[3]}:${m[4]}`;
};
export const fmtTel = v => { const d = String(v || '').replace(/\D/g, ''); if (d.length < 8) return String(v || ''); if (d.startsWith('02')) return d.length <= 10 ? d.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3') : v; if (d.length === 8) return d.replace(/(\d{4})(\d{4})/, '$1-$2'); return d.length <= 12 ? d.replace(/^(\d{3,4}?)(\d{3,4})(\d{4})$/, '$1-$2-$3') : v; };
const mask = (v, parts) => { const d = String(v || '').replace(/\D/g, '').slice(0, parts.reduce((a, b) => a + b)); const o = []; let i = 0; for (const n of parts) { if (i >= d.length) break; o.push(d.slice(i, i + n)); i += n; } return o.join('-'); };
export const fmtBiz = v => mask(v, [3, 2, 5]), fmtCorp = v => mask(v, [6, 7]);
export const validDate = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); if (!m) return false; const d = new Date(+m[1], +m[2] - 1, +m[3]); return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3]; };

export async function api(method, url, body, raw) {
  const r = await fetch('/api' + url, { method, credentials: 'same-origin', headers: body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  let d = null; try { d = await r.json(); } catch { /* 본문 없음 */ }
  if (!r.ok) { if (r.status === 401 && url !== '/login') window.dispatchEvent(new Event('tm-logout')); const e = new Error(d?.error || `서버 오류 (${r.status})`); e.status = r.status; throw e; }
  return d;
}
export const qs = o => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== '' && v != null && v !== false) u.set(k, v === true ? '1' : v); const s = u.toString(); return s ? '?' + s : ''; };
export const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { if (e.message !== 'cancel') { if (!e.status) console.error(e); await alertBox(e.status ? e.message : (e.message === 'Failed to fetch' ? '서버에 연결할 수 없습니다.' : '오류: ' + e.message)); } } };

// ── 창 ─────────────────────────────────────────────────
const stack = [];
export const topWin = () => stack.filter(w => !w.min).pop();
export function openWin({ title, w, h: hh, minW = 300, minH = 160, cls = '', modal = true, buttons = 'nmx', x, y, keys = {}, onClose, ic = 'win' }) {
  const ov = h(modal ? 'div.ov' : 'div'); const el = h('div.win' + (cls ? '.' + cls : '')); el.tabIndex = -1; el.style.outline = 'none';
  const W = Math.min(w, innerWidth - 4), H = Math.min(hh, innerHeight - 4); const off = (stack.length % 5) * 14;
  Object.assign(el.style, px({ width: W, height: H, left: Math.max(0, x ?? Math.round((innerWidth - W) / 2) + off), top: Math.max(0, y ?? Math.round((innerHeight - H) / 2.3) + off) }));
  const name = h('span', {}, title); const ct = h('div.ct'); const win = { el, ct, ov, keys, closed: false };
  win.title = t => { name.textContent = t; };
  win.close = async force => { if (win.closed) return; if (!force && onClose && (await onClose()) === false) return; win.closed = true; ov.remove(); if (!modal) el.remove(); const i = stack.indexOf(win); if (i >= 0) stack.splice(i, 1); stack.forEach(s => s.el.classList.toggle('off', s !== topWin())); topWin()?.el.focus(); win.done?.(); };
  const toggleMax = () => { if (win.max) { Object.assign(el.style, win.max); win.max = null; } else { win.max = { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height }; Object.assign(el.style, { left: 0, top: 0, width: '100vw', height: '100vh' }); } el.classList.toggle('max', !!win.max); window.dispatchEvent(new Event('resize')); };
  const toggleMin = () => { // 최소화하면 뒤쪽 화면을 쓸 수 있습니다.
    if (win.min) { Object.assign(el.style, win.min); win.min = null; ov.style.pointerEvents = ''; el.focus(); } else { const n = stack.filter(s => s.min).length; win.min = { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height }; Object.assign(el.style, { left: 4 + n * 236 + 'px', top: innerHeight - 30 + 'px', width: '230px', height: '30px', pointerEvents: 'auto' }); ov.style.pointerEvents = 'none'; topWin()?.el.focus(); }
    el.classList.toggle('mini', !!win.min); stack.forEach(s => s.el.classList.toggle('off', s !== topWin())); window.dispatchEvent(new Event('resize'));
  };
  const tt = h('div.tt', { onclick: e => win.min && !e.target.closest('button') && toggleMin(), ondblclick: e => buttons.includes('m') && !win.min && !e.target.closest('button') && toggleMax() }, icon(ic), name, buttons.includes('n') && h('button', { title: '최소화', onclick: toggleMin }, icon('min')),
    buttons.includes('m') && h('button', { title: '최대화', onclick: () => (win.min ? toggleMin() : toggleMax()) }, icon('max')), h('button.x', { title: '닫기', onclick: () => win.close() }, icon('x')));
  drag(tt, e => { if (e.target.closest('button') || win.max || win.min) return null; const r = el.getBoundingClientRect(); return (dx, dy) => { el.style.left = Math.min(innerWidth - 60, Math.max(60 - r.width, r.left + dx)) + 'px'; el.style.top = Math.min(innerHeight - 30, Math.max(0, r.top + dy)) + 'px'; }; });
  el.append(tt, ct);
  if (buttons.includes('m')) { const gp = h('div.gp'); drag(gp, () => { const r = el.getBoundingClientRect(); return (dx, dy) => { el.style.width = Math.max(minW, r.width + dx) + 'px'; el.style.height = Math.max(minH, r.height + dy) + 'px'; window.dispatchEvent(new Event('resize')); }; }); el.append(gp); }
  ov.append(el); document.body.append(ov); stack.forEach(s => s.el.classList.add('off')); stack.push(win); setTimeout(() => { if (!win.closed && !el.contains(document.activeElement)) el.focus(); });
  win.wait = new Promise(r => { win.done = r; });
  return win;
}
export function drag(el, start) {
  el.addEventListener('pointerdown', e => {
    if (e.button) return; const mv = start(e); if (!mv) return; e.preventDefault(); const x = e.clientX, y = e.clientY;
    const m = ev => mv(ev.clientX - x, ev.clientY - y, ev), u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); };
    addEventListener('pointermove', m); addEventListener('pointerup', u);
  });
}
addEventListener('keydown', e => {
  const w = topWin(); if (!w || e.isComposing) return;
  const k = (e.ctrlKey ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '') + (e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key);
  if (w.keys[k]) { e.preventDefault(); e.stopImmediatePropagation(); w.keys[k](); } else if (/^alt\+[a-z]$/.test(k) && !e.ctrlKey) { // 단추에 밑줄 친 글자가 있으면 그 단추를 누른 것과 같게
    const b = [...w.el.querySelectorAll('.tb')].find(b => b.offsetParent && !b.disabled && b.querySelector('u')?.textContent.toLowerCase() === k.slice(4)); if (b) { e.preventDefault(); e.stopImmediatePropagation(); b.click(); }
  } else if (e.key === 'Escape' && !closePop() && !e.target.closest?.('.ed')) { e.preventDefault(); w.close(); }
}, true);

export function msgBox(text, { title = '알림', buttons = ['확인'], input, w = 400 } = {}) {
  return new Promise(res => {
    const inp = input !== undefined && h('input.in', { value: input.value || '', type: input.type || 'text' });
    const win = openWin({ title, w, h: 200, cls: 'msg', buttons: 'x', onClose: () => { res(null); } }); win.el.style.height = 'auto';
    const pick = i => { const v = inp ? (i === 0 ? inp.value : null) : i; win.close(true); res(v); };
    const bs = buttons.map((b, i) => h('button' + (i ? '' : '.d'), { onclick: () => pick(i) }, b));
    win.ct.append(h('div.tx', {}, text, inp), h('div.bs', {}, bs)); const r = win.el.getBoundingClientRect(); win.el.style.top = Math.max(0, (innerHeight - r.height) / 2.4) + 'px';
    setTimeout(() => (inp || bs[0]).focus()); inp && inp.select(); win.keys.Enter = () => pick(Math.max(0, bs.indexOf(document.activeElement)));
  });
}
export const alertBox = (t, title) => msgBox(t, { title });
export const confirmBox = async (t, title = '확인') => (await msgBox(t, { title, buttons: ['예', '아니요'] })) === 0;
export const promptBox = (t, title = '입력', value = '', type) => msgBox(t, { title, input: { value, type }, buttons: ['OK', 'Cancel'] });
export function toast(t) { const el = h('div.toast', {}, t); document.body.append(el); setTimeout(() => el.remove(), 2200); }

// ── 펼침목록 / 메뉴 / 달력 ──────────────────────────────
let pop = null;
export function closePop() { if (!pop) return false; const p = pop; pop = null; p.els.forEach(x => x.remove()); p.onclose?.(); return true; }
addEventListener('pointerdown', e => { if (pop && !pop.els.some(x => x.contains(e.target)) && !pop.anchor?.contains(e.target)) closePop(); }, true);
addEventListener('blur', () => closePop()); addEventListener('resize', () => closePop());
function place(el, r) { document.body.append(el); const b = el.getBoundingClientRect(); el.style.left = Math.max(0, Math.min(r.left, innerWidth - b.width - 2)) + 'px'; el.style.top = (r.bottom + b.height > innerHeight && r.top > innerHeight - r.bottom ? Math.max(0, r.top - b.height) : r.bottom) + 'px'; }

const norm = o => (typeof o === 'object' ? o : { v: o, t: o === '' ? ' ' : String(o) });
export function dropList(anchor, options, value, onPick, { onclose } = {}) {
  closePop(); const r = anchor.getBoundingClientRect(); const opts = options.map(norm); let cur = Math.max(0, opts.findIndex(o => o.v === value));
  const el = h('div.pop', { style: px({ width: Math.round(r.width) }) }); const its = opts.map((o, i) => h('div.it', { title: o.t, onpointermove: () => mark(i, false), onclick: () => done(i) }, o.t)); el.append(...its);
  const mark = (i, sc = true) => { its[cur]?.classList.remove('on'); cur = i; its[i]?.classList.add('on'); sc && its[i]?.scrollIntoView({ block: 'nearest' }); };
  const done = i => { closePop(); if (opts[i]) onPick(opts[i].v, opts[i]); };
  el.style.maxHeight = Math.max(120, Math.min(440, Math.max(innerHeight - r.bottom, r.top) - 8)) + 'px';
  place(el, r); pop = { els: [el], anchor, onclose, key(e) {
    if (e.key === 'ArrowDown') mark(Math.min(cur + 1, opts.length - 1)); else if (e.key === 'ArrowUp') mark(Math.max(cur - 1, 0)); else if (e.key === 'Home') mark(0); else if (e.key === 'End') mark(opts.length - 1);
    else if (e.key === 'Enter') done(cur); else if (e.key === 'Escape') closePop(); else if (e.key === 'Tab') { closePop(); return false; } else return false; return true;
  } }; mark(cur);
}
addEventListener('keydown', e => { if (pop?.key?.(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

export function showMenu(x, y, items) {
  closePop(); const els = [];
  const build = (list, depth) => {
    const m = h('div.menu', { oncontextmenu: e => e.preventDefault() });
    for (const it of list.filter(Boolean)) {
      if (it === '-') { m.append(h('hr')); continue; }
      const ic = it.checked ? h('i.ck1', {}, '✓') : h('i', {}, it.ic && icon(it.ic));
      const el = h('div.mi' + (it.dis ? '.dis' : ''), {
        onpointerenter: () => { while (els.length > depth + 1) els.pop().remove(); m.querySelectorAll(':scope>.on').forEach(z => z.classList.remove('on')); if (it.sub && !it.dis) { el.classList.add('on'); const s = build(it.sub, depth + 1); document.body.append(s); els.push(s); const r = el.getBoundingClientRect(), b = s.getBoundingClientRect(); s.style.left = (r.right + b.width > innerWidth ? r.left - b.width : r.right) + 'px'; s.style.top = Math.min(r.top - 2, innerHeight - b.height) + 'px'; } },
        onclick: () => { if (it.dis || it.sub) return; closePop(); it.fn?.(); },
      }, ic, h('b', {}, it.t), it.key && h('s', {}, it.key), it.sub && h('s', {}, '▸')); m.append(el);
    }
    return m;
  };
  const root = build(items, 0); document.body.append(root); els.push(root); const b = root.getBoundingClientRect();
  root.style.left = Math.min(x, innerWidth - b.width - 2) + 'px'; root.style.top = Math.max(0, Math.min(y, innerHeight - b.height - 2)) + 'px';
  pop = { els, key(e) { if (e.key === 'Escape') { closePop(); return true; } return false; } };
}
function calendar(anchor, value, onPick) {
  closePop(); const el = h('div.pop.cal'); const base = validDate(value) ? new Date(value + 'T00:00') : new Date(); let y = base.getFullYear(), m = base.getMonth();
  const go = d => { const n = new Date(y, m + d, 1); y = n.getFullYear(); m = n.getMonth(); draw(); }; const pick = s => { closePop(); onPick(s); };
  const draw = () => {
    const first = new Date(y, m, 1), st = new Date(y, m, 1 - first.getDay()); const tb = h('tbody');
    for (let w = 0; w < 6; w++) { const tr = h('tr'); for (let d = 0; d < 7; d++) { const c = new Date(st.getFullYear(), st.getMonth(), st.getDate() + w * 7 + d), s = ymd(c); tr.append(h('td' + (c.getMonth() !== m ? '.o' : '') + (s === (value || today()) ? '.s' : ''), { onclick: () => pick(s) }, String(c.getDate()))); } tb.append(tr); }
    el.replaceChildren(h('div.hd', {}, h('button', { onclick: () => go(-12) }, '≪'), h('button', { onclick: () => go(-1) }, '◂'), `${y}년 ${m + 1}월`, h('button', { onclick: () => go(1) }, '▸'), h('button', { onclick: () => go(12) }, '≫')),
      h('table', {}, h('thead', {}, h('tr', {}, [...'일월화수목금토'].map(c => h('th', {}, c)))), tb), h('div.td', { onclick: () => pick(today()) }, h('i'), '오늘: ' + today()));
  }; draw(); place(el, anchor.getBoundingClientRect()); pop = { els: [el], anchor, key: e => { if (e.key === 'Escape') { closePop(); return true; } return false; } };
}

// ── 입력 부품 (좌표는 원본 창 기준) ──────────────────────
// 공통 인터페이스: {el, get(), set(v), input, on(fn)}
function wrap(el, input, o, get, set) {
  const ls = []; const f = { el, input, opts: o, get, set(v) { set(v ?? ''); }, on(fn) { ls.push(fn); return f; }, fire() { ls.forEach(l => l(f.get(), f)); }, dis(v) { el.classList.toggle('r', v); if (input) input.readOnly = v || !!o.ro; el.querySelectorAll('button').forEach(b => { b.disabled = v; }); } };
  return f;
}
const bx = (o, cls = '') => h('div.fld' + cls + (o.c ? '.' + o.c : '') + (o.al ? '.' + o.al : ''), { style: px({ left: o.x, top: o.y, width: o.w, height: o.h, right: o.r }), title: o.tip });
const dbtn = (ic, fn, title) => h('button.db', { tabIndex: -1, title, onclick: e => { e.preventDefault(); fn(e); } }, icon(ic));
export function text(o) {
  const el = bx(o), i = h('input', { readOnly: !!o.ro, maxLength: o.max || 524288, placeholder: o.ph || '', type: o.pw ? 'password' : 'text', spellcheck: false, autocomplete: 'off' }); el.append(i);
  const f = wrap(el, i, o, () => (o.num ? num(i.value) : o.fmt ? o.fmt(i.value.trim()) : i.value.trim()), v => { i.value = o.num ? (v === '' ? '' : money(v)) : o.fmt ? o.fmt(v) : v; });
  if (o.num) el.classList.add('num'); if (o.clear) { el.append(dbtn('minus', () => { f.set(''); f.fire(); i.focus(); }, '지우기')); }
  i.addEventListener('change', () => { if (o.fmt) i.value = o.fmt(i.value); if (o.num) i.value = money(i.value); f.fire(); });
  if (o.enter) i.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { if (o.fmt) i.value = o.fmt(i.value); o.enter(); } });
  return f;
}
export function lookup(o) { // ... 버튼이 달린 칸
  const f = text(o); const open = () => o.find?.(f);
  const db = dbtn('dots', open, '찾기'); const mi = f.el.querySelector('.db'); mi ? f.el.insertBefore(db, mi) : f.el.append(db);
  f.input.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === 'F2') && !o.enter && !e.isComposing) { e.preventDefault(); open(); } }); return f;
}
export function combo(o) { // edit:true 이면 직접 입력도 가능
  const el = bx(o, o.lab ? '.lab' : ''); const i = h('input', { readOnly: !o.edit, spellcheck: false, autocomplete: 'off' }); el.append(i); let val = '';
  const list = () => (typeof o.list === 'function' ? o.list() : o.list).map(norm);
  const f = wrap(el, i, o, () => (o.edit ? i.value.trim() : val), v => { val = v; const m = list().find(x => x.v === v); i.value = m ? (m.t === ' ' ? '' : m.t) : v; });
  const open = () => dropList(el, list(), val, v => { if (v !== f.get()) { f.set(v); f.fire(); } i.focus(); });
  const b = dbtn(o.dots ? 'dots' : 'dn', open); el.append(b); if (!o.edit) i.addEventListener('pointerdown', () => { if (!b.disabled) setTimeout(() => (pop?.anchor === el ? closePop() : open())); });
  i.addEventListener('change', f.fire); i.addEventListener('keydown', e => {
    if (b.disabled || pop) return; if (e.altKey && e.key === 'ArrowDown' || e.key === 'F4') { e.preventDefault(); open(); return; }
    if (!o.edit && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); const l = list(), k = l.findIndex(x => x.v === val), n = l[Math.max(0, Math.min(l.length - 1, k + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) { f.set(n.v); f.fire(); } }
  }); return f;
}
export function date(o) {
  const el = bx(o, '.c'), i = h('input', { placeholder: ' -  - ', spellcheck: false, autocomplete: 'off', maxLength: 10 }); el.append(i);
  const f = wrap(el, i, o, () => (validDate(i.value) ? i.value : ''), v => { i.value = v; });
  i.addEventListener('input', () => { const p = i.selectionStart === i.value.length; if (p) i.value = mask(i.value, [4, 2, 2]); });
  i.addEventListener('change', () => { const m = mask(i.value, [4, 2, 2]); i.value = validDate(m) ? m : ''; f.fire(); });
  el.append(dbtn('dn', () => calendar(el, i.value, v => { f.set(v); f.fire(); i.focus(); }))); return f;
}
export function area(o) {
  const i = h('textarea.ta' + (o.c ? '.' + o.c : ''), { style: px({ left: o.x, top: o.y, width: o.w, height: o.h, right: o.r, bottom: o.b }), readOnly: !!o.ro, maxLength: o.max || 524288, spellcheck: false });
  const f = wrap(i, i, o, () => i.value, v => { i.value = v; }); i.addEventListener('change', f.fire); return f;
}
export function check(o) {
  const i = h('input', { type: 'checkbox' }), el = h('label.ck', { style: px({ left: o.x, top: o.y, right: o.r }) }, i, o.t); const f = wrap(el, i, o, () => i.checked, v => { i.checked = !!v && v !== '0'; }); i.addEventListener('change', f.fire); return f;
}
export function radios(o) { // items: [[값, 표시, x, y]]
  const nm = 'r' + Math.random().toString(36).slice(2); const el = h('div'); el.style.display = 'contents';
  const ins = o.items.map(([v, t, x, y, right]) => { const i = h('input', { type: 'radio', name: nm, value: v }); el.append(h('label.ck', { style: px(right != null ? { right, top: y } : { left: x, top: y }) }, i, t)); return i; });
  const f = wrap(el, null, o, () => ins.find(i => i.checked)?.value ?? '', v => { ins.forEach(i => { i.checked = i.value === v; }); }); ins.forEach(i => i.addEventListener('change', f.fire)); return f;
}
export const label = (t, x, y, al = 'r') => h('div.lb', { style: al === 'r' ? px({ right: `calc(100% - ${x}px)`, top: y - 7 }) : px({ left: x, top: y - 7 }) }, t);
export const btn = (t, o, fn) => h('button.bt' + (o.g3 ? '.g3' : ''), { style: px({ left: o.x, top: o.y, width: o.w, height: o.h, right: o.r }), onclick: guard(fn), title: o.tip, disabled: o.dis }, o.ic && Object.assign(icon(o.ic), { className: 'bi' }), t);
export const tbtn = (ic, t, o, fn) => h('button.tb', { style: px({ left: o.x, right: o.r, top: o.y ?? 6 }), onclick: guard(fn), disabled: o.dis }, icon(ic), h('span', { innerHTML: '' }, ...accel(t)));
function accel(t) { const m = /^(.*)\[(\w)\]$/.exec(t); return m ? [m[1] + '[', h('u', {}, m[2]), ']'] : [t]; }
export const group = (t, x, y, w, hh, dk) => h('fieldset' + (dk ? '.dk' : ''), { style: px({ left: x, top: y + 4, width: w, height: hh - 4 }) }, h('legend', {}, h('span', {}, t)));
export function tabStrip(names, { x = 0, y, hgt = 26, white, on, gap = 2 } = {}) {
  const el = h('div.tabs' + (white ? '.w' : ''), { style: px({ left: x, top: y, height: hgt, gap }) }); let cur = null;
  const ts = names.map((n, i) => h('div.t', { onclick: () => t.go(i) }, n)); el.append(...ts);
  const t = { el, tabs: ts, get cur() { return cur; }, go(i, quiet) { if (!quiet && on && on(i, cur) === false) return; cur = i; ts.forEach((a, j) => a.classList.toggle('on', j === i)); } }; return t;
}
export function form(root, defs) { // 이름 → 부품 묶음
  const F = {}; for (const [k, f] of Object.entries(defs)) { if (f.el) root.append(f.el); F[k] = f; }
  return { F, get: () => Object.fromEntries(Object.entries(F).map(([k, f]) => [k, f.get()])), set: d => { for (const [k, f] of Object.entries(F)) f.set(d?.[k] ?? ''); } };
}

// ── 그리드 ─────────────────────────────────────────────
export class Grid {
  constructor(o) {
    this.o = { rowH: 20, headH: 21, rh: 30, zebra: false, blank: true, ...o }; this.cols = o.columns.map(c => ({ w: 80, ...c })); this.rows = []; this.cur = -1; this.cc = 0; this.checked = new Set(); this.frozen = 0;
    const sv = o.key && store.get('grid.' + o.key); if (this.o.blank) this.cur = 0; if (sv) this.cols.forEach(c => { if (sv[c.k]) c.w = sv[c.k]; });
    this.el = h('div.grid' + (o.clip ? '.ch' : ''), { tabIndex: 0, style: o.style ? px(o.style) : null }); this.in = h('div.in'); this.hd = h('div.hd'); this.bd = h('div.bd'); this.in.append(this.hd, this.bd); this.el.append(this.in);
    if (o.foot) { this.ft = h('div.ft'); this.in.append(this.ft); }
    this.el.addEventListener('scroll', () => { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this.body(); }); }); new ResizeObserver(() => this.body()).observe(this.el);
    this.bd.addEventListener('pointerdown', e => this.down(e));
    this.el.addEventListener('contextmenu', e => { e.preventDefault(); if (this.bd.contains(e.target)) this.down(e, true); o.menu && showMenu(e.clientX, e.clientY, o.menu(this.row)); }); this.el.addEventListener('keydown', e => this.key(e)); this.head(); this.body();
  }
  get row() { return this.rows[this.cur] || null; }
  get width() { return this.o.rh + this.cols.reduce((a, c) => a + (c.hide ? 0 : c.w), 0); }
  vis() { return this.cols.filter(c => !c.hide); }
  fitNo(n) { if (!this.o.check) return; const d = String(n).length, r0 = this._r0 ||= this.o.rh, k0 = this._k0 ||= this.o.ckx || 17; const ck = d > 2 ? 5 + d * 6.5 : k0, rh = Math.max(r0, ck + 26); if (rh !== this.o.rh || ck !== this.o.ckx) { this.o.rh = rh; this.o.ckx = ck; this.head(); } } // 줄 번호가 길면 칸을 넓힘
  set(rows, keep) { this.fitNo(rows.length); const id = keep && this.row?.id; this.commit(); this.rows = rows; if (!keep) this.checked.clear(); if (this.sortK) this.doSort(); this.cur = id ? rows.findIndex(r => r.id === id) : rows.length || this.o.newRow || this.o.blank ? 0 : -1; if (this.cur < 0 && rows.length) this.cur = 0; if (!keep) this.el.scrollTop = 0; this.body(); this.foot(); this.o.pick?.(this.row); }
  foot() { if (!this.ft) return; const f = this.o.foot(this.rows, this); this.ft.replaceChildren(h('div.rh0', { style: px({ width: this.o.rh }) }, f._ ?? ''), ...this.vis().map(c => { const v = f[c.k]; const a = Array.isArray(v) ? v : [v, v === undefined ? '' : 'w c']; return h('div' + (a[1] ? '.' + a[1].split(' ').join('.') : ''), { style: px({ width: c.w }) }, a[0] ?? ''); })); }
  head() {
    const H = this.o.headH; this.in.style.width = this.width + 'px'; this.hd.style.height = H + 'px'; const out = []; let left = this.o.rh; const vc = this.vis();
    out.push(h('div.hc.rh0', { style: px({ width: this.o.rh }) }, this.o.check && this.o.checkAll !== false ? '' : ''));
    const cell = (c, i) => { const el = h('div.hc', { style: px({ width: c.w }), title: c.tip || '', onclick: e => { if (!e.target.classList.contains('rz')) this.sort(c); } }, c.ic ? icon(c.ic) : c.t + (this.sortK === c.k ? (this.sortD > 0 ? ' ▲' : ' ▼') : '')); const z = h('div.rz'); z.addEventListener('dblclick', e => e.stopPropagation()); drag(z, e => { e.stopPropagation(); const w = c.w; return dx => { c.w = Math.max(16, w + dx); this.head(); this.body(); this.foot(); this.o.key && store.set('grid.' + this.o.key, Object.fromEntries(this.cols.map(x => [x.k, x.w]))); }; }); el.append(z); return el; };
    for (let i = 0; i < vc.length; i++) {
      const c = vc[i]; let el;
      if (c.g) { const g = [c]; while (vc[i + 1]?.g === c.g) g.push(vc[++i]); el = h('div.hg', { style: px({ width: g.reduce((a, x) => a + x.w, 0) }) }, h('div.hc.t', {}, c.g), h('div.u', {}, g.map(x => cell(x)))); } else el = cell(c, i);
      if (i < this.frozen) { el.style.position = 'sticky'; el.style.left = left + 'px'; el.style.zIndex = 4; } left += parseInt(el.style.width, 10); out.push(el);
    } this.hd.replaceChildren(...out);
  }
  body() {
    const n = this.rows.length, blank = this.o.newRow || (!n && this.o.blank), tot = n + (blank ? 1 : 0), rh = this.o.rowH; this.bd.style.height = tot * rh + 'px'; if (this.ed) return;
    const a = Math.max(0, Math.floor(this.el.scrollTop / rh) - 4), b = Math.min(tot, Math.ceil((this.el.scrollTop + this.el.clientHeight) / rh) + 4), vc = this.vis(), out = [];
    for (let i = a; i < b; i++) {
      const r = this.rows[i], isNew = i >= n; const rw = h('div.rw' + (this.o.zebra && i % 2 ? '.z' : '') + (i === this.cur ? '.cu' : ''), { style: px({ top: i * rh }) }); rw.dataset.i = i; const bg = r && this.o.rowBg?.(r);
      const rhd = h('div.rh', { style: px({ width: this.o.rh }) }, isNew ? '' : String(i + 1)); if (this.o.check) { const ck = h('input', { type: 'checkbox', checked: r && this.checked.has(r.id), tabIndex: -1, style: px({ left: this.o.ckx || 17, top: 2 }) }); ck.addEventListener('pointerdown', e => e.stopPropagation()); ck.addEventListener('change', () => { if (!r) { ck.checked = false; return; } ck.checked ? this.checked.add(r.id) : this.checked.delete(r.id); }); rhd.append(ck); }
      if (i === this.cur && !this.o.noArrow && (!isNew || this.o.newRow)) rhd.append(h('i.ar')); rw.append(rhd); let left = this.o.rh;
      vc.forEach((c, j) => {
        let v = r ? (c.f ? c.f(r, i) : r[c.k]) : ''; if (v == null) v = ''; if (c.ty === 'd' && !v) v = ' -  - '; if (c.ph && !v) v = c.ph; if (c.ty === 'n' && v !== '') v = money(v);
        const cb = r && c.bg?.(r) || bg || (c.col && (r || this.o.newRow) ? c.col : ''); const el = h('div.cl' + (c.al ? '.' + c.al : c.ty === 'n' ? '.n' : c.ty === 'd' ? '.c' : '') + (i === this.cur && j === this.cc ? '.on' : ''), { style: px({ width: c.w }) }); el.dataset.c = j;
        if (v instanceof Node) el.append(v); else { el.textContent = c.one ? String(v).replace(/\s*\n\s*/g, '    ') : v; if (c.tip !== false && String(v).length * 6 > c.w) el.title = String(v).slice(0, 1500); }
        if (cb) { if (i === this.cur && !(j === this.cc)) { el.classList.add('mk'); el.style.setProperty('--b', `linear-gradient(${cb},${cb})`); } else if (i !== this.cur) el.style.background = cb; }
        if (c.edit && !this.o.ro && !c.edit.nb && (c.edit.ty === 'combo' || c.edit.cal) && (!c.edit.sel || i === this.cur)) el.append(h('i.cb', { onpointerdown: e => { e.stopPropagation(); e.preventDefault(); this.goto(i, j); this.edit(true); } }, icon(c.edit.dots ? 'dots' : 'dn')));
        if (j < this.frozen) { el.style.position = 'sticky'; el.style.left = left + 'px'; el.style.zIndex = 2; } left += c.w; rw.append(el);
      }); out.push(rw);
    } this.bd.replaceChildren(...out);
  }
  hit(e) { const c = e.target.closest('.cl'), r = e.target.closest('.rw'); return [r ? +r.dataset.i : -1, c ? +c.dataset.c : 0]; }
  goto(r, c) { const ch = r !== this.cur; this.cur = r; this.cc = c; this.body(); if (ch) this.o.pick?.(this.row); }
  down(e, ctx) { if (e.button && !ctx) return; const [r, c] = this.hit(e); if (r < 0 || e.target.closest('.ed')) return; const same = r === this.cur && c === this.cc; this.commit();
    // 선택할 때 줄을 다시 그리므로 두 번 누름은 직접 판단합니다.
    const t = performance.now(), dbl = !ctx && this._t && t - this._t < 450 && this._r === r; this._t = dbl ? 0 : t; this._r = r;
    if (dbl && !this.vis()[c]?.edit) { const row = this.rows[r], col = this.vis()[c]; addEventListener('pointerup', () => setTimeout(() => (row ? this.o.dbl?.(row, col) : this.o.dblBlank?.())), { once: true }); }
    this.el.focus({ preventScroll: true }); this.goto(r, c); if (!ctx) { const ed = this.vis()[c]?.edit; if (ed && !this.o.ro && !e.target.closest('.cb') && (same || ed.ty !== 'combo' || ed.free)) { e.preventDefault(); this.edit(ed.ty === 'combo' && !ed.free); } } }
  key(e) {
    if (this.ed || e.isComposing) return; const n = this.rows.length + (this.o.newRow ? 1 : 0), vc = this.vis(); const mv = (r, c) => { e.preventDefault(); this.goto(Math.max(0, Math.min(n - 1, r)), Math.max(0, Math.min(vc.length - 1, c))); this.show(); }; const pg = Math.max(1, Math.floor((this.el.clientHeight - this.o.headH) / this.o.rowH) - 1);
    if (e.ctrlKey && e.code === 'KeyF') { e.preventDefault(); this.search(); return; } if (e.ctrlKey && e.code === 'KeyC') { const c = vc[this.cc], r = this.row; if (r && c) navigator.clipboard?.writeText(String(c.f ? c.f(r) : r[c.k] ?? '')); return; } if (e.ctrlKey && e.code === 'KeyD' && this.o.del) { e.preventDefault(); this.o.del(this.row); return; }
    switch (e.key) {
      case 'ArrowDown': return mv(this.cur + 1, this.cc); case 'ArrowUp': return mv(this.cur - 1, this.cc); case 'ArrowRight': return mv(this.cur, this.cc + 1); case 'ArrowLeft': return mv(this.cur, this.cc - 1); case 'PageDown': return mv(this.cur + pg, this.cc); case 'PageUp': return mv(this.cur - pg, this.cc);
      case 'Home': return mv(e.ctrlKey ? 0 : this.cur, 0); case 'End': return mv(e.ctrlKey ? n - 1 : this.cur, vc.length - 1); case ' ': if (this.o.check && this.row) { e.preventDefault(); const id = this.row.id; this.checked.has(id) ? this.checked.delete(id) : this.checked.add(id); this.body(); } return;
      case 'Enter': if (vc[this.cc]?.edit && !this.o.ro) { e.preventDefault(); this.edit(); } else if (this.row && this.o.dbl) { e.preventDefault(); this.o.dbl(this.row, vc[this.cc]); } return; case 'F2': if (vc[this.cc]?.edit && !this.o.ro) { e.preventDefault(); this.edit(); } return;
    } const ed = vc[this.cc]?.edit; if (!ed || this.o.ro || e.ctrlKey || e.altKey || ed.ty === 'check' || (ed.ty === 'combo' && !ed.free)) return;
    if (e.keyCode === 229) this.edit(false, ''); else if (e.key.length === 1) { e.preventDefault(); this.edit(false, e.key); } else if (e.key === 'Delete' && this.row) { this.put(this.row, vc[this.cc], ''); this.body(); }
  }
  show() { const t = this.cur * this.o.rowH, vh = this.el.clientHeight - this.o.headH - (this.ft ? 21 : 0) - 14; if (t < this.el.scrollTop) this.el.scrollTop = t; else if (t + this.o.rowH > this.el.scrollTop + vh) this.el.scrollTop = t + this.o.rowH - vh; const vc = this.vis(); const x = vc.slice(0, this.cc).reduce((a, c) => a + c.w, 0), w = vc[this.cc]?.w || 0, vw = this.el.clientWidth - this.o.rh; if (x < this.el.scrollLeft) this.el.scrollLeft = x; else if (x + w > this.el.scrollLeft + vw) this.el.scrollLeft = x + w - vw; }
  draft() { return this.row || (this.o.newRow ? { ...this.o.newRow() } : null); } // 빈 줄은 값을 넣어야 실제 줄이 됩니다.
  put(row, c, v) {
    const isNew = !this.rows.includes(row); if (isNew ? v === '' || v === 0 : row[c.k] === v || (v === '' && row[c.k] == null)) return; row[c.k] = v; row._d = true; c.edit?.after?.(row, v);
    if (isNew) { this.rows.push(row); this.cur = this.rows.length - 1; this.o.added?.(row); this.o.pick?.(row); } this.o.change?.(row, c); this.foot();
  }
  next(d) { const vc = this.vis(), n = this.rows.length + (this.o.newRow ? 1 : 0); let c = this.cc + d, r = this.cur; while (c >= 0 && c < vc.length && !vc[c].edit) c += d; if (c >= vc.length) { c = vc.findIndex(x => x.edit); r = Math.min(n - 1, r + 1); } else if (c < 0) c = this.cc; this.goto(r, c); this.show(); this.el.focus(); const ed = vc[c]?.edit; if (ed && (ed.ty !== 'combo' || ed.free) && ed.ty !== 'check') this.edit(); }
  edit(open, ch) {
    const c = this.vis()[this.cc]; if (!c?.edit || this.o.ro) return; const ty = c.edit.ty || 'text'; const r = this.draft(); if (!r) return;
    const cell = () => this.bd.querySelector(`.rw[data-i="${this.cur}"] .cl[data-c="${this.cc}"]`);
    if (ty === 'check') { this.put(r, c, r[c.k] ? 0 : 1); this.body(); return; }
    const list = () => (typeof c.edit.list === 'function' ? c.edit.list(r) : c.edit.list) || [];
    if (ty === 'combo' && !c.edit.free) { dropList(cell(), ['', ...list()], r[c.k] ?? '', v => { this.put(r, c, v); this.body(); this.el.focus(); }); return; }
    const el = cell(); el.classList.add('ed'); const i = h('input', { value: ch ?? (ty === 'num' ? money(r[c.k] ?? '') : r[c.k] ?? ''), spellcheck: false, maxLength: ty === 'date' ? 10 : 2000 }); el.replaceChildren(i); el.style.background = ''; i.focus(); if (ch === undefined) i.select();
    if (ty === 'date' || ty === 'month') i.addEventListener('input', () => { if (i.selectionStart === i.value.length) i.value = mask(i.value, ty === 'date' ? [4, 2, 2] : [4, 2]); });
    const conv = v => ty === 'num' ? (v.trim() === '' ? '' : num(v)) : ty === 'date' ? (x => (validDate(x) ? x : ''))(mask(v, [4, 2, 2])) : v.trim();
    this.ed = { done: ok => { if (!this.ed) return; this.ed = null; if (ok) this.put(r, c, conv(i.value)); this.body(); } };
    if (ty === 'date' && open) calendar(el, i.value, v => { i.value = v; this.commit(); this.el.focus(); });
    if (ty === 'combo' && open) dropList(el, list(), i.value, v => { i.value = v; this.commit(); this.el.focus(); });
    const me = this.ed; i.addEventListener('blur', () => setTimeout(() => { if (!pop && this.ed === me) this.commit(); }, 0));
    if (ty === 'combo') i.addEventListener('click', () => { if (!pop) dropList(el, list(), i.value, v => { i.value = v; this.commit(); this.el.focus(); }); });
    i.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229) return; e.stopPropagation(); if (e.key === 'F4' && ty === 'combo') { e.preventDefault(); dropList(el, list(), i.value, v => { i.value = v; this.commit(); this.el.focus(); }); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this.commit(); this.next(e.shiftKey ? -1 : 1); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const d = e.key === 'ArrowDown' ? 1 : -1; this.commit(); this.goto(Math.max(0, Math.min(this.rows.length - (this.o.newRow ? 0 : 1), this.cur + d)), this.cc); this.show(); this.el.focus(); if (ty !== 'combo') this.edit(); } else if (e.key === 'Escape') { e.preventDefault(); this.ed.done(false); this.el.focus(); }
    });
  }
  commit() { this.ed?.done(true); }
  sort(c) { if (this.o.noSort || c.noSort) return; this.sortD = this.sortK === c.k ? -this.sortD : 1; this.sortK = c.k; const r = this.row; this.doSort(); this.cur = Math.max(0, this.rows.indexOf(r)); this.head(); this.body(); }
  doSort() { const c = this.cols.find(x => x.k === this.sortK); if (!c) return; const g = r => (c.f && !c.raw ? c.f(r) : r[c.k]) ?? ''; this.rows.sort((a, b) => { const x = g(a), y = g(b); return (c.ty === 'n' ? num(x) - num(y) : String(x).localeCompare(String(y), 'ko', { numeric: true })) * this.sortD; }); }
  freeze() { const n = this.cc + 1; this.frozen = this.frozen ? 0 : n; if (!this.frozen) toast('틀고정을 해제했습니다.'); this.head(); this.body(); }
  async search() {
    const c = this.vis()[this.cc] || this.cols[0]; const v = await promptBox('검색할 값을 입력하세요!', c.t, this._q || ''); if (!v) return; this._q = v; const q = v.toLowerCase(), n = this.rows.length; const get = r => String((c.f ? c.f(r) : r[c.k]) ?? '').toLowerCase(); const d = q.replace(/-/g, '');
    for (let i = 1; i <= n; i++) { const k = (this.cur + i) % n, t = get(this.rows[k]); if (t.includes(q) || (/^\d+$/.test(d) && t.replace(/-/g, '').includes(d))) { this.goto(k, this.cc); this.show(); this.el.focus(); return; } } alertBox('찾는 값이 없습니다.');
  }
  picked() { const l = this.rows.filter(r => this.checked.has(r.id)); return l.length ? l : this.row ? [this.row] : []; }
  table() { const vc = this.vis(); const v = (r, c) => { let x = c.x ? c.x(r) : c.f ? c.f(r) : r[c.k]; if (x instanceof Node) x = ''; return x ?? ''; }; return { head: vc.map(c => (c.g && !c.t.startsWith(c.g) ? `${c.g} ${c.t}` : c.t || (c.ic === 'clip' ? '첨부' : ''))), rows: this.rows.map(r => vc.map(c => v(r, c))) }; }
}

let xl; export const loadXlsx = () => xl ||= new Promise((ok, no) => document.head.append(h('script', { src: '/vendor/xlsx.full.min.js', onload: () => ok(window.XLSX), onerror: () => { xl = null; no(new Error('엑셀 모듈을 불러오지 못했습니다.')); } })));
export async function saveExcel(name, { head, rows }) {
  const X = await loadXlsx(); const ws = X.utils.aoa_to_sheet([head, ...rows]); ws['!cols'] = head.map((t, i) => ({ wch: Math.min(50, Math.max(8, t.length * 2, ...rows.slice(0, 200).map(r => String(r[i] ?? '').split('\n')[0].length * 1.4))) }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, name.slice(0, 31)); X.writeFile(wb, `${name}_${today()}.xlsx`);
}
export function printTable(title, { head, rows }) {
  const p = h('div.prt', {}, h('style', {}, '.prt{font:9px 굴림,Gulim,sans-serif}.prt h2{font-size:14px;margin:0 0 6px}.prt table{border-collapse:collapse;width:100%}.prt th,.prt td{border:1px solid #999;padding:2px 3px;text-align:left;word-break:break-all}.prt th{background:#dde8fa}@media screen{.prt{display:none}}@page{size:A4 landscape;margin:8mm}@media print{html,body{height:auto;overflow:visible}}'),
    h('h2', {}, `${title}  (${today()}, ${rows.length}건)`), h('table', {}, h('thead', {}, h('tr', {}, head.map(t => h('th', {}, t)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', {}, String(c))))))));
  document.body.append(p); addEventListener('afterprint', () => p.remove(), { once: true }); print();
}
export function printHtml(title, node) { const p = h('div.prt', {}, h('style', {}, '.prt{font:11px 굴림,Gulim,sans-serif}.prt table{border-collapse:collapse}@media screen{.prt{display:none}}@media print{html,body{height:auto;overflow:visible}}'), node); document.body.append(p); addEventListener('afterprint', () => p.remove(), { once: true }); print(); }
export function pickFile(accept, multi) { return new Promise(r => { const i = h('input', { type: 'file', accept: accept || '', multiple: !!multi, onchange: () => r([...i.files]) }); i.addEventListener('cancel', () => r([])); i.click(); }); }

// 방문일지 본문은 허용한 태그만 남깁니다.
const OK_TAG = new Set('P DIV BR B STRONG I EM U S SPAN FONT UL OL LI HR TABLE TBODY THEAD TR TD TH A IMG H1 H2 H3 H4 BLOCKQUOTE PRE'.split(' ')), OK_AT = new Set('style color face size align width height border cellpadding cellspacing colspan rowspan href src alt'.split(' '));
export function sanitize(html) {
  const d = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const walk = n => { for (const c of [...n.children]) { if (!OK_TAG.has(c.tagName)) { if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|LINK|META|TEMPLATE|SVG|MATH|FORM)$/i.test(c.tagName)) c.remove(); else { walk(c); c.replaceWith(...c.childNodes); } continue; } for (const a of [...c.attributes]) { const v = a.value.trim(); if (!OK_AT.has(a.name) || (a.name === 'href' && !/^(https?:|mailto:|tel:)/i.test(v)) || (a.name === 'src' && !/^data:image\/(png|jpe?g|gif|webp);/i.test(v)) || (a.name === 'style' && /url\(|expression|position|@import/i.test(v))) c.removeAttribute(a.name); } walk(c); } };
  walk(d.body); return d.body.innerHTML;
}
