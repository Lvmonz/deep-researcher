#!/usr/bin/env node
/**
 * Cross-client setup, YDDM/Keyless mode switcher, status checker, and safe uninstaller
 * for Deep Researcher (Antigravity / Codex CLI / Claude Code / Cursor / OpenClaw).
 *
 * Zero external npm dependencies; respects env path overrides for isolated testing.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  detectPdfToTextPath,
} from '../skills/deep-researcher/scripts/local-research-mcp.mjs';
import {
  getUserConfigPath,
  loadYddmCredentialInfo,
} from '../skills/deep-researcher/scripts/yddm-max-tools.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SKILL_SOURCE_DIR = path.join(REPO_ROOT, 'skills', 'deep-researcher');
const MCP_SCRIPT_PATH = path.join(SKILL_SOURCE_DIR, 'scripts', 'local-research-mcp.mjs');
const MCP_SERVER_KEY = 'deep-researcher_web-data';

function resolvePaths(env = process.env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const configDir = env.DEEPRESEARCH_CONFIG_DIR
    ? path.resolve(env.DEEPRESEARCH_CONFIG_DIR)
    : path.join(home, '.config', 'deep-researcher');
  const geminiDir = env.GEMINI_CONFIG_DIR
    ? path.resolve(env.GEMINI_CONFIG_DIR)
    : path.join(home, '.gemini', 'config');
  const codexDir = env.CODEX_HOME
    ? path.resolve(env.CODEX_HOME)
    : path.join(home, '.codex');
  const claudeDir = env.CLAUDE_CONFIG_DIR
    ? path.resolve(env.CLAUDE_CONFIG_DIR)
    : path.join(home, '.claude');
  const claudeUserJson = env.CLAUDE_USER_JSON
    ? path.resolve(env.CLAUDE_USER_JSON)
    : path.join(home, '.claude.json');
  const cursorDir = env.CURSOR_CONFIG_DIR
    ? path.resolve(env.CURSOR_CONFIG_DIR)
    : path.join(home, '.cursor');
  const openclawDir = env.OPENCLAW_CONFIG_DIR
    ? path.resolve(env.OPENCLAW_CONFIG_DIR)
    : path.join(home, '.openclaw');

  return {
    home,
    configDir,
    configFile: getUserConfigPath(env),
    credFile: path.join(configDir, '.yddm_credentials.json'),
    backupDir: path.join(configDir, 'backups'),
    geminiDir,
    agyPluginDir: path.join(geminiDir, 'plugins', 'deep-researcher'),
    codexDir,
    claudeDir,
    claudeUserJson,
    cursorDir,
    openclawDir,
  };
}

function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { command: positionals[0] || 'status', flags };
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function ensureDir(dirPath, dryRun = false) {
  if (dryRun || fs.existsSync(dirPath)) return;
  fs.mkdirSync(dirPath, { recursive: true });
}

function backupFileIfExists(filePath, backupDir, tag, dryRun = false) {
  if (!fs.existsSync(filePath)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(backupDir, `${tag}.${stamp}.bak`);
  if (!dryRun) {
    ensureDir(backupDir, false);
    fs.copyFileSync(filePath, dest, fs.constants.COPYFILE_FICLONE || 0);
    try {
      fs.chmodSync(dest, 0o600);
    } catch {}
  }
  return dest;
}

function writeJsonSecure(filePath, obj, mode = 0o644, dryRun = false) {
  if (dryRun) return;
  ensureDir(path.dirname(filePath), false);
  fs.writeFileSync(filePath, `${JSON.stringify(obj, null, 2)}\n`, { mode });
  try {
    fs.chmodSync(filePath, mode);
  } catch {}
}

function linkOrCopyEntry(targetPath, linkPath, dryRun = false) {
  if (dryRun) return 'dry_run';
  ensureDir(path.dirname(linkPath), false);
  const stat = fs.lstatSync(linkPath, { throwIfNoEntry: false });
  if (stat) {
    if (stat.isSymbolicLink()) {
      const currentTarget = fs.readlinkSync(linkPath);
      const resolvedCurrent = path.resolve(path.dirname(linkPath), currentTarget);
      if (resolvedCurrent === path.resolve(targetPath)) {
        return 'unchanged';
      }
      fs.unlinkSync(linkPath);
    } else {
      return 'exists_non_symlink';
    }
  }
  const type = fs.statSync(targetPath).isDirectory() ? (process.platform === 'win32' ? 'junction' : 'dir') : 'file';
  try {
    fs.symlinkSync(targetPath, linkPath, type);
    return 'linked';
  } catch {
    // Fallback to copy if symlinks are unsupported
    fs.cpSync(targetPath, linkPath, { recursive: true });
    return 'copied';
  }
}

function removeIfOwnedSymlink(linkPath, expectedTargetPrefix, dryRun = false) {
  const stat = fs.lstatSync(linkPath, { throwIfNoEntry: false });
  if (!stat) return 'absent';
  if (!stat.isSymbolicLink()) return 'kept_non_symlink';
  const resolved = path.resolve(path.dirname(linkPath), fs.readlinkSync(linkPath));
  if (!resolved.startsWith(path.resolve(expectedTargetPrefix))) {
    return 'kept_foreign_symlink';
  }
  if (!dryRun) fs.unlinkSync(linkPath);
  return 'removed';
}

function hasBinary(binName) {
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const out = execFileSync(cmd, [binName], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    }).trim();
    return out.split(/\r?\n/)[0] || null;
  } catch {
    return null;
  }
}

function getGitHeadSha() {
  try {
    return execFileSync('git', ['-C', REPO_ROOT, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    }).trim();
  } catch {
    return null;
  }
}

function isOwnedMcpEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const args = Array.isArray(entry.args) ? entry.args.join(' ') : '';
  return args.includes('local-research-mcp.mjs');
}

function resolveStableNodePath() {
  const fromPath = hasBinary('node');
  if (fromPath) {
    try {
      const ver = execFileSync(fromPath, ['-p', 'process.versions.node.split(".")[0]'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 2000,
      }).trim();
      if (Number(ver) >= 20) return fromPath;
    } catch {
      // Fallback to process.execPath
    }
  }
  return process.execPath;
}

function buildMcpArgs(mode) {
  return mode === 'keyless' ? [MCP_SCRIPT_PATH, '--no-yddm'] : [MCP_SCRIPT_PATH];
}

function detectClients(paths, requestedClient = 'auto') {
  const req = String(requestedClient || 'auto').toLowerCase();
  const known = ['antigravity', 'codex', 'claude', 'cursor', 'openclaw'];
  if (req === 'all') return known;
  if (req !== 'auto') {
    const list = req
      .split(',')
      .map((s) => s.trim())
      .map((s) => (s === 'agy' ? 'antigravity' : s))
      .filter((s) => known.includes(s));
    if (list.length === 0) {
      throw new Error(`Unsupported --client "${requestedClient}". Use auto, all, or comma-separated: ${known.join(', ')}`);
    }
    return list;
  }
  const detected = [];
  if (fs.existsSync(paths.geminiDir)) detected.push('antigravity');
  if (fs.existsSync(paths.codexDir)) detected.push('codex');
  if (fs.existsSync(paths.claudeDir)) detected.push('claude');
  if (fs.existsSync(paths.cursorDir)) detected.push('cursor');
  if (fs.existsSync(paths.openclawDir)) detected.push('openclaw');
  return detected;
}

function syncSkillLinkWithBackup(targetSkillDir, clientSkillsDir, backupDir, clientTag, dryRun = false) {
  ensureDir(clientSkillsDir, dryRun);
  const dest = path.join(clientSkillsDir, 'deep-researcher');
  const res = linkOrCopyEntry(targetSkillDir, dest, dryRun);
  if (res !== 'exists_non_symlink') {
    return { path: dest, action: res };
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `${clientTag}-skill-${stamp}`);
  if (!dryRun) {
    ensureDir(backupDir, false);
    fs.cpSync(dest, backupPath, { recursive: true });
    fs.rmSync(dest, { recursive: true, force: true });
  }
  const after = linkOrCopyEntry(targetSkillDir, dest, dryRun);
  return { path: dest, action: `${after}_after_backup`, backup: backupPath };
}

function setupAntigravity(paths, mode, dryRun) {
  const pluginDir = paths.agyPluginDir;
  ensureDir(pluginDir, dryRun);

  const items = ['plugin.json', 'README.md', 'assets', 'skills'];
  const linkResults = {};
  for (const name of items) {
    const src = path.join(REPO_ROOT, name);
    const dst = path.join(pluginDir, name);
    const stat = fs.lstatSync(dst, { throwIfNoEntry: false });
    if (stat && !stat.isSymbolicLink() && !dryRun) {
      const backupTarget = path.join(paths.backupDir, 'antigravity-plugin-prev', name);
      ensureDir(path.dirname(backupTarget), false);
      fs.cpSync(dst, backupTarget, { recursive: true });
      fs.rmSync(dst, { recursive: true, force: true });
    }
    linkResults[name] = linkOrCopyEntry(src, dst, dryRun);
  }

  const mcpPath = path.join(pluginDir, 'mcp_config.json');
  const existingMcp = readJsonSafe(mcpPath, null);
  const nodeBin = resolveStableNodePath();
  const desired = {
    mcpServers: {
      ...(existingMcp?.mcpServers && typeof existingMcp.mcpServers === 'object' ? existingMcp.mcpServers : {}),
      'web-data': {
        command: nodeBin,
        args: buildMcpArgs(mode),
      },
    },
  };
  let backup = null;
  if (existingMcp && !dryRun) {
    backup = backupFileIfExists(mcpPath, paths.backupDir, 'agy-mcp-config', false);
  }
  writeJsonSecure(mcpPath, desired, 0o644, dryRun);

  return {
    client: 'antigravity',
    plugin_dir: pluginDir,
    links: linkResults,
    mcp_config: mcpPath,
    mcp_mode: mode,
    ...(backup ? { backup } : {}),
  };
}

function setupCodex(paths, mode, dryRun, env = process.env) {
  const skillRes = syncSkillLinkWithBackup(
    SKILL_SOURCE_DIR,
    path.join(paths.codexDir, 'skills'),
    paths.backupDir,
    'codex',
    dryRun
  );

  const codexBin = env.DEEPRESEARCH_SKIP_CLI === '1' ? null : hasBinary('codex');
  let mcpStatus = 'skipped_cli_unavailable';

  if (codexBin) {
    let existing = null;
    try {
      const raw = execFileSync(codexBin, ['mcp', 'get', MCP_SERVER_KEY, '--json'], {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 4000,
      });
      existing = JSON.parse(raw);
    } catch {
      existing = null;
    }

    const existingArgs = existing?.transport?.args || existing?.args || [];
    const existingCmd = existing?.transport?.command || existing?.command || '';
    const owned = !existing || (Array.isArray(existingArgs) && existingArgs.some((a) => String(a).includes('local-research-mcp.mjs')));

    if (!owned) {
      mcpStatus = `conflict_foreign_entry (${existingCmd})`;
    } else if (dryRun) {
      mcpStatus = existing ? 'would_update' : 'would_add';
    } else {
      if (existing) {
        backupFileIfExists(path.join(paths.codexDir, 'config.toml'), paths.backupDir, 'codex-config-toml', false);
        execFileSync(codexBin, ['mcp', 'remove', MCP_SERVER_KEY], { env, stdio: 'ignore', timeout: 4000 });
      }
      execFileSync(
        codexBin,
        ['mcp', 'add', MCP_SERVER_KEY, '--', resolveStableNodePath(), ...buildMcpArgs(mode)],
        { env, stdio: 'ignore', timeout: 4000 }
      );
      mcpStatus = existing ? 'updated' : 'added';
    }
  }

  return {
    client: 'codex',
    skill: skillRes,
    mcp_key: MCP_SERVER_KEY,
    mcp_status: mcpStatus,
    mcp_mode: mode,
  };
}

function mergeJsonMcpEntry(jsonPath, key, entry, backupDir, tag, dryRun) {
  const existing = readJsonSafe(jsonPath, {});
  const servers = existing?.mcpServers && typeof existing.mcpServers === 'object' ? existing.mcpServers : {};
  if (servers[key] && !isOwnedMcpEntry(servers[key])) {
    return { status: 'conflict_foreign_entry', path: jsonPath };
  }
  const backup = fs.existsSync(jsonPath) ? backupFileIfExists(jsonPath, backupDir, tag, dryRun) : null;
  const updated = {
    ...(existing && typeof existing === 'object' ? existing : {}),
    mcpServers: {
      ...servers,
      [key]: entry,
    },
  };
  writeJsonSecure(jsonPath, updated, 0o600, dryRun);
  return { status: servers[key] ? 'updated' : 'added', path: jsonPath, ...(backup ? { backup } : {}) };
}

function setupClaude(paths, mode, dryRun, env = process.env) {
  const skillRes = syncSkillLinkWithBackup(
    SKILL_SOURCE_DIR,
    path.join(paths.claudeDir, 'skills'),
    paths.backupDir,
    'claude',
    dryRun
  );

  const claudeBin = env.DEEPRESEARCH_SKIP_CLI === '1' ? null : hasBinary('claude');
  let mcpResult;

  if (claudeBin) {
    let existingText = '';
    let hasExisting = false;
    try {
      existingText = execFileSync(claudeBin, ['mcp', 'get', MCP_SERVER_KEY], {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 4000,
      });
      hasExisting = true;
    } catch {
      hasExisting = false;
    }

    if (hasExisting && !existingText.includes('local-research-mcp.mjs')) {
      mcpResult = { status: 'conflict_foreign_entry' };
    } else if (dryRun) {
      mcpResult = { status: hasExisting ? 'would_update' : 'would_add' };
    } else {
      if (hasExisting) {
        execFileSync(claudeBin, ['mcp', 'remove', '--scope', 'user', MCP_SERVER_KEY], {
          env,
          stdio: 'ignore',
          timeout: 4000,
        });
      }
      execFileSync(
        claudeBin,
        ['mcp', 'add', '--scope', 'user', MCP_SERVER_KEY, '--', resolveStableNodePath(), ...buildMcpArgs(mode)],
        { env, stdio: 'ignore', timeout: 4000 }
      );
      mcpResult = { status: hasExisting ? 'updated_via_cli' : 'added_via_cli' };
    }
  } else {
    mcpResult = mergeJsonMcpEntry(
      paths.claudeUserJson,
      MCP_SERVER_KEY,
      { command: resolveStableNodePath(), args: buildMcpArgs(mode) },
      paths.backupDir,
      'claude-user-json',
      dryRun
    );
  }

  return {
    client: 'claude',
    skill: skillRes,
    mcp_key: MCP_SERVER_KEY,
    mcp: mcpResult,
    mcp_mode: mode,
  };
}

function setupCursor(paths, mode, dryRun) {
  const mcpPath = path.join(paths.cursorDir, 'mcp.json');
  const mcp = mergeJsonMcpEntry(
    mcpPath,
    MCP_SERVER_KEY,
    { command: resolveStableNodePath(), args: buildMcpArgs(mode) },
    paths.backupDir,
    'cursor-mcp-json',
    dryRun
  );
  return { client: 'cursor', mcp_key: MCP_SERVER_KEY, mcp, mcp_mode: mode };
}

function setupOpenClaw(paths, dryRun) {
  const skillRes = syncSkillLinkWithBackup(
    SKILL_SOURCE_DIR,
    path.join(paths.openclawDir, 'skills'),
    paths.backupDir,
    'openclaw',
    dryRun
  );
  return { client: 'openclaw', skill: skillRes };
}

function uninstallAntigravity(paths, dryRun) {
  const pluginDir = paths.agyPluginDir;
  if (!fs.existsSync(pluginDir)) return { client: 'antigravity', status: 'already_uninstalled' };
  const removed = [];
  for (const name of ['plugin.json', 'README.md', 'assets', 'skills']) {
    const p = path.join(pluginDir, name);
    const r = removeIfOwnedSymlink(p, REPO_ROOT, dryRun);
    if (r === 'removed') removed.push(p);
  }
  const mcpPath = path.join(pluginDir, 'mcp_config.json');
  const mcpJson = readJsonSafe(mcpPath, null);
  if (mcpJson?.mcpServers?.['web-data'] && isOwnedMcpEntry(mcpJson.mcpServers['web-data'])) {
    if (!dryRun) backupFileIfExists(mcpPath, paths.backupDir, 'agy-mcp-uninstall', false);
    delete mcpJson.mcpServers['web-data'];
    if (Object.keys(mcpJson.mcpServers).length === 0) {
      if (!dryRun) fs.unlinkSync(mcpPath);
      removed.push(mcpPath);
    } else {
      writeJsonSecure(mcpPath, mcpJson, 0o644, dryRun);
    }
  }
  const remainingEntries = fs.existsSync(pluginDir) ? fs.readdirSync(pluginDir) : [];
  if (remainingEntries.length === 0 && !dryRun) {
    fs.rmdirSync(pluginDir);
  }
  return {
    client: 'antigravity',
    status: removed.length > 0 ? 'uninstalled' : 'nothing_to_remove',
    removed,
    preserved: remainingEntries.filter((f) => f.startsWith('.yddm')),
  };
}

function uninstallJsonMcpEntry(jsonPath, key, backupDir, tag, dryRun) {
  const existing = readJsonSafe(jsonPath, null);
  if (!existing?.mcpServers?.[key]) return 'absent';
  if (!isOwnedMcpEntry(existing.mcpServers[key])) return 'kept_foreign_entry';
  if (!dryRun) {
    backupFileIfExists(jsonPath, backupDir, tag, false);
    delete existing.mcpServers[key];
    writeJsonSecure(jsonPath, existing, 0o600, false);
  }
  return 'removed';
}

function uninstallCodex(paths, dryRun, env = process.env) {
  const skillRemoved = removeIfOwnedSymlink(path.join(paths.codexDir, 'skills', 'deep-researcher'), REPO_ROOT, dryRun);
  let mcpStatus = 'absent';
  const codexBin = env.DEEPRESEARCH_SKIP_CLI === '1' ? null : hasBinary('codex');
  if (codexBin) {
    try {
      const raw = execFileSync(codexBin, ['mcp', 'get', MCP_SERVER_KEY, '--json'], {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 4000,
      });
      const parsed = JSON.parse(raw);
      const args = parsed?.transport?.args || parsed?.args || [];
      if (Array.isArray(args) && args.some((a) => String(a).includes('local-research-mcp.mjs'))) {
        if (!dryRun) {
          backupFileIfExists(path.join(paths.codexDir, 'config.toml'), paths.backupDir, 'codex-uninstall', false);
          execFileSync(codexBin, ['mcp', 'remove', MCP_SERVER_KEY], { env, stdio: 'ignore', timeout: 4000 });
        }
        mcpStatus = 'removed';
      } else {
        mcpStatus = 'kept_foreign_entry';
      }
    } catch {
      mcpStatus = 'absent';
    }
  }
  return { client: 'codex', skill: skillRemoved, mcp: mcpStatus };
}

function uninstallClaude(paths, dryRun, env = process.env) {
  const skillRemoved = removeIfOwnedSymlink(path.join(paths.claudeDir, 'skills', 'deep-researcher'), REPO_ROOT, dryRun);
  let mcpStatus = 'absent';
  const claudeBin = env.DEEPRESEARCH_SKIP_CLI === '1' ? null : hasBinary('claude');
  if (claudeBin) {
    try {
      const info = execFileSync(claudeBin, ['mcp', 'get', MCP_SERVER_KEY], {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 4000,
      });
      if (info.includes('local-research-mcp.mjs')) {
        if (!dryRun) {
          execFileSync(claudeBin, ['mcp', 'remove', '--scope', 'user', MCP_SERVER_KEY], {
            env,
            stdio: 'ignore',
            timeout: 4000,
          });
        }
        mcpStatus = 'removed_via_cli';
      } else {
        mcpStatus = 'kept_foreign_entry';
      }
    } catch {
      mcpStatus = 'absent';
    }
  } else {
    mcpStatus = uninstallJsonMcpEntry(paths.claudeUserJson, MCP_SERVER_KEY, paths.backupDir, 'claude-uninstall', dryRun);
  }
  return { client: 'claude', skill: skillRemoved, mcp: mcpStatus };
}

function uninstallCursor(paths, dryRun) {
  const mcpPath = path.join(paths.cursorDir, 'mcp.json');
  return {
    client: 'cursor',
    mcp: uninstallJsonMcpEntry(mcpPath, MCP_SERVER_KEY, paths.backupDir, 'cursor-uninstall', dryRun),
  };
}

function uninstallOpenClaw(paths, dryRun) {
  return {
    client: 'openclaw',
    skill: removeIfOwnedSymlink(path.join(paths.openclawDir, 'skills', 'deep-researcher'), REPO_ROOT, dryRun),
  };
}

export function runSetupCli(argv = process.argv.slice(2), env = process.env) {
  const { command, flags } = parseCliArgs(argv);
  const paths = resolvePaths(env);
  const dryRun = Boolean(flags['dry-run']);

  if (command === '--help' || command === 'help' || flags.help) {
    return {
      usage: 'node scripts/setup.mjs <install|configure-yddm|status|check|uninstall> [options]',
      options: {
        '--client': 'auto | all | antigravity | codex | claude | cursor | openclaw',
        '--mode': 'auto | full | keyless (keyless disables YDDM paid tools cleanly)',
        '--yddm-key': 'Save YDDM API key securely (0600) outside Git repo',
        '--yddm-key-stdin': 'Read YDDM API key from stdin (avoids shell history)',
        '--disable': 'For configure-yddm: switch to Keyless Degraded Mode (preserves key file)',
        '--enable': 'For configure-yddm: enable Full Mode (requires key)',
        '--dry-run': 'Preview operations without modifying disk',
      },
    };
  }

  if (command === 'status' || command === 'check') {
    const cred = loadYddmCredentialInfo(env);
    const userCfg = readJsonSafe(paths.configFile, {});
    const clients = detectClients(paths, flags.client || 'auto');
    return {
      repo_root: REPO_ROOT,
      git_head: getGitHeadSha(),
      node_version: process.version,
      node_path: process.execPath,
      pdftotext_path: detectPdfToTextPath(env),
      yddm_configured: cred.configured,
      yddm_credential_source: cred.configured ? cred.source : null,
      yddm_mode_config: userCfg?.yddm_mode || 'auto',
      effective_mode: userCfg?.yddm_mode === 'disabled' ? 'keyless_degraded' : cred.configured ? 'full_with_yddm' : 'keyless_degraded_fallback',
      detected_clients: clients,
      mcp_script: MCP_SCRIPT_PATH,
    };
  }

  if (command === 'configure-yddm') {
    let keyVal = typeof flags.key === 'string' ? flags.key.trim() : '';
    if (flags['key-stdin']) {
      keyVal = fs.readFileSync(0, 'utf8').trim();
    }
    const disable = Boolean(flags.disable);
    if (!disable && !keyVal && !flags.enable) {
      throw new Error('Provide --key <api_key>, --key-stdin, --enable, or --disable.');
    }

    if (keyVal) {
      writeJsonSecure(paths.credFile, { api_key: keyVal }, 0o600, dryRun);
    }

    const existingCfg = readJsonSafe(paths.configFile, {});
    const nextMode = disable ? 'disabled' : 'enabled';
    writeJsonSecure(
      paths.configFile,
      {
        ...(existingCfg && typeof existingCfg === 'object' ? existingCfg : {}),
        yddm_mode: nextMode,
        install_dir: REPO_ROOT,
        updated_at: new Date().toISOString(),
      },
      0o644,
      dryRun
    );

    const clients = detectClients(paths, flags.client || 'auto');
    const modeFlag = disable ? 'keyless' : 'full';
    const synced = clients.map((c) => {
      if (c === 'antigravity') return setupAntigravity(paths, modeFlag, dryRun);
      if (c === 'codex') return setupCodex(paths, modeFlag, dryRun, env);
      if (c === 'claude') return setupClaude(paths, modeFlag, dryRun, env);
      if (c === 'cursor') return setupCursor(paths, modeFlag, dryRun);
      return { client: c, status: 'no_mcp_config_needed' };
    });

    return {
      action: 'configure-yddm',
      yddm_mode: nextMode,
      credential_saved: Boolean(keyVal),
      credential_path: keyVal ? paths.credFile : null,
      config_file: paths.configFile,
      clients_updated: synced,
      dry_run: dryRun,
    };
  }

  if (command === 'install') {
    let keyVal = typeof flags['yddm-key'] === 'string' ? flags['yddm-key'].trim() : '';
    if (flags['yddm-key-stdin']) {
      keyVal = fs.readFileSync(0, 'utf8').trim();
    }
    if (keyVal) {
      writeJsonSecure(paths.credFile, { api_key: keyVal }, 0o600, dryRun);
    }

    const credAfter = keyVal ? { configured: true, source: paths.credFile } : loadYddmCredentialInfo(env);
    let mode = String(flags.mode || 'auto').toLowerCase();
    if (mode === 'auto') {
      mode = credAfter.configured ? 'full' : 'keyless';
    }
    if (mode !== 'full' && mode !== 'keyless') {
      throw new Error(`Invalid --mode "${flags.mode}". Use auto, full, or keyless.`);
    }

    const existingCfg = readJsonSafe(paths.configFile, {});
    writeJsonSecure(
      paths.configFile,
      {
        ...(existingCfg && typeof existingCfg === 'object' ? existingCfg : {}),
        yddm_mode: mode === 'keyless' ? 'disabled' : 'enabled',
        install_dir: REPO_ROOT,
        updated_at: new Date().toISOString(),
      },
      0o644,
      dryRun
    );

    const clients = detectClients(paths, flags.client || 'auto');
    const results = [];
    for (const c of clients) {
      if (c === 'antigravity') results.push(setupAntigravity(paths, mode, dryRun));
      else if (c === 'codex') results.push(setupCodex(paths, mode, dryRun, env));
      else if (c === 'claude') results.push(setupClaude(paths, mode, dryRun, env));
      else if (c === 'cursor') results.push(setupCursor(paths, mode, dryRun));
      else if (c === 'openclaw') results.push(setupOpenClaw(paths, dryRun));
    }

    return {
      action: 'install',
      mode: mode === 'keyless' ? 'keyless_degraded' : 'full_with_yddm',
      yddm_configured: credAfter.configured,
      config_file: paths.configFile,
      clients: results,
      dry_run: dryRun,
    };
  }

  if (command === 'uninstall') {
    const clients = detectClients(paths, flags.client || 'auto');
    const results = [];
    for (const c of clients) {
      if (c === 'antigravity') results.push(uninstallAntigravity(paths, dryRun));
      else if (c === 'codex') results.push(uninstallCodex(paths, dryRun, env));
      else if (c === 'claude') results.push(uninstallClaude(paths, dryRun, env));
      else if (c === 'cursor') results.push(uninstallCursor(paths, dryRun));
      else if (c === 'openclaw') results.push(uninstallOpenClaw(paths, dryRun));
    }
    return {
      action: 'uninstall',
      clients: results,
      preserved_credentials_dir: paths.configDir,
      dry_run: dryRun,
      note: 'User credentials (~/.config/deep-researcher/.yddm_credentials.json), other MCP servers, and research outputs were preserved.',
    };
  }

  throw new Error(`Unknown command "${command}". Run with --help for usage.`);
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
  try {
    const result = runSetupCli(process.argv.slice(2), process.env);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (err) {
    process.stderr.write(`${JSON.stringify({ error: err instanceof Error ? err.message : String(err) }, null, 2)}\n`);
    process.exit(1);
  }
}
