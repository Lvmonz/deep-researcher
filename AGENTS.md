# AGENTS.md — Deep Researcher 仓库开发与运维规约

## 1. 组件边界
- **Skill 编排层（纯文档规约）**：`skills/deep-researcher/SKILL.md`、`SKILL.keyless.md`、`references/`。负责触发门禁（仅显式触发）、普通版/Max 版/降级版路由、内联引文与 `Confidence & Gaps` 质量约束。
- **本地零密钥数据引擎 + 可选 YDDM 连接器**：`skills/deep-researcher/scripts/local-research-mcp.mjs` 与 `yddm-max-tools.mjs`。仅使用 Node.js 标准库（零 npm 外部依赖），同一脚本同时提供 stdio JSON-RPC 2.0 MCP Server 与 `--cli` 直调入口。
- **跨端安装与降级切换助手**：`scripts/setup.mjs`。支持 Antigravity 插件、Codex CLI、Claude Code、Cursor、OpenClaw 的幂等安装、YDDM/Keyless 模式切换与安全卸载。
- **Antigravity 插件元数据**：根目录 `plugin.json`、`mcp_config.json`、`assets/logo.svg`。

## 2. 开发与测试入口
- `make bootstrap`：校验 Node.js >= 20 与可选 `pdftotext` 环境，无外部依赖下载。
- `make test`：运行 `node --test tests/*.test.mjs`（全部基于本地 mock / 临时隔离目录，0 网络付费请求）。
- `make check`：运行单测 + `--cli research_env_status` + `mcp_config.json` / `plugin.json` JSON 校验 + 若本机安装 `agy` 则运行 `agy plugin validate --strict`。
- `make dev`：在前台启动 stdio MCP Server（仅用于人工管道调试；stdout 严格仅输出 JSON-RPC）。

## 3. 成本锁与数据安全红线
1. **绝对禁止提交真实凭据**：`.yddm_credentials.json`、`.env*`、客户端历史备份或测试日志不得包含真实 `YDDM_API_KEY`。
2. **禁止在测试/CI 中触发真实 YDDM 付费请求**：所有单测必须使用隔离临时目录与本地 mock 传输函数，且始终验证未传 `confirm_max_mode: true` 时的 `COST_GUARD_REFUSED` 拦截路径。
3. **禁止绕过外部站点门禁**：遇到 `blocked_by_gate`（登录墙、付费墙、CAPTCHA）必须停止并记录至 `Confidence & Gaps`。
4. **跨端兼容与非破坏原则**：修改客户端配置前必须先保留原有第三方 MCP 与凭据文件，卸载时严禁删除用户的 `.yddm_credentials.json` 或其他技能。
