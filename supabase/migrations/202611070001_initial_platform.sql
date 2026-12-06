-- Haven & Vows initial schema foundation.
-- All client-owned records carry a wedding_id and are protected by RLS.
-- Payment status and license state are written only by trusted server functions.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

create type public.wedding_access_state as enum ('setup', 'active', 'read_only', 'suspended');
create type public.wedding_member_role as enum ('owner', 'partner', 'planner', 'viewer');
create type public.order_status as enum ('pending', 'paid', 'failed', 'refunded', 'cancelled');
create type public.license_status as enum ('pending', 'active', 'read_only', 'suspended', 'refunded');

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_path text,
  timezone text,
  notification_preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table private.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  granted_by uuid references auth.users(id)
);
revoke all on table private.admin_users from public, anon, authenticated;

create table public.wedding_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  partner_one_name text,
  partner_two_name text,
  display_name text,
  wedding_date date,
  ceremony_time time,
  reception_time time,
  ceremony_location text,
  reception_location text,
  city text,
  region text,
  timezone text,
  estimated_guest_count integer check (estimated_guest_count is null or estimated_guest_count >= 0),
  estimated_budget numeric(12,2) check (estimated_budget is null or estimated_budget >= 0),
  currency_code char(3) not null default 'USD',
  style text,
  color_palette text[] not null default '{}',
  wedding_type text,
  planning_stage text,
  onboarding_step smallint not null default 0 check (onboarding_step between 0 and 20),
  access_state public.wedding_access_state not null default 'setup',
  access_expires_at timestamptz,
  archive_after timestamptz,
  cover_image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.wedding_members (
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.wedding_member_role not null,
  invited_by uuid references auth.users(id),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (wedding_id, user_id)
);

create table public.collaborator_invites (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  invited_by uuid not null references auth.users(id),
  invite_email text not null,
  role public.wedding_member_role not null check (role in ('partner', 'planner', 'viewer')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.wedding_events (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  title text not null,
  event_type text not null default 'other',
  starts_at timestamptz,
  ends_at timestamptz,
  timezone text,
  location text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

create table public.planning_tasks (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  event_id uuid references public.wedding_events(id) on delete set null,
  title text not null,
  description text,
  category text not null default 'general',
  due_date date,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  weight numeric(6,2) not null default 1 check (weight > 0),
  completed_at timestamptz,
  assigned_to uuid references auth.users(id) on delete set null,
  sort_order integer not null default 0,
  is_template boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.budget_categories (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  name text not null,
  planned_amount numeric(12,2) not null default 0 check (planned_amount >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wedding_id, name)
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  category_id uuid references public.budget_categories(id) on delete set null,
  vendor_id uuid,
  title text not null,
  amount numeric(12,2) not null check (amount >= 0),
  paid_amount numeric(12,2) not null default 0 check (paid_amount >= 0 and paid_amount <= amount),
  due_date date,
  paid_at timestamptz,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partial', 'paid', 'waived')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.guest_households (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  household_name text not null,
  mailing_address jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.guests (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  household_id uuid references public.guest_households(id) on delete set null,
  first_name text not null,
  last_name text,
  email text,
  phone text,
  side text,
  group_name text,
  meal_preference text,
  dietary_notes text,
  accessibility_notes text,
  invitation_status text not null default 'not_sent' check (invitation_status in ('not_sent', 'sent', 'delivered', 'returned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.rsvps (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  guest_id uuid not null references public.guests(id) on delete cascade,
  event_id uuid references public.wedding_events(id) on delete cascade,
  response text not null default 'pending' check (response in ('pending', 'accepted', 'declined')),
  party_size smallint not null default 1 check (party_size >= 0),
  meal_choice text,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (guest_id, event_id)
);

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  business_name text not null,
  category text not null,
  contact_name text,
  email text,
  phone text,
  website text,
  status text not null default 'researching' check (status in ('researching', 'contacted', 'quoted', 'booked', 'declined', 'cancelled')),
  quoted_amount numeric(12,2) check (quoted_amount is null or quoted_amount >= 0),
  booked_amount numeric(12,2) check (booked_amount is null or booked_amount >= 0),
  contract_path text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.expenses add constraint expenses_vendor_same_wedding_fk
  foreign key (vendor_id) references public.vendors(id) on delete set null;

create table public.vendor_quotes (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  quoted_amount numeric(12,2) check (quoted_amount is null or quoted_amount >= 0),
  inclusions text,
  exclusions text,
  quote_date date,
  document_path text,
  notes text,
  created_at timestamptz not null default now()
);

create table public.schedule_items (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  event_id uuid references public.wedding_events(id) on delete set null,
  title text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  location text,
  owner_user_id uuid references auth.users(id) on delete set null,
  notes text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

create table public.wedding_documents (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id),
  storage_path text not null unique,
  original_filename text not null,
  content_type text not null,
  byte_size bigint not null check (byte_size between 1 and 26214400),
  document_category text not null default 'other',
  created_at timestamptz not null default now()
);

create table public.design_inspiration (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  image_path text,
  source_url text,
  title text,
  category text not null default 'general',
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.wedding_decisions (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  question text not null,
  decision text,
  status text not null default 'open' check (status in ('open', 'decided', 'deferred')),
  due_date date,
  decided_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.wedding_party (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  name text not null,
  role text not null,
  email text,
  phone text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.seating_tables (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  name text not null,
  capacity smallint not null check (capacity > 0),
  shape text not null default 'round' check (shape in ('round', 'rectangle', 'square', 'other')),
  position_x numeric(8,2),
  position_y numeric(8,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wedding_id, name)
);

create table public.seating_assignments (
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  guest_id uuid not null references public.guests(id) on delete cascade,
  table_id uuid not null references public.seating_tables(id) on delete cascade,
  seat_label text,
  created_at timestamptz not null default now(),
  primary key (guest_id),
  unique (table_id, seat_label)
);

create table public.registry_links (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  title text not null,
  url text not null,
  notes text,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.portal_products (
  id uuid primary key default gen_random_uuid(),
  product_key text not null unique,
  name text not null,
  description text not null,
  product_kind text not null default 'portal_license' check (product_kind in ('portal_license', 'add_on', 'professional_service')),
  price_amount numeric(10,2) not null check (price_amount >= 0),
  currency_code char(3) not null default 'USD',
  billing_type text not null default 'one_time' check (billing_type = 'one_time'),
  access_days_after_event integer not null default 90 check (access_days_after_event >= 0),
  terms_url text,
  terms_version text,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.product_entitlements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.portal_products(id) on delete cascade,
  entitlement_key text not null,
  title text not null,
  description text,
  is_included boolean not null default false,
  configuration jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  unique (product_id, entitlement_key)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  buyer_user_id uuid not null references auth.users(id),
  wedding_id uuid references public.wedding_projects(id) on delete set null,
  product_id uuid not null references public.portal_products(id),
  product_name text not null,
  status public.order_status not null default 'pending',
  amount numeric(10,2) not null check (amount >= 0),
  currency_code char(3) not null default 'USD',
  payment_provider text not null default 'stripe',
  request_idempotency_key text unique,
  provider_checkout_id text unique,
  provider_payment_intent_id text unique,
  terms_accepted_at timestamptz,
  terms_version text,
  terms_url_snapshot text,
  paid_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.portal_licenses (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id),
  wedding_id uuid not null references public.wedding_projects(id) on delete restrict,
  status public.license_status not null default 'pending',
  starts_at timestamptz,
  access_days_after_event integer not null default 90 check (access_days_after_event >= 0),
  access_expires_at timestamptz,
  archive_after timestamptz,
  extension_days integer not null default 0 check (extension_days >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.license_extensions (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null references public.portal_licenses(id) on delete restrict,
  order_id uuid not null unique references public.orders(id) on delete restrict,
  additional_days integer not null check (additional_days > 0),
  applied_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function private.sync_license_expiry_from_event_date()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_expiry timestamptz;
  event_timezone text;
begin
  if new.access_state <> 'active'
     or (new.wedding_date is not distinct from old.wedding_date
         and new.timezone is not distinct from old.timezone) then
    return new;
  end if;

  select case when exists (
      select 1 from pg_catalog.pg_timezone_names tz where tz.name = new.timezone
    ) then new.timezone else 'UTC' end
    into event_timezone;

  if new.wedding_date is null then
    update public.portal_licenses l
       set access_expires_at = null,
           archive_after = null,
           updated_at = now()
      from public.orders o, public.portal_products p
     where l.order_id = o.id
       and o.product_id = p.id
       and l.wedding_id = new.id
       and l.status = 'active';
    new.access_expires_at := null;
    new.archive_after := null;
    return new;
  end if;

  project_expiry := null;
  select max(((new.wedding_date + l.access_days_after_event + l.extension_days + 1)::timestamp at time zone event_timezone))
    into project_expiry
    from public.portal_licenses l
   where l.wedding_id = new.id
     and l.status = 'active';

  if project_expiry is not null then
    update public.portal_licenses l
       set access_expires_at = ((new.wedding_date + l.access_days_after_event + l.extension_days + 1)::timestamp at time zone event_timezone),
           archive_after = null,
           updated_at = now()
     where l.wedding_id = new.id
       and l.status = 'active';
    new.access_expires_at := project_expiry;
    new.archive_after := null;
  end if;
  return new;
end;
$$;
revoke all on function private.sync_license_expiry_from_event_date() from public, anon, authenticated;
create trigger wedding_project_sync_license_expiry
before update of wedding_date, timezone on public.wedding_projects
for each row execute function private.sync_license_expiry_from_event_date();

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider_event_id text not null unique,
  event_type text not null,
  processed_at timestamptz,
  processing_error text,
  created_at timestamptz not null default now()
);

create table public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider_refund_id text not null unique,
  amount numeric(10,2) not null check (amount > 0),
  status text not null check (status in ('pending', 'succeeded', 'failed', 'cancelled')),
  reason text,
  created_at timestamptz not null default now()
);

create table public.order_fulfillments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'fulfilled', 'cancelled')),
  assigned_to uuid references auth.users(id),
  notes text,
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.service_catalog (
  id uuid primary key default gen_random_uuid(),
  service_key text not null unique,
  title text not null,
  summary text not null,
  description text not null,
  pricing_mode text not null default 'quote' check (pricing_mode in ('quote', 'fixed', 'starting_at')),
  price_amount numeric(10,2) check (price_amount is null or price_amount >= 0),
  is_published boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.content_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  body_markdown text not null default '',
  meta_description text,
  is_published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.blog_articles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  excerpt text,
  body_markdown text not null default '',
  cover_image_path text,
  author_user_id uuid references auth.users(id),
  is_published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.testimonials (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  quote text not null,
  event_label text,
  consent_recorded boolean not null default false,
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid references public.wedding_projects(id) on delete set null,
  requester_user_id uuid not null references auth.users(id),
  subject text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_user_id uuid references auth.users(id),
  body text not null,
  created_at timestamptz not null default now()
);

-- Composite keys keep relationships inside the same wedding workspace.
create unique index wedding_events_tenant_key on public.wedding_events(wedding_id, id);
create unique index budget_categories_tenant_key on public.budget_categories(wedding_id, id);
create unique index guest_households_tenant_key on public.guest_households(wedding_id, id);
create unique index guests_tenant_key on public.guests(wedding_id, id);
create unique index vendors_tenant_key on public.vendors(wedding_id, id);
create unique index seating_tables_tenant_key on public.seating_tables(wedding_id, id);
alter table public.planning_tasks add constraint planning_tasks_event_same_wedding_fk
  foreign key (wedding_id, event_id) references public.wedding_events(wedding_id, id);
alter table public.expenses add constraint expenses_category_same_wedding_fk
  foreign key (wedding_id, category_id) references public.budget_categories(wedding_id, id);
alter table public.expenses drop constraint expenses_vendor_same_wedding_fk;
alter table public.expenses add constraint expenses_vendor_same_wedding_fk
  foreign key (wedding_id, vendor_id) references public.vendors(wedding_id, id);
alter table public.guests add constraint guests_household_same_wedding_fk
  foreign key (wedding_id, household_id) references public.guest_households(wedding_id, id);
alter table public.rsvps add constraint rsvps_guest_same_wedding_fk
  foreign key (wedding_id, guest_id) references public.guests(wedding_id, id);
alter table public.rsvps add constraint rsvps_event_same_wedding_fk
  foreign key (wedding_id, event_id) references public.wedding_events(wedding_id, id);
alter table public.vendor_quotes add constraint vendor_quotes_vendor_same_wedding_fk
  foreign key (wedding_id, vendor_id) references public.vendors(wedding_id, id);
alter table public.schedule_items add constraint schedule_items_event_same_wedding_fk
  foreign key (wedding_id, event_id) references public.wedding_events(wedding_id, id);
alter table public.seating_assignments add constraint seating_guest_same_wedding_fk
  foreign key (wedding_id, guest_id) references public.guests(wedding_id, id);
alter table public.seating_assignments add constraint seating_table_same_wedding_fk
  foreign key (wedding_id, table_id) references public.seating_tables(wedding_id, id);

create table private.audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id),
  wedding_id uuid,
  action text not null,
  target_table text,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
revoke all on table private.audit_log from public, anon, authenticated;

create or replace function private.has_wedding_role(target_wedding_id uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.wedding_members wm
    join public.wedding_projects wp on wp.id = wm.wedding_id
    where wm.wedding_id = target_wedding_id
      and wm.user_id = (select auth.uid())
      and wm.role::text = any (allowed_roles)
      and wm.accepted_at is not null
      and wp.access_state <> 'suspended'
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from private.admin_users a where a.user_id = (select auth.uid())
  );
$$;

revoke all on function private.has_wedding_role(uuid, text[]) from public, anon;
revoke all on function private.is_admin() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.has_wedding_role(uuid, text[]) to authenticated;
grant execute on function private.is_admin() to authenticated;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

create or replace function private.storage_wedding_id(object_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return split_part(object_name, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;
revoke all on function private.storage_wedding_id(text) from public, anon;
grant execute on function private.storage_wedding_id(text) to authenticated;

create or replace function private.add_project_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.wedding_members (wedding_id, user_id, role, invited_by, accepted_at)
  values (new.id, new.owner_id, 'owner', new.owner_id, now());
  return new;
end;
$$;
revoke all on function private.add_project_owner_membership() from public, anon, authenticated;

create trigger wedding_projects_add_owner
after insert on public.wedding_projects
for each row execute function private.add_project_owner_membership();

create or replace function private.can_edit_wedding(target_wedding_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_wedding_role(target_wedding_id, array['owner','partner','planner'])
    and exists (
      select 1 from public.wedding_projects p
      where p.id = target_wedding_id
        and p.access_state = 'active'
        and (p.access_expires_at is null or p.access_expires_at > now())
    );
$$;
revoke all on function private.can_edit_wedding(uuid) from public, anon;
grant execute on function private.can_edit_wedding(uuid) to authenticated;

create or replace function private.can_manage_project(target_wedding_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_wedding_role(target_wedding_id, array['owner','partner','planner'])
    and exists (
      select 1 from public.wedding_projects p
      where p.id = target_wedding_id
        and (
          p.access_state = 'setup'
          or (p.access_state = 'active' and (p.access_expires_at is null or p.access_expires_at > now()))
        )
    );
$$;
revoke all on function private.can_manage_project(uuid) from public, anon;
grant execute on function private.can_manage_project(uuid) to authenticated;

create or replace function public.create_wedding_project(
  partner_one text default null,
  partner_two text default null,
  event_date date default null,
  display_title text default null,
  project_timezone text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into public.wedding_projects (
    owner_id, partner_one_name, partner_two_name, wedding_date, display_name, timezone
  ) values (
    auth.uid(), nullif(trim(partner_one), ''), nullif(trim(partner_two), ''),
    event_date, nullif(trim(display_title), ''), nullif(trim(project_timezone), '')
  ) returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.create_wedding_project(text, text, date, text, text) from public, anon;
grant execute on function public.create_wedding_project(text, text, date, text, text) to authenticated;

-- Called only by a verified Cloudflare Stripe webhook. The event claim, order update,
-- license creation and workspace activation commit atomically in Postgres.
create or replace function public.activate_portal_order(
  p_event_id text,
  p_event_type text,
  p_session_id text,
  p_order_id uuid,
  p_amount_total bigint,
  p_currency text,
  p_payment_intent_id text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_count integer;
  prior_processed_at timestamptz;
  order_row record;
  license_expiry timestamptz;
  event_timezone text;
begin
  if p_event_id is null or p_event_type is null or p_event_type not in ('checkout.session.completed','checkout.session.async_payment_succeeded')
     or p_session_id is null or p_order_id is null or p_amount_total is null or p_currency is null then
    raise exception 'Invalid paid checkout event';
  end if;

  insert into public.payment_events (provider_event_id, event_type)
  values (p_event_id, p_event_type)
  on conflict (provider_event_id) do nothing;
  get diagnostics inserted_count = row_count;
  if inserted_count = 0 then
    select processed_at into prior_processed_at
      from public.payment_events where provider_event_id = p_event_id for update;
    if prior_processed_at is not null then return false; end if;
  end if;

  select o.id, o.buyer_user_id, o.wedding_id, o.product_id, o.status, o.amount,
         o.currency_code, o.provider_checkout_id, p.product_kind, p.access_days_after_event,
         w.wedding_date, w.timezone, w.access_state
    into order_row
    from public.orders o
    join public.portal_products p on p.id = o.product_id
    join public.wedding_projects w on w.id = o.wedding_id
   where o.id = p_order_id
   for update of o, w;

  if not found then raise exception 'Checkout order not found'; end if;
  if order_row.product_kind <> 'portal_license' then raise exception 'Order is not a portal license'; end if;
  if order_row.status in ('refunded','cancelled','failed') then raise exception 'Order is not payable'; end if;
  if order_row.provider_checkout_id is not null and order_row.provider_checkout_id <> p_session_id then
    raise exception 'Checkout session does not match order';
  end if;
  if round(order_row.amount * 100)::bigint <> p_amount_total
     or lower(trim(order_row.currency_code)) <> lower(trim(p_currency)) then
    raise exception 'Checkout amount or currency does not match order';
  end if;
  if order_row.access_state = 'suspended' then raise exception 'Workspace is suspended'; end if;

  select case when exists (
      select 1 from pg_catalog.pg_timezone_names tz where tz.name = order_row.timezone
    ) then order_row.timezone else 'UTC' end
    into event_timezone;
  if order_row.wedding_date is null then
    license_expiry := null;
  else
    license_expiry := ((order_row.wedding_date + order_row.access_days_after_event + 1)::timestamp at time zone event_timezone);
  end if;

  update public.orders
     set status = 'paid', paid_at = coalesce(paid_at, now()),
         provider_checkout_id = coalesce(provider_checkout_id, p_session_id),
         provider_payment_intent_id = coalesce(provider_payment_intent_id, p_payment_intent_id),
         updated_at = now()
   where id = p_order_id;

  insert into public.portal_licenses (
    order_id, wedding_id, status, starts_at, access_days_after_event, access_expires_at, archive_after
  ) values (
    p_order_id, order_row.wedding_id, 'active', now(), order_row.access_days_after_event, license_expiry, null
  )
  on conflict (order_id) do update set
    status = 'active',
    access_expires_at = excluded.access_expires_at,
    updated_at = now();

  update public.wedding_projects
     set access_state = 'active', access_expires_at = license_expiry, archive_after = null, updated_at = now()
   where id = order_row.wedding_id;

  update public.payment_events set processed_at = now(), processing_error = null
   where provider_event_id = p_event_id;
  return true;
end;
$$;
revoke all on function public.activate_portal_order(text, text, text, uuid, bigint, text, text) from public, anon, authenticated;
grant execute on function public.activate_portal_order(text, text, text, uuid, bigint, text, text) to service_role;

create or replace function public.close_portal_checkout(
  p_event_id text,
  p_event_type text,
  p_session_id text,
  p_order_id uuid,
  p_new_status public.order_status
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_count integer;
  prior_processed_at timestamptz;
begin
  if p_event_id is null or p_event_type is null or p_event_type not in ('checkout.session.expired','checkout.session.async_payment_failed')
     or p_session_id is null or p_order_id is null or p_new_status not in ('failed','cancelled') then
    raise exception 'Invalid checkout closure event';
  end if;
  insert into public.payment_events (provider_event_id, event_type)
  values (p_event_id, p_event_type)
  on conflict (provider_event_id) do nothing;
  get diagnostics inserted_count = row_count;
  if inserted_count = 0 then
    select processed_at into prior_processed_at
      from public.payment_events where provider_event_id = p_event_id for update;
    if prior_processed_at is not null then return false; end if;
  end if;
  update public.orders
     set status = p_new_status, updated_at = now()
   where id = p_order_id and provider_checkout_id = p_session_id and status = 'pending';
  update public.payment_events set processed_at = now(), processing_error = null
   where provider_event_id = p_event_id;
  return true;
end;
$$;
revoke all on function public.close_portal_checkout(text, text, text, uuid, public.order_status) from public, anon, authenticated;
grant execute on function public.close_portal_checkout(text, text, text, uuid, public.order_status) to service_role;

create index wedding_members_user_idx on public.wedding_members(user_id, wedding_id);
create index wedding_projects_owner_idx on public.wedding_projects(owner_id, created_at desc);
create index planning_tasks_wedding_due_idx on public.planning_tasks(wedding_id, due_date, completed_at);
create index expenses_wedding_category_idx on public.expenses(wedding_id, category_id);
create index guests_wedding_name_idx on public.guests(wedding_id, last_name, first_name);
create index rsvps_wedding_status_idx on public.rsvps(wedding_id, response);
create index vendors_wedding_status_idx on public.vendors(wedding_id, status);
create index schedule_items_wedding_time_idx on public.schedule_items(wedding_id, starts_at);
create index documents_wedding_created_idx on public.wedding_documents(wedding_id, created_at desc);
create index orders_buyer_created_idx on public.orders(buyer_user_id, created_at desc);
create index licenses_wedding_status_idx on public.portal_licenses(wedding_id, status);
create index support_tickets_requester_idx on public.support_tickets(requester_user_id, created_at desc);

do $$
declare tab text;
begin
  foreach tab in array array[
    'profiles','wedding_projects','wedding_members','collaborator_invites','wedding_events',
    'planning_tasks','budget_categories','expenses','guest_households','guests','rsvps','vendors',
    'vendor_quotes','schedule_items','wedding_documents','design_inspiration','wedding_decisions',
    'wedding_party','seating_tables','seating_assignments','registry_links','portal_products','product_entitlements','orders',
    'portal_licenses','license_extensions','payment_events','payment_refunds','order_fulfillments','service_catalog','content_pages','blog_articles','testimonials',
    'support_tickets','support_messages'
  ] loop
    execute format('alter table public.%I enable row level security', tab);
  end loop;
end $$;

-- Do not rely on default table grants; the application gets only the operations listed below.
revoke all on all tables in schema public from public, anon, authenticated;

-- Profiles: a user may manage only their own profile.
grant select, insert, update on public.profiles to authenticated;
create policy profiles_select_self on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy profiles_insert_self on public.profiles for insert to authenticated with check (user_id = (select auth.uid()));
create policy profiles_update_self on public.profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- A project can only be created for the current account. The trigger adds the owner membership.
grant select on public.wedding_projects to authenticated;
grant insert (
  owner_id, partner_one_name, partner_two_name, display_name, wedding_date, ceremony_time,
  reception_time, ceremony_location, reception_location, city, region, timezone,
  estimated_guest_count, estimated_budget, currency_code, style, color_palette, wedding_type,
  planning_stage, onboarding_step, cover_image_path
) on public.wedding_projects to authenticated;
grant update (
  partner_one_name, partner_two_name, display_name, wedding_date, ceremony_time, reception_time,
  ceremony_location, reception_location, city, region, timezone, estimated_guest_count,
  estimated_budget, currency_code, style, color_palette, wedding_type, planning_stage,
  onboarding_step, cover_image_path
) on public.wedding_projects to authenticated;
create policy wedding_projects_select_member on public.wedding_projects for select to authenticated using (private.has_wedding_role(id, array['owner','partner','planner','viewer']));
create policy wedding_projects_insert_owner on public.wedding_projects for insert to authenticated with check (owner_id = (select auth.uid()) and access_state = 'setup');
create policy wedding_projects_update_editor on public.wedding_projects for update to authenticated using (private.can_manage_project(id)) with check (private.can_manage_project(id));

-- Membership and invite records are visible only inside their project. Membership creation is trusted-server only.
grant select, delete on public.wedding_members to authenticated;
create policy wedding_members_select_member on public.wedding_members for select to authenticated using (private.has_wedding_role(wedding_id, array['owner','partner','planner','viewer']));
create policy wedding_members_delete_collaborator on public.wedding_members for delete to authenticated using (
  role <> 'owner' and private.has_wedding_role(wedding_id, array['owner'])
);
grant select on public.collaborator_invites to authenticated;
create policy collaborator_invites_select_owner on public.collaborator_invites for select to authenticated using (private.has_wedding_role(wedding_id, array['owner']));

-- All project records use the same member-read and planner-write rules.
do $$
declare tab text;
begin
  foreach tab in array array[
    'wedding_events','planning_tasks','budget_categories','expenses','guest_households','guests','rsvps',
    'vendors','vendor_quotes','schedule_items','wedding_documents','design_inspiration','wedding_decisions',
    'wedding_party','seating_tables','seating_assignments','registry_links'
  ] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', tab);
    execute format('create policy %I on public.%I for select to authenticated using (private.has_wedding_role(wedding_id, array[''owner'',''partner'',''planner'',''viewer'']))', tab || '_select_member', tab);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.can_edit_wedding(wedding_id))', tab || '_insert_editor', tab);
    execute format('create policy %I on public.%I for update to authenticated using (private.can_edit_wedding(wedding_id)) with check (private.can_edit_wedding(wedding_id))', tab || '_update_editor', tab);
    execute format('create policy %I on public.%I for delete to authenticated using (private.can_edit_wedding(wedding_id))', tab || '_delete_editor', tab);
  end loop;
end $$;

-- Billing state is read-only to clients. Trusted payment handlers use the server-side service key.
grant select on public.portal_products to anon, authenticated;
create policy portal_products_public_read on public.portal_products for select to anon, authenticated using (is_published);
grant insert, update, delete on public.portal_products to authenticated;
create policy portal_products_admin_manage on public.portal_products for all to authenticated using (private.is_admin()) with check (private.is_admin());
grant select on public.product_entitlements to anon, authenticated;
create policy product_entitlements_published_read on public.product_entitlements for select to anon, authenticated using (
  exists (select 1 from public.portal_products p where p.id = product_id and p.is_published)
);
grant insert, update, delete on public.product_entitlements to authenticated;
create policy product_entitlements_admin_manage on public.product_entitlements for all to authenticated using (private.is_admin()) with check (private.is_admin());
grant select on public.service_catalog to anon, authenticated;
create policy service_catalog_public_read on public.service_catalog for select to anon, authenticated using (is_published);
grant insert, update, delete on public.service_catalog to authenticated;
create policy service_catalog_admin_manage on public.service_catalog for all to authenticated using (private.is_admin()) with check (private.is_admin());

grant select on public.orders to authenticated;
create policy orders_buyer_read on public.orders for select to authenticated using (buyer_user_id = (select auth.uid()));
create policy orders_admin_manage on public.orders for all to authenticated using (private.is_admin()) with check (private.is_admin());
grant select on public.portal_licenses to authenticated;
create policy portal_licenses_member_read on public.portal_licenses for select to authenticated using (private.has_wedding_role(wedding_id, array['owner','partner','planner','viewer']));
create policy portal_licenses_admin_manage on public.portal_licenses for all to authenticated using (private.is_admin()) with check (private.is_admin());
grant select on public.license_extensions to authenticated;
create policy license_extensions_member_read on public.license_extensions for select to authenticated using (
  exists (select 1 from public.portal_licenses l where l.id = license_id and private.has_wedding_role(l.wedding_id, array['owner','partner','planner','viewer']))
);
grant select on public.payment_events to authenticated;
create policy payment_events_admin_read on public.payment_events for select to authenticated using (private.is_admin());
grant select on public.payment_refunds to authenticated;
create policy payment_refunds_buyer_read on public.payment_refunds for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and o.buyer_user_id = (select auth.uid()))
);
create policy payment_refunds_admin_manage on public.payment_refunds for all to authenticated using (private.is_admin()) with check (private.is_admin());
grant select on public.order_fulfillments to authenticated;
create policy order_fulfillments_buyer_read on public.order_fulfillments for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and o.buyer_user_id = (select auth.uid()))
);
grant insert, update, delete on public.order_fulfillments to authenticated;
create policy order_fulfillments_admin_manage on public.order_fulfillments for all to authenticated using (private.is_admin()) with check (private.is_admin());

-- Published content is public; unpublished content is administrator-only.
grant select on public.content_pages, public.blog_articles, public.testimonials to anon, authenticated;
create policy content_pages_published_read on public.content_pages for select to anon, authenticated using (is_published);
create policy content_pages_admin_manage on public.content_pages for all to authenticated using (private.is_admin()) with check (private.is_admin());
create policy blog_articles_published_read on public.blog_articles for select to anon, authenticated using (is_published);
create policy blog_articles_admin_manage on public.blog_articles for all to authenticated using (private.is_admin()) with check (private.is_admin());
create policy testimonials_consented_read on public.testimonials for select to anon, authenticated using (is_published and consent_recorded);
create policy testimonials_admin_manage on public.testimonials for all to authenticated using (private.is_admin()) with check (private.is_admin());

-- Support requests are private to the requester and platform administrator.
grant select, insert on public.support_tickets to authenticated;
grant update on public.support_tickets to authenticated;
create policy support_tickets_requester_read on public.support_tickets for select to authenticated using (requester_user_id = (select auth.uid()) or private.is_admin());
create policy support_tickets_requester_create on public.support_tickets for insert to authenticated with check (
  requester_user_id = (select auth.uid())
  and (wedding_id is null or private.has_wedding_role(wedding_id, array['owner','partner','planner','viewer']))
);
create policy support_tickets_admin_manage on public.support_tickets for update to authenticated using (private.is_admin()) with check (private.is_admin());
grant select, insert on public.support_messages to authenticated;
create policy support_messages_ticket_read on public.support_messages for select to authenticated using (
  exists (select 1 from public.support_tickets t where t.id = ticket_id and (t.requester_user_id = (select auth.uid()) or private.is_admin()))
);
create policy support_messages_requester_create on public.support_messages for insert to authenticated with check (
  sender_user_id = (select auth.uid()) and exists (
    select 1 from public.support_tickets t where t.id = ticket_id and t.requester_user_id = (select auth.uid())
  )
);

-- Private wedding files use the wedding UUID as the first storage path segment.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'wedding-private-documents', 'wedding-private-documents', false, 26214400,
  array['application/pdf','image/jpeg','image/png','image/webp']::text[]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy wedding_files_member_read on storage.objects for select to authenticated
using (
  bucket_id = 'wedding-private-documents'
  and private.has_wedding_role(private.storage_wedding_id(name), array['owner','partner','planner','viewer'])
);
create policy wedding_files_editor_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'wedding-private-documents'
  and private.can_edit_wedding(private.storage_wedding_id(name))
);
create policy wedding_files_editor_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'wedding-private-documents'
  and private.can_edit_wedding(private.storage_wedding_id(name))
);

-- Updated timestamps are maintained by the database, not client clocks.
do $$
declare tab text;
begin
  foreach tab in array array[
    'profiles','wedding_projects','wedding_events','planning_tasks','budget_categories','expenses',
    'guest_households','guests','rsvps','vendors','schedule_items','wedding_decisions','wedding_party',
    'seating_tables','portal_products','orders','portal_licenses','order_fulfillments','service_catalog','content_pages',
    'blog_articles','support_tickets'
  ] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()', tab || '_set_updated_at', tab);
  end loop;
end $$;

-- Intentionally no customers, reviews, vendor directory, prices or bookings are seeded here.
