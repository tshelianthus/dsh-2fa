/**
 * T4 — 恢复码测试（规范 §3.2.4，TDD 矩阵 T4）。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  generateRecoveryCodes,
  consumeRecoveryCode,
  resolveParams,
  type RecoveryParams,
} from '../../src/core/recovery.js'
import { TwoFactorError } from '../../src/core/errors.js'

test('生成数量与长度符合配置，明文仅此一份、哈希另存', async () => {
  const p: RecoveryParams = { count: 10, length: 8, bcryptRounds: 4 }
  const { plain, hashes } = await generateRecoveryCodes(p)
  assert.equal(plain.length, 10)
  assert.equal(hashes.length, 10)
  for (const c of plain) {
    assert.equal(c.length, 8)
  }
  // 哈希与明文不同，且不以明文持久化
  for (let i = 0; i < hashes.length; i++) {
    assert.notEqual(hashes[i], plain[i])
  }
})

test('唯一性：同批恢复码互不相同', async () => {
  const p: RecoveryParams = { count: 20, length: 8, bcryptRounds: 4 }
  const { plain } = await generateRecoveryCodes(p)
  assert.equal(new Set(plain).size, 20)
})

test('正确恢复码消费成功，返回命中索引', async () => {
  const p: RecoveryParams = { count: 5, length: 8, bcryptRounds: 4 }
  const { plain, hashes } = await generateRecoveryCodes(p)
  const idx = await consumeRecoveryCode(plain[2], hashes, [])
  assert.equal(idx, 2)
})

test('已使用的恢复码再次提交被拒绝', async () => {
  const p: RecoveryParams = { count: 3, length: 8, bcryptRounds: 4 }
  const { plain, hashes } = await generateRecoveryCodes(p)
  const idx = await consumeRecoveryCode(plain[0], hashes, [])
  assert.equal(idx, 0)
  // 再次用同一码（此时 0 已标记 used）
  const thrown = await (async () => {
    try {
      await consumeRecoveryCode(plain[0], hashes, [0])
      return null
    } catch (e) {
      return e
    }
  })()
  assert.ok(thrown instanceof TwoFactorError)
  assert.equal((thrown as TwoFactorError).code, '2FA_INVALID_RECOVERY')
})

test('不存在的恢复码被拒绝', async () => {
  const p: RecoveryParams = { count: 3, length: 8, bcryptRounds: 4 }
  const { hashes } = await generateRecoveryCodes(p)
  const thrown = await (async () => {
    try {
      await consumeRecoveryCode('FFFFFFFF', hashes, [])
      return null
    } catch (e) {
      return e
    }
  })()
  assert.ok(thrown instanceof TwoFactorError)
  assert.equal((thrown as TwoFactorError).code, '2FA_INVALID_RECOVERY')
})

test('全部用尽后拒绝（用完即失效）', async () => {
  const p: RecoveryParams = { count: 2, length: 8, bcryptRounds: 4 }
  const { plain, hashes } = await generateRecoveryCodes(p)
  const used = [0, 1]
  const thrown = await (async () => {
    try {
      await consumeRecoveryCode(plain[0], hashes, used)
      return null
    } catch (e) {
      return e
    }
  })()
  assert.ok(thrown instanceof TwoFactorError)
  assert.equal((thrown as TwoFactorError).code, '2FA_INVALID_RECOVERY')
})

test('非法参数：count/length 非正整数抛错', () => {
  assert.throws(() => resolveParams({ count: 0 }))
  assert.throws(() => resolveParams({ length: 0 }))
  assert.throws(() => resolveParams({ count: -1 }))
})

test('缺省参数合并默认值', () => {
  const p = resolveParams(undefined)
  assert.equal(p.count, 10)
  assert.equal(p.length, 8)
  assert.equal(p.bcryptRounds, 10)
})

