/**
 * HTTP 路由：ctx.webServer.register 挂 /api/2fa/*（bind/verify/unbind/recovery/status）。
 *
 * 门语义（G-1）：
 *  - status 恒可读（client 据此决定是否渲染门覆盖层）；
 *  - verify / recovery 是过门的唯一途径，恒可访问；成功后 gate.unlock()；
 *  - bind / unbind 落在门后（先过门才能改绑定）；未启用 2FA 时（首次绑定）放行。
 */

import type { Context } from '@deepseek-ai/cordis'
import type { WebServer } from '@deepseek-ai/dsh-host-webserver'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { TwoFactorError } from '../core/errors.js'
import type { TwoFactorService } from './service.js'
import type { Gate } from './gate.js'

/** 注册 /api/2fa/* 路由，返回 disposer。 */
export function registerTwoFactorRoutes(
  ctx: Context,
  service: TwoFactorService,
  gate: Gate,
): () => void {
  const webServer = ctx.webServer as WebServer

  const handle = (fn: (body: any) => Promise<{ status: number; json: unknown }>) => {
    return async (req: IncomingMessage, res: ServerResponse) => {
      try {
        const body = await readJsonBody(req)
        const out = await fn(body)
        res.writeHead(out.status, { "content-type": "application/json" })
        res.end(JSON.stringify(out.json))
      } catch (e) {
        const te = e instanceof TwoFactorError ? e : toError(e)
        res.writeHead(te.httpStatus ?? 500, { "content-type": "application/json" })
        res.end(JSON.stringify({ code: te.code ?? "INTERNAL", message: te.message }))
      }
    }
  }

  const disposers: (() => void)[] = []

  disposers.push(webServer.register({
    kind: 'exact',
    path: '/api/2fa/status',
    handler: handle(async () => {
      const st = service.status()
      return { status: 200, json: { enabled: st.enabled, unlocked: gate.unlocked } }
    }),
  }))

  disposers.push(webServer.register({
    kind: 'exact',
    path: '/api/2fa/verify',
    handler: handle(async (body) => {
      service.verify(String(body?.token ?? ""))
      gate.unlock()
      return { status: 200, json: { ok: true } }
    }),
  }))

  disposers.push(webServer.register({
    kind: 'exact',
    path: '/api/2fa/recovery',
    handler: handle(async (body) => {
      await service.recovery(String(body?.code ?? ""))
      gate.unlock()
      return { status: 200, json: { ok: true } }
    }),
  }))

  disposers.push(webServer.register({
    kind: 'exact',
    path: '/api/2fa/provision',
    handler: handle(async () => {
      if (service.isEnabled()) gate.guard()
      const provisioned = service.provision()
      return { status: 200, json: provisioned }
    }),
  }))

  disposers.push(webServer.register({
    kind: 'exact',
    path: '/api/2fa/bind',
    handler: handle(async (body) => {
      // 首次绑定（未启用）放行；已启用需过门
      if (service.isEnabled()) gate.guard()
      const secret = String(body?.secret ?? service.generateSecret())
      const token = String(body?.token ?? "")
      const result = await service.bind(secret, token)
      return { status: 200, json: result }
    }),
  }))

  disposers.push(webServer.register({
    kind: 'exact',
    path: '/api/2fa/unbind',
    handler: handle(async (body) => {
      if (service.isEnabled()) gate.guard()
      await service.unbind(String(body?.token ?? ""))
      gate.lock()
      return { status: 200, json: { ok: true } }
    }),
  }))

  return () => { for (const d of disposers) d() }
}

async function readJsonBody(req: IncomingMessage): Promise<any> {
  if (req.method === 'GET') return undefined
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const raw = Buffer.concat(chunks).toString("utf8")
  if (!raw) return undefined
  try { return JSON.parse(raw) } catch { return {} }
}

function toError(e: unknown): { code?: string; httpStatus?: number; message: string } {
  if (e instanceof Error) return { message: e.message }
  return { message: String(e) }
}
