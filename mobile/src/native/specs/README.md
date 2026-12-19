# Native service contracts

The `Native*.ts` files are the public service API for React Native screens.
Android implements the generated `com.lofuyu.borderledger.react.codegen.*Spec`
classes. `BorderLedgerApplication` registers `NativeServicePackage` in both debug and release builds.
React Native owns the production UI. Kotlin retains authentication, storage,
repositories, capture and background-service responsibilities.

The analysis bridge keeps legacy text and receipt calls on `NativeAnalysis.execute`.
Use `executePulse` with JSON matching [PulseRequest](../../../../shared/pulse-operations.ts)
for the versioned owner-only route. The response echoes version and operation.
Only read, preview, edit, forget and confirm are enabled. Review the disclosure
before sending its exact change and proof with explicit consent. A changed session,
configuration or decision requires a new preview. Never replay an uncertain send.

Subscribe to typed events, then request the initial snapshot (or initial page).
Call `NativeSession.refreshOnResume()` when the JS app resumes; the Android host
also refreshes native session state on resume. Ledger/recurring/review events
invalidate reads. Capture, account, preference and file events contain safe state.
Use native decimal-string minor-unit amounts directly; never round-trip through
JavaScript `Number`. Date-only domain fields stay `YYYY-MM-DD`; timestamps are ISO.

Every write takes a stable caller-generated opaque operation ID (8–96 ASCII
letters/digits/underscore/hyphen). Keep the ID until its outcome is known. Query or
cancel through `NativeSession`. On a new JS runtime, call `readOperations(0, 50)`
(and subsequent offset pages) to discover native operation IDs and outcomes without
JS persistence. Repeating the ID returns its native durable status;
a different ID cannot retry an identical unresolved write either. Statuses are
`awaiting_result`, `running`, `completed`, `canceled`, `revision_conflict`, `failed_local`, `rejected`, and
`reconciliation_required`. `completed` means the existing native repository returned
its confirmed outcome. `resultId` is a safe receipt, preview or backend-operation
reference; file snapshots distinguish actual import/export receipt IDs. Cancel
can discard an unsubmitted external result. It cannot undo a submitted write.

`failed_local` is terminal and carries no receipt: native validation or document
parsing proved that the operation sent no backend request. It permits a deliberate
new reviewed action. Unknown failures after preview/staging/commit submission remain
`reconciliation_required`; neither snapshots nor an error message can reclassify them.
`rejected` is terminal only when the Worker response explicitly reports a
non-retryable client error; refresh the data and review before choosing another action.
Import commits accept 1–500 selected rows. Capture exposes separate listener-access
and app-posting notification settings actions; both remain native host intents.

After a lost response, an existing read endpoint may help a screen explain the
current state, but the bridge never infers that a particular write succeeded.
`reconciliation_required` is deliberately persistent where the existing backend
has no operation-status endpoint. It must not trigger an automatic retry. The
Plaid exchange callback is a narrow exception: its short-lived public token is
kept only in encrypted native records and may be replayed after Activity/process
recreation with the original operation ID, because the Worker exchange endpoint
replays the stored response for that owner/idempotency key. It never creates a
new ID or exposes the token to JavaScript. File picker/Plaid operation identities
survive process death; claimed callbacks are never rebound to a newer flow.
Native import row review is paginated. A staged import draft
is retained across Activity recreation in the application, but is not reconstructed
after process death; its safe operation/preview identifiers remain queryable.

Native browser URLs, PKCE, credentials, provider tokens, SAF URIs and file/export
payloads are never module arguments, return values, events or JS storage. Exceptions
are mapped to fixed codes/messages without attaching the native Throwable.

Payload aliases are intentionally inline in each Codegen spec: RN 0.87's installed
parser does not resolve imported aliases for these payloads. `BridgeTypes.ts` is
available for consumer-only type imports. Run mobile `npm run typecheck` and Android
`:app:generateCodegenArtifactsFromSchema :app:compileDebugKotlin` after changes.
