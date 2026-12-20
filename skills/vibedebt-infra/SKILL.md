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

1. **Zero-footprint**: Never create any Atlas file inside the target repository. Always write via `bin/vibedebt.mjs sync-note` to the external Atlas path.
2. **Strict secret redaction**: Never copy secret values, API keys, passwords, JWTs, database connection strings with credentials, or private internal IPs into Atlas notes. List secret *names* only (e.g., `DATABASE_URL`, `AWS_ROLE_ARN`).
3. **Declarative-first honesty**: Clearly distinguish repo-declared facts (anchored to `nginx.conf`, `schema.prisma`, `terraform/*.tf`, `.github/workflows/*.yml`, etc.) from manual runtime notes. Never fabricate regions, table counts, or cloud specs not evidenced in files (or explicitly supplied by the user).
4. **Prove every anchor**: Every path passed in `--source-files` must exist on disk.
5. **Language (`en` | `ko`)**: Respect the repo's configured `language` or match the user's prompt language while preserving YAML frontmatter keys and `## Guardrails` headings.

## What to Scan (Read-Only)

Start with the deterministic fast scanner to list all infra, schema, and pipeline files in <200ms:

```bash
node <plugin_root>/bin/vibedebt.mjs scan --repo <repo_root>
```

Inspect the returned `infraFiles`, `schemaFiles`, and `pipelineFiles`:
- **Edge & Runtime (`--type infra`)**: `nginx*.conf`, `Caddyfile`, `traefik*.yml`, `Dockerfile*`, `docker-compose*.yml`, `k8s/**/*.yaml`, `helm/**`, `terraform/**/*.tf`, `serverless.yml`, `fly.toml`, `vercel.json`, `railway.json`
- **Database Schema (`--type schema`)**: `prisma/schema.prisma`, `drizzle/**/*.ts`, `migrations/**/*.sql`, `alembic/**`, `db/schema.rb`, `typeorm`/`sqlalchemy`/`jpa` entity models
- **CI/CD Pipelines (`--type pipeline`)**: `.github/workflows/*.yml`, `.gitlab-ci.yml`, `Jenkinsfile`, `.circleci/config.yml`, `cloudbuild.yaml`

## Procedure

### 1. Sync `infra` notes (Edge, Compute, Regions, Cache)
```bash
node <plugin_root>/bin/vibedebt.mjs sync-note \
  --repo <repo_root> \
  --type infra \
  --slug edge-nginx-runtime \
  --title "Infra: Nginx Edge & EKS Runtime" \
  --layer boundary,infra \
  --provider "nginx / eks" \
  --region "ap-northeast-2" \
  --env "prod" \
  --source-files "deploy/nginx.conf,deploy/k8s/deployment.yaml" \
  --tags "infra,nginx,region" \
  --no-html <<'EOF'
## Topology & Routing
...
EOF
```

### 2. Sync `schema` notes (DB Engine, Table Count, FK ERD)
Include a Markdown table whose first column header is `Table` (or `테이블`) and fourth column lists foreign keys as `col -> target_table.target_col` so `atlas.html` compiles an interactive SVG ERD automatically:

```bash
node <plugin_root>/bin/vibedebt.mjs sync-note \
  --repo <repo_root> \
  --type schema \
  --slug postgres-main-db \
  --title "Schema: PostgreSQL Main DB" \
  --layer infra \
  --engine "postgresql-16" \
  --region "ap-northeast-2" \
  --env "prod" \
  --source-files "prisma/schema.prisma" \
  --tags "database,postgres,erd" \
  --no-html <<'EOF'
## Tables
| Table | PK | Key Columns | Relations (FK) |
|---|---|---|---|
| `organizations` | `id (uuid)` | `slug`, `plan`, `region` | — |
| `users` | `id (uuid)` | `email`, `org_id`, `role` | `org_id -> organizations.id` |

## Accessing Modules
- [[gateway-router]] reads/writes `users` and `organizations`.
EOF
```

### 3. Sync `pipeline` notes (CI/CD Stages)
Include a Markdown table whose first column header is `Stage` (or `단계`) so `atlas.html` renders the visual pipeline stage track automatically:

```bash
node <plugin_root>/bin/vibedebt.mjs sync-note \
  --repo <repo_root> \
  --type pipeline \
  --slug github-actions-deploy \
  --title "Pipeline: GitHub Actions CI/CD" \
  --layer infra \
  --provider "github-actions" \
  --region "ap-northeast-2" \
  --trigger "push(main), pull_request" \
  --source-files ".github/workflows/deploy.yml" \
  --tags "cicd,github-actions,deploy" \
  --no-html <<'EOF'
## Stages
| Stage | Condition | Runs / Tools | Target |
|---|---|---|---|
| `Lint & Typecheck` | `PR, push` | `pnpm lint && tsc --noEmit` | `ubuntu-latest` |
| `Rolling Deploy` | `push(main)` | `helm upgrade` -> [[edge-nginx-runtime]] | `prod (ap-northeast-2)` |
EOF
```

### 4. Rebuild `atlas.html`
```bash
node <plugin_root>/bin/vibedebt.mjs build --repo <repo_root>
```

Report the synced `infra` / `schema` / `pipeline` notes, total table & FK count, detected regions, any unresolved `[[Wikilinks]]`, and the updated `atlas.html` path.
