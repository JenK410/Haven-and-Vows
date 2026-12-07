alter table public.wedding_projects
  add column if not exists pricing_onboarding_completed_at timestamptz;

-- Existing couples have already completed setup; only newly created projects should receive this step.
update public.wedding_projects
set pricing_onboarding_completed_at=coalesce(created_at,now())
where pricing_onboarding_completed_at is null;

grant update (pricing_onboarding_completed_at) on public.wedding_projects to authenticated;
