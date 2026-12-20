---
vibedebt_type: infra
status: draft
repo: <repo-slug>
layer: [infra]
provider: <nginx | aws-eks | docker | redis>
region: <ap-northeast-2>
env: <prod | staging>
source_files:
  - deploy/nginx.conf
source_commit: <short-sha>
updated_at: <YYYY-MM-DD>
tags: [infra]
---

# Infra: <Component / Runtime Name>

<!-- vibedebt:auto:start -->
## Topology & Routing
- Entry / upstream mapping with exact config `file:line` anchors.
- Connected services: [[module-slug]]

## Runtime & Scaling Spec
| Setting | Value | Anchor |
|---|---|---|
| Region | `ap-northeast-2` | `deploy/terraform/main.tf:12` |
| Proxy timeout | `65s` | `deploy/nginx.conf:24` |
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
<!-- Record manual console settings, operational context, or cost/latency trade-offs. -->

## Guardrails
<!-- Add operational rules (e.g., "- Keep proxy_buffering off for SSE routes"). Injected on SessionStart. -->
