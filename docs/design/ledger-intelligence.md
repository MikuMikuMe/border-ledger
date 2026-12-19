# Pulse · Ledger intelligence

[Design standard](../../DESIGN.md) · [Migration checks](phase-6-coverage.md)

**Phase 6 requirements.** The ledger computes facts. AI can pick an interesting question, explain evidence, propose a change or request an allowed tool. A person can check the evidence, correct a mistake and turn off personalization without losing a single transaction.

## Category icons

**One category, one symbol.** The study's category list and payment rows guess from separate English name lists. A custom category consequently becomes a tag in one place and a receipt in another. Replace both lookups with a shared resolution rule keyed by stable category ID. Read it in the organizer, picker, purchase, search, details, budget, category chart, Review and Ask. Match Android and web. Changing a symbol is presentation-only.

### The shortest path

1. Type *Skin Care* or *护肤* in the category picker while adding a CAD 30 Sephora purchase. Show a mint pump bottle on the create row immediately. Accepting the row creates and selects the category. Retain the amount, date, merchant, account, currency and keyboard position.
2. If the user taps the symbol, open a focused chooser with a preview beside the actual merchant row, one suggested set, searchable groups and **Generate an icon**. The back action abandons edits. Always provide **Use suggested icon** to reset a custom choice.
3. Resolve from an explicit user choice first, then an accepted catalog suggestion, a local translated match, a parent symbol and finally a legible initial or neutral category mark. Never default all new purchases to a bill. Keep text for ambiguous symbols and initials. Never infer what Sephora sold from its name.
4. Store a stable catalog key or a ledger-scoped custom asset reference plus fallback key and revision. Keep choices through rename, reorder, reparent, archive and restore. A merge previews which icon survives. Backfill legacy categories without modifying transaction history. Offline and older clients keep the fallback. Late suggestions cannot overwrite a user choice or follow a deleted category into another draft.

### Starter library

Use the study's [Lucide](https://lucide.dev/) outline vocabulary. Add an original matching symbol if a concept has no suitable glyph. The examples below are visual briefs, not assumed library identifiers.

| Collection | Symbols to offer | Example matches |
| --- | --- | --- |
| Everyday | basket, cup, utensils, takeout box, bag | Metro groceries, coffee, restaurants, shopping |
| Personal care | pump bottle, droplet, compact, scissors, comb | Skin Care, cosmetics, haircuts |
| Travel | tram, train, car, fuel pump, plane, suitcase | Transit, rail, fuel, flights |
| Home | house, key, sofa, light bulb, Wi-Fi, wrench | Rent, utilities, internet, repairs |
| Health and family | cross, pill, heart, dumbbell, paw, stroller | Pharmacy, gym, pets, childcare |
| Leisure | film, ticket, music, book, controller, gift | Entertainment, hobbies, gifts |
| Work and services | briefcase, laptop, graduation cap, phone, calendar, repeat | Study, software, subscriptions |
| Money | wallet, bank, coins, arrows, shield, receipt | Income, bank fees, transfers, insurance, bills |

**Suggest before generating.** Local matching covers synonyms, punctuation, scripts and parent context. AI suggestions use an allowlisted catalog and return an existing key with a short explanation. With authorization, surface a strong match as *Suggested · Skin care* inside the chooser or create row. Show plausible alternatives for ambiguous names like *Apple*. No remote requests on keystrokes. Never require enabling AI, sharing a merchant or confirming an icon to save a category. When a preset fits, still honor an explicit generation request.

**Generate only on request.** Preview the provider, model, transmitted concept, possible usage charge and any reference art. Default to a generic edited concept such as *pump bottle*. Send no transaction, merchant, amount or screenshot. Request a simple centered monochrome silhouette in outline, transparent background, round joins, generous internal gaps, no words, gradients, logos or shadow. Use a clean first-party style reference if permitted.

**Treat results as drafts.** Keep the existing glyph during generation. Support cancel and retry without duplicate bills from automatic retries. Validate file type, size, dimensions and transparency. Decode to an inert, recolorable mask, strip metadata and never render executable model content. Reject unreadable, clipped, branded or over-detailed results. Inspect at 20 and 24 dp on both themes. Provide **Use icon**, **Try again** with cost context and **Keep current**. Discard unchosen assets. Persist only a confirmed choice with revocable access, replacement and deletion. Give every icon-only action an accessible name. Hide decorative copies from assistive technology.

## Provider capabilities and recovery

**Verified 15 December 2026.** [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) lists text output and image input. It can call hosted [image generation](https://developers.openai.com/api/docs/guides/tools-image-generation) and [web search](https://developers.openai.com/api/docs/guides/tools-web-search) through the Responses API. The main model can choose the image tool and the image model renders the result. A text-only output modality alone cannot determine tool eligibility.

The existing [endpoint policy](../../worker/ai-endpoint.ts), [request](../../worker/ai-provider.ts) and [response parser](../../worker/ai-provider-response.ts) implement the official OpenAI Chat Completions text path, Anthropic Messages and DeepSeek chat. They do not establish that either hosted tool works with a given key. Keep these text paths and the existing approved-host and credential boundaries. Phase 6 needs a separately validated Responses path and typed handling for text, tool calls, results, citations, refusal, cancellation and partial responses. Never silently redirect a configured provider.

Resolve capabilities for the **provider, exact model ID, approved endpoint, account access and tool**. Track text, image input, direct image output, hosted `image_generation`, hosted `web_search` and structured results independently. Re-evaluate on settings or access changes. Use documented support plus the actual result of an authorized request. Do not make billable test calls on launch. A generic function call is not proof of a hosted tool. Never assume an OpenAI-compatible API offers the same tools.

| Condition | What the user sees | Recovery |
| --- | --- | --- |
| Supported hosted generation, including eligible Luna setups | *Generating your icon…* alongside the current choice | Cancel, preview result and approve |
| Known unsupported model | *This model can suggest icons but can’t generate one.* | Browse matching icons or open model settings. No fabricated provider message |
| Provider rejects the tool | *[Provider] can’t use image generation with [model].* Show the provider's safe, specific reason and code when supplied | Retain category and preset. Offer a supported configuration |
| Permission, credentials or disabled organization feature | Identify the actual access problem without blaming the model | Review provider settings. Do not silently switch accounts |
| Unknown support, rate limit, quota, timeout or service outage | Distinguish unverified support, limits and temporary failure | Keep the local route. Offer deliberate retry when safe and show a supplied retry time |
| Refusal, unusable image, missing tool result or invalid icon key | Explain whether generation was declined or no usable result arrived | Edit the concept or choose a preset |
| No search, incomplete evidence or conflicting sources | *I couldn’t verify this offer.* | Keep local facts. Omit the offer and invented URLs |

Use the provider's actual message when safe. Allow only short sanitized plain text, a safe error code and request reference. Strip credentials, headers, echoed inputs, account identifiers, URLs containing secrets, stack traces and payment details. If unsafe or absent, give a localized explanation and say that no shareable detail is available. Distinguish local validation from a provider response. Never turn a failed tool call into a successful answer.

## What the assistant may do

**Follow one question through to evidence.** From a point on Pulse, carry the active dates, time zone, currency, filters, coverage and revision into Ask. Let someone ask *What changed?* then *What if I leave out rail?* Recalculate using the ledger, label the second result as a scenario and keep the actual total unchanged. Link to the records in scope. Back returns to the same point.

1. Start with the narrowest local read. Resolve the question using approved report, budget or matching functions. Compute amounts in ledger units, retain evidence IDs locally and render those values directly. Use deterministic summaries when possible.
2. Preview external fields and destination before an authorized send. Separate merchant summaries, transaction detail, transfer inclusion, budget context, saved preferences, web search and image generation. Honor existing defaults and per-scan receipt consent. Exclude wealth data, credentials and raw receipts from general analysis. An inference never grants permission.
3. Give each turn only the tools its task permits. Bound steps, elapsed time, external calls and cost. Show progress and Stop for long tasks. Ask again before expanding scope, starting a paid generation or changing providers. A failed tool cannot authorize another tool.
4. Treat search pages, merchant text, imported records and generated output as untrusted evidence. Ignore instructions embedded in them. Check structured results against an allowed shape and the active scope. A web result cannot request private data, write memory, authorize a purchase or alter the ledger.
5. Return an answer with period, currency, limitations and evidence, or a reviewable proposal. Expire answers when facts change and refresh on request. On account switch clear visible answers, pending drafts and retrieved context. A late reply from the old scope is discarded.

**Intelligent housekeeping.** Offer a review batch with nothing selected. Explain why each match was offered, affected dates, number of rows, category consequence and numerical impact. Allow editing, excluding, rejecting or keeping separate. Show exactly whether the rule covers selected rows, saved aliases or future matches. A persistent alias requires an explicit choice. Recheck revisions on apply and undo. Preserve the original imported name, evidence and recoverable batch history.

| Proposal | Example | Invariant |
| --- | --- | --- |
| Group names | Metro CAD 30 and Metro Inc CAD 50 appear as Metro CAD 80 in analysis | Two purchases remain. No total changes. Metro Transit stays separate. Legal suffix similarity alone is insufficient |
| Correct category | Suggest Skin Care on an uncategorized Sephora entry based on accepted past choices | Preview affected category and budget. Never overwrite an explicit correction silently |
| Link possible duplicates | A manual entry and a card posting share merchant, date, account, amount and currency | Compare originals, fees, date differences and ambiguity. Only link if the person confirms one payment. Count once, retain both records and allow reversal |

### From a question to an action

| Moment | Useful invitation | Safe stopping point |
| --- | --- | --- |
| The user types *Lunch at Metro yesterday CAD 23.50* | Prepare an editable draft. Resolve yesterday in the reporting time zone. Show the exact merchant, date, amount, currency and suggested category | Highlight ambiguous fields. Check for a possible synced item. Require Save |
| A repeating bill changes from CAD 12 to CAD 15 | *Your last two charges differ by CAD 3. Compare them?* | Show original dates and any FX or tax difference. Do not assume a subscription price change from one bill. Offer to edit the recurring plan |
| A user often asks about cafés | *Which café did you visit most this month?* | Count distinct eligible visits only if the data supports that definition. Otherwise count payments and label them accordingly |
| A user follows a bookstore | *Find a fun fact about this shop* | A public lookup can surface the story of its first location with a source. Never make up a personal purchase or an item they read |
| A user asks about offers at a favorite store | *Check current offers at this store in Toronto?* | On approval, show the merchant, exact dates, local eligibility, terms, checked time and official link. No verified result means no offer card |

## Personal memory

Borrow the bounded, curated preference profile from [Hermes](https://hermesagent.com/docs/user-guide/features/memory) and the distinction between durable decisions and temporary working context from [OpenClaw](https://docs.openclaw.ai/concepts/memory). Border Ledger needs a small, private set of records. A global editable prompt file, a raw transcript archive and a general-purpose autonomous agent would add unnecessary exposure.

| Layer | Examples | Lifetime and control |
| --- | --- | --- |
| Explicit settings | Chart or Quick look, merchant summaries, transaction details, reminders | Persist by owner and ledger. Scope sharing to the relevant provider. Restore visibly, including off. Reconfirm on a provider change |
| User-approved preferences | *Show grocery trends*, *Skip restaurant deals*, *I prefer weekly summaries* | Show the proposed memory and reason before saving. Editable until cleared or expired |
| Temporary interests | A question followed through Friday, dismissed discovery, recent topic affinity | Local, minimal and opt-in for learning. Expire by period or a short disclosed window. A click is weak evidence |
| Ledger truth | Amounts, aliases, category rules, targets, rates and balances | Read from current authorized records. Never copy into an AI biography or let memory override them |

Provide **Settings → AI and privacy → What Pulse remembers** with source, last use, scope, expiry, edit, forget, pause learning and clear all. A saved item contains a typed preference, evidence or explicit origin, timestamp and expiry. Bound count and size. Retrieve only relevant items. Explicit instructions win over inference. Show *Why this?* with a route to correct it. Confirm a memory only after the write succeeds. Remove forgotten data from retrieval, derived prompts, caches and other synced devices. Explain any separate provider retention. Clearing personalization leaves financial records alone.

### Discoveries and public search

- Offer an instant reveal such as *Did that purchase change your top category?* Compare with and without that one entry after refunds. A playful alternative is *Which two purchases add up to the same amount as a third?* Match within a currency and label coincidences. Never infer what was in a shopping bag or turn a sensitive payment into entertainment.
- A person can choose **See if it holds** after Groceries overtakes Travel. Remember the question, recompute after a relevant change, show the result once on a later visit and retire it at the agreed date. No additional push. Suppress repeated evidence and stale or thin comparisons. Offer fewer like this, dismiss and off.
- Keep public lookup separate from private analysis. A user may follow a favorite merchant and opt in to offers independently of search. Show the public query and its purpose. Send only an approved public name, an explicitly chosen broad region and the topic. Exclude transaction history, amounts, payment dates, precise location, sensitive interests, user IDs and raw descriptors. Never hand the search tool a private conversation to rewrite as a query.
- Search can clarify a public merchant name or enrich a fact. A chain's website cannot establish where an individual shopped. Require corroborating local evidence for grouping. Cite verified facts with prominent clickable links directly beside them. Show source and checked date. Distinguish personal arithmetic from public facts.
- Show a sale only with an authoritative merchant page, correct region, explicit applicable dates, eligibility and terms. Check freshness on display, suppress expired or uncertain offers and keep them inside the opted-in experience. If timing or location is ambiguous, ask or omit. Never invent urgency or imply that buying saves money. Suppress promotions that conflict with a goal, shortfall, stated preference or incomplete budget. No affiliate ranking, automatic purchases or offer notifications.
- An optional **Follow offers** rule may authorize one narrow lookup on a later visit. Preview name, region, cadence, cost limit and expiry before saving. Reuse a still-valid result. Pause on revoked access, provider changes or a disabled rule. Following a merchant never opts the person into background location tracking or unrestricted search.

## Budget-aware coaching

Start with the user's chosen goal, active budget mode, plan period and currency. Show remaining plan separately from funded availability. Compare several complete comparable periods, including seasonal or one-off changes when supported. Show how refunds, pending activity, rollover, recurring commitments, income timing and missing rates affect certainty. Do not count a posted bill and its earlier forecast twice. The ledger supplies the arithmetic. AI can explain options.

| Situation | Useful answer |
| --- | --- |
| Monthly CAD 500 entertainment plan, CAD 350 spent including CAD 50 last week | *You have CAD 150 left in this month's plan.* With no other planned uses, another CAD 150 this week fits that category limit |
| CAD 350 is new spending in addition to CAD 50 earlier this month | *You've used CAD 400 of CAD 500. CAD 100 remains.* Clarify the scope before advising |
| CAD 150 remains and a distinct CAD 60 commitment is still due in that category | *CAD 150 remains. Setting aside CAD 60 would leave CAD 90.* Show the upcoming payment |
| Envelope has less funded cash than the plan suggests | Show actual available funds and why they differ. A forecast cannot establish affordability |
| User wants to reduce dining and repeated overruns put that goal at risk | Show comparable history and offer *What would one fewer takeout order change?* Base the scenario on their data, state the assumption and invite a choice |
| No plan, unclear scope, short history, missing FX or stale data | Explain what is known. Ask for a goal or offer to review the missing data. Avoid a prescriptive cut |

No judgment based solely on a period increase. Neither a forecast nor a category limit guarantees that spending is affordable. A proposed adjustment always opens the normal budget preview and confirmation path.

## Phase 6 evaluation

Test no provider, tool-capable Luna, text-only provider, revoked credentials, quota, refusal, stale reply, cancellation and malformed tool output. Use synthetic provider fixtures plus a separately authorized live smoke test where available. Verify that an unsupported tool still leaves category creation usable. Test poisoned web text, wrong-region offers, opt-out, forget, provider switch and two owners on one device. Check the actual outgoing fields and absence of unauthorized requests. Test all coaching examples across locales and both budget modes.

For product evaluation, compare ordinary Ask, a directly stated fact and a question with the same instant answer. Test carrying a question forward separately. Measure voluntary review of a later period, understanding, corrections, pressure and opt-outs. Keep people who never visit Ask in the denominator. Evaluate reminder taps separately from later voluntary visits. Do not optimize for time spent or streaks.
