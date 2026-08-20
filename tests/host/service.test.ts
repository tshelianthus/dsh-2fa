/**
 * T2（绑定）/ T3（验证）/ T5（解绑）— TwoFactorService 测试（TDD 矩阵）。
 * 用内存 EnrollmentStore + 固定时钟 + 固定密钥，无 DSH 运行时。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TwoFactorService } from '../../src/host/service.js'
import type { ServiceConfig } from '../../src/host/service.js'
import { TwoFactorError } from '../../src/core/errors.js'
import { codeAt } from '../../src/core/totp.js'
import { encrypt, decrypt } from '../../src/core/crypto.js'
import { MemoryStore, FIXED_SECRET, FIXED_TIMESTAMP } from './_mem-store.js'

const MASTER = "test-master-key"

function makeService(opts: {
  now?: number
  count?: number
  length?: number
  auditLogEnabled?: boolean
  auditCalls?: { code: string; at: number }[]
} = {}) {
  const nowSec = opts.now ?? FIXED_TIMESTAMP
  const config: ServiceConfig = {
    totp: { period: 30, digits: 6, window: 1 },
    recovery: { count: opts.count ?? 10, length: opts.length ?? 8 },
    issuer: 'DSH',
    label: 'operator',
    enrollmentId: 'default',
    auditLogEnabled: opts.auditLogEnabled ?? true,
  }
  const store = new MemoryStore()
  const service = new TwoFactorService({
    store,
    config,
    masterSecret: MASTER,
    now: () => nowSec * 1000,
    audit: opts.auditCalls ? (f) => opts.auditCalls.push(f) : undefined,
  })
  return { store, service, config, nowSec }
}

function tokenAt(sec: number, period = 30, digits = 6) {
  return codeAt(FIXED_SECRET, { period, digits, window: 1 }, sec)
}

// ---- T2 绑定 ----

test("T2 绑定：写入密文 + enabled + 生成恢复码哈希", async () => {
  const { store, service } = makeService({ count: 5, length: 8 })
  const token = tokenAt(FIXED_TIMESTAMP)
  const result = await service.bind(FIXED_SECRET, token)
  assert.ok(result.otpauthUri.startsWith("otpauth://totp/"))
  assert.equal(result.recoveryCodes.length, 5)
  for (const c of result.recoveryCodes) assert.equal(c.length, 8)

  const rec = store.get("default")
  assert.ok(rec)
  assert.equal(rec.enabled, true)
  assert.equal(rec.recoveryCodeHashes.length, 5)
  assert.deepEqual(rec.usedRecoveryCodeIndexes, [])
  assert.equal(rec.enrolledAt, FIXED_TIMESTAMP * 1000)
  // 密文可解，且等于原密钥（I-3：绝不存明文）
  assert.notEqual(rec.encryptedSecret, FIXED_SECRET)
  assert.equal(decrypt(rec.encryptedSecret, MASTER), FIXED_SECRET)
})

test("T2 绑定：重复绑定拒绝（2FA_ENROLL_FAILED）", async () => {
  const { service } = makeService()
  await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  const thrown = await (async () => {
    try {
      await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
      return null
    } catch (e) { return e }
  })()
  assert.ok(thrown instanceof TwoFactorError)
  assert.equal((thrown as TwoFactorError).code, "2FA_ENROLL_FAILED")
})

test("T2 绑定：无效密钥拒绝（2FA_ENROLL_FAILED）", async () => {
  const { service } = makeService()
  const thrown = await (async () => {
    try {
      await service.bind("not-valid-secret!!!", "000000")
      return null
    } catch (e) { return e }
  })()
  assert.ok(thrown instanceof TwoFactorError)
  assert.equal((thrown as TwoFactorError).code, "2FA_ENROLL_FAILED")
})

// ---- T3 验证 ----

test("T3 验证：正确码放行", async () => {
  const { service } = makeService()
  await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  assert.doesNotThrow(() => service.verify(tokenAt(FIXED_TIMESTAMP)))
})

test("T3 验证：错误码 2FA_INVALID_CODE", async () => {
  const { service } = makeService()
  await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  const thrown = run(() => service.verify("000000"))
  assert.equal(thrown.code, "2FA_INVALID_CODE")
})

test("T3 验证：过期码 2FA_EXPIRED_CODE（漂移超窗）", async () => {
  const { service } = makeService()
  await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  // 未来 10 步的正确码，漂移超 window=1 → EXPIRED（probe 窗口内）
  const far = tokenAt(FIXED_TIMESTAMP + 10 * 30)
  const thrown = run(() => service.verify(far))
  assert.equal(thrown.code, "2FA_EXPIRED_CODE")
})

test("T3 验证：未绑 2FA_NOT_ENABLED", () => {
  const { service } = makeService()
  const thrown = run(() => service.verify("000000"))
  assert.equal(thrown.code, "2FA_NOT_ENABLED")
})

test("T3 验证：防重放——同 (token, step) 窗口内重复码拒绝", async () => {
  const { service } = makeService()
  await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  const token = tokenAt(FIXED_TIMESTAMP)
  service.verify(token) // 第一次放行
  const thrown = run(() => service.verify(token))
  assert.equal(thrown.code, "2FA_INVALID_CODE")
})

// ---- T5 解绑 ----

test("T5 解绑：有效码 → enabled=false、secret/哈希清空", async () => {
  const { store, service } = makeService()
  await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  await service.unbind(tokenAt(FIXED_TIMESTAMP))
  const rec = store.get("default")
  assert.ok(rec)
  assert.equal(rec.enabled, false)
  assert.equal(rec.encryptedSecret, "")
  assert.deepEqual(rec.recoveryCodeHashes, [])
  assert.deepEqual(rec.usedRecoveryCodeIndexes, [])
})

test("T5 解绑：无效码拒绝", async () => {
  const { store, service } = makeService()
  await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  const thrown = await (async () => {
    try { await service.unbind("000000"); return null } catch (e) { return e }
  })()
  assert.ok(thrown instanceof TwoFactorError)
  assert.equal((thrown as TwoFactorError).code, "2FA_INVALID_CODE")
  // 仍保持 bound 状态
  assert.equal(store.get("default").enabled, true)
})

// ---- 恢复码（T4 在 core 已测，此处补 service 消费持久化） ----

test("T4+ 恢复码：消费后写入 usedRecoveryCodeIndexes 且一次性", async () => {
  const { store, service } = makeService({ count: 3 })
  const bind = await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  await service.recovery(bind.recoveryCodes[1])
  let rec = store.get("default")
  assert.deepEqual(rec.usedRecoveryCodeIndexes, [1])
  // 再次用同一恢复码 → 拒绝
  const thrown = await (async () => {
    try { await service.recovery(bind.recoveryCodes[1]); return null } catch (e) { return e }
  })()
  assert.equal((thrown as TwoFactorError).code, "2FA_INVALID_RECOVERY")
  // 用另一个有效码仍可放行
  await service.recovery(bind.recoveryCodes[0])
  rec = store.get("default")
  assert.deepEqual(rec.usedRecoveryCodeIndexes, [0, 1])
})

// ---- 审计 ----

test("T7 审计：失败记录 code + at；auditLogEnabled=false 不记", async () => {
  const calls: { code: string; at: number }[] = []
  const { service } = makeService({ auditCalls: calls })
  await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  run(() => service.verify("000000"))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].code, "2FA_INVALID_CODE")
  assert.equal(calls[0].at, FIXED_TIMESTAMP * 1000)

  const calls2: { code: string; at: number }[] = []
  const { service: svc2 } = makeService({ auditCalls: calls2, auditLogEnabled: false })
  await svc2.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  run(() => svc2.verify("000000"))
  assert.equal(calls2.length, 0)
})

function run(fn: () => void): TwoFactorError {
  try { fn(); throw new Error("expected throw") }
  catch (e) {
    assert.ok(e instanceof TwoFactorError, "expected TwoFactorError")
    return e as TwoFactorError
  }
}
