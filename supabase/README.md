# Supabase platform setup

## Local application and RLS checks

The schema is versioned in `migrations/`. The database suite is `tests/rls_workspace_isolation.test.sql`.

1. Install Docker Desktop and the current Supabase CLI on the development machine.
2. Run `supabase start` from the repository root.
3. Run `supabase db reset` to apply the local migrations and the unpublished proposed product seed.
4. Run `supabase test db` to execute the pgTAP RLS suite.
5. Before changing production, review the migration diff, apply to a separate Supabase staging project, and run the database and application-level cross-account tests there.

This workspace currently has neither the Supabase CLI nor Docker, so the migration and tests have **not** been run here.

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

- A new project starts in `setup`; its owner can update onboarding fields but cannot write checklist, guest, vendor, budget, or other planning modules until a trusted payment handler sets `access_state='active'` and assigns license dates.
- Accepted owner/partner/planner roles can write project planning data while the license is active and before expiry. An accepted viewer can read only. RLS reads membership from a non-exposed helper to avoid recursive policies.
- At expiry, writes are denied while members retain read access to the archive. Project data is never automatically deleted.
- Suspended projects are not visible through member policies. Payment/license state and membership grants are server-owned.
- Private file paths must begin with the project UUID, such as `<wedding-uuid>/<user-uuid>/<random-file-id>`. The private bucket limits files to PDF/JPEG/PNG/WebP and 25 MiB; malware scanning and a user-facing upload workflow are still required before launch.

The database is a platform foundation, not a live portal. Do not collect real wedding or guest information until the migration is applied, the RLS tests pass, and the application flows are implemented and tested.
