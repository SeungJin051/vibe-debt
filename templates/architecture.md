---
vibedebt_type: architecture
status: draft
repo: <org/repo>
layer: [fe, boundary, be]
source_files:
  - <path/to/entrypoint>
source_commit: <short-sha>
updated_at: YYYY-MM-DD
tags: [architecture]
---

# Architecture Overview

<!-- vibedebt:auto:start -->
## System Boundaries
- **FE / Client**: [[fe-entry-module]]
- **Boundary / Contract**: [[api-boundary]]
- **BE / Core**: [[core-service]]

## Core Flows
- [[primary-flow]] — End-to-end summary

## Key Concepts
- [[Core Protocol]]
<!-- vibedebt:auto:end -->

## My Notes & Trade-offs
<!-- Write why the system is shaped this way or key trade-offs. Never overwritten by vibedebt. -->

## Guardrails
<!-- Add bullet rules injected at SessionStart to stop agents from copying legacy anti-patterns. -->
