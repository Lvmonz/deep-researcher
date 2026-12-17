# Anthropic Deep Researcher 方法论细则、三档位数据源路由与质量量表（v2.2）

本手册提炼自 Anthropic 官方 `anthropics/skills` 的 **Deep Researcher** 规约，并针对 **跨端宿主联网工具 + 本地零密钥 `web-data` MCP（公开层）+ 可选 YDDM 云端点（Full Max 封闭穿透层）/ 无 Key 自动降级** 进行了工程对齐。

---

## 1. 正交子问题拆解范式与数据源路由

- **普通版（Standard · 默认 · 0 费用）**：取最核心的 **前 3 个** 正交切面，仅用免 Key 公开数据源（严禁调用 `yddm_*` 与多子代理）。
- **Full Max 版（显式 `max` + 已配 YDDM Key）**：展开 **4–6 个** 正交切面，并在封闭社媒/一线口碑/供应链成本切面按预算启用 `yddm_omni_search` + `yddm_content_drilldown`。
- **降级版 Max（显式 `max` + 无 YDDM Key / `--no-yddm`）**：保留 **4–6 个** 正交切面与多研究员并行结构，第 ④–⑤ 切面自动改走开放社区与公开索引路径（详见 [degraded-keyless-guide.md](./degraded-keyless-guide.md)）。

| 课题类型 | 正交子问题切面（普通版取 ①–③，Max 版扩展 ①–⑤） | 公开免 Key 源（Standard & 降级 Max 共用） | Full Max 增量穿透源（YDDM · 按需精选） |
| :--- | :--- | :--- | :--- |
| **技术选型 / AI 与工程架构** | ① 核心架构机制与设计取舍；② 官方及独立基准测试；③ 许可协议与总体拥有成本；④（Max）核心开发者演进讨论与生产踩坑复盘；⑤（Max）深度架构拆解与技术演讲。 | 宿主联网 + `open_source_search`（`github`, `hackernews`, `arxiv`）+ `read_urls_full`；降级 Max 增补 `site:github.com/*/discussions`、`site:reddit.com` 公开索引 | `yddm_omni_search`（`twitter`、`reddit`、`zhihu`、`bilibili`）+ `yddm_content_drilldown`（`bilibili:subtitles`） |
| **行业 / 商业竞品 / 消费品调研** | ① 市场规模、增速与统计口径；② 头部玩家份额与官方定价；③ 监管政策与技术变量；④（Max）真实消费者评价与吐槽验证；⑤（Max）供应链成本与渠道价格带。 | 宿主联网（官网/财报 `domain` 定向）+ `resolve_urls` + `read_urls_full`（PDF 年报/白皮书）；降级 Max 增补公开电商/评测网页与证券研报摘要 | `yddm_omni_search`（`xiaohongshu`/`weibo`/`douyin`、`1688`/`jd`/`taobao`/`xianyu`）+ `yddm_content_drilldown`（`comments`） |
| **学术文献 / 量化与算法综述** | ① 问题形式化定义与基线演进；② SOTA 方法创新与假设前提；③ 标准数据集指标与算力对比；④（Max）复现失败边界与过拟合质疑；⑤（Max）学界与工业界一线分歧。 | `batch_open_search`（`openalex`, `arxiv`, `github`, `hackernews`）+ `read_urls_full`（arXiv 全文 HTML/PDF） | `yddm_omni_search`（`zhihu` 专栏、`reddit`、`twitter` 作者线程）+ `yddm_content_drilldown` |

---

## 2. 信源权威度三级阶梯

1. **Tier 1 · 权威一手信源（`tier_1_primary` — 核心数字、官方规格与机制的唯一合法支柱）**
   - 官方技术文档（`docs.*`、`developer.*`）、RFC/W3C/IETF 标准、开源项目主仓源码与官方 Release Notes；
   - 同行评审论文与 arXiv 预印本原文（`read_urls_full` 读取 HTML 全文或 `pdftotext` 解析 PDF）；
   - 政府/央行/监管机构（`.gov`、`sec.gov`、`hkexnews.hk`）正式公报、上市公司原始财报；
   - Full Max 下封闭平台中的官方认证主体一手公告（需核验账号真实归属）。
2. **Tier 2 · 高价值专业二手与一线实测经验信源（`tier_1_or_2_authoritative`）**
   - 一线工程博客、权威财经/科技媒体深度报道、Hacker News / GitHub Discussions 高赞开发者复盘；
   - Full Max 下 YDDM 获取的知乎硬核拆解、Reddit 从业者复盘、B站测评字幕、真实电商挂牌价与买家评论（须点明信源属性并与 Tier 1 参数交叉对照）。
3. **Tier 3 · 一般网页与无出处营销源（`tier_3_general_web` — 仅作线索跳板）**
   - SEO 内容农场、无出处的二次洗稿、明显软文与纯情绪水贴。

---

## 3. Max 版专用：并行研究员任务书模板（兼容 Full 与 Keyless 降级）

**注意：仅当用户显式要求 `max` 版深度研究时才允许派发多子代理！普通版严禁调用。**

主控派发并行子代理（Antigravity `invoke_subagent` / Codex `spawn_agent` / Claude `Agent`）时，应明确标注 YDDM 授权状态：

```text
你正在执行 Max 版深度研究的子课题取证任务：【子问题 ID 与具体问题】。
上下文与时间/主体边界：【shared_context】
本子课题 YDDM 授权状态：【无（纯公开免 Key 降级模式，严禁调用 yddm_*） / 已授权（confirm_max_mode=true，预算上限 max_points_budget=500 积分，限定平台：xxx）】

请独立完成取证闭环（控制在 2–3 轮工具调用内）：
1. 公开权威库检索：并行调用宿主联网搜索（配合权威 domain / site:）与 open_source_search（openalex/arxiv/github/hackernews），用 resolve_urls 解包真实链接，调用 read_urls_full（focus_keywords, max_chars_per_url=30000）精读 2–3 篇 Tier 1 原文/PDF。
2. 封闭生态取证或降级替代：
   - 若上方明确授予 YDDM 预算：通过 MCP deep-researcher_web-data 调用 yddm_omni_search（若子会话未加载 MCP，在技能目录运行 `node scripts/local-research-mcp.mjs --cli yddm_omni_search '<json>'`），必须传 confirm_max_mode=true 与 platform_queries；关键条目调 yddm_content_drilldown。
   - 若处于无 YDDM 降级模式：改用 open_source_search(hackernews/github) + 宿主联网 `site:` 定向公开索引 + read_urls_full，遇到登录/CAPTCHA 门禁直接记录盲区，严禁尝试绕过。

最终仅向主控返回高密度结构化证据包（≤ 1300 字）：
- 【核心事实、定量指标与实证口碑】：每条精确数据/反馈紧跟 [真实标题或作者](真实可点击URL)。
- 【原文关键引述】：1–3 句决定性一手原文短引述及出处。
- 【信源冲突与未解盲区】：官方宣称与实测分歧点，或因无封闭接口/门禁导致的缺口。
- 【YDDM 积分账单】：实际消耗 points_spent 与 remaining_balance（降级或未调用填 0）。
```

---

## 4. 标准报告输出骨架与质量审计量表

使用平实、严谨、高信息密度的中文撰写，杜绝“赋能、抓手、闭环生态、组合拳”等空洞套话：

```markdown
# [课题名称] 深度研究报告（Standard / Full Max / 纯公开降级版 Max）

> **调研日期**：YYYY-MM-DD ｜ **研究档位**：普通版 / Full Max / 纯公开降级版 Max ｜ **精读一手信源**：N 篇 ｜ **整体置信度**：高 / 中 / 分化
> （仅 Full Max 动用 YDDM 时填写）**云端点全域穿透消耗**：共消耗 XXX 积分（约 ¥X.XX，覆盖平台：...）｜ **剩余积分**：XXX,XXX

## 执行摘要（Executive Summary）
- **核心判断**：2–3 句话直接给出终局结论或选型拍板建议。
- **关键定量与实证证据**：3–4 条经一手原文交叉核实的核心指标（均附 `[信源标题](https://真实URL)`）。

## 一、[子问题 1 主题标题]
...

## 二、[子问题 2 横向定量与成本/口碑对比]
| 维度 / 指标 | 主体/方案 A | 主体/方案 B | 口径前提与一手出处 |
| :--- | :--- | :--- | :--- |
| ... | ... | ... | `[标题](https://真实URL)` |

## 三、[子问题 3（及 Max 版 4–6）一线踩坑、口碑与最新动态]
...

## 置信度评估、信源分歧与信息缺口（Confidence & Gaps）
### 1. 高置信度共识（High-Confidence Findings）
### 2. 信源分歧与口径辨析
### 3. 未解盲区与下一步验证路径（Open Gaps）
```

| 审计项 | 通过标准（Pass） | 失格反模式（Fail） |
| :--- | :--- | :--- |
| **触发与付费红线纪律** | 仅显式要求深度研究时启动；普通版 **0 次调用 `yddm_*`**；无 Key 时平稳切换降级模式；Full Max 透明披露积分消耗 | 普通问答误触发；普通版偷调 `yddm_*`；无 Key 时直接报错中止研究 |
| **一手核实与合规边界** | 公开文献经 `read_urls_full` 读原文；遇门禁守规停止并记录，不绕过认证或 CAPTCHA | 只抄搜索摘要，或尝试破解登录墙/反爬挑战 |
| **真实干净引文** | 正文非显而易见断言 100% 带 `[标题](真实可点击URL)` | 残留重定向长链、文末堆孤立链接或编造 URL |
| **认识论诚实** | 末尾 `Confidence & Gaps` 交代共识、分歧与盲区（含无 YDDM 封闭平台覆盖限制） | 强行抹平冲突数据，对封闭生态未覆盖内容下满口定论 |
