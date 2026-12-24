# Pulse · Phase 6 coverage and acceptance

[Design standard](../../DESIGN.md) · [Intelligence contract](ledger-intelligence.md)

This is an open migration checklist. A box means the relevant work still needs implementation or proof. A prototype screenshot cannot close it.

**Baseline.** The source comparison on 15 December 2026 used [main at 7d4eaa5](https://github.com/MikuMikuMe/border-ledger/tree/7d4eaa5bcf30b796fc53f2fb1dd86a5cd9d3efa4) plus the existing Android everyday-UX work in the checkout. A branch head does not identify a deployed binary. At Phase 6 kickoff, record the deployed web revision, installed Android build, current main and pending work separately. Diff routes, commands, settings, provider features, permissions, shortcuts, deep links and recovery operations. Add any newer or deployment-only capabilities here before changing navigation.

**Rule for every row.** Record the previous entry point, new path, supported platform, entitlement, evidence, adverse state and recovery. Every existing behavior stays available on each platform that supports it until a verified replacement exists. Cross-client data must agree. Keep platform-specific capabilities native. A hidden link, inert control, disabled route or lost permission path counts as a regression.

## Entry points and jobs

Use the [web shell](../../src/App.tsx), [Android shell](../../mobile/src/screens/ShellNavigation.tsx), [Android acceptance boundaries F01–F18](../android-validation.md) and [product tour](../../README.md) as starting inventories. The following rows name the user-visible outcomes to preserve.

### Identity, navigation and reporting

- [ ] **Entry and access.** Public introduction and isolated labeled sample, private sign-in, browser authorization and app return, cancellation, recovery, profile, sign-out and account changes. Preserve locked states, ledger isolation, device binding, expiry and revocation. A capture credential can never unlock finance data.
- [ ] **Pulse / Overview.** Today, week, month, other supported periods and custom range. Retain day/month pickers, grouped trends, prior comparison, category drill-down, original totals and converted reporting. Preserve confirmed and provisional lenses, period policies, source status, explanations, refresh, review links and empty states.
- [ ] **Navigation.** Keep Android Pulse, Activity, Review and More, the web destinations Overview, AI analysis, Budget, Recurring payments, Wealth, Transactions, Import & review, Accounts & settings, and the review and profile utilities. Preserve back stacks, incoming links and browser history. Ask is reachable without finding a chart first.
- [ ] **Settings and help.** Preserve appearance modes, display filters, reduced motion, English and Chinese, reporting time zone, week start and preferred reporting currency. Keep About, help, consent explanations, connected devices, revoke, bank and capture status. Check settings after reload, reconnect and sign-in as a different user.

### Everyday money

- [ ] **Activity / Transactions.** Search, date, account, source, category and status filters where offered, paging, grouped days, original and effective details, note and category changes, source evidence and comparison. Edits to account, date, merchant, amount, currency and kind must preserve revisions, history, reconciliation and conflict recovery.
- [ ] **Add, edit and recover.** Manual entry and validation, account and currency choice, category or subcategory creation, notes, date and transaction kind, save, retry and duplicate-submit protection. Preserve deletion and Recently deleted, including the existing [365-day restore window](../../worker/transaction-overrides.ts), the expiry boundary and protection against reappearance after sync.
- [ ] **Receipts.** Preserve camera and file entry where supported, permission recovery, local recognition, editable preview, conflicts, rescan, cancel and manual fallback. Keep [receipt settings and consent](../receipt-ocr-provider.md) separate from analysis. Preserve Microsoft, OpenAI and Anthropic options, credentials and per-scan approval. Never retain raw receipt images or OCR text as personalization.
- [ ] **Categories.** Search, choose, quick-create, hierarchy, expand, move, sibling order, rename, merge, removal, restoration, spending breakdown and over-time detail. Preserve protected categories, active status, impact review, stale-tree recovery and a non-drag path. Verify icon identity on both clients before and after each operation.
- [ ] **Review.** Keep alerts, statement evidence, original timestamps, candidates and technical detail. Preserve keep separate, ignore, link, classify, compare and existing cancellation or reversal paths. Never let an alias suppress a payment. A pending alert replaced by a posted record counts once. Keep actionable notices distinct from optional housekeeping.

### Plans and obligations

- [ ] **Budget.** Keep [Envelope and Tracking](../qa/actual-budget/README.md), preferred mode per ledger, selected month, budget currency and both plans through a mode switch. Keep totals, category drill-down and included and missing-rate records. Never silently substitute envelope aggregates for a Tracking question.
- [ ] **Envelope.** Retain custom cash and eligible linked balance funding, stale/unavailable balances, targets, assignment, removal, moving money, balances, deficits and transaction evidence. Keep carry everything, positives only and reset, with opening/closing projections, historical impact and explicit approval. A deficit reset cannot add cash.
- [ ] **Tracking.** Preserve monthly income and expense forecasts, planned and actual savings, per-category progress, copy-previous-month preview and explicit replacement. No automatic rollover or creation of funded cash. Recheck revisions after data changes. An unavailable actual leaves the plan readable.
- [ ] **Recurring.** Lead with next date, merchant, currency and expected amount. Keep manual plans, provider estimates, classification and currency filters, paging, monthly and annual estimates, included and excluded streams, history, changes, editing, occurrence links and posted costs. Distinguish a forecast from a matched transaction and a partial estimate from zero.

### Accounts, files and devices

- [ ] **Accounts.** Keep account and institution details, balances, currencies, connection health, last successful sync and recovery. Preserve approved Plaid Link and [Lunch Flow](../lunchflow.md) flows, selected-account consent, cancellation, refresh, connection management and disconnect with credential revocation and historical records retained. Keep statement-only sources usable.
- [ ] **Import & review / Import and export.** Keep document picker, source and account choice, existing statement formats and mappings, date/currency parsing, validated preview, row-level errors, duplicate detection, expiry and explicit commit. Preserve progress, interruption, retry, resume, cancellation before publication and the review queue. Retry cannot duplicate committed rows.
- [ ] **Export.** Preserve current-filter versus complete exports where supported, original columns and currencies, CSV handling, device Save/Share, existing backup flows and cancellation. Compare row counts and amounts. Keep investment files separate.
- [ ] **Android notification capture.** Keep listener onboarding, source profiles, account/currency binding, enabled sources, diagnostics, permission recovery, queue health, offline upload and revocation. Preserve supported Bank of China and WeChat workflows. Capture, reminder delivery and web search each have separate controls.

### Wealth and analysis

- [ ] **Wealth.** Preserve [assets, debts and investments](../features/wealth.md), linked and manual accounts, aggregate valuations versus holdings, opening cash and positions, fractional supported stocks and ETFs, trades, contributions, withdrawals, transfers, splits, dividends, withholding, fees, corrections and reversals. Keep dated net worth, history, cash flows, basis, gains, Modified Dietz returns and coverage. Prevent double counting.
- [ ] **Valuations and files.** Keep manual and dated provider quotes, optional Alpha Vantage configuration, symbol lookup, quota and stale-price recovery. Preserve templates, holdings and valuation imports, mapped previews, validation, atomic commit, idempotency and exports. Missing basis, price, history and FX remain distinguishable.
- [ ] **Ask your ledger / AI analysis.** Preserve provider and model configuration, replace/remove key, period and category context, request preview, merchant summaries, transfer and detail controls, comparisons, follow-ups, reviewable merchant names, explicit send, error recovery and the existing dedicated destination. Never share Wealth through spending analysis.
- [ ] **Pulse additions.** Validate Chart/Quick look defaults, shared icons, optional generation, draft entry from natural language, recurring-price observations, housekeeping, budget-aware coaching, saved questions, discovery controls, scoped memory, optional search and the private absence reminder against the [intelligence contract](ledger-intelligence.md). Existing tracking remains fully usable without a provider.

## Currency and reconciliation

The [Frankfurter integration](../../worker/fx-rates.ts), [dated snapshots](../../worker/ledger-report-snapshots.ts), [report conversion](../../worker/ledger-report-conversion.ts), [report scope](../../worker/ledger-reports.ts) and [reporting states](../../src/domain/reporting.ts) remain authoritative. [Frankfurter](https://frankfurter.dev/) provides historical rates. Use the server's validated observation, original currency minor units, effective date and conversion precision. No second client-side conversion, model-supplied rate or silent substitution of today's rate.

1. Use the existing lock date or authoritative transaction date. Preserve requested versus effective dates, including non-trading days, snapshot identity, integrity checks and replay offline when authorized. Preserve the applicable Bank of China estimate range and distinguish it from a settled amount.
2. A CAD view includes all eligible covered purchases, fees and refunds, preserving signed source amounts. Transfers, pending, superseded, linked and excluded records follow their ledger policies. Original-currency mode shows separate totals. Never sum unlike units directly.
3. Reconcile chart, daily view, category and merchant totals, Quick look and Ask for an identical scope. A budget, recurring estimate or valuation can use its own currency and basis. Surface the difference. Keep export originals intact.
4. While resolving missing rates, keep source amounts available. With some coverage, label the converted subtotal and identify affected rows. With none, show *Conversion unavailable*. Offer **See original amounts** and retry. Explain the reason in context. Suppress misleading deltas, advice and complete-sounding totals until coverage recovers. *(Owner decision, December 24, 2026: the shipped headlines are "Total is not complete" for partial coverage and "Can't convert these amounts yet" for unavailable conversion; they supersede the oracle words above. See [the agreed design](agreed/README.md). "See original amounts" remains the action.)*

| Synthetic acceptance case | Expected result |
| --- | --- |
| CAD 100 and CNY 88 with a fixed test rate of CAD 0.19 per CNY | CAD 116.72 in the CAD view, CNY 88.00 and its CAD 16.72 contribution inspectable. This rate is fictional |
| Add a CNY 10 refund at the same test rate | CAD 114.82. A later refresh cannot count either item twice |
| No CNY rate yet, CAD 100 covered | CAD 100 visibly partial, CNY 88 pending conversion, retry restores CAD 116.72. No permanent exclusion |
| Only foreign rows and no usable rates | Unavailable conversion, original amounts intact. No zero, complete comparison or fabricated fallback |
| Both periods complete but a payment was superseded | Include the effective record once and show the original in the evidence |

## Evidence for each migration

- [ ] **Before and after.** Use the same synthetic ledger, revision, time zone, account mapping and exchange snapshots. Record device, release-equivalent build, display refresh rate, power and thermal state, locale and text scale. Keep production and demo evidence separate. Record exact task paths and before/after screenshots, semantics and a short interaction recording.
- [ ] **Scale and timing.** Compare small and large ledgers with a deep category tree, repeated merchants and long mixed-script labels. Freeze the fixture sizes in the baseline. Warm once, then collect at least 20 tab and picker trials each, 10 scroll traces per size and 10 refreshes. Alternate builds, report cold starts separately, include failed and unmatched samples, and repeat under slow/offline conditions.
- [ ] **Measure the full action.** Capture input, response, correct content, display deadlines, p50/p95, worst stall, completion, error, backtracking and context restoration. Trace picker open and search, category creation, keyboard, drag, tab return, chart scrub, refresh during sync, icon generation in flight and cancellation. A fast spinner cannot prove a fast result. Compare [Android frame timelines](https://developer.android.com/topic/performance/issues/render) at 60 and 120 Hz where available. Never pool emulator and physical results.
- [ ] **Platforms and accessibility.** Prefer the connected Pixel 10 Pro, otherwise use the emulator and label it. Preserve ARM64 and x86-64 support. Compare desktop and narrow web, light/dark, English/Chinese, normal/enlarged text, keyboard, focus and accessibility semantics, reduced motion, gesture alternatives and interrupted sessions. Missing device evidence remains open.
- [ ] **Reminder.** Start the gap when the app leaves the foreground. Check permission and app preference independently. Verify early return, single posting, tap, dismissal, denial, disable, reboot, delayed OS delivery and owner changes. Verify the ordinary 72-hour interval separately from accelerated tests. No financial information in notification text.
- [ ] **Close each row.** Compare sums, permissions, available actions, lossless cancellation and undo on both supported clients. Retain failures and unexplained differences. Require independent review of first impression, task success and comprehension. A faster path that loses a capability fails. Evaluate 100× claims only against a measured task and baseline.
