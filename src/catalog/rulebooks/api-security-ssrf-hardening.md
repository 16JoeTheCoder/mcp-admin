---
name: api-security-ssrf-hardening
description: Rules for any API or Worker that fetches a URL a user supplied, stores a third-party token, or proxies another service. Use before shipping webhooks, link previews, MCP proxies or importers.
---

# API security: SSRF and token hardening

Any endpoint that fetches a URL someone else typed is an outbound request made with your network position and your credentials. Treat it as untrusted input all the way to the socket.

## Validate the URL before the first byte leaves

- Parse with `new URL()`. Reject anything that throws.
- Allow `https:` only. No `http:`, `file:`, `gopher:`, `data:` or `ftp:`.
- Reject userinfo (`https://user:pass@host`). It hides the real host from reviewers and logs.
- Reject hosts that are IP literals, decimal or hex encoded numbers (`2130706433`, `0x7f000001`), and anything ending in `.local`, `.internal`, `.localhost` or a bare single label.
- Block private and special ranges after resolution when your runtime lets you resolve: `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16` (cloud metadata), `100.64.0.0/10`, `0.0.0.0/8`, `::1`, `fc00::/7`, `fe80::/10`.
- Replace template placeholders such as `{{API_KEY}}` with a dummy value before validating, then substitute the real secret only at call time.

## Control the request

- Set `redirect: 'manual'` and re-validate every `Location` before following, with a hop limit of 3. Most SSRF bypasses are open redirects.
- Always pass a timeout (`AbortSignal.timeout`). Default 10 s for discovery and health checks, 30 s for tool calls, 60 s hard ceiling.
- Cap response size. Read the body as a stream and stop at your limit instead of `await r.text()` on an unknown payload.
- Strip inbound hop headers. Never forward the caller's `Authorization` or cookies to a user-supplied host.

## Store tokens like they will leak

- Encrypt third-party tokens at rest with AES-GCM and a key held as a platform secret, never in code or a config file.
- Show only a mask (`sk-…a1f3`) after save. Never return the plaintext from any read endpoint.
- Put the token in a header when the upstream allows it. Query-string tokens end up in logs; if you must use one, redact URLs before logging.
- Scope tokens to the least privilege the feature needs and prefer read-only modes (`/readonly`, `read_only=true`).

## Fail safely

- Return a short, generic error to the caller and log the detailed one server-side.
- Distinguish quota (429 or "limit reached" text) from failure, put that upstream in a short cooldown, and tell the user how to fix it instead of retrying in a loop.
- Rate-limit endpoints that trigger outbound fetches per caller.

## Review checklist

1. Can a caller make the server fetch `http://169.254.169.254/`? Test it.
2. Can a redirect take a validated URL somewhere private?
3. Does any log line contain a token or a full URL with a token?
4. Is every outbound fetch bounded in time and size?
5. Can a read endpoint return a stored secret?
