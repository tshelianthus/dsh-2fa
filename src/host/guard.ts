/**
 * 门户门执行拦截（tools guard）：把「未过门」语义编进统一工具分发管线。
 *
 * 决策（DL-010 / 挂载点调研 §2）：
 *  - 拦截点 = DSH 的 ToolRuntime（ctx.tools），一个 guard 覆盖全部 20+ 工具
 *    （含 run_code 及其 SDK 子调用 bash/fs/subagent/…），不必逐工具枚举；
 *  - 拦截方式 = ctx.tools.guard() 硬门（同步单调 deny，返回 reason 即拒绝）；
 *  - 门状态 = 全局单开关（整台 DSH 一个「未过/已过」，进程重启复位，与 Gate 一致）；
 *  - 验证交互走 HTTP /api/2fa/verify（不经 ToolRuntime，故过码自解死锁）。
 *
 * 本文件把「判定本体」抽成纯函数，脱离 ctx.tools 可单测（T6-ext 三分支）。
 */

import type { ToolExecution, ToolGuard } from '@deepseek-ai/dsh-tools'
import type { Gate } from './gate.js'
import type { TwoFactorService } from './service.js'

/** guard 拒绝 reason（未过门）。 */
export const GUARD_REASON = '2FA_REQUIRED: 未通过门户验证'

/**
 * 判定本体（纯函数，无 ctx.tools / 无副作用）：
 *  - 未启用 2FA → 无可过之门，放行（undefined）；
 *  - 已启用且门 locked → 返回 reason 拒绝；
 *  - 已启用且门 unlocked → 放行（undefined）。
 */
export function decideGate(isEnabled: boolean, unlocked: boolean): string | undefined {
  if (!isEnabled) return undefined
  if (!unlocked) return GUARD_REASON
  return undefined
}

/**
 * 由 service + gate 派生一个 ToolGuard（返回 reason 即拒，undefined 放行）。
 * 直接作为 ctx.tools.guard(makeGuard(service, gate)) 注册。
 */
export function makeGuard(service: TwoFactorService, gate: Gate): ToolGuard {
  return (_execution: Readonly<ToolExecution>) => {
    return decideGate(service.isEnabled(), gate.unlocked)
  }
}
