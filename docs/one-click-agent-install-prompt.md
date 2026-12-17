# 跨设备 Agent 一键安装提示词（含 YDDM 询问与无 Key 自动降级）

本文档提供**可直接复制给任意 AI Agent（Antigravity、Codex CLI、Claude Code、Cursor、OpenClaw 等）** 的一键安装提示词。

核心特性：
1. **自动向用户索取 YDDM API Key**：先告知用户 YDDM 的作用与计费边界，询问是否能提供 `YDDM_API_KEY`；
2. **提供不了？无缝部署「纯公开免 Key 降级版」**：若用户没有或暂不提供 YDDM API Key，Agent 自动以 `--mode keyless` 安装（代码层隐藏付费 `yddm_*` 工具、配置层写入 `--no-yddm`、编排层切换纯公开降级策略），**100% 零成本、零 API Key** 完成全部研究能力交付，绝不报错卡死。

---

## 一、主推荐：一键安装（询问 YDDM API → 提供不了自动降级）

> 直接复制下方整段内容发给目标电脑上的 AI Agent：

```text
请帮我从 GitHub 一键安装并配置最新版 `deep-researcher`（跨端分级深度研究 Skill + 本地 `web-data` MCP 数据引擎），仓库地址：`https://github.com/Lvmonz/deep-researcher.git`（分支：`main`）。

在配置连接时，请先向我索取 YDDM API Key；如果我提供不了或选择跳过，请不要报错中止，自动为我安装「纯公开免 Key 降级版」。请严格按以下步骤执行：

### 第一步：克隆或更新仓库并运行离线自检
1. 检查本机 `git`、`node`（必须 >= 20.0.0）与可选的 `pdftotext`（用于 PDF 全文解析；若缺失请提示安装方法如 macOS `brew install poppler` / Ubuntu `sudo apt install poppler-utils`，但不要因此阻塞安装）。
2. 将仓库克隆到通用技能目录 `D="$HOME/.agents/skills/deep-researcher"`（若目录已存在且工作区干净，先记录原 commit SHA 后执行 `git -C "$D" pull --ff-only origin main` 更新到最新版）。
3. 在 `"$D"` 运行 `make check`（或 `node --test tests/*.test.mjs`）确认全套离线单元测试与清单校验全部通过。
4. 完整阅读以下核心文件，掌握触发规则、成本门禁与降级策略：
   - `"$D/skills/deep-researcher/SKILL.md"`
   - `"$D/skills/deep-researcher/references/anthropic-methodology-and-rubric.md"`
   - `"$D/skills/deep-researcher/references/degraded-keyless-guide.md"`

### 第二步：向我确认 YDDM API Key（决定安装「完整版」还是「纯公开免 Key 降级版」）
在写入任何客户端配置前，请暂停并清晰询问我：
> **请提供你的 YDDM API Key（可选，来自 `https://api.yddm.com`）**：
> - **如果你提供 YDDM API Key**：我将为你启用 **完整版（Full Edition）**。日常“普通版深度研究”依然 0 积分免费；仅当你显式说出 `deep research max` 时，才按次调用 YDDM 穿透知乎、小红书、B站字幕、抖音、微博、Twitter/X、Reddit、1688、淘宝、京东、闲鱼等 16 大封闭生态。
> - **如果你没有或暂不方便提供 YDDM API Key**：请直接回复“没有 / 用降级版”，我将自动为你安装 **纯公开免 Key 降级版（Keyless Degraded Edition）**——100% 零 API Key、零费用，自动屏蔽付费 `yddm_*` 工具，依然可用 `OpenAlex` + `arXiv` + `GitHub` + `Hacker News` + `Wikipedia` + 联网搜索 + HTML/PDF 全文精读完成普通版与降级版 Max 深度调研。

### 第三步：按我的回答自动安装对应版本（不覆盖其他 MCP）
- **情况 A（我提供了 YDDM API Key）**：
  1. 通过环境变量或标准输入安全保存密钥（绝不把密钥原文打印到聊天记录或日志中，权限 `0600` 存在 `~/.config/deep-researcher/.yddm_credentials.json`）：
     `printf '%s' "<我的Key>" | node "$D/scripts/setup.mjs" install --mode full --yddm-key-stdin --client auto`
  2. 执行零积分只读检查 `node "$D/skills/deep-researcher/scripts/local-research-mcp.mjs" --cli yddm_account_status '{}'`，仅向我汇报是否连通与当前剩余积分（绝不回显 Key 本身）。
- **情况 B（我提供不了 / 选择跳过 / 回复使用降级版）**：
  1. 直接执行纯公开免 Key 降级版安装（在客户端 MCP 启动参数中注入 `--no-yddm` 并写入 `~/.config/deep-researcher/config.json` `yddm_mode: "disabled"`）：
     `node "$D/scripts/setup.mjs" install --mode keyless --client auto`
  2. 额外阅读 `"$D/skills/deep-researcher/SKILL.keyless.md"`，确认后续若运行 Max 调研时严格走 `degraded-keyless-guide.md` 公开替代路线，并在报告中如实披露封闭平台覆盖限制。

### 第四步：只读协议握手验证并汇报结果
1. 检查当前生效客户端配置，拉起一次 stdio 子进程执行只读 JSON-RPC `initialize`、`notifications/initialized` 与 `tools/list` 校验，确认服务名 `deep-researcher-web-data` 响应正常（完整版 9 个工具，降级版 5 个公开工具），再执行 `node "$D/scripts/setup.mjs" status` 复核。
2. 向我汇报：安装 commit SHA、已启用模式（完整版 vs 纯公开免 Key 降级版）、已同步客户端（Antigravity / Codex / Claude Code / Cursor / OpenClaw）以及 `pdftotext` 就绪状态。然后停下来等待我的指令（注意：日常普通提问不会自动触发本技能，只有当我明确说出“深度研究 / deep research [max]”时才激活；如果日后拿到了 YDDM Key，只需运行 `printf '%s' "<Key>" | node "$D/scripts/setup.mjs" configure-yddm --key-stdin` 即可无损升级）。
```

---

## 二、极速纯降级版直装提示词（确定无需 YDDM、直接零交互装完）

如果你已经明确不准备使用 YDDM，只想在另一台设备上零交互、100% 免费免 Key 装好纯公开降级版，直接复制这段：

```text
请从 GitHub 为我一键安装纯公开免 Key 降级版 `deep-researcher`（100% 零 API Key、零费用，不配置也不询问 YDDM）：
1. 克隆 `https://github.com/Lvmonz/deep-researcher.git`（分支 `main`）到 `D="$HOME/.agents/skills/deep-researcher"`（若已存在则 `git -C "$D" pull --ff-only origin main`）。
2. 检查 Node.js >= 20.0.0 与 `pdftotext`，运行 `make -C "$D" check`（或 `node --test "$D"/tests/*.test.mjs`）验证通过。
3. 执行 `node "$D/scripts/setup.mjs" install --mode keyless --client auto`，自动为本机已安装的 Antigravity / Codex CLI / Claude Code / Cursor / OpenClaw 同步 Skill 与 `--no-yddm` 模式的 `deep-researcher_web-data` MCP（保留现有其他 MCP 与凭据不受影响）。
4. 运行 `node "$D/skills/deep-researcher/scripts/local-research-mcp.mjs" --no-yddm --cli research_env_status '{}'` 与 stdio `tools/list` 只读握手验证（确认仅加载 5 个零成本公开工具），阅读 `"$D/skills/deep-researcher/SKILL.keyless.md"` 与 `"$D/skills/deep-researcher/references/degraded-keyless-guide.md"`，完成后汇报安装路径、commit SHA 与已同步客户端即可。
```

---

## 三、后续更新与安全卸载提示词

关于与客户端 MCP 运维对齐的独立**首次安装**、**后续更新**与**安全卸载**操作块，请见：[docs/mcp-operations.md](./mcp-operations.md)。
