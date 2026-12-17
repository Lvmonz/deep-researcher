import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertPublicHttpUrl,
  classifySourceTier,
  createResearchServerRuntime,
  detectChallengeOrGate,
  htmlToStructuredMarkdown,
  reconstructOpenAlexAbstract,
  sliceByFocusKeywords,
} from '../skills/deep-researcher/scripts/local-research-mcp.mjs';

test('SSRF protection blocks loopback, RFC1918, link-local, and non-HTTP schemes', () => {
  for (const bad of [
    'http://localhost:8080/x',
    'http://127.0.0.1/admin',
    'http://10.0.0.5/secret',
    'http://192.168.1.1/',
    'http://172.16.10.2/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://service.internal/v1',
    'file:///etc/passwd',
  ]) {
    assert.throws(() => assertPublicHttpUrl(bad), /Invalid|Unsupported|Refusing/);
  }
  assert.equal(assertPublicHttpUrl('https://arxiv.org/abs/2401.00001').hostname, 'arxiv.org');
});

test('Source tier classification & challenge gate detection', () => {
  assert.equal(classifySourceTier('https://arxiv.org/abs/2401.00001'), 'tier_1_primary');
  assert.equal(classifySourceTier('https://docs.python.org/3/'), 'tier_1_primary');
  assert.equal(classifySourceTier('https://github.com/nodejs/node'), 'tier_1_or_2_authoritative');
  assert.equal(classifySourceTier('https://example.org/blog'), 'tier_3_general_web');

  const h = new Map([['cf-mitigated', 'challenge']]);
  assert.match(detectChallengeOrGate(403, '', h), /Cloudflare challenge/);
  assert.match(detectChallengeOrGate(401, '', new Map()), /HTTP 401/);
  assert.equal(detectChallengeOrGate(200, '<html><body>Normal article</body></html>', new Map()), null);
});

test('HTML to structured Markdown preserves headings, tables, and strips scripts', () => {
  const html = `
    <html><body>
      <nav>Site Nav</nav>
      <script>alert(1)</script>
      <article>
        <h1>Benchmark Report</h1>
        <p>${'Detailed methodology text. '.repeat(25)}</p>
        <table>
          <tr><th>Engine</th><th>QPS</th></tr>
          <tr><td>Alpha</td><td>12000</td></tr>
        </table>
        <pre><code>npm test</code></pre>
      </article>
    </body></html>
  `;
  const md = htmlToStructuredMarkdown(html);
  assert.ok(!md.includes('alert(1)'));
  assert.ok(!md.includes('Site Nav'));
  assert.match(md, /# Benchmark Report/);
  assert.match(md, /\| Engine \| QPS \|/);
  assert.match(md, /\| Alpha \| 12000 \|/);
  assert.match(md, /```\nnpm test\n```/);
});

test('sliceByFocusKeywords prioritizes matching sections and reconstructOpenAlexAbstract restores order', () => {
  const doc = [
    '# Intro\nGeneral overview ' + 'x'.repeat(800),
    '# Latency\nMeasured p99 latency is 4.2ms under load.',
    '# Appendix\nUnrelated notes ' + 'y'.repeat(1800),
  ].join('\n\n');
  const sliced = sliceByFocusKeywords(doc, 900, ['latency', '4.2ms']);
  assert.equal(sliced.truncated, true);
  assert.match(sliced.content, /p99 latency is 4\.2ms/);

  const abstract = reconstructOpenAlexAbstract({
    Large: [0],
    language: [1],
    models: [2],
    scale: [3],
  });
  assert.equal(abstract, 'Large language models scale');
});

test('Mocked fetch runtime supports batch_open_search deduplication & read_urls_full gates', async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.startsWith('https://api.openalex.org/')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              display_name: 'Paper One',
              open_access: { oa_url: 'https://example.edu/paper1.html' },
              publication_date: '2026-01-10',
              cited_by_count: 15,
              abstract_inverted_index: { Fast: [0], retrieval: [1] },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (u.startsWith('https://hn.algolia.com/')) {
      return new Response(
        JSON.stringify({
          hits: [{ objectID: '42', title: 'HN Thread', url: 'https://example.edu/paper1.html', points: 99, num_comments: 12 }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (u === 'https://example.edu/paper1.html') {
      return new Response('<html><title>Paper One</title><body><h1>Results</h1><p>Accuracy 98.5%</p></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }
    if (u === 'https://gated.example.com/paywall') {
      return new Response('<html><body>Please verify you are human</body></html>', {
        status: 403,
        headers: { 'content-type': 'text/html', server: 'cloudflare' },
      });
    }
    throw new Error(`Unexpected mock URL: ${u}`);
  };

  const runtime = createResearchServerRuntime({ argv: ['--no-yddm'], env: {}, fetchImpl: mockFetch });
  const batch = await runtime.handlers.batch_open_search({
    sub_questions: [
      { id: 'SQ1', query: 'retrieval', sources: ['openalex', 'hackernews'] },
      { id: 'SQ2', query: 'retrieval', sources: ['openalex'] },
    ],
  });

  // Same URL across sources and sub-questions is deduplicated into 1 master_source
  assert.equal(batch.master_sources.length, 1);
  assert.deepEqual(batch.master_sources[0].referenced_by, ['SQ1', 'SQ2']);

  const readRes = await runtime.handlers.read_urls_full({
    urls: ['https://example.edu/paper1.html', 'https://gated.example.com/paywall'],
  });
  assert.equal(readRes.ok_count, 1);
  assert.equal(readRes.documents[0].status, 'ok');
  assert.match(readRes.documents[0].content, /Accuracy 98\.5%/);
  assert.equal(readRes.documents[1].status, 'blocked_by_gate');
});
