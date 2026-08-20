/**
 * gate-overlay：未过门时全屏 2FA 覆盖层（输入 TOTP / 恢复码）。
 * 轮询 /api/2fa/status；unlocked 后自行隐藏（渲染空）。
 */

import { useState, useEffect, useCallback } from 'react'
import { fetchStatus, postVerify, postRecovery } from './api.js'
import type { TwoFactorStatus } from './api.js'

export function GateOverlay() {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null)
  const [mode, setMode] = useState<'totp' | 'recovery'>('totp')
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    const poll = async () => {
      try {
        const st = await fetchStatus()
        if (!alive) return
        setStatus(st)
      } catch {
        // 暂时连不上；保留上一次状态
      }
    }
    void poll()
    const timer = setInterval(poll, 1500)
    return () => { alive = false; clearInterval(timer) }
  }, [])

  const submit = useCallback(async () => {
    setBusy(true); setError("")
    try {
      if (mode === "totp") await postVerify(value)
      else await postRecovery(value)
      setValue("")
      const st = await fetchStatus()
      setStatus(st)
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e))
    } finally { setBusy(false) }
  }, [mode, value])

  // 未启用 2FA 或已过门：不渲染覆盖层
  if (!status || !status.enabled || status.unlocked) return null

  return (
    <div className="dsh-2fa-overlay" data-plugin-2fa>
      <div className="dsh-2fa-overlay__panel">
        <h2>入口验证</h2>
        <p>进入本机 DSH 前请完成两步验证。</p>
        <div className="dsh-2fa-overlay__tabs">
          <button onClick={() => setMode("totp")} disabled={mode === "totp"}>动态码</button>
          <button onClick={() => setMode("recovery")} disabled={mode === "recovery"}>恢复码</button>
        </div>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={mode === "totp" ? "6 位动态码" : "恢复码"}
          autoFocus
        />
        <button onClick={() => void submit()} disabled={busy || !value}>验证</button>
        {error && <p className="dsh-2fa-error">{error}</p>}
      </div>
    </div>
  )
}
