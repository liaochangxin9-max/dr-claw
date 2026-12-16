# Dr. Claw 主机常驻与跨设备访问运维指南

本文档面向 Stage 5B（单主机常驻 + 私人网络跨设备访问），说明如何在 Windows 主机上以生产模式常驻运行 Dr. Claw，并通过 Tailscale Serve 提供加密的跨设备续接入口，同时守住本机代码、凭据与 T3 Code 权限的安全边界。

---

## 1. 架构说明

本方案采用**「单主机常驻 + 私人网络 HTTPS 代理」**架构：

```text
远端电脑 / 另一浏览器
  │  HTTPS (Tailscale MagicDNS: https://<主机名>.<tailnet>.ts.net)
  ▼
Tailscale 私人网络 (Tailnet, WireGuard 端到端加密)
  │  Tailscale Serve 仅监听 Tailnet 内部 443，不开放公网 Funnel
  ▼
主机回环接口 http://127.0.0.1:3001 (Dr. Claw 生产服务)
  ├─ 托管已构建前端 dist/index.html（无需启动 Vite 开发服务器）
  ├─ 校验 JWT 登录态、主账号身份（users 最小 id）、来源 IP 与 Origin 白名单
  └─ 调用本机 SQLite 数据库（~/.dr-claw/auth.db）与本机 T3 Code CLI
```

核心设计原则：

1. **计算与数据全部留在本机**：项目源码、SQLite 数据库、JWT 密钥、T3 Code 登录态及各模型凭据始终只保存在常驻主机上，不会上传到第三方中转服务。
2. **默认仅绑定回环地址**：运维脚本 `scripts/dr-claw-host.ps1` 默认向服务端传入 `HOST=127.0.0.1`（覆盖 `server/index.js` 默认的 `0.0.0.0`），确保端口不直接监听在局域网或公网网卡上。
3. **私人网络访问显式开启**：Tailscale Serve 必须由用户显式传入 `-TailscaleServe` 才会配置，且仅在你的 Tailnet 私人网络内可达；**严禁**将 Vite 开发服务器（`npm run dev` / `5173` 端口）、未加密 HTTP 端口或 `tailscale funnel` 直接暴露到公网。
4. **T3 Connect 与 Dr. Claw 的区别**：T3 Connect 仅用于访问 T3 自身，不会自动代理 Dr. Claw 工作台；本方案让你跨设备直接访问同一台主机上的完整 Dr. Claw（项目管理、T3 跨模型对话、Research Lab 看板与文件区）。

---

## 2. 前置检查与首次构建

在仓库根目录 `D:\workspace\dr-claw` 下打开 Windows PowerShell，依次完成以下检查与构建：

### 2.1 检查基础依赖

```powershell
# 1. 确认 Node.js 可用（要求 20.x / 22.x / 24.x）
node -v

# 2. 确认本机 T3 Code CLI 在 PATH 中且可响应
t3 --version

# 3. （如需跨设备访问）确认 Tailscale 已安装并登录到你的 Tailnet
tailscale status
```

> 说明：如要在 Dr. Claw 中使用 T3 对话或看板多代理调度，还需确保本机 T3 Code 客户端处于可用状态，且目标项目目录已在 T3 Code 中添加。

### 2.2 首次生产构建（必须）

常驻主机直接由 `server/index.js` 托管 `dist/index.html` 静态资源，不依赖开发服务器。每次拉取或修改前端代码后，都应执行一次构建：

```powershell
cd D:\workspace\dr-claw
npm.cmd run build
```

构建完成后，可以先执行一次只读状态检查（不会启动服务或改动系统配置）：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action status
```

确认输出中 `Frontend Build: READY (dist/index.html present)` 且 `T3 CLI: AVAILABLE`。

---

## 3. 常用运维命令

所有命令均在 `D:\workspace\dr-claw` 目录下执行；运行时 PID、配置元数据与日志自动保存在 `.runtime\host\`（已在 `.gitignore` 中忽略）：

- `.runtime\host\dr-claw-host.pid`：当前托管的 Node 进程 PID
- `.runtime\host\dr-claw-host.json`：启动参数记录（端口、绑定地址、访问模式等）
- `.runtime\host\stdout.log` / `.runtime\host\stderr.log`：标准输出与错误日志

### 3.1 仅本机常驻启动（默认最安全）

仅允许本机浏览器通过 `http://127.0.0.1:3001` 访问，`/api/t3` 仅接受本机回环请求：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action start
```

如需指定端口（例如 `3010`）：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action start -Port 3010
```

### 3.2 开启 Tailnet 模式与 Tailscale Serve（跨设备访问）

同时将后端访问策略设为 `tailnet`，并调用 `tailscale serve --bg http://127.0.0.1:3001` 开启 Tailnet 内部 HTTPS 反向代理：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action start -RemoteAccess tailnet -TailscaleServe
```

如果你还使用了自定义的私人网络反向代理域名（非 `*.ts.net`），可附加精确 Origin 白名单（逗号分隔）：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action start -RemoteAccess tailnet -TailscaleServe -AllowedOrigins "https://drclaw.internal.example"
```

启动成功后，终端会输出：

- 本机地址：`http://127.0.0.1:3001`
- 健康检查结果：`http://127.0.0.1:3001/api/auth/status (OK)`
- `tailscale serve status` 显示的 Tailnet HTTPS 地址（形如 `https://<主机名>.<tailnet>.ts.net`）

### 3.3 查看运行状态与日志

```powershell
# 查看进程 PID、dist 构建、/api/auth/status 健康检查、t3 --version、tailscale serve status 及计划任务状态
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action status

# 查看 stdout.log 与 stderr.log 最近 80 行
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action logs
```

### 3.4 注册 / 移除开机自启任务计划（无需管理员 UAC）

脚本使用当前用户身份（`AtLogOn`、`RunLevel=Limited`）注册名为 `DrClawResearchHost` 的 Windows 任务计划，登录桌面时自动启动常驻主机：

```powershell
# 注册本机常驻开机自启
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action install-task

# 或注册 Tailnet + Tailscale Serve 开机自启
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action install-task -RemoteAccess tailnet -TailscaleServe

# 移除任务计划
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action uninstall-task
```

### 3.5 停止主机与关闭 Tailscale Serve

```powershell
# 仅停止本机 Node 服务（脚本会校验 PID 确为 node 进程后再停止）
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action stop

# 停止本机 Node 服务，并同时关闭 Tailscale Serve 443 代理
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action stop -TailscaleServe
```

如仅需单独关闭 Tailscale Serve 代理：

```powershell
tailscale serve --https=443 off
```

---

## 4. 跨设备续接使用说明

### 4.1 同一主账号在多台设备 / 浏览器续接

1. **先做本机双窗口验证**：在正式跨设备之前，先在本机打开两个不同浏览器（或普通窗口 + 无痕窗口），登录同一个 Dr. Claw 主账号，确认同一项目、T3 对话记录与看板任务状态能够一致恢复。
2. **另一台设备接入**：确保第二台设备已登录同一个 Tailnet，并在浏览器中打开主机显示的 `https://<主机名>.<tailnet>.ts.net`，使用**同一个主账号**登录 Dr. Claw。
3. **关闭浏览器不影响主机任务**：T3 线程正文、运行状态与 Research Lab 多代理任务均持久化在主机端。在设备甲发起对话或看板任务后直接关闭浏览器，主机仍会继续执行；随后在设备乙打开同一项目，即可看到最新进度、模型轮次记录并继续回复或审核，再回到设备甲刷新也会保持一致，不会重复派发上一轮请求。
4. **权限边界提示**：T3 路由强制校验主账号（`users` 表中最小 `id`），其他普通账号即使能登录 Dr. Claw，也无法调用 `/api/t3`；在进入新 T3 对话前仍应留意本机 T3 的工作区权限范围，涉及需要人工审批的敏感操作时回到主机 T3 处理。

### 4.2 主机离线、休眠或重启时的表现与恢复核对

1. **避免主机意外休眠**：建议在常驻主机的 Windows 电源选项中，将「接通电源时睡眠」设为「从不」，防止长时间任务中途挂起。
2. **主机离线/休眠时的表现**：
   - 远端浏览器访问 Tailnet URL 会提示无法连接、超时或显示离线状态；
   - 已发送到主机但尚未完成的模型轮次或后台子任务会因休眠挂起或因重启中断，页面不会将其误标为已完成。
3. **恢复后的核对步骤**：
   - 唤醒或重启主机后，先在主机上运行 `.\scripts\dr-claw-host.ps1 -Action status`，确认主机进程、`Port Health`、`T3 CLI` 与 `Tailscale Serve` 均为正常；
   - 若服务未自动拉起，运行 `-Action start`（按需加 `-RemoteAccess tailnet -TailscaleServe`）；
   - 在浏览器刷新页面，先查看原 T3 对话与看板任务的对账结果（刷新 `GET /api/t3/:projectName/:id` 或任务详情时，服务端会与 T3 实际线程状态对账解锁），**确认上一轮是否已完成或失败后再决定是否重试**，避免重复执行有副作用的操作。

---

## 5. 安全边界与环境变量对照表

后端访问控制逻辑位于 `server/utils/accessPolicy.js`、`server/routes/t3.js` 与 `server/index.js`。注意 `server/load-env.js` 仅在进程中尚未设置对应变量时才从 `.env` 补齐，因此 `scripts/dr-claw-host.ps1` 传入的环境变量优先级高于 `.env`。

| 环境变量 | 脚本参数 | 默认值 | 作用与安全边界说明 |
|---|---|---|---|
| `HOST` | `-BindHost` | `127.0.0.1` | 服务端监听地址。**务必保持 `127.0.0.1`**，由 Tailscale Serve 转发本机回环；避免设为 `0.0.0.0` 直接暴露到局域网/公网。 |
| `PORT` | `-Port` | `3001` | 服务端监听端口。若端口已被其他进程占用，启动脚本会提前报错退出，避免静默漂移到 `3002` 导致代理失配。 |
| `DR_CLAW_T3_REMOTE_ACCESS` | `-RemoteAccess` | `local` | T3 与相关 CORS 的远程访问策略：`local` 仅放行本机回环；`tailnet`（或 `tailscale`）额外放行 Tailscale CGNAT（`100.64.0.0/10`）、IPv6 ULA（`fd7a:115c:a1e0::/48`）及 `https://*.ts.net` 来源。 |
| `DR_CLAW_T3_ALLOWED_ORIGINS` | `-AllowedOrigins` | 空 | 逗号分隔的额外允许 Origin 列表（仅接受合法 `http://` / `https://` Origin，自动忽略 `*`）。仅在 `DR_CLAW_T3_REMOTE_ACCESS=tailnet` 时生效。 |
| `DR_CLAW_CORS_ORIGINS` | 无（按需在环境或 `.env` 配置） | 空 | 全局 CORS 额外白名单（逗号分隔）。正常使用 Tailscale Serve + `tailnet` 模式时无需单独设置，CORS 已复用 `isOriginAllowedForT3`。 |
| `DR_CLAW_T3_ENABLED` | `-DisableT3` | `1`（传入 `-DisableT3` 时为 `0`） | 设为 `0` 时关闭 `/api/t3` 路由并显式返回 `404 JSON`（`T3 入口已关闭。`），用于一键回退；原生对话与已有历史不受影响。前端构建期可选配 `VITE_DR_CLAW_T3_ENABLED=0` 同步隐藏入口。 |

强制安全红线：

- **禁止公网直连**：不要在路由器做端口映射，不要使用 `tailscale funnel`，不要在公网直接暴露 `npm run dev` 或 `5173`/`3001` 端口。
- **主账号唯一授权**：`/api/t3` 始终校验 `req.user.id === min(users.id)`，即使在 `tailnet` 模式下也不会放开给其他次级账号。
- **凭据不离机**：所有 `.env`、SQLite `auth.db`、`jwt-secret` 与 T3 登录凭据均留在主机本地且不入 Git 仓库。

---

## 6. 故障诊断与一键回退清单

### 6.1 常见故障排查

| 现象 | 可能原因 | 排查与处理 |
|---|---|---|
| 启动提示 `dist/index.html is missing` | 尚未构建前端或构建产物被清理 | 在仓库根目录运行 `npm.cmd run build`，再重新 `-Action start`。 |
| 启动提示端口已被其他服务响应 | 已有 `npm run dev` 或旧的 `node server/index.js` 占用 `3001` | 先关闭占用 `3001` 的进程，或改用 `-Port 3002`（同步更新 Tailscale Serve 目标）。 |
| 远端打开页面正常，但 `/api/t3` 返回 `403` | ① 未开启 `-RemoteAccess tailnet`；② 使用了非主账号登录；③ 自定义反代域名未加入 `-AllowedOrigins` | 检查 `-Action status` 中的 `Saved Config`，确认 `RemoteAccess=tailnet` 且登录账号为首个注册的主账号；非 `*.ts.net` 域名需加 `-AllowedOrigins`。 |
| `/api/t3` 返回 `404`（`T3 入口已关闭。`） | 启动时传入了 `-DisableT3`，或 `.env` 中存在 `DR_CLAW_T3_ENABLED=0` | 去掉 `-DisableT3` 重新启动，并检查 `.env` 配置。 |
| 页面提示未找到 T3 命令或 `409` 项目未加入 | `t3` 不在计划任务/当前会话 `PATH` 中，或目标目录未添加到 T3 Code | 运行 `t3 --version` 与 `-Action status` 核查；在 T3 Code 客户端添加对应项目目录后重试。 |
| `tailscale serve` 失败或 HTTPS 证书未就绪 | Tailscale 未登录、未在管理台开启 MagicDNS / HTTPS Certificates | 运行 `tailscale status` 确认已登录，在 Tailscale Admin Console 的 DNS 页面开启 MagicDNS 与 HTTPS 后重试。 |
| 启动超时或进程立即退出 | Node 原生模块、数据库锁或端口权限异常 | 运行 `.\scripts\dr-claw-host.ps1 -Action logs` 查看 `stderr.log` 最近 80 行定位具体报错。 |

### 6.2 一键回退清单

**场景 A：彻底关闭常驻服务与远程入口（最快切断跨设备访问）**

```powershell
cd D:\workspace\dr-claw
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action stop -TailscaleServe
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action uninstall-task
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action status
```

核验标准：`Host Process: STOPPED`、`Port Health: UNREACHABLE`、`Tailscale Serve Status: No serve config`、`Scheduled Task: NOT REGISTERED`。

**场景 B：仅关闭 T3 接入，保留原版 Dr. Claw 本机常驻**

```powershell
cd D:\workspace\dr-claw
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action stop -TailscaleServe
powershell -ExecutionPolicy Bypass -File .\scripts\dr-claw-host.ps1 -Action start -RemoteAccess local -DisableT3
```

此时 `/api/t3` 会直接返回 `404 JSON`，所有原有项目、原生聊天记录与已有科研成果均完整保留。
