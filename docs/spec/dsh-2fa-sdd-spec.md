# dsh-2fa 插件 SSD 开发规范

版本: v1.1.0 | 状态: Draft | 更新: 2026-08-20

## 1. 概述

### 1.1 插件元信息

| 属性 | 值 |
| --- | --- |
| 包名 | dsh-2fa |
| 名称 | @dsh-contrib/2fa（建议 scope） |
| 描述 | 为 DSH Web 界面提供基于 TOTP 标准的两步验证（2FA）能力 |
| 运行面 | host + client（需要 Web 可视化及后端持久化） |
| 依赖框架 | Cordis |

### 1.2 核心职责

1. 启用/禁用 2FA：允许用户在设置页中为账户绑定/解绑 TOTP 身份验证器。
2. 门户二次验证：在进入/接管 DSH 的入口前要求通过 TOTP 门（one-operator 门，进程内未过/已过单开关）。
3. 恢复码管理：绑定成功后生成并展示一组备用恢复码，供用户丢失设备时使用。
4. 配置管理：提供可配置的 TOTP 参数（如有效期、位数等）。

---

## 2. 规范详情

### 2.1 功能标识与描述

| 功能 ID | 功能名称 | 优先级 | 描述 |
| --- | --- | --- | --- |
| F-01 | 绑定 TOTP | P0 | 用户在设置页扫描二维码，将 TOTP 密钥绑定至账户 |
| F-02 | 验证 TOTP | P0 | 进入/接管 DSH 前过门：校验操作者输入的 6 位动态码 |
| F-03 | 解绑 TOTP | P0 | 用户通过当前验证码解绑已绑定的 TOTP |
| F-04 | 恢复码生成 | P1 | 绑定成功后生成 10 个 8 位恢复码，展示一次后加密存储 |
| F-05 | 恢复码验证 | P1 | 允许用户使用任一未使用的恢复码完成二次验证 |
| F-06 | 配置项管理 | P2 | 允许管理员通过 cordis.yml 配置 TOTP 参数（有效期、位数等） |

### 2.2 契约定义

#### 2.2.1 前置条件 (Preconditions)

- F-01（绑定）: 操作者已进入 DSH；当前身份未绑定 TOTP。
- F-02（验证）: 当前身份已绑定 TOTP；门处于"未过"态（进程内状态，重启复位）。
- F-03（解绑）: 用户已登录；当前账户已绑定 TOTP；用户提供有效验证码。
- F-04（恢复码生成）: 用户完成 TOTP 绑定验证后自动触发。

#### 2.2.2 后置条件 (Postconditions)

- F-01: 用户账户的 `2fa_secret` 字段写入加密后的 TOTP 密钥；`2fa_enabled` 设为 true；生成恢复码并存储哈希值。
- F-02: 验证通过后，门态置"已过"（进程内）；操作者获得入口放行。
- F-03: `2fa_enabled` 设为 false；`2fa_secret` 清空；所有恢复码失效。
- F-04: 恢复码以哈希形式存入存储，明文仅展示一次。

#### 2.2.3 不变式 (Invariants)

- 一个账户在同一时刻只能绑定一个 TOTP 密钥。
- 已启用 2FA 时，入口在门未过（进程内）时不得放行受保护能力；过门后放行。
- TOTP 密钥和恢复码哈希必须加密存储，永不以明文持久化。

### 2.3 配置规范（Config Schema）

```typescript
export interface Config {
  /** TOTP 有效窗口（秒），默认 30 */
  totpPeriod: number
  /** TOTP 动态码位数，默认 6 */
  totpDigits: number
  /** 允许的时间漂移窗口（前后步数），默认 1 */
  totpWindow: number
  /** 恢复码数量，默认 10 */
  recoveryCodesCount: number
  /** 恢复码长度（字符数），默认 8 */
  recoveryCodeLength: number
  /** 是否在登录失败时记录审计日志，默认 true */
  auditLogEnabled: boolean
}
```

设计原则：凡在不同部署中可能需要不同值的参数，都必须定义为配置字段。Schema 需包含自完备的校验约束。

### 2.4 UI 扩展规范（Client Slots）

| Slot 名称 | 用途 | 挂载方式 |
| --- | --- | --- |
| settings.security.item | 在“安全”设置页中插入 2FA 管理卡片 | 待上游新增；当前 fallback 挂 settings.plugin.item（见 D-01） |
| shell.overlay | 未过门时全屏 2FA 验证覆盖层（输入 TOTP / 恢复码） | 已存在（ui-layout）；本插件作为 additive 列表项注册 |

UI 样式约束：自有 CSS 必须以插件根类名（如 `.dsh-2fa-*`）或 `data-plugin-2fa` 属性隔离。

### 2.5 数据持久化规范

使用 DSH 的 storage 服务进行持久化。存储结构：

```typescript
interface TwoFactorData {
  /** 加密后的 TOTP 密钥（AES-256-GCM 密文，含 KDF 头，base64） */
  encryptedSecret: string
  /** 是否已启用 2FA */
  enabled: boolean
  /** 恢复码哈希列表 (bcrypt) */
  recoveryCodeHashes: string[]
  /** 已使用的恢复码索引 */
  usedRecoveryCodeIndexes: number[]
  /** 绑定时间戳 */
  enrolledAt: number
}
```

存储形态：domain `two_factor`（version 1，实落名，见下注），单表 `enrollments`，key 为 `enrollmentId`（单操作者默认 `'default'`）。使用 `ctx.storageDomain.open(defineDomain(...))`，后端为 storage 的 json backend（详见 planning 决策 D-05）。

> 命名注：规划/初稿写作 `two-factor`，但 `defineDomain` 强制 domain/表名匹配 `UNIT_NAME_RE`（`/^[a-z][a-z0-9_]*$/`，不接受连字符），故落地为 `two_factor`（见 DL-009）。

### 2.6 错误处理与日志规范

| 错误场景 | 错误码 | HTTP 状态 | 用户提示 |
| --- | --- | --- | --- |
| TOTP 验证码无效 | 2FA_INVALID_CODE | 401 | "验证码无效，请重新输入" |
| TOTP 验证码过期 | 2FA_EXPIRED_CODE | 401 | "验证码已过期，请刷新后重试" |
| 未绑定 2FA 但要求验证 | 2FA_NOT_ENABLED | 400 | "该账户未启用两步验证" |
| 恢复码无效/已使用 | 2FA_INVALID_RECOVERY | 401 | "恢复码无效或已被使用" |
| 绑定 TOTP 失败 | 2FA_ENROLL_FAILED | 500 | "绑定失败，请重试" |
| 未通过门户验证 | 2FA_REQUIRED | 401 | "未通过门户验证" |

日志规范：所有 2FA 验证失败事件需记录审计日志（含时间、用户、IP、失败原因）；验证成功可选择性记录。

---

## 3. 开发工作流（SDD 驱动）

### 3.1 阶段一：规范确认

- 审阅本规范文档，确认所有功能点、契约和配置项。
- 与 DSH 社区或维护者确认 settings.security slot 是否存在，若不存在则确定 fallback 方案。

### 3.2 阶段二：TDD 测试先行

按以下顺序编写测试用例（红→绿→重构）：

1. TOTP 算法单元测试：密钥生成、验证码计算、时间窗口校验。
2. 绑定流程测试：正常绑定、重复绑定拒绝、无效密钥拒绝。
3. 验证流程测试：正确码通过、错误码拒绝、过期码拒绝。
4. 恢复码测试：生成、验证、一次性使用、用完即失效。
5. 集成测试：完整进门流程（进入 → 门拦截 → TOTP 验证通过 → 入口放行）。

### 3.3 阶段三：实现（按功能迭代）

1. 骨架搭建：创建 package.json、cordis.patch.yml、tsconfig.json，导出 name/Config/apply。
2. TOTP 核心库：基于 speakeasy 或 otpauth 封装。
3. 后端服务：实现 TwoFactorService，提供绑定、验证、解绑、恢复码管理能力。
4. HTTP 路由：挂载 /api/2fa/* 路由。
5. Client 端 UI：注入设置页组件和登录验证组件。
6. 门户门拦截：在入口处插入 2FA 检查点（进程内门态）。

### 3.4 阶段四：验证

- 通过 `dsh plugin add .` 真实安装并启动 DSH。
- 执行所有测试用例，确保全部通过。
- 在真实浏览器中走通完整 2FA 绑定和登录流程。
- 验证 HMR 热替换不会导致状态残留。

### 3.5 阶段五：打包发布

- dsh.bundle 声明就绪。
- npm pack 验证通过。
- 发布至 npm（需手动执行，2FA 屏障）。

---

## 4. 参考依据

| 参考项 | 来源 |
| --- | --- |
| DSH 插件开发执行清单 | dsh-agent-teams/skills/dsh-plugin-development/SKILL.md |
| Cordis 配置规范 | deepseek-harness/docs/user/develop/basic/config.md |
| Client Slot 扩展规范 | cordis-client-runner/src/client/slot-catalog.ts |
| 官方插件模板 | packages/host/webserver、packages/client/ui-slots |
| 认证插件参考 | dsh-auth-plugin |

---

这份规范将作为 dsh-2fa 开发的唯一事实来源。后续 AI 编码、代码审查和测试验证均以此为准。
---

## 5. 核查附录（2026-08-20，规划阶段产出）

> 本附录由实施规划阶段对真实 DSH 代码库（已安装 @deepseek-ai/dsh-* 包）的核查产生。修订 R-1/R-2/R-4/R-5/R-6/R-7 已于 2026-08-20 回写正文；R-3（slot 标注待上游新增）随 client 半实现时落实。

### 5.1 决定性发现

**DSH 不是多用户 Web 应用。** 规范中"登录/账户/会话/密码/OAuth 主认证"所依赖的认证基础设施在 DSH 中不存在：

1. 依赖树无任何 auth/login/user/identity/account 包；dsh-anonymous-user-id 仅是"每 harness home 一个的匿名遥测 UUID"（~/.dsh/.anonymous-user-id），DSH 无"用户账户"对象。
2. dsh-session 是 event-sourced session store（存 agent 对话事件流），非 user-scoped 登录会话。
3. dsh-host-webserver 是纯 HTTP route carrier（register exact/prefix），无认证中间件、无 session cookie、无 login 端点。
4. dsh-user-approval 是 one-shot 审批 seam，非用户登录。

### 5.2 修订清单（R-1…R-7，已回写）

- **R-1**（必改，已回写）§2.5 \`encryptedSecret\` 注释 "base32" → "base64 密文"。
- **R-2**（必改，已回写）§2.5 存储 Key：扁平 \`dsh-2fa:{userId}\` → domain/table（domain \`two-factor\`，表 \`enrollments\`），key \`{userId}\` → \`{enrollmentId}\`。
- **R-3**（已落实）§2.4 移除 login.2fa.verify 登录定位，改为 shell.overlay 门覆盖层；settings.security.item 标注"待上游新增"（fallback settings.plugin.item）。
- **R-4**（必改，已回写）§1.1/§1.2 补充"DSH 无账户体系，2FA 以门户层 one-operator 门落地"。
- **R-5**（必改，已回写）§2.2 F-02 前置条件改写："已完成主认证"不成立；`2fa_pending` 依存的 session 不存在，改为"门态（进程内 未过/已过）"。
- **R-6**（必改，已回写）§2.1 F-02 "登录流程中拦截" → "进入/接管 DSH 前过门"。
- **R-7**（已回写）§2.6 错误表增加 `2FA_REQUIRED`（401）"未通过门户验证"。

### 5.3 范围决策（对应规划 D-00，v1.2 已定）

**Owner 决策：门户层 2FA，不做执行层 step-up。** 理由：现阶段 vibe coding 把控制权交给 AI 全程接管，动作级确认即使做了也少有人用；真正有价值的是"谁能进入这个 DSH"的大门。

修正 v1.1 的一个夸大描述：门户层 2FA 不需要再造登录系统——DSH 是单机单匿名身份，门户门就是 **one-operator 的 TOTP 门**（绑定后，进入/接管 DSH 的入口先过 TOTP 或恢复码），不涉及账户注册/密码/多用户权限。

| 路径 | 对象 | 决策 |
| --- | --- | --- |
| A 门户层 2FA | 谁可进入/接管 DSH | **✓ 选定（one-operator TOTP 门）** |
| B 动作级 2FA（step-up） | 高危动作执行前 | ✗ 明确排除 |
| C TOTP 工具包 | 仅提供算法能力 | 作为 A 的可交付内核复用 |

详细落点（门挂法 G-1 状态门、模块分层、TDD 矩阵、实现序列）见 \`docs/plan/implementation-plan.md\` v1.2。

