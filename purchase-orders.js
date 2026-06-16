/* =================================================================
   Tier 2 — Purchase Orders (draft -> sent -> received)
   A real ordering flow on top of the existing one-line restock. When a
   PO is received, the receive_po RPC bumps stock and writes the existing
   purchases history, so the Purchases page still reflects what arrived.
================================================================= */

/* resilient load — tolerate the tables not existing until Tier 2 SQL is run */
async function loadPOs(){
  try{
    const [po,poi] = await Promise.all([
      sb.from("purchase_orders").select("*").order("created_at"),
      sb.from("po_items").select("*")
    ]);
    if(po.error || poi.error) throw (po.error || poi.error);
    const its={}; (poi.data||[]).forEach(r=>{ (its[r.po_id]=its[r.po_id]||[]).push(
      {id:r.id, productId:r.product_id, qty:num(r.qty), cost:num(r.cost)}); });
    DB.pos = (po.data||[]).map(r=>({id:r.id, poNo:r.po_no, supplierId:r.supplier_id, date:r.date,
      status:r.status, note:r.note, by:r.created_by, receivedAt:r.received_at, items:its[r.id]||[]}));
  }catch(e){ DB.pos=[]; }
}

let poSearch="";
function viewPOs(){
  const list=DB.pos.slice().reverse().filter(po=>matches({a:po.poNo,b:supName(po.supplierId)},poSearch,["a","b"]));
  $view().innerHTML=`
   <div class="toolbar">
     <div class="search"><span>⌕</span><input id="poQ" placeholder="Search PO no. or supplier…" value="${esc(poSearch)}"></div>
     <button class="btn" onclick="newPO()">+ New purchase order</button>
   </div>
   <div class="panel"><div class="panel-body">${poRows(list)}</div></div>`;
  bindSearch("poQ",v=>{poSearch=v;viewPOs();});
}
function poStatusTag(s){
  return s==="received" ? '<span class="tag dark">Received</span>'
       : s==="sent"     ? '<span class="tag warn">Sent</span>'
       :                  '<span class="tag line">Draft</span>';
}
function poRows(list){
  if(!list.length) return emptyState("No purchase orders yet","Create a PO to order stock from a supplier.","+ New purchase order","newPO()");
  return `<table><thead><tr><th>PO</th><th>Date</th><th>Supplier</th><th class="right">Items</th>
      <th class="right">Value</th><th class="center">Status</th><th class="right">Actions</th></tr></thead>
    <tbody>${list.map(po=>{ const tot=po.items.reduce((a,i)=>a+i.qty*i.cost,0);
      return `<tr><td><b>${esc(po.poNo)}</b></td><td class="muted">${fmtDate(po.date)}</td>
        <td>${esc(supName(po.supplierId)||"—")}</td><td class="right num">${po.items.length}</td>
        <td class="right num">${money(tot)}</td><td class="center">${poStatusTag(po.status)}</td>
        <td class="right"><button class="iconbtn" onclick="printPO('${po.id}')">View</button>
          ${po.status==="draft"?`<button class="iconbtn" onclick="sendPO('${po.id}')">Mark sent</button>`:''}
          ${po.status!=="received"?`<button class="iconbtn" onclick="receivePO('${po.id}')">Receive</button>
             <button class="iconbtn" onclick="delPO('${po.id}')">Delete</button>`:''}</td></tr>`;
    }).join("")}</tbody></table>`;
}

let poCart=[];
function newPO(){
  if(!DB.products.length){ toast("Add products first"); go("inventory"); return; }
  poCart=[];
  openModal("New purchase order",poFormHTML(),
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="savePO()">Create PO</button>`, true);
  renderPOCart();
}
function poFormHTML(){
  return `
   <div class="grid2">
     <div class="field"><label>Supplier</label><select id="po_sup"><option value="">—</option>
       ${DB.suppliers.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div>
     <div class="field"><label>Date</label><input id="po_date" type="date" value="${todayISO()}"></div>
   </div>
   <div class="field"><label>Add item</label>
     <div style="display:flex;gap:8px">
       <select id="po_pick" style="flex:1;padding:9px 11px;border:1px solid var(--gray-300);border-radius:8px">
         <option value="">Select a product…</option>
         ${DB.products.map(p=>`<option value="${p.id}">${esc(p.name)} (${qty(p.stock)} in stock)</option>`).join("")}
       </select>
       <button class="btn" type="button" onclick="poAdd()">Add</button>
     </div>
   </div>
   <div id="poCartWrap"></div>
   <div class="field" style="margin-top:10px"><label>Note (optional)</label><input id="po_note" placeholder="e.g. deliver to main store"></div>`;
}
function poAdd(){
  const id=val("po_pick"); if(!id) return;
  if(poCart.find(i=>i.productId===id)) return toast("Already on this PO");
  const p=prod(id); poCart.push({productId:id,name:p.name,qty:1,cost:p.cost||0});
  document.getElementById("po_pick").value=""; renderPOCart();
}
function renderPOCart(){
  const wrap=document.getElementById("poCartWrap"); if(!wrap) return;
  if(!poCart.length){ wrap.innerHTML=`<div class="muted" style="padding:14px 2px;font-size:13px">No items added yet.</div>`; return; }
  wrap.innerHTML=`<table class="li-table"><thead><tr>
      <th>Item</th><th class="center" style="width:90px">Qty</th><th class="right" style="width:110px">Unit cost</th>
      <th class="right" style="width:110px">Amount</th><th style="width:30px"></th></tr></thead>
    <tbody>${poCart.map((i,ix)=>`<tr><td><b>${esc(i.name)}</b></td>
      <td class="center"><input type="number" min="1" step="1" value="${i.qty}" style="width:64px;text-align:center" onchange="poCart[${ix}].qty=Math.max(1,Math.floor(+this.value||1));renderPOCart()"></td>
      <td class="right"><input type="number" min="0" step="0.01" value="${i.cost}" style="width:90px;text-align:right" onchange="poCart[${ix}].cost=+this.value||0;renderPOCart()"></td>
      <td class="right num">${money(i.qty*i.cost)}</td>
      <td class="center"><button class="iconbtn" onclick="poCart.splice(${ix},1);renderPOCart()">×</button></td></tr>`).join("")}
      <tr class="grand"><td></td><td></td><td class="right"><b>Total</b></td>
        <td class="right num"><b>${money(poCart.reduce((a,i)=>a+i.qty*i.cost,0))}</b></td><td></td></tr></tbody></table>`;
}
async function savePO(){
  if(!poCart.length) return toast("Add at least one item");
  try{
    const {data:poNo}=await chk(sb.rpc("next_po_no"));
    const {data:rows}=await chk(sb.from("purchase_orders").insert({
      po_no:poNo, supplier_id:val("po_sup")||null, date:val("po_date")||todayISO(),
      status:"draft", note:val("po_note").trim(), created_by:SESSION.name }).select());
    const poId=rows[0].id;
    await chk(sb.from("po_items").insert(poCart.map(i=>({po_id:poId, product_id:i.productId, qty:i.qty, cost:i.cost}))));
    closeModal(); toast("Purchase order "+poNo+" created"); await refresh();
  }catch(e){ fail(e); }
}
async function sendPO(id){
  try{ await chk(sb.from("purchase_orders").update({status:"sent"}).eq("id",id)); toast("Marked as sent"); await refresh(); }
  catch(e){ fail(e); }
}
function receivePO(id){
  const po=DB.pos.find(x=>x.id===id); if(!po) return;
  openModal("Receive purchase order",
    `<p style="margin:0 0 4px">Receive all items on <b>${esc(po.poNo)}</b> into stock?</p>
     <p class="muted" style="font-size:12px">Stock levels and the Purchases history are updated, and each product's cost is set to this PO's unit cost.</p>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" id="_rc">Receive into stock</button>`);
  document.getElementById("_rc").onclick=async()=>{
    closeModal();
    try{ await chk(sb.rpc("receive_po",{po_id:id, p_by:SESSION.name})); toast("Stock received"); await refresh(); }
    catch(e){ fail(e); }
  };
}
function delPO(id){
  const po=DB.pos.find(x=>x.id===id);
  confirmDel(`Delete purchase order ${esc(po.poNo)}?`, async ()=>{
    try{ await chk(sb.from("purchase_orders").delete().eq("id",id)); toast("PO deleted"); await refresh(); }catch(e){ fail(e); }
  });
}
function printPO(id){
  const po=DB.pos.find(x=>x.id===id); if(!po) return;
  const sup=DB.suppliers.find(s=>s.id===po.supplierId);
  const tot=po.items.reduce((a,i)=>a+i.qty*i.cost,0);
  document.getElementById("printArea").innerHTML=`<div class="doc">
    <div class="doc-head">${coBlock()}
      <div class="doc-title"><div class="t">PURCHASE ORDER</div>
        <div style="font-size:13px;margin-top:4px">${esc(po.poNo)}</div>
        <div style="font-size:12px;color:#444">${fmtDate(po.date)}</div></div></div>
    <div class="doc-meta">
      <div><div style="color:#777;font-size:11px;text-transform:uppercase">Supplier</div>
        <b>${esc(sup?sup.name:"—")}</b>
        ${sup?`<div style="font-size:12px;color:#444">${[sup.phone,sup.email,sup.address].filter(Boolean).map(esc).join("<br>")}</div>`:""}</div>
      <div class="right"><div style="color:#777;font-size:11px;text-transform:uppercase">Status</div><b>${esc((po.status||"").toUpperCase())}</b></div>
    </div>
    <table><thead><tr><th>#</th><th>Product</th><th class="right">Qty</th><th class="right">Unit cost</th><th class="right">Amount</th></tr></thead>
      <tbody>${po.items.map((i,ix)=>`<tr><td>${ix+1}</td><td>${esc(prodName(i.productId))}</td>
        <td class="right">${qty(i.qty)}</td><td class="right">${money(i.cost)}</td><td class="right">${money(i.qty*i.cost)}</td></tr>`).join("")}</tbody></table>
    <table class="totals"><tr class="grand"><td>Total</td><td class="right">${money(tot)}</td></tr></table>
    ${po.note?`<div style="font-size:12px;color:#444"><b>Note:</b> ${esc(po.note)}</div>`:""}
    <div class="doc-foot"><div>Authorised by ${esc(po.by||"")}</div><div>${esc(DB.settings.company||"")}</div></div>
  </div>`;
  window.print();
}
