# 纯公开免 Key 降级版策略指南（Keyless Degraded Mode）

当使用者**无法提供 YDDM API Key**，或环境以 `--no-yddm` / `DEEPRESEARCH_DISABLE_YDDM=1` 运行时，本插件自动进入**纯公开免 Key 降级模式**：
- **普通版（Standard）**：100% 无损运行，本来就完全不使用 YDDM。
- **Max 版（降级 Max）**：保留多智能体并发拆解、多轮交叉核验与 6–12 篇一手原文深读，并通过下表所示的合法公开替代策略覆盖原本由 YDDM 承担的切面。

---

## 一、封闭生态切面的合法公开替代矩阵

| 原 YDDM 覆盖场景 | 纯公开免 Key 降级替代方案 | 典型检索与工具组合 | 预期覆盖度与局限（须写入 `Confidence & Gaps`） |
| :--- | :--- | :--- | :--- |
| **Twitter / X 开发者动态** | 官方博客、GitHub Release/Commits、技术大会纪要、媒体引用原文 | 宿主联网 `site:blog.*` / `site:substack.com` + `open_source_search(github, hackernews)` | 官方决策与技术发布覆盖度高；非官方零散推文覆盖较低 |
| **Reddit / HN 实战排障** | Hacker News 原生 API + GitHub Issues/Discussions + 搜索引擎 `site:reddit.com` 公开索引 | `open_source_search(sources=["hackernews", "github"])` + 宿主联网 `site:reddit.com "<产品名>" benchmark OR issue` + `read_urls_full` | 英文工程/开源社区覆盖良好；需注意 Reddit 可能对直接抓取返回 `blocked_by_gate` |
| **知乎深度拆解** | 宿主联网 `site:zhuanlan.zhihu.com` / `site:zhihu.com` + 作者个人博客/公众号转载的公开镜像页（InfoQ/少数派/机器之心等） | 宿主联网定向检索 + `resolve_urls` + `read_urls_full` | 可获取搜索引擎已收录的高赞摘要与独立博客原文；知乎登录墙后的完整回答列表受限 |
| **小红书 / 抖音 / B站口碑与字幕** | B站公开 Web 页摘要、官方/媒体评测图文版、什么值得买/独立评测站公开文章 | 宿主联网 `site:bilibili.com` / `site:smzdm.com` + `read_urls_full` | **主要缺口**：无法获取 B站视频语音逐字稿与小红书/抖音评论区全量差评，必须如实披露 |
| **1688 / 淘宝 / 京东 / 闲鱼价格** | 品牌官网定价页、京东/亚马逊公开产品规格页、政府采购中标公告、供应链研报 PDF | 宿主联网 `domain` 定向官网定价页 + `read_urls_full`（PDF 招股书/行业成本拆解报告） | 官网标价与公开招股书 BOM 成本精确可靠；电商实时成交价、SKU 促销底价与闲鱼残值无法批量拉取 |

---

## 二、降级模式下严禁跨越的合规边界

1. **绝不绕过门禁**：若 `read_urls_full` 返回 `status: "blocked_by_gate"`（HTTP 401/403、Cloudflare Turnstile、登录墙或 CAPTCHA），严禁通过改写 Cookie、伪造认证头、第三方绕过接口或自动化过验证码获取内容；立即换用合法公开替代信源或记入 `Open Gaps`。
2. **谨慎使用浏览器渲染兜底**：仅当目标页面属于公开信息页且 `read_urls_full` 返回 `sparse_js_shell`（纯前端空壳、无反爬/登录拦截）时，方可用宿主浏览器工具读取渲染后的文本。
3. **随时可无损升级**：若后续取得 `YDDM_API_KEY`，只需在仓库目录运行以下命令即可无损解锁 Full Max（无需重装）：
   ```sh
   node scripts/setup.mjs configure-yddm --key-stdin
   ```
