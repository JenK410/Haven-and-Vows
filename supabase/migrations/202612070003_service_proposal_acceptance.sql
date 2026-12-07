alter table public.service_proposals
  add column if not exists public_token_hash text unique,
  add column if not exists stripe_checkout_session_id text unique,
  add column if not exists stripe_payment_intent_id text,
  add column if not exists signed_name text,
  add column if not exists acceptance_ip_digest text,
  add column if not exists paid_at timestamptz;

create or replace function public.get_public_service_proposal(p_token_hash text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'proposal_number',p.proposal_number,'package',coalesce(p.scope->>'package_name','Professional planning'),
    'customer_name',i.customer_name,'event_type',i.event_type,'event_date',i.event_date,
    'location',i.location,'scope',p.scope,'amount',p.total_amount,'currency',p.currency_code,
    'agreement_text',p.agreement_text,'agreement_version',p.agreement_version,'expires_at',p.expires_at
  )
  from public.service_proposals p join public.service_inquiries i on i.id=p.inquiry_id
  where p.public_token_hash=p_token_hash and p.status='sent' and (p.expires_at is null or p.expires_at>now())
  limit 1;
$$;
revoke all on function public.get_public_service_proposal(text) from public, anon, authenticated;
grant execute on function public.get_public_service_proposal(text) to service_role;

create or replace function public.accept_public_service_proposal(p_token_hash text,p_signed_name text,p_ip_digest text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare proposal public.service_proposals%rowtype; customer_email text;
begin
  if length(trim(p_signed_name)) not between 2 and 120 or p_ip_digest !~ '^[a-f0-9]{64}$' then raise exception 'invalid acceptance'; end if;
  select * into proposal from public.service_proposals where public_token_hash=p_token_hash and status='sent' and (expires_at is null or expires_at>now()) for update;
  if not found then raise exception 'proposal unavailable'; end if;
  update public.service_proposals set status='accepted',accepted_at=coalesce(accepted_at,now()),signed_name=trim(p_signed_name),acceptance_ip_digest=p_ip_digest,updated_at=now() where id=proposal.id;
  select email into customer_email from public.service_inquiries where id=proposal.inquiry_id;
  return jsonb_build_object('id',proposal.id,'proposal_number',proposal.proposal_number,'amount',proposal.total_amount,'currency',proposal.currency_code,'agreement_text',proposal.agreement_text,'agreement_version',proposal.agreement_version,'email',customer_email,'existing_session_id',proposal.stripe_checkout_session_id);
end; $$;
revoke all on function public.accept_public_service_proposal(text,text,text) from public, anon, authenticated;
grant execute on function public.accept_public_service_proposal(text,text,text) to service_role;

create or replace function public.record_service_proposal_payment(p_event_id text,p_event_type text,p_proposal_id uuid,p_session_id text,p_amount_total bigint,p_currency text,p_payment_intent_id text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare proposal public.service_proposals%rowtype; existing_event uuid;
begin
  insert into public.payment_events(provider_event_id,event_type) values(p_event_id,p_event_type) on conflict(provider_event_id) do nothing;
  if not found then return true; end if;
  select id into existing_event from public.payment_events where provider_event_id=p_event_id;
  select * into proposal from public.service_proposals where id=p_proposal_id and stripe_checkout_session_id=p_session_id for update;
  if not found or proposal.status not in ('accepted','paid') or round(proposal.total_amount*100)::bigint<>p_amount_total or lower(proposal.currency_code)<>lower(p_currency) then
    update public.payment_events set processing_error='Proposal checkout mismatch',processed_at=now() where provider_event_id=p_event_id;
    raise exception 'proposal checkout mismatch';
  end if;
  update public.service_proposals set status='paid',paid_at=coalesce(paid_at,now()),stripe_payment_intent_id=coalesce(p_payment_intent_id,stripe_payment_intent_id),updated_at=now() where id=p_proposal_id;
  update public.payment_events set processed_at=now(),processing_error=null where provider_event_id=p_event_id;
  return true;
end; $$;
revoke all on function public.record_service_proposal_payment(text,text,uuid,text,bigint,text,text) from public, anon, authenticated;
grant execute on function public.record_service_proposal_payment(text,text,uuid,text,bigint,text,text) to service_role;
