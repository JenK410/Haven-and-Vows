alter table private.service_inquiry_rate_events
  add column if not exists id uuid default gen_random_uuid();
update private.service_inquiry_rate_events set id=gen_random_uuid() where id is null;
alter table private.service_inquiry_rate_events alter column id set not null;
do $$ begin
  if not exists(select 1 from pg_constraint where conname='service_inquiry_rate_events_pkey' and conrelid='private.service_inquiry_rate_events'::regclass) then
    alter table private.service_inquiry_rate_events add constraint service_inquiry_rate_events_pkey primary key(id);
  end if;
end $$;

do $$ begin
  if not exists(select 1 from pg_constraint where conname='portal_products_promotion_window_check' and conrelid='public.portal_products'::regclass) then
    alter table public.portal_products add constraint portal_products_promotion_window_check
      check(promotion_starts_at is null or promotion_ends_at is null or promotion_ends_at>=promotion_starts_at);
  end if;
  if not exists(select 1 from pg_constraint where conname='portal_products_intro_not_above_standard_check' and conrelid='public.portal_products'::regclass) then
    alter table public.portal_products add constraint portal_products_intro_not_above_standard_check
      check(promotional_price_amount<=regular_price_amount);
  end if;
end $$;
