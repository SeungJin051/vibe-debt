---
vibedebt_type: architecture
status: verified
repo: demo-mcp-gateway
layer: [fe, boundary, be]
source_files:
  - apps/web/src/hooks/useToolInvoke.ts
  - services/gateway/src/server.ts
  - services/gateway/src/router.ts
source_commit: 7e4c19a
updated_at: 2026-12-18
verified_at: 2026-12-20
tags: [architecture, mcp, gateway]
---

# Architecture: MCP Gateway

<!-- vibedebt:auto:start -->
## System Boundaries
- **FE / Client**: [[fe-mcp-client]] triggers tool calls and renders structured gateway errors.
- **Boundary / Contract**: [[gateway-http-boundary]] validates JSON-RPC 2.0 envelopes and maps errors per [[FE-BE Error Contract]].
- **BE / Core**: [[gateway-router]] dispatches `tools/call` and `initialize` to [[upstream-adapter]].

## Core Flows
- [[tools-call-flow]] — User action -> `POST /mcp` -> upstream tool invocation -> error normalization.
- [[session-init-flow]] — Client handshake -> capability negotiation -> tool catalog cache.

## Infra, Data & CI/CD
- **Edge / Runtime**: [[edge-nginx-runtime]] terminates TLS at Nginx Ingress and runs EKS pods in `ap-northeast-2`.
- **Database**: [[postgres-gateway-db]] stores 4 tenant & invocation tables (`organizations`, `users`, `mcp_servers`, `tool_invocations`).
- **CI/CD**: [[github-actions-deploy]] runs lint, contract tests, Docker build, and rolling Helm deploy.

## Key Concepts
- [[MCP Protocol]]
- [[FE-BE Error Contract]]
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
The gateway stays stateless for `tools/call` except for a short-lived capability cache keyed by upstream server ID. This avoids sticky sessions behind the load balancer.

## Guardrails
- Never import `services/gateway/src/legacy/legacyFetch.ts` in new gateway routes; it swallows non-200 JSON-RPC error payloads.
- Every FE-facing endpoint must normalize errors through `errorMapper.ts` before returning.
