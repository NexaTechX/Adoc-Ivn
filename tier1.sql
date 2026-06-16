-- ============================================================
-- Adoc Inventory — TIER 1 database update
-- Run ONCE in Supabase: Dashboard -> SQL Editor -> New query
-- -> paste all -> Run. Safe to run again (uses "if not exists").
-- Adds: customer credit limit, logged stock adjustments.
-- ============================================================

-- 1) Customer credit limit (0 = no limit) -----------------------------
alter table customers add column if not exists credit_limit numeric default 0;

-- 2) Stock adjustments log (damage / theft / expiry / recount) ---------
create table if not exists stock_adjustments(
  id uuid primary key default gen_random_uuid(),
  product_id uuid references products(id) on delete set null,
  delta numeric not null,             -- negative = removed, positive = added
  reason text,
  created_by text,
  created_at timestamptz default now()
);

alter table stock_adjustments enable row level security;
drop policy if exists staff_all on stock_adjustments;
create policy staff_all on stock_adjustments for all to authenticated using (true) with check (true);

-- 3) Apply + record a stock adjustment atomically ---------------------
-- SECURITY DEFINER so Staff can record shrinkage even after roles are
-- locked down in Tier 3 (they will not have direct product-edit rights).
create or replace function adjust_stock_logged(pid uuid, delta numeric, reason text, p_by text default null)
  returns void language plpgsql security definer set search_path = public as $$
begin
  update products set stock = stock + delta where id = pid;
  insert into stock_adjustments(product_id, delta, reason, created_by)
  values (pid, delta, reason, p_by);
end;
$$;

grant execute on function adjust_stock_logged(uuid, numeric, text, text) to authenticated;
