import crypto from 'node:crypto';
import argon2 from 'argon2';
import { env } from '../config/env.js';

export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export function sha256Hex(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('hex');
}

function getFieldEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(env.JWT_ACCESS_SECRET).digest();
}

export function encryptSensitiveField(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getFieldEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptSensitiveField(encoded: string): string {
  const parts = encoded.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload');
  }
  const [ivHex, tagHex, dataHex] = parts as [string, string, string];
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getFieldEncryptionKey(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function createInternalServiceHeaders(
  method: string,
  pathWithQuery: string,
  body: unknown = ''
): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const rawBody =
    typeof body === 'string' ? body : body ? JSON.stringify(body) : '';
  const bodyHash = sha256Hex(rawBody);
  const pathOnly = pathWithQuery.split('?')[0] ?? pathWithQuery;
  const canonical = `${timestamp}.${method.toUpperCase()}.${pathOnly}.${bodyHash}`;
  const signature = crypto
    .createHmac('sha256', env.INTERNAL_SERVICE_SECRET)
    .update(canonical)
    .digest('hex');

  return {
    'Content-Type': 'application/json',
    'X-Internal-Service-Token': env.INTERNAL_SERVICE_SECRET,
    'X-Timestamp': timestamp,
    'X-Internal-Signature': signature,
  };
}

export function signHmacHex(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyHmacHex(secret: string, payload: string, signature: string): boolean {
  const expected = signHmacHex(secret, payload);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
