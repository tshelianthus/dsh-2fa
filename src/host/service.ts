/**
 * TwoFactorService：门户层 2FA 的能力编排（bind/verify/unbind/recovery/status）。
 *
 * 依赖：EnrollmentStore（存储层窄接口）、加密（AES-256-GCM）、
 * TOTP（otpauth 封装）、恢复码（bcrypt）。构造注入，便于无 DSH 运行时测试。
 *
 * 防重放（决策/审查 #5）：进程内记录已用 (token, step)，窗口内重复码拒绝。
 */

import {
  generateSecret,
  isValidSecret,
  verifyOrThrow,
  provisioningUri,
} from '../core/totp.js'
import type { TotpParams } from '../core/totp.js'
import { encrypt, decrypt } from '../core/crypto.js'
import { generateRecoveryCodes, consumeRecoveryCode } from '../core/recovery.js'
import type { RecoveryParams } from '../core/recovery.js'
import { err, TwoFactorError } from '../core/errors.js'
import type { EnrollmentStore } from './store.js'
import type { TwoFactorData } from './types.js'

/** service 依赖的 TOTP/恢复码参数（由 host Config 派生）。 */
export interface ServiceConfig {
  totp: TotpParams
  recovery: Pick<RecoveryParams, 'count' | 'length'>
  /** 签发者/账户标签，写入 otpauth URI（供 client 渲染二维码）。 */
  issuer: string
  label: string
  /** 单登记身份 id（默认 'default'）。 */
  enrollmentId: string
  /** 是否在验证失败时记录审计日志。 */
  auditLogEnabled: boolean
}

export interface BindResult {
  /** otpauth:// URI，供 client 渲染二维码。 */
  otpauthUri: string
  /** 明文恢复码（仅此一次返回）。 */
  recoveryCodes: string[]
}

export interface StatusResult {
  enabled: boolean
  enrolledAt: number | null
}

/** 供审计日志使用的失败结果。 */
export interface AuditFailure {
  code: string
  at: number
}

export class TwoFactorService {
  private readonly store: EnrollmentStore
  private readonly config: ServiceConfig
  private readonly masterSecret: string
  /** 可注入时钟（epoch 毫秒），便于确定性地测过期/窗口。 */
  private readonly now: () => number
  /** 审计日志回调（可选），host 层在此写日志。 */
  private readonly audit?: (failure: AuditFailure) => void
  /** 防重放：token -> 已见 step 集合（进程内）。 */
  private readonly seen: Map<string, Set<number>> = new Map()

  constructor(opts: {
    store: EnrollmentStore
    config: ServiceConfig
    masterSecret: string
    now?: () => number
    audit?: (failure: AuditFailure) => void
  }) {
    this.store = opts.store
    this.config = opts.config
    this.masterSecret = opts.masterSecret
    this.now = opts.now ?? (() => Date.now())
    this.audit = opts.audit
  }

  /** 当前是否已绑定（enabled）。 */
  status(): StatusResult {
    const rec = this.store.get(this.config.enrollmentId)
    if (!rec || !rec.enabled) return { enabled: false, enrolledAt: null }
    return { enabled: true, enrolledAt: rec.enrolledAt }
  }

  /**
   * 绑定（F-01）。校验密钥 + 确认码，成功后写入密文 + enabled + 恢复码哈希。
   * 重复绑定拒绝、无效密钥拒绝（2FA_ENROLL_FAILED）。
   */
  async bind(secret: string, token: string): Promise<BindResult> {
    if (this.status().enabled) {
      this.fail(new TwoFactorError('2FA_ENROLL_FAILED'))
      throw err('2FA_ENROLL_FAILED')
    }
    if (!isValidSecret(secret)) {
      this.fail(new TwoFactorError('2FA_ENROLL_FAILED'))
      throw err('2FA_ENROLL_FAILED')
    }
    // 绑定前先验证当前码，确认操作者已正确装载（错误码走 INVALID/EXPIRED）
    this.verifyRaw(secret, token, /* recordReplay */ false)

    const { plain, hashes } = await generateRecoveryCodes({
      count: this.config.recovery.count,
      length: this.config.recovery.length,
    })
    const encryptedSecret = encrypt(secret, this.masterSecret)
    const data: TwoFactorData = {
      encryptedSecret,
      enabled: true,
      recoveryCodeHashes: hashes,
      usedRecoveryCodeIndexes: [],
      enrolledAt: this.now(),
    }
    await this.store.put(this.config.enrollmentId, data)
    return {
      otpauthUri: provisioningUri(secret, {
        ...this.config.totp,
        issuer: this.config.issuer,
        label: this.config.label,
      }),
      recoveryCodes: plain,
    }
  }

  /**
   * 验证（F-02）。未绑 → 2FA_NOT_ENABLED；码错/过期走核心层；防重放拒绝。
   */
  verify(token: string): void {
    const rec = this.requireEnabled()
    const secret = decrypt(rec.encryptedSecret, this.masterSecret)
    this.verifyRaw(secret, token, /* recordReplay */ true)
  }

  /**
   * 解绑（F-03）。需提供有效码；成功后 enabled=false、secret/哈希清空（I-3）。
   * 无效码拒绝（核心层抛 INVALID/EXPIRED）。
   */
  async unbind(token: string): Promise<void> {
    const rec = this.requireEnabled()
    const secret = decrypt(rec.encryptedSecret, this.masterSecret)
    this.verifyRaw(secret, token, /* recordReplay */ true)
    await this.store.put(this.config.enrollmentId, {
      encryptedSecret: '',
      enabled: false,
      recoveryCodeHashes: [],
      usedRecoveryCodeIndexes: [],
      enrolledAt: rec.enrolledAt,
    })
    // 清空重放记录（解绑后旧码无意义）
    this.seen.clear()
  }

  /**
   * 恢复码消费（F-05）。一次性使用，命中未用索引后写入 usedRecoveryCodeIndexes。
   * 无效/已用抛 2FA_INVALID_RECOVERY。
   */
  async recovery(code: string): Promise<void> {
    const rec = this.requireEnabled()
    const hit = await consumeRecoveryCode(
      code,
      rec.recoveryCodeHashes,
      rec.usedRecoveryCodeIndexes,
    )
    const next = {
      ...rec,
      usedRecoveryCodeIndexes: [...rec.usedRecoveryCodeIndexes, hit].sort((a, b) => a - b),
    }
    await this.store.put(this.config.enrollmentId, next)
    // 恢复码也参与重放记录：消费过的码不重复放行
    this.seen.clear()
  }

  /** 生成一个全新密钥（供 client 绑定流程发起）。 */
  generateSecret(): string {
    return generateSecret()
  }

  /**
   * 预配置（provision）：生成密钥 + otpauth URI，但不落盘、不绑定。
   * client 绑定流程先取密钥展示二维码，再带 (secret, token) 调 bind 完成。
   * 已绑定时拒绝（2FA_ENROLL_FAILED）。
   */
  provision(): { secret: string; otpauthUri: string } {
    if (this.status().enabled) {
      throw err('2FA_ENROLL_FAILED')
    }
    const secret = this.generateSecret()
    const otpauthUri = provisioningUri(secret, {
      ...this.config.totp,
      issuer: this.config.issuer,
      label: this.config.label,
    })
    return { secret, otpauthUri }
  }

  /** 当前登记记录（不含解密），仅供 gate/routes 读取状态。 */
  isEnabled(): boolean {
    return this.status().enabled
  }

  // ---- 内部 ----

  private requireEnabled(): TwoFactorData {
    const rec = this.store.get(this.config.enrollmentId)
    if (!rec || !rec.enabled) {
      this.fail(new TwoFactorError('2FA_NOT_ENABLED'))
      throw err('2FA_NOT_ENABLED')
    }
    return rec
  }

  /**
   * 核心验证：算步偏移并做防重放。
   * @param recordReplay true 时把 (token, step) 记入 seen，窗口内重复拒绝。
   */
  private verifyRaw(secret: string, token: string, recordReplay: boolean): number {
    const timestampSec = Math.floor(this.now() / 1000)
    try {
      // verifyOrThrow 区分 INVALID/EXPIRED；返回步偏移（delta）
      const delta = verifyOrThrow(secret, this.config.totp, token, timestampSec)
      if (recordReplay) {
        const step = Math.floor(timestampSec / this.config.totp.period) + delta
        this.recordSeen(token, step)
      }
      return delta
    } catch (e) {
      if (e instanceof TwoFactorError) this.fail(e)
      throw e
    }
  }

  /** 防重放：窗口内同 (token, step) 重复即抛 INVALID。并顺手清理过期窗口。 */
  private recordSeen(token: string, step: number): void {
    const timestampSec = Math.floor(this.now() / 1000)
    const base = Math.floor(timestampSec / this.config.totp.period)
    // 清理：只保留当前窗口内的 step（含前 window 步）
    for (const [k, steps] of this.seen) {
      for (const s of steps) {
        if (s < base - this.config.totp.window - 1) steps.delete(s)
      }
      if (steps.size === 0) this.seen.delete(k)
    }
    let steps = this.seen.get(token)
    if (steps && steps.has(step)) {
      throw err('2FA_INVALID_CODE')
    }
    if (!steps) {
      steps = new Set()
      this.seen.set(token, steps)
    }
    steps.add(step)
  }

  private fail(e: TwoFactorError): void {
    if (this.config.auditLogEnabled && this.audit) {
      this.audit({ code: e.code, at: this.now() })
    }
  }
}

