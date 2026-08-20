# dsh-2fa 异地真机测试手册（Remote Test Runbook）

> 目标：在一台**装了 DSH 的干净电脑**上，真实走一遍 dsh-2fa 的安装、绑定、过门、接管、解绑全流程，验证 host 半（tools guard 硬门）+ client 半（设置卡片 + 门覆盖层）在真实运行时下可用。
> 本机开发环境只在单元/构建层验证过（内存 store 假件 + tsc），真机闭环是唯一尚未覆盖的验收项（见 DL-009「遗留」）。

---

## 0. 前置条件（这台测试机需具备）

| 项 | 要求 | 核查命令 |
| --- | --- | --- |
| 操作系统 | 任意（本手册按 Linux/macOS 书写；Windows 用 WSL） | — |
| Node.js | ≥ 20（推荐 24，与 DSH runtime 对齐） | `node --version` |
| git | 能 clone 私有仓库 | `git --version` |
| DSH 本体 | 已全局安装 `dsh` CLI 且已初始化 web profile | `dsh --version` |
| pnpm / corepack | 用于 `dsh plugin add`（profile 内取依赖） | `corepack enable` 或装 pnpm |
| TOTP 客户端 | 手机 Authenticator（Google/Authy/Microsoft）或用命令行 `oathtool` | — |

> DSH 全局安装参考：`npm i -g @deepseek-ai/dsh`（具体包名/版本以 DSH 官方为准），装完后先跑一次 `dsh web` 让它初始化 `$DSH_HOME/profiles/web`。若 `dsh plugin --profile web add` 报 `pnpm not found`，先 `corepack enable` 或 `npm i -g pnpm`。

---

## 1. 拉代码 + 构建产物（不依赖开发机 node_modules）

```bash
# 1) clone（私有仓库用 SSH）
git clone git@github.com:tshelianthus/dsh-2fa.git
cd dsh-2fa

# 2) 切到已实现 tools guard 的分支（已合并 dev）
git checkout dev
git log --oneline -1   # 应看到 feat: mount gate on tools guard hard gate

# 3) 装开发依赖并构建（或直接 npm pack 出 tarball，见 §1b）
npm install
npm run build          # host 半 → lib/
npm run build:client   # client 半 → lib/client/
```

### 1b. 备选：直接打包成 tarball（推荐，测试机更干净）

```bash
npm pack               # 产出 @dsh-contrib-2fa-0.1.0.tgz
```

> `npm pack` 会把 `files` 字段声明的 `lib/**` 打进去；所以**先 build 再 pack**，否则 tarball 是空的。用 tarball 时 §2 的 `dsh plugin add` 目标换成 tarball 路径。

---

## 2. 安装到 DSH web profile

```bash
# A. 从本地仓库目录装（开发机同款方式）
cd /path/to/dsh-2fa
dsh plugin --profile web add .

# B. 或从 tarball 装
dsh plugin --profile web add /path/to/@dsh-contrib-2fa-0.1.0.tgz
```

> `dsh plugin --profile web add` 会把后面的参数转发给 `$DSH_HOME/profiles/web` 目录下的 pnpm。等价于进 `$DSH_HOME/profiles/web` 里 `pnpm add <目标>`。

---

## 3. 配置主密钥

dsh-2fa 启动**必须**有主密钥（AES-256-GCM），缺失即抛错退出：

```bash
# 生成一个强随机主密钥（base64，32 字节）
export DSH_2FA_KEY="$(openssl rand -base64 32)"
# 建议写入 shell 启动脚本，持久化（如 ~/.bashrc / systemd env）
echo "export DSH_2FA_KEY="$DSH_2FA_KEY"" >> ~/.bashrc
```

> ⚠️ 主密钥 = 解密门的唯一钥匙，丢了 = 已绑定的 secret 永不可读（只能清存储重新绑）。测试机随意，生产请妥善保管。

---

## 4. 启动 + 首次绑定（未启用 2FA 时门不拦）

```bash
dsh web          # 或 dsh --profile web；打开浏览器 http://127.0.0.1:<端口>
```

浏览器打开 Web 界面，应看到 dsh-2fa 的**设置卡片**。走绑定流程：

1. 点「启用两步验证 / 绑定」，client 调 `/api/2fa/provision` 取密钥 → 渲染二维码。
2. 手机 Authenticator 扫码（或手动输入 base32 密钥）。
3. 输入当前 6 位动态码确认 → 调 `/api/2fa/bind` 完成绑定。
4. **当场抄下返回的恢复码**（仅此一次明文返回，用于忘码兜底）。

> 此时已「绑定但没有过门」：门状态是 locked。因为刚绑定，2FA 已启用，tools guard 开始生效。

---

## 5. 验证 tools guard 硬门拦截

绑定后（2FA 启用且门未过），回到 DSH 主界面让 AI 做任何动作（例如让它写个文件、跑条命令）：

- **预期**：AI 的工具调用被拒绝，模型收到 `2FA_REQUIRED: 未通过门户验证` 的 reason，并提示你先输码过门。
- **验证点**：这就是本次 commit 的 core 价值 —— 拦截点不在 HTTP，而在 `ctx.tools.guard` 统一工具分发管线，覆盖 run_code/bash/file/subagent 等全部工具。

---

## 6. 过门 + 接管

在门覆盖层 / 设置卡片输入当前 TOTP（或恢复码）：

- 输 TOTP → `/api/2fa/verify` → 成功 → `gate.unlock()`。
- 输恢复码 → `/api/2fa/recovery` → 消费一次性码 → `gate.unlock()`。

预期：门变 unlocked，AI 立即恢复执行能力。

| 状态查询点 | 请求 | 预期 |
| --- | --- | --- |
| 状态 | `GET /api/2fa/status` | `{enabled:true, unlocked:<bool>}` |

---

## 7. 重启复位验证（全局单开关语义）

```bash
# 停掉 dsh，再重新启动
dsh web
```

**预期**：重启后门回到「未过门」（进程内状态，天然复位），AI 又被拦，需再次输码过门。这验证了 DL-010 的「全局单开关 + 进程重启复位」。

---

## 8. 解绑 + 恢复未启用态

在设置卡片里解绑（需当前有效码）：

- 调 `/api/2fa/unbind` → 成功后 `gate.lock()` + enabled=false → secret/恢复码哈希清空。

**预期**：解绑后回到「未启用 2FA」，门不再拦（`decideGate` 第一分支）。

---

## 9. 若出问题的排查清单

| 症状 | 排查 |
| --- | --- |
| 启动即抛 `DSH_2FA_KEY 缺失` | 环境变量没设 / 设了但 shell 没 source（见 §3） |
| `dsh plugin add` 报 pnpm not found | `corepack enable` 或 `npm i -g pnpm` |
| 门没拦 AI 动作 | 确认已绑定（`/api/2fa/status` enabled:true）、确认 inject 里含 `tools`（见 lib/index.js 产物）、确认没在 agent-scoped 而非全局挂 guard |
| 二维码扫不进 | 核对系统时钟（TOTP 依赖时间同步，时钟漂移过大会全码失效），`ntpdate` / `timedatectl` 校时 |
| 动态码总报 `2FA_EXPIRED_CODE` | 时钟漂移超 window（默认前后 1 步）；校时后重试 |
| 恢复码用了就没了 | 正常（一次性）；解绑重生一批 |

---

## 附录：关键路径 / 约定速查

| 项 | 值 |
| --- | --- |
| 存储 domain | `two_factor`（v1，表 `enrollments`，json 后端） |
| 存储落盘 | `$DSH_HOME/storages/` |
| 主密钥 | 环境变量 `DSH_2FA_KEY` |
| 拦截 reason | `2FA_REQUIRED: 未通过门户验证` |
| 拦截点 | `ctx.tools.guard(makeGuard(service, gate))`（见 `src/host/guard.ts`） |
| HTTP 前缀 | `/api/2fa/{status,provision,bind,verify,recovery,unbind}` |
| npm 坑（DL-005） | 仓库 `.npmrc` 已固定 `cache=.npm-cache` 规避 cache 权限问题 |
