-- ============================================================
-- Adoc Inventory — TIER 3 database update
-- Run ONCE in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to run again. Adds: void columns, audit log + triggers,
-- daily cash-close table, and role-based security on the NEW tables.
-- Relies on the my_role() helper already created by supabase-setup.sql.
-- ============================================================

-- 0) Role helper (idempotent — identical to setup; included so this
--    file works even if the role section of setup was not run).
create or replace function my_role() returns text
  language sql stable security definer set search_path = public as $$
  select role from public.staff where id = auth.uid();
$$;
grant execute on function my_role() to authenticated;

-- 1) Void instead of delete for sales --------------------------------
alter table sales add column if not exists voided_at  timestamptz;
alter table sales add column if not exists voided_by  text;

-- 2) Daily cash close / reconciliation -------------------------------
create table if not exists shifts(
  id uuid primary key default gen_random_uuid(),
  date date not null default current_date,
  expected numeric default 0,
  counted  numeric default 0,
  variance numeric default 0,
  note text,
  closed_by text,
  created_at timestamptz default now()
);
alter table shifts enable row level security;
drop policy if exists staff_all on shifts;
create policy shifts_mgr on shifts for all to authenticated
  using (my_role() in ('Admin','Manager')) with check (my_role() in ('Admin','Manager'));

-- 3) Audit log -------------------------------------------------------
create table if not exists audit_log(
  id uuid primary key default gen_random_uuid(),
  at timestamptz default now(),
  actor text, action text, tbl text, row_id text,
  data jsonb, old_data jsonb
);
alter table audit_log enable row level security;
drop policy if exists staff_all on audit_log;
drop policy if exists audit_sel on audit_log;
-- Only Admin can read. Inserts come from the SECURITY DEFINER trigger
-- below (table owner), so no insert policy is needed and users cannot
-- forge entries directly.
create policy audit_sel on audit_log for select to authenticated using (my_role() = 'Admin');

create or replace function audit_row() returns trigger
  language plpgsql security definer set search_path = public as $$
declare actor text;
begin
  actor := coalesce((select full_name from staff where id = auth.uid()),
                    auth.jwt() ->> 'email', 'system');
  if (tg_op = 'DELETE') then
    insert into audit_log(actor, action, tbl, row_id, old_data)
    values (actor, 'DELETE', tg_table_name, old.id::text, to_jsonb(old));
    return old;
  elsif (tg_op = 'UPDATE') then
    insert into audit_log(actor, action, tbl, row_id, old_data, data)
    values (actor, 'UPDATE', tg_table_name, new.id::text, to_jsonb(old), to_jsonb(new));
    return new;
  else
    insert into audit_log(actor, action, tbl, row_id, data)
    values (actor, 'INSERT', tg_table_name, new.id::text, to_jsonb(new));
    return new;
  end if;
end;
$$;

do $$ declare t text; begin
  foreach t in array array['products','sales','purchases','staff','purchase_orders','stock_adjustments'] loop
    execute format('drop trigger if exists audit_t on %I;', t);
    execute format('create trigger audit_t after insert or update or delete on %I for each row execute function audit_row();', t);
  end loop;
end $$;

-- 4) Apply the role model to the tables added in Tier 1 & 2 ----------
-- Read = any signed-in staff; write = Admin/Manager only (same as products).
do $$ declare t text; begin
  foreach t in array array['stock_adjustments','purchase_orders','po_items'] loop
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
