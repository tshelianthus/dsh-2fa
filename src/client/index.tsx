/**
 * client 半入口：注册 settings-card（settings.plugin.item）与 gate-overlay（shell.overlay）。
 * 见 package.json dsh.client.inject 与 exports["./client"]。
 */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// 加载 settings.plugin.item / shell.overlay 的 SlotMap 声明（declaration merging）
import type {} from '@deepseek-ai/dsh-client-ui-settings-plugins/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import { SettingsCard } from './settings-card.js'
import { GateOverlay } from './gate-overlay.js'
import { SETTINGS_SLOT, OVERLAY_SLOT } from './api.js'

/** 插件名（client 半，供诊断）。 */
export const name = 'dsh-2fa/client'

/** 客户端依赖服务（与 package.json dsh.client.inject 对应）。 */
export const inject = ['slots']

/**
 * 挂载两个 slot：设置卡片 + 门覆盖层。
 * settings.plugin.item / shell.overlay 的契约由各自声明包（ui-settings-plugins / ui-layout）
 * 通过 declaration merging 提供。
 */
export function apply(ctx: ClientContext): void {
  const slots = ctx.slots

  // 设置卡片：挂 settings.plugin.item（D-01 fallback，原 settings.security.item 待上游新增）。
  // 该槽由 configurable tab 运行时声明，故用 inject 等声明后再注册。
  ctx.effect(() => slots.inject(SETTINGS_SLOT, () => slots.register({
    name: SETTINGS_SLOT,
    key: 'dsh-2fa',
    priority: 100,
  }, SettingsCard)), "dsh-2fa: settings card")

  // 门覆盖层：挂 shell.overlay（additive 列表槽，未过门时渲染全屏验证层）。
  ctx.effect(() => slots.inject(OVERLAY_SLOT, () => slots.register({
    name: OVERLAY_SLOT,
    id: 'dsh-2fa-gate',
    order: 0,
  }, GateOverlay)), "dsh-2fa: gate overlay")
}
