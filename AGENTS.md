# AGENTS.md — Engineering Skills for AI Coding Agents

This repository ships the [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) catalog as a set of **26 production-grade engineering skills** packaged for AI coding agents. They encode the workflows, quality gates, and best practices a senior engineer applies across the full development lifecycle: define → plan → build → verify → review → ship.

## How agents should use these skills

- The skills live in **`skills/<skill-name>/SKILL.md`** (root) and mirrored under **`.cursor/skills/`** (for Cursor).
- When a task matches a skill, **read that skill's `SKILL.md` and follow its workflow** before implementing.
- Each skill's frontmatter `description` states exactly *when* to invoke it — match on intent, not just the name.
- The `using-agent-skills` skill explains how to discover and chain skills for a piece of work.

## Agent integrations already wired up

| Agent | What's installed | Discovery |
| --- | --- | --- |
| **Claude Code / Claude.ai** | `.claude/commands/*.md` (slash commands `/spec`, `/plan`, `/build`, `/test`, `/review`, `/ship`, `/constraints`, `/a11y`, `/webperf`, `/code-simplify`) + `.claude/rules/` | Skills auto-discovered from `skills/`; use namespaced `/agent-skills:<name>` where a built-in command collides |
| **Cursor** | `.cursor/skills/` (full skill copies) | Cursor reads skills from `.cursor/skills/` |
| **Gemini CLI** | `.gemini/commands/*.toml` + `agents/` personas | Referenced by Gemini commands |
| **Codex** | `.codex-plugin/plugin.json` | Native Codex plugin |
| **OpenCode** | `skills/` (root) | Invoke via the `skill` tool |
| **Open `skills` CLI** | `.agents/plugins/marketplace.json` | `npx skills add` can manage these locally |

## The 26 skills

- **accessibility-engineering** — Audits interfaces for WCAG 2.2 AA and remediates violations. Use when auditing a page/component for accessibility, running axe-core/pa11y, or checking screen-reader/contrast issues.
- **api-and-interface-design** — Guides stable API/interface design. Use when designing REST/GraphQL endpoints, module boundaries, or type contracts.
- **browser-testing-with-devtools** — Tests in real browsers via Chrome DevTools MCP. Use when building/debugging anything browser-side (DOM, console, network, performance).
- **ci-cd-and-automation** — Automates CI/CD pipelines and quality gates. Use when setting up or modifying build/deploy pipelines.
- **code-review-and-quality** — Multi-axis (five-axis) code review before merge. Use when reviewing any diff, PR, or pasted code.
- **code-simplification** — Simplifies code for clarity without changing behavior. Use when refactoring working-but-complex code.
- **constraint-driven-development** — Writes the project's quality bar as an enforced `CONSTRAINTS.md` contract and watches the diff for a weakened bar. Use when no quality bar is written down or an agent keeps silencing checks.
- **context-engineering** — Optimizes agent context setup and rules files. Use when starting a session or when output quality degrades.
- **debugging-and-error-recovery** — Systematic root-cause debugging. Use when tests fail, builds break, or behavior doesn't match expectations.
- **deprecation-and-migration** — Manages deprecation/migration (expand/contract, no-downtime). Use when removing or migrating systems/APIs/schemas.
- **documentation-and-adrs** — Records decisions/docs and detects doc drift from code. Use when documenting an architecture decision or API.
- **doubt-driven-development** — Adversarial fresh-context review of every non-trivial decision before it stands. Use when assumptions need cross-examining.
- **frontend-ui-engineering** — Builds production-quality, accessible, responsive UIs. Use when building/modifying interfaces, components, layouts.
- **git-workflow-and-versioning** — Structures git workflow practices. Use when committing, branching, resolving conflicts, or splitting work.
- **idea-refine** — Refines vague ideas into sharp, actionable concepts via divergent/convergent thinking. Use when an idea is still rough.
- **incremental-implementation** — Delivers changes in thin, verifiable slices. Use when implementing any multi-file feature or picking up a plan.
- **interview-me** — Extracts what the user actually wants, one question at a time, to ~95% confidence. Use at the start of ambiguous requests.
- **observability-and-instrumentation** — Instruments code with logging/metrics/tracing/alerting. Use when shipping a feature that needs production visibility.
- **performance-optimization** — Optimizes frontend, backend, queries, and databases. Use when performance requirements exist or regressions are suspected.
- **planning-and-task-breakdown** — Breaks work into ordered, verifiable tasks. Use when you have a spec/requirements and need implementable tasks.
- **security-and-hardening** — Hardens code against vulnerabilities. Use when auditing input handlers, auth, data storage, or extensions.
- **shipping-and-launch** — Pre-launch checklist via parallel fan-out to specialist personas. Use when preparing to deploy to production.
- **source-driven-development** — Grounds every decision in official docs before implementing. Use when you want to verify an approach against docs.
- **spec-driven-development** — Creates specs before coding (six core areas). Use when starting a new project/feature with no spec yet.
- **test-driven-development** — Red-green-refactor TDD loop. Use when implementing logic, fixing bugs, or changing behavior.
- **using-agent-skills** — Discovers and invokes the right skill/workflow for the work at hand. Use when starting a session or unsure which skill applies.

## Starting points by intent

- New feature / project → `spec-driven-development`, then `planning-and-task-breakdown`, then `incremental-implementation` + `test-driven-development`
- Bug / failure → `debugging-and-error-recovery` (+ `test-driven-development` Prove-It)
- Code review → `code-review-and-quality`
- Simplify / refactor → `code-simplification`
- API/interface → `api-and-interface-design`
- UI work → `frontend-ui-engineering`
- Accessibility audit → `accessibility-engineering`
- Pre-merge quality bar → `constraint-driven-development`
- Ship to prod → `shipping-and-launch`

> Skills are the reusable assets here. When in doubt, open `skills/<name>/SKILL.md` and follow it exactly.
