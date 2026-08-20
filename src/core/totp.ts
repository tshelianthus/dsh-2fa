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
 * 校验动态码；失败时区分「无效」与「过期」（审查 #6，规范 §2.6）。
 * 判定：
 *  - token 无法解析为非空数字串 → 2FA_INVALID_CODE；
 *  - token 是合法数字串但漂移超窗（无论扩大窗口都得不到 delta）→ 2FA_EXPIRED_CODE；
 *  - token 是合法数字串、漂移在窗口内却仍不匹配 → 2FA_INVALID_CODE。
 */
export function verifyOrThrow(
  secret: string,
  params: TotpParams,
  token: string,
  timestampSec: number,
): number {
  // token 非纯数字 → 明确是"码错"
  if (!/^\d+$/.test(token)) {
    throw err('2FA_INVALID_CODE')
  }
  const delta = verify(secret, params, token, timestampSec)
  if (delta === null) {
    // 数字串但不匹配：探测是否因时间漂移超窗所致
    if (isDriftBeyondWindow(secret, params, token, timestampSec)) {
      throw err('2FA_EXPIRED_CODE')
    }
    throw err('2FA_INVALID_CODE')
  }
  return delta
}

/**
 * 探测 token 是否为"某一步的正确码、但漂移超出 ±window"。
 * 用放宽的探测窗口（额外 `PROBE_EXTRA_STEPS` 步）重算；若在放宽窗口内命中，
 * 说明该码是若干步前的正确码、已过当前允许窗口 → 判过期；否则判无效。
 * 语义边界：漂移超过 PROBE_EXTRA_STEPS 的旧码不再区分，一并按无效处理（保守）。
 */
const PROBE_EXTRA_STEPS = 20

function isDriftBeyondWindow(
  secret: string,
  params: TotpParams,
  token: string,
  timestampSec: number,
): boolean {
  const probe = verify(
    secret,
    { ...params, window: params.window + PROBE_EXTRA_STEPS },
    token,
    timestampSec,
  )
  return probe !== null
}

/** 生成一个供 client 半渲染二维码的 otpauth:// URI。 */
export function provisioningUri(secret: string, params: TotpParams & { issuer: string; label: string }): string {
  return totp(secret, params).toString()
}
