---
vibedebt_type: flow
status: draft
repo: demo-mcp-gateway
layer: [boundary, be]
source_files:
  - services/gateway/src/server.ts
  - services/gateway/src/handshake.ts
  - services/gateway/src/upstream/adapter.ts
source_commit: 7e4c19a
updated_at: 2026-12-18
tags: [mcp, handshake, caching]
---

# Flow: Session Initialize & Capability Cache

<!-- vibedebt:auto:start -->
## Execution Flow
1. **Initialize Request** — Client sends `initialize` to `services/gateway/src/server.ts:28` in [[gateway-http-boundary]].
2. **Negotiation** — `services/gateway/src/handshake.ts:19` intersects client and gateway protocol versions per [[MCP Protocol]].
3. **Catalog Warmup** — [[gateway-router]] fetches `tools/list` from [[upstream-adapter]] and caches descriptors for 60s.

## Protocol / Domain <-> Code Map
| Term / Concept | Code Anchor | Role |
|---|---|---|
| Capability Negotiation | `services/gateway/src/handshake.ts:19` (`initSession`) | Validates protocol version and supported capabilities |
| Tool Discovery (`tools/list`) | `services/gateway/src/router.ts:51` (`refreshCatalog`) | Populates routing table from upstream servers |

## Failure Modes
- Partial upstream outage degrades gracefully: healthy servers stay routable while failed server is marked degraded for 30s.

## Connected Nodes
- **Modules**: [[gateway-http-boundary]], [[gateway-router]], [[upstream-adapter]]
- **Concepts**: [[MCP Protocol]]
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
60s TTL keeps tool discovery fast without hammering upstream servers on every chat turn.
