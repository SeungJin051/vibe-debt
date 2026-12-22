---
name: vibedebt-infra
description: >-
  Scan declarative infrastructure, database schemas/migrations, container/IaC
  configs, and CI/CD pipelines in a repository (read-only) and map them into
  the user's external vibedebt Atlas (`infra`, `schema`, `pipeline` notes) to
  power the interactive Infra & DB topology, SVG ERD, and CI/CD stage views.
---

# vibedebt-infra

Map declarative infrastructure, database schemas (table counts & FK ERD), deployment
regions, and CI/CD pipelines from any repository into your external `vibedebt` Atlas —
with zero bytes added to the team repository.

## Rules (Non-Negotiable)

1. **Zero-footprint**: Never create any Atlas file inside the target repository. Always write via `bin/vibedebt.mjs sync-batch` or `sync-note` to the external Atlas path.
2. **Strict secret redaction**: Never copy secret values, API keys, passwords, JWTs, database connection strings with credentials, or private internal IPs into Atlas notes. List secret *names* only (e.g., `DATABASE_URL`, `AWS_ROLE_ARN`). `sync-note`/`sync-batch` hard-block secret patterns.
3. **Declarative-first honesty**: Clearly distinguish repo-declared facts (anchored to `nginx.conf`, `schema.prisma`, `terraform/*.tf`, `.github/workflows/*.yml`, etc.) from manual runtime notes. Never fabricate regions, table counts, or cloud specs not evidenced in files.
4. **1–3 Schema Note Cap**: Bundle tables into 1–3 logical `schema` notes (preserving all tables and FKs inside the `## Tables` Markdown table) so the Atlas graph stays clean while the SVG ERD shows the full data model.
5. **Language (`en` | `ko`)**: Respect the repo's configured `language` or match the user's prompt language while preserving YAML frontmatter keys and `## Guardrails` headings.

## Fast Path (Deterministic Bootstrap + Enrich)

### 1. Run `bootstrap` or `scan --deep`
`vibedebt bootstrap` automatically extracts Prisma, SQL, Drizzle, SQLAlchemy/Django, JPA, Rails schemas, GitHub Actions/GitLab/Jenkins/CloudBuild pipelines, and Docker/Nginx/K8s/Terraform topology in <2s:

```bash
node <plugin_root>/bin/vibedebt.mjs bootstrap --repo <repo_root>
node <plugin_root>/bin/vibedebt.mjs scan --deep --repo <repo_root>
```

### 2. Enrich with `Connection Contracts` & `Hidden Assumptions & Failure Modes` via `sync-batch`
Read the key infra/schema/pipeline files returned in `scan --deep` and enrich the notes with failure modes (connection pool limits, migration locking, rollback traps, timeout mismatches) in a single `sync-batch` call:

- **`schema` notes**: Keep the `## Tables` table (`| Table | PK | Key Columns | Relations (FK) |`) with `col -> target_table.target_col` FKs so `atlas.html` renders the interactive SVG ERD automatically.
- **`pipeline` notes**: Keep the `## Stages` table (`| Stage | Condition | Runs / Tools | Target |`) so `atlas.html` renders the visual pipeline track automatically.
- **`infra` notes**: Include `## Topology & Runtime`, `## Connection Contracts`, and `## Hidden Assumptions & Failure Modes`.

```bash
node <plugin_root>/bin/vibedebt.mjs sync-batch --repo <repo_root> <<'EOF'
[
  {
    "type": "schema",
    "slug": "schema-main-db",
    "title": "Schema: PostgreSQL Main DB",
    "layer": ["infra"],
    "engine": "postgresql-16",
    "sourceFiles": ["prisma/schema.prisma"],
    "tags": ["database", "postgres", "erd"],
    "autoContent": "## How It Works\n...\n\n## Tables\n| Table | PK | Key Columns | Relations (FK) |\n|---|---|---|---|\n| `users` | `id (uuid)` | `email`, `org_id` | `org_id -> organizations.id` |\n\n## Connection Contracts\n| Target | Contract / Purpose | Failure Mode | Anchor |\n|---|---|---|---|..."
  }
]
EOF
```

### 3. Verify Hygiene
```bash
node <plugin_root>/bin/vibedebt.mjs check --repo <repo_root>
```

Report the synced `infra` / `schema` / `pipeline` notes, total table & FK count, detected regions, `check` status, and the updated `atlas.html` path.
