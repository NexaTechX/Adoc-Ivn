/* =================================================================
   Tier 4 — Returns & credit notes (Admin + Manager)
   A return restocks the goods, issues a printable credit note, and can
   optionally apply the credit to an invoice's outstanding balance.
================================================================= */
let RET=[]; let retCart=[]; let retSearch="";

async function viewReturns(){
  $view().innerHTML=`
   <div class="toolbar">
     <div class="search"><span>⌕</span><input id="rtQ" placeholder="Search credit note or customer…" value="${esc(retSearch)}"></div>
     <button class="btn" onclick="newReturn()">+ New return</button>
   </div>
   <div class="panel"><div class="panel-body" id="retBody"><div class="empty"><div class="big"><span class="spinner"></span></div>Loading…</div></div></div>`;
  bindSearch("rtQ",v=>{retSearch=v; renderReturns();});
  try{
    const { data, error } = await sb.from("returns").select("*, return_items(*)").order("created_at",{ascending:false}).limit(200);
    if(error) throw error;
    RET = data||[]; renderReturns();
  }catch(e){
    document.getElementById("retBody").innerHTML=`<div class="empty">Could not load returns.<br><span class="muted">If you have not run the Tier 4 SQL yet, do that first.</span></div>`;
  }
}
function renderReturns(){
  const body=document.getElementById("retBody"); if(!body) return;
  const list=RET.filter(r=>{ const c=cust(r.customer_id); return matches({a:r.credit_no,b:c?c.name:""},retSearch,["a","b"]); });
  body.innerHTML = list.length ? `<table><thead><tr><th>Credit note</th><th>Date</th><th>Customer</th>
      <th class="right">Amount</th><th class="right">Actions</th></tr></thead>
    <tbody>${list.map(r=>{ const c=cust(r.customer_id);
      return `<tr><td><b>${esc(r.credit_no)}</b></td><td class="muted">${fmtDate(r.date)}</td>
        <td>${esc(c?c.name:"Walk-in")}</td><td class="right num">${money(num(r.total))}</td>
        <td class="right"><button class="iconbtn" onclick="printCreditNote('${r.id}')">View / Print</button></td></tr>`;
    }).join("")}</tbody></table>`
    : emptyState("No returns yet","Record a return to restock goods and issue a credit note.","+ New return","newReturn()");
}

function newReturn(){
  if(!DB.products.length){ toast("Add products first"); go("inventory"); return; }
  retCart=[];
  openModal("New return / credit note", retFormHTML(),
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="saveReturn()">Create credit note</button>`, true);
  renderRetCart();
}
function retFormHTML(){
  return `
   <div class="grid2">
     <div class="field"><label>Customer</label>
       <select id="r_cust" onchange="retCustChange()"><option value="">Walk-in customer</option>
         ${DB.customers.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></div>
     <div class="field"><label>Date</label><input id="r_date" type="date" value="${todayISO()}"></div>
   </div>
   <div class="field"><label>Against invoice (optional)</label><div id="r_invWrap">${retInvSelect("")}</div></div>
   <div class="field"><label>Add returned item</label>
     <div style="display:flex;gap:8px">
       <select id="r_pick" style="flex:1;padding:9px 11px;border:1px solid var(--gray-300);border-radius:8px">
         <option value="">Select a product…</option>
         ${DB.products.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("")}
       </select>
       <button class="btn" type="button" onclick="retAdd()">Add</button>
     </div>
   </div>
   <div id="retCartWrap"></div>
   <div id="r_applyWrap"></div>
   <div class="field" style="margin-top:10px"><label>Note (optional)</label><input id="r_note" placeholder="e.g. damaged on delivery"></div>`;
}
function retInvSelect(custId){
  const inv=DB.sales.filter(s=>!s.voidedAt && (!custId || s.customerId===custId));
  return `<select id="r_inv" onchange="retApplyToggle()"><option value="">— none —</option>
    ${inv.map(s=>`<option value="${s.id}">${esc(s.invoiceNo)} — ${money(s.total)} (${fmtDate(s.date)})</option>`).join("")}</select>`;
}
function retCustChange(){
  const wrap=document.getElementById("r_invWrap"); if(wrap) wrap.innerHTML=retInvSelect(val("r_cust"));
  retApplyToggle();
}
function retApplyToggle(){
  const wrap=document.getElementById("r_applyWrap"); if(!wrap) return;
  const s=DB.sales.find(x=>x.id===val("r_inv"));
  const bal=s?(s.total-s.paid):0;
  wrap.innerHTML = (s && bal>0) ? `<label style="font-size:12px;display:flex;gap:7px;align-items:center;color:var(--gray-700);margin-top:6px">
    <input type="checkbox" id="r_apply" checked> Apply this credit to invoice ${esc(s.invoiceNo)} balance (${money(bal)} owing)</label>` : "";
}
function retAdd(){
  const id=val("r_pick"); if(!id) return;
  if(retCart.find(i=>i.productId===id)) return toast("Already added");
  const p=prod(id); retCart.push({productId:id,name:p.name,qty:1,price:num(p.price)});
  document.getElementById("r_pick").value=""; renderRetCart();
}
function renderRetCart(){
  const wrap=document.getElementById("retCartWrap"); if(!wrap) return;
  if(!retCart.length){ wrap.innerHTML=`<div class="muted" style="padding:14px 2px;font-size:13px">No items added yet.</div>`; return; }
  wrap.innerHTML=`<table class="li-table"><thead><tr><th>Item</th><th class="center" style="width:90px">Qty</th>
      <th class="right" style="width:110px">Refund price</th><th class="right" style="width:110px">Amount</th><th style="width:30px"></th></tr></thead>
    <tbody>${retCart.map((i,ix)=>`<tr><td><b>${esc(i.name)}</b></td>
      <td class="center"><input type="number" min="1" step="1" value="${i.qty}" style="width:64px;text-align:center" onchange="retCart[${ix}].qty=Math.max(1,Math.floor(+this.value||1));renderRetCart()"></td>
      <td class="right"><input type="number" min="0" step="0.01" value="${i.price}" style="width:90px;text-align:right" onchange="retCart[${ix}].price=+this.value||0;renderRetCart()"></td>
      <td class="right num">${money(i.qty*i.price)}</td>
      <td class="center"><button class="iconbtn" onclick="retCart.splice(${ix},1);renderRetCart()">×</button></td></tr>`).join("")}
      <tr class="grand"><td></td><td></td><td class="right"><b>Credit total</b></td>
        <td class="right num"><b>${money(retCart.reduce((a,i)=>a+i.qty*i.price,0))}</b></td><td></td></tr></tbody></table>`;
}
async function saveReturn(){
  if(!retCart.length) return toast("Add at least one item");
  const total=retCart.reduce((a,i)=>a+i.qty*i.price,0);
  const saleId=val("r_inv")||null;
  try{
    const {data:cn}=await chk(sb.rpc("next_credit_no"));
    const {data:rows}=await chk(sb.from("returns").insert({
      credit_no:cn, date:val("r_date")||todayISO(), customer_id:val("r_cust")||null,
      sale_id:saleId, total, note:val("r_note").trim(), created_by:SESSION.name }).select());
    const rid=rows[0].id;
    await chk(sb.from("return_items").insert(retCart.map(i=>({return_id:rid,product_id:i.productId,name:i.name,price:i.price,qty:i.qty}))));
    for(const i of retCart){ if(i.productId) await chk(sb.rpc("adjust_stock",{pid:i.productId, delta:i.qty})); }
    const applyEl=document.getElementById("r_apply");
    if(saleId && applyEl && applyEl.checked){
      const s=DB.sales.find(x=>x.id===saleId);
      if(s){ const newPaid=Math.min(s.total, s.paid+total); await chk(sb.from("sales").update({paid:newPaid}).eq("id",saleId)); }
    }
    closeModal(); toast("Credit note "+cn+" created"); await refresh(); go("returns");
  }catch(e){ fail(e); }
}
function printCreditNote(id){
  const r=RET.find(x=>x.id===id); if(!r) return;
  const c=cust(r.customer_id);
  const items=r.return_items||[];
  document.getElementById("printArea").innerHTML=`<div class="doc">
    <div class="doc-head">${coBlock()}
      <div class="doc-title"><div class="t">CREDIT NOTE</div>
        <div style="font-size:13px;margin-top:4px">${esc(r.credit_no)}</div>
        <div style="font-size:12px;color:#444">${fmtDate(r.date)}</div></div></div>
    <div class="doc-meta">
      <div><div style="color:#777;font-size:11px;text-transform:uppercase">Customer</div>
        <b>${esc(c?c.name:"Walk-in customer")}</b></div>
      <div class="right"><div style="color:#777;font-size:11px;text-transform:uppercase">Credit total</div><b>${money(num(r.total))}</b></div>
    </div>
    <table><thead><tr><th>#</th><th>Description</th><th class="right">Qty</th><th class="right">Price</th><th class="right">Amount</th></tr></thead>
      <tbody>${items.map((i,ix)=>`<tr><td>${ix+1}</td><td>${esc(i.name)}</td><td class="right">${qty(num(i.qty))}</td>
        <td class="right">${money(num(i.price))}</td><td class="right">${money(num(i.price)*num(i.qty))}</td></tr>`).join("")}</tbody></table>
    <table class="totals"><tr class="grand"><td>Total credit</td><td class="right">${money(num(r.total))}</td></tr></table>
    ${r.note?`<div style="font-size:12px;color:#444"><b>Note:</b> ${esc(r.note)}</div>`:""}
    <div class="doc-foot"><div>Goods returned / credit issued.</div><div>Issued by ${esc(r.created_by||"")}</div></div>
  </div>`;
  window.print();
}
