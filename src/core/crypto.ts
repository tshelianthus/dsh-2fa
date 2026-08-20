/**
 * 字段加密（不变式 I-3）：AES-256-GCM AEAD，密钥由 PBKDF2 派生。
 * 纯算法层，依赖 node:crypto。TOTP 密钥与恢复码哈希必须加密存储。
 *
 * 密文格式（base64，冒号分隔）：
 *   version(1) : iter : salt(base64) : iv(base64) : tag(base64) : data(base64)
 * 其中 version + iter + salt 固化 KDF 参数，使密钥轮换/升级可识别、
 * 可迁移，而非在换密钥后静默失效（审查 #4）。
 */

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  pbkdf2Sync,
} from 'node:crypto'

const ALGO = 'aes-256-gcm'
const IV_BYTES = 12
const TAG_BYTES = 16
const SALT_BYTES = 16
const KEY_BYTES = 32
const VERSION = 1
/** PBKDF2 迭代次数；随版本提升。 */
const PBKDF2_ITERATIONS = 210_000

/** 默认 KDF 参数（写入密文头，供后续版本轮换识别）。 */
export const KDF = {
  version: VERSION,
  iterations: PBKDF2_ITERATIONS,
} as const

/**
 * 从主密钥 + 盐派生 32 字节 AES-256 密钥（PBKDF2-SHA256）。
 * 主密钥来自环境变量 DSH_2FA_KEY（缺失由 host 层启动时抛错）。
 * 审查 #3：不再用裸 SHA-256 无盐派生。
 */
export function deriveKey(masterSecret: string, salt: Buffer, iterations: number): Buffer {
  return pbkdf2Sync(masterSecret, salt, iterations, KEY_BYTES, 'sha256')
}

/** 加密明文，返回 base64 密文串（含 KDF 头）。 */
export function encrypt(plaintext: string, masterSecret: string): string {
  const salt = randomBytes(SALT_BYTES)
  const key = deriveKey(masterSecret, salt, PBKDF2_ITERATIONS)
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGO, key, iv)
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [
    VERSION,
    PBKDF2_ITERATIONS,
    salt.toString('base64'),
    iv.toString('base64'),
    tag.toString('base64'),
    enc.toString('base64'),
  ].join(':')
}

function parseHeader(ciphertext: string): {
  salt: Buffer
  iterations: number
  iv: Buffer
  tag: Buffer
  data: Buffer
} {
  const parts = ciphertext.split(':')
  if (parts.length !== 6 || Number(parts[0]) !== VERSION) {
    throw new Error('2FA ciphertext: unsupported version or malformed')
  }
  const [, iterStr, saltB64, ivB64, tagB64, dataB64] = parts
  const iterations = Number(iterStr)
  if (!Number.isInteger(iterations) || iterations <= 0) {
    throw new Error('2FA ciphertext: invalid KDF iterations')
  }
  return {
    salt: Buffer.from(saltB64, 'base64'),
    iterations,
    iv: Buffer.from(ivB64, 'base64'),
    tag: Buffer.from(tagB64, 'base64'),
    data: Buffer.from(dataB64, 'base64'),
  }
}

/** 解密 base64 密文串，返回明文。密钥/密文损坏时抛错。 */
export function decrypt(ciphertext: string, masterSecret: string): string {
  const { salt, iterations, iv, tag, data } = parseHeader(ciphertext)
  const key = deriveKey(masterSecret, salt, iterations)
  const decipher = createDecipheriv(ALGO, key, iv)
  decipher.setAuthTag(tag)
  const dec = Buffer.concat([decipher.update(data), decipher.final()])
  return dec.toString('utf8')
}

/** 密文是否由当前主密钥可解（校验用，不抛错则真）。 */
export function canDecrypt(ciphertext: string, masterSecret: string): boolean {
  try {
    decrypt(ciphertext, masterSecret)
    return true
  } catch {
    return false
  }
}

/** 读取密文的 KDF 版本与迭代次数，供密钥轮换/迁移判定（审查 #4）。 */
export function readHeader(ciphertext: string): { version: number; iterations: number } {
  const parts = ciphertext.split(':')
  if (parts.length !== 6) {
    throw new Error('2FA ciphertext: malformed header')
  }
  const version = Number(parts[0])
  const iterations = Number(parts[1])
  if (!Number.isInteger(version) || !Number.isInteger(iterations) || iterations <= 0) {
    throw new Error('2FA ciphertext: invalid header')
  }
  return { version, iterations }
}
