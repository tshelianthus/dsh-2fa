/**
 * client 半共享常量与 /api/2fa/* 的 fetch 封装。
 * 与 host 半 routes.ts 的 JSON 契约一一对应。
 */

export interface TwoFactorStatus {
  enabled: boolean
  unlocked: boolean
}

export interface BindResponse {
  otpauthUri: string
  recoveryCodes: string[]
}

/** 需要「过门」时覆盖层挂载的 slot（当前 fallback：settings.security.item 待上游新增）。 */
export const UI_SLOT = 'settings.plugin.item'

/** settings 卡片挂载的 slot（D-01 fallback，see settings.plugin.item）。 */
export const SETTINGS_SLOT = 'settings.plugin.item'

/** 门覆盖层挂载的 slot（shell.overlay，additive 列表槽，不抢占 root）。 */
export const OVERLAY_SLOT = 'shell.overlay'

async function jsonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = (body && typeof body === "object" && "message" in body)
      ? String((body as { message: unknown }).message)
      : res.statusText
    throw new Error(msg || `HTTP ${res.status}`)
  }
  return body as T
}

export function fetchStatus(): Promise<TwoFactorStatus> {
  return jsonFetch<TwoFactorStatus>('/api/2fa/status')
}

export function postVerify(token: string): Promise<{ ok: boolean }> {
  return jsonFetch<{ ok: boolean }>('/api/2fa/verify', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
}

export function postRecovery(code: string): Promise<{ ok: boolean }> {
  return jsonFetch<{ ok: boolean }>('/api/2fa/recovery', {
    method: 'POST',
    body: JSON.stringify({ code }),
  })
}

export interface ProvisionResponse {
  secret: string
  otpauthUri: string
}

export function postProvision(): Promise<ProvisionResponse> {
  return jsonFetch<ProvisionResponse>('/api/2fa/provision', {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export function postBind(secret: string, token: string): Promise<BindResponse> {
  return jsonFetch<BindResponse>('/api/2fa/bind', {
    method: 'POST',
    body: JSON.stringify({ secret, token }),
  })
}

export function postUnbind(token: string): Promise<{ ok: boolean }> {
  return jsonFetch<{ ok: boolean }>('/api/2fa/unbind', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
}
