-- ============================================================
-- Adoc Inventory — TIER 4 database update
-- Run ONCE in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to run again. Adds: price tiers, returns + credit notes.
-- Relies on the my_role() helper (created by setup / Tier 3).
-- ============================================================

-- 1) Price tiers -----------------------------------------------------
alter table products  add column if not exists price_wholesale   numeric default 0;
alter table products  add column if not exists price_distributor numeric default 0;
alter table customers add column if not exists price_tier text default 'retail';  -- retail | wholesale | distributor

-- 2) Returns + credit-note line items --------------------------------
create table if not exists returns(
  id uuid primary key default gen_random_uuid(),
  credit_no text not null,
  date date not null default current_date,
  customer_id uuid references customers(id) on delete set null,
  sale_id uuid references sales(id) on delete set null,
  total numeric default 0,
  note text,
  created_by text,
  created_at timestamptz default now()
);
create table if not exists return_items(
  id uuid primary key default gen_random_uuid(),
  return_id uuid references returns(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  name text, price numeric default 0, qty numeric default 0
);

-- role model: read = any signed-in staff, write = Admin/Manager
do $$ declare t text; begin
  foreach t in array array['returns','return_items'] loop
    execute format('alter table %I enable row level security;', t);
    execute format('drop policy if exists staff_all on %I;', t);
    execute format('drop policy if exists sel_all on %I;', t);
    execute format('drop policy if exists ins_mgr on %I;', t);
    execute format('drop policy if exists upd_mgr on %I;', t);
    execute format('drop policy if exists del_mgr on %I;', t);
    execute format('create policy sel_all on %I for select to authenticated using (true);', t);
    execute format('create policy ins_mgr on %I for insert to authenticated with check (my_role() in (''Admin'',''Manager''));', t);
    execute format('create policy upd_mgr on %I for update to authenticated using (my_role() in (''Admin'',''Manager'')) with check (my_role() in (''Admin'',''Manager''));', t);
    execute format('create policy del_mgr on %I for delete to authenticated using (my_role() in (''Admin'',''Manager''));', t);
  end loop;
end $$;

-- 3) Credit-note numbers ---------------------------------------------
create sequence if not exists cn_seq start 1;
create or replace function next_credit_no() returns text
  language sql security definer set search_path = public as $$
  select 'CN-' || lpad(nextval('cn_seq')::text, 4, '0');
$$;
grant execute on function next_credit_no() to authenticated;
