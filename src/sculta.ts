import { loadSculta, getSpecTopic, type ScultaSession, type ScultaExportFormat, type ScultaDialect } from 'sculta-3d/workerd';
import { b64, randomToken, type Env, type McpTool } from './lib';

type CallResult = { content: Array<Record<string, unknown>>; isError?: boolean };

const INLINE_LIMIT_BYTES = 180_000;
const SESSION_TTL = 60 * 60 * 24;
const EXPORT_TTL = 60 * 60;

interface PersistedStep {
  code: string;
  dialect?: ScultaDialect;
  strict?: boolean;
  unit?: string;
}

interface PersistedSession {
  unit: string;
  steps: PersistedStep[];
  checkpoints: Record<string, number>;
}

const MIME_MAP: Record<string, { mime: string; ext: string }> = {
  glb: { mime: 'model/gltf-binary', ext: 'glb' },
  svg: { mime: 'image/svg+xml', ext: 'svg' },
  png: { mime: 'image/png', ext: 'png' },
  step: { mime: 'application/step', ext: 'step' },
  stp: { mime: 'application/step', ext: 'step' },
  stl: { mime: 'model/stl', ext: 'stl' },
  obj: { mime: 'model/obj', ext: 'obj' },
  '3mf': { mime: 'model/3mf', ext: '3mf' },
};

export const SCULTA_TOOLS: McpTool[] = [
  {
    name: 'sculta_eval',
    description:
      'Evaluate a Sculta 3D polyhedral/CAD modeling script (pipe or compact dialect) transactionally in Rust WASM. Returns part invariants, diff, and warnings. Session state persists across calls.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Sculta pipe or compact DSL script (e.g. "body = box(2,1,1) | bevel(0.1)")' },
        dialect: { type: 'string', enum: ['pipe', 'compact'], description: 'Modeling dialect (default "pipe")' },
        strict: { type: 'boolean', description: 'Roll back automatically on non-manifold/invariant errors (default true)' },
        unit: { type: 'string', enum: ['m', 'cm', 'mm', 'um', 'in', 'ft'], description: 'Model unit (default "m")' },
        reset: { type: 'boolean', description: 'Reset the session before evaluating this code' },
        session_id: { type: 'string', description: 'Optional session identifier (defaults to MCP session or "default")' },
      },
      required: ['code'],
    },
  },
  {
    name: 'sculta_inspect',
    description:
      'Inspect the current Sculta 3D scene invariants, single-part features (planes/bores/wall thickness), geometric craftsmanship lint & assembly contacts, or language spec topic.',
    inputSchema: {
      type: 'object',
      properties: {
        part: { type: 'string', description: 'Inspect a specific named part (invariants + geometric features)' },
        lint: { type: 'boolean', description: 'Run Layer A geometric craftsmanship lint and part contact graph' },
        topic: {
          type: 'string',
          enum: ['deform', 'curves', 'uv', 'normals', 'remesh', 'scene'],
          description: 'Return Sculta language specification for a topic',
        },
        session_id: { type: 'string', description: 'Optional session identifier' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'sculta_tx',
    description: 'Copy-on-write snapshot transaction control for a Sculta 3D modeling session: checkpoint, rollback, undo, or reset.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['checkpoint', 'rollback', 'undo', 'reset'] },
        tag: { type: 'string', description: 'Checkpoint name for checkpoint/rollback' },
        session_id: { type: 'string', description: 'Optional session identifier' },
      },
      required: ['action'],
    },
  },
  {
    name: 'sculta_export',
    description:
      'Export the current Sculta 3D part or full scene to GLB, SVG, PNG, or STEP (plus STL/OBJ/3MF). Small outputs return inline as base64 MCP resource blocks; larger exports are cached in KV with a token-gated /export/:id download URL.',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['glb', 'svg', 'png', 'step', 'stl', 'obj', '3mf'], description: 'Export format' },
        code: { type: 'string', description: 'Optional one-shot Sculta script to evaluate before exporting' },
        part: { type: 'string', description: 'Named part to export (omit when scene=true)' },
        scene: { type: 'boolean', description: 'Export all named scene parts combined' },
        size: { type: 'integer', description: 'PNG render width/height in pixels (default 512)' },
        view: { type: 'string', enum: ['quad', 'front', 'back', 'right', 'left', 'top', 'iso'], description: 'Camera view for PNG render (default "quad")' },
        unit: { type: 'string', enum: ['m', 'cm', 'mm', 'um', 'in', 'ft'] },
        session_id: { type: 'string', description: 'Optional session identifier' },
      },
      required: ['format'],
    },
  },
];

const sessKvKey = (sid: string) => `sculta:sess:${sid}`;

async function loadPersisted(env: Env, sid: string): Promise<PersistedSession> {
  const saved = await env.MCP_KV.get<PersistedSession>(sessKvKey(sid), 'json');
  return saved || { unit: 'm', steps: [], checkpoints: {} };
}

async function savePersisted(env: Env, sid: string, state: PersistedSession) {
  await env.MCP_KV.put(sessKvKey(sid), JSON.stringify(state), { expirationTtl: SESSION_TTL });
}

async function hydrateSession(state: PersistedSession): Promise<ScultaSession> {
  const engine = await loadSculta();
  const session = engine.createSession();
  if (state.unit && state.unit !== 'm') session.setUnit(state.unit);
  for (const step of state.steps) {
    session.eval(step.code, {
      dialect: step.dialect || 'pipe',
      strict: step.strict ?? true,
      unit: step.unit,
    });
  }
  return session;
}

async function callFallbackHttp(url: string, name: string, args: any): Promise<CallResult> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args ?? {} } }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Sculta HTTP fallback failed: HTTP ${res.status}`);
  const data = await res.json<any>();
  if (data.error) throw new Error(data.error.message || 'Sculta HTTP error');
  return data.result as CallResult;
}

const textResult = (t: string, isError = false): CallResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

export function scultaProvider(env: Env, opts: { origin: string; sessionId?: string; fallbackUrl?: string }) {
  const fallback = opts.fallbackUrl || env.SCULTA_HTTP_URL;

  return {
    async listTools(): Promise<McpTool[]> {
      return SCULTA_TOOLS;
    },

    async callTool(rawName: string, args: any): Promise<CallResult> {
      const name = rawName.startsWith('sculta_') ? rawName : `sculta_${rawName}`;
      const sid = String(args?.session_id || opts.sessionId || 'default').slice(0, 80);

      try {
        if (name === 'sculta_inspect' && args?.topic) {
          const spec = await getSpecTopic(String(args.topic));
          return textResult(spec);
        }

        if (name === 'sculta_tx') {
          const action = String(args?.action || '');
          const tag = args?.tag ? String(args.tag) : undefined;
          const state = await loadPersisted(env, sid);

          if (action === 'reset') {
            await savePersisted(env, sid, { unit: 'm', steps: [], checkpoints: {} });
            return textResult(JSON.stringify({ ok: true, action: 'reset', session_id: sid, steps: 0 }, null, 2));
          }
          if (action === 'checkpoint') {
            const cp = tag || `cp-${Object.keys(state.checkpoints).length + 1}`;
            state.checkpoints[cp] = state.steps.length;
            await savePersisted(env, sid, state);
            return textResult(JSON.stringify({ ok: true, action: 'checkpoint', tag: cp, step_index: state.steps.length }, null, 2));
          }
          if (action === 'undo') {
            if (!state.steps.length) return textResult(JSON.stringify({ ok: true, action: 'undo', message: 'Nothing to undo', steps: 0 }, null, 2));
            state.steps.pop();
            await savePersisted(env, sid, state);
            return textResult(JSON.stringify({ ok: true, action: 'undo', remaining_steps: state.steps.length }, null, 2));
          }
          if (action === 'rollback') {
            const idx = tag && tag in state.checkpoints ? state.checkpoints[tag] : Math.max(0, state.steps.length - 1);
            state.steps = state.steps.slice(0, idx);
            await savePersisted(env, sid, state);
            return textResult(JSON.stringify({ ok: true, action: 'rollback', tag: tag || null, remaining_steps: state.steps.length }, null, 2));
          }
          return textResult(`Unknown tx action "${action}". Expected checkpoint, rollback, undo, or reset.`, true);
        }

        if (name === 'sculta_eval') {
          const code = String(args?.code || '').trim();
          if (!code) return textResult('sculta_eval requires a non-empty "code" string.', true);
          const state: PersistedSession = args?.reset ? { unit: args?.unit || 'm', steps: [], checkpoints: {} } : await loadPersisted(env, sid);
          if (args?.unit) state.unit = String(args.unit);
          const session = await hydrateSession(state);
          try {
            const dialect = (args?.dialect || 'pipe') as ScultaDialect;
            const strict = args?.strict ?? true;
            const obs = session.eval(code, { dialect, strict, unit: args?.unit });
            if (obs.ok) {
              state.steps.push({ code, dialect, strict, unit: args?.unit });
              // Keep bounded history
              if (state.steps.length > 64) state.steps = state.steps.slice(-64);
              await savePersisted(env, sid, state);
            }
            return textResult(
              JSON.stringify(
                {
                  ok: obs.ok,
                  session_id: sid,
                  steps: state.steps.length,
                  elapsed_ms: obs.elapsed_ms,
                  boolean_approximate: obs.boolean_approximate,
                  parts: obs.parts,
                  diff: obs.diff,
                  warnings: obs.warnings,
                  text: obs.text,
                },
                null,
                2,
              ),
              !obs.ok,
            );
          } finally {
            session.free();
          }
        }

        if (name === 'sculta_inspect') {
          const state = await loadPersisted(env, sid);
          const session = await hydrateSession(state);
          try {
            if (args?.lint) {
              const report = session.lint();
              return textResult(JSON.stringify(report, null, 2));
            }
            if (args?.part) {
              const partName = String(args.part);
              const inv = session.invariants(partName);
              const feat = session.features(partName);
              const summary = session.inspectPart(partName);
              return textResult(JSON.stringify({ part: partName, summary, invariants: inv, features: feat.features }, null, 2));
            }
            const obs = session.inspect();
            const sync = session.syncStatus();
            return textResult(JSON.stringify({ session_id: sid, steps: state.steps.length, sync, parts: obs.parts, text: obs.text }, null, 2));
          } finally {
            session.free();
          }
        }

        if (name === 'sculta_export') {
          const fmtRaw = String(args?.format || 'glb').toLowerCase();
          const info = MIME_MAP[fmtRaw];
          if (!info) return textResult(`Unsupported format "${fmtRaw}". Use glb, svg, png, step, stl, obj, or 3mf.`, true);
          const fmt = (fmtRaw === 'stp' ? 'step' : fmtRaw) as ScultaExportFormat;

          const state = await loadPersisted(env, sid);
          const session = await hydrateSession(state);
          try {
            if (args?.code) {
              const obs = session.eval(String(args.code), { strict: true, unit: args?.unit });
              if (!obs.ok) return textResult(`Sculta eval error before export: ${obs.text}`, true);
            }
            const size = Math.min(2048, Math.max(128, Number(args?.size) || 512));
            const view = String(args?.view || 'quad');
            const part = args?.part ? String(args.part) : undefined;
            const useScene = Boolean(args?.scene) || !part;

            let bytes: Uint8Array;
            if (fmt === 'png') {
              bytes = session.exportViewPngBytes({ part, scene: useScene, size, view });
            } else if (fmt === 'svg') {
              const svgText = useScene ? session.exportSceneSvg() : new TextDecoder().decode(session.exportBytes('svg', { part }));
              bytes = new TextEncoder().encode(svgText);
            } else if (useScene) {
              bytes = session.exportSceneBytes(fmt);
            } else {
              bytes = session.exportBytes(fmt, { part, size, view });
            }

            const exportId = randomToken(16);
            const filename = `${part || 'scene'}.${info.ext}`;
            const downloadUrl = `${opts.origin}/export/${exportId}`;
            const meta = { mimeType: info.mime, filename, byteLength: bytes.byteLength, createdAt: new Date().toISOString() };

            // Always cache in KV for token-gated /export/:id download
            await env.MCP_KV.put(`export:${exportId}`, new Uint8Array(bytes).buffer, {
              expirationTtl: EXPORT_TTL,
              metadata: meta,
            });

            const content: Array<Record<string, unknown>> = [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    ok: true,
                    format: fmt,
                    filename,
                    mime_type: info.mime,
                    bytes: bytes.byteLength,
                    inline_resource: bytes.byteLength <= INLINE_LIMIT_BYTES,
                    download_url: downloadUrl,
                    auth_note: 'Fetch download_url with Authorization: Bearer <HUB_BEARER_TOKEN>',
                    expires_in_seconds: EXPORT_TTL,
                  },
                  null,
                  2,
                ),
              },
            ];

            if (bytes.byteLength <= INLINE_LIMIT_BYTES) {
              const encoded = b64(bytes);
              content.push({
                type: 'resource',
                resource: {
                  uri: `sculta://export/${exportId}/${filename}`,
                  mimeType: info.mime,
                  blob: encoded,
                },
              });
              if (fmt === 'png') {
                content.push({ type: 'image', data: encoded, mimeType: 'image/png' });
              }
            }
            return { content };
          } finally {
            session.free();
          }
        }

        return textResult(`Unknown sculta tool "${rawName}"`, true);
      } catch (e: any) {
        if (fallback && /^https:\/\//i.test(fallback)) {
          return callFallbackHttp(fallback, name, args);
        }
        return textResult(`sculta error: ${e?.message || e}`, true);
      }
    },
  };
}
