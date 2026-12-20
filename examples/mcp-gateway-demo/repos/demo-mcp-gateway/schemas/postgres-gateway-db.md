---
vibedebt_type: schema
status: draft
repo: demo-mcp-gateway
layer: [infra]
engine: postgresql-16
region: ap-northeast-2
env: prod
source_files:
  - services/gateway/prisma/schema.prisma
  - services/gateway/prisma/migrations/001_init.sql
source_commit: 7e4c19a
updated_at: 2026-12-20
tags: [database, postgres, erd, schema]
---

# Schema: Postgres Gateway DB

<!-- vibedebt:auto:start -->
## Tables
| Table | PK | Key Columns | Relations (FK) |
|---|---|---|---|
| `organizations` | `id (uuid)` | `slug`, `plan`, `region`, `created_at` | — |
| `users` | `id (uuid)` | `org_id`, `email`, `role`, `status` | `org_id -> organizations.id` |
| `mcp_servers` | `id (uuid)` | `org_id`, `name`, `endpoint_url`, `auth_mode` | `org_id -> organizations.id` |
| `tool_invocations` | `id (bigint)` | `server_id`, `user_id`, `tool_name`, `status`, `latency_ms` | `server_id -> mcp_servers.id`, `user_id -> users.id` |

## Accessing Modules
- [[gateway-router]] resolves tenant-scoped `mcp_servers` and writes audit rows to `tool_invocations`.
- [[upstream-adapter]] reads `mcp_servers.endpoint_url` and `auth_mode` before invoking upstream MCP servers.
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
`tool_invocations` uses `bigint` identity PK and monthly range partitioning on `created_at` to keep audit writes fast without UUID index fragmentation.

## Guardrails
- Always filter `mcp_servers` queries by `org_id` to prevent cross-tenant tool invocation leaks.
