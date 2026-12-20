---
vibedebt_type: pipeline
status: verified
repo: demo-mcp-gateway
layer: [infra]
provider: github-actions
region: ap-northeast-2
env: prod
trigger: "push(main), pull_request"
source_files:
  - .github/workflows/ci-deploy.yml
  - deploy/helm/Chart.yaml
source_commit: 7e4c19a
updated_at: 2026-12-20
verified_at: 2026-12-20
tags: [cicd, github-actions, deploy]
---

# Pipeline: GitHub Actions CI/CD

<!-- vibedebt:auto:start -->
## Stages
| Stage | Condition | Runs / Tools | Target |
|---|---|---|---|
| `Lint & Typecheck` | `PR, push` | `pnpm lint && tsc --noEmit` | `ubuntu-latest` |
| `Contract Tests` | `after Lint` | `node --test`, Postgres 16 svc | `ubuntu-latest` |
| `Docker Build & Push` | `push(main)` | `docker/build-push` -> ECR | `ap-northeast-2` |
| `Rolling Deploy` | `after Build` | `helm upgrade` -> [[edge-nginx-runtime]] | `prod (ap-northeast-2)` |

## Required Secret Names (Values Redacted)
- `AWS_OIDC_ROLE_ARN`, `ECR_REGISTRY`, `DATABASE_MIGRATE_URL`
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
Uses GitHub OIDC federation (`AWS_OIDC_ROLE_ARN`) instead of static AWS access keys. DB migrations against [[postgres-gateway-db]] run as a Helm pre-upgrade hook before traffic shifts.

## Guardrails
- Never skip the `Contract Tests` job when editing `errorMapper.ts` or Prisma schema migrations.
