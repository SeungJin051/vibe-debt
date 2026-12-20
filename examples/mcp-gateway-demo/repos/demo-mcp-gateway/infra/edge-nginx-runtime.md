---
vibedebt_type: infra
status: verified
repo: demo-mcp-gateway
layer: [boundary, infra]
provider: nginx / aws-eks
region: ap-northeast-2
env: prod
source_files:
  - deploy/nginx/gateway.conf
  - deploy/k8s/gateway-deployment.yaml
  - deploy/terraform/eks.tf
source_commit: 7e4c19a
updated_at: 2026-12-20
verified_at: 2026-12-20
tags: [infra, nginx, eks, region]
---

# Infra: Edge Nginx & EKS Runtime

<!-- vibedebt:auto:start -->
## Topology & Routing
- Public TLS terminates at ALB + Nginx Ingress (`deploy/nginx/gateway.conf:14`), proxying `/mcp` to [[gateway-http-boundary]] pods on port `8080`.
- Runs stateless replicas (`min=2, max=8`) in AWS EKS `ap-northeast-2` (`deploy/k8s/gateway-deployment.yaml:22`), deployed by [[github-actions-deploy]].

## Runtime & Proxy Spec
| Setting | Value | Anchor |
|---|---|---|
| Region / AZ | `ap-northeast-2` (2a, 2c) | `deploy/terraform/eks.tf:11` |
| `proxy_read_timeout` | `65s` (above upstream 30s) | `deploy/nginx/gateway.conf:31` |
| `proxy_buffering` | `off` (SSE / streaming safe) | `deploy/nginx/gateway.conf:34` |
| Pod resources | `500m CPU / 512Mi` | `deploy/k8s/gateway-deployment.yaml:38` |
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
We kept Nginx `proxy_read_timeout` at `65s` rather than `30s` so [[gateway-http-boundary]] can finish formatting structured JSON-RPC timeout errors instead of letting Nginx return raw HTML `504` pages.

## Guardrails
- Never enable `proxy_buffering on` for `/mcp` routes; it breaks streaming tool progress responses.
