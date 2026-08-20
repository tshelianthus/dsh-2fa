/**
 * T6-ext — 门户门执行拦截判定（guard 本体）测试。
 *
 * 判定函数 decideGate / makeGuard 抽成纯函数，脱离真实 ctx.tools，
 * 用现有内存 store 假件 + Gate 测三分支（无 DSH 运行时）。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideGate, makeGuard, GUARD_REASON } from '../../src/host/guard.js'
import { Gate } from '../../src/host/gate.js'
import { TwoFactorService } from '../../src/host/service.js'
import type { ServiceConfig } from '../../src/host/service.js'
import { codeAt } from '../../src/core/totp.js'
import { MemoryStore, FIXED_SECRET, FIXED_TIMESTAMP } from './_mem-store.js'

const MASTER = "test-master-key"

function makeService(): TwoFactorService {
  const config: ServiceConfig = {
    totp: { period: 30, digits: 6, window: 1 },
    recovery: { count: 10, length: 8 },
    issuer: 'DSH',
    label: 'operator',
    enrollmentId: 'default',
    auditLogEnabled: true,
  }
  return new TwoFactorService({
    store: new MemoryStore(),
    config,
    masterSecret: MASTER,
    now: () => FIXED_TIMESTAMP * 1000,
  })
}

function tokenAt(sec: number) {
  return codeAt(FIXED_SECRET, { period: 30, digits: 6, window: 1 }, sec)
}

/** 一个已启用（走公开 bind 落盘）的 service。 */
async function enabledService(): Promise<TwoFactorService> {
  const service = makeService()
  await service.bind(FIXED_SECRET, tokenAt(FIXED_TIMESTAMP))
  return service
}

test('T6-ext guard：未启用 2FA → 放行（返回 undefined）', async () => {
  const service = makeService() // 未 bind，isEnabled()=false
  const gate = new Gate()

  assert.equal(service.isEnabled(), false)
  assert.equal(gate.unlocked, false)

  // 纯判定：未启用 → 无视门态，放行
  assert.equal(decideGate(service.isEnabled(), gate.unlocked), undefined)

  // makeGuard 包装后语义一致
  const guard = makeGuard(service, gate)
  assert.equal(guard({} as any), undefined)
})

test('T6-ext guard：已启用且门 locked → 返回 2FA_REQUIRED reason', async () => {
  const service = await enabledService()
  const gate = new Gate() // 初始 locked
  assert.equal(service.isEnabled(), true)
  assert.equal(gate.unlocked, false)

  assert.equal(decideGate(service.isEnabled(), gate.unlocked), GUARD_REASON)

  const guard = makeGuard(service, gate)
  assert.equal(guard({} as any), GUARD_REASON)
})

test('T6-ext guard：已启用且门 unlocked → 放行（返回 undefined）', async () => {
  const service = await enabledService()
  const gate = new Gate()
  gate.unlock()
  assert.equal(service.isEnabled(), true)
  assert.equal(gate.unlocked, true)

  assert.equal(decideGate(service.isEnabled(), gate.unlocked), undefined)

  const guard = makeGuard(service, gate)
  assert.equal(guard({} as any), undefined)
})

test('T6-ext guard：reason 文案稳定为 2FA_REQUIRED: 未通过门户验证', () => {
  assert.equal(GUARD_REASON, '2FA_REQUIRED: 未通过门户验证')
  assert.match(GUARD_REASON, /^2FA_REQUIRED/)
})
