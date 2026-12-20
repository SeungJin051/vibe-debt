---
vibedebt_type: module
status: draft
repo: <org/repo>
layer: [be]
source_files:
  - <path/to/module.ts>
source_commit: <short-sha>
updated_at: YYYY-MM-DD
tags: [module]
---

# Module: <module-slug>

<!-- vibedebt:auto:start -->
## Responsibility
One concrete sentence explaining what this module owns.

## Key Symbols
| Symbol | Location | Purpose |
|---|---|---|
| `symbolName` | `path/to/module.ts:24` | Concrete role |

## Relationships
- **Callers**: [[caller-module]]
- **Callees**: [[callee-module]]
- **Concepts**: [[Core Protocol]]
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
<!-- Personal notes or architecture decisions. Never overwritten by vibedebt. -->

## Guardrails
<!-- Add bullet rules injected at SessionStart. -->
