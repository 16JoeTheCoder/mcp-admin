// The 23 opt-in modules. Served from code (no D1 table): versioned with the Worker, zero reads on the hot path.
export type ModuleGroup = 'keyless' | 'byok' | 'legacy';
export type AuthBadge = 'Keyless Free' | 'BYOK Free Tier' | 'Low Quota Warning';

export interface ModuleTemplate {
  slug: string;
  name: string;
  /** connectors.name used when added (defaults to slug). */
  connector?: string;
  category: string;
  group: ModuleGroup;
  badge: AuthBadge;
  /** builtin modules run inside the Worker; remote ones are Streamable HTTP MCP URLs. */
  kind: 'builtin' | 'remote';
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
}

export const MODULE_TEMPLATES: ModuleTemplate[] = [
  { slug: 'context7', name: 'Context7', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.context7.com/mcp', auth: 'optional-key', auth_header: 'CONTEXT7_API_KEY', auth_scheme: '', free_tier: 'Keyless; free key raises limits', summary: 'Version-specific library and framework docs.' },
  { slug: 'deepwiki', name: 'DeepWiki', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.deepwiki.com/mcp', auth: 'none', free_tier: 'Keyless, public repos', timeout_ms: 45000, summary: 'Architecture docs and Q&A for any public GitHub repo.' },
  { slug: 'exa', name: 'Exa Search', category: 'Web Search', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.exa.ai/mcp', auth: 'optional-key', auth_header: 'x-api-key', auth_scheme: '', free_tier: 'Keyless rate-limited tier', summary: 'Neural web search and page fetch.' },
  { slug: 'firecrawl', name: 'Firecrawl', category: 'Web Data', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.firecrawl.dev/v2/mcp', auth: 'optional-key', free_tier: 'Search, scrape and parse free; key for crawl and map', timeout_ms: 45000, summary: 'Clean Markdown extraction and site structure.' },
  { slug: 'cloudflare-docs', name: 'Cloudflare Docs', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://docs.mcp.cloudflare.com/mcp', auth: 'none', free_tier: 'Keyless', summary: 'Workers, D1, KV and Agents docs.' },
  { slug: 'ms-learn', name: 'Microsoft Learn', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://learn.microsoft.com/api/mcp', auth: 'none', free_tier: 'Keyless', summary: 'Azure, TypeScript and .NET docs.' },
  { slug: 'aws-knowledge', name: 'AWS Knowledge', category: 'Docs', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://knowledge-mcp.global.api.aws', auth: 'none', free_tier: 'Keyless', summary: 'AWS API and architecture docs.' },
  { slug: 'shadcn-space', name: 'Shadcn Space', category: 'UI Components', group: 'keyless', badge: 'Keyless Free', kind: 'remote', endpoint: 'https://mcp.shadcnspace.com/mcp', auth: 'none', free_tier: 'Keyless', summary: 'shadcn/ui props, blocks and install commands.' },
  { slug: 'design-kit', name: 'Design Kit', category: 'Design', group: 'keyless', badge: 'Keyless Free', kind: 'builtin', endpoint: '', auth: 'none', free_tier: 'Unlimited, runs inside the hub', summary: '40+ font pairings, contrast audit, palette tokens, layout rubric.' },

  { slug: 'github', name: 'GitHub', category: 'Dev', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://api.githubcopilot.com/mcp/', auth: 'key', free_tier: 'All GitHub plans; /readonly available', summary: 'Repos, issues and PRs with your PAT.' },
  { slug: 'cloudflare-api', name: 'Cloudflare API', category: 'Infra', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.cloudflare.com/mcp', auth: 'oauth', free_tier: 'Free Cloudflare account', summary: 'The whole Cloudflare API through search and execute.' },
  { slug: 'supabase', name: 'Supabase', category: 'Database', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.supabase.com/mcp?read_only=true', auth: 'key', free_tier: 'Free tier; read-only by default', summary: 'Projects, SQL and docs.' },
  { slug: 'neon', name: 'Neon', category: 'Database', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.neon.tech/mcp', auth: 'key', free_tier: 'Free tier', summary: 'Serverless Postgres branches, SQL and migrations.' },
  { slug: 'figma', name: 'Figma', category: 'Design', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.figma.com/mcp', auth: 'oauth', free_tier: 'Works on the Starter plan', summary: 'Frames, variables and components from your files.' },
  { slug: 'sentry', name: 'Sentry', category: 'Observability', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.sentry.dev/mcp', auth: 'oauth', free_tier: 'Developer tier', summary: 'Issues, stack traces and releases.' },
  { slug: 'linear', name: 'Linear', category: 'Productivity', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.linear.app/mcp', auth: 'oauth', free_tier: 'Free tier', summary: 'Issues, projects and cycles.' },
  { slug: 'notion', name: 'Notion', category: 'Knowledge', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.notion.com/mcp', auth: 'oauth', free_tier: 'Free tier', summary: 'Pages and databases as Markdown.' },
  { slug: 'brightdata', name: 'Bright Data (scoped)', category: 'Web Scraping', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: 'https://mcp.brightdata.com/mcp?token={{API_KEY}}&tools=search_engine,web_fetch,scrape_batch,search_engine_batch', auth: 'key', free_tier: 'Free search and fetch', timeout_ms: 45000, disabled_tools: ['search_dataset'], hint: 'Full toolset: drop the tools= part of the URL. search_dataset needs list_dataset_fields first, and dataset records are billed per record.', summary: 'Search, fetch and batch scraping.' },
  { slug: 'cloudflare-browser-run', name: 'Cloudflare Browser Run', category: 'Browser', group: 'byok', badge: 'BYOK Free Tier', kind: 'builtin', endpoint: '', auth: 'account+key', free_tier: 'Your own 10 min/day Browser Rendering tier', timeout_ms: 45000, summary: 'Stateless markdown, HTML, links and screenshots.' },
  { slug: 'unsplash', name: 'Unsplash', category: 'Media', group: 'byok', badge: 'BYOK Free Tier', kind: 'builtin', endpoint: '', auth: 'key', free_tier: '50 req/hr demo, 5,000/hr production', summary: 'Stock photo search.' },

  { slug: 'a1-gallery', connector: 'a1', name: 'A1 Gallery', category: 'Design Inspo', group: 'legacy', badge: 'Low Quota Warning', kind: 'remote', endpoint: 'https://www.a1.gallery/api/mcp', auth: 'key', free_tier: '30 calls/week, 20/min', warning: 'Strict Cap: 30 calls/wk · 20/min', summary: 'Curated sites with measured design tokens.' },
  { slug: '21st-dev', connector: '21st', name: '21st.dev', category: 'UI Components', group: 'legacy', badge: 'Low Quota Warning', kind: 'remote', endpoint: 'https://21st.dev/api/mcp', auth: 'key', free_tier: '2 installs/day', warning: 'Cap: 2 installs/day', summary: 'React components and landing sections.' },
  { slug: 'custom-remote-mcp', name: 'Custom remote MCP', category: 'Custom', group: 'byok', badge: 'BYOK Free Tier', kind: 'remote', endpoint: '', auth: 'optional-key', free_tier: 'Depends on the server', summary: 'Any https Streamable HTTP MCP URL.' },
];

export const moduleBySlug = (slug: string) => MODULE_TEMPLATES.find((m) => m.slug === slug);
