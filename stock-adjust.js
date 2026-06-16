/* =================================================================
   Tier 1 — Stock adjustments with a reason (damage / theft / expiry / recount)
   So shrinkage is recorded instead of stock silently drifting. Writes a row
   to stock_adjustments and applies the change via the adjust_stock_logged RPC.
================================================================= */
const ADJ_REASONS = ["Damage", "Theft / loss", "Expiry", "Recount correction", "Other"];

function adjustStock(pid){
  const p = prod(pid);
  if(!p) return;
  openModal("Adjust stock — " + esc(p.name), `
    <p class="muted" style="margin-top:0">Current stock: <b>${qty(p.stock)} ${esc(p.unit||"")}</b></p>
    <div class="grid2">
      <div class="field"><label>Direction</label>
        <select id="ad_dir">
          <option value="-1">Remove from stock</option>
          <option value="1">Add to stock</option>
        </select></div>
      <div class="field"><label>Quantity</label><input id="ad_qty" type="number" min="1" step="1" value="1"></div>
    </div>
    <div class="field"><label>Reason</label>
      <select id="ad_reason">${ADJ_REASONS.map(r => `<option>${r}</option>`).join("")}</select></div>
    <div class="field"><label>Note (optional)</label><input id="ad_note" placeholder="e.g. carton crushed in storage"></div>
    <div id="ad_hist" class="muted" style="font-size:12px"></div>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="saveAdjust('${pid}')">Save adjustment</button>`);
  loadAdjHist(pid);
}

async function loadAdjHist(pid){
  const el = document.getElementById("ad_hist");
  if(!el) return;
  try{
    const { data } = await sb.from("stock_adjustments")
      .select("*").eq("product_id", pid).order("created_at", {ascending:false}).limit(5);
    if(data && data.length)
      el.innerHTML = "Recent: " + data.map(a => `${a.delta>0?"+":""}${a.delta} (${esc(a.reason)})`).join(", ");
  }catch(e){ /* table may not exist until the Tier 1 SQL is run */ }
}

async function saveAdjust(pid){
  const dir = +val("ad_dir");
  const q   = Math.floor(+val("ad_qty") || 0);
  if(q < 1) return toast("Enter a quantity of 1 or more");
  const delta = dir * q;
  const p = prod(pid);
  if(delta < 0 && (p.stock + delta) < 0) return toast("Cannot remove more than current stock");
  const note = val("ad_note").trim();
  const reason = val("ad_reason") + (note ? (" — " + note) : "");
  try{
    await chk(sb.rpc("adjust_stock_logged", {pid, delta, reason, p_by: SESSION.name}));
    closeModal(); toast("Stock adjusted"); await refresh();
  }catch(e){ fail(e); }
}
