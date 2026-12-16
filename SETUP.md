# Setup and deployment

Everything runs on **Cloudflare**. This repo has **no Firebase** code or config, and no Firebase account or project is assumed: there is nothing to deploy to Firebase from here.

## What gets deployed
One Worker, `mcp-hub` (`wrangler.jsonc`):
- Routes: `mcp.josefyang.com` and `moduskill.josefyang.com` (custom domains).
- Bindings: D1 `DB` (mcp-hub-db), KV `MCP_KV`, Browser `BROWSER`, Durable Object `PlaywrightMCP`.
- Secrets (set once with `npx wrangler secret put NAME`): `HUB_BEARER_TOKEN`, `ENCRYPTION_KEY`, `ADMIN_PASSWORD`, `GITHUB_TOKEN`.
- Pages it serves: `/` landing, `/how`, `/try`, `/connect`, `/store`, `/store/skill/:slug`, `/docs`, `/blog`, `/blog/:slug`, `/privacy`, `/security`, `/terms`, `/sitemap.xml`, `/robots.txt`, `/admin` console, `/assets/tokens.css`, `/oauth/*`, `/healthz`.
- APIs: `/mcp/*` (MCP, bearer), `/v1/tools/:branch` (OpenAI-style tools, bearer), `/api/public/{route,catalog,skill/:slug}` (read-only, official tier), `/api/admin/*` (signed-in).

## Local
```bash
npm ci
npm run typecheck
npx wrangler d1 migrations apply mcp-hub-db --local
node scripts/seed-official-catalog.mjs && npx wrangler d1 execute mcp-hub-db --local --file=seeds/official-catalog.sql
npx wrangler dev        # http://localhost:8787/ and /admin
BASE=http://127.0.0.1:8787 TOKEN=<HUB_BEARER_TOKEN from .dev.vars> node scripts/smoke-upgrade.mjs
```
`.dev.vars` and `.secrets.local` hold local secrets and are git-ignored.

## Agentic deployment: Cloudflare
Run from the repo root in a terminal where `wrangler` is logged in (or `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` are set).
1. `git checkout main && git pull`
2. `npm ci && npm run typecheck`
3. Only if `migrations/` changed: `npx wrangler d1 migrations apply mcp-hub-db --remote` (stop if it fails).
   Official catalogue (after migration 0004): `node scripts/seed-official-catalog.mjs` writes the git-ignored `seeds/official-catalog.sql` from upstream GitHub, then `npx wrangler d1 execute mcp-hub-db --remote --file=seeds/official-catalog.sql`. Safe to re-run (upserts).
4. Custom domains: before the first deploy that adds a hostname, confirm in the Cloudflare dashboard (Workers & Pages, and DNS for josefyang.com) that the hostname is not already bound to another Worker, Pages project or DNS record. Wrangler fails the deploy if it is.
5. `npx wrangler deploy`
6. Verify:
   - `curl -sI https://moduskill.josefyang.com/` → 200, `content-type: text/html`
   - `curl -sI https://mcp.josefyang.com/assets/tokens.css` → 200, `text/css`
   - `curl -s https://mcp.josefyang.com/healthz` → `{"ok":true}`
   - `curl -s -o /dev/null -w '%{http_code}' -X POST https://mcp.josefyang.com/mcp/all` → 401
   - `node scripts/verify.mjs` (needs `HUB_BEARER_TOKEN` or `.secrets.local`)
   - `BASE=https://moduskill.josefyang.com TOKEN=<hub token> node scripts/smoke-upgrade.mjs` (public pages, catalogue, auth gates, MCP and `/v1/tools`)
   - `curl -s -o /dev/null -w '%{http_code}' https://moduskill.josefyang.com/connect` → 301 (to `/docs#d-cli`)
   - Open `/admin` in a browser: sign-in panel and console load styled.
   - In `/admin`: the start view shows scope cards (4 per row on a laptop), Ctrl K (Cmd K on Mac) opens search, and turning off a connector that sits on several branches asks "only here or all". Check at 1440x900 and 390x844, light and dark.
7. Rollback: `npx wrangler rollback` (previous version), or `npx wrangler deployments list` then `npx wrangler rollback <version-id>`.

## Agentic deployment: Firebase
Nothing to deploy. Before assuming otherwise, check: `ls firebase.json .firebaserc` (both absent) and `grep -ri firebase src package.json` (no hits). If Firebase is added later, record the project id in `.firebaserc`, add `firebase deploy --only <targets> --project <id>` here, and state the account/project before any deploy.
