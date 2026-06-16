-- ============================================================
-- Adoc Inventory — TIER 2 database update
-- Run ONCE in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to run again. Adds: product barcode, purchase orders + receiving.
-- ============================================================

-- 1) Product barcode --------------------------------------------------
alter table products add column if not exists barcode text;
create index if not exists products_barcode_idx on products(barcode);

-- 2) Purchase orders + line items -------------------------------------
create table if not exists purchase_orders(
  id uuid primary key default gen_random_uuid(),
  po_no text not null,
  supplier_id uuid references suppliers(id) on delete set null,
  date date not null default current_date,
  status text not null default 'draft',     -- draft | sent | received
  note text,
  created_by text,
  received_at timestamptz,
  created_at timestamptz default now()
);
create table if not exists po_items(
  id uuid primary key default gen_random_uuid(),
  po_id uuid references purchase_orders(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  qty numeric default 0,
  cost numeric default 0
);

alter table purchase_orders enable row level security;
alter table po_items enable row level security;
drop policy if exists staff_all on purchase_orders;
drop policy if exists staff_all on po_items;
create policy staff_all on purchase_orders for all to authenticated using (true) with check (true);
create policy staff_all on po_items       for all to authenticated using (true) with check (true);

-- 3) PO numbers -------------------------------------------------------
create sequence if not exists po_seq start 1;
create or replace function next_po_no() returns text
  language sql security definer set search_path = public as $$
  select 'PO-' || lpad(nextval('po_seq')::text, 4, '0');
$$;

-- 4) Receive a PO: bump stock, write purchases history, mark received -
create or replace function receive_po(po_id uuid, p_by text default null)
  returns void language plpgsql security definer set search_path = public as $$
declare
  r   record;
  sup uuid;
  pno text;
begin
  select supplier_id, po_no into sup, pno from purchase_orders where id = po_id;
  for r in select * from po_items where po_items.po_id = receive_po.po_id loop
    update products
       set stock = stock + r.qty,
           cost  = case when r.cost > 0 then r.cost else cost end
     where id = r.product_id;
    insert into purchases(ref, date, product_id, supplier_id, qty, cost, created_by)
    values (pno, current_date, r.product_id, sup, r.qty, r.cost, p_by);
  end loop;
  update purchase_orders set status = 'received', received_at = now() where id = po_id;
end;
$$;

grant execute on function next_po_no() to authenticated;
grant execute on function receive_po(uuid, text) to authenticated;
