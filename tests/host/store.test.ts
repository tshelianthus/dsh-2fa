/**
 * 存储层 domain 声明测试：identity/version/table 及命名约束。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { twoFactorDomainSpec, DOMAIN_NAME, DOMAIN_VERSION, TABLE_ENROLLMENTS } from '../../src/host/store.js'
import { twoFactorRecord } from '../../src/host/types.js'

test('domain 声明：name/version/table 正确', () => {
  assert.equal(twoFactorDomainSpec.name, DOMAIN_NAME)
  assert.equal(twoFactorDomainSpec.version, DOMAIN_VERSION)
  assert.ok(twoFactorDomainSpec.tables[TABLE_ENROLLMENTS])
})

test('domain 名符合 UNIT_NAME_RE（无连字符）', () => {
  // defineDomain 在模块加载时即校验命名；此处显式回归 domain 名不含连字符
  assert.match(DOMAIN_NAME, /^[a-z][a-z0-9_]*$/)
})

test('记录 schema 可校验合法 TwoFactorData', () => {
  const ok = twoFactorRecord.safeParse({
    encryptedSecret: 'v1:210000:abc:def:ghi:jkl',
    enabled: true,
    recoveryCodeHashes: ['x'],
    usedRecoveryCodeIndexes: [0],
    enrolledAt: 1700000000000,
  })
  assert.equal(ok.success, true)
  // 非法：enabled 非布尔
  const bad = twoFactorRecord.safeParse({
    encryptedSecret: 'v',
    enabled: 'yes',
    recoveryCodeHashes: [],
    usedRecoveryCodeIndexes: [],
    enrolledAt: 1,
  })
  assert.equal(bad.success, false)
})
