# Haven & Vows website and portal

The Cloudflare Pages site is in `public/`. Its separate client portal entry is `/portal`; it supports Supabase account access and wedding-project setup once the Supabase project is configured. One-time portal purchase uses Stripe-hosted Checkout through Cloudflare Pages Functions in `functions/api/`.

## Local preview

Use `Start Website.cmd` or `npm start` for the static website at `http://localhost:4173/`. For Pages Functions, use `npm run pages:dev` after setting local Wrangler variables; it bundles the Supabase browser client locally before preview. See `public/DEPLOY.md`.

## Deployment and checkout

Deploy with Wrangler so Cloudflare bundles `functions/api/`; a static Direct Upload ZIP alone does not deploy these functions. Follow `public/DEPLOY.md` for Supabase/Stripe configuration and webhook setup. Checkout remains gated until migrations are applied, the offer has approved terms and is published, and encrypted production secrets and webhook are configured.

### Automatic production deploys

`.github/workflows/deploy.yml` deploys the `public/` site and Pages Functions to the existing `haven-and-vows` Cloudflare Pages project whenever a change is pushed to `main`. Add encrypted GitHub Actions repository secrets named `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Create the API token with only the Cloudflare Pages **Write** permission. Once those secrets are present, production publishing runs automatically; Cloudflare continues serving the last successful production deployment between updates.

## Current status

The portal includes account creation/sign-in/recovery, wedding-project setup, and a private, license-gated planning workspace for overview, checklist, budget, guests/RSVP tracking, vendors, events/timeline, ceremony notes, design decisions, wedding party, registry links, private files, and support requests. The workspace reads and writes the existing Supabase tables under project RLS; private files use signed access to the private storage bucket. The full specification still includes modules that need additional schema and application work, including a publishable wedding website, invitations, seating chart/floor plan, travel/accommodation, collaboration invites, messaging/notifications, administrator tools, and data export beyond the guest list.

The payment endpoints create a Stripe-hosted session and activate access only after a verified webhook. This workspace still does not confirm that the database migrations/RLS suite have been applied to production, that the product and purchase terms are published, or that live Stripe checkout is configured. Do not treat the portal as ready for customer planning until those production prerequisites are completed. Inquiry forms currently open an email draft; they do not transmit or store submissions.
