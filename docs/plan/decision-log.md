# dsh-2fa 决策日志（Decision Log）

版本: v1.0.0 | 更新: 2026-08-20 | 性质: 追加式，只增不改

> 本文件记录开发过程中每个**不可逆/方向性**决策的来龙去脉。每次有结论即在末尾追加一条，不改写历史。与 docs/spec/dsh-2fa-sdd-spec.md（规范）、docs/plan/implementation-plan.md（规划）三足鼎立。

---

## DL-001 | 2026-08-20 | 范围：门户层 2FA，排除动作级 step-up

- **决策**：只做门户层（谁进入/接管 DSH 前过 TOTP 门），不做执行中逐动作确认。
- **理由（Owner 原话要旨）**：现阶段 vibe coding 把控制权交给 AI 全程接管，动作级 step-up 即使做了也少有人用；真正有价值的是入口这道门。
- **影响**：规划 v1.2；F-02 语义从"登录二验"改为"门户门（进程内未过/已过单开关）"。
- **替代方案**：路径 B（动作级，挂 dsh-user-approval seam）、路径 C（纯 TOTP 工具包）。均保留为未来可复用的内核。

---
## DL-002 | 2026-08-20 | 插件形态：正常 Cordis 插件（非动态包）

- **决策**：以**正常插件**形态开发（package.json + 命名空间导出 name/inject/apply + dsh.client 声明 client 半），目标是用 dsh plugin add . 可持久安装。
- **理由（核查依据）**：
  1. 规范 §3.3 "创建 package.json、cordis.patch.yml、tsconfig.json，导出 name/Config/apply" 与 §3.5 "dsh plugin add ." 都指向正常插件工作流；
  2. 动态包（cordis_define/cordis_run）"不落盘、不产生 Plugin 文件、重启即消失"，与规范 §3.4 "真实安装并启动 DSH"、§3.5 "发布至 npm" 的持久化预期相悖；
  3. 本插件要自带加密密钥、存储域、审计日志，必须持久驻留，只能走正常插件。
- **影响**：骨架按正常插件架构；不使用 cordis_define。

---
## DL-003 | 2026-08-20 | 双半在正常插件里的真实契约（骨架关键纠正）

核查确认：一个包同时是 host 插件 + client 半，靠 package.json 两个字段区分：

- **host 半**：源码导出命名空间 `name` / `inject` / `apply`（**无 default export**，见 dsh postmortem 0001：ACP default-export 会丢 inject）。inject 里声明 `storage` / `webServer` 等 host 服务。
- **client 半**：package.json 的 `dsh.client` 字段声明 `{ inject: [...client 服务], platform: "web" }`（如 dsh-client-ui-settings-plugins 的 `dsh.client.inject` 注入 @deepseek-ai/dsh-client-connection、dsh-client-ui-settings 等）。
- **bundle 是另一回事**：`dsh.bundle.patch` 指向 cordis.patch.yml，是"整层 cordis 组合"（如 dsh-base/dsh-web-app），不是单插件。本插件**不是 bundle**，规范 §3.5 "dsh.bundle 声明就绪" 应理解为"若日后要做成 bundle 需具备的能力"，当前骨架不需要 cordis.patch.yml + dsh.bundle。

- **影响**：
  - 骨架含 package.json（含 dsh.client）、tsconfig.json；**不含** cordis.patch.yml / dsh.bundle（那是 bundle 的事）；
  - host 半必须命名空间导出，禁止 default export；
  - client 半的 inject 面待实现 client 时按真实 client 服务清单填写（先占位 platform: web）。
---

## DL-005 | 2026-08-20 | 测试/构建工具链最终定案

- **决策**：测试用 tsx 直跑 node:test；构建用 tsc(TypeScript)；ESM 源码内 import 用 `.js` 后缀（NodeNext 产物正确），由 tsx 映射解析。
- **理由**：
  1. Node 原生 type-stripping 能跑 `.ts` 但要求 import 写 `.ts` 后缀，与 tsc 产物（`.js`）冲突；tsx 兼容 `.js` 后缀写法，是"源码 `.js` 后缀 + tsc 构建"路线的标准 DX。
  2. 不使用 jest/vitest：core 层零框架，node:test 已够。
- **修正**：DL-004 原"tsx（可选）"现定为**必选 devDependency**。
- **tooling**：devDeps = typescript + @types/node + tsx；deps = otpauth + bcryptjs。tsconfig 加 `types: ["node"]`。
- **npm 坑**：默认 npm cache 被 root 沾污（EACCES），已用 `.npmrc` 固定 `cache=.npm-cache`；esbuild 安装脚本需 `npm approve-scripts esbuild` 放行。

---

## DL-006 | 2026-08-20 | 里程碑：骨架 + core 层完成（T1/T4/T7 绿）

- **完成**：
  - 骨架：package.json（含 dsh.client 占位）、tsconfig.json、.npmrc、.gitignore、README.md。
  - core 层：errors.ts（错误码映射 R-7 含 2FA_REQUIRED）、totp.ts（otpauth 封装）、recovery.ts（bcryptjs）、crypto.ts（AES-256-GCM）。
  - 测试 23/23 绿，覆盖 T1(TOTP)、T4(恢复码)、T7(审计映射)、不变式 I-3(加密)。
  - `npm test` / `npx tsc -p tsconfig.json` 均通过。
- **未做（下一里程碑，对应规划阶段三第 3-5 步）**：
  - 存储层 store.ts（domain two-factor，需 schemastery + 真实 storage 后端走查）。
  - TwoFactorService（T2/T3/T5）。
  - 门户门 gate.ts + routes.ts（T6）。
  - client 半（settings-card / gate-overlay）。
- **依赖落实**：otpauth@9、bcryptjs（纯 JS，规避原生构建）、tsx、typescript、@types/node。schemastery 未装（存储层需要，届时追加）。


---
## DL-004 | 2026-08-20 | 测试框架：node:test（内置），不引 jest/vitest

- **决策**：core 层 TDD 用 Node 内置 node:test + node:assert，TypeScript 用 tsx 直跑，不引入 jest/vitest。
- **理由**：core 层无 DSH 运行时依赖，node:test 零依赖、零配置，符合"先红后绿、独立可测"的最小起点；避免为纯算法层引入重量级测试框架。
- **影响**：devDependencies 含 typescript + tsx（可选），测试放包内 tests/ 目录，CI 跑 `node --test`。
- **替代方案**：vitest（更快 DX，但多一层依赖）；留待 host/client 层需 mock DSH 运行时再评估。