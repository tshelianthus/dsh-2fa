/**
 * 内存 EnrollmentStore 假件：实现存储层窄接口，供 host 层测试在无 DSH 运行时下使用。
 */
import type { EnrollmentStore } from '../../src/host/store.js'
import type { TwoFactorData } from '../../src/host/types.js'

export class MemoryStore implements EnrollmentStore {
  private map = new Map<string, TwoFactorData>()

  get(enrollmentId: string): TwoFactorData | undefined {
    return this.map.get(enrollmentId)
  }

  async put(enrollmentId: string, data: TwoFactorData): Promise<void> {
    this.map.set(enrollmentId, structuredClone(data))
  }

  async delete(enrollmentId: string): Promise<boolean> {
    return this.map.delete(enrollmentId)
  }

  async update(
    enrollmentId: string,
    fn: (current: TwoFactorData) => TwoFactorData,
  ): Promise<TwoFactorData> {
    const current = this.map.get(enrollmentId)
    if (!current) throw new Error('missing-key')
    const next = structuredClone(fn(current))
    this.map.set(enrollmentId, next)
    return next
  }
}

/** 固定 base32 密钥（合法，用于确定测试）。 */
export const FIXED_SECRET = 'JBSWY3DPEHPK3PXP'

/** 固定时间戳（epoch 秒）。 */
export const FIXED_TIMESTAMP = 1_700_000_000
