/**
 * dsh-2fa 错误码与映射（纯数据，无运行时依赖）。
 * 对应规范 §2.6 错误处理表 + R-7 建议新增的 2FA_REQUIRED。
 */

export type TwoFactorErrorCode =
  | '2FA_INVALID_CODE'
  | '2FA_EXPIRED_CODE'
  | '2FA_NOT_ENABLED'
  | '2FA_INVALID_RECOVERY'
  | '2FA_ENROLL_FAILED'
  | '2FA_REQUIRED'

export interface TwoFactorErrorSpec {
  /** 错误码（规范 §2.6）。 */
  code: TwoFactorErrorCode
  /** HTTP 状态。 */
  httpStatus: number
  /** 用户可读提示。 */
  userMessage: string
}

/** 错误码 → 规范定义的完整映射。 */
export const ERROR_SPECS: Readonly<Record<TwoFactorErrorCode, TwoFactorErrorSpec>> = {
  '2FA_INVALID_CODE': {
    code: '2FA_INVALID_CODE',
    httpStatus: 401,
    userMessage: '验证码无效，请重新输入',
  },
  '2FA_EXPIRED_CODE': {
    code: '2FA_EXPIRED_CODE',
    httpStatus: 401,
    userMessage: '验证码已过期，请刷新后重试',
  },
  '2FA_NOT_ENABLED': {
    code: '2FA_NOT_ENABLED',
    httpStatus: 400,
    userMessage: '该账户未启用两步验证',
  },
  '2FA_INVALID_RECOVERY': {
    code: '2FA_INVALID_RECOVERY',
    httpStatus: 401,
    userMessage: '恢复码无效或已被使用',
  },
  '2FA_ENROLL_FAILED': {
    code: '2FA_ENROLL_FAILED',
    httpStatus: 500,
    userMessage: '绑定失败，请重试',
  },
  '2FA_REQUIRED': {
    code: '2FA_REQUIRED',
    httpStatus: 401,
    userMessage: '未通过门户验证',
  },
}

/** 带错误码的领域错误。 */
export class TwoFactorError extends Error {
  readonly code: TwoFactorErrorCode
  readonly httpStatus: number

  constructor(code: TwoFactorErrorCode) {
    const spec = ERROR_SPECS[code]
    super(spec.userMessage)
    this.name = 'TwoFactorError'
    this.code = spec.code
    this.httpStatus = spec.httpStatus
  }
}

/** 便捷构造器。 */
export function err(code: TwoFactorErrorCode): TwoFactorError {
  return new TwoFactorError(code)
}
