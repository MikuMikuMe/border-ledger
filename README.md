# Border Ledger

Border Ledger helps people who spend across currencies track purchases, budgets, recurring bills, and investments in one ledger on web and Android.

Registration is closed. [Public welcome page](https://pf.lofuyu.com) · [Source terms](LICENSE)

[Product tour](#product-tour) · [Features](#features) · [Architecture](#architecture) · [Local development](#local-development-and-validation) · [Deployment](#deployment-and-releases)

## Product tour

Invented data. Select a screenshot to enlarge it.

### Check what counts toward spending

*Web Overview shows CAD 20.00 confirmed for Oct 1–20, from CAD 10.00 and CNY 50.00.*

[![Web Overview for October 1–20 showing converted spending of CAD 20.00, separate CAD and CNY source amounts, and an unchecked Include provisional alerts box.](docs/screenshots/web-overview.png)](docs/screenshots/web-overview.png)

Overview totals confirmed expenses and fees, subtracts refunds, and excludes transfers. Include provisional alerts for an early estimate. When you choose a reporting currency, Overview converts spending with dated rates and keeps the original amounts visible.

### Enter a purchase by hand

On Android, open **Activity** and choose **Add**. Enter an amount, currency, date, account, and category, or scan a receipt for suggestions. Check the suggested fields and edit them before saving. [Receipt OCR providers](docs/receipt-ocr-provider.md)

*This unsaved Cafe expense is for CAD 10.00 on October 17.*

<a href="docs/screenshots/android-manual-entry.png"><img src="docs/screenshots/android-manual-entry.png" width="360" alt="Android Add transaction form with Cafe, CAD 10.00, October 17, 2026, and the Food category selected."></a>

### Review imported activity

Preview a statement CSV before confirming the import. Review uncertain records and check possible duplicates against entries you already made. Search and filter transactions in **Activity**.

*This separate Activity example shows a confirmed Cafe purchase synced through Plaid.*

<a href="docs/screenshots/android-activity.png"><img src="docs/screenshots/android-activity.png" width="360" alt="Android Activity list showing a Cafe purchase of CAD 10.00 in Food on October 17, 2026."></a>

## Features

- **Categories and budgets.** Organize spending into categories and subcategories, set targets, allocate funds, and track actual spending and rollover. [Budget workflow examples](docs/qa/actual-budget/README.md)
- **Connected accounts.** Choose which supported accounts to sync through Plaid or Lunch Flow. Use statements for other accounts. [Lunch Flow setup](docs/lunchflow.md)
- **Recurring payments.** Plan payments manually or use provider estimates. Link an upcoming occurrence to its confirmed transaction once it posts.
- **Wealth.** Track assets, debts, CAD/USD brokerage cash, and long-only Canadian and US stocks and ETFs. Record trades, dividends, fees, and splits, then view holdings, cash flow, and Modified Dietz returns. Use manual entry or CSV import and export. Fetch dated quotes with an optional Alpha Vantage key. [Wealth guide](docs/features/wealth.md) · [Verification evidence](docs/qa/wealth/README.md)
- **Spending analysis.** Review a request before sending it to your configured AI provider. Transaction detail sharing starts off, and wealth data stays in the ledger.
- **Android.** Use Overview, Activity, and Review to keep up with spending. More contains accounts, budgets, Wealth, import and export, and notification capture settings. [Android runtime guide](mobile/README.md)

## Architecture

![Web and Android clients with local receipt OCR call the Ledger Worker. The Worker connects to D1, sync queues and financial providers, with separate paths for spending analysis and confirmed receipt uploads.](docs/architecture/overview.svg)

[Open the editable diagram](docs/architecture/overview.html) · [Diagram sources and design notes](docs/architecture/README.md)

| Component | Responsibility |
| --- | --- |
| Web | React, TypeScript and Vite in `src/`. The Worker serves static assets for the public landing page, Access-protected workspace, and mobile authorization page. |
| Android | React Native runs the interface from `mobile/`. Kotlin bridge modules in `android/` handle sessions, repositories, capture and files. `shared/core/` holds reusable domain contracts. |
| Ledger Worker | The API in `worker/` handles authentication, ledger isolation, scoped mobile authorization, and financial operations. The Worker calculates budgets, recurring plans, wealth, and spending reports. |
| D1 | Ledger records, sessions, review state, plans, budgets, investments, import state, and encrypted provider credentials. Schema changes live in `worker/migrations/`. |
| Sync queues | Scheduled Plaid and Lunch Flow sync, retries, and dead-letter handling. Connection revisions and sync generations protect against stale writes. |
| External providers | Plaid/Lunch Flow supply supported financial data; Frankfurter supplies dated FX; optional Alpha Vantage supplies dated security quotes. Imports and manual observations cover unsupported or unavailable data. |
| Spending analysis | The Worker calls official OpenAI, Anthropic or DeepSeek endpoints directly with the user's analysis key. |
| Receipt OCR | Web and Android can scan locally. After confirmation for each image upload, the Worker sends the receipt to the application's configured Microsoft Document Intelligence resource, or to OpenAI or Anthropic with the user's separate OCR key. |

[`wrangler.jsonc`](wrangler.jsonc) defines the main Worker, static assets, D1, and queue bindings. The separate AI-egress implementation lives in `ai-egress/` and `wrangler.ai-egress.jsonc`.

### Identity and data boundaries

- Browser requests use a verified Cloudflare Access identity. The Worker keeps the ledger API key server-side.
- Android uses Access approval with PKCE and scoped access and refresh sessions. Wealth requires `wealth:read` and `wealth:write`. Changing preferences requires `preferences:write`.
- The Worker binds reads and writes to the authorized user and ledger and keeps provider credentials encrypted server-side. AI and market-data credentials use separate encryption keys.

See the [closed-registration runbook](docs/closed-registration-auth-runbook.md), [hosted-user rollout](docs/hosted-users-rollout.md) and [native bridge contracts](mobile/src/native/specs/README.md).

## Local development and validation

```bash
npm ci
npm run dev
```

The Vite command starts the web development server. Backend routes require a separately configured local Worker and migrated local D1 database; use the default Wrangler environment for local resources. Do not point development at production bindings.

```bash
npm run typecheck
npm test
npm run build
```

Keep SDK, emulator, Java, and Gradle paths in local configuration. Keep `android/local.properties`, signing material, and credentials out of version control. [Android setup](mobile/README.md) · [React Native validation](docs/react-native-validation.md)

### Imports

Statement imports require `Date`, `Description` and `Amount`; `Currency` and `Category` are optional. Currency defaults to CAD, dates use `YYYY-MM-DD`, and amounts are decimal major units. Preview rows before confirming.

Investment activity and valuations use a separate, documented multi-record CSV format. Download the template from Wealth and follow the [Wealth CSV guide](docs/features/wealth.md). Preview validates rows and duplicate identities before atomic confirmation; retries must not duplicate positions or cash.

### Provider configuration and limitations

Plaid uses **production** in the default Wrangler configuration. Linking requires credentials and a valid HTTPS webhook. The Worker verifies selected account IDs, encrypts access tokens, and advances sync cursors after successful writes. Disconnecting revokes the Plaid Item and deletes its credentials while keeping historical transactions.

CMB uses statement imports. Bank of China and WeChat workflows rely on statements or supported Android capture. [Lunch Flow setup](docs/lunchflow.md)

Wealth supports long-only Canadian and US stocks and ETFs. It shows dated net-worth observations and marks missing history, prices, basis, or FX. Alpha Vantage supplies dated end-of-day quotes. Lookup and refresh share the free allowance, and provider failures keep the last dated observation. [Provider limits](https://www.alphavantage.co/support/) · [Quote documentation](https://www.alphavantage.co/documentation/)

## Deployment and releases

The `border-ledger` Worker uses Wrangler's `production` environment and the existing D1 database and queues. The raw Worker hostname redirects browser routes to the custom origin and returns `404` for API requests. [Production origin](https://pf.lofuyu.com)

The public welcome page stays outside Access. Protect the workspace, mobile authorization and financial/authentication APIs. Plaid's webhook is the intended public bypass; signature verification and edge rate limiting remain required.

The main-only Worker workflow validates credentials, applies versioned production migrations, deploys the existing Worker, and checks health, Access, and Android App Links. The Android workflow runs native checks, signs builds, and publishes releases when app files are unreleased since the last published Android release on `main`. [Worker deployment](.github/workflows/deploy.yml) · [Android releases](.github/workflows/android-release.yml)

For Worker updates, apply migrations in sequence and retain the `global_fetch_strictly_public` compatibility flag. [Wealth rollout instructions](docs/features/wealth.md)

Configure secrets in Cloudflare and GitHub Actions. AI credential storage uses `AI_CREDENTIAL_ENCRYPTION_KEY`. Keep stable backups of the encryption keys so the Worker can continue decrypting existing credentials. [Quote credentials](docs/features/wealth.md) · [Receipt OCR deployment](docs/receipt-ocr-provider.md)
