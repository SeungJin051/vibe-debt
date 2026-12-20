---
vibedebt_type: module
status: verified
repo: demo-mcp-gateway
layer: [fe]
source_files:
  - apps/web/src/hooks/useToolInvoke.ts
  - apps/web/src/api/mcpClient.ts
source_commit: 7e4c19a
updated_at: 2026-12-18
verified_at: 2026-12-20
tags: [fe, react, hooks]
---

# Module: fe-mcp-client

<!-- vibedebt:auto:start -->
## Responsibility
React hook and typed HTTP client that invokes gateway MCP tools and surfaces normalized errors per [[FE-BE Error Contract]].

## Key Symbols
| Symbol | Location | Purpose |
|---|---|---|
| `useToolInvoke` | `apps/web/src/hooks/useToolInvoke.ts:34` | Manages loading/abort/error UI state |
| `postMcpRpc` | `apps/web/src/api/mcpClient.ts:18` | Sends JSON-RPC payload to `/mcp` |

## Relationships
- **Callers**: [[tools-call-flow]]
- **Callees**: [[gateway-http-boundary]]
- **Concepts**: [[FE-BE Error Contract]]
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
Keeps raw JSON-RPC IDs encapsulated inside `mcpClient.ts` so UI components only handle domain results and typed error codes.
