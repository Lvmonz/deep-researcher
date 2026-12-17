import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSetupCli } from '../scripts/setup.mjs';

function createIsolatedClientEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-setup-test-'));
  const env = {
    HOME: root,
    USERPROFILE: root,
    DEEPRESEARCH_SKIP_CLI: '1',
    DEEPRESEARCH_CONFIG_DIR: path.join(root, '.config', 'deep-researcher'),
    DEEPRESEARCH_CONFIG_FILE: path.join(root, '.config', 'deep-researcher', 'config.json'),
    GEMINI_CONFIG_DIR: path.join(root, '.gemini', 'config'),
    CODEX_HOME: path.join(root, '.codex'),
    CLAUDE_CONFIG_DIR: path.join(root, '.claude'),
    CLAUDE_USER_JSON: path.join(root, '.claude.json'),
    CURSOR_CONFIG_DIR: path.join(root, '.cursor'),
    OPENCLAW_CONFIG_DIR: path.join(root, '.openclaw'),
    YDDM_API_KEY: '',
  };

  // Pre-seed detected client directories and third-party MCP entries that MUST NOT be clobbered
  fs.mkdirSync(env.GEMINI_CONFIG_DIR, { recursive: true });
  fs.mkdirSync(env.CODEX_HOME, { recursive: true });
  fs.mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true });
  fs.mkdirSync(env.CURSOR_CONFIG_DIR, { recursive: true });
  fs.writeFileSync(
    env.CLAUDE_USER_JSON,
    JSON.stringify({ mcpServers: { 'existing-other-mcp': { command: 'echo', args: ['hi'] } } }, null, 2)
  );
  fs.writeFileSync(
    path.join(env.CURSOR_CONFIG_DIR, 'mcp.json'),
    JSON.stringify({ mcpServers: { 'existing-cursor-mcp': { command: 'node', args: ['other.js'] } } }, null, 2)
  );

  return { root, env };
}

test('setup.mjs: keyless install -> idempotent reinstall -> upgrade with key -> downgrade -> uninstall preserves credentials & other MCPs', () => {
  const { root, env } = createIsolatedClientEnv();
  try {
    // 1. Keyless degraded install (no YDDM key provided)
    const installRes = runSetupCli(['install', '--mode', 'keyless', '--client', 'auto'], env);
    assert.equal(installRes.mode, 'keyless_degraded');
    assert.equal(installRes.yddm_configured, false);

    const agyMcp = JSON.parse(
      fs.readFileSync(path.join(env.GEMINI_CONFIG_DIR, 'plugins', 'deep-researcher', 'mcp_config.json'), 'utf8')
    );
    assert.ok(agyMcp.mcpServers['web-data'].args.includes('--no-yddm'));

    const claudeCfg = JSON.parse(fs.readFileSync(env.CLAUDE_USER_JSON, 'utf8'));
    assert.ok(claudeCfg.mcpServers['existing-other-mcp']);
    assert.ok(claudeCfg.mcpServers['deep-researcher_web-data'].args.includes('--no-yddm'));

    const cursorCfg = JSON.parse(fs.readFileSync(path.join(env.CURSOR_CONFIG_DIR, 'mcp.json'), 'utf8'));
    assert.ok(cursorCfg.mcpServers['existing-cursor-mcp']);
    assert.ok(cursorCfg.mcpServers['deep-researcher_web-data'].args.includes('--no-yddm'));

    // 2. Idempotent repeat install
    const repeatRes = runSetupCli(['install', '--mode', 'keyless', '--client', 'auto'], env);
    assert.equal(repeatRes.mode, 'keyless_degraded');

    // 3. Upgrade by providing YDDM key
    const fakeKey = 'yddm_test_key_never_printed';
    const upgRes = runSetupCli(['configure-yddm', '--key', fakeKey, '--client', 'auto'], env);
    assert.equal(upgRes.yddm_mode, 'enabled');
    assert.equal(upgRes.credential_saved, true);
    assert.ok(!JSON.stringify(upgRes).includes(fakeKey), 'API key must never appear in stdout');

    const credPath = path.join(env.DEEPRESEARCH_CONFIG_DIR, '.yddm_credentials.json');
    assert.equal(JSON.parse(fs.readFileSync(credPath, 'utf8')).api_key, fakeKey);
    const agyMcpFull = JSON.parse(
      fs.readFileSync(path.join(env.GEMINI_CONFIG_DIR, 'plugins', 'deep-researcher', 'mcp_config.json'), 'utf8')
    );
    assert.ok(!agyMcpFull.mcpServers['web-data'].args.includes('--no-yddm'));

    // 4. Switch back to Keyless Degraded Mode while preserving credentials
    const downRes = runSetupCli(['configure-yddm', '--disable', '--client', 'auto'], env);
    assert.equal(downRes.yddm_mode, 'disabled');
    assert.ok(fs.existsSync(credPath), 'Credential file must remain intact on mode disable');

    // 5. Uninstall removes ONLY deep-researcher entries and preserves third-party MCPs & credentials
    const uninst = runSetupCli(['uninstall', '--client', 'auto'], env);
    assert.equal(uninst.action, 'uninstall');
    assert.ok(fs.existsSync(credPath), 'Credentials must survive uninstall');

    const claudeAfter = JSON.parse(fs.readFileSync(env.CLAUDE_USER_JSON, 'utf8'));
    assert.ok(claudeAfter.mcpServers['existing-other-mcp']);
    assert.equal(claudeAfter.mcpServers['deep-researcher_web-data'], undefined);

    const cursorAfter = JSON.parse(fs.readFileSync(path.join(env.CURSOR_CONFIG_DIR, 'mcp.json'), 'utf8'));
    assert.ok(cursorAfter.mcpServers['existing-cursor-mcp']);
    assert.equal(cursorAfter.mcpServers['deep-researcher_web-data'], undefined);

    // Repeating uninstall is idempotent
    const uninstAgain = runSetupCli(['uninstall', '--client', 'auto'], env);
    assert.equal(uninstAgain.action, 'uninstall');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
