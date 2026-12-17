# 免费公开权威数据源说明（`docs/vendors/open-databases.md`）

普通版与纯公开免 Key 降级版仅依赖以下 100% 免费、免 API Key 的公开数据端点与本地解析能力：

| 数据源 / 能力 | 真实端点 | 认证要求 | 用途与提取限制 |
| :--- | :--- | :--- | :--- |
| **OpenAlex** | `https://api.openalex.org/works` | 免 Key（通过 `User-Agent` 礼貌标识） | 检索学术文献、DOI、发表年份、期刊/会议、被引数、倒排索引还原摘要及 OA PDF 链接 |
| **arXiv** | `https://export.arxiv.org/api/query`、`https://arxiv.org/html/*`、`https://arxiv.org/pdf/*` | 免 Key | 预印本检索；`read_urls_full` 自动将 `/abs/` 优先升级为官方 HTML 全文或 PDF 全文提取 |
| **GitHub Public API** | `https://api.github.com/search/repositories`、`https://api.github.com/repos/*`、`https://raw.githubusercontent.com/*` | 免 Key（受 GitHub 未认证匿名速率限制） | 检索开源仓库 Stars/语言/协议/最近推送，并直接拉取 README 与 `blob` 源文件正文 |
| **Hacker News Algolia** | `https://hn.algolia.com/api/v1/search` | 免 Key | 检索一线工程师真实技术讨论、点赞数与评论条数 |
| **Wikipedia** | `https://{en,zh}.wikipedia.org/w/api.php` | 免 Key | 中英文基础概念与实体背景核对（`tier_2_reference`） |
| **通用公网原文精读** | 用户/搜索返回的公开 HTTP(S) URL | 仅限公开可访问页 | 内置 SSRF 内网/回环地址拦截；遇 401/403/CAPTCHA 返回 `blocked_by_gate` 并停步，不尝试绕过 |
| **本地 PDF 提取（可选）** | 本机 `pdftotext`（Poppler） | 本地 CLI，离线执行 | 需本机自行安装 Poppler（macOS `brew install poppler` / Debian `apt install poppler-utils`）；最大下载 25 MB |
