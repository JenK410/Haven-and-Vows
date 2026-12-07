-- Free Starter access for basic planning. Complete-only tables retain the existing
-- license gate. Product pricing fields allow an explicit, auditable promo toggle.
alter table public.wedding_projects
  add column if not exists plan_tier text not null default 'starter'
  check (plan_tier in ('starter', 'complete'));

alter table public.wedding_projects
  add column if not exists ceremony_approach text not null default 'undecided'
  check (ceremony_approach in ('religious', 'spiritual', 'blended', 'none', 'undecided'));

grant update (ceremony_approach) on public.wedding_projects to authenticated;

create table public.wedding_websites (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null unique references public.wedding_projects(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 50),
  draft_content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wedding_id, id)
);

create table public.wedding_site_publications (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  website_id uuid not null unique,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 50),
  content jsonb not null,
  is_current boolean not null default true,
  published_at timestamptz not null default now(),
  foreign key (wedding_id, website_id) references public.wedding_websites(wedding_id, id) on delete cascade
);

create table public.guest_invitation_tokens (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  guest_id uuid not null references public.guests(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (wedding_id, guest_id) references public.guests(wedding_id, id) on delete cascade
);
create index guest_invitation_tokens_guest_idx on public.guest_invitation_tokens(wedding_id, guest_id, expires_at)
  where revoked_at is null;

create table public.seating_plans (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.wedding_projects(id) on delete cascade,
  name text not null,
  plan_type text not null default 'reception' check (plan_type in ('reception','ceremony','meal','custom')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wedding_id, id),
  unique (wedding_id, name)
);

alter table public.seating_tables add column plan_id uuid;
insert into public.seating_plans (wedding_id, name, plan_type)
select distinct wedding_id, 'Reception seating', 'reception' from public.seating_tables
on conflict (wedding_id, name) do nothing;
update public.seating_tables t set plan_id=p.id
  from public.seating_plans p where p.wedding_id=t.wedding_id and p.name='Reception seating';
alter table public.seating_tables alter column plan_id set not null;
alter table public.seating_tables drop constraint if exists seating_tables_wedding_id_name_key;
alter table public.seating_tables add constraint seating_tables_plan_name_unique unique (wedding_id, plan_id, name);
alter table public.seating_tables drop constraint if exists seating_tables_shape_check;
alter table public.seating_tables add constraint seating_tables_shape_check
  check (shape in ('round','rectangle','square','other','banquet','head','sweetheart','ceremony_row'));
create unique index seating_tables_plan_tenant_key on public.seating_tables(wedding_id, plan_id, id);
alter table public.seating_tables add constraint seating_tables_plan_same_wedding_fk
  foreign key (wedding_id, plan_id) references public.seating_plans(wedding_id, id) on delete cascade;

alter table public.seating_assignments add column plan_id uuid;
update public.seating_assignments a set plan_id=t.plan_id from public.seating_tables t where t.id=a.table_id;
alter table public.seating_assignments alter column plan_id set not null;
alter table public.seating_assignments drop constraint seating_assignments_pkey;
alter table public.seating_assignments add constraint seating_assignments_pkey primary key (plan_id, guest_id);
alter table public.seating_assignments drop constraint if exists seating_table_same_wedding_fk;
alter table public.seating_assignments add constraint seating_assignment_table_plan_fk
  foreign key (wedding_id, plan_id, table_id) references public.seating_tables(wedding_id, plan_id, id) on delete cascade;

alter table public.seating_tables add column assigned_count integer not null default 0 check (assigned_count >= 0);
update public.seating_tables st set assigned_count=(
  select count(*)::integer from public.seating_assignments a where a.table_id=st.id
);

alter table public.seating_plans enable row level security;
grant select, insert, update, delete on public.seating_plans to authenticated;
create policy seating_plans_member_read on public.seating_plans for select to authenticated
  using (private.has_wedding_role(wedding_id, array['owner','partner','planner','viewer']));
create policy seating_plans_editor_write on public.seating_plans for all to authenticated
  using (private.can_edit_wedding(wedding_id)) with check (private.can_edit_wedding(wedding_id));

-- The database owns assigned_count; browser users may edit layout fields only.
revoke insert, update on public.seating_tables from authenticated;
grant insert (wedding_id, plan_id, name, capacity, shape, position_x, position_y)
  on public.seating_tables to authenticated;
grant update (name, capacity, shape, position_x, position_y)
  on public.seating_tables to authenticated;

create or replace function private.enforce_seating_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare capacity_limit integer;
begin
  if tg_op='DELETE' then
    update public.seating_tables set assigned_count=greatest(assigned_count-1,0)
     where id=old.table_id and wedding_id=old.wedding_id and plan_id=old.plan_id;
    return old;
  end if;
  if tg_op='UPDATE' then
    if new.table_id=old.table_id and new.plan_id=old.plan_id then return new; end if;
    update public.seating_tables set assigned_count=greatest(assigned_count-1,0)
     where id=old.table_id and wedding_id=old.wedding_id and plan_id=old.plan_id;
  end if;
  update public.seating_tables set assigned_count=assigned_count+1
   where id=new.table_id and wedding_id=new.wedding_id and plan_id=new.plan_id
     and assigned_count < capacity
   returning capacity into capacity_limit;
  if capacity_limit is null then raise exception 'This table is unavailable or has reached its seating capacity'; end if;
  return new;
end;
$$;
revoke all on function private.enforce_seating_capacity() from public, anon, authenticated;
create trigger seating_assignment_enforce_capacity
before insert or update or delete on public.seating_assignments
for each row execute function private.enforce_seating_capacity();

create or replace function private.prevent_seating_capacity_below_occupancy()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.capacity < new.assigned_count then raise exception 'Remove guests before reducing this table capacity'; end if;
  return new;
end;
$$;
revoke all on function private.prevent_seating_capacity_below_occupancy() from public, anon, authenticated;
create trigger seating_table_keep_capacity
before update of capacity on public.seating_tables
for each row execute function private.prevent_seating_capacity_below_occupancy();

alter table public.guest_invitation_tokens enable row level security;
grant select, insert, update, delete on public.guest_invitation_tokens to authenticated;
create policy guest_invitation_tokens_member_read on public.guest_invitation_tokens for select to authenticated
  using (private.has_wedding_role(wedding_id, array['owner','partner','planner','viewer']));
create policy guest_invitation_tokens_editor_write on public.guest_invitation_tokens for all to authenticated
  using (private.can_edit_wedding(wedding_id)) with check (private.can_edit_wedding(wedding_id));

create or replace function public.get_guest_invitation(p_token_hash text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'guest_name', g.first_name,
    'couple_names', coalesce(w.display_name, concat_ws(' & ', w.partner_one_name, w.partner_two_name)),
    'wedding_date', w.wedding_date,
    'location', coalesce(w.ceremony_location, w.reception_location, w.city),
    'response', r.response,
    'meal_choice', r.meal_choice
  )
    from public.guest_invitation_tokens t
    join public.guests g on g.id = t.guest_id and g.wedding_id = t.wedding_id
    join public.wedding_projects w on w.id = t.wedding_id
    left join public.rsvps r on r.guest_id = g.id and r.event_id is null
   where t.token_hash = p_token_hash
     and t.revoked_at is null
     and t.expires_at > now()
     and w.access_state = 'active'
     and (w.access_expires_at is null or w.access_expires_at > now())
   limit 1;
$$;
revoke all on function public.get_guest_invitation(text) from public, anon, authenticated;
grant execute on function public.get_guest_invitation(text) to anon;

create or replace function public.submit_guest_rsvp(
  p_token_hash text, p_response text, p_meal_choice text default null,
  p_dietary_notes text default null, p_accessibility_notes text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare invite_row record;
existing_rsvp_id uuid;
begin
  if p_token_hash !~ '^[a-f0-9]{64}$' or p_response not in ('accepted','declined') then
    raise exception 'Invalid RSVP submission';
  end if;
  if length(coalesce(p_meal_choice,'')) > 120 or length(coalesce(p_dietary_notes,'')) > 1000
     or length(coalesce(p_accessibility_notes,'')) > 1000 then raise exception 'RSVP response is too long'; end if;
  select t.wedding_id, t.guest_id into invite_row
    from public.guest_invitation_tokens t
    join public.wedding_projects w on w.id=t.wedding_id
   where t.token_hash=p_token_hash and t.revoked_at is null and t.expires_at>now() and w.access_state='active'
     and (w.access_expires_at is null or w.access_expires_at>now())
   for update of t;
  if not found then raise exception 'This invitation link is invalid or expired'; end if;
  perform 1 from public.guests where id=invite_row.guest_id for update;
  select id into existing_rsvp_id from public.rsvps
   where guest_id=invite_row.guest_id and event_id is null
   order by submitted_at desc nulls last limit 1;
  if existing_rsvp_id is null then
    insert into public.rsvps (wedding_id, guest_id, event_id, response, party_size, meal_choice, submitted_at)
    values (invite_row.wedding_id, invite_row.guest_id, null, p_response, 1, nullif(trim(p_meal_choice),''), now());
  else
    update public.rsvps set response=p_response,party_size=1,meal_choice=nullif(trim(p_meal_choice),''),submitted_at=now(),updated_at=now()
     where id=existing_rsvp_id;
  end if;
  update public.guests set meal_preference=nullif(trim(p_meal_choice),''),
         dietary_notes=nullif(trim(p_dietary_notes),''),
         accessibility_notes=nullif(trim(p_accessibility_notes),''), updated_at=now()
   where id=invite_row.guest_id and wedding_id=invite_row.wedding_id;
  return true;
end;
$$;
revoke all on function public.submit_guest_rsvp(text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_guest_rsvp(text,text,text,text,text) to service_role;

alter table public.wedding_websites enable row level security;
alter table public.wedding_site_publications enable row level security;
grant select, insert, update, delete on public.wedding_websites to authenticated;
create policy wedding_websites_member_read on public.wedding_websites for select to authenticated
  using (private.has_wedding_role(wedding_id, array['owner','partner','planner','viewer']));
create policy wedding_websites_editor_write on public.wedding_websites for all to authenticated
  using (private.can_edit_wedding(wedding_id)) with check (private.can_edit_wedding(wedding_id));

grant select on public.wedding_site_publications to authenticated;
grant select (slug, content, published_at, is_current) on public.wedding_site_publications to anon;
grant insert, update, delete on public.wedding_site_publications to authenticated;
create policy wedding_site_publications_public_read on public.wedding_site_publications for select to anon
  using (is_current);
create policy wedding_site_publications_member_read on public.wedding_site_publications for select to authenticated
  using (is_current or private.has_wedding_role(wedding_id, array['owner','partner','planner','viewer']));
create policy wedding_site_publications_editor_write on public.wedding_site_publications for all to authenticated
  using (private.can_edit_wedding(wedding_id)) with check (private.can_edit_wedding(wedding_id));

-- Keep the original five-argument RPC available for older open browser tabs.
create or replace function public.create_wedding_project(
  partner_one text, partner_two text, event_date date, display_title text,
  project_timezone text, ceremony_style text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if ceremony_style not in ('religious','spiritual','blended','none','undecided') then
    raise exception 'Invalid ceremony preference';
  end if;
  insert into public.wedding_projects (
    owner_id, partner_one_name, partner_two_name, wedding_date, display_name,
    timezone, ceremony_approach
  ) values (
    auth.uid(), nullif(trim(partner_one), ''), nullif(trim(partner_two), ''),
    event_date, nullif(trim(display_title), ''), nullif(trim(project_timezone), ''),
    ceremony_style
  ) returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.create_wedding_project(text,text,date,text,text,text) from public, anon;
grant execute on function public.create_wedding_project(text,text,date,text,text,text) to authenticated;

update public.wedding_projects
   set plan_tier = 'complete'
 where access_state in ('active', 'read_only');

alter table public.portal_products
  add column if not exists regular_price_amount numeric(10,2) not null default 129.00 check (regular_price_amount >= 0),
  add column if not exists promotional_price_amount numeric(10,2) not null default 99.00 check (promotional_price_amount >= 0),
  add column if not exists promotion_enabled boolean not null default true;

create or replace function private.set_portal_product_effective_price()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.price_amount := case when new.promotion_enabled then new.promotional_price_amount else new.regular_price_amount end;
  return new;
end;
$$;
revoke all on function private.set_portal_product_effective_price() from public, anon, authenticated;
drop trigger if exists portal_products_set_effective_price on public.portal_products;
create trigger portal_products_set_effective_price
before insert or update of regular_price_amount, promotional_price_amount, promotion_enabled
on public.portal_products
for each row execute function private.set_portal_product_effective_price();

update public.portal_products
   set regular_price_amount = 129.00,
       promotional_price_amount = 99.00,
       promotion_enabled = true,
       price_amount = 99.00,
       updated_at = now()
 where product_key = 'complete-wedding-planning-portal'
   and is_published = false;

create or replace function private.can_edit_starter_wedding(target_wedding_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_wedding_role(target_wedding_id, array['owner','partner'])
    and exists (
      select 1 from public.wedding_projects p
       where p.id = target_wedding_id
         and p.plan_tier = 'starter'
         and p.access_state = 'setup'
    );
$$;
revoke all on function private.can_edit_starter_wedding(uuid) from public, anon;
grant execute on function private.can_edit_starter_wedding(uuid) to authenticated;

-- Starter can edit only the basic checklist, budget and guest list. It cannot
-- use the full-license RLS policies for the rest of the workspace.
do $$
declare tab text;
begin
  foreach tab in array array['planning_tasks','budget_categories','expenses','guest_households','guests'] loop
    execute format('drop policy if exists %I on public.%I', tab || '_insert_editor', tab);
    execute format('drop policy if exists %I on public.%I', tab || '_update_editor', tab);
    execute format('drop policy if exists %I on public.%I', tab || '_delete_editor', tab);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.can_edit_wedding(wedding_id) or private.can_edit_starter_wedding(wedding_id))', tab || '_insert_editor', tab);
    execute format('create policy %I on public.%I for update to authenticated using (private.can_edit_wedding(wedding_id) or private.can_edit_starter_wedding(wedding_id)) with check (private.can_edit_wedding(wedding_id) or private.can_edit_starter_wedding(wedding_id))', tab || '_update_editor', tab);
    execute format('create policy %I on public.%I for delete to authenticated using (private.can_edit_wedding(wedding_id) or private.can_edit_starter_wedding(wedding_id))', tab || '_delete_editor', tab);
  end loop;
end $$;

-- Completing a purchase promotes the associated project without changing any
-- existing order snapshot or previously purchased price.
create or replace function public.activate_portal_order(
  p_event_id text, p_event_type text, p_session_id text, p_order_id uuid,
  p_amount_total bigint, p_currency text, p_payment_intent_id text default null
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
     or p_session_id is null or p_order_id is null or p_amount_total is null or p_amount_total < 0
     or p_currency is null or p_currency !~ '^[A-Za-z]{3}$' then raise exception 'Invalid checkout event'; end if;
  insert into public.payment_events (provider_event_id, event_type) values (p_event_id, p_event_type) on conflict (provider_event_id) do nothing;
  get diagnostics inserted_count = row_count;
  if inserted_count = 0 then
    select processed_at into prior_processed_at from public.payment_events where provider_event_id = p_event_id for update;
    if prior_processed_at is not null then return false; end if;
  end if;
  select o.*, p.access_days_after_event, w.wedding_date, w.timezone, w.access_state
    into order_row from public.orders o join public.portal_products p on p.id=o.product_id
    join public.wedding_projects w on w.id=o.wedding_id
   where o.id=p_order_id and o.provider_checkout_id=p_session_id and o.status='pending' for update of o,w;
  if not found then raise exception 'No matching pending order'; end if;
  if round(order_row.amount * 100)::bigint <> p_amount_total or lower(trim(order_row.currency_code)) <> lower(trim(p_currency)) then raise exception 'Checkout amount or currency does not match order'; end if;
  if order_row.access_state='suspended' then raise exception 'Workspace is suspended'; end if;
  select case when exists(select 1 from pg_catalog.pg_timezone_names tz where tz.name=order_row.timezone) then order_row.timezone else 'UTC' end into event_timezone;
  if order_row.wedding_date is null then license_expiry:=null; else license_expiry:=((order_row.wedding_date+order_row.access_days_after_event+1)::timestamp at time zone event_timezone); end if;
  update public.orders set status='paid',paid_at=coalesce(paid_at,now()),provider_checkout_id=coalesce(provider_checkout_id,p_session_id),provider_payment_intent_id=coalesce(provider_payment_intent_id,p_payment_intent_id),updated_at=now() where id=p_order_id;
  insert into public.portal_licenses(order_id,wedding_id,status,starts_at,access_days_after_event,access_expires_at,archive_after)
  values(p_order_id,order_row.wedding_id,'active',now(),order_row.access_days_after_event,license_expiry,null)
  on conflict(order_id) do update set status='active',access_expires_at=excluded.access_expires_at,updated_at=now();
  update public.wedding_projects set access_state='active',plan_tier='complete',access_expires_at=license_expiry,archive_after=null,updated_at=now() where id=order_row.wedding_id;
  update public.payment_events set processed_at=now(),processing_error=null where provider_event_id=p_event_id;
  return true;
end;
$$;
revoke all on function public.activate_portal_order(text,text,text,uuid,bigint,text,text) from public, anon, authenticated;
grant execute on function public.activate_portal_order(text,text,text,uuid,bigint,text,text) to service_role;
