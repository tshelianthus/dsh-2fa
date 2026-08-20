/**
 * settings-card：挂 settings.plugin.item 的 2FA 管理卡片（绑定/解绑/展示恢复码）。
 * 通过 /api/2fa/* 与 host 半通信。
 */

import { useState, useEffect, useCallback } from 'react'
import { fetchStatus, postBind, postUnbind, postProvision } from './api.js'
import type { BindResponse } from './api.js'

type Phase = "loading" | "unbound" | "bound"
type Setup = "idle" | "qr" | "confirm"

export function SettingsCard() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [setup, setSetup] = useState<Setup>('idle')
  const [secret, setSecret] = useState('')
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null)
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const st = await fetchStatus()
      setPhase(st.enabled ? 'bound' : 'unbound')
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e))
      setPhase('unbound')
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  const startBind = async () => {
    setBusy(true); setError("")
    try {
      const res = await postProvision()
      setSecret(res.secret)
      setOtpauthUri(res.otpauthUri)
      setSetup("qr")
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e))
    } finally { setBusy(false) }
  }

  const confirmBind = async () => {
    setBusy(true); setError("")
    try {
      const res: BindResponse = await postBind(secret, token)
      setOtpauthUri(res.otpauthUri)
      setRecoveryCodes(res.recoveryCodes)
      setSetup('confirm')
      await refresh()
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e))
    } finally { setBusy(false) }
  }

  const doUnbind = async () => {
    setBusy(true); setError("")
    try {
      await postUnbind(token)
      setRecoveryCodes([])
      setOtpauthUri(null)
      setSetup('idle')
      await refresh()
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e))
    } finally { setBusy(false) }
  }

  if (phase === "loading") {
    return <div className="dsh-2fa-card">加载中…</div>
  }

  if (phase === "unbound") {
    return (
      <div className="dsh-2fa-card" data-plugin-2fa>
        <h3>两步验证（TOTP）</h3>
        <p>尚未绑定。绑定后，进入本机 DSH 需先通过动态码或恢复码。</p>
        {error && <p className="dsh-2fa-error">{error}</p>}
        {setup === "idle" && <button onClick={() => void startBind()}>绑定 TOTP</button>}
        {setup === "qr" && (
          <>
            <p>请用验证器 App 扫描（需先生成 key，见下方 otpauth URI）后输入 6 位动态码。</p>
            {otpauthUri && <pre>{otpauthUri}</pre>}
            <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="6 位动态码" />
            <button onClick={() => void confirmBind()} disabled={busy}>确认绑定</button>
          </>
        )}
        {setup === "confirm" && (
          <>
            <p>绑定成功！请妥善保存以下恢复码（仅显示一次）：</p>
            <ul>{recoveryCodes.map((c) => <li key={c}>{c}</li>)}</ul>
            <button onClick={() => void refresh()}>完成</button>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="dsh-2fa-card" data-plugin-2fa>
      <h3>两步验证（TOTP）</h3>
      <p>已绑定。</p>
      {error && <p className="dsh-2fa-error">{error}</p>}
      <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="输入当前动态码以解绑" />
      <button onClick={() => void doUnbind()} disabled={busy}>解绑</button>
    </div>
  )
}
