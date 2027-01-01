import { api, alertBox, confirmBox, guard } from './ui.js';
export const S = { me: null, users: [], codes: [], settings: {}, modules: [], cti: 0 };
export async function loadBoot() { Object.assign(S, await api('GET', '/boot')); }
export const names = (grp, all) => [...(all ? [all] : []), ...S.codes.filter(c => c.grp === grp && !c.parent).map(c => c.name)];
export const coded = grp => ['', ...S.codes.filter(c => c.grp === grp && !c.parent).map(c => ({ v: c.name, t: c.code ? `${c.code} ${c.name}` : c.name }))]; // 번호 + 이름
export const staff = () => S.users.filter(u => u.active).map(u => u.name);
export const CALL = ['최초접수', '타부서전환', '부재중', '부재중>>처리', '구매탭', '단종탭'];
export const STATES = ['미처리', '처리', '보류', '세무', '블루', '알파', '구매', '단종'];
export const numbered = l => l.map((v, i) => ({ v, t: `${i}.${v}` }));
export const notYet = name => alertBox(`[${name}] 화면은 이번에 만든 [고객관리] 범위에 들어 있지 않습니다.`, name);
// 전화·문자 등 외부 연동. 주소는 시스템관리 > 환경설정 > CTI환경설정에서 정합니다.
export const callOut = guard(async (key, label, vars = {}) => {
  const tpl = S.settings[key]; if (!tpl) { await alertBox(`${label} 기능을 쓰려면 먼저 전화(문자) 업체의 연동 주소를 등록해야 합니다.\n\n시스템관리 > 환경설정 > CTI환경설정에서 등록할 수 있습니다.`, label); return; }
  const v = { tel: String(vars.tel || '').replace(/\D/g, ''), my: String(S.me.phone || '').replace(/\D/g, ''), ext: S.me.ext || '', user: S.me.login_id, ...vars.extra };
  if (key === 'ctiDial' || key === 'smsUrl') { if (!v.tel) { await alertBox('전화번호가 없습니다.', label); return; } }
  const url = tpl.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(v[k] ?? '')); if (/^https?:/i.test(url)) await fetch(url, { mode: 'no-cors', credentials: 'omit' }); else location.href = url;
});
export async function saveWith409(send) { // 다른 사람이 먼저 고친 경우 확인
  try { return await send(false); } catch (e) { if (e.status !== 409) throw e; if (!(await confirmBox(`${e.message}\n\n그래도 지금 내용으로 덮어쓸까요?`, '동시 수정'))) return null; return send(true); }
}
