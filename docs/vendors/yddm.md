# YDDM 云端点外部服务说明（`docs/vendors/yddm.md`）

## 1. 服务定位与可用性边界
- **服务主机**：`https://api.yddm.com`（文档索引：`https://docs.yddm.com/llms.txt`）。
- **定位**：仅在 **Full Max 版** 显式启用，用于穿透常规搜索引擎和免 Key 接口无法稳定访问的 16 大封闭生态与垂直长尾接口。
- **可降级性**：**非必需依赖**。用户未提供或无法取得 YDDM API Key 时，可通过 `--mode keyless` / `--no-yddm` 或自动降级机制完全停用本服务，普通版不受任何影响，Max 版自动运行纯公开免 Key 降级版。

## 2. 凭据配置与安全边界
- **支持来源**（按优先级）：
  1. 环境变量 `YDDM_API_KEY`
  2. 自定义文件环境变量 `DEEPRESEARCH_CRED_FILE`
  3. `~/.config/deep-researcher/.yddm_credentials.json`（推荐，`{"api_key":"..."}`，权限 `0600`）
  4. `~/.gemini/config/plugins/deep-researcher/.yddm_credentials.json`（向后兼容旧插件目录）
- **传输要求**：`yddm-max-tools.mjs` 使用独立 `node:https` 直连套接字绕过本地代理环境变量。
- **成本保护机制**：
  - 提示词层与代码层双重 `confirm_max_mode: true` 硬锁；
  - `yddm_omni_search` 单次 `max_points_budget` 封顶（默认 600 积分，上限 2000）；
  - 账户最低余额保护地板 `MIN_SAFE_BALANCE_POINTS = 2000`（预估扣费后低于 2000 积分即拒绝）；
  - `yddm_account_status`（`GET /users/me`）为 **0 积分**只读查询，以服务实时返回余额与单价为准；未接入真实账户时实际费用以服务方控制台实时定价为准。

## 3. 预估平台积分单价参考（以 `yddm_account_status` 与服务返回为准）
- **100 积分预估**：`zhihu`、`xiaohongshu`、`bilibili`、`weibo`、`toutiao`、`wechat_oa`、`twitter`、`reddit`、`youtube`、`tiktok`、`1688`、`jd`
- **150 积分预估**：`douyin`
- **300 积分预估**：`taobao`、`douyin_shop`
- **400 积分预估**：`xianyu`
- 注：单条错误码 `5040 / 5000 / -1` 等在源码中设计为主备线路零扣费自动切换；具体计费规则以 `api.yddm.com` 服务端为准。
