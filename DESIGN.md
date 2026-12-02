# Border Ledger design

## Overview

Border Ledger is a personal record of money across currencies. Open on the figure someone came to see. Let the currency and period travel with it. Give exceptions a plain explanation and a next step. Keep the evidence one touch away.

A warm ivory ground by day and a graphite ground at night carry the same editorial titles, aligned amounts and quiet rules. Choose the composition according to what the person came to do. Use the existing thread artwork where it identifies Border Ledger, chiefly at entry.

| Composition | Reading order | Example |
| --- | --- | --- |
| Read | Title and active period, primary figures and their inclusion basis, then comparison or detail. | Spending shows This week, CAD 184.60 and CNY 260.00, confirmed spending for Nov 23–29, then the comparison with Nov 16–22 and the route to Review. |
| Browse | Search near the first record, then date groups and consistent merchant and amount columns. | In Activity, Cedar Market and its category read on the left and −38.40 CAD aligns on the right. The detail opens the original source, timestamp and available actions. |
| Decide | The object and amount, the reason for review, the supporting evidence, then the decision and its consequence. | Review opens Cedar Market at 38.40 CAD, explains the possible duplicate and offers Compare records before the user resolves it. |

The examples use synthetic figures. Apply the three compositions to the existing routes and preserve calculation, privacy and consent rules.

## Colors

Use shared semantic roles in each renderer. Components take the same roles in both themes, including the navigation, dialogs and sign-in handoff.

| Role | Light | Dark | Use |
| --- | --- | --- | --- |
| Canvas | Warm ivory `#F7F5EF` | Graphite `#201F21` | Page and reading surface |
| Backdrop | Warm ivory | Deep graphite `#121214` | Behind raised or transient surfaces |
| Raised surface | Warm white `#FFFDF8` | Warm graphite `#302D2C` | Sheets, decisions and exceptional states |
| Primary text | Ink `#192722` | Ivory `#F2ECE3` | Titles, amounts and labels |
| Secondary text | Muted ink `#52605A` | Warm gray `#B9B3AA` | Context, date ranges and provenance |
| Action and selection | Green `#245D4B` | Sage `#ACCEB6` | Primary actions, links and selected states |
| Text on primary action | Warm white | Dark ink `#17251C` | Filled primary actions |
| Decorative divider | Fine neutral rule | Graphite rule `#403D40` | Separate comparable rows |
| Review reason | Amber | Amber `#EDC88D` | Pair with a plain-language reason |
| Error or destructive action | Red | Coral | Pair with an explicit error or action label |

Check the actual foreground and background pair in both themes. Target at least 4.5:1 for normal text and 3:1 for large text, meaningful graphics, enabled control boundaries and focus indicators. Decorative dividers serve a separate role from interactive outlines. Use text and a selected state that remains apparent without hue. Use neutral currency lanes. Reserve red and coral for errors and destructive actions.

## Typography

- **Newsreader regular** for page and section titles. Start page titles at 28–34 and preserve generous line spacing when they wrap.
- **DM Sans** for featured amounts (36–44), body text and controls (16), and supporting copy (14). Use tabular numerals for amounts wherever supported. Right-align comparable figures. Keep the sign with the number and give the amount one ISO currency label.
- **Monospace** for technical IDs. Prefer a legible platform fallback for CJK characters. Use the bundled [DM Sans and Newsreader assets and license](mobile/assets/fonts/), and verify real Chinese merchant names and aligned digits in both renderers.

Use scalable type units, including sp-equivalent text sizing on Android and rem on web. The sizes above are defaults. Preserve user text settings and zoom.

## Layout

On phones start with gutters of 20–24 dp, 8 dp between related details and 24–32 dp between sections. At 360 × 640 dp with default text, Spending should show the period, two source amounts and their inclusion basis before scrolling. Keep additional currencies in the same accessible reading flow. On a wide workspace, the review action may sit beside the chart after the primary figures.

At enlarged text, wrap the heading and period onto separate lines. A transaction can put its intact signed amount and currency on a second line beneath a wrapped merchant. Date groups and metadata keep their reading order. Let sheet content scroll above the keyboard and system bars, keep actions reachable, and allow Overview detail below the fold. Test Android at enlarged system text and the web at 200% zoom and 320 CSS px.

## Elevation & Depth

Put read summaries directly on the page. Use spacing for sections and a fine rule between similar records. Reserve raised or tinted surfaces for a decision, current selection, or an exceptional state. Use a scrim only for an overlay that owns interaction. In dark mode place the as-of date beside its figure on the base surface, keep the neutral chart track legible, and apply the same tonal hierarchy through navigation and system bars.

## Shapes

Use flat rows and restrained corners on controls and sheets. Group records with alignment and spacing. Chips and rounded selections carry an interactive state or a useful label.

## Components

- **Period control.** Show the active period beside the title. Open a sheet on phones and an anchored picker on desktop. Preserve the applied dates until an explicit Apply, show validation beside the affected fields, and return focus to the trigger on close. A one-day range can show the date once.
- **Amount row and chart.** Keep each original currency visible and show the inclusion basis beside its amount. A converted result carries its target currency, rate date or basis, source figures and missing-rate coverage. Label chart units, series and periods, offer the same information in text, and use separate currency scales or a selected-currency view. Show cross-currency shares only with a valid common basis. Use dated comparisons when supported.
- **List and detail.** Present the merchant and signed amount before compact context. Show exceptional states as text. Give detail room for source, exact time and actions. Maintain the active filters, scroll position and trigger focus when a task closes.
- **Actions and overlays.** Give each decision one reachable primary action and a clearly named cancel or dismiss control. Keep save, import commit and provider sends explicit. Explain destructive consequences and show loading, empty, error and retry states at the affected surface. Move focus into a modal and return it when the modal closes. Preserve Android Back, use at least 48 × 48 dp touch targets on Android, and keep web controls keyboard accessible with visible focus.
- **Dates.** Every editable day or month has a labeled calendar control. Use the current surface and text colors, distinguish today from the selected date, and make month and year easy to reach. Keep a date on the same calendar day across time zones. Closing the calendar preserves the field value and returns focus to the field or its button.
- **Navigation and motion.** Keep the existing desktop navigation, narrow-web drawer and Android Overview, Activity, Review and More destinations. Preserve route and sign-in handoffs. Use brief transitions to show continuity and an immediate path when reduced motion is enabled. Keep file pickers and provider-owned screens platform-led.

## Do's and Don'ts

- Lead Budget with per-currency remaining amounts. Keep the rollover or replacement warning at confirmation. Lead Recurring with the next date, merchant and amount, with a visible distinction between expected and posted activity.
- Keep wealth valuation coverage beside the subtotal. Show the latest actionable result or next step in Analysis. Keep merchant sharing and receipt text or image sharing explicit at their existing consent boundaries.
- Lead account rows with the name and connection health. Give permission denial, a disconnected bank and an unavailable balance their own plain labels.
- Preserve reporting time zone and week start, calculation and FX rules, original currencies, privacy boundaries, import preview and explicit saves. Keep confirmed and provisional records distinguishable and preserve the records behind a reconciliation decision.
- Keep the ledger free of decorative panels and motion. Omit scores, cosmetic badges and repeated explanations. Let the data and available actions establish the hierarchy.
