/**
 * dsh-2fa host 半插件入口（命名空间导出，禁 default export，见 DL-003）。
 *
 * 职责：读取主密钥、打开存储域、装配 TwoFactorService + Gate、注册 /api/2fa/* 路由。
 */

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { twoFactorDomainSpec, TwoFactorStore } from './host/store.js'
import { TwoFactorService } from './host/service.js'
import type { ServiceConfig } from './host/service.js'
import { Gate } from './host/gate.js'
import { makeGuard } from './host/guard.js'
import { registerTwoFactorRoutes } from './host/routes.js'
import { DEFAULT_ENROLLMENT_ID } from './host/types.js'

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
  /** 绑定身份 id；单操作者默认 default（见决策 D-02）。 */
  enrollmentId: Schema.string().default('default'),
})

/** 配置类型（schemastery 校验后的输出类型）。 */
export type ConfigType = ReturnType<typeof Config>

/** host 侧依赖服务：存储域 + webserver（见 DL-003 真实契约）。 */
export const inject = ['storageDomain', 'webServer', 'tools']

/** Config → ServiceConfig 派生（totp / recovery / 身份）。 */
export function toServiceConfig(config: ConfigType): ServiceConfig {
  return {
    totp: {
      period: config.totpPeriod,
      digits: config.totpDigits,
      window: config.totpWindow,
    },
    recovery: {
      count: config.recoveryCodesCount,
      length: config.recoveryCodeLength,
    },
    issuer: 'DSH',
    label: 'operator',
    enrollmentId: config.enrollmentId || DEFAULT_ENROLLMENT_ID,
    auditLogEnabled: config.auditLogEnabled,
  }
}

/**
 * 插件启动。
 * 1) 校验主密钥（DSH_2FA_KEY，缺失即同步抛错）；
 * 2) 打开存储域（ctx.effect 挂 Domain.close）；
 * 3) 装配 TwoFactorService + Gate 并注册路由。
 */
export async function apply(ctx: Context, config: ConfigType): Promise<void> {
  const masterSecret = process.env.DSH_2FA_KEY
  if (!masterSecret || masterSecret.length === 0) {
    throw new Error(
      '[dsh-2fa] DSH_2FA_KEY 环境变量缺失：TOTP 密钥与恢复码必须加密存储，请先设置主密钥再启动。',
    )
  }

  const domain = await ctx.storageDomain.open(twoFactorDomainSpec)
  ctx.effect(() => () => domain.close(), "dsh-2fa: storageDomain.close")

  const store = new TwoFactorStore(domain)
  const service = new TwoFactorService({
    store,
    config: toServiceConfig(config),
    masterSecret,
    audit: (failure) => {
      ctx.logger("dsh-2fa").warn(
        `2FA audit failure: code=${failure.code} at=${new Date(failure.at).toISOString()}`,
      )
    },
  })
  const gate = new Gate()

  const removeRoutes = registerTwoFactorRoutes(ctx, service, gate)
  ctx.effect(() => removeRoutes, "dsh-2fa: routes")

  // 执行拦截（DL-010 / G-1）：把「未过门」编进 ctx.tools 统一工具分发管线。
  // 未启用 2FA → 无可过之门放行；已启用但未过门 → 返回 reason 拒绝；
  // 过门/未启用 → undefined 放行。验证闭环走 HTTP /api/2fa/verify，不经 ToolRuntime。
  const removeGuard = ctx.tools.guard(makeGuard(service, gate))
  ctx.effect(() => removeGuard, 'dsh-2fa: tools.guard')

  // 暴露运行句柄，供其他 host 服务 / 受保护能力在入口处调用 gate.guard()（G-1）。
  const offProvide = ctx.provide('dsh-2fa', { service, gate })
  ctx.effect(() => offProvide, 'dsh-2fa: provide')
}

// 补导出（供测试与消费者引用，不破坏命名空间导出契约）
export { TwoFactorService } from './host/service.js'
export { TwoFactorStore, twoFactorDomainSpec } from './host/store.js'
export { Gate } from './host/gate.js'
export { makeGuard, decideGate, GUARD_REASON } from './host/guard.js'
export { registerTwoFactorRoutes } from './host/routes.js'
export { DEFAULT_ENROLLMENT_ID } from './host/types.js'
export type { TwoFactorData } from './host/types.js'
