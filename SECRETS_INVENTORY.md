# 凭据与敏感资产清单（SECRETS_INVENTORY）

> 本仓库遵循零明文入库原则：**所有真实凭据、API Key 与用户私有配置均不纳入 Git 跟踪**，仅在此记录其用途、合法存放路径与权限要求。

| 资产名称 | 用途说明 | 允许来源 / 存放位置 | 权限与忽略策略 | 缺失时的行为 |
| :--- | :--- | :--- | :--- | :--- |
| `YDDM_API_KEY` / `.yddm_credentials.json` | 仅用于 **Max 版** 调用 `https://api.yddm.com` 穿透 16 大封闭社媒/电商生态（按次计费积分） | 1. 环境变量 `YDDM_API_KEY`<br>2. `DEEPRESEARCH_CRED_FILE`<br>3. `~/.config/deep-researcher/.yddm_credentials.json`（推荐）<br>4. `~/.gemini/config/plugins/deep-researcher/.yddm_credentials.json`（兼容旧插件） | 文件权限须为 `0600`；`.gitignore` 已屏蔽 `.yddm_credentials.json`、`.yddm_*.json`、`.env*` | **自动降级**：普通版 100% 正常零成本运行；Max 版切换为「纯公开免 Key 降级模式」（禁用/跳过 `yddm_*`） |
| `~/.config/deep-researcher/config.json` | 记录用户选择的运行模式（`yddm_mode: "enabled" \| "disabled"`）与安装元数据 | 本机用户配置目录（仓库外） | 仅存非敏感偏好开关；卸载时默认保留 | 回退至默认 `auto` 检测逻辑 |
| 客户端本地 MCP 配置备份（`*.bak`） | `scripts/setup.mjs` 修改外部客户端 MCP 配置前的原配置快照 | 各客户端配置目录或 `~/.config/deep-researcher/backups/` | 不在仓库目录生成；保留其他第三方 MCP 凭据不被覆盖 | 首次安装若无旧条目则无备份 |

## 禁止入库红线
1. 禁止向仓库提交任何包含真实 `api_key`、`token`、`Cookie` 的 `.json`、`.env`、`.bak`、`.old` 文件或测试日志。
2. 禁止在 `SKILL.md`、MCP 工具参数默认值、CI 日志或报错回显中打印真实 `YDDM_API_KEY`。
3. 所有单元测试与 CI 仅使用本机 mock / 临时隔离目录，绝不读取宿主机真实 `.yddm_credentials.json` 或发起真实付费 YDDM 请求。
