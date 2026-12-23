# Border Ledger · Pulse

**Phase 5 design standard · 15 December 2026 · Android and web**

Pulse is the chosen direction. Open on the chart. Make the change understandable. Let someone follow a number to a payment and back without losing their place. A short, useful visit counts as success. A person returning after a month away should be able to start with today.

This is the target for Phase 6. Existing financial, authorization and recovery behavior remains binding. The study explored a few journeys on fictional data. Its limited menus, missing rates and fixed dates do not define product scope.

[Feature coverage](docs/design/phase-6-coverage.md) · [AI, memory and category icons](docs/design/ledger-intelligence.md) · [Visual reference](docs/design/pulse-reference.png)

![Pulse design targets. A spending curve leads to a Sephora purchase, a Skin Care bottle identifies the category and a budget explanation shows CAD 150 remaining.](docs/design/pulse-reference.png)

*Design specimens with fictional amounts. The same shape should be recognizable in a category, a purchase and a report.*

## The experience

| Someone wants to… | Put first | Let them go deeper |
| --- | --- | --- |
| See what changed | Period, amount, currency and trend | Touch a day, inspect payments, ask about the difference |
| Record a purchase | Focused amount, merchant and likely category | Scan a receipt, edit details, undo a save |
| Decide | The affected record and the consequence | Check originals, preview and approve |
| Plan | Remaining amount and time left | Inspect spending, rollover, commitments and trade-offs |
| Explore | One relevant question | Reveal an answer, check the evidence, remember a question or leave |

**One strong focal point per view.** Use scale and placement for importance. Put the action on the thing someone wants to change. Avoid walls of outlined buttons. A destructive decision deserves its own moment. Minimize uncertainty before counting taps.

### Navigation and continuity

- **Android** has four equal destinations, Pulse (existing Overview route), Activity, Review and More. Use icons and visible labels. Add transaction is a distinct plus in the Pulse and Activity headers, with an accessible name. Never put Add on the tab row.
- **More** groups Budget, Recurring, Wealth, Accounts, Categories and Ask your ledger (AI analysis), followed by Import and export, Settings, About and Sign out. Keep capture, connected devices and provider settings reachable.
- **Web** keeps desktop navigation, narrow-web drawer, profile, review notices, keyboard routes and authorization handoffs. Preserve existing URLs and deep links. Give wide screens room for evidence beside its source.
- **Return** restores period, currency, selected point, filters, scroll, draft and focus. Android Back and Escape dismiss the innermost temporary choice first. Cancel preserves the value. Give a view one scrolling owner and one active sheet. Never stack a manager, action dialog and entry form.

### Chart first

1. Show the Border Ledger mark and Add, then the period, **Quick look** and **Ask**. Lead with the total and ISO currency, comparison period, chart, one useful explanation and latest payments. No carousel or score.
2. Use a solid mint line for cumulative current spending and dashed violet for the previous interval. Use the same baseline and scale. Compare equal elapsed portions in the reporting time zone. Show refunds as decreases, gaps as gaps and zero at zero. Preserve long ranges, grouped trends and a table alternative.
3. Tap, scrub horizontally or use the keyboard to select a point. Separate **Through Dec 12** from **Dec 12 only**. Offer the day's payments. Preserve vertical scroll and return to that point from detail. Explain actual exceptions, for example *Transfer between your accounts*.
4. *Why the CAD 120 increase?* opens the comparison, matching payments and a scoped follow-up. When changes offset each other, show contributors and remainder. Suppress misleading comparisons when either period is incomplete.
5. **Quick look** swaps the curve for a compact trend, leading explanation and evidence. **Chart** returns to the same scope. The switch is temporary. **More → Settings → Default screen** on Android and **Accounts & settings → Default screen** on web offer **Chart** (initial) and **Quick look**. Save per user and ledger. Restore on a fresh home launch. Respect direct links and resumed tasks. Never change the default based on inactivity.
6. Pull down at the top to refresh. Offer the same command in an accessible menu and on web. Coalesce repeated pulls and keep authorized rows in place. Distinguish checking, updated, offline with a timestamp, and retry.

### Capture and organization

- Open an amount-first draft above the keyboard. Remember valid account and currency preferences. Offer merchant matches and likely categories as the user types. Never overwrite an edit. Keep Scan receipt nearby and additional fields available on demand. Show one explicit Save, immediate pending feedback, confirmed success and a reversible path. Preserve the draft through picking, scan cancellation, errors and conflicts.
- **Search or create** in one field. A missing name offers *Create Skin Care* with a suggested icon already visible. Return to the intact Sephora draft with the new category selected. No trip through category management or wait for AI.
- Show a symbol, label, hierarchy and one grip. Hold the grip to lift, show the insertion gap, highlight valid parents separately, reveal children on hover and preview the destination path. Commit one valid change on drop. Block cycles and invalid depth. Cancel, scroll, stale tree and dropping in place write nothing.
- Tap the grip for **Move to…** with parent and named position choices. Provide equivalent keyboard and accessibility actions. No visible up/down button pairs. Keep rename, reparent, merge, archive and restore contextual. Preview changes affecting records.
- Rows show a category symbol, merchant, concise context and aligned signed amount. Ordinary confirmed purchases need no repeated badge. Call out pending, estimated, superseded, refunded, transferred or disputed activity where relevant. Keep exact status, source, date, account, conversion and inclusion reason in detail.

### A familiar icon for every category

Give every built-in, imported and custom category a stable icon reference. Resolve it by category identity across views, renames, moves, restores, sync and device changes. A receipt represents a receipt.

For **Skin Care**, suggest a pump bottle immediately. Show it beside **Sephora · −30.00 CAD**, in the picker, in Budgets and on the category breakdown. Tap the symbol for alternatives or **Generate an icon**. Prefer the built-in family and preserve manual choices. Use an inherited symbol or a distinctive initial while a custom asset is unavailable.

The [icon contract](docs/design/ledger-intelligence.md#category-icons) covers matching, generation and provider errors. Merchant identity, grouping and payment matching are separate decisions.

## Visual language

A deep blue-green canvas, precise numerals, a mint trace and a quieter violet comparison give Pulse its identity. The light theme uses cool near-white surfaces and deep green ink. Use the Shift mark at entry and on Pulse: three rising lines whose blue, mint and white or green run along each line. Its small flat version is only for the browser tab. Leave room around the money. Outside the mark, avoid promotional gradients, glass, excessive shadow, decorative badges and grids of interchangeable cards.

### Color roles

Use these values for shared semantic roles. Match system appearance by default and honor the user's theme override. Include system bars, the keyboard boundary, menus, plots, dialogs, login and handoff states.

| Role | Light | Dark | Use |
| --- | --- | --- | --- |
| Canvas | `#F4FBF9` | `#091415` | Page, graph and list |
| Surface | `#FFFFFF` | `#112324` | Raised details, icon tile, sheet |
| Selection | `#DFF2EC` | `#183031` | Active tab, selected day, explanation |
| Ink | `#092324` | `#F1FAF7` | Money, titles and main labels |
| Muted | `#43635F` | `#A4BBB8` | Secondary facts, dates and units |
| Accent | `#00654E` | `#6CF1C1` | Current series, action and focus |
| On accent | `#FFFFFF` | `#05201B` | Text and icon on filled action |
| Comparison | `#7851BA` | `#AD9BFA` | Prior period or second series |
| Attention | `#9D3B12` | `#FFBC8A` | Pending decision or missing input |
| Danger | `#B6293D` | `#FF939B` | Errors and destructive actions |
| Rule | `#C8DED8` | `#24393A` | Decorative separators only |
| Boundary | `#647F79` | `#71938E` | Required control outlines and handles |

The current trace uses accent whether spending rises or falls. Hue alone never means good, bad, selected, over budget or confirmed. Pair amounts with signs and plain language. Use a line pattern, point shape and label for compared series. Keep text off plot fills.

### Type, spacing and shape

Use **Manrope** with scalable tabular figures. Bundle licensed weights and their notices before migration. Use a tested platform CJK fallback and align mixed-script baselines. Verify equal-width digits in both renderers and use a tabular fallback where necessary. Reserve monospace for technical identifiers.

| Style | Size / line height | Weight | Usage |
| --- | --- | --- | --- |
| Hero | 48 / 56, fluid 40–60 | 670 | One total and a quieter baseline-aligned ISO code |
| Page | 28 / 34 | 720 | Destination or question |
| Section | 20 / 26 | 700 | Comparison, group or decision |
| Body | 16 / 24 | 500 | Rows, labels, inputs and explanations |
| Amount | 16 / 24 | 650 | Right-aligned comparable values |
| Support | 14 / 20 | 500 | Scope, status and source |

Use sp-equivalent text on Android and rem on web. Respect font scaling. Move the amount to its own line before clipping the sign, digits or currency. Align decimals in tables and preserve precision in detail.

- Use a 4-unit grid. Start at 20 dp side gutters, 8 between related parts, 16 inside a decision and 24–32 between sections. Compact gutters can drop to 16.
- Use a 20–22 dp outline symbol on a 24-unit grid, round joins and roughly 1.85-unit strokes. A transaction tile is 44 dp with a 14 dp radius. Its tappable parent owns at least 48 × 48 dp. Use flat rows, 12 dp control corners and 20 dp for a sheet or explanation. Reserve pills for selection and compact toggles.
- Compact widths use a single column. Above 600 dp add a detail pane only if both sides stay readable. At desktop widths bound reading lines and expand useful tables and plots. Preserve reading order and focus across resize, rotation and keyboard appearance.

## Financial meaning

**Every number has a scope.** Period, reporting time zone, currency, lens and coverage travel into charts, details, exports and Ask. Use the authoritative ledger calculation for the question. Reconcile to the same effective records after an edit, refund, alias, link or undo. Distinguish missing, zero, stale and partial. Keep confirmed and provisional views available.

**Convert known foreign purchases.** In a CAD report a CNY 88 purchase with a valid dated rate contributes its CAD equivalent to the total and selected day's curve. Show *CNY 88.00* in the evidence and preserve an original-currency view. Do not ship a permanent *CNY 88 excluded* fixture. Use the existing Frankfurter snapshot and rounding rules. Only a genuine missing input warrants a partial state, affected amount and recovery action. [Currency rules](docs/design/phase-6-coverage.md#currency-and-reconciliation).

**Budget context comes first.** For a CAD 500 monthly entertainment plan with CAD 350 spent to date, including last week's CAD 50, show *CAD 150 left this month*. Never count last week twice or recommend a cut just because this week is higher. Distinguish remaining plan, funded cash, upcoming commitments and time left. [Coaching examples](docs/design/ledger-intelligence.md#budget-aware-coaching).

## Intelligence without extra work

- **Ask your ledger** opens from the graph, category, budget, transaction or full analysis destination. Carry scope into a chronological conversation with one composer. Show evidence and the next useful question. Remember merchant summary and transaction detail preferences within their authorized scope. A saved preference never sends a request by itself.
- **Intelligent housekeeping** offers selectable proposals in Review. Group grocery variants Metro and Metro Inc without merging payments or absorbing Metro Transit. Preview category fixes and possible duplicates separately. Apply only reviewed changes, retain originals and support undo across sessions.
- **Discoveries** belong inside Ask. A real question about the curve takes priority over trivia. Offer at most one optional discovery. An answer can offer *See if it holds*. Revisit a chosen question when evidence changes, expire it at the agreed boundary and offer Forget. Leave the space empty if there is nothing useful.
- **Reminders** are distinct from bank notification capture. Offer an opt-in Android reminder after 72 hours away, once per absence. Returning cancels it. Keep financial details, ads and guilt off the lock screen.
- **Tools** may calculate locally, retrieve a chosen preference, suggest an icon, search public sources or draft a review. The user decides what leaves the ledger and what gets saved. Keep ordinary tracking usable with AI off. [Tool, memory and consent rules](docs/design/ledger-intelligence.md).

## Motion, feedback and speed

Motion explains which object changed. Start press feedback immediately. Use 90–140 ms for selection, 160–220 ms for a view exchange and a short damped settle after release. A chart marker or dragged row follows the finger directly. Anchor the amount when switching views. Avoid replaying an entrance, counting up money or delaying input for refresh. A light haptic can mark a valid insertion change or completed save. Honor system settings and stop repeated ticks. Reduced motion removes travel, bounce and animated drawing.

Smoothness is part of the design. Every version keeps these limits, also when a task does not mention speed.

| Interaction | Required in every version | What to measure |
| --- | --- | --- |
| Touch or key response | p95 ≤ 100 ms | Input to relevant visible response |
| Warm cached tab or picker | p95 ≤ 200 ms | Input to correct, usable rows with focus ready |
| Search, scroll, scrub, drag | Under 5% missed display deadlines per scenario | Frame timeline, longest stall and p95, no frozen interaction frames |
| Refresh | Acknowledge within the input target and preserve content | Pull, release, first feedback and first correct refreshed data separately |
| Insight, icon or rate lookup | Local navigation, typing and draft entry remain independent of remote results | Slow, failed, cancelled, offline and out-of-order replies |

At 60 Hz keep the prior p95 frame limit of 33.3 ms alongside the missed-deadline target. At 120 Hz judge against its own roughly 8.3 ms deadline. Never trade a slower tail for a better median without investigation. Follow the [measurement protocol](docs/design/phase-6-coverage.md#evidence-for-each-migration). The 100× ambition requires specific baselines and evidence before claiming gains or a limit.

Measure on a real phone with the QA build: `node scripts/qa/pulse/smooth.mjs <adb serial>`. It fails when an action breaks a limit. An emulator misses deadlines of its own and cannot pass or fail a version. On 2026-12-22 a Pixel 10 Pro missed 0.0–1.3% of deadlines and a Galaxy S21 from 2021 missed 0.1–4.8%, both at 120 Hz with p95 below 15 ms. Compare with that, not only with the limit, and prefer the older phone. The web build stops by itself when the first load grows past the limit in `vite.config.ts`.

What keeps it smooth:

- Show the new screen first, then update what it replaced. `PageSlot` in `ShellNavigation.tsx` does this for the tabs.
- Keep visited money pages mounted. Do not redraw a hidden page.
- Render long lists in windows and give rows stable keys and sizes.
- While a finger moves, change the views that exist. Do not add or remove views for each step.
- Follow the finger with native or animated values, never with a React render for each move.
- Keep the old content on screen during a refresh. Never wait for the network before showing a response to touch.
- Load rarely used features and other languages on demand.

## Access, privacy and resilience

- Aim for [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/). Verify 4.5:1 normal text and 3:1 large text, meaningful graphics, focus and required boundaries. Inspect disabled, loading, selected and high-contrast states. Make focus unmistakable without hue.
- Use labeled native controls, keyboard access, visible focus, accessible names, states and actions, a skip path on web, and equivalent chart summaries and tables. Keep one non-drag route to every gesture. Announce final selection, validation error or completion once. Return focus to the trigger.
- At 320 CSS px, 200% text or zoom, and on a 360 × 640 dp phone, preserve signed values, action reachability, keyboard clearance and scrolling. Test English, Chinese, long names, empty results, large refunds, multiple currencies and daylight-saving boundaries. Give every editable day/month a labeled picker with year access and today and selection markers. Preserve the chosen calendar date across time zones.
- Loading keeps layout stable. Empty offers one useful next step. Retry belongs at the affected control. Reject duplicate submits. Preserve edits on failure. Explain a conflict and re-preview before retry. Account changes, sign-out and revoked access must clear private surfaces and cancel pending work before anything else appears. Never display another owner's cached data.

## Migration agreement

Phase 4 selected Pulse. Phase 5 defines what must survive the redesign. Phase 6 builds the system and migrates each journey against the [coverage checklist](docs/design/phase-6-coverage.md). Phase 7 compares real devices, usability, comprehension, recovery, performance and independent design review. Keep each supported feature reachable until its replacement passes. Any omission requires a deliberate product decision.
