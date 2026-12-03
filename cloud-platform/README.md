# Cloud WhatsApp Bot Builder

A standalone product, separate from SERA AI and TAJER. It is being built as a hosted multi-tenant platform where customers can create, configure, connect, and monitor their own WhatsApp bots.

## Product direction

- No-code bot builder: business profile, welcome message, keywords, FAQs, fallback, operating hours, and human handoff.
- Official WhatsApp Business Platform (Cloud API) only.
- Hosted webhook intake, tenant-aware processing, durable queues, retries, monitoring, and per-bot usage.
- Customer dashboard for creating, testing, pausing, and managing bots.
- Subscription plans only after the core service is stable.

## Safety and platform requirements

- Use Meta's official WhatsApp Cloud API. Do not use QR-based personal-account automation, WhatsApp Web scraping, or Baileys for this hosted service.
- Respect STOP/opt-out immediately. The sender blocks opted-out contacts.
- Free-form replies are restricted to the customer-service window opened by an inbound user message. Approved templates for business-initiated messages are not implemented yet.
- Keep tenant data isolated. Never expose the Supabase service-role key, Meta app secret, or access tokens to browsers/mobile clients.
- Meta access tokens must be decrypted only in memory through a server-side KMS/token-resolver adapter. No KMS adapter or production key is configured yet.
- Verify webhook signatures and enforce rate limits, quotas, and audit logs.

## Implemented foundation

- Express webhook server with Meta GET verification and POST HMAC signature validation.
- Normalized inbound text/button/list-reply parsing.
- Private durable webhook inbox with provider message ID deduplication.
- Inbox worker with tenant routing, deterministic bot rules, START/STOP consent persistence, handoff audit events, retries, and an outbound reply queue.
- Private outbound queue and an atomic claim function with stale-lease recovery.
- Policy-aware outbound worker module using dependency injection for the token resolver and HTTP transport. It checks opt-out, active bot/connection state, and the 24-hour customer-service window before contacting Meta.
- Unit tests for the bot engine, inbox worker, and outbound policy checks.

## Not yet production-ready

- The migrations are not applied to a live Supabase database.
- No KMS/token-resolver adapter, Meta app credentials, WhatsApp Business number, or approved template workflow is configured.
- The outbound worker module is not connected to a running sender process; no WhatsApp messages have been sent by this project.
- Customer authentication/dashboard, visual bot editor, Meta embedded signup, billing, hosting, monitoring, and quotas remain to be implemented.
- CI tests do not prove connectivity to Meta or a live Supabase project.

## Database migration order

Apply only to a dedicated Supabase project after verifying it is intended for this platform:

1. `db/0001_platform_schema.sql`
2. `db/0002_supabase_auth_rls.sql`
3. `db/0003_durable_webhook_inbox.sql`
4. `db/0004_outbound_jobs.sql`
5. `db/0005_outbound_claim.sql`

The inbox and outbound queue tables are server-only. Their claim functions lease bounded batches atomically and allow stale leases to be reclaimed after five minutes. Do not expose the service-role key to client apps.

## Development

1. Use Node.js 20 or newer.
2. Copy `.env.example` to a private `.env` file.
3. Run `npm install`, `npm run check`, and `npm test`.
4. Configure a verified HTTPS webhook endpoint in Meta only after the app secret and verification token are securely configured.

Never commit `.env`, access tokens, or encryption keys.
