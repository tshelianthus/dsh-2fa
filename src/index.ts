/**
 * dsh-2fa host 半插件入口（命名空间导出，禁 default export）。
 * 对应规范 §2.3 Config（7 字段）、§3.3.1 骨架。
 *
 * 当前状态：Config 校验 + 插件装载骨架。TwoFactorService / 存储域 / 门户门
 * 在后续里程碑接入（规划阶段三第 3-5 步）；注入面到那时再补真实服务清单。
 */

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'

/** 插件名。 */
export const name = 'dsh-2fa'

/** 配置 schema（规范 §2.3，自完备校验约束）。 */
export const Config = Schema.object({
  /** TOTP 有效窗口（秒），默认 30。 */
  totpPeriod: Schema.number().min(10).max(300).step(1).default(30),
  /** TOTP 动态码位数，默认 6。 */
  totpDigits: Schema.number().min(6).max(8).step(1).default(6),
  /** 允许的时间漂移窗口（前后步数），默认 1。 */
  totpWindow: Schema.number().min(0).max(10).step(1).default(1),
  /** 恢复码数量，默认 10。 */
  recoveryCodesCount: Schema.number().min(1).max(100).step(1).default(10),
  /** 恢复码长度（字符数），默认 8。 */
  recoveryCodeLength: Schema.number().min(6).max(16).step(1).default(8),
  /** 是否在登录失败时记录审计日志，默认 true。 */
  auditLogEnabled: Schema.boolean().default(true),
  /** 绑定身份 id；单操作者默认 'default'（见决策 D-02）。 */
  enrollmentId: Schema.string().default('default'),
})

/** 配置类型（schemastery 校验后的输出类型）。 */
export type ConfigType = ReturnType<typeof Config>

/** host 侧依赖服务；随存储层/webserver 接入时补全真实清单（见 DL-003）。 */
export const inject: string[] = []

/**
 * 插件启动。
 * 当前：校验配置已由 schemastery 完成，此处读取主密钥（DSH_2FA_KEY，缺失即报错）。
 * 真正的能力（TwoFactorService / 存储域 / 门户门）在后续里程碑接入。
 */
export function apply(_ctx: Context, _config: ConfigType): void {
  // 主密钥校验：不变式 I-3 依赖；缺失时启动即报错（见决策 D-04 / 审查 #11）。
  const masterSecret = process.env.DSH_2FA_KEY
  if (!masterSecret || masterSecret.length === 0) {
    throw new Error(
      '[dsh-2fa] DSH_2FA_KEY 环境变量缺失：TOTP 密钥与恢复码必须加密存储，请先设置主密钥再启动。',
    )
  }
}
