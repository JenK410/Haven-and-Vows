create or replace function public.accept_public_service_proposal(p_token_hash text,p_signed_name text,p_ip_digest text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare proposal public.service_proposals%rowtype; customer_email text;
begin
  if length(trim(p_signed_name)) not between 2 and 120 or p_ip_digest !~ '^[a-f0-9]{64}$' then raise exception 'invalid acceptance'; end if;
  select * into proposal from public.service_proposals where public_token_hash=p_token_hash and status in ('sent','accepted') and (expires_at is null or expires_at>now()) for update;
  if not found then raise exception 'proposal unavailable'; end if;
  if proposal.status='sent' then
    update public.service_proposals set status='accepted',accepted_at=now(),signed_name=trim(p_signed_name),acceptance_ip_digest=p_ip_digest,updated_at=now() where id=proposal.id;
  elsif proposal.signed_name is distinct from trim(p_signed_name) then
    raise exception 'acceptance name mismatch';
  end if;
  select email into customer_email from public.service_inquiries where id=proposal.inquiry_id;
  return jsonb_build_object('id',proposal.id,'proposal_number',proposal.proposal_number,'amount',proposal.total_amount,'currency',proposal.currency_code,'agreement_text',proposal.agreement_text,'agreement_version',proposal.agreement_version,'email',customer_email,'existing_session_id',proposal.stripe_checkout_session_id);
end; $$;
revoke all on function public.accept_public_service_proposal(text,text,text) from public, anon, authenticated;
grant execute on function public.accept_public_service_proposal(text,text,text) to service_role;

create or replace function public.clear_service_proposal_checkout(p_proposal_id uuid,p_session_id text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.service_proposals set stripe_checkout_session_id=null,updated_at=now()
  where id=p_proposal_id and stripe_checkout_session_id=p_session_id and status='accepted';
  return found;
end; $$;
revoke all on function public.clear_service_proposal_checkout(uuid,text) from public, anon, authenticated;
grant execute on function public.clear_service_proposal_checkout(uuid,text) to service_role;
