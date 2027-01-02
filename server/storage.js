// 첨부파일과 백업 보관. 인터넷에서는 Supabase Storage(비공개 보관함), 이 PC에서 시험할 때는 폴더를 씁니다.
import fs from 'node:fs';
import path from 'node:path';

const BUCKET = 'tm-files';
const safe = k => /^(files|backup)\/[\w.-]+$/.test(k) && !k.includes('..');
const keyOk = k => { if (!safe(k)) throw new Error('잘못된 파일 이름: ' + k); return k; };

export function supabaseStorage({ url, key, fetch: f = fetch }) {
  const base = url.replace(/\/+$/, '') + '/storage/v1';
  const auth = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) }; // 새 키(sb_secret_…)는 apikey 헤더로만 보냅니다
  const call = async (method, p, body, headers = {}) => {
    const json = body !== undefined && !Buffer.isBuffer(body);
    const r = await f(base + p, { method, headers: { ...auth, ...(json ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: json ? JSON.stringify(body) : body, signal: AbortSignal.timeout(60e3) });
    const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = { message: t.slice(0, 200) }; }
    if (!r.ok) throw Object.assign(new Error(`Supabase Storage: ${d.message || d.error || r.status}`), { code: 'STORAGE', http: r.status, sb: String(d.statusCode || '') });
    return d;
  };
  const missing = e => e.http === 404 || e.sb === '404' || /not.?found/i.test(e.message);
  let bucket;
  const ready = () => (bucket ||= call('GET', `/bucket/${BUCKET}`).catch(e => { if (!missing(e)) throw e; return call('POST', '/bucket', { id: BUCKET, name: BUCKET, public: false }).catch(x => { if (x.http !== 409 && x.sb !== '409') throw x; }); }).catch(e => { bucket = null; throw e; }));
  return {
    kind: 'supabase', check: ready,
    async uploadUrl(k) { await ready(); const d = await call('POST', `/object/upload/sign/${BUCKET}/${keyOk(k)}`, {}); return base + d.url; },
    async size(k) { try { const d = await call('GET', `/object/info/${BUCKET}/${keyOk(k)}`); return Number(d.size ?? d.metadata?.size ?? 0); } catch (e) { if (missing(e)) return null; throw e; } },
    async downloadUrl(k, name) { const d = await call('POST', `/object/sign/${BUCKET}/${keyOk(k)}`, { expiresIn: 120 }); return `${base}${d.signedURL}&download=${encodeURIComponent(name)}`; },
    async put(k, buf) { await ready(); await call('POST', `/object/${BUCKET}/${keyOk(k)}`, buf, { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' }); },
    async list(dir) { return (await call('POST', `/object/list/${BUCKET}`, { prefix: dir, limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } })).map(o => o.name); },
    async remove(keys) { if (keys.length) await call('DELETE', `/object/${BUCKET}`, { prefixes: keys.map(keyOk) }); },
  };
}

export function folderStorage(dir) {
  for (const d of ['files', 'backup']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const at = k => path.join(dir, keyOk(k));
  return {
    kind: 'folder', check: async () => {},
    uploadUrl: async k => `/api/blob/${keyOk(k)}`,
    size: async k => (fs.existsSync(at(k)) ? fs.statSync(at(k)).size : null),
    downloadUrl: async () => null, read: k => fs.readFileSync(at(k)),
    put: async (k, buf) => fs.writeFileSync(at(k), buf),
    list: async d => fs.readdirSync(path.join(dir, d)).sort(),
    remove: async keys => { for (const k of keys) fs.rmSync(at(k), { force: true }); },
  };
}
