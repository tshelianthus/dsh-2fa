/**
 * 门户门（gate）：进程内 未过/已过 单开关状态机 + 受保护能力守卫。
 *
 * 语义（D-A1 / G-1）：门守护操作者授权语义（进程内状态），非网络级 ACL。
 *  - 未过门：受保护能力被拒绝（返回 2FA_REQUIRED，HTTP 401）；
 *  - 过门后放行；
 *  - 重启 / explicit lock → 复位为未过门。
 */

import { err } from '../core/errors.js'

export type GateState = 'locked' | 'unlocked'

export class Gate {
  private state: GateState = 'locked'

  /** 当前是否已过门。 */
  get unlocked(): boolean {
    return this.state === 'unlocked'
  }

  /** 过门放行（TOTP 或恢复码校验通过后调用）。 */
  unlock(): void {
    this.state = 'unlocked'
  }

  /** 复位（进程重启天然复位；显式 lock 供退出/锁定场景）。 */
  lock(): void {
    this.state = 'locked'
  }

  /**
   * 守卫：未过门时抛 2FA_REQUIRED（HTTP 401）。
   * 调用方在受保护能力 / 受保护路由入口处调用。
   * @returns 当前的解锁状态（恒为 true，便于链式使用）。
   */
  guard(): true {
    if (!this.unlocked) {
      throw err('2FA_REQUIRED')
    }
    return true
  }
}
