create table if not exists public.private_wedding_book_records (
 key text primary key,
 data jsonb not null,
 revision integer not null default 0 check (revision >= 0)
);
alter table public.private_wedding_book_records enable row level security;
revoke all on public.private_wedding_book_records from anon, authenticated;
grant all on public.private_wedding_book_records to service_role;
