# 系统架构与降级路由说明（`docs/architecture.md`）

## 1. 分层架构图

```mermaid
flowchart TD
    U["用户指令（显式触发：深度研究 / deep research [max]）"] --> G["触发与档位硬门禁（SKILL.md）"]
    G -->|"普通版（默认 · 0 成本）"| S["单主控直跑（3 子问题 · 公开库 · 2-4 篇全文）"]
    G -->|"Max 版（显式 max）"| E["research_env_status 检测 YDDM 状态"]
    E -->|"yddm_mode = enabled 且已配 Key"| FM["Full Max（3-5 并行子代理 · 公开库 + 按预算 YDDM）"]
    E -->|"yddm_mode = disabled 或未配 Key"| DM["纯公开降级版 Max（3-5 并行子代理 · 公开库 + site: 索引 + 浏览器兜底）"]

    subgraph MCP["本地零依赖数据引擎 (local-research-mcp.mjs)"]
        CORE["核心 5 工具（全模式可用 · 0 API Key）\nresearch_env_status / resolve_urls / open_source_search /\nbatch_open_search / read_urls_full"]
        YDDM["可选 YDDM 4 工具（--no-yddm 时自动隐藏）\nyddm_account_status / yddm_omni_search /\nyddm_content_drilldown / yddm_raw_endpoint"]
    end

    S --> CORE
    DM --> CORE
    FM --> CORE
    FM -->|"confirm_max_mode: true"| YDDM
```

## 2. 核心设计原则
1. **标准输入输出协议纯净性**：`local-research-mcp.mjs` 在 MCP 模式下支持 `Content-Length` 与换行分隔 JSON-RPC 2.0 双帧协议，`stdout` 仅输出协议报文，绝不混入调试日志。
2. **双层降级保险**：
   - **配置级隐藏（`--no-yddm` / `DEEPRESEARCH_DISABLE_YDDM=1` / `config.json` `yddm_mode="disabled"`）**：MCP `tools/list` 仅返回 5 个零成本公开工具，从根源消除 LLM 误触或无效试错。
   - **运行态兜底**：即使未传 `--no-yddm`，只要本机未配置 `YDDM_API_KEY` 或 `.yddm_credentials.json`，`research_env_status` 会明确返回 `yddm_mode: "unconfigured_fallback"` 与 `recommended_max_strategy: "keyless_degraded_open_web_only"`，引导 Skill 自动切入纯公开降级模式；同时 `confirm_max_mode !== true` 的硬锁始终优先执行。
3. **凭据与 Git 仓库物理隔离**：跨端安装助手 `scripts/setup.mjs` 将凭据写入仓库外的 `~/.config/deep-researcher/.yddm_credentials.json`（权限 `0600`），并兼容读取 `~/.gemini/config/plugins/deep-researcher/.yddm_credentials.json`，保证 Git 更新（`git pull`）与卸载均不影响用户凭据。
