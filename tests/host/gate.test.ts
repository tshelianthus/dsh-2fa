/**
 * T6 — 门户门状态机测试（TDD 矩阵 T6：门态拦截/放行/复位）。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Gate } from '../../src/host/gate.js'
import { TwoFactorError } from '../../src/core/errors.js'

test('T6 门：初始未过门，guard 抛 2FA_REQUIRED', () => {
  const gate = new Gate()
  assert.equal(gate.unlocked, false)
  const thrown = run(() => gate.guard())
  assert.equal(thrown.code, "2FA_REQUIRED")
  assert.equal(thrown.httpStatus, 401)
})

test('T6 门：过门后 guard 放行', () => {
  const gate = new Gate()
  gate.unlock()
  assert.equal(gate.unlocked, true)
  assert.equal(gate.guard(), true)
})

test('T6 门：lock 复位后再次拦截', () => {
  const gate = new Gate()
  gate.unlock()
  assert.equal(gate.guard(), true)
  gate.lock()
  assert.equal(gate.unlocked, false)
  const thrown = run(() => gate.guard())
  assert.equal(thrown.code, "2FA_REQUIRED")
})

test('T6 门：重启复位——新实例即未过门（进程内状态）', () => {
  const a = new Gate()
  a.unlock()
  assert.equal(a.unlocked, true)
  // 模拟进程重启：新实例天然复位
  const b = new Gate()
  assert.equal(b.unlocked, false)
})

function run(fn: () => void): TwoFactorError {
  try { fn(); throw new Error("expected throw") }
  catch (e) {
    assert.ok(e instanceof TwoFactorError, "expected TwoFactorError")
    return e as TwoFactorError
  }
}
