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
- The webhook still acknowledges verified events only; persistent queueing, database-backed tenant/rule lookup, and outbound delivery are not enabled.
- Added environment variable examples and a safe configuration guide.
- No production database, queue, customer login, visual editor, Meta app review, domain, hosting, or live WhatsApp number has been connected yet.

## Local development

1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env` and set the Meta webhook values.
3. Run `npm install`, then `npm start`.
4. Expose the local server through a trusted HTTPS development tunnel and register the webhook URL in the Meta developer dashboard.

Do not commit `.env` or any access token.
