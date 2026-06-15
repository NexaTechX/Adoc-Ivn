-- ============================================================
-- Adoc Inventory — Supabase setup
-- Run this ONCE in your Supabase project:
--   Dashboard -> SQL Editor -> New query -> paste all -> Run.
-- Safe to run again; it uses "if not exists".
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- Tables ----------
create table if not exists products(
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku text, category text, unit text,
  cost numeric default 0, price numeric default 0,
  stock numeric default 0, reorder numeric default 0,
  created_at timestamptz default now()
);

create table if not exists customers(
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text, email text, address text,
  created_at timestamptz default now()
);

create table if not exists suppliers(
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text, email text, address text,
  created_at timestamptz default now()
);

create table if not exists sales(
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null,
  date date not null default current_date,
  customer_id uuid references customers(id) on delete set null,
  subtotal numeric default 0, discount numeric default 0,
  total numeric default 0, paid numeric default 0,
  note text, created_by text,
  created_at timestamptz default now()
);

create table if not exists sale_items(
  id uuid primary key default gen_random_uuid(),
  sale_id uuid references sales(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  name text, unit text, price numeric default 0, qty numeric default 0
);

create table if not exists purchases(
  id uuid primary key default gen_random_uuid(),
  ref text, date date default current_date,
  product_id uuid references products(id) on delete set null,
  supplier_id uuid references suppliers(id) on delete set null,
  qty numeric default 0, cost numeric default 0, created_by text,
  created_at timestamptz default now()
);

create table if not exists settings(
  id int primary key default 1,
  company text default 'My Wholesale Co.',
  address text, phone text, email text
);
insert into settings(id) values (1) on conflict (id) do nothing;

-- ---------- Atomic invoice / receipt numbers ----------
create sequence if not exists inv_seq start 1;
create sequence if not exists rcp_seq start 1;

create or replace function next_invoice_no() returns text
  language sql security definer set search_path = public as $$
  select 'INV-' || lpad(nextval('inv_seq')::text, 4, '0');
$$;

create or replace function next_receipt_no() returns text
  language sql security definer set search_path = public as $$
  select 'RCP-' || lpad(nextval('rcp_seq')::text, 4, '0');
$$;

-- ---------- Atomic stock change (avoids race conditions) ----------
create or replace function adjust_stock(pid uuid, delta numeric) returns void
  language sql as $$
  update products set stock = stock + delta where id = pid;
$$;

-- ---------- Row Level Security ----------
-- Any logged-in staff member can read/write everything.
-- Anyone NOT logged in is fully blocked. (Single-business app.)
do $$
declare t text;
begin
  foreach t in array array['products','customers','suppliers','sales','sale_items','purchases','settings']
  loop
    execute format('alter table %I enable row level security;', t);
    execute format('drop policy if exists staff_all on %I;', t);
    execute format('create policy staff_all on %I for all to authenticated using (true) with check (true);', t);
  end loop;
end $$;

grant execute on function next_invoice_no() to authenticated;
grant execute on function next_receipt_no() to authenticated;
grant execute on function adjust_stock(uuid, numeric) to authenticated;

-- ---------- Staff profiles (for staff management / roles, expandable) ----------
-- NOTE: passwords are NOT stored here. Supabase Auth keeps them encrypted in
-- auth.users. This table holds profile + role info linked to each login.
create table if not exists staff(
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  role text default 'Staff',          -- 'Admin' | 'Manager' | 'Staff'
  active boolean default true,
  created_at timestamptz default now()
);

alter table staff enable row level security;
drop policy if exists staff_all on staff;
create policy staff_all on staff for all to authenticated using (true) with check (true);

-- Auto-create a staff profile whenever a new login is created
create or replace function handle_new_user() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  insert into public.staff (id, email, full_name, role)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    case when new.email = 'adocgroup@gmail.com' then 'Admin' else 'Staff' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- Backfill profiles for any logins that already exist
insert into public.staff (id, email, full_name, role)
select u.id, u.email,
       coalesce(u.raw_user_meta_data->>'full_name', u.email),
       case when u.email = 'adocgroup@gmail.com' then 'Admin' else 'Staff' end
from auth.users u
on conflict (id) do nothing;

-- ---------- Admin-only: delete a staff login ----------
-- Only a user whose staff.role = 'Admin' may delete, and never themselves.
create or replace function delete_staff(target uuid) returns void
  language plpgsql security definer set search_path = public, auth as $$
begin
  if not exists (select 1 from public.staff where id = auth.uid() and role = 'Admin') then
    raise exception 'Only an admin can remove staff';
  end if;
  if target = auth.uid() then
    raise exception 'You cannot delete your own account';
  end if;
  delete from auth.users where id = target;   -- cascades to staff + identities
end $$;

grant execute on function delete_staff(uuid) to authenticated;

-- ============================================================
-- Role-based security (RLS) — enforces roles at the database level.
-- Roles read from staff.role: 'Admin' | 'Manager' | 'Staff'.
-- This replaces the blanket "staff_all" policies created above.
-- ============================================================
create or replace function my_role() returns text
  language sql stable security definer set search_path = public as $$
  select role from public.staff where id = auth.uid();
$$;
grant execute on function my_role() to authenticated;

-- Stock changes go through a controlled function so Staff can sell
-- (reduce stock) without gaining direct edit rights on products.
create or replace function adjust_stock(pid uuid, delta numeric) returns void
  language sql security definer set search_path = public as $$
  update products set stock = stock + delta where id = pid;
$$;
grant execute on function adjust_stock(uuid, numeric) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['products','customers','suppliers','sales','sale_items','purchases','settings','staff']
  loop
    execute format('alter table %I enable row level security;', t);
    execute format('drop policy if exists staff_all on %I;', t);
  end loop;
end $$;

-- PRODUCTS: everyone views; only Admin/Manager change
drop policy if exists products_sel on products;
drop policy if exists products_ins on products;
drop policy if exists products_upd on products;
drop policy if exists products_del on products;
create policy products_sel on products for select to authenticated using (true);
create policy products_ins on products for insert to authenticated with check (my_role() in ('Admin','Manager'));
create policy products_upd on products for update to authenticated using (my_role() in ('Admin','Manager')) with check (my_role() in ('Admin','Manager'));
create policy products_del on products for delete to authenticated using (my_role() in ('Admin','Manager'));

-- CUSTOMERS: all roles full access
drop policy if exists customers_all on customers;
create policy customers_all on customers for all to authenticated using (true) with check (true);

-- SUPPLIERS: Admin/Manager only
drop policy if exists suppliers_mgr on suppliers;
create policy suppliers_mgr on suppliers for all to authenticated using (my_role() in ('Admin','Manager')) with check (my_role() in ('Admin','Manager'));

-- PURCHASES: Admin/Manager only
drop policy if exists purchases_mgr on purchases;
create policy purchases_mgr on purchases for all to authenticated using (my_role() in ('Admin','Manager')) with check (my_role() in ('Admin','Manager'));

-- SALES: all view/create/record-payment; only Admin/Manager delete
drop policy if exists sales_sel on sales;
drop policy if exists sales_ins on sales;
drop policy if exists sales_upd on sales;
drop policy if exists sales_del on sales;
create policy sales_sel on sales for select to authenticated using (true);
create policy sales_ins on sales for insert to authenticated with check (true);
create policy sales_upd on sales for update to authenticated using (true) with check (true);
create policy sales_del on sales for delete to authenticated using (my_role() in ('Admin','Manager'));

-- SALE ITEMS: view + add (deletion cascades when a sale is deleted)
drop policy if exists sale_items_sel on sale_items;
drop policy if exists sale_items_ins on sale_items;
create policy sale_items_sel on sale_items for select to authenticated using (true);
create policy sale_items_ins on sale_items for insert to authenticated with check (true);

-- SETTINGS: everyone reads (needed on invoices); only Admin edits
drop policy if exists settings_sel on settings;
drop policy if exists settings_upd on settings;
create policy settings_sel on settings for select to authenticated using (true);
create policy settings_upd on settings for update to authenticated using (my_role() = 'Admin') with check (my_role() = 'Admin');

-- STAFF: everyone reads the list; only Admin adds/edits/removes
drop policy if exists staff_sel on staff;
drop policy if exists staff_ins on staff;
drop policy if exists staff_upd on staff;
drop policy if exists staff_del on staff;
create policy staff_sel on staff for select to authenticated using (true);
create policy staff_ins on staff for insert to authenticated with check (my_role() = 'Admin');
create policy staff_upd on staff for update to authenticated using (my_role() = 'Admin') with check (my_role() = 'Admin');
create policy staff_del on staff for delete to authenticated using (my_role() = 'Admin');

-- Done. The admin login is provisioned by the app on first sign-in;
-- its profile lands in the staff table automatically.
