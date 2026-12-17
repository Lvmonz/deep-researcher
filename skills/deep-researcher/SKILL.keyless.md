---
name: deep-researcher
description: >-
  【仅限显式点名触发 · 严禁自动触发 · 纯公开免 Key 降级版】100% 零 API Key、零外部费用的分级深度研究 Skill（Anthropic Deep Researcher 编排层 × 宿主联网 + 本地 web-data MCP 公开数据层）。仅当用户在指令中明确说出“深度研究”“深度调研”“deep research”或点名调用 deep-researcher 时激活；默认运行单会话普通版，显式要求 `max` 时启用纯公开多研究员降级版 Max（全流程不调用任何付费闭源接口）。
---

# Deep Researcher · 纯公开免 Key 降级版（Keyless Degraded Edition）

本版本专为**未配置或无法提供 YDDM API Key** 的用户打造：**100% 零 API Key、零外部积分/现金费用**，依然完整保留 Anthropic Deep Researcher 五阶段严谨研究编排、多开放权威库并发检索与 HTML/PDF 一手原文精读能力。

## 一、触发与档位门禁

1. **禁止自动触发**：仅当用户明确包含“深度研究”、“深度调研”、“deep research”或点名 `deep-researcher` 时运行；日常普通问答不触发。
2. **双档位架构（全程 0 付费）**：
   - **普通版（Standard · 默认）**：单主控会话直跑、固定 **3 个**核心正交子问题、1 轮并行搜索（3 次宿主联网 + 按需 `batch_open_search`）、`read_urls_full` 精读 **2–4 篇**一手原文，最多 1 次补洞。
   - **降级版 Max（仅显式说 `max` 时）**：拆解 **4–6 个**正交子问题、并行派发 **3–5 个**独立研究员子代理（宿主不支持并发时串行分面并在末尾说明）、2–3 轮交叉检索与 `read_urls_full` 精读 **6–12 篇**原文/PDF；社区口碑与工程踩坑切面优先通过 `open_source_search(sources=["hackernews","github"])` 与宿主搜索 `site:` 定向公开索引获取（严守不绕过登录/CAPTCHA/付费墙红线）。

## 二、工具与执行通道

- **MCP 服务**：调用 `deep-researcher_web-data` 提供的 5 个零成本公开工具（建议启动参数带 `--no-yddm` 或设置 `DEEPRESEARCH_DISABLE_YDDM=1`）：
  - `research_env_status` / `resolve_urls` / `open_source_search` / `batch_open_search` / `read_urls_full`
- **CLI 回退**（在 `skills/deep-researcher/` 目录执行）：
  ```sh
  node scripts/local-research-mcp.mjs --no-yddm --cli research_env_status '{}'
  node scripts/local-research-mcp.mjs --no-yddm --cli batch_open_search '{"sub_questions":[{"query":"vector database benchmark","sources":["openalex","arxiv","github","hackernews"]}],"limit_per_source":3}'
  ```

## 三、降级替代与认识论诚实要求

- **替代路径**：详见 [degraded-keyless-guide.md](./references/degraded-keyless-guide.md) 与 [anthropic-methodology-and-rubric.md](./references/anthropic-methodology-and-rubric.md)。
- **必须如实披露盲区**：若课题强依赖小红书/抖音/B站视频语音字幕/微信公众号全量文章/淘宝京东1688闲鱼真实挂牌与评论等需登录或强反爬封闭生态，严禁强行爬取或编造数据，必须在报告顶部标明 **`运行模式：纯公开免 Key 降级版`**，并在末尾 `## 置信度评估、信源分歧与信息缺口（Confidence & Gaps）` 中清晰写出封闭生态覆盖缺口及后续补齐建议（例如用户后续可配置 `YDDM_API_KEY` 解锁完整版）。
