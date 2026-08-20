# dsh-2fa 插件实施规划（Implementation Plan）— 修订 v1.2

版本: v1.2.0 | 状态: Draft | 更新: 2026-08-20

> 决策变更：经 Owner 拍板，范围从 v1.1 的"路径 B 动作级 step-up"改为 **路径 A——门户层 2FA**。核心理由：现阶段 vibe coding 把控制权交给 AI 全程接管，动作级 step-up（执行前确认）即使做了也少有人真用；真正有价值的是"谁能进入这个 DSH"的大门。

---

## 0. 决策复述与一个关键修正

Owner 决策：**只做门户层，不做执行层 hook。**

v1.1 我把路径 A 描述成"等于再造一套登录系统、工作量很大"，这个描述**夸大了**。修正如下：

- DSH 是**单机、单匿名身份**的本地 agent harness（见 v1.1 核查：无多用户账户体系，仅一个 harness 级匿名 UUID）。
- 因此"门户层 2FA"要守护的**不是多用户账户登录**，而是更简单的一层：**这台 DSH 的操作者，在每次进入/恢复控制权时，须过一道 TOTP 门**。
- 这只需要：一个 2FA 状态（已绑定/未绑定）+ 一个"门"检查点 + 一个 TOTP 校验，**不需要**自建账户注册、密码、多用户存储、会话权限分级。工作量远小于 v1.1 的 A 描述。

一句话定义（本次范围的准星）：

> **门户层 2FA = one-operator 的 TOTP 门。绑定后，凡是要"进入/接管"这台 DSH 的入口，先过 TOTP（或恢复码）。不做执行中逐动作确认。**

---

## 1. 范围（最终）

| 项 | 内容 |
| --- | --- |
| 守护对象 | 进入/接管这台 DSH 的入口（打开 Web 界面、恢复控制权、启动时进入） |
| 不做 | 执行中的逐动作 step-up（沙箱提权、危险命令确认）——Owner 明确排除 |
| 身份模型 | 单操作者；绑定状态存于 domain two-factor（enrollmentId 取 harness 级匿名 UUID 或固定 'default'） |
| 认证原语 | TOTP（otpauth）+ 恢复码（bcrypt）+ 阻断/放行 |
| 主认证 | 无。DSH 本身无密码/OAuth 主认证，2FA 即唯一入门门槛 |

---

## 2. 事实核查结果（沿用 v1.1，按 A 收口）

| 核查项 | 结论 |
| --- | --- |
| 账户体系 | 无；单机单匿名身份。A 路径据此简化为 one-operator 门（关键修正） |
| settings.security.item slot | 不存在 → fallback settings.plugin.item（D-01） |
| login.2fa.verify slot | 不存在；A 路径不需要登录 slot，改为"门"覆盖层 + 入口拦截 |
| 存储 | domain/table：two-factor + enrollments，json 后端（D-05） |
| 路由 | ctx.webServer.register（exact/prefix）+ registerFallback + tapIndex |
| 认证 hook | 无现成登录层；A 路径的门是自己注册的 HTTP 前置守卫（见 §3.3） |
| 加密 | storage 不加密 → 自备 AES-256-GCM；主密钥 DSH_2FA_KEY（D-04） |
| TOTP 库 | otpauth（D-03） |

---
## 3. 架构

### 3.1 双半结构（不变）

- host half：注入 storageDomain + webServer；持有 TOTP 核心、加密、恢复码、"门"状态机；暴露 harness.handle RPC。
- client half：slots 注册设置卡片 + "门"验证覆盖层；通过 host.call 调 host。

### 3.2 模块分层

```
packages/
  core/            # TOTP / 恢复码 / 加密 / 错误（无 DSH 运行时，独立可测）
    totp.ts        #   密钥生成、动态码计算、窗口校验
    recovery.ts    #   生成、bcrypt 哈希、一次性消费
    crypto.ts      #   AES-256-GCM 字段加密
    errors.ts      #   错误码 + HTTP/提示映射
  host/            # host half
    service.ts     #   TwoFactorService：bind/verify/unbind/recovery + 门状态
    store.ts       #   domain two-factor 声明与访问
    gate.ts        #   门户门：门状态机 + HTTP 守卫（见 §3.3）
    routes.ts      #   /api/2fa/*（bind/verify/unbind/recovery/status）
    index.ts       #   apply(ctx, config)、inject、harness.handle
  client/          # client half
    settings-card.tsx   # settings.plugin.item 卡片（绑定/解绑/展示恢复码 + 二维码）
    gate-overlay.tsx    # 未过门时全屏 2FA 覆盖层（输入 TOTP / 恢复码）
    index.ts            #   apply(ctx)、slots.register
```

### 3.3 门户门（gate）如何挂——无侵入方案

DSH Web 入口是 webserver 的 HTTP 服务（默认 127.0.0.1 回环）。门要"拦在进入之前"，有几档可选挂法（按侵入度递减）：

| 方案 | 做法 | 侵入度 | 说明 |
| --- | --- | --- | --- |
| G-1 状态门（推荐落点） | 未过门时给受保护读取/能力返回 401 + 2FA_REQUIRED；client 半渲染全屏覆盖层遮罩 | 低，协议层 | 不改 SPA 路由，覆盖层遮面；宿主执行能力未过门时拒绝 |
| G-2 反向代理/前置门 | 在 DSH 之外（nginx/caddy/独立进程）拦入口 | 零侵入 DSH | 部署方有反代时可外置；插件形态不便承载，多为部署脚本 |
| G-3 fallback 抢占 | registerFallback 抢占 SPA dist 座位注入门页 | 高，抢单例 seat | 与 dist 服务冲突（seat 唯一），不推荐 |

**结论：以 G-1 为插件可实现的主路径**——门状态机落在 host 半（内存态，重启即"未过门"）：
1. 未过门时受保护能力（run_code 等宿主执行、会话接管）被 host 半拒绝并返回 2FA_REQUIRED；
2. client 半渲染全屏覆盖层，只留"输入 TOTP / 恢复码"入口；
3. 校验通过 → 门态置"已过"（进程内），界面解锁；
4. 进程重启或显式 lock → 门态复位。

> 说明：G-1 的门是**进程内状态**，不是网络层 ACL（单机回环下恶意本地进程本可绕过任何 UI 门）。它守护的是**操作者授权语义**而非进程级隔离——与 Owner"AI 全程接管"的心理预期一致：门给操作者一个"我确实要放行这台 DSH"的确认点。若要进程级强制，再上 G-2 反代门。此边界记为 D-A1，README 须声明。

### 3.4 存储域（D-05 沿用）

domain two-factor，version 1；表 enrollments；key = enrollmentId（单操作者固定 'default'，或 harness 匿名 UUID）；value = TwoFactorData（zod）：

```typescript
const TwoFactorData = z.object({
  encryptedSecret: z.string(),            // AES-256-GCM 密文 base64
  enabled: z.boolean(),
  recoveryCodeHashes: z.array(z.string()), // bcrypt
  usedRecoveryCodeIndexes: z.array(z.number().int().nonnegative()),
  enrolledAt: z.number().int().nonnegative(),
})
```

---

## 4. 关键设计决策汇总（v1.2）

- **D-00** 范围：**门户层 2FA**（one-operator TOTP 门）；明确排除执行层逐动作 step-up。
- **D-01** slot fallback：设置卡挂 settings.plugin.item（slot 名配置化）；"门"用全屏覆盖层而非 login slot。
- **D-02** 身份：enrollmentId，默认固定 'default'（单操作者）。
- **D-03** TOTP 库：otpauth。
- **D-04** 加密：AES-256-GCM 加密 secret；bcrypt 恢复码；主密钥 DSH_2FA_KEY（缺失即启动报错）。
- **D-05** 存储：domain two-factor + enrollments，json 后端。
- **D-A1** 边界：门守护"操作者授权语义"（进程内状态），非网络级 ACL；进程级强制留待反代门（G-2），README 声明。

---

## 5. TDD 测试矩阵（v1.2）

| 套件 | 用例 | 对应 |
| --- | --- | --- |
| T1 TOTP 算法 | 密钥唯一 base32；同刻确定；period/digits 影响；±totpWindow 通过；窗口外拒绝 | 内核 |
| T2 绑定 | 正常写密文+enabled+生成哈希；重复绑定拒绝；无效密钥拒绝 | F-01、I-1 |
| T3 验证 | 正确码放行；错码 2FA_INVALID_CODE；过期 2FA_EXPIRED_CODE；未绑 2FA_NOT_ENABLED | F-02、§2.6 |
| T4 恢复码 | 数量/长度正确、明文仅一次；正确且 idx 入 used；已用/不存在 2FA_INVALID_RECOVERY；用尽拒绝 | F-04、F-05 |
| T5 解绑 | valid 码 enabled=false、secret/哈希清空；无效码拒绝 | F-03、I-3 |
| T6 门户门 | 已绑定且未过门 → 受保护能力返回 2FA_REQUIRED；过门后放行；重启/lock 后复位 | D-00-A、D-A1 |
| T7 审计 | 失败含时间/主体/IP/原因；auditLogEnabled=false 不记 | §2.6、F-06 |

> 原"主认证→2FA_REQUIRED→verified 完整权限"两级语义，改为"门态：未过/已过"单开关。

---

## 6. 实现序列（阶段三）

1. 骨架：package.json、cordis.patch.yml、tsconfig.json、导出 name/inject/apply。
2. core 层：totp/recovery/crypto/errors，跑 T1。
3. 存储层：store.ts（D-05），跑 T2/T7 依赖。
4. TwoFactorService：bind/verify/unbind/recovery，跑 T2–T5。
5. 门户门：gate.ts（门状态机 + G-1 拦截）+ routes.ts /api/2fa/*，跑 T6。
6. client 半：settings-card + gate-overlay，真浏览器走查。
7. 配置：Config 完整校验（schemastery），F-06 端到端。

---

## 7. 验证与发布（阶段四/五）

- dsh plugin add . 真装，核对 inject 可达。
- T1–T7 全绿；真浏览器走通 绑定→扫码→重启→入门过码→解绑→恢复码兜底。
- HMR 无状态残留。
- npm pack 通过；npm 发布人工 2FA 放行。

---

## 8. 剩余风险

| 项 | 状态 | 说明 |
| --- | --- | --- |
| D-A1 门非网络级 ACL | 设计边界，非缺陷 | README 声明；需进程级强制时上 G-2 反代门 |
| Q-03 加密主密钥 | 未决但方案已定 | DSH_2FA_KEY 环境变量 |
| "受保护能力"清单 | 待实现阶段列全 | 至少覆盖 run_code 类宿主执行能力；需对照 dsh-tools 面枚举 |

---

## 9. 建议的规范修订（R-1…R-7 沿用，方向标定为 A）

- **R-1**（必改）§2.5 encryptedSecret 注释 base32 → base64 密文。
- **R-2**（必改）§2.5 存储 Key 改 domain/table；{userId} → {enrollmentId}（单操作者='default'）。
- **R-3**（必改）§2.4 移除 login.2fa.verify 登录定位，改为"门覆盖层"；settings.security.item 标注待上游新增。
- **R-4**（必改）§1.1 补充"DSH 无账户体系，2FA 以门户层 one-operator 门落地"。
- **R-5**（必改）§2.2 F-02 前置条件改写：无"主认证"，门态为"进程内 未过/已过"单开关。
- **R-6**（必改）§2.1 F-02 描述由"登录流程中拦截"改为"进入/接管 DSH 前过门"。
- **R-7**（建议）§2.6 错误表增加 2FA_REQUIRED（401）"未通过门户验证"。