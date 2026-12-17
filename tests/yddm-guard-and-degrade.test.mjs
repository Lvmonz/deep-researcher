import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createYddmHandlers,
  distillDrilldownPayload,
  parseBilibiliSearch,
  parseRedditSearch,
  parseTwitterSearch,
  parseXiaohongshuSearch,
  parseZhihuSearch,
  resolveYddmRuntimeConfig,
} from '../skills/deep-researcher/scripts/yddm-max-tools.mjs';

test('Cost guard rejects confirm_max_mode !== true even when unconfigured or disabled', async () => {
  const handlers = createYddmHandlers({
    getRuntimeConfig: () => ({
      yddmDisabled: true,
      reason: 'test',
      credInfo: { configured: false, source: null, apiKey: null },
    }),
  });

  await assert.rejects(() => handlers.yddm_omni_search({ platforms: ['zhihu'], query: 'ai' }), /COST_GUARD_REFUSED/);
  await assert.rejects(
    () => handlers.yddm_content_drilldown({ platform: 'zhihu', action: 'detail', item_id: '123' }),
    /COST_GUARD_REFUSED/
  );
  await assert.rejects(() => handlers.yddm_raw_endpoint({ path: '/weibo/hot_search' }), /COST_GUARD_REFUSED/);
});

test('Degraded mode errors clearly when confirm_max_mode=true but key is missing or YDDM disabled', async () => {
  const unconfigured = createYddmHandlers({
    getRuntimeConfig: () => ({
      yddmDisabled: false,
      reason: 'auto',
      credInfo: { configured: false, source: null, apiKey: null },
    }),
  });
  const acctMissing = await unconfigured.yddm_account_status();
  assert.equal(acctMissing.configured, false);
  assert.equal(acctMissing.status, 'missing_credentials');
  assert.equal(acctMissing.degraded_fallback_ready, true);
  await assert.rejects(
    () => unconfigured.yddm_omni_search({ confirm_max_mode: true, platforms: ['zhihu'], query: 'test' }),
    /YDDM_UNCONFIGURED_DEGRADED/
  );

  const disabled = createYddmHandlers({
    getRuntimeConfig: () => ({
      yddmDisabled: true,
      reason: 'cli:--no-yddm',
      credInfo: { configured: true, source: 'env:YDDM_API_KEY', apiKey: 'dummy' },
    }),
  });
  const acctDisabled = await disabled.yddm_account_status();
  assert.equal(acctDisabled.disabled, true);
  assert.equal(acctDisabled.status, 'disabled_by_config');
  await assert.rejects(
    () => disabled.yddm_omni_search({ confirm_max_mode: true, platforms: ['zhihu'], query: 'test' }),
    /YDDM_DISABLED_DEGRADED/
  );
});

test('Mocked YDDM transport: enforces budget guard, balance floor, and zero-cost failover', async () => {
  const calls = [];
  const handlers = createYddmHandlers({
    getRuntimeConfig: () => ({
      yddmDisabled: false,
      reason: 'auto',
      credInfo: { configured: true, source: 'mock', apiKey: 'test-key-never-real' },
    }),
    transport: async ({ method, apiPath }) => {
      calls.push(`${method} ${apiPath}`);
      if (apiPath === '/users/me') {
        return { httpStatus: 200, json: { code: 0, data: { id: 1, balance_cents: 5000 } } };
      }
      if (apiPath === '/xhs/search_note5') {
        return { httpStatus: 200, json: { code: 5040, msg: 'route busy' } };
      }
      if (apiPath === '/xhs/search_note_app2') {
        return {
          httpStatus: 200,
          json: {
            code: 0,
            data: {
              cost: 100,
              balance: 4900,
              items: [{ note: { id: 'abc123', title: '实测笔记', desc: '测试内容', user: { nickname: 'Alice' } } }],
            },
          },
        };
      }
      throw new Error(`Unexpected path ${apiPath}`);
    },
  });

  // Budget guard check (taobao=300 + xianyu=400 = 700 > 600)
  await assert.rejects(
    () =>
      handlers.yddm_omni_search({
        confirm_max_mode: true,
        platforms: ['taobao', 'xianyu'],
        query: 'gpu',
        max_points_budget: 600,
      }),
    /BUDGET_GUARD_REFUSED/
  );

  // Failover check: primary fails with 5040, backup succeeds
  const res = await handlers.yddm_omni_search({
    confirm_max_mode: true,
    platforms: ['xiaohongshu'],
    query: '降级测试',
  });
  assert.equal(res.billing_ledger.points_spent, 100);
  assert.equal(res.billing_ledger.remaining_balance, 4900);
  assert.equal(res.results_by_platform[0].endpoint_used, '/xhs/search_note_app2');
  assert.equal(res.results_by_platform[0].items[0].url, 'https://www.xiaohongshu.com/explore/abc123');
  assert.ok(calls.includes('POST /xhs/search_note5'));
  assert.ok(calls.includes('POST /xhs/search_note_app2'));
});

test('Mocked YDDM transport: enforces MIN_SAFE_BALANCE_POINTS=2000 floor', async () => {
  const handlers = createYddmHandlers({
    getRuntimeConfig: () => ({
      yddmDisabled: false,
      reason: 'auto',
      credInfo: { configured: true, source: 'mock', apiKey: 'test-key' },
    }),
    transport: async () => ({ httpStatus: 200, json: { code: 0, data: { id: 1, balance_cents: 2050 } } }),
  });

  await assert.rejects(
    () => handlers.yddm_omni_search({ confirm_max_mode: true, platforms: ['zhihu'], query: 'test' }),
    /BALANCE_FLOOR_REFUSED/
  );
});

test('Platform parsers & drilldown distiller normalize URLs and strip noise', () => {
  const zh = parseZhihuSearch(
    {
      data: [
        { type: 'ai_zhida', object: { type: 'ai_zhida', title: 'Skip AI' } },
        {
          object: {
            type: 'answer',
            id: '999',
            question: { id: '888', name: '<b>测试问题</b>' },
            content: '<p>正文内容</p>',
            author: { name: '张三' },
            voteup_count: 42,
          },
        },
      ],
    },
    5,
    200
  );
  assert.equal(zh.items.length, 1);
  assert.equal(zh.items[0].url, 'https://www.zhihu.com/question/888/answer/999');

  const xhs = parseXiaohongshuSearch({ items: [{ note: { id: 'n1', title: 'T', desc: 'D' } }] }, 5, 200);
  assert.equal(xhs.items[0].url, 'https://www.xiaohongshu.com/explore/n1');

  const tw = parseTwitterSearch(
    { posts: [{ rest_id: '100', core: { user_results: { result: { core: { screen_name: 'dev', name: 'Dev' } } } }, legacy: { full_text: 'Hello world' } }] },
    5,
    200
  );
  assert.equal(tw.items[0].url, 'https://x.com/dev/status/100');

  const rd = parseRedditSearch(
    { search: { dynamic: { components: { main: { edges: [{ node: { children: [{ post: { id: 't3_1', permalink: '/r/node/comments/1/x/', postTitle: 'Node 24' } }] } }] } } } } },
    5,
    200
  );
  assert.equal(rd.items[0].subreddit, 'r/node');

  const bili = parseBilibiliSearch({ result: [{ bvid: 'BV1xx', aid: 12, title: '<em class="keyword">Test</em>' }] }, 5, 200);
  assert.equal(bili.items[0].url, 'https://www.bilibili.com/video/BV1xx');
  assert.equal(bili.items[0].title, 'Test');

  const distilled = distillDrilldownPayload({ avatar: 'http://huge', text: '<p>clean</p>', empty: '' }, 2000);
  assert.equal(distilled.distilled_data.avatar, undefined);
  assert.equal(distilled.distilled_data.text, 'clean');
});

test('resolveYddmRuntimeConfig detects config.json yddm_mode=disabled', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-cfg-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({ yddm_mode: 'disabled' }));
    const cfg = resolveYddmRuntimeConfig([], {
      HOME: tmpDir,
      DEEPRESEARCH_CONFIG_FILE: cfgPath,
      DEEPRESEARCH_CRED_FILE: path.join(tmpDir, 'none.json'),
    });
    assert.equal(cfg.yddmDisabled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
