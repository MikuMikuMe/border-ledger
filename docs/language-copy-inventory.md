# Language copy inventory

Run `node scripts/qa/localization-copy.mjs` to detect newly introduced literals at inspected presentation sites. The checked-in inventory records literal text and occurrence count by source file. Removing a listed occurrence is allowed. Adding an occurrence, including a second copy of an existing phrase, requires a translated call at the new site. A clean result does not establish complete migration of pre-existing copy.

| Source | Ownership and treatment |
| --- | --- |
| Web views in src/App.tsx, src/components, src/lunchflow.tsx, src/MobileAuthorizationPage.tsx and src/login-demo | Product owns navigation, actions, empty states, validation, visible chart legends, ARIA names, screen-reader descriptions and entry controls. Use feature catalogs at these sites. |
| mobile/src/components, screens and features | Product owns navigation, actions, hints, disabled-state reasons, chart descriptions, accessible names and notification-permission rationale before a system sheet opens. Numeric values passed to a chart remain data. |
| android/app/src/main/AndroidManifest.xml | Border Ledger is a proper name. The notification listener service label is product copy shown by Android in Settings. Project it into resources. |
| android/app/src/main/java/com/lofuyu/borderledger/react | BridgeSupport sanitizes internal exceptions into user-readable failures. ReceiptScannerModule, DatePickerModule and AppUpdateModule also emit app-owned errors. Localize these at the display boundary. Operation IDs, rejection codes and native module names remain unchanged. |
| android/app/src/main/java/com/lofuyu/borderledger/ui, imports, exports and bank | Device status explanations, CSV row validation and app-authored Plaid handoff status are product copy when surfaced. Imported headers, dates, amounts, institution and merchant names, account labels and filenames are source data. |
| Android capture and OS UI | Bank notification contents and bank senders are source data. Android permission manager, date picker chrome, share/document picker, system notifications settings and provider sign-in sheets own their UI. Do not rewrite captured notification content. |
| worker/index.ts and worker/*-http*.ts | API response prose is app-owned when displayed, including validation and revision errors. Machine error codes, HTTP headers, field names and session fences are protocol. Prefer converting a code or known product message to a catalog key before rendering. |
| worker/wealth-*, imports, reconciliation, reporting and budgets | App-authored validation, warning and coverage explanations may flow through data objects. Stored amounts, ISO codes, source evidence, uploaded rows, transaction descriptions, provider names, model output and exported bytes remain unchanged. |
| worker/ai-*, Android transport, crypto, parser and storage code | Internal invariant messages, diagnostic logs, SQL, queue commands, class names and parser expressions are operator material unless explicitly projected into UI. Do not surface arbitrary exception strings to users. |
| index.html | Product owns page metadata. Keep the product name, set document language on startup and when selection changes. |
| External provider flows | Cloudflare Access, Plaid, Lunch Flow, system approval sheets and bank-owned screens render their own text. Instructions shown before or after them by Border Ledger are product copy. |

The automated inspection covers JSX text and literal expressions including conditionals, presentation properties and selected message setters, direct Worker error responses, common validation throws, native bridge errors, Android labels and notification builder calls. It does not perform whole-program data-flow analysis. Review dynamically assembled messages and lookup arrays in their feature context. The native catalog covers all independently inventoried static bridge failures and 207 static Worker messages. Additional Worker classes can assemble messages dynamically. Internal messages must never be treated as translatable financial source values.

## Reproduce the source inventory

From the repository root, run the following on Node 24.

```sh
node scripts/qa/catalog-source-inventory.mjs > .omo/evidence/account-language/task-1/catalog-source-inventory.json
node scripts/qa/localization-copy.mjs
npx vitest run tests/account-language-catalogs.test.ts tests/account-language-copy.test.ts
```

The JSON groups English keys by feature catalog and records matching literal locations in the application, Worker and native sources. A location is a candidate use, including a message emitted by a service before a client renders it. Matching a literal does not prove the renderer translates it. `keysWithoutStaticSite` includes assembled keys and catalog entries with no application use. The separate `inspectedPresentationLiterals` section is a live count of detected literals and does not silently treat a baseline entry as translated.

| Value at the presentation boundary | Classification and handling |
| --- | --- |
| Menu, chart caption, owned progress announcement, validation or sync notice | Translate the full message at render time. Interpolate named values and choose plural forms using the active locale. |
| Original account, merchant, instrument symbol, exchange, bank record, note or imported column | Preserve source data. An account or merchant called “Cash” or “Income” must retain its name in every language. |
| Selected currency, exchange ratio, report date, protocol operation ID or export | Preserve the original value. Format for display at the edge where appropriate. |
| Native provider dialog or operating-system permission prompt | Externally owned. Localize the app’s own rationale and action before the handoff. |

Translation coverage, rendered coverage and source-data preservation are separate checks. A valid six-cell row proves key shape and placeholder agreement. A source location or a passing no-new-copy test alone does not establish that all states of a screen are localized.

## Local integration checks

Use Node 24 from the repository root. These checks start a loopback Worker fixture on port 18197, generate two disposable identities and use a new in-memory database. Keep the evidence directory separate for each run. It contains screenshots, UI dumps and a JSON report written only after all assertions pass.

```sh
node scripts/qa-account-language.mjs --web --evidence .omo/evidence/account-language/web
node scripts/qa-account-language.mjs --android --evidence .omo/evidence/account-language/android
node scripts/qa-account-language.mjs --both --evidence .omo/evidence/account-language/both
```

- Web runs use Chromium and the omowright module. Set OMOWRIGHT_MODULE to its local entry point if it is installed outside the project. Two isolated browser profiles exercise settings, failed writes, conflicts and a session change with a pending edit.
- For Android, use a disposable emulator with ANDROID_SERIAL set and adb on PATH or supplied via ADB. Install the debug and debugAndroidTest APKs built with Gradle properties `-PborderLedgerDebugApplicationIdSuffix=.languageqa -PaccountLanguageQaPort=18197`. Use a fresh QA installation with no owner session. The Android check exercises native HTTP and a stale revision through instrumentation.
- For both clients, start Metro in mobile on port 8081 and reverse that port on the selected emulator. Disable touch exploration during automated coordinate taps. Keep the screen unlocked. The interactive instrumentation opens Settings with a synthetic owner. It routes only the account-language endpoint to the local fixture. The timing checks require Japanese selected on the emulator and Spanish selected in the browser to reach the other foreground UI within 30 seconds.
- Review layout, enlarged text, accessibility focus and the contents of each language separately. Financial digests cover accounts, transactions and ledger preferences. The runner separately compares SHA-256 digests of nonempty CAD transaction CSV exports.
