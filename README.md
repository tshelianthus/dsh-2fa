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
  host/        # host 半：TwoFactorService + 存储域 + 门户门 + HTTP 路由
  client/      # client 半：设置卡片 + 门覆盖层（dsh.client 声明）
tests/
  core/        # node:test 用例
```

## 开发

```bash
npm install
npm test          # 跑 core 层测试
npm run build     # tsc 构建到 lib/
```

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
