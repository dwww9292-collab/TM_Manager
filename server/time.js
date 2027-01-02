// 시각은 서버가 어느 나라에서 돌든 항상 한국 시간으로 기록합니다.
export const now = (d = new Date()) => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
export const today = () => now().slice(0, 10);
