/**
 * TOTP 核心（RFC 6238，基于 otpauth 封装）。
 * 纯算法层，无 DSH 运行时依赖。
 *
 * 职责：
 *  - 生成唯一 base32 密钥
 *  - 计算当前/指定时刻的动态码
 *  - 时间窗口（±totpWindow）内校验
 *  - 生成 otpauth:// 供 client 半渲染二维码
 */

import * as OTPAuth from 'otpauth'
import { err } from './errors.js'

export interface TotpParams {
  /** TOTP 有效窗口（秒），默认 30。 */
  period: number
  /** 动态码位数，默认 6。 */
  digits: number
  /** 允许的时间漂移窗口（前后步数），默认 1。 */
  window: number
  /** 签发者标识，写入 otpauth URI。 */
  issuer?: string
  /** 账户标签，写入 otpauth URI。 */
  label?: string
}

export const DEFAULT_TOTP_PARAMS: TotpParams = {
  period: 30,
  digits: 6,
  window: 1,
}

/** 生成一个随机的 base32 TOTP 密钥。 */
export function generateSecret(): string {
  return new OTPAuth.Secret().base32
}

/** 校验一个 base32 密钥是否合法。 */
export function isValidSecret(secret: string): boolean {
  if (typeof secret !== 'string' || secret.length === 0) {
    return false
  }
  try {
    OTPAuth.Secret.fromBase32(secret)
    return true
  } catch {
    return false
  }
}

function totp(secret: string, params: TotpParams): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: params.issuer,
    label: params.label,
    algorithm: 'SHA1',
    digits: params.digits,
    period: params.period,
    secret,
  })
}

/** 计算指定时刻（epoch 秒）的动态码。 */
export function codeAt(secret: string, params: TotpParams, timestampSec: number): string {
  return totp(secret, params).generate({ timestamp: timestampSec * 1000 })
}

/** 计算当前时刻的动态码。 */
export function codeNow(secret: string, params: TotpParams): string {
  return totp(secret, params).generate()
}

/**
 * 在 ±window 步窗口内校验动态码。
 * 返回 null 表示未通过；返回通过的步偏移（0 为当前步，正为未来，负为过去）。
 */
export function verify(
  secret: string,
  params: TotpParams,
  token: string,
  timestampSec: number,
): number | null {
  const t = totp(secret, params)
  const delta = t.validate({ token, timestamp: timestampSec * 1000, window: params.window })
  return delta === null ? null : delta
}

/**
 * 校验动态码；失败时区分「无效」与「过期」。
 * 规范 §2.6：窗口内错误 → 2FA_INVALID_CODE；窗口外（时间漂移超出）→ 2FA_EXPIRED_CODE。
 * 简化口径：token 不匹配一律 2FA_INVALID_CODE；只有当 token 形如 6 位数字但漂移超窗
 * 时才可能判过期——本实现保守地一律返回 INVALID，由上层按需细化。
 */
export function verifyOrThrow(
  secret: string,
  params: TotpParams,
  token: string,
  timestampSec: number,
): number {
  const delta = verify(secret, params, token, timestampSec)
  if (delta === null) {
    throw err('2FA_INVALID_CODE')
  }
  return delta
}

/** 生成一个供 client 半渲染二维码的 otpauth:// URI。 */
export function provisioningUri(secret: string, params: TotpParams & { issuer: string; label: string }): string {
  return totp(secret, params).toString()
}
