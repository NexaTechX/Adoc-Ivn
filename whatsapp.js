/* =================================================================
   Tier 1 — Send invoices / statements via WhatsApp (wa.me, no backend)
   Opens WhatsApp with a pre-filled message. If we know the customer's
   phone we open their chat directly; otherwise WhatsApp asks who to send to.
================================================================= */

/* normalise a Nigerian phone number to wa.me international form (no +) */
function waPhone(raw){
  let d = String(raw||"").replace(/[^\d]/g,"");
  if(!d) return "";
  if(d.startsWith("234"))      { /* already international */ }
  else if(d.startsWith("0"))   d = "234" + d.slice(1);   // 0803... -> 234803...
  else if(d.length <= 10)      d = "234" + d;            // bare 803...
  return d;
}

function waOpen(phone, text){
  const enc = encodeURIComponent(text);
  const url = phone ? `https://wa.me/${phone}?text=${enc}` : `https://wa.me/?text=${enc}`;
  window.open(url, "_blank");
  if(!phone) toast("No phone on file — pick a chat in WhatsApp");
}

function waInvoice(id){
  const s = DB.sales.find(x => x.id === id);
  if(!s) return;
  const c = cust(s.customerId);
  const bal = s.total - s.paid;
  const lines = [
    `*${DB.settings.company || "Invoice"}*`,
    `Invoice ${s.invoiceNo} — ${fmtDate(s.date)}`,
    ``,
    ...s.items.map(i => `• ${i.name} x${qty(i.qty)} = ${money(i.price*i.qty)}`),
    ``,
    `Total: ${money(s.total)}`,
    `Paid: ${money(s.paid)}`,
    bal > 0 ? `Balance due: ${money(bal)}` : `Status: PAID IN FULL`,
    ``,
    `Thank you for your business.`
  ];
  waOpen(waPhone(c && c.phone), lines.join("\n"));
}

function waStatement(id){
  const c = cust(id);
  if(!c) return;
  const owing = custOwing(id);
  const lines = [
    `*${DB.settings.company || "Statement"}*`,
    `Statement for ${c.name} — ${fmtDate(todayISO())}`,
    ``,
    `Total outstanding: ${money(owing)}`,
    owing > 0 ? `Kindly arrange payment at your earliest convenience.` : `Your account is fully settled. Thank you!`
  ];
  waOpen(waPhone(c.phone), lines.join("\n"));
}
