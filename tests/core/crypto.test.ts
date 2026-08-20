/**
 * crypto / errors 测试（不变式 I-3 + 错误码映射）。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encrypt, decrypt, deriveKey, canDecrypt } from '../../src/core/crypto.js'
import { ERROR_SPECS, TwoFactorError, err } from '../../src/core/errors.js'

test('密钥派生为 32 字节且确定性', () => {
  const k1 = deriveKey('secret-a')
  const k2 = deriveKey('secret-a')
  assert.equal(k1.length, 32)
  assert.ok(k1.equals(k2))
  assert.ok(!deriveKey('secret-a').equals(deriveKey('secret-b')))
})

test('加密→解密往返一致', () => {
  const m = 'NDN5QK5E6JZKW7QH' // base32 TOTP 密钥示例
  const ct = encrypt(m, 'master')
  assert.notEqual(ct, m)
  assert.equal(decrypt(ct, 'master'), m)
})

test('同一明文每次密文不同（随机 IV）', () => {
  const m = 'hello'
  const c1 = encrypt(m, 'master')
  const c2 = encrypt(m, 'master')
  assert.notEqual(c1, c2)
  assert.equal(decrypt(c1, 'master'), m)
  assert.equal(decrypt(c2, 'master'), m)
})

test('错误主密钥无法解密（AEAD 防篡改/防误钥）', () => {
  const ct = encrypt('secret-value', 'master')
  assert.equal(canDecrypt(ct, 'master'), true)
  assert.equal(canDecrypt(ct, 'wrong-key'), false)
})

test('密文被篡改后解密失败', () => {
  const ct = encrypt('secret-value', 'master')
  const parts = ct.split(':')
  const data = Buffer.from(parts[3], 'base64')
  data[0] ^= 0xff
  const tampered = [parts[0], parts[1], parts[2], data.toString('base64')].join(':')
  assert.throws(() => decrypt(tampered, 'master'))
})

test('错误码→HTTP 状态/提示映射正确（规范 §2.6 + R-7）', () => {
  assert.equal(ERROR_SPECS['2FA_INVALID_CODE'].httpStatus, 401)
  assert.equal(ERROR_SPECS['2FA_EXPIRED_CODE'].httpStatus, 401)
  assert.equal(ERROR_SPECS['2FA_NOT_ENABLED'].httpStatus, 400)
  assert.equal(ERROR_SPECS['2FA_INVALID_RECOVERY'].httpStatus, 401)
  assert.equal(ERROR_SPECS['2FA_ENROLL_FAILED'].httpStatus, 500)
  assert.equal(ERROR_SPECS['2FA_REQUIRED'].httpStatus, 401)
  assert.equal(ERROR_SPECS['2FA_NOT_ENABLED'].userMessage, '该账户未启用两步验证')
})

test('TwoFactorError 携带 code/status/提示', () => {
  const e = err('2FA_INVALID_CODE')
  assert.ok(e instanceof TwoFactorError)
  assert.equal(e.code, '2FA_INVALID_CODE')
  assert.equal(e.httpStatus, 401)
  assert.equal(e.message, '验证码无效，请重新输入')
})
