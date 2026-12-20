---
vibedebt_type: schema
status: draft
repo: <repo-slug>
layer: [infra]
engine: <postgresql-16 | mysql-8 | sqlite>
region: <ap-northeast-2>
env: <prod>
source_files:
  - prisma/schema.prisma
source_commit: <short-sha>
updated_at: <YYYY-MM-DD>
tags: [database, schema]
---

# Schema: <Database Name>

<!-- vibedebt:auto:start -->
## Tables
| Table | PK | Key Columns | Relations (FK) |
|---|---|---|---|
| `organizations` | `id (uuid)` | `slug`, `plan`, `region` | — |
| `users` | `id (uuid)` | `email`, `org_id`, `role` | `org_id -> organizations.id` |

## Accessing Modules
- [[module-slug]] queries `users` and `organizations`.
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
<!-- Document indexing strategy, sharding/partition notes, or migration quirks. -->

## Guardrails
<!-- Add migration/query guardrails (e.g., "- Never run unindexed scans on tool_invocations"). Injected on SessionStart. -->
