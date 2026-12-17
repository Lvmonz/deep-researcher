# Deep Researcher 本地 MCP 运维指南与独立提示词（`docs/mcp-operations.md`）

本文档提供**首次安装**、**后续更新**与**安全卸载**三份可独立复制给 AI Agent 的运维提示词。

- **产品身份**：`deep-researcher`（MCP 服务名：`deep-researcher-web-data`，版本号：`2.2.0`）
- **可信源码来源**：`https://github.com/Lvmonz/deep-researcher.git`（分支：`main`）
- **支持平台与运行时**：macOS / Linux / Windows，需 Node.js `>= 20.0.0`（零 npm 外部依赖）；可选安装 `pdftotext`（Poppler）以开启本地 PDF 全文解析。
- **连接协议**：标准 `stdio` JSON-RPC 2.0（支持 `Content-Length` 与换行分隔双帧模式；`stdout` 严格仅输出协议报文）。
- **支持客户端与独有配置键**（彼此独立，绝不相互覆盖）：
  - **Antigravity**：插件目录 `~/.gemini/config/plugins/deep-researcher/`，`mcp_config.json` 独有键 `web-data`（Skill 与插件包随目录发现）
  - **Codex CLI**：通过 `codex mcp add` 注册独有键 `deep-researcher_web-data`，Skill 软链 `~/.codex/skills/deep-researcher`
  - **Claude Code**：通过 `claude mcp add --scope user` 注册独有键 `deep-researcher_web-data`，Skill 软链 `~/.claude/skills/deep-researcher`
  - **Cursor**：`~/.cursor/mcp.json` 中 `mcpServers` 独有键 `deep-researcher_web-data`
- **所有权与数据边界**：`~/.config/deep-researcher/.yddm_credentials.json` 与 `~/.gemini/config/plugins/deep-researcher/.yddm_credentials.json` 为用户私有凭据，卸载默认保留；其他 MCP 服务与研究报告均保留不动。

---

## 首次安装

```text
请为我安装 deep-researcher（MCP 服务名 deep-researcher-web-data），目标客户端为本机已安装的【请按本机实际环境选择：Antigravity / Codex CLI / Claude Code / Cursor / auto 自动检测】。
产品来源：https://github.com/Lvmonz/deep-researcher.git（分支：main，安装后记录实际 commit SHA）。
连接方式：本地 stdio 进程，启动命令为本机 Node.js（>= 20.0.0）绝对路径，参数为 <安装目录>/skills/deep-researcher/scripts/local-research-mcp.mjs（纯公开降级版附加 --no-yddm）。
必要输入：可选的 YDDM API Key（https://api.yddm.com）；若我无法提供或选择跳过，则直接安装纯公开免 Key 降级版，无需强制提供任何密钥。

请严格按以下步骤执行：
1. 环境与已有安装检查：核对当前 OS/架构、Git、Node.js >= 20、可选 pdftotext 以及目标客户端配置目录是否已存在 deep-researcher、web-data 或 deep-researcher_web-data。若发现非本仓库来源的同名配置或未提交本地修改，立即停止并报告，不覆盖用户原有配置。
2. 先询问我是否能提供 YDDM API Key：
   - 简要告知我：提供 YDDM Key 可解锁 Max 版对知乎/小红书/B站/抖音/Twitter/Reddit/1688/淘宝/京东等 16 大封闭生态的穿透（按次消耗积分）；若提供不了，将安装 100% 免费免 Key 的纯公开降级版（完整保留 OpenAlex/arXiv/GitHub/HN/Wikipedia 与 HTML/PDF 原文精读）。
   - 若我提供了 Key：通过标准输入安全传给安装脚本（不要把 Key 写入命令行参数、源码或日志），以模式 full 安装；若我提供不了或拒绝：直接以模式 keyless 安装降级版。
3. 克隆与安装：令 D="$HOME/.agents/skills/deep-researcher"。若不存在则执行 `git clone --branch main https://github.com/Lvmonz/deep-researcher.git "$D"`。在 "$D" 运行 `make check` 验证全套离线单测通过，再执行：
   - 完整版：`printf '%s' "$YDDM_API_KEY" | node "$D/scripts/setup.mjs" install --mode full --yddm-key-stdin --client auto`
   - 降级版：`node "$D/scripts/setup.mjs" install --mode keyless --client auto`
   只新增或更新 deep-researcher 相关软链与独有 MCP 配置键，配置前保存已有客户端配置备份，严禁改写其他 MCP 服务。
4. 只读协议与工具发现验证：读取已写入客户端配置中的真实 command 与 args，直接拉起一次独立 stdio 子进程，按行发送 JSON-RPC `initialize`、`notifications/initialized` 与 `tools/list`，核对返回 `serverInfo.name === "deep-researcher-web-data"`；完整版应包含 9 个工具，降级版应仅包含 5 个免 Key 公开工具（不暴露 `yddm_*`）。随后调用只读 `research_env_status` 确认运行模式正常；严禁调用 `yddm_omni_search` 等任何付费工具做测试，也不要盲目重启正在运行的宿主。
5. 失败处理与交付报告：若任意一步失败，仅回退本次新增的客户端配置键与链接并保留诊断日志与既有用户凭据/数据。完成后向我报告安装版本号/commit SHA、安装模式（完整版 vs 纯公开降级版）、已配置客户端路径、握手验证结果及卸载入口，绝不输出任何 API Key 原文。
```

---

## 后续更新

```text
请更新本机的 deep-researcher（MCP 服务名 deep-researcher-web-data），目标范围覆盖本机已接入的 Antigravity / Codex CLI / Claude Code / Cursor 客户端。
可信来源：https://github.com/Lvmonz/deep-researcher.git；目标版本：origin/main 最新提交（以 git fetch origin main 解析的 FETCH_HEAD 完整 SHA 为准）。
连接方式及鉴权来源：本地 stdio；沿用用户已有 YDDM 凭据（~/.config/deep-researcher/.yddm_credentials.json 或 ~/.gemini/config/plugins/deep-researcher/.yddm_credentials.json 或 YDDM_API_KEY）及 ~/.config/deep-researcher/config.json 中的模式偏好，无需重新输入密钥。

请严格按以下步骤执行：
1. 状态盘点与备份：令 D="$HOME/.agents/skills/deep-researcher"。核对 origin 地址与工作区是否干净；若存在未提交改动先报告并停止。记录 `OLD_SHA=$(git -C "$D" rev-parse HEAD)` 与 `node "$D/scripts/setup.mjs" status` 输出的模式（full vs keyless），私下保留客户端配置备份，保护既有 YDDM 凭据文件与历史研究输出不被覆盖。
2. 拉取并离线校验：执行 `git -C "$D" fetch origin main` 与 `TARGET_SHA=$(git -C "$D" rev-parse FETCH_HEAD)`；若 `OLD_SHA` 与 `TARGET_SHA` 一致则仅做复验。不同时执行 `git -C "$D" merge --ff-only "$TARGET_SHA"`，并在 "$D" 运行 `make check` 验证所有单测与清单校验通过。
3. 保持既有模式同步客户端：不覆盖用户已有其他 MCP 配置，按既有模式重新运行 `node "$D/scripts/setup.mjs" install --mode <原模式> --client auto`（或直接使用原绝对路径若配置已一致），确保各客户端软链与启动参数与最新版本对齐。
4. 只读复验：用真实配置命令拉起独立 stdio 子进程，依次发送 JSON-RPC `initialize`、`notifications/initialized` 与 `tools/list`，确认 `serverInfo.name === "deep-researcher-web-data"` 且工具集合与当前模式（完整版 9 个 / 降级版 5 个）一致，再调用 `--cli research_env_status '{}'` 确认就绪。不调用任何付费 YDDM 写入/查询工具。
5. 失败回退：若 `make check`、配置同步或 stdio 握手失败，确认无并发改动后执行 `git -C "$D" checkout "$OLD_SHA"` 并重新执行 `node "$D/scripts/setup.mjs" install --mode <原模式> --client auto` 恢复旧版本与原配置。最终报告更新前后 commit SHA、当前模式、各客户端同步结果、验证结果及回滚锚点，不输出密钥。
```

---

## 卸载

```text
请安全卸载本机的 deep-researcher 技能及其独有的 MCP 配置（Antigravity 插件键 web-data；Codex / Claude Code / Cursor 键 deep-researcher_web-data）。
安装来源与独有键：仓库目录 ~/.agents/skills/deep-researcher，技能软链 ~/.codex/skills/deep-researcher、~/.claude/skills/deep-researcher、~/.openclaw/skills/deep-researcher，Antigravity 插件目录 ~/.gemini/config/plugins/deep-researcher/，以及各客户端下仅指向 local-research-mcp.mjs 的 MCP 配置项。
必要输入：无（默认保留所有用户凭据文件、配置备份与已生成的研究报告）。

请严格按以下步骤执行：
1. 先盘点归属与保留清单：运行 `node "$HOME/.agents/skills/deep-researcher/scripts/setup.mjs" uninstall --dry-run --client auto`，核对拟移除的技能软链与 MCP 配置项确实归属本仓库（检查其目标路径包含 local-research-mcp.mjs 或指向 ~/.agents/skills/deep-researcher）。若发现客户端键名指向其他未知程序，保留该键并向我说明。若已不存在且可正常读取列表，报告已卸载。
2. 执行隔离卸载（保留用户数据与凭据）：运行 `node "$HOME/.agents/skills/deep-researcher/scripts/setup.mjs" uninstall --client auto`。确认该过程仅移除本产品拥有的软链、插件静态文件和独有 MCP 键，**严禁**删除用户个人目录、**严禁**删除其他第三方 MCP 服务、**严禁**删除 `~/.config/deep-researcher/.yddm_credentials.json` 或 `~/.gemini/config/plugins/deep-researcher/.yddm_credentials.json`、**严禁**删除我已生成的深度研究报告文件（除非我另外明确要求彻底清理仓库目录 `~/.agents/skills/deep-researcher` 与凭据）。
3. 卸载后验证：检查目标客户端 MCP 列表与技能目录，确认 `deep-researcher_web-data` / `web-data` 已移除、不再触发自启动，且其他 MCP 与用户凭据文件完好保留。若卸载校验异常，按 `~/.config/deep-researcher/backups/` 中的备份恢复并说明原因。
4. 交付报告：列出实际移除的条目、完整保留的数据/凭据路径、各客户端校验结果及后续若需彻底移除本地克隆目录的手工路径，绝不输出任何凭据原文。
```
