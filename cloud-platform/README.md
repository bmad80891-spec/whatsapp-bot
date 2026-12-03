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
- Access tokens are encrypted/decrypted through AWS KMS with a fixed encryption context. The runtime uses the AWS default credential chain; use a narrowly scoped IAM role that permits only the configured KMS key.
- If Meta accepts a send but the database cannot record the provider message ID, the job is quarantined as `unknown`; stale sending leases are also quarantined and never automatically resent. This avoids duplicate sends at the cost of manual reconciliation.
- Verify webhook signatures and enforce rate limits, quotas, and audit logs.

## Implemented foundation

- Express webhook server with Meta GET verification and POST HMAC signature validation.
- Normalized inbound text/button/list-reply parsing.
- Private durable webhook inbox with provider message ID deduplication.
- Inbox worker with tenant routing, deterministic bot rules, START/STOP consent persistence, handoff audit events, retries, and an outbound reply queue.
- Private outbound queue and atomic claim function with bounded leases.
- Policy-aware outbound worker that checks opt-out, active bot/connection state, and the 24-hour customer-service window before sending.
- AWS KMS token adapter for encryption and decryption, plus a standalone outbound worker runner.
- Mobile-friendly bilingual Arabic/English dashboard at `/dashboard`, with email magic-link sign-in, bot creation/listing/pausing, reply-rule management, and a Meta Embedded Signup v4 launch flow.
- Server-side Meta authorization-code exchange, shared WABA/phone asset verification, phone registration with a customer-selected six-digit two-step-verification PIN, WABA webhook subscription, and KMS encryption before token persistence. The PIN and plaintext access token are never stored or logged.
- Authenticated dashboard API for profile provisioning, listing/creating/updating/pausing bots, and creating/updating/deleting keyword, FAQ, fallback, welcome, and handoff rules. It uses the caller's Supabase JWT and RLS rather than the service-role key.
- Public dashboard config endpoint exposes only the Supabase URL and anon/publishable key; a basic per-IP API rate limiter is included.
- Helmet content security policy and a lightweight per-process API rate limit (120 requests/minute/IP); use a shared limiter store before scaling to multiple server instances.
- Unit tests cover bot rules, inbox processing, outbound policy gates, uncertain delivery handling, KMS bytea/key-version behavior, and dashboard input validation.

## Not yet production-ready

- Migrations are not applied to a live Supabase database.
- No AWS KMS key, IAM role, Meta app credentials, WhatsApp Business number, or verified webhook is configured.
- The outbound worker has not been run against live Meta credentials; no WhatsApp messages have been sent by this project.
- Meta app review/approval, verified business status, live Embedded Signup configuration, production hosting, shared rate-limit storage, monitoring, and quotas remain. The embedded flow is implemented in code but cannot complete until the Meta app and AWS/Supabase environment are configured. The dashboard requires `SUPABASE_URL` and `SUPABASE_ANON_KEY`; Supabase Auth must allow the deployed dashboard URL as a redirect URL.
- CI tests do not prove connectivity to Meta, AWS KMS, or a live Supabase project.

## Database migration order

Apply only to a dedicated Supabase project after verifying it is intended for this platform:

1. `db/0001_platform_schema.sql`
2. `db/0002_supabase_auth_rls.sql`
3. `db/0003_durable_webhook_inbox.sql`
4. `db/0004_outbound_jobs.sql`
5. `db/0005_outbound_claim.sql`
6. `db/0006_outbound_uncertain_state.sql`

Inbox and outbound queue tables are server-only. Their claim functions lease bounded batches atomically. Outbound jobs with uncertain provider acceptance are not retried automatically. Do not expose the service-role key to client apps.

## Development

1. Use Node.js 20 or newer.
2. Copy `.env.example` to a private `.env` file.
3. Configure AWS credentials through a server IAM role or the AWS default credential chain; grant only KMS Encrypt/Decrypt on the dedicated token key.
4. Run `npm install`, `npm run check`, and `npm test`.
5. Run `npm start` for the webhook service, `npm run start:worker` for inbox processing, and `npm run start:outbound-worker` for the KMS-backed sender.
6. Configure a verified HTTPS webhook endpoint in Meta only after the app secret and verification token are securely configured.

Open `/dashboard` for the mobile-friendly Arabic/English dashboard. For Meta Embedded Signup v4, configure `META_APP_ID`, `META_EMBEDDED_SIGNUP_CONFIG_ID`, `META_APP_SECRET`, and `META_GRAPH_API_VERSION` on the server. Create a Facebook Login for Business configuration using the WhatsApp Embedded Signup v4 flow, enable the required WhatsApp Cloud API products and permissions, and configure the deployed HTTPS domain in the Meta app. The browser receives only the public app/config IDs; authorization-code exchange and all Graph API calls stay server-side. After Meta returns the WABA and phone-number IDs, the customer enters a six-digit two-step-verification PIN. The server sends it to Meta for phone registration, subscribes the app to the WABA, encrypts the returned access token with AWS KMS, and stores only ciphertext. The PIN is not persisted. Asset exchange and phone registration are separate so customers can retry a failed registration without repeating Embedded Signup; the encrypted connection remains in `pending` until registration succeeds. Meta App Review and Advanced Access are required before production onboarding; verify the currently required permissions and configuration in Meta for the app type. Configure `SUPABASE_URL` and `SUPABASE_ANON_KEY` for login; email magic links require the Supabase Auth email provider and a matching redirect URL. Dashboard API endpoints are mounted under `/api`. Send the Supabase user access token as `Authorization: Bearer <access-token>`. Available endpoints: `POST /api/meta/exchange` (authenticated asset exchange and encrypted pending connection), `POST /api/meta/register` (customer PIN registration and WABA subscription), `GET /api/me`, `GET/POST /api/bots`, `PATCH /api/bots/:botId`, `POST /api/bots/:botId/pause`, `GET/POST /api/bots/:botId/rules`, and `PATCH/DELETE /api/rules/:ruleId`. The API requires a verified Supabase email and a configured `SUPABASE_ANON_KEY`; row-level security determines which records the user can access.

Required outbound worker settings include `AWS_REGION`, `META_TOKEN_KMS_KEY_ID`, `META_TOKEN_KMS_KEY_VERSION`, and `META_GRAPH_API_VERSION`. The connection-onboarding flow must call `encryptAccessToken` and store both returned fields before a connection can send.

Never commit `.env`, access tokens, or encryption keys.
