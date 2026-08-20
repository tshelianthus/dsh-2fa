/**
 * 字段加密（不变式 I-3）：AES-256-GCM AEAD。
 * 纯算法层，依赖 node:crypto。TOTP 密钥与恢复码哈希必须加密存储。
 *
 * 密文格式（base64）：version(1) + ':' + iv(base64) + ':' + tag(base64) + ':' + ciphertext(base64)
 * 其中 version 预留未来算法迭代。
 */

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from 'node:crypto'

const ALGO = 'aes-256-gcm'
const IV_BYTES = 12
const TAG_BYTES = 16
const VERSION = 1

/**
 * 从任意密码/主密钥派生 32 字节 AES-256 密钥（SHA-256）。
 * 主密钥来自环境变量 DSH_2FA_KEY（缺失由调用方在启动时抛错，见 host 层）。
 */
export function deriveKey(masterSecret: string): Buffer {
  return createHash('sha256').update(masterSecret, 'utf8').digest()
}

/** 加密明文，返回 base64 密文串。 */
export function encrypt(plaintext: string, masterSecret: string): string {
  const key = deriveKey(masterSecret)
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGO, key, iv)
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join(':')
}

/** 解密 base64 密文串，返回明文。密钥/密文损坏时抛错。 */
export function decrypt(ciphertext: string, masterSecret: string): string {
  const parts = ciphertext.split(':')
  if (parts.length !== 4 || Number(parts[0]) !== VERSION) {
    throw new Error('2FA ciphertext: unsupported version or malformed')
  }
  const [, ivB64, tagB64, dataB64] = parts
  const key = deriveKey(masterSecret)
  const iv = Buffer.from(ivB64, 'base64')
  const tag = Buffer.from(tagB64, 'base64')
  const decipher = createDecipheriv(ALGO, key, iv)
  decipher.setAuthTag(tag)
  const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()])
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
