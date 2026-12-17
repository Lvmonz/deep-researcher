/**
 * YDDM (云端点 https://api.yddm.com) — Max-Mode-Only Paid Omni-Platform Deep Search Engine
 *
 * HARD COST & TRIGGER INVARIANTS:
 * 1. Paid YDDM tools (`yddm_omni_search`, `yddm_content_drilldown`, `yddm_raw_endpoint`) are
 *    STRICTLY restricted to Deep Research MAX Mode (`confirm_max_mode: true` required).
 *    Standard Mode and normal Q&A calls are rejected before any network call or credit spend.
 * 2. Supports explicit Keyless Degraded Mode (`--no-yddm`, `DEEPRESEARCH_DISABLE_YDDM=1`,
 *    `DEEPRESEARCH_YDDM_MODE=disabled`, or `~/.config/deep-researcher/config.json`) as well as
 *    automatic graceful degradation when no YDDM API key is configured.
 * 3. Uses direct `node:https` sockets (`agent: new https.Agent({ keepAlive: true })`) to bypass
 *    any local HTTP_PROXY / system proxy, honoring YDDM's direct-IP requirement.
 * 4. Automatically fails over to backup platform routes on zero-cost busy codes (5040 / 5000 / -1)
 *    and distills multi-hundred-KB raw platform JSON payloads into compact, citation-ready cards.
 */

import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const YDDM_API_HOST = 'api.yddm.com';
const YDDM_BASE_URL = `https://${YDDM_API_HOST}`;
const MIN_SAFE_BALANCE_POINTS = 2000;

const DIRECT_HTTPS_AGENT = new https.Agent({
  keepAlive: true,
  maxSockets: 8,
  timeout: 35_000,
});

export const PLATFORM_META = {
  zhihu: { label: '知乎 (Zhihu)', est_points: 100, category: 'cn_knowledge' },
  xiaohongshu: { label: '小红书 (Xiaohongshu)', est_points: 100, category: 'cn_social' },
  bilibili: { label: '哔哩哔哩 (Bilibili)', est_points: 100, category: 'cn_video' },
  weibo: { label: '微博 (Weibo)', est_points: 100, category: 'cn_social' },
  douyin: { label: '抖音 (Douyin)', est_points: 150, category: 'cn_video' },
  toutiao: { label: '今日头条 (Toutiao)', est_points: 100, category: 'cn_news' },
  wechat_oa: { label: '微信公众号主体 (WeChat OA)', est_points: 100, category: 'cn_knowledge' },
  twitter: { label: 'Twitter / X', est_points: 100, category: 'global_social' },
  reddit: { label: 'Reddit', est_points: 100, category: 'global_community' },
  youtube: { label: 'YouTube', est_points: 100, category: 'global_video' },
  tiktok: { label: 'TikTok', est_points: 100, category: 'global_video' },
  '1688': { label: '阿里1688源头批发', est_points: 100, category: 'ecommerce_supply_chain' },
  jd: { label: '京东 (JD)', est_points: 100, category: 'ecommerce_retail' },
  taobao: { label: '淘宝 (Taobao)', est_points: 300, category: 'ecommerce_retail' },
  douyin_shop: { label: '抖音电商 (Douyin Shop)', est_points: 300, category: 'ecommerce_retail' },
  xianyu: { label: '闲鱼二手流通 (Xianyu)', est_points: 400, category: 'ecommerce_secondhand' },
};

// ---------------------------------------------------------------------------
// 1. Credential Loader, Degraded Mode Resolution & Direct Non-Proxy Client
// ---------------------------------------------------------------------------

function resolveHomeDir(env = process.env) {
  return env.HOME || env.USERPROFILE || os.homedir() || '';
}

export function getDefaultCredentialPaths(env = process.env) {
  const home = resolveHomeDir(env);
  const paths = [];
  if (env.DEEPRESEARCH_CRED_FILE) {
    paths.push(path.resolve(env.DEEPRESEARCH_CRED_FILE));
  }
  if (home) {
    const configDir = env.DEEPRESEARCH_CONFIG_DIR
      ? path.resolve(env.DEEPRESEARCH_CONFIG_DIR)
      : path.join(home, '.config', 'deep-researcher');
    const geminiDir = env.GEMINI_CONFIG_DIR
      ? path.resolve(env.GEMINI_CONFIG_DIR)
      : path.join(home, '.gemini', 'config');
    paths.push(path.join(configDir, '.yddm_credentials.json'));
    paths.push(path.join(geminiDir, 'plugins', 'deep-researcher', '.yddm_credentials.json'));
  }
  paths.push(path.resolve(__dirname, '../../../.yddm_credentials.json'));
  return [...new Set(paths)];
}

export function getUserConfigPath(env = process.env) {
  if (env.DEEPRESEARCH_CONFIG_FILE) {
    return path.resolve(env.DEEPRESEARCH_CONFIG_FILE);
  }
  const home = resolveHomeDir(env);
  const configDir = env.DEEPRESEARCH_CONFIG_DIR
    ? path.resolve(env.DEEPRESEARCH_CONFIG_DIR)
    : path.join(home, '.config', 'deep-researcher');
  return path.join(configDir, 'config.json');
}

export function loadYddmCredentialInfo(env = process.env) {
  const envKey = String(env.YDDM_API_KEY || '').trim();
  if (envKey) {
    return { configured: true, source: 'env:YDDM_API_KEY', apiKey: envKey };
  }
  for (const p of getDefaultCredentialPaths(env)) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        const k = String(parsed?.api_key || '').trim();
        if (k) {
          return { configured: true, source: p, apiKey: k };
        }
      }
    } catch {
      // Try next candidate path
    }
  }
  return { configured: false, source: null, apiKey: null };
}

function isTruthyFlag(val) {
  return /^(1|true|yes|on)$/i.test(String(val || '').trim());
}

export function resolveYddmRuntimeConfig(argv = process.argv, env = process.env) {
  const credInfo = loadYddmCredentialInfo(env);
  const configPath = getUserConfigPath(env);
  let fileMode = null;
  try {
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (typeof parsed?.yddm_mode === 'string') {
        fileMode = parsed.yddm_mode.trim().toLowerCase();
      }
    }
  } catch {
    // Ignore malformed user config
  }

  const envMode = String(env.DEEPRESEARCH_YDDM_MODE || '').trim().toLowerCase();

  if (Array.isArray(argv) && argv.includes('--no-yddm')) {
    return { yddmDisabled: true, reason: 'cli:--no-yddm', credInfo, configPath };
  }
  if (isTruthyFlag(env.DEEPRESEARCH_DISABLE_YDDM)) {
    return { yddmDisabled: true, reason: 'env:DEEPRESEARCH_DISABLE_YDDM', credInfo, configPath };
  }
  if (envMode === 'disabled' || envMode === 'off' || envMode === 'keyless') {
    return { yddmDisabled: true, reason: `env:DEEPRESEARCH_YDDM_MODE=${envMode}`, credInfo, configPath };
  }
  if (envMode === 'enabled') {
    return { yddmDisabled: false, reason: 'env:DEEPRESEARCH_YDDM_MODE=enabled', credInfo, configPath };
  }
  if (fileMode === 'disabled' || fileMode === 'keyless' || fileMode === 'off') {
    return { yddmDisabled: true, reason: `config:${configPath}`, credInfo, configPath };
  }
  return { yddmDisabled: false, reason: 'auto', credInfo, configPath };
}

export function assertMaxModeAuthorized(args) {
  if (args?.confirm_max_mode !== true) {
    throw new Error(
      'COST_GUARD_REFUSED: YDDM tools spend paid account credits and are STRICTLY restricted to Deep Research MAX Mode. ' +
        'Do NOT call YDDM tools in Standard Mode or normal Q&A. In explicit Max Mode, pass "confirm_max_mode": true.'
    );
  }
}

function assertYddmReadyOrThrowDegraded(runtimeCfg) {
  if (runtimeCfg.yddmDisabled) {
    throw new Error(
      `YDDM_DISABLED_DEGRADED: YDDM is disabled (${runtimeCfg.reason}). ` +
        'Run in Keyless Degraded Mode using open_source_search, batch_open_search, host web search (with site: filters), read_urls_full, and public browser rendering, and disclose closed-platform coverage gaps in Confidence & Gaps.'
    );
  }
  if (!runtimeCfg.credInfo.configured || !runtimeCfg.credInfo.apiKey) {
    throw new Error(
      'YDDM_UNCONFIGURED_DEGRADED: No YDDM API key is configured. ' +
        'Fall back to Keyless Degraded Mode (open_source_search + host web search with site: filters + read_urls_full + public browser rendering) and note closed-platform limits in Confidence & Gaps, or configure YDDM_API_KEY / ~/.config/deep-researcher/.yddm_credentials.json.'
    );
  }
  return runtimeCfg.credInfo;
}

function stripHtmlTags(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/::dqa:quote:\{[\s\S]*?\}::/g, '')
    .replace(/\u200b/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function truncateClean(str, maxLen = 700) {
  const clean = stripHtmlTags(str);
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen)}…`;
}

function formatEpochSeconds(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  const ms = n > 1e12 ? n : n * 1000;
  try {
    return new Date(ms).toISOString().slice(0, 10);
  } catch {
    return null;
  }
}

function requestYddmOnce({ method, apiPath, apiKey, body, timeoutMs = 32_000 }) {
  return new Promise((resolve, reject) => {
    const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
    const payloadBuf =
      method === 'POST' && body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null;

    const headers = {
      'X-API-Key': apiKey,
      Accept: 'application/json',
      'User-Agent': 'LocalDeepResearcherMCP/2.2 (DirectSocket)',
    };
    if (payloadBuf) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = payloadBuf.length;
    }

    let requestSent = false;
    const req = https.request(
      {
        hostname: YDDM_API_HOST,
        port: 443,
        path: cleanPath,
        method,
        headers,
        agent: DIRECT_HTTPS_AGENT,
      },
      (res) => {
        requestSent = true;
        const chunks = [];
        let total = 0;
        const maxBytes = 8 * 1024 * 1024;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total <= maxBytes) chunks.push(chunk);
        });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            const json = JSON.parse(text);
            resolve({ httpStatus: res.statusCode || 200, json });
          } catch {
            reject(new Error(`Non-JSON response from YDDM (${res.statusCode}): ${text.slice(0, 240)}`));
          }
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      const err = new Error(`YDDM request timed out after ${timeoutMs}ms (${method} ${cleanPath})`);
      err.beforeResponse = !requestSent;
      req.destroy(err);
    });

    req.on('error', (err) => {
      err.beforeResponse = !requestSent;
      reject(err);
    });

    if (payloadBuf) req.write(payloadBuf);
    req.end();
  });
}

async function callYddmDirect({ method = 'POST', apiPath, apiKey, body, timeoutMs = 32_000 }) {
  try {
    return await requestYddmOnce({ method, apiPath, apiKey, body, timeoutMs });
  } catch (err) {
    // Only retry once on socket connect failure before response (avoid duplicate billing)
    if (err?.beforeResponse && /ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|connect/i.test(String(err?.message || ''))) {
      return await requestYddmOnce({ method, apiPath, apiKey, body, timeoutMs });
    }
    throw err;
  }
}

async function checkAccountBalance(apiKey, transport = callYddmDirect) {
  const { json } = await transport({
    method: 'GET',
    apiPath: '/users/me',
    apiKey,
    timeoutMs: 12_000,
  });
  if (json?.code !== 0) {
    throw new Error(`YDDM auth/account check failed (code=${json?.code}): ${json?.msg || 'unknown error'}`);
  }
  return {
    user_id: json.data?.id ?? null,
    balance_points: Number(json.data?.balance_cents ?? 0),
    balance_rmb_yuan: Number(((Number(json.data?.balance_cents ?? 0)) / 1000).toFixed(3)),
    balance_below_10pct: Boolean(json.data?.balance_below_10pct),
  };
}

// ---------------------------------------------------------------------------
// 2. Per-Platform Search Adapters & High-Signal Distillers
// ---------------------------------------------------------------------------

export function parseZhihuSearch(data, limit, maxExcerptChars) {
  const list = Array.isArray(data?.data) ? data.data : [];
  const items = [];
  for (const entry of list) {
    if (items.length >= limit) break;
    const obj = entry?.object || entry;
    if (!obj || obj.type === 'ai_zhida' || entry?.type === 'ai_zhida') continue;
    const objType = obj.type || '';
    const id = obj.id ? String(obj.id) : '';
    const qId = obj.question?.id ? String(obj.question.id) : '';
    let url = '';
    if (objType === 'answer' && qId && id) {
      url = `https://www.zhihu.com/question/${qId}/answer/${id}`;
    } else if (objType === 'article' && id) {
      url = `https://zhuanlan.zhihu.com/p/${id}`;
    } else if (objType === 'question' && id) {
      url = `https://www.zhihu.com/question/${id}`;
    } else if (typeof obj.url === 'string') {
      url = obj.url
        .replace('https://api.zhihu.com/articles/', 'https://zhuanlan.zhihu.com/p/')
        .replace('https://api.zhihu.com/questions/', 'https://www.zhihu.com/question/');
    }
    const title = stripHtmlTags(obj.title || obj.question?.name || obj.name || '');
    const bodyText = obj.content || obj.excerpt || obj.description || '';
    if (!title && !bodyText) continue;
    items.push({
      platform: 'zhihu',
      item_type: objType || 'post',
      item_id: id || null,
      question_id: qId || null,
      title: title || truncateClean(bodyText, 80),
      url: url || null,
      author: obj.author?.name ? stripHtmlTags(obj.author.name) : null,
      author_headline: obj.author?.headline ? stripHtmlTags(obj.author.headline) : null,
      published_date: formatEpochSeconds(obj.updated_time || obj.created_time),
      metrics: {
        upvotes: obj.voteup_count ?? null,
        comments: obj.comment_count ?? null,
        favorites: obj.favorites_count ?? obj.zfav_count ?? null,
      },
      excerpt: truncateClean(bodyText, maxExcerptChars),
    });
  }
  return { items };
}

export function parseXiaohongshuSearch(data, limit, maxExcerptChars) {
  const aiSummaryElements = data?.onebox?.search_agent?.elements;
  let platformAiOverview = null;
  if (Array.isArray(aiSummaryElements)) {
    const mdParts = aiSummaryElements
      .filter((e) => e?.element_type === 'markdown' && e?.markdown?.text)
      .map((e) => truncateClean(e.markdown.text, 600));
    if (mdParts.length > 0) platformAiOverview = mdParts.join('\n');
  }

  const rawItems = Array.isArray(data?.items)
    ? data.items
    : Array.isArray(data?.notes)
      ? data.notes
      : Array.isArray(data?.data?.items)
        ? data.data.items
        : [];

  const items = [];
  for (const entry of rawItems) {
    if (items.length >= limit) break;
    const note = entry?.note || entry?.note_card || entry;
    const id = note?.id || note?.note_id || entry?.id;
    if (!id || typeof id !== 'string') continue;
    const title = stripHtmlTags(note.title || note.display_title || '');
    const desc = stripHtmlTags(note.desc || note.description || '');
    if (!title && !desc) continue;
    items.push({
      platform: 'xiaohongshu',
      item_type: note.type || 'note',
      item_id: id,
      title: title || truncateClean(desc, 72),
      url: `https://www.xiaohongshu.com/explore/${id}`,
      author: note.user?.nickname || note.user?.name || null,
      published_date: formatEpochSeconds(note.timestamp || note.time || note.create_time),
      metrics: {
        likes: note.liked_count ?? note.interact_info?.liked_count ?? null,
        comments: note.comments_count ?? note.interact_info?.comment_count ?? null,
        collects: note.collected_count ?? note.interact_info?.collected_count ?? null,
        shares: note.shared_count ?? null,
      },
      excerpt: truncateClean(desc || title, maxExcerptChars),
    });
  }
  return { items, ...(platformAiOverview ? { platform_ai_overview: platformAiOverview } : {}) };
}

export function parseTwitterSearch(data, limit, maxExcerptChars) {
  const posts = Array.isArray(data?.posts)
    ? data.posts
    : Array.isArray(data?.tweets)
      ? data.tweets
      : [];
  const items = [];
  for (const p of posts) {
    if (items.length >= limit) break;
    const tweet = p?.tweet || p;
    const leg = tweet?.legacy || tweet;
    const id = tweet?.rest_id || leg?.id_str || tweet?.id;
    if (!id) continue;
    const userRes = tweet?.core?.user_results?.result;
    const screenName =
      userRes?.core?.screen_name ||
      userRes?.legacy?.screen_name ||
      tweet?.user?.screen_name ||
      null;
    const displayName =
      userRes?.core?.name || userRes?.legacy?.name || tweet?.user?.name || screenName;
    const noteFullText =
      tweet?.note_tweet?.note_tweet_results?.result?.text || leg?.full_text || tweet?.text || '';
    if (!noteFullText) continue;
    items.push({
      platform: 'twitter',
      item_type: 'tweet',
      item_id: String(id),
      title: truncateClean(noteFullText, 90),
      url: screenName ? `https://x.com/${screenName}/status/${id}` : `https://x.com/i/web/status/${id}`,
      author: screenName ? `${displayName} (@${screenName})` : displayName,
      published_date: leg?.created_at || null,
      metrics: {
        likes: leg?.favorite_count ?? null,
        retweets: leg?.retweet_count ?? null,
        replies: leg?.reply_count ?? null,
        bookmarks: leg?.bookmark_count ?? null,
        views: tweet?.views?.count ? Number(tweet.views.count) : null,
      },
      excerpt: truncateClean(noteFullText, maxExcerptChars),
    });
  }
  return { items, next_cursor: data?.cursor || data?.next_cursor || null };
}

export function parseRedditSearch(data, limit, maxExcerptChars) {
  const edges = data?.search?.dynamic?.components?.main?.edges;
  const items = [];
  if (Array.isArray(edges)) {
    for (const edge of edges) {
      const children = edge?.node?.children;
      if (!Array.isArray(children)) continue;
      for (const ch of children) {
        if (items.length >= limit) break;
        const post = ch?.post;
        if (!post?.id) continue;
        const permalink = post.permalink || '';
        const url = permalink.startsWith('http')
          ? permalink
          : permalink
            ? `https://www.reddit.com${permalink}`
            : post.url || null;
        const subName =
          post.subreddit?.name ||
          ch?.behaviors?.community?.name ||
          (permalink.match(/^\/r\/([^/]+)/)?.[1] ?? null);
        const bodyMd = post.content?.markdown || post.content?.html || '';
        items.push({
          platform: 'reddit',
          item_type: 'post',
          item_id: post.id,
          subreddit: subName ? `r/${subName}` : null,
          title: stripHtmlTags(post.postTitle || post.title || ''),
          url,
          author: post.authorInfo?.name || ch?.behaviors?.profile?.name || null,
          published_date: post.createdAt ? String(post.createdAt).slice(0, 10) : null,
          metrics: {
            score: post.score ?? null,
            upvote_ratio: post.upvoteRatio ? Number(Number(post.upvoteRatio).toFixed(3)) : null,
            comments: post.commentCount ?? null,
          },
          excerpt: truncateClean(bodyMd || post.postTitle || '', maxExcerptChars),
        });
      }
    }
  }
  return { items };
}

export function parseBilibiliSearch(data, limit, maxExcerptChars) {
  const rawList = Array.isArray(data?.result) ? data.result : [];
  const items = [];
  for (const r of rawList) {
    if (items.length >= limit) break;
    const bvid = r?.bvid || '';
    const aid = r?.aid ? String(r.aid) : '';
    if (!bvid && !aid) continue;
    const url = bvid
      ? `https://www.bilibili.com/video/${bvid}`
      : `https://www.bilibili.com/video/av${aid}`;
    items.push({
      platform: 'bilibili',
      item_type: r.type || 'video',
      item_id: bvid || aid,
      aid: aid || null,
      bvid: bvid || null,
      title: stripHtmlTags(r.title || ''),
      url,
      author: r.author || r.uname || null,
      duration: r.duration || null,
      published_date: formatEpochSeconds(r.pubdate || r.senddate),
      metrics: {
        views: r.play ?? null,
        comments: r.review ?? null,
        danmaku: r.video_review ?? r.danmaku ?? null,
        favorites: r.favorites ?? null,
        likes: r.like ?? null,
      },
      excerpt: truncateClean(r.description || r.desc || r.tag || '', maxExcerptChars),
    });
  }
  return { items };
}

export function parseWeiboSearch(data, limit, maxExcerptChars) {
  const cards = Array.isArray(data?.data?.cards) ? data.data.cards : [];
  const items = [];
  for (const c of cards) {
    if (items.length >= limit) break;
    const mb = c?.mblog || (Array.isArray(c?.card_group) ? c.card_group.find((g) => g?.mblog)?.mblog : null);
    if (!mb) continue;
    const mid = String(mb.mid || mb.idstr || mb.id || '');
    if (!mid) continue;
    const rawText = mb.longText?.longTextContent || mb.text || '';
    items.push({
      platform: 'weibo',
      item_type: 'mblog',
      item_id: mid,
      title: truncateClean(rawText, 85),
      url: `https://m.weibo.cn/detail/${mid}`,
      author: mb.user?.screen_name || null,
      author_verified_reason: mb.user?.verified_reason || null,
      published_date: mb.created_at || null,
      metrics: {
        likes: mb.attitudes_count ?? null,
        comments: mb.comments_count ?? null,
        reposts: mb.reposts_count ?? null,
      },
      excerpt: truncateClean(rawText, maxExcerptChars),
    });
  }
  return { items };
}

export function parseDouyinSearch(data, limit, maxExcerptChars) {
  const rawList = Array.isArray(data?.data) ? data.data : [];
  const items = [];
  for (const entry of rawList) {
    if (items.length >= limit) break;
    const aw = entry?.aweme_info || entry;
    const id = aw?.aweme_id ? String(aw.aweme_id) : '';
    if (!id) continue;
    const desc = aw.desc || '';
    items.push({
      platform: 'douyin',
      item_type: 'video',
      item_id: id,
      title: truncateClean(desc, 90),
      url: `https://www.douyin.com/video/${id}`,
      author: aw.author?.nickname || null,
      author_verified: aw.author?.enterprise_verify_reason || aw.author?.custom_verify || null,
      published_date: formatEpochSeconds(aw.create_time),
      metrics: {
        likes: aw.statistics?.digg_count ?? null,
        comments: aw.statistics?.comment_count ?? null,
        collects: aw.statistics?.collect_count ?? null,
        shares: aw.statistics?.share_count ?? null,
      },
      excerpt: truncateClean(desc, maxExcerptChars),
    });
  }
  return { items };
}

export function parseYoutubeSearch(data, limit, maxExcerptChars) {
  const rawList =
    Array.isArray(data?.videos)
      ? data.videos
      : Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.data)
          ? data.data
          : [];
  const items = [];
  for (const v of rawList) {
    if (items.length >= limit) break;
    const vid = v?.video_id || v?.videoId || v?.id;
    if (!vid || typeof vid !== 'string') continue;
    items.push({
      platform: 'youtube',
      item_type: 'video',
      item_id: vid,
      title: stripHtmlTags(v.title || ''),
      url: `https://www.youtube.com/watch?v=${vid}`,
      author: v.author || v.channel_title || v.channel?.name || null,
      duration: v.video_length || v.length_text || v.duration || null,
      published_date: v.published_time || v.publishedTimeText || null,
      metrics: {
        views: v.number_of_views ?? v.view_count ?? v.views ?? null,
      },
      excerpt: truncateClean(v.description || v.description_snippet || '', maxExcerptChars),
    });
  }
  if (items.length === 0) {
    return parseGenericItems('youtube', data, limit, maxExcerptChars);
  }
  return { items };
}

export function parseGenericItems(platform, data, limit, maxExcerptChars) {
  let candidates = [];
  if (Array.isArray(data)) {
    candidates = data;
  } else if (data && typeof data === 'object') {
    for (const k of ['items', 'item', 'list', 'data', 'results', 'goods', 'aweme_list', 'publishers']) {
      if (Array.isArray(data[k]) && data[k].length > 0) {
        candidates = data[k];
        break;
      }
      if (data[k] && typeof data[k] === 'object') {
        for (const subK of ['items', 'item', 'list', 'data', 'goods']) {
          if (Array.isArray(data[k][subK]) && data[k][subK].length > 0) {
            candidates = data[k][subK];
            break;
          }
        }
        if (candidates.length > 0) break;
      }
    }
  }

  const items = [];
  for (const raw of candidates) {
    if (items.length >= limit) break;
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw.item || raw.goods || raw.aweme_info || raw.data || raw;
    const id = String(
      obj.num_iid ||
        obj.item_id ||
        obj.goods_id ||
        obj.product_id ||
        obj.aweme_id ||
        obj.app_id ||
        obj.appid ||
        obj.id ||
        ''
    );
    const title = stripHtmlTags(
      obj.title || obj.goods_name || obj.name || obj.nickname || obj.desc || ''
    );
    let url = obj.detail_url || obj.url || obj.share_url || obj.item_url || null;
    if (url && typeof url === 'string' && url.startsWith('//')) url = `https:${url}`;
    if (!url && id) {
      if (platform === 'taobao') url = `https://item.taobao.com/item.htm?id=${id}`;
      else if (platform === 'jd') url = `https://item.jd.com/${id}.html`;
      else if (platform === '1688') url = `https://detail.1688.com/offer/${id}.html`;
      else if (platform === 'tiktok') url = `https://www.tiktok.com/@_/video/${id}`;
    }
    const price = obj.price ?? obj.view_price ?? obj.promotion_price ?? obj.min_price ?? null;
    const sales = obj.sales ?? obj.real_sales ?? obj.deal_cnt ?? obj.comment_count ?? null;
    const shop = obj.nick || obj.shop_name || obj.seller_nick || obj.author?.nickname || null;
    const snippet = truncateClean(
      obj.desc || obj.sub_title || obj.summary || obj.intro || JSON.stringify(obj).slice(0, 500),
      maxExcerptChars
    );
    if (!title && !id) continue;
    items.push({
      platform,
      item_id: id || null,
      title: title || id,
      url,
      author_or_seller: shop,
      ...(price !== null ? { price: String(price) } : {}),
      ...(sales !== null ? { sales_or_reviews: String(sales) } : {}),
      excerpt: snippet,
    });
  }

  if (items.length === 0) {
    return {
      items: [],
      raw_preview: truncateClean(JSON.stringify(data), 1800),
    };
  }
  return { items };
}

function buildPlatformSearchRoutes(platform, query) {
  switch (platform) {
    case 'zhihu':
      return [
        { path: '/zhihu/search_v1', body: { keyword: query, offset: '0' }, parser: parseZhihuSearch },
        {
          path: '/zhihu/article_search',
          body: { keyword: query, offset: '0', show_all_topics: '0', search_source: 'Normal' },
          parser: parseZhihuSearch,
        },
      ];
    case 'xiaohongshu':
      return [
        {
          path: '/xhs/search_note5',
          body: { keyword: query, page: 1, sort: 'general', note_time: '不限', note_type: '0' },
          parser: parseXiaohongshuSearch,
        },
        {
          path: '/xhs/search_note_app2',
          body: { keyword: query, page: 1, sort: '综合', note_time: '不限', note_type: '不限' },
          parser: parseXiaohongshuSearch,
        },
        {
          path: '/xhs/search_note_app',
          body: { keyword: query, page: 1, sort: '', note_time: '', note_type: '' },
          parser: parseXiaohongshuSearch,
        },
      ];
    case 'twitter':
      return [
        { path: '/X/search2', body: { keyword: query, cursor: '' }, parser: parseTwitterSearch },
        { path: '/X/search', body: { keyword: query, search_type: 'Top', cursor: '' }, parser: parseTwitterSearch },
      ];
    case 'reddit':
      return [
        {
          path: '/reddit/search',
          body: {
            query,
            search_type: 'post',
            sort: 'RELEVANCE',
            time_range: 'all',
            safe_search: 'unset',
            allow_nsfw: '0',
            after: '',
          },
          parser: parseRedditSearch,
        },
      ];
    case 'bilibili':
      return [
        {
          path: '/bilibili/search',
          body: {
            keyword: query,
            search_type: 'VIDEO',
            order_type: 'TOTALRANK',
            order_sort: '0',
            page: '1',
          },
          parser: parseBilibiliSearch,
        },
      ];
    case 'weibo':
      return [{ path: '/weibo/search_data', body: { keyword: query, type: '1', page: '1' }, parser: parseWeiboSearch }];
    case 'douyin':
      return [
        {
          path: '/douyin/general_search',
          body: {
            keyword: query,
            cursor: '',
            log_id: '',
            sort_type: '0',
            publish_time: '0',
            filter_duration: '0',
            content_type: '0',
          },
          parser: parseDouyinSearch,
        },
      ];
    case 'toutiao':
      return [
        {
          path: '/toutiao/search',
          body: { keyword: query, pd: 'synthesis', search_id: '' },
          parser: (d, l, m) => parseGenericItems('toutiao', d, l, m),
        },
      ];
    case 'wechat_oa':
      return [
        {
          path: '/txhx/mp_publisher_search',
          body: { keyword: query, page: 1 },
          parser: (d, l, m) => parseGenericItems('wechat_oa', d, l, m),
        },
      ];
    case 'youtube':
      return [
        {
          path: '/youtube/search_video',
          body: {
            search_query: query,
            language_code: 'en',
            order_by: 'this_year',
            country_code: 'us',
            continuation_token: '',
          },
          parser: parseYoutubeSearch,
        },
      ];
    case 'tiktok':
      return [
        {
          path: '/tiktok/search_keyword',
          body: {
            keyword: query,
            date_posted: 'all-time',
            sort_by: 'relevance',
            region: '',
            cursor: '',
          },
          parser: (d, l, m) => parseGenericItems('tiktok', d, l, m),
        },
      ];
    case '1688':
      return [
        {
          path: '/1688/item_search',
          body: { q: query, sort: '_sale', page: '1' },
          parser: (d, l, m) => parseGenericItems('1688', d, l, m),
        },
      ];
    case 'jd':
      return [
        {
          path: '/jd/search_v2',
          body: { q: query, page: '1', sort: '', seller_nick: '' },
          parser: (d, l, m) => parseGenericItems('jd', d, l, m),
        },
        {
          path: '/jd/search_v3',
          body: { keyword: query, page: '1' },
          parser: (d, l, m) => parseGenericItems('jd', d, l, m),
        },
      ];
    case 'taobao':
      return [
        {
          path: '/taobao/item_search',
          body: { q: query, page: '1' },
          parser: (d, l, m) => parseGenericItems('taobao', d, l, m),
        },
      ];
    case 'douyin_shop':
      return [
        {
          path: '/douyin_ds/goods_search',
          body: { keyword: query, page: '1', search_id: '' },
          parser: (d, l, m) => parseGenericItems('douyin_shop', d, l, m),
        },
      ];
    case 'xianyu':
      return [
        {
          path: '/xianyu/item_search',
          body: { keyword: query, page: '1', sort: 'active' },
          parser: (d, l, m) => parseGenericItems('xianyu', d, l, m),
        },
      ];
    default:
      throw new Error(`Unsupported platform "${platform}"`);
  }
}

async function executeSinglePlatformSearch({ platform, query, apiKey, limit, maxExcerptChars, transport }) {
  const routes = buildPlatformSearchRoutes(platform, query);
  const attemptErrors = [];
  for (const r of routes) {
    try {
      const { json } = await transport({
        method: 'POST',
        apiPath: r.path,
        apiKey,
        body: r.body,
      });
      if (json?.code === 0 && json?.data !== null && json?.data !== undefined) {
        const cost = Number(json.data?.cost ?? PLATFORM_META[platform]?.est_points ?? 100);
        const balance = json.data?.balance !== undefined ? Number(json.data.balance) : null;
        const parsed = r.parser(json.data, limit, maxExcerptChars);
        return {
          platform,
          query,
          status: 'ok',
          endpoint_used: r.path,
          points_spent: cost,
          reported_balance: balance,
          ...parsed,
        };
      }
      attemptErrors.push(
        `${r.path} -> code=${json?.code ?? 'validation_err'} msg=${json?.msg || JSON.stringify(json?.detail || '').slice(0, 140)}`
      );
      if (json?.code === 1001 || json?.code === 1005 || json?.code === 1008) {
        break;
      }
    } catch (err) {
      attemptErrors.push(`${r.path} -> ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    platform,
    query,
    status: 'failed_zero_cost',
    points_spent: 0,
    errors: attemptErrors,
    items: [],
  };
}

export function distillDrilldownPayload(rawData, maxChars = 14_000) {
  const DROP_KEYS = new Set([
    'exp_list',
    'telemetry',
    'trackingContext',
    'avatar',
    'avatar_thumb',
    'avatar_larger',
    'avatar_medium',
    'image_list',
    'images_list',
    'play_addr',
    'download_addr',
    'cover',
    'origin_cover',
    'dynamic_cover',
    'attached_info_bytes',
    'affiliates_highlighted_label',
    'profile_image_extensions',
  ]);

  function cleanNode(node, depth = 0) {
    if (depth > 8 || node === null || node === undefined) return undefined;
    if (typeof node === 'string') return stripHtmlTags(node);
    if (typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      return node.slice(0, 25).map((item) => cleanNode(item, depth + 1)).filter((v) => v !== undefined);
    }
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (DROP_KEYS.has(k)) continue;
      if (v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue;
      const cleaned = cleanNode(v, depth + 1);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }

  const cleaned = cleanNode(rawData, 0);
  const serialized = JSON.stringify(cleaned, null, 2);
  if (serialized.length <= maxChars) {
    return { truncated: false, distilled_data: cleaned };
  }
  return {
    truncated: true,
    total_clean_chars: serialized.length,
    distilled_preview: `${serialized.slice(0, maxChars)}\n... [truncated at ${maxChars} chars]`,
  };
}

function buildDrilldownRoute(platform, action, itemId, args) {
  switch (`${platform}:${action}`) {
    case 'xiaohongshu:detail':
      return { apiPath: '/xhs/note_detail4', body: { note_id: itemId } };
    case 'xiaohongshu:comments':
      return { apiPath: '/xhs/note_comment2', body: { note_id: itemId, cursor: '', sort_type: '1', context_id: '', index: '' } };
    case 'zhihu:answers':
      return {
        apiPath: '/zhihu/answer_list_v1',
        body: { questionId: itemId, url: `https://www.zhihu.com/question/${itemId}`, offset: '0', cursor: '', order: '_default', sessionId: '' },
      };
    case 'zhihu:detail':
      return { apiPath: '/zhihu/column_article_detail', body: { article_id: itemId } };
    case 'zhihu:comments':
      return { apiPath: '/zhihu/comment', body: { answer_id: itemId, order_by: 'score', offset: '' } };
    case 'twitter:detail':
      return { apiPath: '/X/article_detail', body: { tweet_id: itemId } };
    case 'twitter:comments':
      return { apiPath: '/X/post_comments', body: { tweet_id: itemId, cursor: '' } };
    case 'twitter:user_posts':
      return { apiPath: '/X/user_post', body: { screen_name: itemId.replace(/^@/, ''), rest_id: '', cursor: '' } };
    case 'reddit:detail':
      return { apiPath: '/reddit/post_details', body: { post_id: itemId.startsWith('t3_') ? itemId : `t3_${itemId}` } };
    case 'reddit:comments':
      return {
        apiPath: '/reddit/post_comments',
        body: { post_id: itemId.startsWith('t3_') ? itemId : `t3_${itemId}`, sort_type: 'CONFIDENCE', after: '' },
      };
    case 'bilibili:detail':
      return { apiPath: '/bilibili/video_data', body: { bvid: itemId } };
    case 'bilibili:comments':
      return { apiPath: '/bilibili/comments', body: { aid: itemId, page: '1', order: 'like' } };
    case 'bilibili:subtitles':
      if (!args.cid) {
        throw new Error('bilibili:subtitles requires both "item_id" (aid) and "cid" (obtainable from bilibili:detail).');
      }
      return { apiPath: '/bilibili/video_subtitle', body: { aid: itemId, cid: String(args.cid) } };
    case 'douyin:detail':
      return { apiPath: '/douyin/aweme_detail', body: { aweme_id: itemId, share_text: '' } };
    case 'douyin:comments':
      return { apiPath: '/douyin/video_comment', body: { cursor: '', aweme_id: itemId, share_text: '' } };
    case 'weibo:detail':
      return { apiPath: '/weibo/post_detail', body: { mid: itemId, share_text: '' } };
    case 'weibo:comments':
      return { apiPath: '/weibo/post_comment', body: { mid: itemId, max_id: '', share_text: '', flow: '0' } };
    case 'youtube:detail':
      return { apiPath: '/youtube/video_info', body: { video_id: itemId } };
    case 'youtube:comments':
      return {
        apiPath: '/youtube/video_comments',
        body: { video_id: itemId, language_code: 'en', country_code: 'US', sort_by: 'top', continuation_token: '' },
      };
    case 'taobao:detail':
      return { apiPath: '/taobao/item_detail', body: { item_id: itemId } };
    case 'taobao:comments':
      return { apiPath: '/taobao/shop_comment', body: { num_iid: itemId, page: '1' } };
    case 'jd:comments':
      return { apiPath: '/jd/goods_comment', body: { goods_id: itemId, page: '1' } };
    case '1688:detail':
      return { apiPath: '/1688/item_detail', body: { num_iid: itemId } };
    case 'wechat_oa:oa_articles':
      return { apiPath: '/txhx/mp_publisher_articles', body: { app_id: itemId, keyword: String(args.keyword || ''), page: 1 } };
    default:
      throw new Error(
        `Unsupported platform:action combination "${platform}:${action}". Use yddm_raw_endpoint for specialized endpoints.`
      );
  }
}

// ---------------------------------------------------------------------------
// 3. Exported Tool Handler Factory & Default Handlers
// ---------------------------------------------------------------------------

export function createYddmHandlers({
  transport = callYddmDirect,
  getRuntimeConfig = () => resolveYddmRuntimeConfig(),
} = {}) {
  async function toolYddmAccountStatus() {
    const runtimeCfg = getRuntimeConfig();
    if (runtimeCfg.yddmDisabled) {
      return {
        configured: runtimeCfg.credInfo.configured,
        disabled: true,
        status: 'disabled_by_config',
        disable_reason: runtimeCfg.reason,
        degraded_fallback_ready: true,
        guidance:
          'Running in Keyless Degraded Mode (YDDM disabled). Standard & Degraded Max Mode remain operational using open_source_search, batch_open_search, host search_web, and read_urls_full.',
      };
    }
    const cred = runtimeCfg.credInfo;
    if (!cred.configured || !cred.apiKey) {
      return {
        configured: false,
        disabled: false,
        status: 'missing_credentials',
        degraded_fallback_ready: true,
        guidance:
          'No YDDM API key configured. Save {"api_key":"..."} to ~/.config/deep-researcher/.yddm_credentials.json (mode 0600) or set YDDM_API_KEY, OR continue in Keyless Degraded Mode at zero cost.',
      };
    }
    const acct = await checkAccountBalance(cred.apiKey, transport);
    return {
      configured: true,
      disabled: false,
      status: 'ok',
      policy: 'STRICTLY_MAX_MODE_ONLY (0 calls allowed in Standard Mode)',
      credential_source: cred.source,
      ...acct,
      min_safe_balance_floor: MIN_SAFE_BALANCE_POINTS,
      supported_platforms: PLATFORM_META,
    };
  }

  async function toolYddmOmniSearch(args = {}) {
    assertMaxModeAuthorized(args);
    const cred = assertYddmReadyOrThrowDegraded(getRuntimeConfig());

    const defaultQuery = typeof args.query === 'string' ? args.query.trim() : '';
    const platformQueries =
      args.platform_queries && typeof args.platform_queries === 'object' ? args.platform_queries : {};

    const platforms = Array.isArray(args.platforms)
      ? [...new Set(args.platforms.map((p) => String(p).trim()).filter((p) => Object.hasOwn(PLATFORM_META, p)))]
      : [];

    if (platforms.length === 0 || platforms.length > 5) {
      throw new Error(
        `Parameter "platforms" must specify 1 to 5 valid platforms. Supported: ${Object.keys(PLATFORM_META).join(', ')}`
      );
    }

    for (const p of platforms) {
      const q = String(platformQueries[p] || defaultQuery).trim();
      if (!q) {
        throw new Error(`Missing query for platform "${p}". Provide "query" or "platform_queries.${p}".`);
      }
    }

    const maxPointsBudget = Math.min(2000, Math.max(100, Number(args.max_points_budget) || 600));
    const estimatedPoints = platforms.reduce((acc, p) => acc + (PLATFORM_META[p]?.est_points || 100), 0);
    if (estimatedPoints > maxPointsBudget) {
      throw new Error(
        `BUDGET_GUARD_REFUSED: Selected platforms (${platforms.join(', ')}) estimate ~${estimatedPoints} points, exceeding max_points_budget=${maxPointsBudget}. Narrow platforms or raise max_points_budget (<=2000).`
      );
    }

    const beforeAcct = await checkAccountBalance(cred.apiKey, transport);
    if (beforeAcct.balance_points - estimatedPoints < MIN_SAFE_BALANCE_POINTS) {
      throw new Error(
        `BALANCE_FLOOR_REFUSED: Current balance is ${beforeAcct.balance_points} points; running ~${estimatedPoints} points would breach safety floor (${MIN_SAFE_BALANCE_POINTS} points).`
      );
    }

    const limitPerPlatform = Math.min(12, Math.max(1, Number(args.limit_per_platform) || 6));
    const maxExcerptChars = Math.min(1600, Math.max(200, Number(args.max_excerpt_chars) || 550));

    const platformResults = await Promise.all(
      platforms.map((p) =>
        executeSinglePlatformSearch({
          platform: p,
          query: String(platformQueries[p] || defaultQuery).trim(),
          apiKey: cred.apiKey,
          limit: limitPerPlatform,
          maxExcerptChars,
          transport,
        })
      )
    );

    const totalSpent = platformResults.reduce((acc, r) => acc + (Number(r.points_spent) || 0), 0);
    const reportedBalances = platformResults
      .map((r) => r.reported_balance)
      .filter((b) => typeof b === 'number' && Number.isFinite(b));
    const remainingBalance =
      reportedBalances.length > 0 ? Math.min(...reportedBalances) : beforeAcct.balance_points - totalSpent;

    return {
      mode: 'max_only_paid_omni_search',
      billing_ledger: {
        points_spent: totalSpent,
        approx_rmb_spent: Number((totalSpent / 1000).toFixed(3)),
        balance_before: beforeAcct.balance_points,
        remaining_balance: remainingBalance,
        calls_succeeded: platformResults.filter((r) => r.status === 'ok').length,
        calls_failed_zero_cost: platformResults.filter((r) => r.status !== 'ok').length,
      },
      results_by_platform: platformResults,
    };
  }

  async function toolYddmContentDrilldown(args = {}) {
    assertMaxModeAuthorized(args);
    const cred = assertYddmReadyOrThrowDegraded(getRuntimeConfig());

    const platform = String(args.platform || '').trim();
    const action = String(args.action || 'detail').trim();
    const itemId = String(args.item_id || '').trim();
    if (!platform || !itemId) {
      throw new Error('Parameters "platform" and "item_id" are required.');
    }

    const { apiPath, body } = buildDrilldownRoute(platform, action, itemId, args);
    const beforeAcct = await checkAccountBalance(cred.apiKey, transport);
    if (beforeAcct.balance_points < MIN_SAFE_BALANCE_POINTS + 400) {
      throw new Error(
        `BALANCE_FLOOR_REFUSED: Current balance (${beforeAcct.balance_points}) is too close to safety floor (${MIN_SAFE_BALANCE_POINTS}).`
      );
    }

    const maxChars = Math.min(35_000, Math.max(3000, Number(args.max_output_chars) || 14_000));
    const { json } = await transport({ method: 'POST', apiPath, apiKey: cred.apiKey, body });

    if (json?.code !== 0) {
      return {
        status: 'failed_zero_cost',
        endpoint_used: apiPath,
        code: json?.code ?? null,
        msg: json?.msg || JSON.stringify(json?.detail || '').slice(0, 240),
        points_spent: 0,
      };
    }

    const pointsSpent = Number(json.data?.cost ?? 100);
    const remainingBalance =
      json.data?.balance !== undefined ? Number(json.data.balance) : beforeAcct.balance_points - pointsSpent;

    return {
      status: 'ok',
      platform,
      action,
      item_id: itemId,
      endpoint_used: apiPath,
      billing_ledger: {
        points_spent: pointsSpent,
        remaining_balance: remainingBalance,
      },
      ...distillDrilldownPayload(json.data, maxChars),
    };
  }

  async function toolYddmRawEndpoint(args = {}) {
    assertMaxModeAuthorized(args);
    const cred = assertYddmReadyOrThrowDegraded(getRuntimeConfig());

    const apiPath = String(args.path || '').trim();
    if (!apiPath.startsWith('/') || apiPath.includes('..') || /^\/(auth|orders|admin)/i.test(apiPath)) {
      throw new Error(
        'Invalid or restricted YDDM endpoint path. Must be a data query path starting with "/" (e.g. "/autohome/series_param").'
      );
    }

    const method = String(args.method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST';
    const beforeAcct = await checkAccountBalance(cred.apiKey, transport);
    if (beforeAcct.balance_points < MIN_SAFE_BALANCE_POINTS + 500) {
      throw new Error(`BALANCE_FLOOR_REFUSED: Balance (${beforeAcct.balance_points}) is near safety floor.`);
    }

    const maxChars = Math.min(35_000, Math.max(3000, Number(args.max_output_chars) || 14_000));
    const { json } = await transport({
      method,
      apiPath,
      apiKey: cred.apiKey,
      body: method === 'POST' ? args.body || {} : undefined,
    });

    if (json?.code !== 0) {
      return {
        status: 'failed_zero_cost',
        endpoint_used: apiPath,
        code: json?.code ?? null,
        msg: json?.msg || JSON.stringify(json?.detail || '').slice(0, 240),
        points_spent: 0,
      };
    }

    const afterAcct =
      json.data?.balance !== undefined ? { balance_points: Number(json.data.balance) } : await checkAccountBalance(cred.apiKey, transport);

    return {
      status: 'ok',
      endpoint_used: `${YDDM_BASE_URL}${apiPath}`,
      billing_ledger: {
        points_spent: Math.max(0, beforeAcct.balance_points - afterAcct.balance_points),
        remaining_balance: afterAcct.balance_points,
      },
      ...distillDrilldownPayload(json.data, maxChars),
    };
  }

  return {
    yddm_account_status: toolYddmAccountStatus,
    yddm_omni_search: toolYddmOmniSearch,
    yddm_content_drilldown: toolYddmContentDrilldown,
    yddm_raw_endpoint: toolYddmRawEndpoint,
  };
}

const DEFAULT_HANDLERS = createYddmHandlers();
export const toolYddmAccountStatus = DEFAULT_HANDLERS.yddm_account_status;
export const toolYddmOmniSearch = DEFAULT_HANDLERS.yddm_omni_search;
export const toolYddmContentDrilldown = DEFAULT_HANDLERS.yddm_content_drilldown;
export const toolYddmRawEndpoint = DEFAULT_HANDLERS.yddm_raw_endpoint;

// ---------------------------------------------------------------------------
// 4. MCP Tool Schemas
// ---------------------------------------------------------------------------

export const YDDM_TOOLS = [
  {
    name: 'yddm_account_status',
    description:
      '[0-COST CHECK] Check YDDM (云端点 api.yddm.com) credential status, remaining account points/balance, and the 16 supported paid omni-search platforms + point pricing. Costs 0 points.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: 'yddm_omni_search',
    description:
      '[MAX MODE ONLY · PAID CREDITS] Concurrent deep search across walled-garden social, knowledge, video, and e-commerce ecosystems via YDDM Cloud API: zhihu (知乎), xiaohongshu (小红书), twitter (X/Twitter), reddit, bilibili (B站), weibo (微博), douyin (抖音), toutiao (头条), wechat_oa (公众号主体), youtube, tiktok, 1688 (源头批发), jd (京东), taobao (淘宝), douyin_shop (抖音电商), xianyu (闲鱼). STRICTLY FORBIDDEN in Standard Mode or normal Q&A! Pass confirm_max_mode=true ONLY when the user explicitly requested "max" Deep Research.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['confirm_max_mode', 'platforms'],
      properties: {
        confirm_max_mode: {
          type: 'boolean',
          description:
            'REQUIRED COST GUARD: Set true ONLY when the user explicitly requested Max mode Deep Research (e.g. "deep research max" / "深度研究 max"). NEVER set true in Standard mode.',
        },
        platforms: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          items: {
            type: 'string',
            enum: Object.keys(PLATFORM_META),
          },
          description: '1 to 5 closed/vertical platforms to search concurrently (~100–400 points per platform).',
        },
        query: {
          type: 'string',
          description: 'Default search keyword used for selected platforms (unless overridden in platform_queries).',
        },
        platform_queries: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description:
            'Optional per-platform tailored query keywords (e.g. {"twitter": "QuantumScape solid state yield", "zhihu": "固态电池 量产 良率"}).',
        },
        limit_per_platform: {
          type: 'integer',
          minimum: 1,
          maximum: 12,
          description: 'Max distilled items returned per platform (default 6).',
        },
        max_excerpt_chars: {
          type: 'integer',
          minimum: 200,
          maximum: 1600,
          description: 'Max clean text excerpt characters per item (default 550).',
        },
        max_points_budget: {
          type: 'integer',
          minimum: 100,
          maximum: 2000,
          description: 'Hard point budget ceiling for this call (default 600 points = ¥0.60, max 2000).',
        },
      },
    },
  },
  {
    name: 'yddm_content_drilldown',
    description:
      '[MAX MODE ONLY · PAID CREDITS] Fetch full post/article details, top user comments/reviews, Bilibili spoken video subtitles, or WeChat OA article lists for a specific item_id discovered by yddm_omni_search. STRICTLY FORBIDDEN in Standard Mode! Requires confirm_max_mode=true.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['confirm_max_mode', 'platform', 'action', 'item_id'],
      properties: {
        confirm_max_mode: {
          type: 'boolean',
          description: 'REQUIRED COST GUARD: Set true ONLY in explicit Max mode Deep Research.',
        },
        platform: {
          type: 'string',
          enum: [
            'xiaohongshu',
            'zhihu',
            'twitter',
            'reddit',
            'bilibili',
            'douyin',
            'weibo',
            'youtube',
            'taobao',
            'jd',
            '1688',
            'wechat_oa',
          ],
        },
        action: {
          type: 'string',
          enum: ['detail', 'comments', 'answers', 'subtitles', 'user_posts', 'oa_articles'],
          description:
            'Action to run: "detail" (full post/product), "comments" (real user comments/reviews), "answers" (zhihu question answers), "subtitles" (bilibili spoken transcript, requires cid), "user_posts" (twitter @screen_name timeline), "oa_articles" (wechat_oa app_id articles).',
        },
        item_id: {
          type: 'string',
          description:
            'Platform item_id (e.g. note_id, questionId/article_id/answer_id, tweet_id/@screen_name, t3_xxx, bvid/aid, aweme_id, mid, num_iid/goods_id, app_id).',
        },
        cid: {
          type: 'string',
          description: 'Required only for bilibili:subtitles (obtain cid from bilibili:detail first).',
        },
        keyword: {
          type: 'string',
          description: 'Optional article title filter for wechat_oa:oa_articles.',
        },
        max_output_chars: {
          type: 'integer',
          minimum: 3000,
          maximum: 35000,
          description: 'Max distilled JSON characters returned (default 14000).',
        },
      },
    },
  },
  {
    name: 'yddm_raw_endpoint',
    description:
      '[MAX MODE ONLY · PAID CREDITS] Escape-hatch caller for any of the 350+ specialized YDDM Cloud API endpoints documented at https://docs.yddm.com/llms.txt (e.g. Autohome/Dongchedi car specs, Pugongying/Xingtu/Huahuo KOL analytics, Amazon/AliExpress rankings). STRICTLY FORBIDDEN in Standard Mode! Requires confirm_max_mode=true.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['confirm_max_mode', 'path'],
      properties: {
        confirm_max_mode: {
          type: 'boolean',
          description: 'REQUIRED COST GUARD: Set true ONLY in explicit Max mode Deep Research.',
        },
        path: {
          type: 'string',
          description: 'YDDM API path starting with "/" (e.g. "/autohome/series_param", "/weibo/hot_search").',
        },
        method: {
          type: 'string',
          enum: ['POST', 'GET'],
          description: 'HTTP method (default POST).',
        },
        body: {
          type: 'object',
          description: 'JSON request body for POST endpoints matching docs.yddm.com OpenAPI schema.',
        },
        max_output_chars: {
          type: 'integer',
          minimum: 3000,
          maximum: 35000,
          description: 'Max distilled JSON characters returned (default 14000).',
        },
      },
    },
  },
];

export const YDDM_TOOL_HANDLERS = {
  yddm_account_status: toolYddmAccountStatus,
  yddm_omni_search: toolYddmOmniSearch,
  yddm_content_drilldown: toolYddmContentDrilldown,
  yddm_raw_endpoint: toolYddmRawEndpoint,
};
