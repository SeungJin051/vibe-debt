---
vibedebt_type: module
status: verified
repo: demo-mcp-gateway
layer: [boundary]
source_files:
  - services/gateway/src/server.ts
  - services/gateway/src/errorMapper.ts
source_commit: 7e4c19a
updated_at: 2026-12-18
verified_at: 2026-12-20
tags: [boundary, http, json-rpc]
---

# Module: gateway-http-boundary

<!-- vibedebt:auto:start -->
## Responsibility
HTTP entry boundary that validates incoming [[MCP Protocol]] payloads and converts internal exceptions into [[FE-BE Error Contract]] responses.

## Key Symbols
| Symbol | Location | Purpose |
|---|---|---|
| `handleMcpPost` | `services/gateway/src/server.ts:42` | Validates JSON-RPC 2.0 request and delegates to router |
| `toClientError` | `services/gateway/src/errorMapper.ts:15` | Maps internal/upstream errors to stable FE error codes |

## Relationships
- **Callers**: [[fe-mcp-client]], [[tools-call-flow]], [[session-init-flow]]
- **Callees**: [[gateway-router]]
- **Concepts**: [[MCP Protocol]], [[FE-BE Error Contract]]
<!-- vibedebt:auto:end -->

## Guardrails
- Do not leak raw upstream stack traces or internal hostnames past `toClientError()`.
