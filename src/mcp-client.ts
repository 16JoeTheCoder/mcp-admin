import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import type { McpTool } from './lib';

type Fetcher = (req: Request) => Promise<Response>;

export class McpRpcError extends Error {
  constructor(message: string, public code?: number, public status?: number) {
    super(message);
  }
}

export class McpTimeoutError extends McpRpcError {
  constructor(public timeoutMs: number) {
    super(`Timed out after ${timeoutMs}ms`);
  }
}

/** Minimal Streamable HTTP MCP client (JSON or SSE responses). Works against remote servers and in-process DOs. */
export class McpHttpClient {
  sessionId?: string;
  protocolVersion = LATEST_PROTOCOL_VERSION;
  private nextId = 1;

  constructor(
    private url: string,
    private headers: Record<string, string> = {},
    private fetcher: Fetcher = (r) => fetch(r),
    private timeoutMs = 10000,
  ) {}

  private buildHeaders() {
    const h: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...this.headers,
    };
    if (this.sessionId) h['mcp-session-id'] = this.sessionId;
    if (this.sessionId) h['mcp-protocol-version'] = this.protocolVersion;
    return h;
  }

  async notify(method: string, params?: unknown) {
    const res = await this.fetcher(
      new Request(this.url, { method: 'POST', headers: this.buildHeaders(), body: JSON.stringify({ jsonrpc: '2.0', method, params }) }),
    );
    await res.body?.cancel();
  }

  async request<T = any>(method: string, params?: unknown, timeoutMs = this.timeoutMs): Promise<T> {
    const id = this.nextId++;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await this.fetcher(
        new Request(this.url, {
          method: 'POST',
          headers: this.buildHeaders(),
          body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
          signal: ctrl.signal,
        }),
      );
      const sid = res.headers.get('mcp-session-id');
      if (sid) this.sessionId = sid;
      if (!res.ok) {
        const text = (await res.text()).slice(0, 300);
        throw new McpRpcError(`HTTP ${res.status}${text ? `: ${text}` : ''}`, undefined, res.status);
      }
      const ct = res.headers.get('content-type') || '';
      const msg = ct.includes('text/event-stream') ? await readSse(res, id) : await res.json<any>();
      const one = Array.isArray(msg) ? msg.find((m) => m.id === id) : msg;
      if (!one) throw new McpRpcError('Empty response');
      if (one.error) throw new McpRpcError(one.error.message || 'RPC error', one.error.code);
      return one.result as T;
    } catch (e: any) {
      if (e?.name === 'AbortError' || e?.name === 'TimeoutError') throw new McpTimeoutError(timeoutMs);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  async initialize() {
    const result = await this.request('initialize', {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'mcp-hub', version: '1.0.0' },
    });
    if (result?.protocolVersion) this.protocolVersion = result.protocolVersion;
    await this.notify('notifications/initialized');
    return result;
  }

  async listTools(): Promise<McpTool[]> {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const r = await this.request<{ tools: McpTool[]; nextCursor?: string }>('tools/list', cursor ? { cursor } : {});
      tools.push(...(r.tools || []));
      if (!r.nextCursor) break;
      cursor = r.nextCursor;
    }
    return tools;
  }

  callTool(name: string, args: unknown, timeoutMs?: number) {
    return this.request('tools/call', { name, arguments: args ?? {} }, timeoutMs);
  }
}

async function readSse(res: Response, id: number): Promise<any> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let data = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, '');
        buf = buf.slice(nl + 1);
        if (line.startsWith('data:')) data += line.slice(5).trimStart();
        else if (line === '' && data) {
          try {
            const msg = JSON.parse(data);
            if (msg.id === id || (Array.isArray(msg) && msg.some((m: any) => m.id === id))) return msg;
          } catch {}
          data = '';
        }
      }
    }
    if (data) return JSON.parse(data);
    throw new McpRpcError('Stream closed without a response');
  } finally {
    reader.cancel().catch(() => {});
  }
}
