# vibedebt Note Schemas & Density Rules

Every Atlas has four note types. All live **outside** the team repository:
- `repos/<repo-slug>/00-Architecture.md` (`architecture`)
- `repos/<repo-slug>/flows/<slug>.md` (`flow`)
- `repos/<repo-slug>/modules/<slug>.md` (`module`)
- `concepts/<Concept Name>.md` (`concept`)

## Anti-Spaghetti Density Guardrails
- Target **1** `architecture` note, **5-15** `flow` notes, and **10-20** `module` notes per repository.
- Never create one note per file unless that file is genuinely a standalone subsystem boundary.
- Link notes using `[[slug]]` (for modules/flows) or `[[Concept Name]]` (for concepts).

---

## 1. `architecture` Auto-Block Schema (`00-Architecture.md`)

```markdown
## System Boundaries
- **FE / Client**: Entry points and UI hooks (`[[fe-client-module]]`)
- **Boundary / Contract**: API/RPC schemas and error translation (`[[api-boundary]]`)
- **BE / Core**: Domain handlers and external adapters (`[[core-router]]`)

## Core Flows
- [[tools-call-flow]] — End-to-end tool execution from UI click to upstream server

## Key Concepts
- [[MCP Protocol]]
- [[FE-BE Error Contract]]
```

---

## 2. `flow` Auto-Block Schema (`flows/<slug>.md`)

```markdown
## Execution Flow
1. **Trigger (FE)** — `src/fe/useToolInvoke.ts:34` sends `POST /mcp` via [[fe-mcp-client]]
2. **Contract Validation (Boundary)** — `src/server.ts:42` validates JSON-RPC envelope per [[MCP Protocol]]
3. **Dispatch (BE)** — `src/gateway/router.ts:88` resolves target upstream in [[gateway-router]]
4. **Upstream Call (BE)** — `src/upstream/adapter.ts:112` executes call with 15s hard timeout via [[upstream-adapter]]

## Protocol / Domain <-> Code Map
| Term / Concept | Code Anchor | Role |
|---|---|---|
| JSON-RPC `tools/call` | `src/gateway/router.ts:88` (`dispatchTool`) | Parses tool name and routes to upstream server |
| Timeout Boundary | `src/upstream/adapter.ts:112` (`sendWithTimeout`) | Enforces 15s deadline and normalizes failure |

## Failure Modes
- Upstream timeout >15s aborts request and maps to `504` via [[FE-BE Error Contract]].
- Unregistered tool name returns JSON-RPC `-32601` before upstream I/O.

## Connected Nodes
- **Modules**: [[fe-mcp-client]], [[gateway-router]], [[upstream-adapter]]
- **Concepts**: [[MCP Protocol]], [[FE-BE Error Contract]]
```

---

## 3. `module` Auto-Block Schema (`modules/<slug>.md`)

```markdown
## Responsibility
Routes validated `[[MCP Protocol]]` tool calls to the matching upstream adapter and translates transport errors into [[FE-BE Error Contract]].

## Key Symbols
| Symbol | Location | Purpose |
|---|---|---|
| `dispatchTool` | `src/gateway/router.ts:88` | Main tool router |
| `resolveUpstream` | `src/gateway/router.ts:132` | Maps tool prefix to configured server |

## Relationships
- **Callers**: [[fe-mcp-client]], [[tools-call-flow]]
- **Callees**: [[upstream-adapter]]
- **Concepts**: [[MCP Protocol]], [[FE-BE Error Contract]]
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
