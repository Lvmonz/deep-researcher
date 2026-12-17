# 部署、升级与回滚说明（`ops/deploy/README.md`）

本工程为纯本机运行的 Node.js MCP 与 Agent Skill 套件，无远程自建服务端部署流程；交付运维围绕「仓库克隆 → 本机安装与模式选择（Full vs Keyless 降级）→ 验证握手 → 升级/回滚 → 安全卸载」展开。

## 1. 标准安装与验证入口
```sh
# 1. 环境与单测离线自检
make check

# 2. 按交互/命令行选择模式（示例：无 YDDM Key 时部署纯公开降级版）
node scripts/setup.mjs install --mode keyless --client auto

# 3. 若已有 YDDM API Key，通过标准输入注入（避免 Key 留在 shell 历史）
printf '%s' "$YDDM_API_KEY" | node scripts/setup.mjs install --mode full --yddm-key-stdin --client auto
```

## 2. 模式热切换（无需重新克隆）
```sh
# 降级为纯公开免 Key 版（保留已有凭据文件不被删除，仅写入 disabled 开关与 --no-yddm 参数）
node scripts/setup.mjs configure-yddm --disable

# 后续取得 YDDM Key 后升级为 Full Max 版
printf '%s' "$YDDM_API_KEY" | node scripts/setup.mjs configure-yddm --key-stdin
```

## 3. 版本升级与失败回滚
1. 更新前记录当前提交：`git -C ~/.agents/skills/deep-researcher rev-parse HEAD`。
2. 拉取更新：`git -C ~/.agents/skills/deep-researcher pull --ff-only origin main`。
3. 复跑 `make check` 与 `node scripts/setup.mjs install --client auto`（保持已有模式与凭据不变）。
4. 若校验失败，执行 `git -C ~/.agents/skills/deep-researcher checkout <旧commit>` 并复跑 `node scripts/setup.mjs install --client auto` 恢复原状态。
