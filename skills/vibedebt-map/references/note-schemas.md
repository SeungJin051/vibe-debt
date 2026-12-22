# vibedebt Note Schemas & Explanatory Depth Rules

Every Atlas has four core code note types (plus `infra`, `schema`, `pipeline`). All live **outside** the team repository:
- `repos/<repo-slug>/00-Architecture.md` (`architecture`)
- `repos/<repo-slug>/flows/<slug>.md` (`flow`)
- `repos/<repo-slug>/modules/<slug>.md` (`module`)
- `concepts/<Concept Name>.md` (`concept`)

## Anti-Spaghetti & Anti-Slop Rules
- Target **1** `architecture` note, **3-8** core `flow` notes, and **10-16** logical `module` notes per repository.
- Never create one note per file unless that file is genuinely a standalone subsystem boundary.
- Link notes using `[[slug]]` (for modules/flows) or `[[Concept Name]]` (for concepts).
- **Never write bare link lists without explanation.** Every connection MUST explain *what data/state crosses the boundary*, *why they are coupled*, and *how failure propagates* so a human reading the Atlas truly understands AI-generated code without opening 10 files.

---

## 1. `architecture` Auto-Block Schema (`00-Architecture.md`)

```markdown
## System Overview
Concise 2-4 sentence explanation of the system's core runtime boundaries, trust zones, and primary data flow.

## System Boundaries
- **FE / Client**: Entry points and UI hooks ([[fe-client-module]]) — explain what state lives on the client vs server.
- **Boundary / Contract**: API/RPC schemas and error translation ([[api-boundary]]) — explain auth/validation invariants.
- **BE / Core**: Domain handlers and external adapters ([[core-router]]) — explain transaction/concurrency boundaries.

## Core Flows
- [[tools-call-flow]] — End-to-end tool execution from UI click to upstream server (where timeout/auth failures happen)

## Key Concepts
- [[MCP Protocol]]
- [[FE-BE Error Contract]]
```

---

## 2. `flow` Auto-Block Schema (`flows/<slug>.md`)

```markdown
## How It Works
2-4 sentences explaining when this flow triggers, the design trade-off behind this multi-step sequence, and what state changes by the end.

## Execution Flow
1. **Trigger (FE)** — `src/fe/useToolInvoke.ts:34` sends `POST /mcp` with `{ tool, args, idempotencyKey }` via [[fe-mcp-client]]
2. **Contract Validation (Boundary)** — `src/server.ts:42` validates JSON-RPC envelope and tenant permissions per [[MCP Protocol]]
3. **Dispatch (BE)** — `src/gateway/router.ts:88` resolves target upstream in [[gateway-router]]
4. **Upstream Call (BE)** — `src/upstream/adapter.ts:112` executes call with 15s hard timeout via [[upstream-adapter]]

## Connection Contracts
| Target | Direction | Data / Contract | Failure Propagation |
|---|---|---|---|
| [[fe-mcp-client]] | in | Sends JSON-RPC payload + session cookie (`src/fe/useToolInvoke.ts:34`) | Non-200 maps to inline retry toast; never auto-retries non-idempotent tools |
| [[gateway-router]] | out | Passes validated `{ tenantId, toolName, params }` (`src/gateway/router.ts:88`) | Unknown tool throws `-32601` before upstream I/O |
| [[upstream-adapter]] | out | Opens upstream call with 15s AbortController (`src/upstream/adapter.ts:112`) | Timeout >15s aborts socket and returns HTTP `504` via [[FE-BE Error Contract]] |

## Hidden Assumptions & Failure Modes
- **Timeout mismatch**: Upstream timeout (15s) must stay shorter than Nginx `proxy_read_timeout` (30s) or client receives raw `502`.
- **Silent catch risk**: `src/gateway/router.ts:124` catches transport errors and normalizes to `-32000`; stack traces are intentionally stripped.
```

---

## 3. `module` Auto-Block Schema (`modules/<slug>.md`)

```markdown
## How It Works
Concrete 2-4 sentence explanation of what this module owns, when it runs, what input it expects, what state it mutates, and why this design exists over simpler alternatives.

## Key Symbols
| Symbol | Location | Purpose |
|---|---|---|
| `dispatchTool` | `src/gateway/router.ts:88` | Main tool router; validates prefix and delegates to adapter |
| `resolveUpstream` | `src/gateway/router.ts:132` | Maps tool prefix to configured upstream server (first-match wins) |

## Connection Contracts
| Target | Direction | Data / Contract | Failure Propagation |
|---|---|---|---|
| [[fe-mcp-client]] | in | Receives validated JSON-RPC request envelope | Rejects malformed args with `-32602` |
| [[upstream-adapter]] | out | Calls `sendWithTimeout(target, payload, 15000)` (`src/gateway/router.ts:104`) | Propagates `504` normalized via [[FE-BE Error Contract]] |
| [[MCP Protocol]] | concept | Enforces JSON-RPC 2.0 id/method/params contract | Non-compliant upstream responses are rejected |

## Hidden Assumptions & Failure Modes
- Assumes `resolveUpstream()` registry is pre-warmed at boot; hot-reloading servers requires cache invalidation.
- Do not add a global JSON parser before raw webhook routes if shared with this router.
```

---

## 4. `concept` Auto-Block Schema (`concepts/<Concept Name>.md`)

Evergreen, repo-agnostic technical knowledge that survives even after leaving a project.

```markdown
## Core Mechanism
Concise 2-4 sentence explanation of how the protocol, pattern, or invariant works independent of any single company repo.

## Key Invariants & Trade-offs
- Invariant or design trade-off #1
- Invariant or design trade-off #2

## Common Pitfalls
- Concrete failure pattern to watch for across codebases
```
