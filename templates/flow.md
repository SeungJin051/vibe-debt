---
vibedebt_type: flow
status: draft
repo: <org/repo>
layer: [fe, boundary, be]
source_files:
  - <path/to/entry.ts>
  - <path/to/handler.ts>
source_commit: <short-sha>
updated_at: YYYY-MM-DD
tags: [flow]
---

# Flow: <Feature or Request Name>

<!-- vibedebt:auto:start -->
## Execution Flow
1. **Trigger** — `path/to/entry.ts:10` via [[entry-module]]
2. **Handler** — `path/to/handler.ts:42` via [[handler-module]]

## Protocol / Domain <-> Code Map
| Term / Concept | Code Anchor | Role |
|---|---|---|
| `<Term>` | `path/to/handler.ts:42` (`symbolName`) | Concrete role |

## Failure Modes
- Concrete timeout, validation, or error-propagation path.

## Connected Nodes
- **Modules**: [[entry-module]], [[handler-module]]
- **Concepts**: [[Core Protocol]]
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
<!-- Write why this flow works this way or rejected alternatives. Never overwritten by vibedebt. -->

## Guardrails
<!-- Add bullet rules injected at SessionStart. -->
