---
vibedebt_type: module
status: draft
repo: demo-mcp-gateway
layer: [be]
source_files:
  - services/gateway/src/upstream/adapter.ts
source_commit: 7e4c19a
updated_at: 2026-12-18
tags: [be, transport, timeout]
---

# Module: upstream-adapter

<!-- vibedebt:auto:start -->
## Responsibility
Manages outbound Streamable HTTP transport to downstream MCP servers with strict 15s abort deadlines.

## Key Symbols
| Symbol | Location | Purpose |
|---|---|---|
| `sendWithTimeout` | `services/gateway/src/upstream/adapter.ts:112` | Enforces `AbortController` timeout on outbound RPC |

## Relationships
- **Callers**: [[gateway-router]], [[tools-call-flow]], [[session-init-flow]]
- **Concepts**: [[MCP Protocol]], [[FE-BE Error Contract]]
<!-- vibedebt:auto:end -->

## Guardrails
- Always pass an `AbortSignal` to `fetch()`; never replace with legacy `legacyFetch.ts`.
