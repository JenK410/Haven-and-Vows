create or replace function private.set_portal_product_effective_price()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.price_amount := case
    when new.promotion_enabled
      and (new.promotion_starts_at is null or new.promotion_starts_at <= now())
      and (new.promotion_ends_at is null or new.promotion_ends_at >= now())
    then new.promotional_price_amount
    else new.regular_price_amount
  end;
  return new;
end; $$;
revoke all on function private.set_portal_product_effective_price() from public, anon, authenticated;
drop trigger if exists portal_products_set_effective_price on public.portal_products;
create trigger portal_products_set_effective_price
before insert or update of regular_price_amount,promotional_price_amount,promotion_enabled,promotion_starts_at,promotion_ends_at
on public.portal_products for each row execute function private.set_portal_product_effective_price();

update public.portal_products set
  name='The Complete',
  description='One-time wedding portal license for one wedding. Interactive access through 90 days after the wedding, followed by read-only archive access. Wedding data is not deleted when interactive access ends.',
  included_features='["Complete wedding planning dashboard","Comprehensive checklist","Budget and expense tracking","Guest list and household management","Digital invitations","RSVP management","Wedding website builder and publishing","Seating charts and floor plans","Vendor organizer","Wedding party management","Multi-event scheduling","Travel and hospitality organizer","Inspiration and design studio","Ceremony planning studio","Wedding-day command center","Collaborator access","Document storage","Data exports","Post-wedding read-only archive"]'::jsonb
where product_key='complete-wedding-planning-portal';

create or replace function public.is_current_user_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_admin();
$$;
revoke all on function public.is_current_user_admin() from public, anon;
grant execute on function public.is_current_user_admin() to authenticated;

insert into public.service_agreement_templates(template_key,title,version,terms,is_active)
values('professional-default','Professional services agreement','draft-1','{"services_included":"","services_excluded":"","consultation_count":"","planning_period":"","event_count":"","guest_count_range":"","coordination_hours":"","travel_radius":"","additional_staffing":"","overtime_charges":"","travel_and_accommodation":"","payment_schedule":"","cancellation":"","rescheduling":"","refund_terms":"","vendor_payment_responsibilities":"","liability":""}'::jsonb,false)
on conflict(template_key) do nothing;
