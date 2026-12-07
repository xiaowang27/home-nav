import crypto from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;
const TAG_LEN = 16;

/** 用主密钥加密任意 JSON，输出 base64(iv + tag + ciphertext) */
export function encryptJson(key, obj) {
  if (!key) throw new Error('缺少主密钥，无法加密');
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj ?? null), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

/** 解密 encryptJson 的产物 */
export function decryptJson(key, payload) {
  if (!key) throw new Error('缺少主密钥，无法解密');
  const raw = Buffer.from(payload, 'base64');
  if (raw.length <= IV_LEN + TAG_LEN) throw new Error('密文格式不正确');
  const iv = raw.subarray(0, IV_LEN);
  const tag = raw.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const data = raw.subarray(IV_LEN + TAG_LEN);
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  const out = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(out.toString('utf8'));
}

/** scrypt 口令哈希，格式 scrypt$salt$hash */
export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

/** 校验口令 */
export function verifyPassword(password, stored) {
  if (!stored) return false;
  const [algo, salt, hash] = String(stored).split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  try {
    const candidate = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(hash, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

/** sha256 摘要，用于会话令牌落库 */
export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/** 随机令牌（base64url） */
export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}
