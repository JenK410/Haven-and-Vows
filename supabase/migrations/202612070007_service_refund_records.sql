alter table public.payment_refunds alter column order_id drop not null;
alter table public.payment_refunds add column if not exists service_proposal_id uuid references public.service_proposals(id) on delete restrict;
alter table public.payment_refunds drop constraint if exists payment_refunds_one_target_check;
alter table public.payment_refunds add constraint payment_refunds_one_target_check
  check (num_nonnulls(order_id,service_proposal_id)=1);
create index if not exists payment_refunds_service_proposal_idx on public.payment_refunds(service_proposal_id);

alter table public.service_proposals drop constraint if exists service_proposals_status_check;
alter table public.service_proposals add constraint service_proposals_status_check
  check (status in ('draft','sent','accepted','declined','expired','paid','refunded'));

create or replace function public.record_service_refund(p_event_id text,p_event_type text,p_refund_id text,p_payment_intent_id text,p_amount_total bigint,p_refund_status text,p_order_id uuid,p_proposal_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare affected integer; total_refunded numeric(10,2); expected_order_id uuid; expected_proposal_id uuid;
begin
  insert into public.payment_events(provider_event_id,event_type) values(p_event_id,p_event_type) on conflict(provider_event_id) do nothing;
  if not found then return true; end if;
  if (p_order_id is null)=(p_proposal_id is null) or p_amount_total<1 then raise exception 'invalid refund event'; end if;
  update public.payment_refunds set status=case p_refund_status when 'succeeded' then 'succeeded' when 'failed' then 'failed' when 'canceled' then 'cancelled' else 'pending' end
  where provider_refund_id=p_refund_id and order_id is not distinct from p_order_id and service_proposal_id is not distinct from p_proposal_id and amount=round(p_amount_total::numeric/100,2);
  get diagnostics affected = row_count;
  if affected=0 then raise exception 'refund record not found'; end if;
  if p_order_id is not null then
    select coalesce(sum(amount),0) into total_refunded from public.payment_refunds where order_id=p_order_id and status='succeeded';
    update public.orders set status=case when total_refunded>=amount then 'refunded'::public.order_status else status end,refunded_at=case when total_refunded>=amount then coalesce(refunded_at,now()) else refunded_at end,updated_at=now() where id=p_order_id and provider_payment_intent_id=p_payment_intent_id;
  else
    select coalesce(sum(amount),0) into total_refunded from public.payment_refunds where service_proposal_id=p_proposal_id and status='succeeded';
    update public.service_proposals set status=case when total_refunded>=total_amount then 'refunded' else status end,updated_at=now() where id=p_proposal_id and stripe_payment_intent_id=p_payment_intent_id;
  end if;
  update public.payment_events set processed_at=now(),processing_error=null where provider_event_id=p_event_id;
  return true;
end; $$;
revoke all on function public.record_service_refund(text,text,text,text,bigint,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.record_service_refund(text,text,text,text,bigint,text,uuid,uuid) to service_role;
