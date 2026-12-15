# Setup and deployment

Everything runs on **Cloudflare**. This repo has **no Firebase** code or config: there is nothing to deploy to Firebase from here.

## What gets deployed
One Worker, `mcp-hub` (`wrangler.jsonc`):
- Routes: `mcp.josefyang.com` and `moduskill.josefyang.com` (custom domains).
- Bindings: D1 `DB` (mcp-hub-db), KV `MCP_KV`, Browser `BROWSER`, Durable Object `PlaywrightMCP`.
- Secrets (set once with `npx wrangler secret put NAME`): `HUB_BEARER_TOKEN`, `ENCRYPTION_KEY`, `ADMIN_PASSWORD`, `GITHUB_TOKEN`.
- Pages it serves: `/` landing, `/admin` console, `/assets/tokens.css`, `/oauth/*`, `/mcp/*`, `/healthz`.

## Local
```bash
npm ci
npm run typecheck
npx wrangler dev        # http://localhost:8787/ and /admin
```
`.dev.vars` and `.secrets.local` hold local secrets and are git-ignored.

## Agentic deployment: Cloudflare
Run from the repo root in a terminal where `wrangler` is logged in (or `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` are set).
1. `git checkout main && git pull`
2. `npm ci && npm run typecheck`
3. Only if `migrations/` changed: `npm run migrate`
4. Custom domains: before the first deploy that adds a hostname, confirm in the Cloudflare dashboard (Workers & Pages, and DNS for josefyang.com) that the hostname is not already bound to another Worker, Pages project or DNS record. Wrangler fails the deploy if it is.
5. `npx wrangler deploy`
6. Verify:
   - `curl -sI https://moduskill.josefyang.com/` → 200, `content-type: text/html`
   - `curl -sI https://mcp.josefyang.com/assets/tokens.css` → 200, `text/css`
   - `curl -s https://mcp.josefyang.com/healthz` → `{"ok":true}`
   - `curl -s -o /dev/null -w '%{http_code}' -X POST https://mcp.josefyang.com/mcp/all` → 401
   - `node scripts/verify.mjs` (needs `HUB_BEARER_TOKEN` or `.secrets.local`)
   - Open `/admin` in a browser: sign-in panel and console load styled.
7. Rollback: `npx wrangler rollback` (previous version), or `npx wrangler deployments list` then `npx wrangler rollback <version-id>`.

## Agentic deployment: Firebase
Nothing to deploy. Before assuming otherwise, check: `ls firebase.json .firebaserc` (both absent) and `grep -ri firebase src package.json` (no hits). If Firebase is added later, record the project id in `.firebaserc`, add `firebase deploy --only <targets> --project <id>` here, and state the account/project before any deploy.
