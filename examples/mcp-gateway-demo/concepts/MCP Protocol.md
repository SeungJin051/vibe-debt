---
vibedebt_type: concept
status: verified
layer: [concept]
updated_at: 2026-12-18
verified_at: 2026-12-20
tags: [mcp, protocol, json-rpc]
---

# MCP Protocol

<!-- vibedebt:auto:start -->
## Core Mechanism
Model Context Protocol (MCP) standardizes how AI clients discover and invoke external tools, resources, and prompts over JSON-RPC 2.0 using either local Stdio or remote Streamable HTTP (`/mcp`).

## Key Invariants & Trade-offs
- Clients negotiate protocol version and capabilities during `initialize` before calling `tools/list` or `tools/call`.
- Streamable HTTP replaces legacy HTTP+SSE with a single endpoint supporting both direct JSON responses and optional SSE streams.

## Common Pitfalls
- Treating `tools/call` as idempotent and blindly retrying on network timeout can duplicate external side effects.
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
Evergreen mental model: separate **discovery** (`initialize` + `tools/list`, safe to cache & retry) from **execution** (`tools/call`, bounded timeout, explicit error contract).
