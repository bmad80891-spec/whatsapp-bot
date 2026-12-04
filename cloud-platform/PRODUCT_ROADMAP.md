# Product roadmap

## Phase 1 — Safe webhook and bot foundation (current)
- Official WhatsApp Cloud API webhook verification and signature validation.
- Tenant-oriented schema, Supabase Auth ownership policies, and durable private inbox migration.
- Verified inbound webhook messages are normalized and stored idempotently using the Supabase service-role client.
- Deterministic keyword/FAQ/fallback rule matcher and opt-out command recognition.
- Automated CI syntax and unit tests.

## Phase 2 — Customer dashboard
- Supabase Auth sign-up/sign-in and profile.
- Create/edit/pause bots and manage rules.
- Browser-based visual flow editor.
- Per-tenant usage and audit history.

## Phase 3 — Official WhatsApp onboarding
- Meta developer app, business verification and permissions review.
- Official embedded signup / phone-number onboarding.
- Encrypted token storage backed by KMS.
- Webhook tenant routing by verified phone_number_id.

## Phase 4 — Hosted runtime
- Inbox worker that claims durable rows, performs tenant-aware rule execution, persists START/STOP consent, retries failures, and records handoff requests.
- Private outbound reply queue with idempotency; no delivery adapter is connected yet.
- Policy checks for opt-in, opt-out, approved templates, rate limits and quotas.
- Monitoring, alerting, backups and incident response.

## Phase 5 — Commercial release
- Subscription billing and usage metering.
- Terms, privacy notice, deletion/export tools and support.
- Load, security and recovery tests before public launch.

## Not yet available
No production host, database URL, Meta app credentials, verified business, WhatsApp number, queue, billing provider or domain is configured. A green CI run is not a deployment or proof of live WhatsApp connectivity.
