/* =================================================================
   Tier 3 — Daily cash close / reconciliation (Admin + Manager)
   Expected cash = the amount taken at the point of sale today (the
   "paid now" on today's non-void invoices). Staff counts the drawer,
   the difference is recorded for handover/trust.
================================================================= */
function todayExpectedCash(){
  const today = todayISO();
  return liveSales().filter(s => s.date === today).reduce((a,s) => a + s.paid, 0);
}

function viewCashClose(){
  const expected = todayExpectedCash();
  $view().innerHTML = `
   <div class="cards">
     <div class="card"><div class="label">Expected cash today</div><div class="value num">${money(expected)}</div>
       <div class="sub">paid at point of sale today</div></div>
     <div class="card"><div class="label">Counted</div><div class="value num" id="cc_countedView">${money(0)}</div>
       <div class="sub">what is in the drawer</div></div>
     <div class="card"><div class="label">Difference</div><div class="value num" id="cc_var">${money(-expected)}</div>
       <div class="sub">counted − expected</div></div>
   </div>
   <div class="panel"><div class="panel-head"><h3>Close today (${fmtDate(todayISO())})</h3></div>
   <div class="panel-body" style="padding:18px">
     <div class="grid2">
       <div class="field"><label>Counted cash (₦)</label>
         <input id="cc_counted" type="number" min="0" step="0.01" value="0"
           oninput="ccRecalc(${expected})"></div>
       <div class="field"><label>Note (optional)</label><input id="cc_note" placeholder="e.g. handover to night shift"></div>
     </div>
     <button class="btn" onclick="saveClose(${expected})">Save day close</button>
   </div></div>
   <div class="panel"><div class="panel-head"><h3>Recent closes</h3></div>
   <div class="panel-body" id="cc_recent"><div class="empty"><span class="spinner"></span></div></div></div>`;
  loadRecentShifts();
}
function ccRecalc(expected){
  const counted = +val("cc_counted") || 0;
  const v = counted - expected;
  document.getElementById("cc_countedView").textContent = money(counted);
  const ve = document.getElementById("cc_var");
  ve.textContent = (v>0?"+":"") + money(v);
}
async function saveClose(expected){
  const counted = +val("cc_counted") || 0;
  const variance = counted - expected;
  try{
    await chk(sb.from("shifts").insert({
      date: todayISO(), expected, counted, variance,
      note: val("cc_note").trim(), closed_by: SESSION.name }));
    toast("Day closed"); viewCashClose();
  }catch(e){ fail(e); }
}
async function loadRecentShifts(){
  const el = document.getElementById("cc_recent"); if(!el) return;
  try{
    const { data, error } = await sb.from("shifts").select("*").order("created_at",{ascending:false}).limit(10);
    if(error) throw error;
    el.innerHTML = (data&&data.length) ? `<table><thead><tr><th>Date</th><th>By</th>
        <th class="right">Expected</th><th class="right">Counted</th><th class="right">Difference</th><th>Note</th></tr></thead>
      <tbody>${data.map(r=>`<tr><td class="muted">${fmtDate(r.date)}</td><td>${esc(r.closed_by||"—")}</td>
        <td class="right num">${money(r.expected)}</td><td class="right num">${money(r.counted)}</td>
        <td class="right num">${(num(r.variance)>0?"+":"")}${money(num(r.variance))}</td>
        <td class="muted">${esc(r.note||"")}</td></tr>`).join("")}</tbody></table>`
      : `<div class="empty">No day closes recorded yet.</div>`;
  }catch(e){
    el.innerHTML = `<div class="empty">Could not load. <span class="muted">Run the Tier 3 SQL first.</span></div>`;
  }
}
