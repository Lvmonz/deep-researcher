import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const MCP_SCRIPT = path.join(REPO_ROOT, 'skills', 'deep-researcher', 'scripts', 'local-research-mcp.mjs');

function makeIsolatedEnv(extra = {}) {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-mcp-test-'));
  return {
    tmpHome,
    env: {
      ...process.env,
      HOME: tmpHome,
      USERPROFILE: tmpHome,
      YDDM_API_KEY: '',
      DEEPRESEARCH_CRED_FILE: path.join(tmpHome, 'nonexistent-cred.json'),
      DEEPRESEARCH_CONFIG_DIR: path.join(tmpHome, '.config', 'deep-researcher'),
      DEEPRESEARCH_CONFIG_FILE: path.join(tmpHome, '.config', 'deep-researcher', 'config.json'),
      GEMINI_CONFIG_DIR: path.join(tmpHome, '.gemini', 'config'),
      ...extra,
    },
  };
}

function runStdioSession({ args = [], env, messages, framing = 'newline' }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP_SCRIPT, ...args], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    child.stdout.on('data', (c) => stdoutChunks.push(c));
    child.stderr.on('data', (c) => stderrChunks.push(c));
    child.on('error', reject);
    child.on('close', (code) => {
      const stdoutText = Buffer.concat(stdoutChunks).toString('utf8');
      const stderrText = Buffer.concat(stderrChunks).toString('utf8');
      resolve({ code, stdoutText, stderrText, stdoutBuf: Buffer.concat(stdoutChunks) });
    });

    for (const msg of messages) {
      const body = JSON.stringify(msg);
      if (framing === 'content-length') {
        const len = Buffer.byteLength(body, 'utf8');
        child.stdin.write(`Content-Length: ${len}\r\n\r\n${body}`);
      } else {
        child.stdin.write(`${body}\n`);
      }
    }
    child.stdin.end();
  });
}

function parseContentLengthFrames(buf) {
  const frames = [];
  let cursor = 0;
  while (cursor < buf.length) {
    const sep = buf.indexOf('\r\n\r\n', cursor);
    assert.notEqual(sep, -1, 'Expected Content-Length header separator');
    const header = buf.subarray(cursor, sep).toString('ascii');
    const m = header.match(/Content-Length:\s*(\d+)/i);
    assert.ok(m, `Missing Content-Length header in: ${header}`);
    const len = Number(m[1]);
    const start = sep + 4;
    const body = buf.subarray(start, start + len).toString('utf8');
    frames.push(JSON.parse(body));
    cursor = start + len;
  }
  return frames;
}

test('stdio MCP newline framing: full schema lists 9 tools and unconfigured fallback status', async () => {
  const { tmpHome, env } = makeIsolatedEnv();
  try {
    const res = await runStdioSession({
      env,
      messages: [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'research_env_status', arguments: {} } },
      ],
    });
    assert.equal(res.code, 0);
    assert.equal(res.stderrText.trim(), '');

    const lines = res.stdoutText.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines.length, 3);
    const byId = Object.fromEntries(lines.map((l) => [l.id, l]));
    assert.equal(byId[1].result.serverInfo.name, 'deep-researcher-web-data');
    assert.equal(byId[2].result.tools.length, 9);

    const statusPayload = JSON.parse(byId[3].result.content[0].text);
    assert.equal(statusPayload.mode, 'keyless_standard_plus_degraded_max_no_yddm_key');
    assert.equal(statusPayload.yddm_mode, 'unconfigured_fallback');
    assert.equal(statusPayload.recommended_max_strategy, 'keyless_degraded_open_web_only');
    assert.equal(statusPayload.yddm_max_only_connector.configured, false);
    assert.equal(statusPayload.yddm_max_only_connector.degraded_fallback_ready, true);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('stdio MCP Content-Length framing & --no-yddm hides all paid YDDM tools', async () => {
  const { tmpHome, env } = makeIsolatedEnv();
  try {
    const res = await runStdioSession({
      args: ['--no-yddm'],
      env,
      framing: 'content-length',
      messages: [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'research_env_status', arguments: {} } },
        { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'yddm_omni_search', arguments: { confirm_max_mode: true } } },
      ],
    });
    assert.equal(res.code, 0);
    const frames = parseContentLengthFrames(res.stdoutBuf);
    assert.equal(frames.length, 4);
    const byId = Object.fromEntries(frames.map((f) => [f.id, f]));

    const toolNames = byId[2].result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      'research_env_status',
      'resolve_urls',
      'open_source_search',
      'batch_open_search',
      'read_urls_full',
    ]);

    const statusPayload = JSON.parse(byId[3].result.content[0].text);
    assert.equal(statusPayload.mode, 'keyless_degraded_open_web_only');
    assert.equal(statusPayload.yddm_mode, 'disabled');
    assert.equal(statusPayload.yddm_max_only_connector.disabled, true);

    assert.equal(byId[4].error.code, -32602);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('CLI mode --no-yddm --cli --help lists only 5 keyless tools', () => {
  const { tmpHome, env } = makeIsolatedEnv();
  try {
    const out = execFileSync(process.execPath, [MCP_SCRIPT, '--no-yddm', '--cli', '--help'], {
      env,
      encoding: 'utf8',
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.yddm_disabled, true);
    assert.equal(parsed.available_tools.length, 5);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
