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

## DL-004 | 2026-08-20 | 测试框架：node:test（内置），不引 jest/vitest

- **决策**：core 层 TDD 用 Node 内置 node:test + node:assert，TypeScript 用 tsx 直跑，不引入 jest/vitest。
- **理由**：core 层无 DSH 运行时依赖，node:test 零依赖、零配置，符合"先红后绿、独立可测"的最小起点；避免为纯算法层引入重量级测试框架。
- **影响**：devDependencies 含 typescript + tsx，测试放包内 tests/ 目录，CI 跑 node --test。
- **替代方案**：vitest（更快 DX，但多一层依赖）；留待 host/client 层需 mock DSH 运行时再评估。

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

## DL-007 | 2026-08-20 | 代码审查结论与处置（针对 commit e3df01a）

外部审查提出 12 条，逐条核实**全部属实**。处置分三档：

### A. 立即修复（本轮，core 层自洽 + 包入口可被 import）

- **#1 包入口缺失**：补 src/index.ts（命名空间导出 name/Config/inject/apply）→ 该条与 #2 合并处理。
- **#2 host 插件本体缺失**：补 src/index.ts + Config（7 字段，schemastery）。
- **#3 KDF 过弱**：crypto.ts 改用 PBKDF2（node:crypto 内置，无新依赖；scrypt 内存限制在 host 半要评估），加随机盐，密文固化 KDF 参数。
- **#4 密文头缺 KDF 参数**：密文格式改为 version:iterations:salt:iv:tag:data，支持后续密钥轮换识别。
- **#6 2FA_EXPIRED_CODE 死码**：verifyOrThrow 区分「token 格式非法/不匹配」vs「漂移超窗」，超窗抛 2FA_EXPIRED_CODE。
- **#9 参数无默认值**：RecoveryParams 拆成 Required 参数，generateRecoveryCodes 接受 Partial 合并默认；count/length 校验正整数。
- **#10 randomCode 取模偏置**：改 rejection sampling（拒绝 >= floor(256/len)*len 的字节）。
- **#12 规范正文漂移**：R-1/R-2/R-5 立即回写 docs/spec 正文（base64、domain/table、门语义）；其余 R 与实现同步时回写。

### B. 随 host/存储层落地时修（下一里程碑，需真实 DSH 运行时）

- **#5 TOTP 防重放**：core 不持有状态，防重放必须在存储/门层记 (token,step)；核心层先导出 verify 的步偏移（已返回 delta），并在 totp.ts 注释固化契约。暂缓，待 store.ts。
- **#7 dsh.client 空占位**：需先确定真实 client 服务清单（对标 dsh-client-ui-settings-plugins）+ exports["./client"]；随 client 半实现时补。
- **#8 依赖分类/版本**：待宿主插件真正 inject 各服务时再定 peer vs dep；@types/node@26/typescript@7 版本对标 DSH 生态需实测 tsc 兼容，先降 @types/node 到与 DSH 运行时一致的大版本以减小漂移。

### C. 测试补充（本轮，跟随 A 修复）

- **#11 补负路径**：crypto 空密钥/轮换、recovery count=0/length=0、errors 全码表；DSH_2FA_KEY 启动抛错的用例待 host 层（注释承诺点）落地时补。

**结论**：审查成立。阻断 #1/#2 属实且必须修——上轮我过早宣称"骨架完成"，实际漏了插件本体导出，属范围收缩过度。修正后补测 + commit。

---

## DL-008 | 2026-08-20 | 审查修复落账（DL-007 的 A/C 档执行结果）

对 commit e3df01a 的 12 条审查意见，A（立即修）+ C（补测）档已全部落地：

- **#1/#2 插件入口 + 本体**：新增 src/index.ts，命名空间导出 name/Config/inject/apply，Config 用 schemastery 声明 7 字段（含 enrollmentId，见 §2.3 + 决策 D-02）。lib/index.js 已可被 import（node 验证 name/Config/inject/apply 齐全）。npm pack 产物含入口。
- **#3 KDF**：crypto.ts 改为 PBKDF2-SHA256（210k 迭代）+ 随机盐，弃裸 SHA-256。
- **#4 密文头**：格式 version:iterations:salt:iv:tag:data，新增 readHeader() 供密钥轮换识别。
- **#6 死码**：verifyOrThrow 区分「非数字/窗口内不匹配 → INVALID」vs「漂移超窗 → EXPIRED」，新增 PROBE_EXTRA_STEPS=20 探测窗口；补 2 条测试。
- **#9 参数默认**：RecoveryParams 拆 Required + resolveParams(input?) 合并默认，count/length/bcryptRounds 校验正整数；generateRecoveryCodes 改为接受 Partial。
- **#10 偏置**：randomCode 改 rejection sampling（字母表 32 为 2 的幂本无偏置，但通用化处理）。
- **#11 补测**：crypto 空密钥/轮换/readHeader 畸形；recovery count=0/length=0；totp 过期 vs 无效。测试 23→30 全绿。
- **#12 规范回写**：R-1/R-2/R-4/R-5/R-6/R-7 已回写 docs/spec 正文（base64 密文、domain/table、门语义、2FA_REQUIRED），spec 版本升 v1.1.0；R-3 待 client 半实现时落实。
- **#8 部分**：@types/node 26→24（对齐 runtime v24）；typescript@7 保留观察（schemastery 类型已在 tsc 下通过）；cordis/schemastery 入 dependencies。

**遗留（B 档，随 host/存储层落地）**：#5 防重放、#7 dsh.client 真实 inject 清单 + exports["./client"]、#8 剩余版本对齐。

**验证**：npm test 30/30 绿、tsc 无错、npm pack 产物完整（12 files，含入口）。
---

## DL-009 | 2026-08-20 | 里程碑：存储层 + TwoFactorService + 门户门 + 路由 + client 半

- **完成**：
  - 存储层 store.ts（domain `two_factor` v1，表 `enrollments`，zod 记录 schema + `defineDomain` 声明 + 窄接口 `EnrollmentStore`）。
  - TwoFactorService（bind/verify/unbind/recovery/status/provision）+ 防重放（进程内记录 (token, step)，窗口内重复码拒绝，审查 #5 落实）。
  - 门户门 gate.ts（进程内 locked/unlocked 状态机 + guard() 抛 2FA_REQUIRED）。
  - 路由 routes.ts（/api/2fa/{status,verify,recovery,provision,bind,unbind}）。
  - host 入口 index.ts 接线（inject=[storageDomain, webServer]，apply 异步 open 域 + ctx.effect 关域 + provide 门句柄）。
  - client 半：settings-card（settings.plugin.item，keyed by namespace）+ gate-overlay（shell.overlay）+ exports["./client"] + dsh.client.inject 真实清单（对标 dsh-client-ui-settings-plugins）。
  - 测试 49/49 绿：T2 绑定（重复/无效密钥拒绝）、T3 验证（正确/错误/过期/未绑/防重放）、T5 解绑、T6 门、T7 审计、存储域声明。
- **关键命名适配（重要）**：规划初稿 domain 名写作 `two-factor`，但 `defineDomain` 强制匹配 `UNIT_NAME_RE` `/^[a-z][a-z0-9_]*$/`（不接受连字符），且表名同样受限。落地为 `two_factor`（下划线），spec §2.5 已加注；这是结构化存储的硬约束，不是偏好。
- **测试策略**：host 层测试用内存 `EnrollmentStore` 假件 + 可注入时钟（`now()`），无需真实 DSH 运行时；`twoFactorService` 依赖窄接口而非 Domain 手柄，使 T2–T7 在 CI 可跑。
- **遗留**：真实 `dsh plugin add .` 安装 + 真浏览器走查（绑 QR→重启→过码→解绑→恢复码兜底）需在装有 DSH 的环境执行，本仓库无运行时。
---

## DL-010 | 2026-08-20 | 门户门挂载点定案：tools 统一执行管线（guard / pre-execute）

- **决策**：「门户门」的执行拦截点挂 DSH 的 `ToolRuntime` 统一工具分发管线（`ctx.tools`），不是 HTTP 层、不是 code-runtime 内部、不是 API 网关。
- **依据（全球 checkout 源码走读，类型声明 + 实现双向核对）**：
  1. `dsh-tools` 的 `ToolRuntime.execute` 是全部 20+ 工具（bash/fs/pwsh/subagent/web/workflow/ralph/…）的**唯一分发点**，每个工具都经 `ctx.tools.register(defineTool(...))` 进入同一条 pre-execute → guard → execute → post-execute 管线；run_code 是保留 transport 工具，其 SDK 子调用也会再次穿过该管线——一个 guard 全覆盖，不必逐工具枚举。
  2. `dsh-code-runtime` 明言 "Runtimes know nothing about tools or sessions; consumers own those concerns"，内部无 hook，不在此拦。
  3. 两个正交扩展点：`tools/pre-execute`（waterfall，allow/deny/ask，ask 走 `ctx.approval`）与 `ctx.tools.guard()`（同步单调 deny，不可被 force-allow）。官方背书：`dsh-tool-bash` 注释 "deployment policy belongs in tools/pre-execute"。
  4. `dsh-user-approval`（`ctx.approval.request`）是「被问通道」非「门」：outcome 仅一次性 `allowed-once`，无「已过门」持续状态；且**只覆盖沙箱升级**（subagent/web/workflow/ralph 从不问审批）；`request()` 只能在 open turn 内调用。故门状态必须由 dsh-2fa 自己维护，approval 仅作可选的一次性问码通道复用。
  5. 无 take-over 安全事件（"takeover" 均 client-UI 概念）；agent 层事件 `agent/created`/`disposed`/`pre-step`（waterfall 可 reject）/`turn-stopping` 可作门状态建/销与粗粒度门钩子，但精确门仍是 tools 管线。
- **架构**：dsh-2fa host 半提供门状态服务（复用现有 `TwoFactorService` + `Gate`），拦截用 `ctx.tools.guard()` 硬门（未过门返回 reason）；交互验证走现有 HTTP `/api/2fa/verify`。
- **先例**：同型「Policy 服务 + 复用已有管线」即 `dsh-permission-presets`。
- **已拍板（2026-08-20 落地）**：
  - **门状态 = 全局单开关**（整台 DSH 一个「未过/已过」，进程重启复位，与现有 `Gate` 一致；one-operator/单机单身份）；
  - **拦截方式 = `ctx.tools.guard()` 硬门**（同步单调 deny）：未过门返回 `2FA_REQUIRED: 未通过门户验证`，过门/未启用 2FA 返回 `undefined` 放行；
  - **验证交互走现有 HTTP `/api/2fa/verify`**（不引入 approval、不做 per-agent）。
  - 落地：`@deepseek-ai/dsh-tools`（peer + dev）、`src/host/guard.ts` 纯函数 `decideGate`/`makeGuard`、`src/index.ts` inject 增 `tools` 并在 `apply()` 注册 guard、`tests/host/guard.test.ts`（TF 三分支）。验证 `npm test` 53/53、host/client tsc + build 全绿。



