-- Pricing configuration, immutable order snapshots, inquiries, proposals, and audit.
alter table public.portal_products
  add column if not exists included_features jsonb not null default '[]'::jsonb,
  add column if not exists promotion_starts_at timestamptz,
  add column if not exists promotion_ends_at timestamptz;

alter table public.orders
  add column if not exists purchase_snapshot jsonb not null default '{}'::jsonb;

create table if not exists public.pricing_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid,
  table_name text not null,
  record_key text not null,
  before_values jsonb not null,
  after_values jsonb not null,
  changed_at timestamptz not null default now()
);
alter table public.pricing_audit_log enable row level security;
revoke all on public.pricing_audit_log from anon, authenticated;
grant select on public.pricing_audit_log to authenticated;
drop policy if exists pricing_audit_admin_read on public.pricing_audit_log;
create policy pricing_audit_admin_read on public.pricing_audit_log for select to authenticated
  using ((select private.is_admin()));

create or replace function private.audit_pricing_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if to_jsonb(old) is distinct from to_jsonb(new) then
    insert into public.pricing_audit_log(actor_user_id,table_name,record_key,before_values,after_values)
    values(auth.uid(),tg_table_name,coalesce(to_jsonb(new)->>'product_key',to_jsonb(new)->>'service_key',to_jsonb(new)->>'id'),to_jsonb(old),to_jsonb(new));
  end if;
  return new;
end; $$;
revoke all on function private.audit_pricing_change() from public, anon, authenticated;
drop trigger if exists portal_product_pricing_audit on public.portal_products;
create trigger portal_product_pricing_audit after update on public.portal_products
for each row execute function private.audit_pricing_change();
drop trigger if exists service_catalog_pricing_audit on public.service_catalog;
create trigger service_catalog_pricing_audit after update on public.service_catalog
for each row execute function private.audit_pricing_change();

drop policy if exists portal_products_admin_update on public.portal_products;
create policy portal_products_admin_update on public.portal_products for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
drop policy if exists service_catalog_admin_manage on public.service_catalog;
create policy service_catalog_admin_manage on public.service_catalog for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
drop policy if exists service_catalog_public_read on public.service_catalog;
create policy service_catalog_public_read on public.service_catalog for select to anon, authenticated
  using (is_published or (select private.is_admin()));

create table if not exists public.service_inquiries (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null check (length(customer_name) between 1 and 120),
  email text not null check (length(email) between 3 and 254),
  phone text,
  event_type text not null,
  event_date date,
  location text,
  estimated_guest_count text,
  estimated_budget text,
  services_requested text not null,
  planning_stage text,
  details text,
  package_interest text,
  status text not null default 'new' check (status in ('new','reviewing','proposal_sent','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.service_inquiries enable row level security;
revoke all on public.service_inquiries from anon, authenticated;
grant select, update on public.service_inquiries to authenticated;
drop policy if exists service_inquiries_admin_manage on public.service_inquiries;
create policy service_inquiries_admin_manage on public.service_inquiries for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create table if not exists public.service_proposals (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.service_inquiries(id) on delete restrict,
  proposal_number text unique,
  scope jsonb not null default '{}'::jsonb,
  total_amount numeric(10,2) not null check (total_amount >= 0),
  currency_code char(3) not null default 'USD',
  status text not null default 'draft' check (status in ('draft','sent','accepted','declined','expired','paid')),
  agreement_text text,
  agreement_version text,
  payment_url text,
  expires_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.service_proposals enable row level security;
revoke all on public.service_proposals from anon, authenticated;
grant select, insert, update on public.service_proposals to authenticated;
drop policy if exists service_proposals_admin_manage on public.service_proposals;
create policy service_proposals_admin_manage on public.service_proposals for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create table if not exists public.service_agreement_templates (
  id uuid primary key default gen_random_uuid(),
  template_key text not null unique,
  title text not null,
  version text not null,
  terms jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.service_agreement_templates enable row level security;
revoke all on public.service_agreement_templates from anon, authenticated;
grant select, insert, update, delete on public.service_agreement_templates to authenticated;
drop policy if exists service_agreement_admin_manage on public.service_agreement_templates;
create policy service_agreement_admin_manage on public.service_agreement_templates for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create table if not exists private.service_inquiry_rate_events (
  ip_digest text not null,
  occurred_at timestamptz not null default now()
);
create index if not exists service_inquiry_rate_events_ip_time on private.service_inquiry_rate_events(ip_digest,occurred_at desc);

create or replace function public.submit_service_inquiry(p_inquiry jsonb,p_ip_digest text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare inquiry_id uuid;
begin
  if p_ip_digest !~ '^[a-f0-9]{64}$' then raise exception 'invalid request'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_ip_digest,0));
  delete from private.service_inquiry_rate_events where occurred_at < now() - interval '1 hour';
  if (select count(*) from private.service_inquiry_rate_events where ip_digest=p_ip_digest and occurred_at > now()-interval '1 hour') >= 5 then
    raise exception 'rate limit exceeded' using errcode='54000';
  end if;
  insert into private.service_inquiry_rate_events(ip_digest) values(p_ip_digest);
  insert into public.service_inquiries(customer_name,email,phone,event_type,event_date,location,estimated_guest_count,estimated_budget,services_requested,planning_stage,details,package_interest)
  values(p_inquiry->>'name',p_inquiry->>'email',nullif(p_inquiry->>'phone',''),coalesce(nullif(p_inquiry->>'eventType',''),'Wedding'),nullif(p_inquiry->>'eventDate','')::date,nullif(p_inquiry->>'location',''),nullif(p_inquiry->>'guestCount',''),nullif(p_inquiry->>'budget',''),coalesce(nullif(p_inquiry->>'services',''),'Not specified'),nullif(p_inquiry->>'planningStage',''),nullif(p_inquiry->>'details',''),nullif(p_inquiry->>'packageInterest',''))
  returning id into inquiry_id;
  return inquiry_id;
end; $$;
revoke all on function public.submit_service_inquiry(jsonb,text) from public, anon, authenticated;
grant execute on function public.submit_service_inquiry(jsonb,text) to service_role;

insert into public.portal_products(product_key,name,description,product_kind,price_amount,currency_code,billing_type,access_days_after_event,terms_url,terms_version,is_published,regular_price_amount,promotional_price_amount,promotion_enabled,included_features)
values('concierge-wedding-planning','The Concierge','One-time guided wedding planning package; purchase opens only after service terms and consultation availability are configured.','portal_license',499,'USD','one_time',90,null,null,false,499,499,false,'["The Complete portal","Four 60-minute planning consultations","Personalized wedding planning roadmap","Budget review","Timeline review and creation","Vendor research in up to three categories","Up to two roadmap revisions","Email support during the agreed planning period"]'::jsonb)
on conflict(product_key) do update set name=excluded.name,description=excluded.description,regular_price_amount=499,promotional_price_amount=499,promotion_enabled=false,included_features=excluded.included_features;

insert into public.service_catalog(service_key,title,summary,description,pricing_mode,price_amount,is_published,sort_order) values
('wedding-management','The Wedding Management','Final-stage wedding coordination.','Complete portal; planning review; final vendor confirmations; timeline review; contracted-vendor coordination; rehearsal only when scoped; up to 10 hours on the wedding day; one lead coordinator. A written scope and agreement are required.','starting_at',1250,true,10),
('signature-planning','The Signature','Guided planning and coordination.','Complete portal; six consultations; budget management; vendor research and selection assistance; design direction and mood board; milestones; event timeline; vendor communications; final review and Wedding Management services. Proposal and signed agreement required.','starting_at',2500,true,20),
('estate-planning','The Estate','Comprehensive wedding planning.','Complete portal; vision consultation; budget; venue and vendor sourcing; design; planning and scheduling; guest hospitality; wedding party; vendor communication; timeline; rehearsal; up to 10 hours of day-of management. Proposal and signed agreement required.','starting_at',4500,true,30),
('simple-officiating','Simple officiating','Ceremony officiating inquiry.','Starting price only. Legal authority, location, availability, and scope must be verified before booking.','starting_at',250,true,40),
('personalized-ceremony','Personalized ceremony and officiating','A personalized ceremony inquiry.','Starting price only. Legal authority, location, availability, writing, and scope must be verified before booking.','starting_at',350,true,50),
('elopement-planning','Elopement planning','Planning for an intimate elopement.','Starting price; location and scope confirmed in proposal.','starting_at',750,true,60),
('micro-wedding-planning','Micro-wedding planning','Planning for a smaller celebration.','Starting price; location and scope confirmed in proposal.','starting_at',1250,true,70),
('vow-renewal','Vow renewal ceremony','A celebration to renew your vows.','Starting price; location, ceremony and scope confirmed before booking.','starting_at',300,true,80),
('destination-planning','Destination wedding planning','Planning for a celebration away from home.','Starting price; travel, location, guest needs and vendor scope confirmed in proposal.','starting_at',6000,true,90),
('guest-hospitality','Guest hospitality and concierge','Thoughtful support for your guests.','Custom quote after details and scope are reviewed.','quote',null,true,100),
('addon-consultation','Additional planning consultation · 60 minutes','One additional 60-minute consultation.','Available only when agreed in a written scope.','fixed',75,true,110),
('addon-vendor-research','Additional vendor research category','Research for one additional category.','Available only when agreed in a written scope.','fixed',100,true,120),
('addon-custom-website','Custom wedding website design','Bespoke wedding website design.','Only offered where not included in the purchased package; scope confirmed before purchase.','fixed',149,true,130),
('addon-premium-theme','Premium website theme','Optional premium theme.','Only offered where not included in the purchased package.','fixed',19,true,140),
('addon-domain-setup','Custom domain setup','Help setting up a custom domain.','Domain registration and third-party costs are not included.','fixed',19,true,150),
('addon-portal-access','Extended interactive portal access · six months','Optional six-month interactive access extension.','Only if eligible and purchased package does not include it.','fixed',19,true,160),
('addon-coordination-hour','Additional wedding-day coordination hour','One additional coordination hour.','Requires availability and written scope.','fixed',100,true,170),
('addon-stationery','Custom stationery design','Design support for custom stationery.','Starting price; printing and shipping are separate unless stated.','starting_at',35,true,180),
('addon-welcome-package','Guest welcome package planning','Planning support for guest welcome packages.','Starting price; physical goods and shipping are separate unless stated.','starting_at',100,true,190),
('addon-additional-coordinator','Additional coordinator','Additional event staffing.','Custom quote based on staffing needs and availability.','quote',null,true,200),
('addon-additional-event','Additional event planning','Planning for an additional event.','Custom quote based on event scope.','quote',null,true,210)
on conflict(service_key) do update set title=excluded.title,summary=excluded.summary,description=excluded.description,pricing_mode=excluded.pricing_mode,price_amount=excluded.price_amount,is_published=excluded.is_published,sort_order=excluded.sort_order,updated_at=now();
