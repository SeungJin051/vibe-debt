---
vibedebt_type: pipeline
status: draft
repo: <repo-slug>
layer: [infra]
provider: <github-actions | gitlab-ci>
region: <ap-northeast-2>
trigger: <push(main), pull_request>
source_files:
  - .github/workflows/deploy.yml
source_commit: <short-sha>
updated_at: <YYYY-MM-DD>
tags: [cicd, pipeline]
---

# Pipeline: <Workflow Name>

<!-- vibedebt:auto:start -->
## Stages
| Stage | Condition | Runs / Tools | Target |
|---|---|---|---|
| `Lint & Typecheck` | `PR, push` | `pnpm lint && tsc --noEmit` | `ubuntu-latest` |
| `Test` | `after Lint` | `npm test` | `ubuntu-latest` |
| `Build & Push` | `push(main)` | Docker build -> registry | `ap-northeast-2` |
| `Deploy` | `after Build` | Rollout to [[infra-slug]] | `prod (ap-northeast-2)` |

## Required Secret Names (Values Redacted)
- `AWS_ROLE_ARN`, `DATABASE_URL`
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
<!-- Record rollback procedures, manual approval gates, or deployment windows. -->

## Guardrails
<!-- Add CI/CD rules (e.g., "- Run DB migration job before app rollout"). Injected on SessionStart. -->
