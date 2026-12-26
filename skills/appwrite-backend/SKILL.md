---
name: appwrite-backend
description: Appwrite SDK development, self-hosting, and MCP-only agent operations, including production migrations, destructive account/data erasure, and MCP server wiring for Claude, Codex and Antigravity.
license: MIT
metadata:
  author: sgaabdu4
  version: "3.0.0"
---

# Appwrite Development

## Route

Load the owner before acting. Unlisted detail = read the owner, never infer.

| Trigger | Owner |
|---|---|
| Any agent operation against Appwrite, MCP server setup, Appwrite documentation lookup, API key creation or scope choice | [mcp-servers](references/mcp-servers.md) |
| Production schema/data/ACL/function cutover | [production-migrations](references/production-migrations.md) + [transactions](references/transactions.md) when writes share a transaction |
| TablesDB transaction or cross-service consistency | [transactions](references/transactions.md) + [permissions](references/permissions.md) when ACLs change |
| Permanent account/subject-data erasure across TablesDB, Auth, Storage, provider data, or retained audit evidence | [destructive-erasure](references/destructive-erasure.md) + [transactions](references/transactions.md) |
| Mass row create/update/upsert/delete, transaction-limit pressure, per-row write loop | [bulk-operations](references/bulk-operations.md) + [transactions](references/transactions.md) when atomic scope spans requests/tables |
| Filter by more IDs than the deployed `Query.equal()` value cap | [chunked-queries](references/chunked-queries.md) |
| Table/column/index design, encryption at rest, auto-increment, timestamp override, CSV import/export | [schema-management](references/schema-management.md) |
| Query shape, `select`, spatial, time helpers, missing-index suspicion | [query-optimization](references/query-optimization.md) |
| Counter, array, string, or date field mutated concurrently | [atomic-operators](references/atomic-operators.md) |
| Relationship modeling or traversal | [relationships](references/relationships.md) |
| List, feed, infinite scroll, or large-offset paging | [pagination-performance](references/pagination-performance.md) |
| Slow path, caching, delta sync, bootstrap ordering | [performance](references/performance.md) |
| Bandwidth, execution, or storage cost | [cost-optimization](references/cost-optimization.md) |
| Sessions, MFA, SSR auth, JWT, user labels, security settings | [authentication](references/authentication.md) |
| OAuth, magic link, email OTP, phone, anonymous, custom token, email verification, password recovery, session list/delete, user preferences | [auth-methods](references/auth-methods.md) |
| ACL design, lockout, public-leak suspicion | [permissions](references/permissions.md) |
| Team, membership, or multi-tenancy | [teams](references/teams.md) |
| Upload, download, preview, transform, bucket config | [storage-files](references/storage-files.md) |
| Function authoring, handler, runtime, cold start, env vars | [functions](references/functions.md) |
| Function events, schedules, idempotency, binary payloads, CI/CD; Function execution SDK model or response-format parsing failure, execution mode, response retrieval or execution timeout | [functions-advanced](references/functions-advanced.md) |
| Realtime subscription, channel, presence, event filtering | [realtime](references/realtime.md) |
| Push, email, or SMS delivery | [messaging](references/messaging.md) |
| Outbound event delivery to an external system | [webhooks](references/webhooks.md) |
| Avatar, initials, QR, flag, favicon | [avatars](references/avatars.md) |
| `429`, retry, typed error, timeout, code-zero transport failure, client request burst, partial-sync report | [error-handling](references/error-handling.md) + [performance](references/performance.md) for startup/bootstrap request bursts |
| Platform ceiling or limit error | [limits](references/limits.md) |
| Country, currency, language, or geo lookup | [locale](references/locale.md) |
| GraphQL endpoint | [graphql](references/graphql.md) |
| Self-hosted install, config, security, scaling, SDK version pins | [self-hosting](references/self-hosting.md) |
| Self-hosted backup, restore, upgrade, data-loss incident | [self-hosting-ops](references/self-hosting-ops.md) |
| Health check, queue depth, uptime monitoring | [health](references/health.md) |
| SDK code in one language | `references/official/appwrite-<language>/guide.md`: typescript, dart, python, kotlin, swift, go, php, ruby, rust, dotnet; ours: [all differences](references/official-differences.md), [call style](references/query-optimization.md#sdk-call-style) |
| Appwrite CLI in a CI job | [official](references/official/appwrite-cli/guide.md); ours: [schema-management](references/schema-management.md) |

## Always

- An agent reads, changes and deploys through [MCP](references/mcp-servers.md) only. A missing right or tool is reported, never replaced by the CLI, an SDK script or HTTP. The CLI is for CI jobs that push tables.
- Raw HTTP only for an endpoint that the SDK lacks; `Client.call` only as a tested way round a parsing fault.
- Code uses the official SDK: `appwrite` (web, Flutter), `node-appwrite` (Node, Deno, SSR, functions), `dart_appwrite` (Dart server), `appwrite` (Python). Pins are exact: the latest stable release on Cloud, the one that matches the deployed release on self-hosted; "compatible with `1.9.x`" is not enough. Before a new pin read each breaking change between and run the repository's own calls against it. A pin that the repository has proved wins over this skill.
- `TablesDB`, not `Databases`. Cloud endpoint of a project: `https://<REGION>.cloud.appwrite.io/v1`.
- `ID.unique()` once before the first try, saved, and used again on each retry. Never an ID from a name, time or hash: such a value goes into an indexed column.
- Name each `Permission` and `Role`: a server SDK gives none, a client SDK gives all to the creator.
- Limits for pages, bulk rows, transactions and `Query.equal()` come from the deployed server, never from memory.
- More than one row to write, or a number that the data decides → a bulk method, planned before the code. The same values → `updateRows`; different ones for each row → `createOperations` with `action: update`. What must hold as a whole is never split over two commits. An update never goes through `upsertRow` or `upsertRows`: they create what is missing, also after a read.
- An answer that you need → a function call that waits (30 seconds at most). Longer work runs async and leaves its result in a row.
- One place for each project sends all requests, limits how many run and waits after a `429`. After a timeout, `404` or a lost connection read the state before you repeat a write. A sync mark moves only after full success. A failed clean-up never hides the first error.
- Before you delete or shrink a schema, stored data of a project or a right: the full live list, the exact approved IDs and a proved backup. Something missing → stop. Production data moves in steps: add, fill, deploy, check, switch, remove.
