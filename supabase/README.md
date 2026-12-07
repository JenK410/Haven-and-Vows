# Supabase platform setup

## Local application and RLS checks

The schema is versioned in `migrations/`. The database suite is `tests/rls_workspace_isolation.test.sql`.

1. Install Docker Desktop and the current Supabase CLI on the development machine.
2. Run `supabase start` from the repository root.
3. Run `supabase db reset` to apply the local migrations and the unpublished proposed product seed.
4. Run `supabase test db` to execute the pgTAP RLS suite.
5. Before changing production, review the migration diff, apply to a separate Supabase staging project, and run the database and application-level cross-account tests there.

This workspace currently has neither the Supabase CLI nor Docker, so the local migration reset and pgTAP suite have **not** been run here. The production project was provisioned through the Supabase Dashboard SQL editor: the initial schema and Starter/pricing migration were applied, the website-publication, invitation-token, and seating-plan tables were verified, and the proposed product is present at $99 with `is_published=false`. Because these migrations were applied manually, reconcile CLI migration history before using `supabase db push`; Supabase tracks applied migrations separately in `supabase_migrations.schema_migrations`.

## Configure the managed project

- Create the Supabase project in a region appropriate for the business and customers.
- Set Auth Site URL to `https://havenandvows.com`; add only redirect hosts that are actually configured. Configure custom SMTP before relying on email verification or password resets.
- Link the repository with the Supabase CLI and apply reviewed migrations to staging first.
- Add the project URL and publishable key to browser-side app configuration only after the portal UI is built. Publishable keys are public and rely on RLS for data authorization.
- Add the Supabase secret key to Cloudflare Pages encrypted secrets only. It bypasses RLS and must never be put in static HTML, a browser bundle, or source control.
- Add Stripe secrets only after implementing hosted Checkout and a webhook that verifies Stripe signatures and uses `payment_events.provider_event_id` for idempotency.

Supabase currently documents `sb_publishable_…` for client code and `sb_secret_…` for server code; legacy `anon` / `service_role` keys are being phased out. Follow [Supabase API key guidance](https://supabase.com/docs/guides/getting-started/api-keys) and [Cloudflare Pages secret binding guidance](https://developers.cloudflare.com/pages/functions/bindings/).

## Bootstrap the first administrator

After the real owner account is created and its email verified, obtain that account’s UUID from Supabase Auth, then run the following once in the Supabase SQL editor after reviewing the UUID:

```sql
insert into private.admin_users (user_id, granted_by)
values ('OWNER_AUTH_USER_UUID', 'OWNER_AUTH_USER_UUID')
on conflict (user_id) do nothing;
```

Do not expose or grant write access to `private.admin_users` through the browser API. Remove/revoke administrator records through a trusted database session.

## Access model

- A new project starts in `setup` on Free Starter. The owner and accepted partner may edit only the basic checklist, budget categories/expenses, and guest list. Every other planning table stays behind the Complete license RLS policy. A trusted payment handler sets `plan_tier='complete'`, `access_state='active'`, and license dates only after a verified Stripe webhook.
- Accepted owner/partner/planner roles can write project planning data while the license is active and before expiry. An accepted viewer can read only. RLS reads membership from a non-exposed helper to avoid recursive policies.
- At expiry, writes are denied while members retain read access to the archive. Project data is never automatically deleted.
- Suspended projects are not visible through member policies. Payment/license state and membership grants are server-owned.
- Wedding website drafts are private to wedding members. Public visitors receive column-level access only to the explicitly published website snapshot; guest records and drafts are not readable anonymously.
- RSVP invitation tokens are random bearer secrets; only SHA-256 hashes are stored in the database. Anonymous users cannot select token rows or call the write RPC. The Cloudflare function hashes the submitted token and calls the RPC using the server secret. A token is bound to one guest and cannot be used to edit another guest's response.
- Private file paths must begin with the project UUID, such as `<wedding-uuid>/<user-uuid>/<random-file-id>`. The private bucket limits files to PDF/JPEG/PNG/WebP and 25 MiB; malware scanning and a user-facing upload workflow are still required before launch.

The production database schema is present, but the database RLS suite has not been run and the end-to-end customer purchase flow remains gated. Do not represent the Complete paid portal as ready for sale until RLS tests pass, approved purchase terms are in place, Stripe checkout/webhook are verified, and the product is intentionally published.

The application-level Cloudflare route checks can be run with `npm test`. The database RLS suite remains `supabase test db` and requires the Supabase CLI and local Docker services.
