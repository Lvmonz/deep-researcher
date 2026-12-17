# Deep Researcher v2.2（跨端分级深度研究 Skill × 免 Key 公开引擎 × 可选 YDDM / 无 Key 自动降级）

[![CI](https://github.com/Lvmonz/deep-researcher/actions/workflows/ci.yml/badge.svg)](https://github.com/Lvmonz/deep-researcher/actions/workflows/ci.yml)

跨 AI Agent 客户端通用深度研究插件与本地 MCP 数据引擎（兼容 **Antigravity、Codex CLI、Claude Code、Cursor、OpenClaw**），基于 **Anthropic Deep Researcher** 五阶段调研规约构建：
- **零外部 npm 依赖**：仅需 Node.js `>= 20.0.0`（可选 `pdftotext` 解析 PDF 全文）。
- **默认普通版（100% 免 Key / 0 费用）**：宿主联网搜索 + 本地 `deep-researcher-web-data` MCP（`OpenAlex` / `arXiv` / `GitHub` / `Hacker News` / `Wikipedia` 并发检索、重定向解包、HTML/PDF 全文精读）。
- **Max 版双形态自适应**：
  - **完整版（Full Max，已提供 YDDM API Key）**：按需启用 `yddm_*` 穿透 **知乎、小红书、B站（含字幕）、抖音、微博、头条、公众号、Twitter/X、Reddit、YouTube、TikTok、1688、京东、淘宝、抖音电商、闲鱼** 16 大封闭生态与 350+ 垂直接口；
  - **纯公开免 Key 降级版（Keyless Degraded Max，未提供 YDDM API）**：自动隐藏/禁用付费 `yddm_*` 工具，保留多智能体并发拆解与 6–12 篇一手原文深读，并通过开放社区 + `site:` 公开索引 + 无门禁网页渲染替代，在 `Confidence & Gaps` 如实披露盲区。

---

## 一键安装提示词（直接复制给任意 AI Agent）

> 下方提示词会自动引导 Agent：**先克隆验证仓库 → 向你询问 YDDM API Key → 如果你提供不了，自动无缝安装「纯公开免 Key 降级版」**：

```text
请帮我从 GitHub 一键安装并配置最新版 `deep-researcher`（仓库：`https://github.com/Lvmonz/deep-researcher.git`，分支：`main`）。在配置时请先向我索取 YDDM API Key；如果我提供不了，请自动为我安装「纯公开免 Key 降级版」：

1. 检查本机 git、Node.js >= 20.0.0 与可选 pdftotext；将仓库克隆到 D="$HOME/.agents/skills/deep-researcher"（若已存在则 git pull --ff-only origin main），在 "$D" 运行 `make check` 确认单测全绿。
2. 阅读 `"$D/skills/deep-researcher/SKILL.md"`、"`$D/skills/deep-researcher/references/anthropic-methodology-and-rubric.md"` 与 `"$D/skills/deep-researcher/references/degraded-keyless-guide.md"`。
3. 暂停并向我询问：是否能提供 YDDM API Key（用于 Max 版穿透知乎/小红书/B站/Twitter/Reddit/1688 等封闭生态；日常普通版 0 消费）？
   - 若我提供了 Key：执行 `printf '%s' "<我的Key>" | node "$D/scripts/setup.mjs" install --mode full --yddm-key-stdin --client auto`（密钥 0600 存于 ~/.config/deep-researcher/.yddm_credentials.json，绝不打印原文），并运行 0 积分 `yddm_account_status` 验证连通；
   - 若我提供不了或跳过：自动执行 `node "$D/scripts/setup.mjs" install --mode keyless --client auto` 部署纯公开免 Key 降级版（隐藏 yddm_*，保留 5 个零成本公开工具），并同时阅读 `"$D/skills/deep-researcher/SKILL.keyless.md"`。
4. 对已接入客户端拉起一次独立 stdio MCP 只读握手（initialize + tools/list + research_env_status），验证 serverInfo.name 为 `deep-researcher-web-data` 且不覆盖我现有的其他 MCP。汇报安装模式、commit SHA 与已同步客户端后等待我提问（仅当我明确说出“深度研究 / deep research [max]”时才触发）。
```

> 更多专属提示词见：[一键安装与纯降级直装提示词](./docs/one-click-agent-install-prompt.md) ｜ MCP 独立运维三联块：[首次安装](./docs/mcp-operations.md#首次安装) · [后续更新](./docs/mcp-operations.md#后续更新) · [卸载](./docs/mcp-operations.md#卸载)

---

## 完整版 vs 纯公开免 Key 降级版对比

| 能力维度 | 普通版（默认） | 完整 Max 版（需 YDDM Key） | 纯公开免 Key 降级 Max（无需 Key） |
| :--- | :--- | :--- | :--- |
| **触发方式** | `深度研究 XXX` / `deep research XXX` | `深度研究 max XXX` / `deep research max XXX` | `深度研究 max XXX`（未配 Key 或 `--no-yddm` 时自动启用） |
| **API Key 与费用** | **0 Key / 0 费用** | YDDM 按次扣费积分（含硬门禁与预算封顶） | **0 Key / 0 费用** |
| **暴露 MCP 工具数** | 5 个公开工具（代码级禁止调 YDDM） | 5 个公开工具 + 4 个 YDDM 工具 | **仅暴露 5 个公开工具**（`yddm_*` 在 `tools/list` 隐藏） |
| **开放学术/开源/技术讨论** | OpenAlex / arXiv / GitHub / HN / Wikipedia | 全量开放库 + 多 Subagent 并发 | 全量开放库 + 多 Subagent 并发 |
| **封闭社媒与电商（小红书/B站字幕/1688等）** | 不调用 | `yddm_omni_search` + `yddm_content_drilldown` 直接穿透 | 改用 `site:` 公开索引、开源社区与无门禁网页，并在 `Confidence & Gaps` 如实披露盲区 |

---

## 本地快速安装、模式切换与校验

```sh
# 1. 运行环境与离线单测（无需任何 API Key）
make check

# 2A. 若无 YDDM Key：安装纯公开免 Key 降级版（自动识别本机 Antigravity / Codex / Claude / Cursor / OpenClaw）
node scripts/setup.mjs install --mode keyless --client auto

# 2B. 若有 YDDM Key：通过标准输入安全注入并安装完整版
printf '%s' "$YDDM_API_KEY" | node scripts/setup.mjs install --mode full --yddm-key-stdin --client auto

# 3. 随时热切换模式（无需重装）
node scripts/setup.mjs configure-yddm --disable   # 切为降级版（保留已有凭据文件）
node scripts/setup.mjs status                    # 查看当前运行模式与客户端状态
```

---

## 仓库导航

- **Skill 主规约**：[skills/deep-researcher/SKILL.md](./skills/deep-researcher/SKILL.md) · [纯公开降级版参考](./skills/deep-researcher/SKILL.keyless.md)
- **方法论与降级手册**：[anthropic-methodology-and-rubric.md](./skills/deep-researcher/references/anthropic-methodology-and-rubric.md) · [degraded-keyless-guide.md](./skills/deep-researcher/references/degraded-keyless-guide.md)
- **数据引擎与安装脚本**：[local-research-mcp.mjs](./skills/deep-researcher/scripts/local-research-mcp.mjs) · [yddm-max-tools.mjs](./skills/deep-researcher/scripts/yddm-max-tools.mjs) · [setup.mjs](./scripts/setup.mjs)
- **工程与运维文档**：[AGENTS.md](./AGENTS.md) · [资产盘点](./docs/inventory.md) · [系统架构](./docs/architecture.md) · [MCP 运维三联提示词](./docs/mcp-operations.md) · [一键安装提示词](./docs/one-click-agent-install-prompt.md) · [凭据清单](./SECRETS_INVENTORY.md) · [环境变量样例](./ops/env/example.env) · [部署与回滚](./ops/deploy/README.md)
- **外部数据源说明**：[免费公开数据源](./docs/vendors/open-databases.md) · [YDDM 云端点说明](./docs/vendors/yddm.md)
