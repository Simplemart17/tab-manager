# Project Agents

Specialized Claude Code subagents for the SimpleTab Plus Chrome Extension.

Invoke any of them directly in Claude Code, e.g. `@security-auditor` or by describing the task — Claude will pick the right agent automatically based on the `description` field.

## Reviewers & auditors

| Agent | When to use |
|---|---|
| [code-reviewer](code-reviewer.md) | After writing or modifying code. Reviews correctness, security, architecture drift, readability. |
| [security-auditor](security-auditor.md) | Before a release or after touching auth/messaging/permissions. Audits manifest, CSP, XSS sinks, session handling, secrets. |
| [accessibility-auditor](accessibility-auditor.md) | Before a release or after UI changes. Audits semantic HTML, keyboard nav, focus, ARIA, contrast. |

## Domain specialists

| Agent | When to use |
|---|---|
| [chrome-extension-specialist](chrome-extension-specialist.md) | Manifest V3, Chrome APIs, service worker lifecycle, message passing, CSP. |
| [supabase-specialist](supabase-specialist.md) | Supabase auth, RLS, realtime, schema. |
| [sync-engineer](sync-engineer.md) | Bidirectional sync, conflict resolution, realtime subscriptions, sync bugs. |

## Builders

| Agent | When to use |
|---|---|
| [architect](architect.md) | Plans non-trivial features. Produces step-by-step plans; does not write code. |
| [ui-designer](ui-designer.md) | UI/UX work across newtab, popup, and auth pages. Vanilla JS + plain CSS only. |
| [build-engineer](build-engineer.md) | esbuild config, bundle issues, manifest updates tied to build, packaging. |
| [refactor-specialist](refactor-specialist.md) | Clean up / deduplicate existing code without changing behavior. |
| [performance-optimizer](performance-optimizer.md) | Profile & fix slowness in UI, search, sync, service worker startup. |
| [test-engineer](test-engineer.md) | Bootstrap minimal test infrastructure or add focused tests. |
| [data-migrator](data-migrator.md) | One-way data transforms: pre-auth migration, schema bumps, import/export. |

## Troubleshooting & release

| Agent | When to use |
|---|---|
| [debugger](debugger.md) | Diagnose specific bugs. Forms hypothesis → evidence → root cause → minimal fix. |
| [release-manager](release-manager.md) | Version bump, build verification, packaging, Chrome Web Store prep. |
| [docs-writer](docs-writer.md) | README, CLAUDE.md, release notes, store listing copy. |

## Notes

- All agents inherit the parent model (`model: inherit`) so they run on whatever you've configured.
- Agents have scoped tool access — most read/edit code; the `architect` and `debugger` are read-only for safety.
- If an agent's description doesn't match your task, use the generic Claude Code session directly.
