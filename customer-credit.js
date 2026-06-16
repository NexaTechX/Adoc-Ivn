/* =================================================================
   Tier 1 — Customer statements, outstanding balance, aging & credit limit
   Uses existing DB.sales only (no extra table). A customer's outstanding
   balance is the sum of the unpaid portions of their invoices.
================================================================= */

/* total a customer still owes across all their invoices */
const custOwing = id => DB.sales
  .filter(s => s.customerId === id && !s.voidedAt)
  .reduce((a,s) => a + Math.max(0, s.total - s.paid), 0);

/* age outstanding balances into buckets by invoice date */
function agingBuckets(id){
  const today = new Date(todayISO());
  const b = {cur:0, b60:0, b90:0, b90p:0};
  DB.sales.filter(s => s.customerId === id && !s.voidedAt).forEach(s => {
    const bal = Math.max(0, s.total - s.paid);
    if(bal <= 0) return;
    const age = Math.floor((today - new Date(s.date)) / 86400000);
    if(age <= 30)      b.cur  += bal;
    else if(age <= 60) b.b60  += bal;
    else if(age <= 90) b.b90  += bal;
    else               b.b90p += bal;
  });
  return b;
}

/* printable / on-screen statement of account */
function statementHTML(id){
  const c = cust(id);
  if(!c) return "<p>Customer not found.</p>";
  const sales = DB.sales.filter(s => s.customerId === id && !s.voidedAt).slice()
    .sort((a,b) => a.date < b.date ? -1 : (a.date > b.date ? 1 : 0));
  const billed = sales.reduce((a,s) => a + s.total, 0);
  const paid   = sales.reduce((a,s) => a + s.paid, 0);
  const owing  = custOwing(id);
  const ag     = agingBuckets(id);
  const lim    = num(c.credit_limit);
  const rows = sales.map(s => `<tr>
      <td>${fmtDate(s.date)}</td><td>${esc(s.invoiceNo)}</td>
      <td class="right">${money(s.total)}</td>
      <td class="right">${money(s.paid)}</td>
      <td class="right">${money(s.total - s.paid)}</td></tr>`).join("");
  return `<div class="doc">
    <div class="doc-head">${coBlock()}
      <div class="doc-title"><div class="t">STATEMENT</div>
        <div style="font-size:12px;color:#444">${fmtDate(todayISO())}</div></div></div>
    <div class="doc-meta">
      <div><div style="color:#777;font-size:11px;text-transform:uppercase">Account</div>
        <b>${esc(c.name)}</b>
        <div style="font-size:12px;color:#444">${[c.phone,c.email,c.address].filter(Boolean).map(esc).join("<br>")}</div></div>
      <div class="right"><div style="color:#777;font-size:11px;text-transform:uppercase">Balance due</div>
        <b>${money(owing)}</b>${lim>0?`<div style="font-size:12px;color:#444">Credit limit ${money(lim)}</div>`:""}</div>
    </div>
    ${sales.length ? `
    <table><thead><tr><th>Date</th><th>Invoice</th><th class="right">Charged</th><th class="right">Paid</th><th class="right">Balance</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <table class="totals">
      <tr><td>Total charged</td><td class="right">${money(billed)}</td></tr>
      <tr><td>Total paid</td><td class="right">${money(paid)}</td></tr>
      <tr class="grand"><td>Total outstanding</td><td class="right">${money(owing)}</td></tr>
    </table>
    <div style="margin:16px 0 8px"><b>Aging of outstanding balance</b></div>
    <table><thead><tr><th class="right">Current (0–30d)</th><th class="right">31–60d</th><th class="right">61–90d</th><th class="right">Over 90d</th></tr></thead>
      <tbody><tr><td class="right">${money(ag.cur)}</td><td class="right">${money(ag.b60)}</td><td class="right">${money(ag.b90)}</td><td class="right">${money(ag.b90p)}</td></tr></tbody></table>`
    : `<div class="empty">No invoices for this customer yet.</div>`}
    <div class="doc-foot"><div>Please settle outstanding balances promptly.</div><div>${esc(DB.settings.company||"")}</div></div>
  </div>`;
}

function customerStatement(id){
  openModal("Customer statement", statementHTML(id),
    `<button class="btn ghost" onclick="closeModal()">Close</button>
     <button class="btn ghost" onclick="waStatement('${id}')">WhatsApp</button>
     <button class="btn" onclick="printStatement('${id}')">⎙ Print / Save PDF</button>`, true);
}
function printStatement(id){
  document.getElementById("printArea").innerHTML = statementHTML(id);
  window.print();
}
