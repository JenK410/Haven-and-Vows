# Haven & Vows website deployment

The Pages document root is the full `public/` directory. The site now has both clean-route folders (`services/index.html`, `portal/index.html`, and so on) and the Cloudflare `_redirects` file. This lets the clean pages resolve even if an upload flow skips the extensionless `_redirects` file.

## Direct Upload package

Use the updated `outputs/haven-vows-prelaunch.zip`. Its archive root contains `index.html`, `_redirects`, the route folders and the page assets. In Cloudflare Pages Direct Upload, upload the ZIP or extract it and upload the **contents**; do not put the files inside an extra `public/` folder. If you upload files individually, enable hidden files and include `_redirects`, or rely on the included route folders.

## Full portal/payment deployment

The static ZIP only deploys public assets. To run Supabase-backed accounts, wedding websites, guest RSVP links, and Stripe Checkout, deploy from the source package with Wrangler so Cloudflare bundles `functions/`. Apply the migrations and pass the Supabase RLS tests before publishing the client code; the Starter, website, seating, and RSVP features require the new schema. Follow the root README and `LAUNCH-READINESS.md` for credentials and webhook setup. A static upload alone does not activate these functions.
