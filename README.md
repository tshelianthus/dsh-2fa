# @dsh-contrib/2fa

为 DSH Web 界面提供基于 TOTP 标准（RFC 6238）的两步验证（2FA）能力。

> 开发中。规范见 docs/spec/dsh-2fa-sdd-spec.md，规划见 docs/plan/implementation-plan.md，决策见 docs/plan/decision-log.md。

## 定位

- **门户层 2FA**：one-operator 的 TOTP 门。绑定后，进入/接管 DSH 的入口需先通过 TOTP 或恢复码。
- 不做执行中逐动作 step-up（见 DL-001）。

## 目录

```
src/
  core/        # 纯 TOTP/恢复码/加密/错误（无 DSH 运行时依赖，独立可测）
  host/        # host 半：types/store/service/gate/routes
  client/      # client 半：设置卡片 + 门覆盖层（dsh.client 声明）
tests/
  core/        # T1/T4/I-3 用例
  host/        # T2/T3/T5/T6/T7 用例（内存 store 假件 + 注入时钟）
```

## 开发

```bash
npm install
npm test           # 跑全部测试（core + host，node:test + tsx）
npm run build      # tsc 构建 host 半到 lib/
npm run build:client  # tsc 构建 client 半到 lib/client/
```

## HTTP 路由（host 半）

| 路由 | 方法 | 说明 |
| --- | --- | --- |
| /api/2fa/status | GET | 返回 enabled / unlocked |
| /api/2fa/provision | POST | 生成密钥 + otpauth URI（不落盘） |
| /api/2fa/bind | POST | 绑定（校验确认码，写密文 + 恢复码哈希） |
| /api/2fa/verify | POST | 验证动态码，通过则门置已过 |
| /api/2fa/recovery | POST | 消费恢复码，通过则门置已过 |
| /api/2fa/unbind | POST | 解绑（需当前码），清空 secret/哈希 |

存储域：domain `two_factor`（v1，表 `enrollments`，key = enrollmentId）；后端 json。
注：`defineDomain` 强制 domain/表名匹配 `/^[a-z][a-z0-9_]*$/`，故用下划线而非连字符（见 DL-009）。

## 安全边界（重要）

门户门守护的是**操作者授权语义**（进程内状态），不是网络层 ACL。单机回环场景下，恶意本地进程可绕过任何 UI 门。需要进程级强制时，应在 DSH 之外配置反向代理前置门（见规划 G-2）。

## 配置

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| totpPeriod | 30 | TOTP 有效期（秒） |
| totpDigits | 6 | 动态码位数 |
| totpWindow | 1 | 时间漂移窗口（前后步数） |
| recoveryCodesCount | 10 | 恢复码数量 |
| recoveryCodeLength | 8 | 恢复码长度（字符） |
| auditLogEnabled | true | 登录失败时记录审计日志 |

主密钥：环境变量 `DSH_2FA_KEY`（AES-256-GCM，缺失即启动报错）。
