# mcp-admin · ModuSkill hub

One Cloudflare Worker that serves the ModuSkill MCP hub: a skills router plus connectors on one endpoint per branch (`/mcp/<branch>`, `/mcp/all`), an admin console at `/admin`, and the ModuSkill landing at `/`.

- Setup and deployment: [SETUP.md](SETUP.md)
- Why things are the way they are: [decision.md](decision.md)
- What changed: [log.md](log.md)
- Design tokens: `src/ui/tokens.css` (Patchbay theme)
