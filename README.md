# Haven & Vows website and portal

The Cloudflare Pages site is in `public/`. Its separate client portal entry is `/portal`; it supports Supabase account access and wedding-project setup once the Supabase project is configured. One-time portal purchase uses Stripe-hosted Checkout through Cloudflare Pages Functions in `functions/api/`.

## Local preview

Use `Start Website.cmd` or `npm start` for the static website at `http://localhost:4173/`. For Pages Functions, use `npm run pages:dev` after setting local Wrangler variables; it bundles the Supabase browser client locally before preview. See `public/DEPLOY.md`.

## Deployment and checkout

Deploy with Wrangler so Cloudflare bundles `functions/api/`; a static Direct Upload ZIP alone does not deploy these functions. Follow `public/DEPLOY.md` for Supabase/Stripe configuration and webhook setup. Checkout remains gated until migrations are applied, the offer has approved terms and is published, and encrypted production secrets and webhook are configured.

### Automatic production deploys

`.github/workflows/deploy.yml` deploys the `public/` site and Pages Functions to the existing `haven-and-vows` Cloudflare Pages project whenever a change is pushed to `main`. The workflow runs tests and builds before deployment. A successful production run is recorded for commit `e1cef50`; the apex domain returned HTTP 200 over HTTPS during the latest launch check. Cloudflare continues serving the last successful production deployment between updates.

## Current status

The portal includes account creation/sign-in/recovery, wedding-project setup, and an RLS-backed Free Starter tier for overview, checklist, budget, guest list, and a guest-page preview. Complete includes individual token-protected RSVP links, vendor/event/ceremony/design tools, list-based multi-plan seating with database-enforced guest uniqueness and table capacity, a first publishable wedding website page at `/w/{slug}`, private files, and support requests. Website drafts are private; only a separate curated publication snapshot is available to guests. RSVP links expire, require no guest account, and store only token hashes. Starter edits are enforced by database policies, not only by hidden UI controls. A migration also defines configurable $99 introductory / $129 regular one-time pricing and promotes a project to Complete only after verified Stripe payment. The full specification still includes household and event-specific RSVP rules/deadlines, a visual drag-and-drop floor plan and exports, a full visual theme editor and image gallery, custom domains, travel/accommodation, collaboration invites, messaging/notifications, administrator tools, and data export beyond guest CSV.

The database foundation and Starter/pricing migration have been applied to the production Supabase project through its Dashboard SQL editor and verified by checking the resulting tables and product price. The Supabase CLI migration history still needs reconciliation because the schema was applied manually. The pgTAP RLS suite has not been run. The one-time product remains unpublished and checkout is gated because approved purchase terms and a verified live Stripe checkout flow are not yet confirmed. Inquiry forms currently open an email draft; they do not transmit or store submissions.
