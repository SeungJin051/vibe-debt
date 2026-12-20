---
vibedebt_type: concept
status: verified
layer: [concept]
updated_at: 2026-12-18
verified_at: 2026-12-20
tags: [boundary, error-handling, api-contract]
---

# FE-BE Error Contract

<!-- vibedebt:auto:start -->
## Core Mechanism
A dedicated boundary mapper translates transport, upstream, and domain exceptions into a closed set of stable client error codes (`UPSTREAM_TIMEOUT`, `TOOL_NOT_FOUND`, `INVALID_PARAMS`) so UI components never depend on backend stack traces or raw HTTP quirks.

## Key Invariants & Trade-offs
- Every external boundary must map errors in one place (`errorMapper`), never ad-hoc inside individual handlers.
- Distinguish retryable transport failures (`504`) from permanent validation failures (`400`) explicitly.

## Common Pitfalls
- Legacy HTTP wrappers that silently swallow non-200 bodies turn actionable protocol errors into generic "Unknown error" toasts in the UI.
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
Key architectural talking point: owning the FE-BE boundary means neither side leaks internal transport details across the wire.
