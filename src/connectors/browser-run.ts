// Built-in "cloudflare-browser-run": BYOK wrapper over Cloudflare Browser Rendering REST (account id + API token).
import type { McpTool } from '../lib';

type Result = { content: Array<Record<string, unknown>>; isError?: boolean };
const fail = (t: string): Result => ({ content: [{ type: 'text', text: t }], isError: true });
const URL_PROP = { url: { type: 'string', description: 'https URL to render' } };

const TOOLS: McpTool[] = [
  { name: 'render_markdown', description: 'Render a page in a real browser and return it as Markdown.', inputSchema: { type: 'object', properties: URL_PROP, required: ['url'] } },
  { name: 'render_content', description: 'Render a page and return the final HTML after scripts run.', inputSchema: { type: 'object', properties: URL_PROP, required: ['url'] } },
  { name: 'render_links', description: 'Render a page and list the links on it.', inputSchema: { type: 'object', properties: URL_PROP, required: ['url'] } },
  { name: 'render_screenshot', description: 'Screenshot a page (PNG).', inputSchema: { type: 'object', properties: { ...URL_PROP, width: { type: 'number' }, height: { type: 'number' }, full_page: { type: 'boolean' } }, required: ['url'] } },
];
const ENDPOINT: Record<string, string> = { render_markdown: 'markdown', render_content: 'content', render_links: 'links', render_screenshot: 'screenshot' };

export function browserRunProvider(accountId: string, token: string | null) {
  return {
    async listTools() {
      return TOOLS;
    },
    async callTool(name: string, args: any, timeoutMs = 45000): Promise<Result> {
      const ep = ENDPOINT[name];
      if (!ep) return fail(`Unknown tool ${name}`);
      if (!accountId || !token) return fail('Add your Cloudflare account id and an API token with Browser Rendering: Edit in ModuSkill Dashboard -> Modules.');
      const url = String(args?.url || '');
      if (!/^https:\/\//i.test(url)) return fail('url must start with https://');
      const body: Record<string, unknown> = { url };
      if (name === 'render_screenshot') {
        body.viewport = { width: Number(args?.width) || 1440, height: Number(args?.height) || 900 };
        body.screenshotOptions = { fullPage: !!args?.full_page };
      }
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/browser-rendering/${ep}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) return fail(`Browser Rendering HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
      if (ep === 'screenshot') {
        const buf = new Uint8Array(await r.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        return { content: [{ type: 'image', data: btoa(bin), mimeType: 'image/png' }] };
      }
      const j = await r.json<any>();
      const res = j?.result;
      return { content: [{ type: 'text', text: typeof res === 'string' ? res : JSON.stringify(res, null, 2) }] };
    },
  };
}
