#!/usr/bin/env node
/**
 * Local Zero-API-Key Research Data Layer — MCP Server & CLI Fallback
 *
 * Designed to pair with Antigravity / Codex / Claude Code / OpenClaw host search & subagent tools
 * under the Anthropic Deep Researcher SKILL framework — requiring ZERO external API keys in Standard
 * and Keyless Degraded Max modes, with optional YDDM Cloud API support in Full Max Mode.
 *
 * Core capabilities (0 API Key / 0 Cost):
 * 1. `research_env_status` : Checks Node runtime, pdftotext availability, open-connector reachability, and YDDM/Degraded mode.
 * 2. `resolve_urls`        : Unwraps redirect URLs into canonical URLs + Tier 1/2/3 authority tags.
 * 3. `open_source_search`  : Keyless primary-source search across OpenAlex, arXiv, GitHub, Hacker News, and Wikipedia.
 * 4. `batch_open_search`   : Concurrent multi-sub-question execution over keyless authoritative APIs with deduplicated `master_sources`.
 * 5. `read_urls_full`      : Keyless full-document reader — HTML -> structured Markdown (preserving tables), PDF (pdftotext),
 *                            arXiv HTML/PDF full text, GitHub repos/files, with keyword-focused section slicing.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  resolveYddmRuntimeConfig,
  YDDM_TOOLS,
  YDDM_TOOL_HANDLERS,
} from './yddm-max-tools.mjs';

const SERVER_NAME = 'deep-researcher-web-data';
const SERVER_VERSION = '2.2.0';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) LocalDeepResearcherMCP/2.2 Safari/537.36';
const API_USER_AGENT = 'LocalDeepResearcherMCP/2.2 (mailto:local-research-agent@localhost)';
const DEFAULT_FETCH_TIMEOUT_MS = 25_000;
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_HTML_BYTES = 8 * 1024 * 1024;

// ---------------------------------------------------------------------------
// 1. SSRF Protection, Anti-Bot Gate Detection & Source Authority Classifier
// ---------------------------------------------------------------------------

function normalizeHostForSsrfCheck(rawHost) {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  if (host.startsWith('::ffff:')) {
    const tail = host.slice(7);
    if (/^\d+\.\d+\.\d+\.\d+$/.test(tail)) return { host, ipv4: tail };
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMatch) {
      const hi = Number.parseInt(hexMatch[1], 16);
      const lo = Number.parseInt(hexMatch[2], 16);
      return { host, ipv4: `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}` };
    }
  }
  return { host, ipv4: host };
}

export function assertPublicHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error(`Invalid URL: "${String(rawUrl)}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsed.protocol}" (only http/https allowed).`);
  }
  const { host, ipv4 } = normalizeHostForSsrfCheck(parsed.hostname);
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::' ||
    host === '::1' ||
    /^(0+:){7}0*1?$/.test(host) ||
    host === '0.0.0.0' ||
    /^0\./.test(ipv4) ||
    /^127\./.test(ipv4) ||
    /^10\./.test(ipv4) ||
    /^192\.168\./.test(ipv4) ||
    /^169\.254\./.test(ipv4) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(ipv4) ||
    /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(ipv4) ||
    /^fc00:/i.test(host) ||
    /^fd[0-9a-f]{2}:/i.test(host) ||
    /^fe80:/i.test(host)
  ) {
    throw new Error(`Refusing to fetch private/loopback host "${host}".`);
  }
  return parsed;
}

export function classifySourceTier(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (
      host.endsWith('.gov') ||
      host.endsWith('.gov.cn') ||
      host.endsWith('.gov.uk') ||
      host.endsWith('.edu') ||
      host.endsWith('.ac.uk') ||
      host.endsWith('.edu.cn') ||
      /(^|\.)(arxiv\.org|ar5iv\.labs\.arxiv\.org|doi\.org|openreview\.net|aclanthology\.org|sec\.gov|hkexnews\.hk|ietf\.org|w3\.org|iso\.org|who\.int|oecd\.org|imf\.org|worldbank\.org|bis\.org)$/.test(
        host
      ) ||
      /^docs\./.test(host) ||
      /^developer(s)?\./.test(host) ||
      /^research\./.test(host)
    ) {
      return 'tier_1_primary';
    }
    if (
      /(^|\.)(github\.com|raw\.githubusercontent\.com|huggingface\.co|nature\.com|science\.org|ieee\.org|acm\.org|springer\.com|sciencedirect\.com|ncbi\.nlm\.nih\.gov|pubmed\.ncbi\.nlm\.nih\.gov|reuters\.com|bloomberg\.com|ft\.com|anthropic\.com|openai\.com|google\.com|deepmind\.google|ai\.meta\.com|microsoft\.com|cloudflare\.com|vercel\.com)$/.test(
        host
      )
    ) {
      return 'tier_1_or_2_authoritative';
    }
    return 'tier_3_general_web';
  } catch {
    return 'unknown';
  }
}

export function detectChallengeOrGate(status, htmlSnippet, headers) {
  const lower = String(htmlSnippet || '').slice(0, 12_000).toLowerCase();
  const server = String(headers?.get?.('server') || '').toLowerCase();
  const cfMitigated = String(headers?.get?.('cf-mitigated') || '').toLowerCase();

  if (cfMitigated.includes('challenge')) {
    return 'Cloudflare challenge gate (cf-mitigated)';
  }
  if (
    lower.includes('cf-turnstile') ||
    lower.includes('/cdn-cgi/challenge-platform/') ||
    (lower.includes('just a moment...') && server.includes('cloudflare')) ||
    lower.includes('verify you are human') ||
    lower.includes('enable javascript and cookies to continue') ||
    (status === 403 &&
      (lower.includes('g-recaptcha') || lower.includes('hcaptcha') || lower.includes('attention required! | cloudflare')))
  ) {
    return 'Anti-bot / CAPTCHA verification gate detected';
  }
  if (status === 401 || status === 402) {
    return `Authentication or payment required (HTTP ${status})`;
  }
  if (status === 403) {
    return 'Access forbidden by origin server (HTTP 403)';
  }
  return null;
}

export function detectPdfToTextPath(env = process.env) {
  const explicit = String(env.PDFTOTEXT_PATH || '').trim();
  if (explicit) {
    try {
      if (fs.existsSync(explicit)) return explicit;
    } catch {
      // Ignore
    }
  }
  const candidates = ['/opt/homebrew/bin/pdftotext', '/usr/local/bin/pdftotext', '/usr/bin/pdftotext'];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // Ignore
    }
  }
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const out = execFileSync(cmd, ['pdftotext'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    })
      .split(/\r?\n/)[0]
      .trim();
    return out || null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 2. HTML Entities, Metadata & Structured HTML -> Markdown Converter
// ---------------------------------------------------------------------------

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  times: '×',
  divide: '÷',
  plusmn: '±',
  le: '≤',
  ge: '≥',
  ne: '≠',
  approx: '≈',
};

export function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    const mapped = NAMED_ENTITIES[entity] ?? NAMED_ENTITIES[entity.toLowerCase()];
    return mapped !== undefined ? mapped : full;
  });
}

function stripTagsToText(fragment) {
  return decodeHtmlEntities(String(fragment || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractHtmlMetadata(html, fallbackUrl) {
  const headSlice = html.slice(0, 60_000);
  const titleMatch = headSlice.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  let title = titleMatch ? stripTagsToText(titleMatch[1]) : '';

  const findMeta = (patterns) => {
    for (const pat of patterns) {
      const re1 = new RegExp(`<meta[^>]+(?:name|property)=["']${pat}["'][^>]+content=["']([^"']+)["']`, 'i');
      const m1 = headSlice.match(re1);
      if (m1?.[1]) return decodeHtmlEntities(m1[1].trim());
      const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${pat}["']`, 'i');
      const m2 = headSlice.match(re2);
      if (m2?.[1]) return decodeHtmlEntities(m2[1].trim());
    }
    return '';
  };

  if (!title) {
    title = findMeta(['og:title', 'twitter:title']) || fallbackUrl;
  }
  const description = findMeta(['description', 'og:description']);
  const author = findMeta(['author', 'article:author', 'citation_author']);
  let publishedAt = findMeta([
    'article:published_time',
    'publication_date',
    'citation_publication_date',
    'citation_date',
    'date',
    'dc\\.date',
  ]);
  if (!publishedAt) {
    const timeMatch = html.slice(0, 120_000).match(/<time[^>]+datetime=["']([^"']+)["']/i);
    if (timeMatch?.[1]) publishedAt = timeMatch[1].trim();
  }

  const canonicalMatch = headSlice.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
  let canonicalUrl = '';
  if (canonicalMatch?.[1]) {
    try {
      canonicalUrl = new URL(canonicalMatch[1].trim(), fallbackUrl).toString();
    } catch {
      canonicalUrl = '';
    }
  }

  return { title, description, author, publishedAt, canonicalUrl };
}

function convertHtmlTableToMarkdown(tableHtml) {
  const rowMatches = Array.from(tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi));
  if (rowMatches.length === 0) return '';

  const rows = [];
  let maxCols = 0;
  for (const rm of rowMatches.slice(0, 60)) {
    const cellMatches = Array.from(rm[1].matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi));
    if (cellMatches.length === 0) continue;
    const cells = cellMatches.map((cm) => stripTagsToText(cm[2]).replace(/\|/g, '\\|'));
    if (cells.some((c) => c.length > 0)) {
      maxCols = Math.max(maxCols, cells.length);
      rows.push(cells);
    }
  }
  if (rows.length === 0 || maxCols === 0) return '';

  const padRow = (r) => {
    const copy = r.slice(0, maxCols);
    while (copy.length < maxCols) copy.push('');
    return `| ${copy.join(' | ')} |`;
  };

  const lines = [padRow(rows[0]), `| ${Array.from({ length: maxCols }, () => '---').join(' | ')} |`];
  for (let i = 1; i < rows.length; i += 1) {
    lines.push(padRow(rows[i]));
  }
  return `\n\n${lines.join('\n')}\n\n`;
}

export function htmlToStructuredMarkdown(rawHtml) {
  let working = String(rawHtml || '');
  const stripNoise = (s) =>
    s
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style|noscript|svg|canvas|iframe|form|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  working = stripNoise(working);

  const mainMatch =
    working.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
    working.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);

  if (mainMatch && stripTagsToText(mainMatch[1]).length >= 450) {
    working = mainMatch[1];
  } else {
    const bodyMatch = working.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    if (bodyMatch) working = bodyMatch[1];
    working = working.replace(/<(nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  }

  const codeBlocks = [];
  working = working.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => {
    const cleanCode = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
    if (!cleanCode) return '\n';
    const token = `__CODE_BLOCK_${codeBlocks.length}__`;
    codeBlocks.push(`\n\n\`\`\`\n${cleanCode}\n\`\`\`\n\n`);
    return token;
  });

  working = working.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tbl) => convertHtmlTableToMarkdown(tbl));

  working = working.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, inner) => {
    const text = stripTagsToText(inner);
    return text ? `\n\n${'#'.repeat(Number(level))} ${text}\n\n` : '\n';
  });

  working = working.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => {
    const text = stripTagsToText(inner);
    return text ? `\`${text}\`` : '';
  });

  working = working
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|blockquote|ul|ol|dl|dt|dd|tr)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ');

  working = decodeHtmlEntities(working);

  for (let i = 0; i < codeBlocks.length; i += 1) {
    working = working.replace(`__CODE_BLOCK_${i}__`, codeBlocks[i]);
  }

  const cleanedLines = working
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd());

  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function sliceByFocusKeywords(markdown, maxChars, focusKeywords) {
  if (!markdown || markdown.length <= maxChars) {
    return { content: markdown, truncated: false, total_chars: markdown?.length || 0 };
  }

  const keywords = Array.isArray(focusKeywords)
    ? focusKeywords.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)
    : [];

  if (keywords.length === 0) {
    return {
      content: `${markdown.slice(0, maxChars)}\n\n[...Truncated at ${maxChars} of ${markdown.length} chars; pass focus_keywords or higher max_chars_per_url to inspect specific sections...]`,
      truncated: true,
      total_chars: markdown.length,
    };
  }

  const rawSections = markdown.split(/(?=\n#{1,4}\s)/g);
  const sections =
    rawSections.length >= 3
      ? rawSections
      : markdown.split(/\n\n+/).reduce((acc, para) => {
          const last = acc[acc.length - 1];
          if (!last || last.length > 1600) acc.push(para);
          else acc[acc.length - 1] = `${last}\n\n${para}`;
          return acc;
        }, []);

  const headBudget = Math.floor(maxChars * 0.35);
  const intro = markdown.slice(0, headBudget);
  const remainingBudget = maxChars - intro.length - 160;

  const scored = sections
    .map((sec, index) => {
      const lower = sec.toLowerCase();
      let score = 0;
      for (const kw of keywords) {
        let pos = 0;
        while ((pos = lower.indexOf(kw, pos)) !== -1) {
          score += 1;
          pos += kw.length;
        }
      }
      return { index, sec: sec.trim(), score };
    })
    .filter((item) => item.score > 0 && !intro.includes(item.sec.slice(0, Math.min(120, item.sec.length))))
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const picked = [];
  let used = 0;
  for (const item of scored) {
    if (used >= remainingBudget) break;
    const chunk = item.sec.slice(0, Math.max(600, remainingBudget - used));
    picked.push({ index: item.index, text: chunk });
    used += chunk.length + 20;
  }
  picked.sort((a, b) => a.index - b.index);

  if (picked.length === 0) {
    return {
      content: `${markdown.slice(0, maxChars)}\n\n[...Truncated at ${maxChars} of ${markdown.length} chars (no extra matches for focus_keywords)...]`,
      truncated: true,
      total_chars: markdown.length,
    };
  }

  const combined = [
    intro.trimEnd(),
    '\n\n[...Focused sections matching keywords...]\n\n',
    picked.map((p) => p.text).join('\n\n---\n\n'),
  ].join('');

  return {
    content: combined,
    truncated: true,
    total_chars: markdown.length,
  };
}

// ---------------------------------------------------------------------------
// 3. Keyless Open Authoritative Data Connectors
// ---------------------------------------------------------------------------

export function reconstructOpenAlexAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const positions = [];
  for (const [word, idxs] of Object.entries(invertedIndex)) {
    if (!Array.isArray(idxs)) continue;
    for (const pos of idxs) {
      if (Number.isInteger(pos) && pos >= 0 && pos < 5000) {
        positions[pos] = word;
      }
    }
  }
  return positions.filter(Boolean).join(' ').trim();
}

function createOpenConnectors(fetchImpl) {
  async function searchOpenAlex(query, limit = 5) {
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${Math.min(10, Math.max(1, limit))}`;
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': API_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(18_000),
    });
    if (!res.ok) throw new Error(`OpenAlex HTTP ${res.status}`);
    const data = await res.json();
    const works = Array.isArray(data?.results) ? data.results : [];
    return works.map((w) => {
      const primaryUrl =
        w?.open_access?.oa_url ||
        w?.primary_location?.landing_page_url ||
        w?.doi ||
        w?.id;
      const abstractText = reconstructOpenAlexAbstract(w?.abstract_inverted_index);
      const authors = Array.isArray(w?.authorships)
        ? w.authorships
            .slice(0, 5)
            .map((a) => a?.author?.display_name)
            .filter(Boolean)
            .join(', ')
        : '';
      return {
        source: 'openalex',
        authority_tier: 'tier_1_primary',
        title: w?.display_name || w?.title || 'Untitled Work',
        url: primaryUrl,
        doi: w?.doi || null,
        pdf_url: w?.primary_location?.pdf_url || w?.open_access?.oa_url || null,
        published_date: w?.publication_date || String(w?.publication_year || ''),
        venue: w?.primary_location?.source?.display_name || null,
        cited_by_count: w?.cited_by_count ?? 0,
        authors,
        snippet: abstractText ? abstractText.slice(0, 900) : '',
      };
    });
  }

  async function searchArxiv(query, limit = 5) {
    const maxRes = Math.min(10, Math.max(1, limit));
    const url = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(`all:${query}`)}&start=0&max_results=${maxRes}`;
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': API_USER_AGENT },
      signal: AbortSignal.timeout(18_000),
    });
    if (!res.ok) throw new Error(`arXiv HTTP ${res.status}`);
    const xml = await res.text();
    const entries = Array.from(xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi));

    return entries.map((em) => {
      const block = em[1];
      const pick = (tag) => {
        const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
        return m ? decodeHtmlEntities(m[1].replace(/\s+/g, ' ').trim()) : '';
      };
      const idUrl = pick('id').replace(/^http:\/\//i, 'https://');
      const arxivIdMatch = idUrl.match(/arxiv\.org\/abs\/([^\s?#]+)/i);
      const arxivId = arxivIdMatch ? arxivIdMatch[1] : '';
      const authors = Array.from(block.matchAll(/<name>([\s\S]*?)<\/name>/gi))
        .slice(0, 5)
        .map((m) => m[1].trim())
        .join(', ');

      return {
        source: 'arxiv',
        authority_tier: 'tier_1_primary',
        title: pick('title'),
        url: idUrl,
        html_fulltext_url: arxivId ? `https://arxiv.org/html/${arxivId}` : null,
        pdf_url: arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : null,
        published_date: pick('published').slice(0, 10),
        updated_date: pick('updated').slice(0, 10),
        authors,
        snippet: pick('summary').slice(0, 950),
      };
    });
  }

  async function searchGitHubRepos(query, limit = 5) {
    const perPage = Math.min(10, Math.max(1, limit));
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=${perPage}`;
    const res = await fetchImpl(url, {
      headers: {
        'User-Agent': API_USER_AGENT,
        Accept: 'application/vnd.github+json',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`GitHub Search HTTP ${res.status}`);
    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];
    return items.map((repo) => ({
      source: 'github',
      authority_tier: 'tier_1_or_2_authoritative',
      title: `${repo.full_name} (★${repo.stargazers_count})`,
      url: repo.html_url,
      published_date: (repo.pushed_at || repo.updated_at || '').slice(0, 10),
      stars: repo.stargazers_count,
      language: repo.language,
      license: repo.license?.spdx_id || null,
      snippet: repo.description || '',
    }));
  }

  async function searchHackerNews(query, limit = 5) {
    const hitsPerPage = Math.min(10, Math.max(1, limit));
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=${hitsPerPage}`;
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': API_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HN Algolia HTTP ${res.status}`);
    const data = await res.json();
    const hits = Array.isArray(data?.hits) ? data.hits : [];
    return hits.map((h) => {
      const discussionUrl = `https://news.ycombinator.com/item?id=${h.objectID}`;
      const targetUrl = h.url || discussionUrl;
      return {
        source: 'hackernews',
        authority_tier: classifySourceTier(targetUrl),
        title: h.title || 'HN Discussion',
        url: targetUrl,
        hn_discussion_url: discussionUrl,
        published_date: (h.created_at || '').slice(0, 10),
        points: h.points ?? 0,
        num_comments: h.num_comments ?? 0,
        snippet: `HN score ${h.points ?? 0}, ${h.num_comments ?? 0} comments. Discussion: ${discussionUrl}`,
      };
    });
  }

  async function searchWikipedia(query, limit = 4, lang = 'en') {
    const safeLang = /^[a-z]{2,3}$/i.test(lang || '') ? lang.toLowerCase() : 'en';
    const srlimit = Math.min(8, Math.max(1, limit));
    const url = `https://${safeLang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${srlimit}&format=json`;
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': API_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
    const data = await res.json();
    const items = Array.isArray(data?.query?.search) ? data.query.search : [];
    return items.map((item) => ({
      source: `wikipedia-${safeLang}`,
      authority_tier: 'tier_2_reference',
      title: item.title,
      url: `https://${safeLang}.wikipedia.org/wiki/${encodeURIComponent(String(item.title).replace(/ /g, '_'))}`,
      published_date: (item.timestamp || '').slice(0, 10),
      snippet: stripTagsToText(item.snippet),
    }));
  }

  return {
    openalex: searchOpenAlex,
    arxiv: searchArxiv,
    github: searchGitHubRepos,
    hackernews: searchHackerNews,
    wikipedia: (q, lim) => searchWikipedia(q, lim, 'en'),
    wikipedia_zh: (q, lim) => searchWikipedia(q, lim, 'zh'),
  };
}

// ---------------------------------------------------------------------------
// 4. Full-Document Reader (`read_urls_full`) — HTML / PDF / arXiv / GitHub
// ---------------------------------------------------------------------------

function extractPdfWithPoppler(pdfBuffer, env = process.env) {
  const pdfToTextBin = detectPdfToTextPath(env);
  if (!pdfToTextBin) {
    throw new Error('Local pdftotext binary not found; cannot extract binary PDF payload.');
  }
  const id = crypto.randomUUID();
  const tmpPdf = path.join(os.tmpdir(), `deep-research-${id}.pdf`);
  const tmpTxt = path.join(os.tmpdir(), `deep-research-${id}.txt`);
  try {
    fs.writeFileSync(tmpPdf, pdfBuffer, { mode: 0o600 });
    execFileSync(pdfToTextBin, ['-layout', '-nopgbrk', tmpPdf, tmpTxt], {
      timeout: 15_000,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const text = fs.existsSync(tmpTxt) ? fs.readFileSync(tmpTxt, 'utf8') : '';
    return text
      .split(/\r?\n/)
      .map((l) => l.replace(/[ \t]+$/g, ''))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } finally {
    try {
      if (fs.existsSync(tmpPdf)) fs.unlinkSync(tmpPdf);
    } catch {}
    try {
      if (fs.existsSync(tmpTxt)) fs.unlinkSync(tmpTxt);
    } catch {}
  }
}

export const CORE_TOOLS = [
  {
    name: 'research_env_status',
    description:
      'Check local keyless research runtime status (Node version, pdftotext PDF extractor availability, YDDM vs Keyless Degraded Mode status, and optional network reachability to open primary databases). Requires ZERO API keys.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        verify_network: {
          type: 'boolean',
          description: 'Set true to run lightweight reachability probes against OpenAlex and HN Algolia.',
        },
      },
    },
  },
  {
    name: 'resolve_urls',
    description:
      'Unwrap redirect URLs (such as grounding redirect URLs returned by built-in search_web) into canonical destination URLs, verify HTTP reachability, extract page titles/dates, and classify source authority (tier_1_primary vs tier_3_general_web).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['urls'],
      properties: {
        urls: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: { type: 'string' },
          description: '1 to 20 HTTP(S) URLs (including redirect links) to unwrap and classify.',
        },
      },
    },
  },
  {
    name: 'open_source_search',
    description:
      'Keyless primary-source search across authoritative open databases: OpenAlex (250M+ academic papers with citation counts, abstracts & OA PDF links), arXiv (preprints with full-text HTML/PDF links), GitHub (repositories & star metrics), Hacker News (engineering field reports), and Wikipedia.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description: 'Focused search keywords (prefer concise English technical/entity terms for OpenAlex/arXiv/GitHub/HN).',
        },
        sources: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['openalex', 'arxiv', 'github', 'hackernews', 'wikipedia', 'wikipedia_zh'],
          },
          description: 'Open databases to query concurrently. Defaults to ["openalex", "arxiv", "github", "hackernews"].',
        },
        limit_per_source: {
          type: 'integer',
          minimum: 1,
          maximum: 8,
          description: 'Max items per source (1–8, default 4).',
        },
      },
    },
  },
  {
    name: 'batch_open_search',
    description:
      'Execute 2 to 6 decomposed sub-question queries concurrently across keyless open primary databases (OpenAlex, arXiv, GitHub, Hacker News, Wikipedia), returning grouped results and a deduplicated master_sources ledger.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['sub_questions'],
      properties: {
        sub_questions: {
          type: 'array',
          minItems: 1,
          maxItems: 6,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['query'],
            properties: {
              id: { type: 'string', description: 'Short sub-question ID (e.g., SQ1).' },
              query: { type: 'string', description: 'Concise search query keywords.' },
              sources: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: ['openalex', 'arxiv', 'github', 'hackernews', 'wikipedia', 'wikipedia_zh'],
                },
              },
            },
          },
        },
        sources: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['openalex', 'arxiv', 'github', 'hackernews', 'wikipedia', 'wikipedia_zh'],
          },
          description: 'Default sources when not overridden per sub-question.',
        },
        limit_per_source: {
          type: 'integer',
          minimum: 1,
          maximum: 6,
          description: 'Max items per source per sub-question (default 3).',
        },
      },
    },
  },
  {
    name: 'read_urls_full',
    description:
      'Keyless full-document primary source reader (replaces url_context). Fetches 1 to 8 public URLs and extracts clean structured Markdown: preserves HTML headings & quantitative tables, extracts PDF text via pdftotext, upgrades arXiv links to full-text HTML/PDF, and fetches raw GitHub READMEs/files. Supports focus_keywords section slicing.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['urls'],
      properties: {
        urls: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: { type: 'string' },
          description: '1 to 8 authoritative HTTP(S) URLs (HTML pages, PDF links, arXiv papers, or GitHub URLs) to read in full.',
        },
        focus_keywords: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional keywords/metric terms used to prioritize relevant sections when a document exceeds max_chars_per_url.',
        },
        max_chars_per_url: {
          type: 'integer',
          minimum: 2000,
          maximum: 60000,
          description: 'Character budget per URL (default 18000 for Standard mode; increase up to 45000 in Max mode).',
        },
      },
    },
  },
];

// ---------------------------------------------------------------------------
// 5. Server Runtime Factory (supports test DI and --no-yddm degraded mode)
// ---------------------------------------------------------------------------

export function createResearchServerRuntime({
  argv = process.argv,
  env = process.env,
  fetchImpl = fetch,
  yddmHandlers = YDDM_TOOL_HANDLERS,
} = {}) {
  const yddmRuntime = resolveYddmRuntimeConfig(argv, env);
  const SOURCE_RUNNERS = createOpenConnectors(fetchImpl);

  async function fetchStreamBounded(url, maxBytes, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, extraHeaders = {}) {
    assertPublicHttpUrl(url);
    const res = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/pdf,text/plain,text/markdown;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8',
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.url) {
      assertPublicHttpUrl(res.url);
    }

    const chunks = [];
    let received = 0;
    let streamTruncated = false;

    if (res.body) {
      for await (const chunk of res.body) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (received + buf.length > maxBytes) {
          chunks.push(buf.subarray(0, Math.max(0, maxBytes - received)));
          streamTruncated = true;
          break;
        }
        chunks.push(buf);
        received += buf.length;
      }
    }

    return {
      status: res.status,
      ok: res.ok,
      finalUrl: res.url || url,
      contentType: String(res.headers.get('content-type') || '').toLowerCase(),
      headers: res.headers,
      buffer: Buffer.concat(chunks),
      streamTruncated,
    };
  }

  async function tryReadGitHubSpecial(parsedUrl) {
    const host = parsedUrl.hostname.toLowerCase();
    if (host !== 'github.com') return null;

    const parts = parsedUrl.pathname.split('/').filter(Boolean);
    if (parts.length >= 5 && parts[2] === 'blob') {
      const [owner, repo, , branch, ...filePath] = parts;
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath.join('/')}`;
      const fetched = await fetchStreamBounded(rawUrl, 2 * 1024 * 1024, 18_000);
      if (fetched.ok) {
        return {
          title: `${owner}/${repo}: ${filePath.join('/')}`,
          finalUrl: parsedUrl.toString(),
          contentFormat: 'github_raw_file',
          markdown: fetched.buffer.toString('utf8'),
        };
      }
    }

    if (parts.length === 2) {
      const [owner, repo] = parts;
      const [metaRes, readmeRes] = await Promise.allSettled([
        fetchImpl(`https://api.github.com/repos/${owner}/${repo}`, {
          headers: { 'User-Agent': API_USER_AGENT, Accept: 'application/vnd.github+json' },
          signal: AbortSignal.timeout(12_000),
        }),
        fetchImpl(`https://api.github.com/repos/${owner}/${repo}/readme`, {
          headers: { 'User-Agent': API_USER_AGENT, Accept: 'application/vnd.github.raw+json' },
          signal: AbortSignal.timeout(15_000),
        }),
      ]);

      let headerMd = '';
      let title = `${owner}/${repo}`;
      if (metaRes.status === 'fulfilled' && metaRes.value.ok) {
        const m = await metaRes.value.json();
        title = `${m.full_name} (★${m.stargazers_count})`;
        headerMd = [
          `# ${m.full_name}`,
          `- **Stars**: ${m.stargazers_count} | **Forks**: ${m.forks_count} | **Open Issues**: ${m.open_issues_count}`,
          `- **Language**: ${m.language || 'N/A'} | **License**: ${m.license?.spdx_id || 'N/A'} | **Last Push**: ${m.pushed_at || 'N/A'}`,
          m.description ? `- **Description**: ${m.description}` : '',
          '',
        ]
          .filter(Boolean)
          .join('\n');
      }
      if (readmeRes.status === 'fulfilled' && readmeRes.value.ok) {
        const readmeText = await readmeRes.value.text();
        return {
          title,
          finalUrl: parsedUrl.toString(),
          contentFormat: 'github_repo_readme',
          markdown: `${headerMd}\n${readmeText}`.trim(),
        };
      }
    }

    return null;
  }

  async function readSingleUrlFull(rawUrl, { maxChars = 18_000, focusKeywords = [] } = {}) {
    const initialParsed = assertPublicHttpUrl(rawUrl);

    let targetUrl = initialParsed.toString();
    const arxivAbsMatch = targetUrl.match(/^https?:\/\/arxiv\.org\/abs\/([^\s?#]+)/i);
    if (arxivAbsMatch) {
      const arxivId = arxivAbsMatch[1];
      try {
        const htmlTry = await fetchStreamBounded(`https://arxiv.org/html/${arxivId}`, MAX_HTML_BYTES, 20_000);
        if (htmlTry.ok && htmlTry.contentType.includes('text/html')) {
          const md = htmlToStructuredMarkdown(htmlTry.buffer.toString('utf8'));
          if (md.length > 1500) {
            const meta = extractHtmlMetadata(htmlTry.buffer.toString('utf8'), htmlTry.finalUrl);
            const sliced = sliceByFocusKeywords(md, maxChars, focusKeywords);
            return {
              requested_url: rawUrl,
              final_url: `https://arxiv.org/abs/${arxivId}`,
              fulltext_source: htmlTry.finalUrl,
              status: 'ok',
              http_status: htmlTry.status,
              authority_tier: 'tier_1_primary',
              content_format: 'arxiv_html_fulltext',
              title: meta.title || `arXiv:${arxivId}`,
              author: meta.author || null,
              published_date: meta.publishedAt || null,
              ...sliced,
            };
          }
        }
      } catch {
        // Fall through to PDF fulltext
      }
      if (detectPdfToTextPath(env)) {
        targetUrl = `https://arxiv.org/pdf/${arxivId}.pdf`;
      }
    }

    const ghDirect = await tryReadGitHubSpecial(new URL(targetUrl)).catch(() => null);
    if (ghDirect) {
      const sliced = sliceByFocusKeywords(ghDirect.markdown, maxChars, focusKeywords);
      return {
        requested_url: rawUrl,
        final_url: ghDirect.finalUrl,
        status: 'ok',
        http_status: 200,
        authority_tier: classifySourceTier(ghDirect.finalUrl),
        content_format: ghDirect.contentFormat,
        title: ghDirect.title,
        ...sliced,
      };
    }

    const isLikelyPdf = /\.pdf($|\?)/i.test(targetUrl);
    const fetched = await fetchStreamBounded(
      targetUrl,
      isLikelyPdf ? MAX_PDF_BYTES : MAX_HTML_BYTES,
      DEFAULT_FETCH_TIMEOUT_MS
    );

    if (fetched.finalUrl && fetched.finalUrl !== targetUrl) {
      const ghAfterRedirect = await tryReadGitHubSpecial(new URL(fetched.finalUrl)).catch(() => null);
      if (ghAfterRedirect) {
        const sliced = sliceByFocusKeywords(ghAfterRedirect.markdown, maxChars, focusKeywords);
        return {
          requested_url: rawUrl,
          final_url: ghAfterRedirect.finalUrl,
          status: 'ok',
          http_status: 200,
          authority_tier: classifySourceTier(ghAfterRedirect.finalUrl),
          content_format: ghAfterRedirect.contentFormat,
          title: ghAfterRedirect.title,
          ...sliced,
        };
      }
    }

    const isPdfPayload =
      fetched.contentType.includes('application/pdf') ||
      fetched.buffer.subarray(0, 5).toString('ascii') === '%PDF-';

    if (isPdfPayload) {
      if (!fetched.ok) {
        return {
          requested_url: rawUrl,
          final_url: fetched.finalUrl,
          status: 'http_error',
          http_status: fetched.status,
          authority_tier: classifySourceTier(fetched.finalUrl),
          error: `HTTP ${fetched.status} while downloading PDF`,
        };
      }
      const pdfText = extractPdfWithPoppler(fetched.buffer, env);
      const firstNonEmpty =
        pdfText.split('\n').find((l) => l.trim().length > 4)?.trim() || path.basename(new URL(fetched.finalUrl).pathname);
      const sliced = sliceByFocusKeywords(pdfText, maxChars, focusKeywords);
      return {
        requested_url: rawUrl,
        final_url: fetched.finalUrl,
        status: 'ok',
        http_status: fetched.status,
        authority_tier: classifySourceTier(fetched.finalUrl),
        content_format: 'pdf_pdftotext',
        title: firstNonEmpty.slice(0, 180),
        ...sliced,
      };
    }

    const rawText = fetched.buffer.toString('utf8');
    const gateReason = detectChallengeOrGate(fetched.status, rawText, fetched.headers);
    if (gateReason) {
      return {
        requested_url: rawUrl,
        final_url: fetched.finalUrl,
        status: 'blocked_by_gate',
        http_status: fetched.status,
        authority_tier: classifySourceTier(fetched.finalUrl),
        gate_reason: gateReason,
        guidance:
          'Target is protected by an access control, paywall, or anti-bot verification gate. Do NOT attempt to bypass it; locate an alternate official source or record this limitation in Confidence & Gaps.',
      };
    }

    if (!fetched.ok) {
      return {
        requested_url: rawUrl,
        final_url: fetched.finalUrl,
        status: 'http_error',
        http_status: fetched.status,
        authority_tier: classifySourceTier(fetched.finalUrl),
        error: `HTTP ${fetched.status}`,
      };
    }

    if (
      fetched.contentType.includes('text/plain') ||
      fetched.contentType.includes('text/markdown') ||
      fetched.contentType.includes('application/json')
    ) {
      const sliced = sliceByFocusKeywords(rawText.trim(), maxChars, focusKeywords);
      return {
        requested_url: rawUrl,
        final_url: fetched.finalUrl,
        status: 'ok',
        http_status: fetched.status,
        authority_tier: classifySourceTier(fetched.finalUrl),
        content_format: fetched.contentType.split(';')[0] || 'text/plain',
        title: path.basename(new URL(fetched.finalUrl).pathname) || fetched.finalUrl,
        ...sliced,
      };
    }

    const meta = extractHtmlMetadata(rawText, fetched.finalUrl);
    const canonicalFinalUrl = meta.canonicalUrl || fetched.finalUrl;
    const markdown = htmlToStructuredMarkdown(rawText);
    const needsBrowserRender =
      markdown.length < 260 &&
      (/id=["'](root|app|__next)["']/i.test(rawText) || /window\.__INITIAL_STATE__|__NEXT_DATA__/i.test(rawText));

    const sliced = sliceByFocusKeywords(markdown, maxChars, focusKeywords);
    return {
      requested_url: rawUrl,
      final_url: canonicalFinalUrl,
      status: needsBrowserRender ? 'sparse_js_shell' : 'ok',
      http_status: fetched.status,
      authority_tier: classifySourceTier(canonicalFinalUrl),
      content_format: 'html_to_markdown',
      title: meta.title || canonicalFinalUrl,
      author: meta.author || null,
      published_date: meta.publishedAt || null,
      description: meta.description || null,
      needs_browser_render: needsBrowserRender,
      ...(needsBrowserRender
        ? {
            guidance:
              'Page returned an unrendered client-side JS shell. In Max mode (if critical), you may render it via host browser tools unless gated by login/CAPTCHA.',
          }
        : {}),
      ...sliced,
    };
  }

  async function toolResearchEnvStatus(args = {}) {
    const pdfBin = detectPdfToTextPath(env);
    const currentRuntime = resolveYddmRuntimeConfig(argv, env);
    const yddmCred = currentRuntime.credInfo;

    let mode = 'keyless_standard_plus_degraded_max_no_yddm_key';
    let yddmMode = 'unconfigured_fallback';
    let recommendedMaxStrategy = 'keyless_degraded_open_web_only';

    if (currentRuntime.yddmDisabled) {
      mode = 'keyless_degraded_open_web_only';
      yddmMode = 'disabled';
    } else if (yddmCred.configured) {
      mode = 'keyless_standard_plus_max_only_yddm_paid';
      yddmMode = 'enabled';
      recommendedMaxStrategy = 'full_yddm_plus_open_web';
    }

    const base = {
      server_version: SERVER_VERSION,
      mode,
      yddm_mode: yddmMode,
      recommended_max_strategy: recommendedMaxStrategy,
      requires_api_key_for_standard: false,
      node_version: process.version,
      pdftotext_available: Boolean(pdfBin),
      pdftotext_path: pdfBin,
      open_connectors: Object.keys(SOURCE_RUNNERS),
      yddm_max_only_connector: {
        configured: yddmCred.configured,
        disabled: currentRuntime.yddmDisabled,
        ...(currentRuntime.yddmDisabled ? { disable_reason: currentRuntime.reason } : {}),
        policy: currentRuntime.yddmDisabled ? 'DISABLED_KEYLESS_DEGRADED_MODE' : 'STRICTLY_MAX_MODE_ONLY',
        degraded_fallback_ready: true,
      },
    };

    if (args.verify_network) {
      const checks = await Promise.allSettled([
        fetchImpl('https://api.openalex.org/works?per-page=1', {
          headers: { 'User-Agent': API_USER_AGENT },
          signal: AbortSignal.timeout(8000),
        }),
        fetchImpl('https://hn.algolia.com/api/v1/search?query=test&hitsPerPage=1', {
          headers: { 'User-Agent': API_USER_AGENT },
          signal: AbortSignal.timeout(8000),
        }),
      ]);
      base.network_probes = {
        openalex: checks[0].status === 'fulfilled' && checks[0].value.ok ? 'ok' : 'unreachable',
        hackernews: checks[1].status === 'fulfilled' && checks[1].value.ok ? 'ok' : 'unreachable',
      };
    }

    return base;
  }

  async function toolResolveUrls(args = {}) {
    const urls = Array.isArray(args.urls)
      ? args.urls.map((u) => String(u || '').trim()).filter(Boolean)
      : [];
    if (urls.length === 0 || urls.length > 20) {
      throw new Error('Parameter "urls" must contain between 1 and 20 HTTP(S) URLs.');
    }

    const concurrency = 5;
    const results = new Array(urls.length);
    let idx = 0;

    async function worker() {
      while (idx < urls.length) {
        const i = idx;
        idx += 1;
        const u = urls[i];
        try {
          const fetched = await fetchStreamBounded(u, 96 * 1024, 14_000);
          const isPdf = fetched.contentType.includes('application/pdf');
          const snippetHtml = isPdf ? '' : fetched.buffer.toString('utf8');
          const meta = isPdf
            ? { title: path.basename(new URL(fetched.finalUrl).pathname) }
            : extractHtmlMetadata(snippetHtml, fetched.finalUrl);
          const resolvedUrl = meta.canonicalUrl || fetched.finalUrl;
          const gate = isPdf ? null : detectChallengeOrGate(fetched.status, snippetHtml, fetched.headers);
          results[i] = {
            input_url: u,
            resolved_url: resolvedUrl,
            http_status: fetched.status,
            reachable: fetched.ok && !gate,
            blocked_by_gate: Boolean(gate),
            content_type: fetched.contentType.split(';')[0] || 'unknown',
            authority_tier: classifySourceTier(resolvedUrl),
            title: meta.title || resolvedUrl,
            published_date: meta.publishedAt || null,
          };
        } catch (err) {
          results[i] = {
            input_url: u,
            resolved_url: u,
            reachable: false,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, () => worker()));
    return {
      total: urls.length,
      reachable_count: results.filter((r) => r?.reachable).length,
      results,
    };
  }

  async function toolOpenSourceSearch(args = {}) {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (!query) {
      throw new Error('Parameter "query" is required.');
    }
    const requestedSources =
      Array.isArray(args.sources) && args.sources.length > 0
        ? args.sources.filter((s) => Object.hasOwn(SOURCE_RUNNERS, s))
        : ['openalex', 'arxiv', 'github', 'hackernews'];

    if (requestedSources.length === 0) {
      throw new Error(`No valid sources selected. Supported: ${Object.keys(SOURCE_RUNNERS).join(', ')}`);
    }

    const limitPerSource = Math.min(8, Math.max(1, Number(args.limit_per_source) || 4));
    const settled = await Promise.allSettled(
      requestedSources.map(async (src) => ({
        source: src,
        items: await SOURCE_RUNNERS[src](query, limitPerSource),
      }))
    );

    const items = [];
    const errors = [];
    const seenUrls = new Set();

    for (let i = 0; i < settled.length; i += 1) {
      const s = settled[i];
      const srcName = requestedSources[i];
      if (s.status === 'fulfilled') {
        for (const item of s.value.items) {
          if (!item?.url || seenUrls.has(item.url)) continue;
          seenUrls.add(item.url);
          items.push(item);
        }
      } else {
        errors.push({ source: srcName, error: s.reason?.message || String(s.reason) });
      }
    }

    return {
      query,
      sources_queried: requestedSources,
      total_results: items.length,
      results: items,
      ...(errors.length > 0 ? { partial_errors: errors } : {}),
    };
  }

  async function toolBatchOpenSearch(args = {}) {
    const subQuestions = Array.isArray(args.sub_questions) ? args.sub_questions : [];
    if (subQuestions.length === 0 || subQuestions.length > 6) {
      throw new Error('Parameter "sub_questions" must contain 1 to 6 items.');
    }

    const concurrency = Math.min(3, Math.max(1, Number(args.concurrency) || 3));
    const defaultSources =
      Array.isArray(args.sources) && args.sources.length > 0
        ? args.sources
        : ['openalex', 'arxiv', 'github', 'hackernews'];
    const limitPerSource = Math.min(6, Math.max(1, Number(args.limit_per_source) || 3));

    const results = new Array(subQuestions.length);
    let cursor = 0;

    async function worker() {
      while (cursor < subQuestions.length) {
        const idx = cursor;
        cursor += 1;
        const sq = subQuestions[idx];
        const id = sq?.id || `SQ${idx + 1}`;
        const query = typeof sq === 'string' ? sq.trim() : String(sq?.query || sq?.question || '').trim();
        const sources = Array.isArray(sq?.sources) && sq.sources.length > 0 ? sq.sources : defaultSources;

        if (!query) {
          results[idx] = { id, status: 'error', error: 'Empty query' };
          continue;
        }

        try {
          const res = await toolOpenSourceSearch({
            query,
            sources,
            limit_per_source: limitPerSource,
          });
          results[idx] = {
            id,
            query,
            status: 'ok',
            ...res,
          };
        } catch (err) {
          results[idx] = {
            id,
            query,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, subQuestions.length) }, () => worker()));

    const masterMap = new Map();
    for (const r of results) {
      if (!Array.isArray(r?.results)) continue;
      for (const item of r.results) {
        if (!item?.url) continue;
        if (!masterMap.has(item.url)) {
          masterMap.set(item.url, {
            master_id: `M${masterMap.size + 1}`,
            title: item.title,
            url: item.url,
            pdf_url: item.pdf_url || null,
            source: item.source,
            authority_tier: item.authority_tier,
            published_date: item.published_date || null,
            cited_by_count: item.cited_by_count ?? null,
            referenced_by: [r.id],
          });
        } else {
          const existing = masterMap.get(item.url);
          if (!existing.referenced_by.includes(r.id)) existing.referenced_by.push(r.id);
        }
      }
    }

    return {
      sub_question_count: subQuestions.length,
      results,
      master_sources: Array.from(masterMap.values()),
    };
  }

  async function toolReadUrlsFull(args = {}) {
    const urls = Array.isArray(args.urls)
      ? args.urls.map((u) => String(u || '').trim()).filter(Boolean)
      : [];
    if (urls.length === 0 || urls.length > 8) {
      throw new Error('Parameter "urls" must contain between 1 and 8 HTTP(S) URLs.');
    }

    const maxChars = Math.min(60_000, Math.max(2000, Number(args.max_chars_per_url) || 18_000));
    const focusKeywords = Array.isArray(args.focus_keywords) ? args.focus_keywords : [];
    const concurrency = Math.min(4, urls.length);
    const documents = new Array(urls.length);
    let cursor = 0;

    async function worker() {
      while (cursor < urls.length) {
        const idx = cursor;
        cursor += 1;
        const u = urls[idx];
        try {
          documents[idx] = await readSingleUrlFull(u, { maxChars, focusKeywords });
        } catch (err) {
          documents[idx] = {
            requested_url: u,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    return {
      requested_count: urls.length,
      ok_count: documents.filter((d) => d?.status === 'ok').length,
      documents,
    };
  }

  const tools = yddmRuntime.yddmDisabled ? [...CORE_TOOLS] : [...CORE_TOOLS, ...YDDM_TOOLS];
  const handlers = {
    research_env_status: toolResearchEnvStatus,
    resolve_urls: toolResolveUrls,
    open_source_search: toolOpenSourceSearch,
    batch_open_search: toolBatchOpenSearch,
    read_urls_full: toolReadUrlsFull,
    ...(yddmRuntime.yddmDisabled ? {} : yddmHandlers),
  };

  return { tools, handlers, yddmRuntime };
}

// ---------------------------------------------------------------------------
// 6. CLI Direct Mode & Dual-Framing MCP JSON-RPC 2.0 Stdio Server
// ---------------------------------------------------------------------------

async function runCliMode(argv, runtime) {
  const filteredArgs = argv.filter((a) => a !== '--no-yddm');
  const toolName = filteredArgs[0];
  const rawJson = filteredArgs[1] || '{}';

  if (!toolName || toolName === '--help' || toolName === '-h') {
    process.stdout.write(
      `${JSON.stringify(
        {
          usage: "node local-research-mcp.mjs [--no-yddm] --cli <tool_name> '<json_args>'",
          yddm_disabled: runtime.yddmRuntime.yddmDisabled,
          available_tools: runtime.tools.map((t) => ({ name: t.name, description: t.description })),
        },
        null,
        2
      )}\n`
    );
    process.exit(0);
  }

  const handler = runtime.handlers[toolName];
  if (!handler) {
    process.stderr.write(`Unknown or disabled tool "${toolName}". Available: ${Object.keys(runtime.handlers).join(', ')}\n`);
    process.exit(2);
  }

  let parsedArgs;
  try {
    parsedArgs = JSON.parse(rawJson);
  } catch (err) {
    process.stderr.write(`Invalid JSON arguments: ${err.message}\n`);
    process.exit(2);
  }

  try {
    const out = await handler(parsedArgs);
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    process.exit(0);
  } catch (err) {
    process.stderr.write(`${JSON.stringify({ error: err instanceof Error ? err.message : String(err) }, null, 2)}\n`);
    process.exit(1);
  }
}

function startStdioServer(runtime) {
  let useContentLengthFraming = false;
  let inFlight = 0;
  let stdinEnded = false;
  let buffer = Buffer.alloc(0);

  function sendRpcMessage(payload) {
    const serialized = JSON.stringify(payload);
    if (useContentLengthFraming) {
      const byteLen = Buffer.byteLength(serialized, 'utf8');
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${serialized}`);
    } else {
      process.stdout.write(`${serialized}\n`);
    }
  }

  function makeError(id, code, message) {
    return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
  }

  async function handleRpcRequest(msg) {
    if (!msg || typeof msg !== 'object') return;
    const isNotification = !Object.hasOwn(msg, 'id') || msg.id === undefined;

    if (msg.method === 'initialize') {
      const clientVersion = msg.params?.protocolVersion;
      const supported = ['2025-06-18', '2025-03-26', '2024-11-05'];
      const negotiated = supported.includes(clientVersion) ? clientVersion : '2025-03-26';
      sendRpcMessage({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          protocolVersion: negotiated,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        },
      });
      return;
    }

    if (isNotification) return;

    if (msg.method === 'ping') {
      sendRpcMessage({ jsonrpc: '2.0', id: msg.id, result: {} });
      return;
    }

    if (msg.method === 'tools/list') {
      sendRpcMessage({ jsonrpc: '2.0', id: msg.id, result: { tools: runtime.tools } });
      return;
    }

    if (msg.method === 'resources/list') {
      sendRpcMessage({ jsonrpc: '2.0', id: msg.id, result: { resources: [] } });
      return;
    }

    if (msg.method === 'prompts/list') {
      sendRpcMessage({ jsonrpc: '2.0', id: msg.id, result: { prompts: [] } });
      return;
    }

    if (msg.method === 'tools/call') {
      const toolName = msg.params?.name;
      const toolArgs = msg.params?.arguments ?? {};
      const handler = runtime.handlers[toolName];

      if (!handler) {
        sendRpcMessage(makeError(msg.id, -32602, `Unknown tool: ${String(toolName)}`));
        return;
      }

      try {
        const resultObj = await handler(toolArgs);
        sendRpcMessage({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(resultObj, null, 2) }],
            isError: false,
          },
        });
      } catch (err) {
        sendRpcMessage({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  { status: 'error', tool: toolName, error: err instanceof Error ? err.message : String(err) },
                  null,
                  2
                ),
              },
            ],
            isError: true,
          },
        });
      }
      return;
    }

    sendRpcMessage(makeError(msg.id, -32601, `Method not found: ${String(msg.method)}`));
  }

  function maybeShutdown() {
    if (stdinEnded && inFlight === 0) process.exit(0);
  }

  function dispatchParsedPayload(parsed) {
    const run = async () => {
      inFlight += 1;
      try {
        if (Array.isArray(parsed)) {
          for (const item of parsed) await handleRpcRequest(item);
        } else {
          await handleRpcRequest(parsed);
        }
      } catch (err) {
        if (parsed && !Array.isArray(parsed) && Object.hasOwn(parsed, 'id')) {
          sendRpcMessage(makeError(parsed.id, -32603, err instanceof Error ? err.message : String(err)));
        }
      } finally {
        inFlight -= 1;
        maybeShutdown();
      }
    };
    void run();
  }

  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')]);

    while (buffer.length > 0) {
      let leadIdx = 0;
      while (
        leadIdx < buffer.length &&
        (buffer[leadIdx] === 0x0d || buffer[leadIdx] === 0x0a || buffer[leadIdx] === 0x20 || buffer[leadIdx] === 0x09)
      ) {
        leadIdx += 1;
      }
      if (leadIdx > 0) buffer = buffer.subarray(leadIdx);
      if (buffer.length === 0) break;

      const preview = buffer.subarray(0, Math.min(buffer.length, 32)).toString('ascii');
      if (/^Content-Length:/i.test(preview)) {
        useContentLengthFraming = true;
        const headerEnd = buffer.indexOf('\r\n\r\n');
        const altEnd = headerEnd === -1 ? buffer.indexOf('\n\n') : -1;
        const sepIdx = headerEnd !== -1 ? headerEnd : altEnd;
        const sepLen = headerEnd !== -1 ? 4 : 2;
        if (sepIdx === -1) break;

        const headerStr = buffer.subarray(0, sepIdx).toString('ascii');
        const match = headerStr.match(/Content-Length:\s*(\d+)/i);
        if (!match) {
          buffer = buffer.subarray(sepIdx + sepLen);
          continue;
        }
        const contentLen = Number(match[1]);
        const bodyStart = sepIdx + sepLen;
        if (buffer.length < bodyStart + contentLen) break;

        const jsonStr = buffer.subarray(bodyStart, bodyStart + contentLen).toString('utf8');
        buffer = buffer.subarray(bodyStart + contentLen);
        try {
          dispatchParsedPayload(JSON.parse(jsonStr));
        } catch {}
      } else {
        const nlIdx = buffer.indexOf(0x0a);
        if (nlIdx === -1) break;
        const lineStr = buffer.subarray(0, nlIdx).toString('utf8').trim();
        buffer = buffer.subarray(nlIdx + 1);
        if (!lineStr) continue;
        try {
          dispatchParsedPayload(JSON.parse(lineStr));
        } catch {}
      }
    }
  });

  process.stdin.on('end', () => {
    stdinEnded = true;
    maybeShutdown();
  });
}

function isMainEntry() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isMainEntry()) {
  const runtime = createResearchServerRuntime();
  const cliIdx = process.argv.indexOf('--cli');
  if (cliIdx !== -1) {
    void runCliMode(process.argv.slice(cliIdx + 1), runtime);
  } else {
    startStdioServer(runtime);
  }
}
