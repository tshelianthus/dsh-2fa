# dsh-2fa 门户门挂载点调研结论（设计笔记）

版本: v1.1.0 | 日期: 2026-08-20 | 状态: 已实施（tools guard 硬门，DL-010 已拍板）

> 本文回答一个核心问题：已实现的插件自身（存储域 + TwoFactorService + Gate 状态机 + /api/2fa/* 路由 + client 覆盖层）
> 已经能跑，但「门」目前只挡 HTTP 层和提供 gate 句柄，还没真正拦 AI 的执行动作。到底该把 gate.guard() 挂在 DSH 的哪个点，
> 才能让「未过门」时 AI 无法通过 run_code / bash / file / subagent 等执行任何动作？

----

## 1. 决定性发现

DSH 已经为「执行前拦截动作」预留了两把现成的锁，且官方注释明确指明这就是部署策略该挂的地方。不需要另起炉灶。

### 1.1 ToolRuntime.guard() 单调守卫（首选）

包 @deepseek-ai/dsh-tools 的 ctx.tools（ToolRuntime）提供 guard(guard: ToolGuard): () => void，
其中 ToolGuard = (execution) => string | undefined（返回 reason 字符串即拒绝该次调用）。

- 覆盖所有工具调用：run_code / bash / file / subagent / web / todo 全部经 ctx.tools.register 注册，分发前都过 guard。
- 单调、不可绕过：任何 guard 返回 reason = 拒绝；文档明言 no guard can force-allow a call another guard denied。
- 作用域化：plain ctx.tools.guard(g) 全局；agent.ctx.tools.guard(g) 仅对该 agent。
- 同步、返回 reason，最轻最不易出错。

### 1.2 tools/pre-execute 事件（waterfall，可交互 ask）

分发前 waterfall，返回 kind = allow | deny | ask；ask 走 ctx.get(approval)（dsh-user-approval 的 ApprovalService），
allowed-once 才放行否则 deny。官方背书：dsh-tool-bash 的 .d.ts 注释明写 deployment policy belongs in tools/pre-execute。

### 1.3 code-runtime 不是挂载点

dsh-code-runtime 的 ctx.codeRuntime.run(request) 明确声明 Runtimes know nothing about tools or sessions;
consumers own those concerns。run_code 工具本身经 ToolRuntime 注册（RUN_CODE_NAME 保留名），拦 ToolRuntime 层即可覆盖 run_code。

### 1.4 门语义（进入/接管）的落点

- 执行面（真闸）：ctx.tools.guard() 或 tools/pre-execute —— 未过门时 AI 无法执行任何工具（含 run_code）。
  这是真正能挡住 AI 的动作级闸门；DSH 单机单身份，全局 guard 覆盖所有 agent。
- 入口面（心理/语义确认）：dsh-agent 的 AgentRegistry.createAgent(ownerCtx, opts) / resume 是每次新建/恢复 agent 的入口；
  可选在此挂 setup 钩子做 entry 确认，但真正闸门仍是 tools guard。

----

## 2. 推荐方案（G-1 落地为 tools guard）✅ 已实施

在 host apply() 里注册一个 ctx.tools.guard()，guard 内读门状态 + 2FA 是否启用：未过门即返回 reason。

> 状态：已按本节落地。判定本体抽成 `src/host/guard.ts` 的纯函数 `decideGate` / `makeGuard`，由 `src/index.ts` 的 `apply()` 注册（inject 增加 `tools`），下游代码与本节的推荐一致。

```ts
const removeGuard = ctx.tools.guard((execution) => {
  if (!service.isEnabled()) return undefined
  if (!gate.unlocked) return "2FA_REQUIRED: 未通过门户验证"
  return undefined
})
ctx.effect(() => removeGuard)
```

关键点：
1. 枚举面自动完整——不必手动枚举 run_code/bash/file 清单，所有已注册工具都被覆盖（解决原规划 8 的风险）。
2. 死锁自解——verify/recovery 走 HTTP /api/2fa/*，不经 ToolRuntime，操作者永远能输码过门（locked 到 unlocked）。
3. 绑定前（未 enabled）不拦——首次绑定阶段 AI 正常干活，绑定后才开始拦。
4. 进程内、重启复位——与现有 Gate 一致（D-A1 语义）。

----

## 3. 与现有实现的关系 / 待办 ✅ 已实施

- 现有 gate.ts（状态机）+ service.ts（isEnabled/verify/recovery）已具备所需全部能力，无需改动。→ 未改动，guard 仅消费它们。
- 只需在 src/index.ts 的 apply() 里加一段 ctx.tools.guard() 注册，inject 增加 tools。→ 已落地（`src/index.ts`）。
- 需新增：依赖 @deepseek-ai/dsh-tools（peer + dev）；测试 T6 扩展（guard 函数本体纯函数，用现有内存 store 假件测）。→ 已落地（`src/host/guard.ts` + `tests/host/guard.test.ts`，53/53 绿）。

----

## 4. 待 Owner 拍板的问题 ✅ 已拍板

1. 门是否全局（这台 DSH 所有 agent 共用一个未过/已过开关）？**已拍板：全局单开关**（整台 DSH 一个「未过/已过」，进程重启复位，与现有 Gate 一致；one-operator/单机单身份）。
2. 是否还要在 create/resume agent 入口加显式 entry 确认？**已拍板：不引入**——真正闸门在 tools guard，不另做 entry 确认。
3. 拦截反馈文案：**已拍板** guard 返回 `2FA_REQUIRED: 未通过门户验证`，模型收到并提示用户输码。

## 5. 实现结论（2026-08-20 落地）

- **依赖**：`@deepseek-ai/dsh-tools` 加入 `peerDependencies` + `devDependencies`，版本 `^0.1.0-rc.6`（与其余 dsh-* 对齐）。
- **入口**：`src/index.ts` 的 `inject` 变为 `['storageDomain', 'webServer', 'tools']`；`apply()` 里在装配好 `service` + `gate` 后注册 `ctx.tools.guard(makeGuard(service, gate))`，disposer 挂 `ctx.effect(..., 'dsh-2fa: tools.guard')`。保留 `ctx.provide('dsh-2fa', { service, gate })` 句柄不变。
- **判定本体（DRY 可单测）**：`src/host/guard.ts` 导出纯函数 `decideGate(isEnabled, unlocked)`（三分支：未启用→undefined 放行 / 已启用+locked→`GUARD_REASON` / 已启用+unlocked→undefined），以及 `makeGuard(service, gate)` 返回符合 `ToolGuard` 签名的函数，脱离真实 `ctx.tools` 可直接单测。
- **测试**：`tests/host/guard.test.ts` 用现有内存 store 假件 + 公开 `bind` API 构造 enabled 态，测三分支 + reason 文案；无障碍无 DSH 运行时。
- **验证**：`npm test` 53/53 绿（原 49 + 新增 4）；`npx tsc -p tsconfig.json --noEmit`、`npm run build`、`npm run build:client` 均通过。
- **契约未改**：不改 core 层，不改 `TwoFactorService` / `Gate` / `store` 既有签名（guard 仅消费）。
