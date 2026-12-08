// Lưu bí mật (khoá API) trong DB ở dạng đã mã hoá AES-256-GCM. Khoá mã hoá nằm ở FILE RIÊNG cạnh DB (.secret_key, quyền 600) hoặc lấy từ biến
// môi trường APP_SECRET, nên một bản sao lưu chỉ có DB thì không lộ khoá. Khoá API không bao giờ được trả lại cho trình duyệt.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, now } from './db.js';

let master = null;
function masterKey() {
  if (master) return master;
  const dbFile = process.env.DB_FILE || path.join(process.cwd(), 'data', 'jkr.db');
  if (process.env.APP_SECRET) master = crypto.createHash('sha256').update(process.env.APP_SECRET).digest();
  else if (dbFile === ':memory:') master = crypto.randomBytes(32); // test: khoá chỉ tồn tại trong tiến trình
  else {
    const file = path.join(path.dirname(dbFile), '.secret_key');
    try { master = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex'); } catch { master = null; }
    if (!master || master.length !== 32) { master = crypto.randomBytes(32); fs.writeFileSync(file, master.toString('hex'), { mode: 0o600 }); }
  }
  return master;
}

export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}
export function decrypt(blob) {
  try {
    const [v, iv, tag, ct] = String(blob).split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
  } catch { return null; } // khoá mã hoá đổi hoặc dữ liệu hỏng: coi như chưa có
}

const row = (k) => db.prepare('SELECT value FROM app_settings WHERE key = ?').get(k)?.value;
const put = (k, v) => db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
const del = (k) => db.prepare('DELETE FROM app_settings WHERE key = ?').run(k);

// Khoá AI (Gemini, Groq): ưu tiên khoá Admin nhập trong giao diện, rồi mới tới biến môi trường GEMINI_API_KEY / GROQ_API_KEY.
// Có thể có nhiều khoá (lưu chung một bản mã hoá, mỗi dòng một khoá; biến môi trường thì cách nhau bằng dấu phẩy).
export const splitKeys = (s) => [...new Set(String(s || '').split(/[\s,;]+/).map((k) => k.trim()).filter(Boolean))];
export const AI_DEFAULT_MODEL = { gemini: 'gemini-2.5-flash', groq: 'llama-3.3-70b-versatile' };
export function aiConfig(p) {
  const stored = row(`${p}_api_key`);
  const fromDb = stored ? splitKeys(decrypt(stored)) : [];
  const env = process.env[`${p.toUpperCase()}_API_KEY`];
  const keys = fromDb.length ? fromDb : splitKeys(env);
  const custom = row(`${p}_model`) || null;
  return { key: keys[0] || '', keys, source: fromDb.length ? 'admin' : keys.length ? 'env' : null, model: custom || process.env[`${p.toUpperCase()}_MODEL`] || AI_DEFAULT_MODEL[p], customModel: custom };
}
export function saveAi(p, { apiKey, apiKeys, model }) {
  if (apiKeys !== undefined) put(`${p}_api_key`, encrypt(apiKeys.join('\n')));
  else if (apiKey !== undefined) put(`${p}_api_key`, encrypt(apiKey));
  if (model !== undefined) { if (model) put(`${p}_model`, model); else del(`${p}_model`); }
  put(`${p}_updated_at`, String(now()));
}
export function clearAiKey(p) { del(`${p}_api_key`); put(`${p}_updated_at`, String(now())); }
export const aiUpdatedAt = (p) => Number(row(`${p}_updated_at`)) || null;
export const geminiConfig = () => aiConfig('gemini');
export const saveGemini = (o) => saveAi('gemini', o);
export const clearGeminiKey = () => clearAiKey('gemini');
// Chỉ để hiển thị trạng thái: 4 ký tự cuối, không đủ để dùng lại khoá
export const maskKey = (k) => (k ? `••••${k.slice(-4)}` : '');
export const geminiUpdatedAt = () => aiUpdatedAt('gemini');

// Mã chia sẻ của một nhóm: có trong link chia sẻ (/m, /j, /t) để khách chưa đăng nhập xem đúng nhóm đó (không đoán được id nhóm khác)
export const shareKey = (gid) => crypto.createHmac('sha256', masterKey()).update(`share:${gid}`).digest('hex').slice(0, 16);
export const shareKeyOk = (gid, s) => {
  const a = Buffer.from(String(s || '')), b = Buffer.from(shareKey(gid));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
