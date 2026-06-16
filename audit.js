/* =================================================================
   Tier 3 — Audit log viewer (Admin only)
   Reads the audit_log table that database triggers fill in. Shows who
   changed what and when. Fetched on demand (not cached).
================================================================= */
async function viewAudit(){
  $view().innerHTML=`<div class="panel">
    <div class="panel-head"><h3>Audit log</h3><button class="btn sm ghost" onclick="viewAudit()">Refresh</button></div>
    <div class="panel-body" id="auditBody"><div class="empty"><div class="big"><span class="spinner"></span></div>Loading…</div></div></div>`;
  try{
    const { data, error } = await sb.from("audit_log").select("*").order("at",{ascending:false}).limit(200);
    if(error) throw error;
    document.getElementById("auditBody").innerHTML = auditRows(data||[]);
  }catch(e){
    document.getElementById("auditBody").innerHTML =
      `<div class="empty">Could not load the audit log.<br><span class="muted">${esc(e.message||"")}</span><br><br>
       <span class="muted" style="font-size:12px">If you have not run the Tier 3 SQL yet, do that first.</span></div>`;
  }
}

/* short, human description of one log entry */
function auditDesc(r){
  const d = r.data || {}, o = r.old_data || {};
  if(r.tbl === "products" && r.action === "UPDATE" && r.old_data && r.data){
    const bits=[];
    if(num(o.price) !== num(d.price)) bits.push(`price ${money(num(o.price))}→${money(num(d.price))}`);
    if(num(o.cost)  !== num(d.cost))  bits.push(`cost ${money(num(o.cost))}→${money(num(d.cost))}`);
    if(num(o.stock) !== num(d.stock)) bits.push(`stock ${qty(num(o.stock))}→${qty(num(d.stock))}`);
    return esc(d.name||"") + (bits.length?` — ${esc(bits.join(", "))}`:"");
  }
  const label = d.name || d.invoice_no || d.po_no || d.full_name || d.ref
             || o.name || o.invoice_no || o.po_no || o.full_name || o.ref || r.row_id;
  return esc(String(label||""));
}
function auditRows(list){
  if(!list.length) return `<div class="empty">No activity recorded yet.</div>`;
  return `<table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Type</th><th>Details</th></tr></thead>
    <tbody>${list.map(r=>`<tr>
      <td class="muted">${esc(new Date(r.at).toLocaleString("en-NG",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}))}</td>
      <td>${esc(r.actor||"—")}</td>
      <td>${esc(r.action||"")}</td>
      <td class="muted">${esc(r.tbl||"")}</td>
      <td>${auditDesc(r)}</td></tr>`).join("")}</tbody></table>`;
}
