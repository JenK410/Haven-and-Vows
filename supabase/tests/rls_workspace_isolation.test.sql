begin;
select plan(25);

-- Isolated fixtures: owner A, project owner B, and a non-member.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001','authenticated','authenticated','rls-owner-a@example.test','',now(),'{}','{}',now(),now()),
  ('10000000-0000-4000-8000-000000000002','authenticated','authenticated','rls-viewer-b@example.test','',now(),'{}','{}',now(),now()),
  ('10000000-0000-4000-8000-000000000003','authenticated','authenticated','rls-outsider-c@example.test','',now(),'{}','{}',now(),now());

insert into public.wedding_projects (id, owner_id, display_name)
values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Project A'),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Project B');

insert into public.wedding_members (wedding_id, user_id, role, invited_by, accepted_at)
values ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','viewer','10000000-0000-4000-8000-000000000001',now());

insert into public.planning_tasks (id, wedding_id, title)
values
  ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','A private task'),
  ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','Another couple task');

insert into public.portal_products (
  id, product_key, name, description, price_amount, currency_code,
  billing_type, access_days_after_event, is_published
) values (
  '40000000-0000-4000-8000-000000000001','test-portal-license','Test license','Isolated database test product',149,'USD','one_time',90,false
);
insert into public.orders (id, buyer_user_id, wedding_id, product_id, status, amount, currency_code)
values ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','paid',149,'USD');
insert into public.portal_licenses (id, order_id, wedding_id, status, starts_at)
values ('60000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','active',now());

insert into public.wedding_websites (id,wedding_id,slug,draft_content)
values ('70000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','project-a','{"story":"private draft"}');
insert into public.wedding_site_publications (id,wedding_id,website_id,slug,content)
values ('80000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000001','project-a','{"headline":"A & B"}');

insert into public.guests (id,wedding_id,first_name) values
  ('90000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Guest One'),
  ('90000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','Guest Two');
insert into public.seating_plans (id,wedding_id,name) values
  ('91000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Test reception');
insert into public.seating_tables (id,wedding_id,plan_id,name,capacity) values
  ('92000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','One seat table',1),
  ('92000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','Second table',4);

select lives_ok(
  $$insert into public.seating_assignments (wedding_id,plan_id,guest_id,table_id) values ('20000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','90000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001')$$,
  'first seating assignment fits table capacity'
);
select throws_ok(
  $$insert into public.seating_assignments (wedding_id,plan_id,guest_id,table_id) values ('20000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','90000000-0000-4000-8000-000000000002','92000000-0000-4000-8000-000000000001')$$,
  'P0001', null, 'database rejects seating assignments beyond table capacity'
);
select throws_ok(
  $$insert into public.seating_assignments (wedding_id,plan_id,guest_id,table_id) values ('20000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','90000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000002')$$,
  '23505', null, 'database rejects assigning the same guest twice in one plan'
);
select is((select assigned_count from public.seating_tables where id='92000000-0000-4000-8000-000000000001'),1,'failed assignments do not corrupt the table occupancy counter');

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((select count(*)::int from public.planning_tasks where id='30000000-0000-4000-8000-000000000001'),1,'owner can read a task in their project');
select is((select count(*)::int from public.planning_tasks where id='30000000-0000-4000-8000-000000000002'),0,'owner cannot read another project task');
select throws_ok(
  $$insert into public.planning_tasks (wedding_id,title) values ('20000000-0000-4000-8000-000000000001','unpaid plan write')$$,
  '42501', null, 'setup project cannot write planning modules before paid access'
);

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is((select count(*)::int from public.planning_tasks where id='30000000-0000-4000-8000-000000000001'),1,'accepted viewer can read a shared project task');
select is((with changed as (update public.planning_tasks set title='tampered' where id='30000000-0000-4000-8000-000000000001' returning id) select count(*)::int from changed),0,'viewer cannot update a shared project task');

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select is((select count(*)::int from public.planning_tasks),0,'non-member cannot read project tasks');
select throws_ok(
  $$insert into public.planning_tasks (wedding_id,title) values ('20000000-0000-4000-8000-000000000001','unauthorized')$$,
  '42501', null, 'non-member cannot create a task in another project'
);

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select lives_ok(
  $$insert into public.planning_tasks (wedding_id,title) values ('20000000-0000-4000-8000-000000000002','starter checklist task')$$,
  'Starter owner can create a basic checklist task'
);
select throws_ok(
  $$insert into public.vendors (wedding_id,business_name,category) values ('20000000-0000-4000-8000-000000000002','blocked vendor','other')$$,
  '42501', null, 'Starter owner cannot write Complete-only vendor management'
);
select throws_ok(
  $$insert into public.seating_plans (wedding_id,name) values ('20000000-0000-4000-8000-000000000002','blocked layout')$$,
  '42501', null, 'Starter owner cannot write Complete-only seating plans'
);

reset role;
update public.wedding_projects
set access_state='active', wedding_date='2026-04-01', timezone='America/Chicago'
where id='20000000-0000-4000-8000-000000000001';
select ok((select access_expires_at <= now() from public.wedding_projects where id='20000000-0000-4000-8000-000000000001'),'event-date trigger computes an elapsed access window');
select is(
  (select l.access_expires_at from public.portal_licenses l where l.id='60000000-0000-4000-8000-000000000001'),
  (select p.access_expires_at from public.wedding_projects p where p.id='20000000-0000-4000-8000-000000000001'),
  'project and active license access windows stay in sync'
);
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((with changed as (update public.planning_tasks set title='expired edit' where id='30000000-0000-4000-8000-000000000001' returning id) select count(*)::int from changed),0,'expired license makes the project read-only');
select is((select count(*)::int from public.planning_tasks where id='30000000-0000-4000-8000-000000000001'),1,'expired project data remains available to its owner as an archive');
select throws_ok(
  $$update public.wedding_projects set access_state='active' where id='20000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'client cannot grant its own paid access'
);

reset role;
update public.wedding_projects set access_state='suspended' where id='20000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((select count(*)::int from public.planning_tasks where id='30000000-0000-4000-8000-000000000001'),0,'suspended project access is blocked');

reset role;
set local role anon;
select throws_ok(
  $$select * from public.planning_tasks$$,
  '42501', null, 'anonymous visitors cannot query private planning records'
);
select is((select count(*)::int from public.wedding_site_publications where slug='project-a'),1,'anonymous visitors can read the published wedding page');
select throws_ok(
  $$select draft_content from public.wedding_websites$$,
  '42501', null, 'anonymous visitors cannot read private website drafts'
);
select throws_ok(
  $$select * from public.guest_invitation_tokens$$,
  '42501', null, 'anonymous visitors cannot read invitation token hashes'
);
select throws_ok(
  $$select public.submit_guest_rsvp(repeat('a',64),'accepted',null,null,null)$$,
  '42501', null, 'anonymous visitors cannot bypass the server RSVP submission endpoint'
);

reset role;
select * from finish();
rollback;
