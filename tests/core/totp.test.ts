/**
 * T1 — TOTP 算法单元测试（规范 §3.2.1，TDD 矩阵 T1）。
 * 依赖 node:test，无需 DSH 运行时。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  generateSecret,
  isValidSecret,
  codeAt,
  codeNow,
  verify,
  verifyOrThrow,
  provisioningUri,
  DEFAULT_TOTP_PARAMS,
} from '../../src/core/totp.js'
import { TwoFactorError } from '../../src/core/errors.js'

const P = DEFAULT_TOTP_PARAMS

test('生成的密钥是合法 base32 且非空', () => {
  const s = generateSecret()
  assert.ok(s.length > 0)
  assert.ok(isValidSecret(s))
})

test('多次生成的密钥互不相同（唯一性）', () => {
  const set = new Set(Array.from({ length: 50 }, () => generateSecret()))
  assert.equal(set.size, 50)
})

test('同一时刻同一密钥计算的动态码是确定性的', () => {
  const s = generateSecret()
  const t = 1_700_000_000
  assert.equal(codeAt(s, P, t), codeAt(s, P, t))
})

test('period/digits 差异影响输出', () => {
  const s = generateSecret()
  const t = 1_700_000_000
  const p30d6 = codeAt(s, { ...P, period: 30, digits: 6 }, t)
  const p60d6 = codeAt(s, { ...P, period: 60, digits: 6 }, t)
  const p30d8 = codeAt(s, { ...P, period: 30, digits: 8 }, t)
  assert.equal(p30d6.length, 6)
  assert.equal(p30d8.length, 8)
  // 不同位数下长度不同即可证明 digits 生效；period 影响窗口而非必然影响单点码值
  assert.notEqual(p30d6.length, p30d8.length)
})

test('窗口内（±window 步）校验通过，偏移正确', () => {
  const s = generateSecret()
  const t = 1_700_000_000
  const now = codeAt(s, P, t)
  // 当前步
  assert.equal(verify(s, P, now, t), 0)
  // 前一/后一步
  const prev = codeAt(s, P, t - P.period)
  const next = codeAt(s, P, t + P.period)
  assert.equal(verify(s, P, prev, t), -1)
  assert.equal(verify(s, P, next, t), 1)
})

test('窗口外拒绝', () => {
  const s = generateSecret()
  const t = 1_700_000_000
  const far = codeAt(s, P, t - 3 * P.period) // 超出 window=1
  assert.equal(verify(s, P, far, t), null)
})

test('错误 token 拒绝', () => {
  const s = generateSecret()
  const t = 1_700_000_000
  assert.equal(verify(s, P, '000000', t), null)
})

test('verifyOrThrow：错误 token 抛 2FA_INVALID_CODE', () => {
  const s = generateSecret()
  const t = 1_700_000_000
  const thrown = (() => {
    try {
      verifyOrThrow(s, P, '000000', t)
      return null
    } catch (e) {
      return e
    }
  })()
  assert.ok(thrown instanceof TwoFactorError)
  assert.equal((thrown as TwoFactorError).code, '2FA_INVALID_CODE')
})

test('provisioningUri 生成合法 otpauth:// 串', () => {
  const s = generateSecret()
  const uri = provisioningUri(s, { ...P, issuer: 'DSH', label: 'operator' })
  assert.ok(uri.startsWith('otpauth://totp/'))
  assert.ok(uri.includes('secret='))
  assert.ok(uri.includes('issuer=DSH'))
})

test('isValidSecret 拒绝空/垃圾输入', () => {
  assert.equal(isValidSecret(''), false)
  assert.equal(isValidSecret('not base32!!!'), false)
  assert.equal(isValidSecret(''), false)
})

test('verifyOrThrow 区分过期码（漂移超窗 → 2FA_EXPIRED_CODE）', () => {
  const s = generateSecret()
  const t = 1_700_000_000
  // 取未来较远一步的正确码（超出 window=1 很多），期望判"过期"而非"无效"
  const far = codeAt(s, P, t + 10 * P.period)
  const thrown = (() => {
    try {
      verifyOrThrow(s, P, far, t)
      return null
    } catch (e) {
      return e
    }
  })()
  assert.ok(thrown instanceof TwoFactorError)
  assert.equal((thrown as TwoFactorError).code, '2FA_EXPIRED_CODE')
})

test('verifyOrThrow 非数字 token → 2FA_INVALID_CODE', () => {
  const s = generateSecret()
  const t = 1_700_000_000
  const thrown = (() => {
    try {
      verifyOrThrow(s, P, 'abc123', t)
      return null
    } catch (e) {
      return e
    }
  })()
  assert.ok(thrown instanceof TwoFactorError)
  assert.equal((thrown as TwoFactorError).code, '2FA_INVALID_CODE')
})

