# t3-obsidian architecture proposal

This proposal is for an independent notes and vault application. The upstream study supplies architectural patterns for local service ownership, shared contracts, and thin clients. The product UI, note functionality, and extension system remain user decisions. See the [pinned upstream study](t3code-source-study.md).

## Product boundaries

| Decision | Recommendation | Consequence |
| --- | --- | --- |
| Authority | One running vault service owns writes for a configured vault. Plain files remain portable and may also be edited by external tools. | Desktop, browser, phone and CLI see the same server state. External changes require reconciliation and can conflict with open drafts. |
| Remote access | Reach that same authority over an authenticated HTTPS connection on a private network or through a user-managed reverse proxy. | A phone can use the vault when the host is reachable. A laptop can use its own locally running service without internet. |
| Offline multi-device sync | Treat independent writable replicas as a separate product decision. | Replication would require stable cross-device identity, causality, tombstones, attachment replication, conflict policy, encryption/key decisions, and a protocol for provisioning devices. A live subscription or cached snapshot does not supply those semantics. |
| Content format | Use UTF-8 Markdown and relative paths for the initial slice. Keep bytes as written by other tools until an explicit edit saves them. | Vaults can be opened and backed up with ordinary tools. App-generated IDs, revision history, or richer formats would need an explicit portability decision. |
| Host selection | Start with one active vault per service instance and a state directory outside the vault. | Key the ownership lease by canonical vault identity, including filesystem aliases where supported. Two local launchers should reuse the authorized service or fail clearly, even if they select different state directories. Running on multiple hosts against the same network filesystem is outside the initial support boundary. |

## Workspace and dependencies

```text
apps/
  server/           Node composition root, HTTP, auth and WebSocket
  web/              browser and desktop renderer
  desktop/          Electron main, preload and supervisor
  cli/              executable, local lifecycle and remote commands
  mobile/           Expo shell, if phone support is approved
packages/
  contracts/        schemas, wire types and API errors
  vault/            application services and storage/event ports
  vault-storage/    filesystem, SQLite index and recovery
  client-runtime/   typed transport, snapshots, cursor and reconnect
  mcp-adapter/      optional inbound adapter
docs/
```

`contracts` has no platform dependencies. `vault` depends on contracts and defines ports for filesystem operations, projections, and events. `vault-storage` implements those ports. The server wires implementations and authentication to the service. Web, CLI and mobile use `client-runtime`, which depends on contracts and accepts transport, credential store and lifecycle adapters. Electron main supervises the service and exposes a narrow preload API for OS integration; its renderer uses the same client runtime as web. An optional MCP adapter calls the same application service with a scoped principal when embedded, or uses the standard client API with a scoped credential when separate. Neither path has its own filesystem write implementation.

| Choice | Recommendation |
| --- | --- |
| Language and toolchain | TypeScript and pnpm workspaces. Use project references or package exports that enforce dependency edges, Vitest for service/transport tests and Vite for browser builds. Add task caching when CI measurements justify it. |
| Schemas and transport | Evaluate Effect Schema and Effect RPC together in a spike against Node, Electron renderer and Expo. Keep tagged errors and runtime validation regardless of library. Limit Effect service layers to places where scoped resources, streams, and dependency injection pay for their complexity. |
| Runtime and persistence | Use a pinned supported Node LTS and SQLite in the Node-only storage package. Test the selected SQLite binding inside both the packaged service and headless install before settling on it. Use SQLite FTS only if the prototype meets search relevance and Unicode expectations. |
| UI shells | React is a practical browser default if approved. Reuse the web renderer in Electron and share protocol/state with Expo. Pick editor, rendering, component system, and mobile UI after product direction. |
| Deferred infrastructure | Hosted origin, relay, SSH installer, outbound MCP management, workflow system, and agent-oriented infrastructure have no role in the first slice. Package Electron, Expo and a public CLI on their own schedules. |

## Data ownership and edit semantics

- The configured root is the authority for note and attachment content. Resolve relative paths through one storage boundary and restrict operations to that root. Refuse symlinks or junction traversal in the first slice. Use filesystem-appropriate path comparison and explicitly test case-only changes, Unicode names, concurrent path replacement, and platform differences. Keep the writable root and service process under an OS account with appropriate permissions.
- SQLite stores rebuildable metadata and search projections separately from non-rebuildable operational state. Keep the operation journal, retained drafts or bounded recovery copies, vault identity, and device/session records in separately managed durable state. Document backup scope for both the vault and durable service state. Rebuilding the search index must leave recovery records and credentials intact.
- A read returns the current revision and path metadata. Use a hash of file bytes for content comparison and a path generation to distinguish a deleted note from a later note recreated at the same path. Carry both in the expected revision. An external replacement that occurs entirely between observations and leaves identical bytes may be indistinguishable. A save submits the expected revision, replacement content, and an operation ID. Serialize application mutations, reread current bytes before replacement, and return an explicit conflict with the current revision if the base changed. Retrying an accepted operation returns its original outcome. Reusing its ID with different input fails.
- Preserve a recoverable draft before mutation. Stage and flush replacement bytes on the same volume, record the write intent and hashes, then replace atomically with the platform-appropriate primitive. Sync the containing directory where supported. Re-read the result and commit projection changes, the new event cursor, and the operation result in SQLite. A success acknowledgement follows completion of this sequence. Start with create and update. Design rename and delete against their own recovery and destination-collision tests before exposing them.
- On restart, compare incomplete intents with current bytes and the staged revision. Finalize a confirmed replacement once, retain a draft if the original remains, and preserve evidence for manual recovery if the state is ambiguous. Never replay an old write over third-party changes. A hash check followed by replacement is subject to races with an independent editor. The app serializes its own writes and minimizes the race window, retains recovery copies, and checks watcher/post-write evidence. A strict no-lost-update guarantee against arbitrary external writers would require coordinated editing or a different ownership model.
- On conflict, keep the user's draft and return the latest version and its revision. The first client can show both versions or export the draft, then save a user-approved resolution against the new revision. Automatic merges, version history retention, and encrypted recovery are product choices. Keep draft persistence explicit on a remote shared browser because its storage may retain vault text.

## Filesystem, index and subscriptions

Watch events are reconciliation hints. Start watching before the initial scan, buffer changed paths during baseline enumeration, then process that buffer. Debounce bursts and re-stat/re-read candidates. Reconcile periodically and after watcher overflow, sleep or restart. Reconcile from observed bytes and use one serialized projection/event writer, with tests for save versus watcher races. Identical observations are idempotent. Report external renames as delete and create for the first slice unless there is reliable identity evidence. Follow the configured ignore policy consistently for enumeration, watches and search.

An application write emits a durable change once its visible bytes and projection are reconciled. External observations emit the same event shape. Expose `vault.snapshot`, `vault.subscribe(afterCursor)`, `note.read`, `note.save`, and `vault.search` when search is ready. Start the subscription with bounded catch-up followed by live delivery via a gap-free event-log handoff. A snapshot and its high-water cursor come from the same committed projection view. Persist the stream epoch and monotonic cursor, scope them to the vault, and return `ResyncRequired` on an expired cursor, wrong epoch or gap. A client deduplicates events, resumes from its last applied cursor, or replaces cached state with a new snapshot while preserving unsaved drafts. Live event payloads carry changed metadata and revisions. Fetch full note bodies explicitly.

Deletion, path reuse, or index rebuild can invalidate open editor state. Detect path disappearance or revision mismatch, preserve the draft, and require the client to choose a new destination or resolve against the latest revision. Reset the stream epoch when projections are rebuilt from scratch. Deep scans and search may trail external writes; surface index readiness and offer a rescan operation with an appropriate permission.

## Boot and access

- Development uses a temporary fixture vault and state directory. Start the Node service and Vite as sibling processes. Proxy API and WebSocket through Vite so routine browser development uses a single origin. Launch Electron with the development renderer URL and explicit ownership of the dev service, or connect it to the service already started by the workspace command. Use the device-specific endpoint and credentials for Expo development.
- A production CLI foreground command runs the service, binds loopback by default, and serves the built web bundle and API from one origin. A separate provisioned headless service uses the same bundle under systemd or another platform supervisor, with explicit vault/state paths, readiness checks, and graceful shutdown. Package upgrades use a versioned state migration and documented rollback limitations.
- Electron main starts or attaches to an authorized local service, waits for authenticated readiness, then hands the renderer only the connection information it needs. Keep live credentials out of URLs, logs and renderer persistence. Use a narrow preload bridge for opening local dialogs and OS integrations, a Chromium security boundary, and a private parent-to-child channel for bootstrap secrets. Main only stops processes it owns. A packaged service has an independent smoke test for executable resolution, SQLite loading, shutdown, and recovery on restart.
- For remote access, bind to an explicit reachable interface behind HTTPS or a private network ingress with TLS. Issue short-lived, single-use enrollment credentials and revocable device sessions. Browser uses a same-origin HttpOnly cookie plus CSRF and Origin checks as appropriate. CLI/mobile use scoped bearer credentials in platform stores or an explicit headless secret injection path. Browser WebSocket upgrades validate origin and current authorization. Revocation applies to active streams. The server authorizes every transport at the shared service boundary. A separately hosted browser shell needs a credential, origin, and routing design of its own.
- CLI sends ordinary requests over the service API. Mobile obtains the configured host endpoint through explicit setup or an approved pairing UX. An optional inbound MCP endpoint exposes allowlisted operations under separately scoped credentials, with read-only access as the default. MCP commands that mutate notes use the same revision, idempotency and recovery flow.

## Vertical slices and acceptance

| Slice | Deliverable | Acceptance tests |
| --- | --- | --- |
| 0. Contracts and platform spike | Shared codecs, Node listener, transport round trip and packages with enforced dependency direction. | Malformed messages and unknown methods return typed errors. Real Node and browser clients round-trip. If Electron or Expo is a near-term target, run the same round trip there. |
| 1. Local file loop | CLI starts a loopback service. Browser lists and opens Markdown files and saves one with revision checking. | Existing file opens unchanged. Save survives restart. Two clients saving the same base produce one success and one conflict. Two launchers targeting the same vault through path aliases cannot both acquire write ownership. Duplicate operation ID returns the original outcome. Outside-root and symlink paths fail. Kill between intent, replacement, and projection commit and verify recovered bytes and stable retry outcome. |
| 2. External reconciliation | Watcher, reconciliation scan, projection, durable event cursor and reconnecting client. | External create/edit/delete appears once per effective change. An observed delete followed by recreating the same bytes invalidates the previous edit revision. Force watcher overflow and verify full scan repairs the projection. Disconnect during writes and verify catch-up. Expired cursor causes snapshot refresh without losing drafts. Rebuild search state from files while retaining journal and device state. |
| 3. Desktop distribution | Electron boots the same server and renderer with narrow preload integration. | Clean install opens a fixture vault, discovers or starts exactly one authorized service, and shuts down its owned process. Packaged SQLite loads on supported targets. Service crash surfaces status and recovery. |
| 4. Headless access | Supervised install, HTTPS remote web and CLI, enrollment and revocation. | Fresh noninteractive install boots after reboot. Pairing expires and cannot be reused. Revocation closes a live stream. Off-origin browser and out-of-scope requests fail. Upgrading a populated fixture preserves data. |
| 5. Approved clients and integrations | Add Expo and/or inbound MCP against the same service. | On-device pairing, reconnect and credential removal pass for mobile. MCP read scope cannot save. Approved MCP writes satisfy the same conflict and recovery tests as web and CLI. |

## Decisions before implementation

| User decision | Architectural impact |
| --- | --- |
| Markdown and attachments, or a different storage contract | Changes content codecs, portability, indexing, import/export and recovery fixtures. |
| Vault ownership, external editing expectations, and supported filesystems | Determines concurrency promises, platform support, and how to handle other writers. |
| First delivery surfaces and remote access needs | Sets initial packaging, authentication and support matrix. |
| Draft, conflict, and recovery UX and retention | Determines how much note content persists outside the vault and how users restore it. |
| Multi-device offline editing | Triggers a separate replication design and requires a decision on simultaneous edits, identity and key ownership. |
| UI, feature set, and extension model | Determines editor/rendering choices and whether an extension boundary ever needs to exist. |
