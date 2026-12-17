NODE ?= node

.PHONY: bootstrap dev dev-keyless test check status

bootstrap:
	@$(NODE) -e "const major=Number(process.versions.node.split('.')[0]); if(major<20){console.error('Need Node.js >= 20, got '+process.versions.node); process.exit(1);} console.log('Node '+process.version+' OK');"
	@$(NODE) scripts/setup.mjs status

dev:
	@$(NODE) skills/deep-researcher/scripts/local-research-mcp.mjs

dev-keyless:
	@$(NODE) skills/deep-researcher/scripts/local-research-mcp.mjs --no-yddm

test:
	@$(NODE) --test tests/*.test.mjs

status:
	@$(NODE) skills/deep-researcher/scripts/local-research-mcp.mjs --cli research_env_status '{}'

check: bootstrap test status
	@$(NODE) -e "const fs=require('fs'); for (const f of ['package.json','plugin.json','mcp_config.json']) JSON.parse(fs.readFileSync(f,'utf8')); console.log('Manifest JSON check OK');"
	@if command -v agy >/dev/null 2>&1; then agy plugin validate . --json; else echo "agy CLI not installed; skipped agy plugin validate"; fi
