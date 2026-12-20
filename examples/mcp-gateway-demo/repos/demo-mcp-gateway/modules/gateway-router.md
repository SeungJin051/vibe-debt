---
vibedebt_type: module
status: draft
repo: demo-mcp-gateway
layer: [be]
source_files:
  - services/gateway/src/router.ts
  - services/gateway/src/handshake.ts
source_commit: 7e4c19a
updated_at: 2026-12-18
tags: [be, routing, mcp]
---

# Module: gateway-router

<!-- vibedebt:auto:start -->
## Responsibility
Resolves tool names against the cached capability table and dispatches requests to the right [[upstream-adapter]].

## Key Symbols
| Symbol | Location | Purpose |
|---|---|---|
| `dispatchTool` | `services/gateway/src/router.ts:88` | Routes `tools/call` to target upstream |
| `refreshCatalog` | `services/gateway/src/router.ts:51` | Rebuilds tool-to-upstream lookup map |

## Relationships
- **Callers**: [[gateway-http-boundary]], [[tools-call-flow]], [[session-init-flow]]
- **Callees**: [[upstream-adapter]]
- **Data**: [[postgres-gateway-db]]
- **Concepts**: [[MCP Protocol]]
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
Tool namespace prefix (`serverId.toolName`) prevents silent collisions when two upstream MCP servers register a `search` tool.
