/**
 * 存储层（domain two-factor，version 1，单表 enrollments，key = enrollmentId）。
 *
 * 对应决策 D-05：domain 声明一次（defineDomain），打开用 ctx.storageDomain.open(...)，
 * 关闭挂 ctx.effect（Domain.close()），后端为 storage 的 json backend。
 *
 * 记录 schema（twoFactorRecord）是 durable 边界校验器，类型由 z.infer 派生；
 * 本文件只暴露窄接口 Store / 具体 TwoFactorStore，供 TwoFactorService 依赖，
 * 便于在无 DSH 运行时的情况下用内存假件测试（T2/T3/T5/T6 依赖）。
 */

import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { Domain, KvTable } from '@deepseek-ai/dsh-storage-domain'
import { twoFactorRecord } from './types.js'
import type { TwoFactorData } from './types.js'

/** domain 名（也作为后端 unit 名）。注意：defineDomain 要求匹配 UNIT_NAME_RE /^[a-z][a-z0-9_]*$/，故用下划线而非连字符。 */
export const DOMAIN_NAME = 'two_factor'
/** domain 版本。 */
export const DOMAIN_VERSION = 1
/** 单表名。 */
export const TABLE_ENROLLMENTS = 'enrollments'

/**
 * domain 声明（单源）。identity/version/layout 都由它派生：
 * 打开时若介质上版本不符会 reject（version-mismatch）。
 */
export const twoFactorDomainSpec = defineDomain({
  name: DOMAIN_NAME,
  version: DOMAIN_VERSION,
  tables: { enrollments: domainTable(twoFactorRecord) },
})

/** 存储层窄接口：service 依赖它，测试可用内存实现替换。 */
export interface EnrollmentStore {
  /** 读一条登记（同步，权威内存态）；缺失返回 undefined。 */
  get(enrollmentId: string): TwoFactorData | undefined
  /** 插入或覆盖一条登记（durable，写链串行化）。 */
  put(enrollmentId: string, data: TwoFactorData): Promise<void>
  /** 删除一条登记；缺失幂等返回 false。 */
  delete(enrollmentId: string): Promise<boolean>
  /** 原子读改写：fn 看到写链当前值；缺失 key 会 reject。 */
  update(enrollmentId: string, fn: (current: TwoFactorData) => TwoFactorData): Promise<TwoFactorData>
}

/**
 * 基于已打开 Domain 手柄的存储实现。
 * 打开/关闭生命周期由 host index 持有（ctx.effect 关 Domain），
 * 本类只把 enrollments 表面收敛成窄接口。
 */
export class TwoFactorStore implements EnrollmentStore {
  private readonly table: KvTable<string, TwoFactorData>

  constructor(domain: Domain<typeof twoFactorDomainSpec>) {
    this.table = domain.table(TABLE_ENROLLMENTS)
  }

  get(enrollmentId: string): TwoFactorData | undefined {
    return this.table.get(enrollmentId)
  }

  put(enrollmentId: string, data: TwoFactorData): Promise<void> {
    return this.table.put(enrollmentId, data)
  }

  delete(enrollmentId: string): Promise<boolean> {
    return this.table.delete(enrollmentId)
  }

  update(
    enrollmentId: string,
    fn: (current: TwoFactorData) => TwoFactorData,
  ): Promise<TwoFactorData> {
    return this.table.update(enrollmentId, fn)
  }
}
