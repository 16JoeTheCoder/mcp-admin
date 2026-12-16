// Opt-in modules. Served from code (no D1 table): versioned with the Worker, zero reads on the hot path.
// group 'local' = tools that run on your own computer (no hub quota, no Browser Run cap); the admin shows setup steps, nothing is added to the hub.
export type ModuleGroup = 'keyless' | 'byok' | 'legacy' | 'local';
export type AuthBadge = 'Keyless Free' | 'BYOK Free Tier' | 'Low Quota Warning' | 'Local, No Cap';

/** One setup command, with the exact place to run it. */
export interface SetupStep {
  where: string;
  cmd?: string;
  note?: string;
}

export interface ModuleTemplate {
  slug: string;
  name: string;
  /** connectors.name used when added (defaults to slug). */
  connector?: string;
  category: string;
  group: ModuleGroup;
  badge: AuthBadge;
  /** builtin modules run inside the Worker; remote ones are Streamable HTTP MCP URLs; local ones run on your computer. */
  kind: 'builtin' | 'remote' | 'local';
  endpoint: string;
  auth_header?: string;
  auth_scheme?: string;
  /** token: key optional/required; oauth: upstream OAuth; account: needs a provider account id too. */
  auth: 'none' | 'optional-key' | 'key' | 'oauth' | 'account+key';
  free_tier: string;
  warning?: string;
  timeout_ms?: number;
  disabled_tools?: string[];
  hint?: string;
  summary: string;
  /** Official page where a free API key or token is created. */
  key_url?: string;
  /** One line on what the free key unlocks. */
  key_why?: string;
  /** local modules: install steps in order. */
  setup?: SetupStep[];
}

export const MODULE_TEMPLATES: ModuleTemplate[] = [
  { slug: 'context7', name: 'Context7', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.context7.com/mcp', auth: 'optional-key', auth_header: 'CONTEXT7_API_KEY', auth_scheme: '', free_tier: 'Keyless; free key raises limits', summary: 'Version-specific library and framework docs.', key_url: 'https://context7.com/dashboard', key_why: 'Free key lifts the keyless rate limit.' },
  { slug: 'deepwiki', name: 'DeepWiki', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.deepwiki.com/mcp', auth: 'none', free_tier: 'Keyless, public repos', timeout_ms: 45000, summary: 'Architecture docs and Q&A for any public GitHub repo.' },
  { slug: 'exa', name: 'Exa Search', category: 'Web Search', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.exa.ai/mcp', auth: 'optional-key', auth_header: 'x-api-key', auth_scheme: '', free_tier: 'Keyless rate-limited tier', summary: 'Neural web search and page fetch.', key_url: 'https://dashboard.exa.ai/api-keys', key_why: 'Free key gives monthly search credits beyond the keyless tier.' },
  { slug: 'firecrawl', name: 'Firecrawl', category: 'Web Data', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.firecrawl.dev/v2/mcp', auth: 'optional-key', free_tier: 'Search, scrape and parse free; key for crawl and map', timeout_ms: 45000, summary: 'Clean Markdown extraction and site structure.', key_url: 'https://www.firecrawl.dev/app/api-keys', key_why: 'Free key unlocks crawl and map.' },
  { slug: 'cloudflare-docs', name: 'Cloudflare Docs', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://docs.mcp.cloudflare.com/mcp', auth: 'none', free_tier: 'Keyless', summary: 'Workers, D1, KV and Agents docs.' },
  { slug: 'ms-learn', name: 'Microsoft Learn', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://learn.microsoft.com/api/mcp', auth: 'none', free_tier: 'Keyless', summary: 'Azure, TypeScript and .NET docs.' },
  { slug: 'aws-knowledge', name: 'AWS Knowledge', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://knowledge-mcp.global.api.aws', auth: 'none', free_tier: 'Keyless', summary: 'AWS API and architecture docs.' },
  { slug: 'shadcn-space', name: 'Shadcn Space', category: 'UI Components', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.shadcnspace.com/mcp', auth: 'none', free_tier: 'Keyless', summary: 'shadcn/ui props, blocks and install commands.' },
  { slug: 'huggingface', name: 'Hugging Face', category: 'AI Models', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://huggingface.co/mcp', auth: 'optional-key', free_tier: 'Keyless read-only; free token adds more tools', summary: 'Search models, datasets, Spaces and papers.', key_url: 'https://huggingface.co/settings/tokens', key_why: 'Free read token unlocks the full toolset.' },
  { slug: 'jina', name: 'Jina Reader', category: 'Web Data', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.jina.ai/v1', auth: 'optional-key', free_tier: 'read_url and screenshots keyless; free key for search', timeout_ms: 45000, summary: 'Page to Markdown, screenshots, web and arXiv search. A browserless fallback when Browser Run is capped.', key_url: 'https://jina.ai/', key_why: 'Free key turns on web, arXiv and image search.' },
  { slug: 'grep-app', name: 'Grep by Vercel', category: 'Code Search', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.grep.app', auth: 'none', free_tier: 'Keyless', summary: 'Search code across a million public GitHub repos.' },
  { slug: 'svelte-docs', name: 'Svelte Docs', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.svelte.dev/mcp', auth: 'none', free_tier: 'Keyless', summary: 'Svelte 5 and SvelteKit docs plus an autofixer.' },
  { slug: 'astro-docs', name: 'Astro Docs', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.docs.astro.build/mcp', auth: 'none', free_tier: 'Keyless', summary: 'Current Astro docs search.' },
  { slug: 'openai-docs', name: 'OpenAI Docs', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://developers.openai.com/mcp', auth: 'none', free_tier: 'Keyless', summary: 'OpenAI API and Apps SDK docs.' },
  { slug: 'design-kit', name: 'Design Kit', category: 'Design', group: 'keyless', badge: 'Keyless Free', kind: 'builtin', endpoint: '', auth: 'none', free_tier: 'Unlimited, runs inside the hub', summary: '40+ font pairings, contrast audit, palette tokens, layout rubric.' },

  { slug: 'github', name: 'GitHub', category: 'Dev', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://api.githubcopilot.com/mcp/', auth: 'key', free_tier: 'All GitHub plans; /readonly available', summary: 'Repos, issues and PRs with your PAT.', key_url: 'https://github.com/settings/personal-access-tokens/new', key_why: 'Fine-grained PAT, read-only scopes are enough to start.' },
  { slug: 'cloudflare-api', name: 'Cloudflare API', category: 'Infra', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.cloudflare.com/mcp', auth: 'oauth', free_tier: 'Free Cloudflare account', summary: 'The whole Cloudflare API through search and execute.', key_url: 'https://dash.cloudflare.com/profile/api-tokens', key_why: 'OAuth by default; a scoped API token also works.' },
  { slug: 'supabase', name: 'Supabase', category: 'Database', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.supabase.com/mcp?read_only=true', auth: 'key', free_tier: 'Free tier; read-only by default', summary: 'Projects, SQL and docs.', key_url: 'https://supabase.com/dashboard/account/tokens', key_why: 'Personal access token for the free project.' },
  { slug: 'neon', name: 'Neon', category: 'Database', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.neon.tech/mcp', auth: 'key', free_tier: 'Free tier', summary: 'Serverless Postgres branches, SQL and migrations.', key_url: 'https://console.neon.tech/app/settings/api-keys', key_why: 'API key from the free plan.' },
  { slug: 'figma', name: 'Figma', category: 'Design', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.figma.com/mcp', auth: 'oauth', free_tier: 'Works on the Starter plan', summary: 'Frames, variables and components from your files.' },
  { slug: 'sentry', name: 'Sentry', category: 'Observability', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.sentry.dev/mcp', auth: 'oauth', free_tier: 'Developer tier', summary: 'Issues, stack traces and releases.' },
  { slug: 'linear', name: 'Linear', category: 'Productivity', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.linear.app/mcp', auth: 'oauth', free_tier: 'Free tier', summary: 'Issues, projects and cycles.' },
  { slug: 'notion', name: 'Notion', category: 'Knowledge', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.notion.com/mcp', auth: 'oauth', free_tier: 'Free tier', summary: 'Pages and databases as Markdown.' },
  { slug: 'brightdata', name: 'Bright Data (scoped)', category: 'Web Scraping', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.brightdata.com/mcp?token={{API_KEY}}&tools=search_engine,web_fetch,scrape_batch,search_engine_batch', auth: 'key', free_tier: 'Free search and fetch', timeout_ms: 45000, disabled_tools: ['search_dataset'], hint: 'Full toolset: drop the tools= part of the URL. search_dataset needs list_dataset_fields first, and dataset records are billed per record.', summary: 'Search, fetch and batch scraping.', key_url: 'https://brightdata.com/cp', key_why: 'API key from the control panel; search and fetch stay free.' },
  { slug: 'cloudflare-browser-run', name: 'Cloudflare Browser Run', category: 'Browser', group: 'byok', badge: 'BYOK Free Tier', kind: 'builtin', endpoint: '', auth: 'account+key', free_tier: 'Your own 10 min/day Browser Rendering tier', timeout_ms: 45000, summary: 'Stateless markdown, HTML, links and screenshots.', key_url: 'https://dash.cloudflare.com/profile/api-tokens', key_why: 'Token with Browser Rendering Edit, from your own account, so its 10 min/day is yours alone.' },
  { slug: 'unsplash', name: 'Unsplash', category: 'Media', group: 'byok', badge: 'BYOK Free Tier', kind: 'builtin', endpoint: '', auth: 'key', free_tier: '50 req/hr demo, 5,000/hr production', summary: 'Stock photo search.', key_url: 'https://unsplash.com/oauth/applications', key_why: 'Create a demo app and paste its Access Key.' },

  { slug: 'tavily', name: 'Tavily', category: 'Web Search', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.tavily.com/mcp/?tavilyApiKey={{API_KEY}}', auth: 'key', free_tier: 'Free monthly credits', summary: 'Search, extract, map and crawl built for agents.', key_url: 'https://app.tavily.com', key_why: 'Free plan key (starts with tvly-).' },
  { slug: 'apify', name: 'Apify', category: 'Web Scraping', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.apify.com', auth: 'key', free_tier: 'Free plan with monthly platform credit', timeout_ms: 45000, summary: 'Thousands of ready scrapers (Actors) and their docs.', key_url: 'https://console.apify.com/settings/integrations', key_why: 'API token from Settings -> API & Integrations.' },
  { slug: 'globalping', name: 'Globalping', category: 'Network', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.globalping.dev/mcp', auth: 'optional-key', free_tier: 'Free hourly test credits', summary: 'Ping, traceroute, DNS and HTTP checks from probes worldwide.', key_url: 'https://dash.globalping.io/', key_why: 'Free token in Dashboard -> Tokens raises the hourly limit.' },

  { slug: '21st-dev', connector: '21st', name: '21st.dev', category: 'UI Components', group: 'legacy', badge: 'Low Quota Warning', kind: 'remote', endpoint: 'https://21st.dev/api/mcp', auth: 'key', free_tier: '2 installs/day', warning: 'Cap: 2 installs/day', summary: 'React components and landing sections.' },
  { slug: 'custom-remote-mcp', name: 'Custom remote MCP', category: 'Custom', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: '', auth: 'optional-key', free_tier: 'Depends on the server', summary: 'Any https Streamable HTTP MCP URL.' },

  // ---- local: run on your own computer, so no hub quota and no Browser Run cap ----
  { slug: 'chrome-devtools-mcp', name: 'Chrome DevTools MCP', category: 'Browser', group: 'local', badge: 'Local, No Cap', kind: 'local', endpoint: '', auth: 'none', free_tier: 'Unlimited, uses your own Chrome', summary: 'Drive and debug your real Chrome: navigate, click, screenshots, console, network, Lighthouse-style performance traces. Best replacement for the hub browser when it hits the daily cap.',
    setup: [
      { where: 'Windows PowerShell', cmd: 'node -v', note: 'Needs a current Node.js LTS and current stable Chrome. If node is missing or not an LTS release, install the LTS from nodejs.org, then open a new PowerShell.' },
      { where: 'Windows PowerShell', cmd: 'claude mcp add chrome-devtools -- npx -y chrome-devtools-mcp@latest', note: 'Registers it with Claude Code. Chrome must be installed.' },
      { where: 'Claude Code', cmd: '/mcp', note: 'Check chrome-devtools shows as connected.' },
    ] },
  { slug: 'agent-browser', name: 'Vercel agent-browser', category: 'Browser', group: 'local', badge: 'Local, No Cap', kind: 'local', endpoint: '', auth: 'none', free_tier: 'Unlimited, local Chrome for Testing', summary: 'Fast browser CLI for agents with compact page snapshots and element refs. Pairs with its Claude Code skill.',
    setup: [
      { where: 'Windows PowerShell', cmd: 'npm install -g agent-browser' },
      { where: 'Windows PowerShell', cmd: 'agent-browser install', note: 'Downloads Chrome for Testing the first time. Headless by default; add --headed to watch it.' },
      { where: 'Windows PowerShell, in your project folder', cmd: 'npx skills add vercel-labs/agent-browser', note: 'Installs the agent-browser skill so Claude Code knows the commands.' },
    ] },
  { slug: 'frontman', name: 'Frontman', category: 'Visual Editing', group: 'local', badge: 'Local, No Cap', kind: 'local', endpoint: '', auth: 'none', free_tier: 'Open source; needs your own AI provider key', summary: 'Click elements in your running dev site and edit them with AI. For Next.js, Vite or Astro projects.',
    setup: [
      { where: 'VS Code terminal, in the web project folder', note: 'Use the one that matches the project (check package.json): only one per app.' },
      { where: 'VS Code terminal, Next.js project', cmd: 'npx @frontman-ai/nextjs install' },
      { where: 'VS Code terminal, Vite project', cmd: 'npx @frontman-ai/vite install' },
      { where: 'VS Code terminal, Astro project', cmd: 'npx astro add @frontman-ai/astro' },
      { where: 'Browser', cmd: 'http://localhost:3000/frontman', note: 'Start the dev server first, use its port. Sign in with GitHub or Google, then Settings -> Providers to add an AI key.' },
    ] },
];

export const moduleBySlug = (slug: string) => MODULE_TEMPLATES.find((m) => m.slug === slug);
