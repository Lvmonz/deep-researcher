# 资产盘点与整合记录（`docs/inventory.md`）

本文档记录 `Lvmonz/deep-researcher` 仓库整理前后的本地资产来源、版本、运行必需性、纳管状态与未知事项。

## 1. 来源版本对照

| 本地来源路径 | 原用途与版本 | 本次整理处理方式 | 纳管状态 |
| :--- | :--- | :--- | :--- |
| `~/.gemini/config/plugins/deep-researcher/` | Antigravity 原生插件 v2.1.0（含 `plugin.json`、`mcp_config.json`、`assets/logo.svg`、`skills/deep-researcher/`） | 整合为主仓库基线并升级为 v2.2.0；去除 `mcp_config.json` 与文档中的本机绝对路径 `/Users/<user>/...` | 代码与文档已纳管；真实凭据不入库 |
| `~/.codex/skills/deep-researcher/` | 从 Antigravity 2.1.0 提取的 Codex CLI 适配版（`SKILL.md`、`USAGE.md`、`references/antigravity-original.md`；脚本与插件版字节一致） | 将 Codex 宿主兼容表述（`spawn_agent` / CLI 调用 / 不依赖特定宿主路径）融合进统一 `skills/deep-researcher/SKILL.md` 与 `references/anthropic-methodology-and-rubric.md` | 已融合并统一维护 |
| `~/.gemini/config/plugins/deep-researcher/.yddm_credentials.json` | 本机 YDDM 云端点 API Key（权限 `0600`） | **绝不复制或纳入 Git**；保留在宿主机本地，`yddm-max-tools.mjs` 兼容读取此路径与 `~/.config/deep-researcher/.yddm_credentials.json` | 明确排除（`.gitignore` + `SECRETS_INVENTORY.md`） |

## 2. 仓库文件盘点

| 路径 | 用途 | 运行必需性 | 说明 |
| :--- | :--- | :--- | :--- |
| `plugin.json` / `mcp_config.json` / `assets/logo.svg` | Antigravity 插件清单、默认 MCP 入口与图标 | 插件模式必需 | 仓库内 `mcp_config.json` 使用便携相对路径；`scripts/setup.mjs` 在本机插件目录生成带绝对 `node` 路径的配置避免脏树 |
| `skills/deep-researcher/SKILL.md` | 统一跨端 Skill 规约（Standard / Full Max / 降级 Max） | 全部客户端必需 | 支持宿主联网 + MCP + CLI 降级调用 |
| `skills/deep-researcher/SKILL.keyless.md` | 纯公开免 Key 降级版独立 Skill 参考文本 | 降级模式可选 | 完全不含 YDDM 调用说明，适合无 Key 环境直接对照或替换 |
| `skills/deep-researcher/references/anthropic-methodology-and-rubric.md` | 正交拆解范式、信源分级、Subagent 模板、输出骨架与量表 | 核心参考必需 | 已消除 `/opt/homebrew/bin/node` 硬编码 |
| `skills/deep-researcher/references/degraded-keyless-guide.md` | 无 YDDM Key 时的纯公开替代检索策略与盲区披露规范 | 降级模式必需 | 指导降级版 Max 替代封闭生态检索 |
| `skills/deep-researcher/scripts/local-research-mcp.mjs` | 本地 stdio MCP Server & CLI（5 个免 Key 工具 + 可选加载 YDDM 工具） | MCP/CLI 必需 | 支持 `--no-yddm` / `DEEPRESEARCH_DISABLE_YDDM=1` |
| `skills/deep-researcher/scripts/yddm-max-tools.mjs` | YDDM Max 专属引擎（`confirm_max_mode` 硬锁 + 主备容灾 + 降级提示） | 仅 Full Max 调用 | 无 Key 时不阻断核心 5 工具与降级模式 |
| `scripts/setup.mjs` | 跨端安装 / YDDM 与降级切换 / 状态自检 / 安全卸载工具 | 安装运维必需 | 零外部 npm 依赖，支持临时隔离目录测试 |
| `tests/*.test.mjs` | 协议握手、成本门禁、降级隐藏、SSRF/HTML 解析与安装卸载单测 | CI/开发验证必需 | 使用本地 mock 与临时目录，0 外部付费调用 |

## 3. 外部依赖与运行环境
- **必需运行时**：Node.js `>= 20.0.0`（原生 `fetch`、`node:test`、`node:https`、`AbortSignal.timeout`，零 `npm install` 依赖）。
- **可选增强工具**：`pdftotext`（Poppler 工具集，用于 `read_urls_full` 解析 `.pdf` 论文/年报全文；缺失时 `research_env_status` 标为 `false`，HTML/arXiv HTML/GitHub/开放库功能仍完全可用）。
- **外部开放网络接口（免 Key）**：`api.openalex.org`、`export.arxiv.org`、`api.github.com`、`hn.algolia.com`、`*.wikipedia.org`。
- **可选付费外部接口（仅 Full Max）**：`api.yddm.com`（计费和账号实时余额由远端 `/users/me` 动态返回；未核实账户状态时写未知）。
