# Cloud WhatsApp Bot Builder

A separate product from SERA AI and TAJER. This branch starts the foundation for a hosted multi-tenant platform where a customer can create, configure, connect, and monitor their own WhatsApp bot.

## Product direction

- Visual/no-code bot builder: welcome message, business profile, keyword and FAQ rules, handoff-to-human behavior, operating hours, and approved AI reply settings.
- Official WhatsApp Business Platform (Cloud API) connection only.
- Hosted runtime: webhook intake, tenant-aware routing, queue-backed message processing, health monitoring, retries, and per-bot logs.
- Account dashboard: create bot, connect a WhatsApp Business number, test, pause/resume, and view usage.
- Plans and quotas only after a stable MVP.

## Safety and platform requirements

- Use Meta's official WhatsApp Cloud API and embedded signup/onboarding where available. Do not use QR-based personal-account automation, Baileys, WhatsApp Web scraping, or TLS verification bypasses for this hosted product.
- Only message people who have provided the required opt-in. Respect opt-outs immediately.
- Use approved templates for business-initiated messages outside the customer-service window and follow Meta's current messaging rules.
- Keep each tenant's bots, credentials, contacts, and logs isolated.
- Never expose Meta access tokens or app secrets to the browser or mobile app. Store credentials encrypted at rest using a managed secret/KMS key.
- Verify webhook signatures and enforce rate limits, quotas, and audit logs.

## Current implementation status

This is an engineering foundation, not a deployed service:
- Added an official Cloud API webhook server scaffold with Meta signature verification.
- Added inbound text/button/list-reply parsing and deterministic reply/handoff/consent planning with tests.
- Verified inbound messages are now normalized and written to the private Supabase inbox before the webhook is acknowledged; duplicate provider message IDs are ignored safely. If the database is not configured or a write fails, the webhook returns 503 so the provider can retry.
- A worker that claims inbox rows, tenant-aware bot-rule execution, opt-out persistence, and outbound delivery are not enabled.
- Added environment variable examples and a safe configuration guide.
- Added Supabase Auth ownership policies and a private durable webhook inbox migration with provider-message deduplication and an atomic worker-claim function.
- The durable inbox migration is database scaffolding only: the webhook handler does not yet write to it, and no worker or outbound sender is connected.
- No production database, queue worker, customer login, visual editor, Meta app review, domain, hosting, or live WhatsApp number has been connected yet.

## Database migrations

Apply these files in order to a dedicated Supabase project after confirming the project is intended for this platform:

1. `db/0001_platform_schema.sql`
2. `db/0002_supabase_auth_rls.sql`
3. `db/0003_durable_webhook_inbox.sql`
4. `db/0004_outbound_jobs.sql`

The inbox table is server-only and has no client RLS policies. The webhook uses the server-only Supabase service-role key to insert normalized messages. Its `claim_webhook_inbox` function leases up to 100 queued/retryable rows atomically; a processing lease can be reclaimed after five minutes. Run `npm run start:worker` as a separate service to claim inbox rows, resolve the active bot, apply keyword/FAQ/fallback rules, persist START/STOP consent, and enqueue safe reply jobs. STOP is persisted even if a bot is paused. Handoff requests are recorded in the audit log. The worker uses bounded retry delays and never logs message contents or sender IDs. The outbound queue is not connected to a sender: no messages are sent to WhatsApp yet. Do not expose the service-role key to browsers or mobile clients. The migrations have not been applied to a live database or validated against a deployed Supabase project.

## Local development

1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env` and set the Meta webhook values.
3. Run `npm install`, then `npm start`.
4. Expose the local server through a trusted HTTPS development tunnel and register the webhook URL in the Meta developer dashboard.

Do not commit `.env` or any access token.
