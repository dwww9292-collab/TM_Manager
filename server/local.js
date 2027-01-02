import path from 'node:path';
import { makeDb } from './db.js';
import { folderStorage } from './storage.js';

// 이 PC에서 돌릴 때: DATABASE_URL 이 있으면 그 데이터베이스를, 없으면 자료 폴더 안의 내장 데이터베이스를 씁니다.
export async function openLocal(dir, url) {
  const driver = url ? (await import('./driver-pg.js')).pgDriver(url) : await (await import('./driver-lite.js')).liteDriver(dir && path.join(dir, 'pg'));
  const db = makeDb(driver); await db.ready();
  return { db, storage: folderStorage(path.join(dir, 'storage')) };
}
