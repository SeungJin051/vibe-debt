---
vibedebt_type: flow
status: verified
repo: demo-mcp-gateway
layer: [fe, boundary, be]
source_files:
  - apps/web/src/hooks/useToolInvoke.ts
  - services/gateway/src/server.ts
  - services/gateway/src/router.ts
  - services/gateway/src/upstream/adapter.ts
source_commit: 7e4c19a
updated_at: 2026-12-18
verified_at: 2026-12-20
tags: [mcp, tools-call, timeout, boundary]
---

# Flow: tools/call End-to-End Dispatch

<!-- vibedebt:auto:start -->
## How It Works
End-to-end RPC dispatch pipeline for invoking an external MCP tool from the web client through the gateway boundary to an upstream tool server. The gateway validates JSON-RPC 2.0 envelopes at the edge, resolves tenant-scoped tool routes from an in-memory capability catalog, and enforces a strict 15-second cooperative cancellation deadline so slow upstream providers never exhaust gateway sockets or trigger silent duplicate side effects.

## Key Concepts & CS Foundations
- **Idempotency & At-Least-Once Ambiguity** — When an RPC times out over TCP/HTTP, the caller cannot distinguish "never arrived" from "executed on server, response lost". Because MCP tools can mutate external state, blind retries risk duplicate side effects.
- **Cooperative Cancellation (`AbortController`)** — Tying an explicit 15s deadline to the outbound socket ensures hung upstream connections release file descriptors and event-loop resources before Nginx's 30s `proxy_read_timeout` fails with a raw `502`.

## Execution Flow
1. **FE Trigger** — `apps/web/src/hooks/useToolInvoke.ts:34` sends `POST /mcp` with tool name & args via [[fe-mcp-client]].
2. **Envelope Validation** — `services/gateway/src/server.ts:42` checks JSON-RPC 2.0 fields in [[gateway-http-boundary]] per [[MCP Protocol]].
3. **Upstream Routing** — `services/gateway/src/router.ts:88` looks up the registered server in [[gateway-router]].
4. **Upstream RPC + Timeout** — `services/gateway/src/upstream/adapter.ts:112` calls the upstream MCP server with a 15s hard deadline via [[upstream-adapter]].
5. **Error Normalization** — Failures map to typed FE codes via [[FE-BE Error Contract]].

## Protocol / Domain <-> Code Map
| Term / Concept | Code Anchor | Role |
|---|---|---|
| JSON-RPC `tools/call` | `services/gateway/src/router.ts:88` (`dispatchTool`) | Parses `params.name` and selects upstream transport |
| Streamable HTTP `/mcp` | `services/gateway/src/server.ts:42` (`handleMcpPost`) | Accepts single-endpoint JSON-RPC POST requests |
| Hard Deadline (15s) | `services/gateway/src/upstream/adapter.ts:112` (`sendWithTimeout`) | Aborts stalled upstream calls using `AbortController` |

## Failure Modes
- Unknown tool name fails fast at `router.ts:96` with JSON-RPC `-32601` (no upstream network call).
- Upstream timeout (>15s) aborts socket and returns HTTP `504` with `UPSTREAM_TIMEOUT` per [[FE-BE Error Contract]].

## Connected Nodes
- **Modules**: [[fe-mcp-client]], [[gateway-http-boundary]], [[gateway-router]], [[upstream-adapter]]
- **Concepts**: [[MCP Protocol]], [[FE-BE Error Contract]]
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
We chose a hard 15s timeout without automatic retry on `tools/call` because upstream tools can have non-idempotent side effects (e.g. creating tickets or posting messages).

## Guardrails
- Never add automatic blind retries to `tools/call` in `adapter.ts`; tool calls are not guaranteed idempotent.
