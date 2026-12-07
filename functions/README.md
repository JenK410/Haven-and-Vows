# Stripe checkout and portal deployment config
[vars]
# Add sensitive values with `wrangler pages secret put NAME --project-name haven-and-vows`.
# Supabase sb_secret keys are backend-only and sent in the `apikey` header.

## Sales routes

- `POST /api/service-inquiries` saves an inquiry through the server-only Supabase RPC and enforces five submissions per IP digest per hour. Optional Brevo notification bindings are `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `INQUIRY_NOTIFICATION_EMAIL`; without all three, the inquiry is still saved and no email is sent.
- `GET /api/public-pricing` returns only published service listings and the two public digital price cards. It never returns terms secrets or private customer data.
- `POST /api/admin-proposals` requires a verified Supabase session and an entry in `private.admin_users`; it creates a private proposal link. If Brevo is configured, the customer receives that link by email; otherwise the administrator can copy it from the workspace.
- `/proposal/` displays the proposal and captures the customer's agreement acceptance before creating a one-time Stripe Checkout Session. The signed Stripe webhook marks the proposal paid.
- `POST /api/admin-refunds` requires administrator authorization and creates a Stripe refund for a confirmed paid order or service proposal. Refund status is reconciled from signed Stripe `refund.updated` webhooks.
- `POST /api/create-checkout` remains the Complete portal license checkout. The product must be intentionally published, terms must have a URL and version, and the signed Stripe webhook activates the license.

Required encrypted Cloudflare Pages bindings for these routes: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET`. Optional bindings: `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `INQUIRY_NOTIFICATION_EMAIL`, and `INQUIRY_RATE_SALT`. Never place secret values in this file, the browser, or Git.
