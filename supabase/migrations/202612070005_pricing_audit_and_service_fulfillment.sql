create or replace function private.audit_pricing_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='INSERT' then
    insert into public.pricing_audit_log(actor_user_id,table_name,record_key,before_values,after_values)
    values(auth.uid(),tg_table_name,coalesce(to_jsonb(new)->>'product_key',to_jsonb(new)->>'service_key',to_jsonb(new)->>'id'),'{}'::jsonb,to_jsonb(new));
    return new;
  end if;
  if to_jsonb(old) is distinct from to_jsonb(new) then
    insert into public.pricing_audit_log(actor_user_id,table_name,record_key,before_values,after_values)
    values(auth.uid(),tg_table_name,coalesce(to_jsonb(new)->>'product_key',to_jsonb(new)->>'service_key',to_jsonb(new)->>'id'),to_jsonb(old),to_jsonb(new));
  end if;
  return new;
end; $$;
revoke all on function private.audit_pricing_change() from public, anon, authenticated;
drop trigger if exists portal_product_pricing_audit on public.portal_products;
create trigger portal_product_pricing_audit after insert or update on public.portal_products
for each row execute function private.audit_pricing_change();
drop trigger if exists service_catalog_pricing_audit on public.service_catalog;
create trigger service_catalog_pricing_audit after insert or update on public.service_catalog
for each row execute function private.audit_pricing_change();

alter table public.service_proposals
  add column if not exists fulfillment_status text not null default 'not_started'
    check (fulfillment_status in ('not_started','in_progress','fulfilled','cancelled')),
  add column if not exists fulfillment_notes text,
  add column if not exists fulfilled_at timestamptz;
