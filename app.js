/* ===================================================================
   Adoc Inventory — Supabase-backed (frontend-only).
   Currency NGN, no tax. All staff share one company's data.
=================================================================== */

const CUR = "₦";
const money = n => CUR + (Number(n)||0).toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2});
const qty   = n => (Number(n)||0).toLocaleString("en-NG");
const num   = v => Number(v)||0;
const todayISO = () => new Date().toISOString().slice(0,10);
const fmtDate  = d => d ? new Date(d).toLocaleDateString("en-NG",{day:"2-digit",month:"short",year:"numeric"}) : "";
const esc = s => String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const val = id => { const e=document.getElementById(id); return e?e.value:""; };

/* in-memory cache, refreshed from Supabase */
let DB = {products:[],customers:[],suppliers:[],sales:[],purchases:[],staff:[],pos:[],settings:{company:"My Wholesale Co."}};
let SESSION = null;     // {name,email}
let sb = null;          // supabase client

/* ---------- busy indicator + error wrapper ---------- */
function busy(on){ document.getElementById("busy").style.width = on?"80%":"0"; }
async function chk(promise){
  busy(true);
  try{ const res = await promise; busy(false);
    if(res && res.error) throw res.error;
    return res;
  }catch(e){ busy(false); throw e; }
}
function fail(e){ console.error(e); toast((e && e.message) ? e.message : "Something went wrong"); }

/* =================================================================
   CONFIG (Supabase URL + anon key), stored locally on this PC
================================================================= */
const CFG_KEY = "adoc_supa_cfg";
// Pre-configured connection (publishable key is public by design, safe to embed).
const DEFAULT_CFG = {
  url:"https://pdlfrbxxtgpfhhgqkjoo.supabase.co",
  key:"sb_publishable_8DEAUTwySKPbd0USjQy9bQ_Bi8cGssa"
};
const getCfg = () => { try{ return JSON.parse(localStorage.getItem(CFG_KEY)) || DEFAULT_CFG; }catch(e){ return DEFAULT_CFG; } };
function saveCfg(){
  const url=val("cfg_url").trim().replace(/\/+$/,""), key=val("cfg_key").trim();
  if(!/^https:\/\/.+\.supabase\.co$/.test(url)) return setErr("Enter a valid Project URL (https://xxxx.supabase.co)");
  if(key.length<30) return setErr("That anon key looks too short — copy the full key");
  localStorage.setItem(CFG_KEY, JSON.stringify({url,key}));
  boot();
}
function clearCfg(){ localStorage.removeItem(CFG_KEY); boot(); }
function setErr(m){ const e=document.getElementById("authErr"); if(e) e.textContent=m||""; }

function showSetup(){
  document.getElementById("gate").style.display="flex";
  document.getElementById("app").style.display="none";
  document.getElementById("gateCard").innerHTML=`
    <img src="${LOGO_SRC}" alt="ADOC" class="logo-img">
    <div class="tag-sub">One-time connection setup</div>
    <div class="hint">
      Connect this app to your free Supabase database:
      <ol>
        <li>Go to <code>supabase.com</code> → create a free project.</li>
        <li>Open <b>SQL Editor</b>, paste the contents of <code>supabase-setup.sql</code>, click <b>Run</b>.</li>
        <li>Open <b>Project Settings → API</b> and copy the two values below.</li>
      </ol>
    </div>
    <div class="field"><label>Project URL</label><input id="cfg_url" placeholder="https://abcd1234.supabase.co"></div>
    <div class="field"><label>Anon public key</label><input id="cfg_key" placeholder="eyJhbGci..."></div>
    <div class="auth-err" id="authErr"></div>
    <button class="btn block" onclick="saveCfg()">Connect</button>`;
}

/* =================================================================
   AUTH
================================================================= */
const APP_PASSKEY = "1976";          // local entry lock, asked after sign-in
let pendingUser = null;

function showAuth(){
  document.getElementById("gate").style.display="flex";
  document.getElementById("app").style.display="none";
  document.getElementById("gateCard").innerHTML=`
    <img src="${LOGO_SRC}" alt="ADOC" class="logo-img">
    <div class="tag-sub">Sign in to continue</div>
    <div class="field"><label>Email</label><input id="a_email" type="email" placeholder="you@business.com" autocomplete="username"></div>
    <div class="field"><label>Password</label><input id="a_pass" type="password" placeholder="Your password" autocomplete="current-password"></div>
    <div class="auth-err" id="authErr"></div>
    <button class="btn block" onclick="doLogin()">Sign in</button>`;
  const pass=document.getElementById("a_pass");
  pass.addEventListener("keydown",e=>{ if(e.key==="Enter") doLogin(); });
  document.getElementById("a_email").focus();
}
async function doLogin(){
  setErr("");
  const email=val("a_email").trim(), password=val("a_pass");
  if(!email||!password) return setErr("Enter your email and password");
  try{
    const {data} = await chk(sb.auth.signInWithPassword({email,password}));
    onAuthed(data.user);
  }catch(e){
    const m=(e.message||"").toLowerCase();
    if(m.includes("email not confirmed"))
      setErr("This account isn't confirmed yet — confirm it in Supabase or turn off 'Confirm email'.");
    else if(m.includes("invalid login credentials"))
      setErr("Wrong email or password.");
    else setErr(e.message||"Could not sign in");
  }
}
async function logout(){ await sb.auth.signOut(); SESSION=null; pendingUser=null; showAuth(); }

function onAuthed(user){
  pendingUser = { id:user.id, name: (user.user_metadata && user.user_metadata.full_name) || user.email, email:user.email, role:"Staff" };
  showPasskey();
}

/* ---- passkey entry lock (asked after every sign-in) ---- */
function showPasskey(){
  document.getElementById("gate").style.display="flex";
  document.getElementById("app").style.display="none";
  document.getElementById("gateCard").innerHTML=`
    <img src="${LOGO_SRC}" alt="ADOC" class="logo-img">
    <div class="tag-sub">Enter passkey to continue</div>
    <p class="hint" style="text-align:center;margin:-6px 0 14px">Signed in as <b>${esc(pendingUser.email)}</b></p>
    <div class="field"><label>Passkey</label>
      <input id="pk" type="password" inputmode="numeric" maxlength="8" placeholder="••••" style="text-align:center;letter-spacing:6px;font-size:18px"></div>
    <div class="auth-err" id="authErr"></div>
    <button class="btn block" onclick="checkPasskey()">Unlock</button>
    <div class="auth-switch" style="margin-top:14px"><a onclick="logout()">Use a different account</a></div>`;
  const pk=document.getElementById("pk");
  pk.focus();
  pk.addEventListener("keydown",e=>{ if(e.key==="Enter") checkPasskey(); });
}
function checkPasskey(){
  if(val("pk").trim()===APP_PASSKEY){ SESSION=pendingUser; pendingUser=null; startApp(); }
  else{ setErr("Wrong passkey"); const pk=document.getElementById("pk"); pk.value=""; pk.focus(); }
}

/* =================================================================
   BOOT
================================================================= */
async function boot(){
  const cfg=getCfg();
  if(!cfg){ showSetup(); return; }
  sb = supabase.createClient(cfg.url, cfg.key);
  const { data } = await sb.auth.getSession();
  if(data.session){ onAuthed(data.session.user); } else { showAuth(); }
}

/* =================================================================
   DATA LOAD (Supabase -> in-memory cache)
================================================================= */
async function loadAll(){
  const [p,c,s,sa,si,pu,se,st] = await Promise.all([
    chk(sb.from("products").select("*").order("name")),
    chk(sb.from("customers").select("*").order("name")),
    chk(sb.from("suppliers").select("*").order("name")),
    chk(sb.from("sales").select("*").order("created_at")),
    chk(sb.from("sale_items").select("*")),
    chk(sb.from("purchases").select("*").order("created_at")),
    chk(sb.from("settings").select("*").eq("id",1).maybeSingle()),
    chk(sb.from("staff").select("*").order("created_at")),
  ]);
  DB.products = (p.data||[]).map(r=>({id:r.id,name:r.name,sku:r.sku,category:r.category,unit:r.unit,
    cost:num(r.cost),price:num(r.price),stock:num(r.stock),reorder:num(r.reorder),barcode:r.barcode||"",
    price_wholesale:num(r.price_wholesale),price_distributor:num(r.price_distributor)}));
  DB.customers = c.data||[];
  DB.suppliers = s.data||[];
  const items={}; (si.data||[]).forEach(r=>{ (items[r.sale_id]=items[r.sale_id]||[]).push(
    {productId:r.product_id,name:r.name,unit:r.unit,price:num(r.price),qty:num(r.qty)}); });
  DB.sales = (sa.data||[]).map(r=>({id:r.id,invoiceNo:r.invoice_no,date:r.date,customerId:r.customer_id,
    subtotal:num(r.subtotal),discount:num(r.discount),total:num(r.total),paid:num(r.paid),
    note:r.note,by:r.created_by,voidedAt:r.voided_at,voidedBy:r.voided_by,items:items[r.id]||[]}));
  DB.purchases = (pu.data||[]).map(r=>({id:r.id,ref:r.ref,date:r.date,productId:r.product_id,
    supplierId:r.supplier_id,qty:num(r.qty),cost:num(r.cost)}));
  DB.settings = se.data || {company:"My Wholesale Co."};
  DB.staff = st.data||[];
  await loadPOs();          // Tier 2 — tolerate missing tables until SQL is run
  if(SESSION){ const me=DB.staff.find(x=>x.id===SESSION.id); SESSION.role = me ? me.role : "Staff"; }
}
async function refresh(){ await loadAll(); go(CURRENT); }

const prod = id => DB.products.find(p=>p.id===id);
const cust = id => DB.customers.find(c=>c.id===id);
const supName  = id => (DB.suppliers.find(s=>s.id===id)||{}).name;
const prodName = id => (prod(id)||{name:"(deleted product)"}).name;
const liveSales = () => DB.sales.filter(s=>!s.voidedAt);   // exclude voided invoices from money totals

/* =================================================================
   APP SHELL
================================================================= */
const NAV = [
  ["dashboard","Dashboard","◧"],
  ["inventory","Inventory","▤"],
  ["sales","Sales & Invoices","₦"],
  ["returns","Returns","↩"],
  ["purchases","Purchases / Restock","↧"],
  ["pos","Purchase Orders","⊞"],
  ["customers","Customers","☺"],
  ["suppliers","Suppliers","⚒"],
  ["reports","Reports","◔"],
  ["cashclose","Cash Close","◰"],
  ["audit","Audit Log","◷"],
  ["settings","Settings","⚙"],
];
let CURRENT="dashboard";

/* ---------- role-based access ---------- */
const ROLE = () => (SESSION && SESSION.role) || "Staff";
const PAGES_BY_ROLE = {
  Admin:  ["dashboard","inventory","sales","returns","purchases","pos","customers","suppliers","reports","cashclose","audit","settings"],
  Manager:["dashboard","inventory","sales","returns","purchases","pos","customers","suppliers","reports","cashclose"],
  Staff:  ["dashboard","inventory","sales","customers"]
};
const CAP = {
  Admin:  {editInventory:1,deleteSale:1,purchases:1,suppliers:1,reports:1,settings:1,staff:1},
  Manager:{editInventory:1,deleteSale:1,purchases:1,suppliers:1,reports:1},
  Staff:  {}
};
const can     = p  => !!((CAP[ROLE()]||{})[p]);
const canPage = id => (PAGES_BY_ROLE[ROLE()]||PAGES_BY_ROLE.Staff).includes(id);

async function startApp(){
  document.getElementById("gate").style.display="none";
  document.getElementById("app").style.display="block";
  document.getElementById("yr").textContent=new Date().getFullYear();
  document.getElementById("whoName").textContent=SESSION.name;
  document.getElementById("avatar").textContent=SESSION.name[0].toUpperCase();
  document.getElementById("sideLogo").innerHTML=`<img src="${LOGO_SRC}" alt="ADOC">`;
  buildNav(); tickClock();
  $view().innerHTML=`<div class="empty"><div class="big"><span class="spinner"></span></div>Loading your data…</div>`;
  try{ await loadAll();
    document.getElementById("whoName").innerHTML=esc(SESSION.name)+` <span class="muted">· ${esc(SESSION.role||"Staff")}</span>`;
    buildNav();                       // rebuild now that the real role is known
    go("dashboard"); }
  catch(e){ fail(e); $view().innerHTML=`<div class="empty">Could not load data.<br><span class="muted">${esc(e.message||"")}</span><br><br><button class="btn" onclick="startApp()">Retry</button></div>`; }
}
function buildNav(){
  document.getElementById("nav").innerHTML=NAV.filter(([id])=>canPage(id)).map(([id,label,ic])=>
    `<a href="#" data-id="${id}" onclick="go('${id}');return false"><span class="ic">${ic}</span>${label}</a>`).join("");
}
function go(id){
  if(!canPage(id)) id="dashboard";    // block access to disallowed pages
  CURRENT=id;
  document.querySelectorAll(".nav a").forEach(a=>a.classList.toggle("active",a.dataset.id===id));
  document.getElementById("pageTitle").textContent=NAV.find(n=>n[0]===id)[1];
  ({dashboard:viewDashboard,inventory:viewInventory,sales:viewSales,returns:viewReturns,purchases:viewPurchases,pos:viewPOs,
    customers:viewCustomers,suppliers:viewSuppliers,reports:viewReports,cashclose:viewCashClose,audit:viewAudit,settings:viewSettings})[id]();
}
function tickClock(){
  const el=document.getElementById("clock");
  const upd=()=>el && (el.textContent=new Date().toLocaleString("en-NG",{weekday:"short",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}));
  upd(); setInterval(upd,30000);
}
const $view = () => document.getElementById("view");

/* ---------- toast + modal ---------- */
function toast(msg){ const t=document.getElementById("toast"); t.textContent=msg; t.classList.add("show");
  clearTimeout(t._t); t._t=setTimeout(()=>t.classList.remove("show"),2400); }
function openModal(title, bodyHTML, footHTML, wide){
  const m=document.getElementById("modal");
  m.className="modal"+(wide?" wide":"");
  m.innerHTML=`<div class="modal-head"><h3>${title}</h3><button class="x" onclick="closeModal()">×</button></div>
    <div class="modal-body">${bodyHTML}</div><div class="modal-foot">${footHTML||""}</div>`;
  document.getElementById("modalBg").classList.add("open");
}
function closeModal(){ document.getElementById("modalBg").classList.remove("open"); }
document.getElementById("modalBg").addEventListener("click",e=>{ if(e.target.id==="modalBg") closeModal(); });
function confirmDel(msg,cb){
  openModal("Please confirm",`<p style="margin:0 0 4px">${msg}</p><p class="muted" style="font-size:12px">This cannot be undone.</p>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn" id="_cd">Delete</button>`);
  document.getElementById("_cd").onclick=()=>{ closeModal(); cb(); };
}
function confirmAct(msg,label,cb){
  openModal("Please confirm",`<p style="margin:0 0 4px">${msg}</p>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn" id="_ca">${esc(label)}</button>`);
  document.getElementById("_ca").onclick=()=>{ closeModal(); cb(); };
}
function emptyState(title,sub,btn,fn){
  return `<div class="empty"><div class="big">▦</div><h3 style="margin-bottom:4px">${title}</h3>
    <div style="margin-bottom:16px">${sub}</div>${btn?`<button class="btn" onclick="${fn}">${btn}</button>`:""}</div>`;
}
function matches(obj,q,keys){ if(!q) return true; q=q.toLowerCase();
  return keys.some(k=>String(obj[k]??"").toLowerCase().includes(q)); }
function bindSearch(id,cb){ const e=document.getElementById(id); if(!e) return;
  e.oninput=()=>cb(e.value); e.focus(); const v=e.value; e.value=""; e.value=v; }

/* =================================================================
   DASHBOARD
================================================================= */
function viewDashboard(){
  const lowStock = DB.products.filter(p=>p.stock<=(p.reorder||0));
  const stockValue = DB.products.reduce((s,p)=>s+p.stock*(p.cost||0),0);
  const today=todayISO();
  const todaySales=liveSales().filter(s=>s.date===today);
  const todayRevenue=todaySales.reduce((s,x)=>s+x.total,0);
  const totalDue=liveSales().reduce((s,x)=>s+Math.max(0,x.total-x.paid),0);
  $view().innerHTML=`
   <div class="cards">
     <div class="card"><div class="label">Products</div><div class="value">${DB.products.length}</div>
        <div class="sub">${qty(DB.products.reduce((s,p)=>s+p.stock,0))} units in stock</div></div>
     <div class="card"><div class="label">Stock Value (cost)</div><div class="value num">${money(stockValue)}</div><div class="sub">across all items</div></div>
     <div class="card"><div class="label">Sales Today</div><div class="value num">${money(todayRevenue)}</div><div class="sub">${todaySales.length} invoice(s)</div></div>
     <div class="card"><div class="label">Outstanding</div><div class="value num">${money(totalDue)}</div><div class="sub">unpaid balances</div></div>
   </div>
   ${salesTrendPanel(14,"Sales — last 14 days")}
   <div class="panel">
     <div class="panel-head"><h3>Low stock alerts</h3><button class="btn sm ghost" onclick="go('inventory')">Manage inventory</button></div>
     <div class="panel-body">
       ${lowStock.length? `<table><thead><tr><th>Product</th><th>SKU</th><th class="right">In stock</th><th class="right">Reorder at</th><th></th></tr></thead>
        <tbody>${lowStock.map(p=>`<tr><td><b>${esc(p.name)}</b></td><td class="muted">${esc(p.sku||"—")}</td>
           <td class="right num">${qty(p.stock)} ${esc(p.unit||"")}</td><td class="right num muted">${qty(p.reorder||0)}</td>
           <td class="right"><span class="tag warn">Low</span>${can("purchases")?` <button class="btn sm" onclick="newPurchase('${p.id}')">Restock</button>`:""}</td></tr>`).join("")}</tbody></table>`
        : `<div class="empty"><div class="big">✓</div>All products are above their reorder level.</div>`}
     </div>
   </div>
   <div class="panel">
     <div class="panel-head"><h3>Recent sales</h3><button class="btn sm" onclick="newSale()">+ New sale</button></div>
     <div class="panel-body">${salesRows(DB.sales.slice().reverse().slice(0,6))}</div>
   </div>`;
}

/* =================================================================
   INVENTORY
================================================================= */
let invSearch="";
function viewInventory(){
  const ei=can("editInventory");
  const list=DB.products.filter(p=>matches(p,invSearch,["name","sku","category"]));
  $view().innerHTML=`
   <div class="toolbar">
     <div class="search"><span>⌕</span><input id="invQ" placeholder="Search products by name, SKU, category…" value="${esc(invSearch)}"></div>
     ${ei?'<button class="btn" onclick="editProduct()">+ Add product</button>':''}
   </div>
   <div class="panel"><div class="panel-body">
     ${list.length? `<table><thead><tr><th>Product</th><th>SKU</th><th>Category</th>
        <th class="right">Cost</th><th class="right">Price</th><th class="right">Stock</th><th class="center">Status</th>${ei?'<th class="right">Actions</th>':''}</tr></thead>
      <tbody>${list.map(p=>{ const low=p.stock<=(p.reorder||0);
        return `<tr><td><b>${esc(p.name)}</b></td><td class="muted">${esc(p.sku||"—")}</td><td class="muted">${esc(p.category||"—")}</td>
          <td class="right num">${money(p.cost||0)}</td><td class="right num">${money(p.price||0)}</td>
          <td class="right num">${qty(p.stock)} <span class="muted">${esc(p.unit||"")}</span></td>
          <td class="center">${low?'<span class="tag warn">Low</span>':'<span class="tag">OK</span>'}</td>
          ${ei?`<td class="right"><button class="iconbtn" onclick="editProduct('${p.id}')">Edit</button>
            <button class="iconbtn" onclick="adjustStock('${p.id}')">Adjust</button>
            <button class="iconbtn" onclick="delProduct('${p.id}')">Delete</button></td>`:''}</tr>`;}).join("")}</tbody></table>`
      : emptyState("No products yet", ei?"Add your first product to start tracking stock.":"No products have been added yet.", ei?"+ Add product":null, ei?"editProduct()":null)}
   </div></div>`;
  bindSearch("invQ",v=>{invSearch=v;viewInventory();});
}
function editProduct(id){
  const p=id?prod(id):{name:"",sku:"",category:"",unit:"pcs",cost:0,price:0,stock:0,reorder:5,barcode:"",price_wholesale:0,price_distributor:0};
  openModal(id?"Edit product":"Add product",`
    <div class="field"><label>Product name *</label><input id="f_name" value="${esc(p.name)}"></div>
    <div class="grid2">
      <div class="field"><label>SKU / Code</label><input id="f_sku" value="${esc(p.sku||"")}"></div>
      <div class="field"><label>Barcode</label><input id="f_barcode" value="${esc(p.barcode||"")}"></div>
      <div class="field"><label>Category</label><input id="f_cat" value="${esc(p.category||"")}"></div>
      <div class="field"><label>Unit (pcs, ctn, kg…)</label><input id="f_unit" value="${esc(p.unit||"")}"></div>
      <div class="field"><label>Reorder level</label><input id="f_reorder" type="number" min="0" value="${p.reorder||0}"></div>
      <div class="field"><label>Cost price (₦)</label><input id="f_cost" type="number" min="0" step="0.01" value="${p.cost||0}"></div>
      <div class="field"><label>Selling price — retail (₦)</label><input id="f_price" type="number" min="0" step="0.01" value="${p.price||0}"></div>
      <div class="field"><label>Wholesale price (₦) — 0 = use retail</label><input id="f_pw" type="number" min="0" step="0.01" value="${p.price_wholesale||0}"></div>
      <div class="field"><label>Distributor price (₦) — 0 = use retail</label><input id="f_pd" type="number" min="0" step="0.01" value="${p.price_distributor||0}"></div>
      <div class="field"><label>Stock quantity${id?' <span class="muted">(use Purchases to restock)</span>':''}</label>
        <input id="f_stock" type="number" min="0" step="1" value="${p.stock||0}" ${id?'disabled':''}></div>
    </div>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="saveProduct('${id||""}')">Save product</button>`);
}
async function saveProduct(id){
  const name=val("f_name").trim();
  if(!name) return toast("Product name is required");
  const row={ name, sku:val("f_sku").trim(), barcode:val("f_barcode").trim(), category:val("f_cat").trim(), unit:val("f_unit").trim(),
    reorder:+val("f_reorder")||0, cost:+val("f_cost")||0, price:+val("f_price")||0,
    price_wholesale:+val("f_pw")||0, price_distributor:+val("f_pd")||0 };
  try{
    if(id){ await chk(sb.from("products").update(row).eq("id",id)); }
    else{ row.stock=+val("f_stock")||0; await chk(sb.from("products").insert(row)); }
    closeModal(); toast("Product saved"); await refresh();
  }catch(e){ fail(e); }
}
async function delProduct(id){
  confirmDel(`Delete "${esc(prod(id).name)}"?`, async ()=>{
    try{ await chk(sb.from("products").delete().eq("id",id)); toast("Product deleted"); await refresh(); }
    catch(e){ fail(e); }
  });
}

/* =================================================================
   CUSTOMERS / SUPPLIERS
================================================================= */
let custSearch="", supSearch="";
function viewCustomers(){ contactView("customers"); }
function viewSuppliers(){ contactView("suppliers"); }
function contactView(kind){
  const isCust=kind==="customers";
  const q=isCust?custSearch:supSearch;
  const list=DB[kind].filter(c=>matches(c,q,["name","phone","email"]));
  const label=isCust?"customer":"supplier";
  $view().innerHTML=`
   <div class="toolbar">
     <div class="search"><span>⌕</span><input id="cQ" placeholder="Search ${label}s…" value="${esc(q)}"></div>
     <button class="btn" onclick="editContact('${kind}')">+ Add ${label}</button>
   </div>
   <div class="panel"><div class="panel-body">
     ${list.length? `<table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Address</th>
        ${isCust?'<th class="right">Total billed</th><th class="right">Owing</th>':''}<th class="right">Actions</th></tr></thead>
      <tbody>${list.map(c=>{
        const billed=isCust?liveSales().filter(s=>s.customerId===c.id).reduce((a,s)=>a+s.total,0):0;
        const owing=isCust?custOwing(c.id):0;
        return `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.phone||"—")}</td>
          <td class="muted">${esc(c.email||"—")}</td><td class="muted">${esc(c.address||"—")}</td>
          ${isCust?`<td class="right num">${money(billed)}</td><td class="right num">${owing>0?`<b>${money(owing)}</b>`:money(0)}</td>`:''}
          <td class="right">${isCust?`<button class="iconbtn" onclick="customerStatement('${c.id}')">Statement</button>`:''}<button class="iconbtn" onclick="editContact('${kind}','${c.id}')">Edit</button>
            <button class="iconbtn" onclick="delContact('${kind}','${c.id}')">Delete</button></td></tr>`;
      }).join("")}</tbody></table>`
      : emptyState(`No ${label}s yet`,`Add a ${label} to get started.`,`+ Add ${label}`,`editContact('${kind}')`)}
   </div></div>`;
  bindSearch("cQ",v=>{ if(isCust)custSearch=v; else supSearch=v; contactView(kind); });
}
function editContact(kind,id){
  const c=id?DB[kind].find(x=>x.id===id):{name:"",phone:"",email:"",address:""};
  const label=kind==="customers"?"customer":"supplier";
  openModal((id?"Edit ":"Add ")+label,`
    <div class="field"><label>Name *</label><input id="c_name" value="${esc(c.name)}"></div>
    <div class="grid2">
      <div class="field"><label>Phone</label><input id="c_phone" value="${esc(c.phone||"")}"></div>
      <div class="field"><label>Email</label><input id="c_email" value="${esc(c.email||"")}"></div>
    </div>
    <div class="field"><label>Address</label><textarea id="c_addr" rows="2">${esc(c.address||"")}</textarea></div>
    ${kind==="customers"?`<div class="grid2">
      <div class="field"><label>Credit limit (₦) — 0 = no limit</label><input id="c_credit" type="number" min="0" step="0.01" value="${num(c.credit_limit)}"></div>
      <div class="field"><label>Price tier</label><select id="c_tier">
        ${["retail","wholesale","distributor"].map(t=>`<option value="${t}" ${(c.price_tier||"retail")===t?"selected":""}>${t.charAt(0).toUpperCase()+t.slice(1)}</option>`).join("")}</select></div>
    </div>`:""}`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="saveContact('${kind}','${id||""}')">Save</button>`);
}
async function saveContact(kind,id){
  const name=val("c_name").trim(); if(!name) return toast("Name is required");
  const row={name,phone:val("c_phone").trim(),email:val("c_email").trim(),address:val("c_addr").trim()};
  if(kind==="customers"){ row.credit_limit=+val("c_credit")||0; row.price_tier=val("c_tier")||"retail"; }
  try{
    if(id) await chk(sb.from(kind).update(row).eq("id",id));
    else await chk(sb.from(kind).insert(row));
    closeModal(); toast("Saved"); await refresh();
  }catch(e){ fail(e); }
}
async function delContact(kind,id){
  confirmDel(`Delete "${esc(DB[kind].find(x=>x.id===id).name)}"?`, async ()=>{
    try{ await chk(sb.from(kind).delete().eq("id",id)); toast("Deleted"); await refresh(); }catch(e){ fail(e); }
  });
}

/* =================================================================
   SALES & INVOICES
================================================================= */
let saleSearch="";
function viewSales(){
  const list=DB.sales.slice().reverse().filter(s=>{
    const c=cust(s.customerId);
    return matches({a:s.invoiceNo,b:c?c.name:""},saleSearch,["a","b"]);
  });
  $view().innerHTML=`
   <div class="toolbar">
     <div class="search"><span>⌕</span><input id="sQ" placeholder="Search by invoice no. or customer…" value="${esc(saleSearch)}"></div>
     <button class="btn" onclick="newSale()">+ New sale</button>
   </div>
   <div class="panel"><div class="panel-body">${salesRows(list,true)}</div></div>`;
  bindSearch("sQ",v=>{saleSearch=v;viewSales();});
}
function salesRows(list,full){
  if(!list.length) return emptyState("No sales yet","Create a sale to generate an invoice.","+ New sale","newSale()");
  return `<table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th>
      <th class="right">Total</th><th class="right">Paid</th><th class="center">Status</th><th class="right">Actions</th></tr></thead>
    <tbody>${list.map(s=>{ const c=cust(s.customerId); const bal=s.total-s.paid;
      const st=s.voidedAt?'<span class="tag line">VOID</span>':(bal<=0?'<span class="tag dark">Paid</span>':(s.paid>0?'<span class="tag warn">Part-paid</span>':'<span class="tag line">Unpaid</span>'));
      return `<tr${s.voidedAt?' style="opacity:.55"':''}><td><b>${esc(s.invoiceNo)}</b></td><td class="muted">${fmtDate(s.date)}</td>
        <td>${esc(c?c.name:"Walk-in")}</td><td class="right num">${money(s.total)}</td>
        <td class="right num">${money(s.paid)}${bal>0&&!s.voidedAt?`<div class="muted" style="font-size:11px">due ${money(bal)}</div>`:''}</td>
        <td class="center">${st}</td>
        <td class="right"><button class="iconbtn" onclick="printInvoice('${s.id}')">Invoice</button>
          <button class="iconbtn" onclick="printReceipt('${s.id}')">Receipt</button>
          <button class="iconbtn" onclick="waInvoice('${s.id}')">WhatsApp</button>
          ${full&&!s.voidedAt?`<button class="iconbtn" onclick="payModal('${s.id}')">Pay</button>
                  ${can("deleteSale")?`<button class="iconbtn" onclick="voidSale('${s.id}')">Void</button>`:''}`:''}</td></tr>`;
    }).join("")}</tbody></table>`;
}

let cart=[];
function newSale(){
  if(!DB.products.length){ toast("Add products first"); go("inventory"); return; }
  cart=[];
  openModal("New sale",saleFormHTML(),
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="commitSale()">Create invoice</button>`, true);
  renderCart();
}
function saleFormHTML(){
  return `
    <div class="grid2">
      <div class="field"><label>Customer</label>
        <select id="s_cust" onchange="repriceCart()"><option value="">Walk-in customer</option>
          ${DB.customers.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></div>
      <div class="field"><label>Date</label><input id="s_date" type="date" value="${todayISO()}"></div>
    </div>
    <div class="field"><label>Add item</label>
      <div style="display:flex;gap:8px">
        <select id="s_pick" style="flex:1;padding:9px 11px;border:1px solid var(--gray-300);border-radius:8px">
          <option value="">Select a product…</option>
          ${DB.products.map(p=>`<option value="${p.id}" ${p.stock<=0?'disabled':''}>${esc(p.name)} — ${money(p.price)} (${qty(p.stock)} in stock)</option>`).join("")}
        </select>
        <button class="btn" type="button" onclick="addToCart()">Add</button>
      </div>
    </div>
    <div class="field"><label>Barcode</label>
      <div style="display:flex;gap:8px">
        <input id="s_barcode" placeholder="Scan with USB scanner or type, then press Enter"
          style="flex:1;padding:9px 11px;border:1px solid var(--gray-300);border-radius:8px"
          onkeydown="if(event.key==='Enter'){event.preventDefault();onBarcode('s_barcode')}">
        <button class="btn ghost" type="button" onclick="scanCamera('s_barcode')">📷 Camera</button>
      </div>
      <div id="s_cam"></div>
    </div>
    <div id="cartWrap"></div>
    <div class="grid2" style="margin-top:10px">
      <div class="field"><label>Discount (₦)</label><input id="s_disc" type="number" min="0" step="0.01" value="0" oninput="renderCart()"></div>
      <div class="field"><label>Amount paid now (₦)</label><input id="s_paid" type="number" min="0" step="0.01" value="0"></div>
    </div>
    <div class="field"><label>Note (optional)</label><input id="s_note" placeholder="e.g. delivery terms"></div>`;
}
function addToCart(){
  const id=val("s_pick"); if(!id) return;
  addPidToCart(id);
  const sel=document.getElementById("s_pick"); if(sel) sel.value="";
}
function addPidToCart(id){
  const p=prod(id); if(!p) return toast("Product not found");
  const existing=cart.find(i=>i.productId===id);
  const inCart=existing?existing.qty:0;
  if(inCart+1>p.stock) return toast("Not enough stock");
  if(existing) existing.qty++; else cart.push({productId:id,name:p.name,price:tierPrice(p,currentSaleTier()),qty:1,unit:p.unit});
  renderCart();
}
function renderCart(){
  const wrap=document.getElementById("cartWrap"); if(!wrap) return;
  if(!cart.length){ wrap.innerHTML=`<div class="muted" style="padding:14px 2px;font-size:13px">No items added yet.</div>`; updTotals(); return; }
  wrap.innerHTML=`<table class="li-table"><thead><tr>
      <th>Item</th><th class="right" style="width:90px">Price</th><th class="center" style="width:120px">Qty</th>
      <th class="right" style="width:110px">Amount</th><th style="width:30px"></th></tr></thead>
    <tbody>${cart.map((i,ix)=>{ const p=prod(i.productId); const max=p?p.stock:i.qty;
      return `<tr><td><b>${esc(i.name)}</b></td>
        <td class="right"><input type="number" min="0" step="0.01" value="${i.price}" style="width:80px;text-align:right" onchange="cart[${ix}].price=+this.value||0;renderCart()"></td>
        <td class="center"><input type="number" min="1" max="${max}" value="${i.qty}" style="width:64px;text-align:center" onchange="setQty(${ix},this.value)"></td>
        <td class="right num">${money(i.price*i.qty)}</td>
        <td class="center"><button class="iconbtn" onclick="cart.splice(${ix},1);renderCart()">×</button></td></tr>`;}).join("")}</tbody></table>`;
  updTotals();
}
function setQty(ix,v){
  v=Math.max(1,Math.floor(+v||1)); const p=prod(cart[ix].productId);
  if(p && v>p.stock){ toast("Only "+qty(p.stock)+" in stock"); v=p.stock; }
  cart[ix].qty=v; renderCart();
}
function updTotals(){
  const sub=cart.reduce((s,i)=>s+i.price*i.qty,0);
  const disc=+val("s_disc")||0; const total=Math.max(0,sub-disc);
  const wrap=document.getElementById("cartWrap"); if(!wrap) return;
  let el=document.getElementById("cartTotals");
  if(!el){ el=document.createElement("div"); el.id="cartTotals"; wrap.appendChild(el); }
  el.innerHTML=`<div class="doc"><table class="totals" style="width:260px;margin-left:auto">
      <tr><td>Subtotal</td><td class="right num">${money(sub)}</td></tr>
      <tr><td>Discount</td><td class="right num">- ${money(disc)}</td></tr>
      <tr class="grand"><td>Total</td><td class="right num">${money(total)}</td></tr></table></div>`;
}
async function commitSale(){
  if(!cart.length) return toast("Add at least one item");
  for(const i of cart){ const p=prod(i.productId); if(p && i.qty>p.stock) return toast(`Not enough stock for ${p.name}`); }
  const sub=cart.reduce((s,i)=>s+i.price*i.qty,0);
  const disc=+val("s_disc")||0; const total=Math.max(0,sub-disc);
  const paid=Math.min(+val("s_paid")||0,total);
  const custId=val("s_cust")||null;
  if(custId){
    const c=cust(custId); const lim=num(c&&c.credit_limit);
    if(lim>0){
      const projected=custOwing(custId)+(total-paid);
      if(projected>lim && !confirm(`This puts ${c.name}'s balance at ${money(projected)}, over their ${money(lim)} credit limit.\n\nContinue anyway?`)) return;
    }
  }
  try{
    const {data:invNo}=await chk(sb.rpc("next_invoice_no"));
    const {data:saleRows}=await chk(sb.from("sales").insert({
      invoice_no:invNo, date:val("s_date")||todayISO(), customer_id:val("s_cust")||null,
      subtotal:sub, discount:disc, total, paid, note:val("s_note").trim(), created_by:SESSION.name
    }).select());
    const saleId=saleRows[0].id;
    await chk(sb.from("sale_items").insert(cart.map(i=>({
      sale_id:saleId, product_id:i.productId, name:i.name, unit:i.unit, price:i.price, qty:i.qty }))));
    for(const i of cart){ await chk(sb.rpc("adjust_stock",{pid:i.productId, delta:-i.qty})); }
    closeModal(); toast("Invoice "+invNo+" created"); await refresh(); go("sales");
  }catch(e){ fail(e); }
}
function payModal(id){
  const s=DB.sales.find(x=>x.id===id); const bal=s.total-s.paid;
  openModal("Record payment — "+s.invoiceNo,`
    <p class="muted" style="margin-top:0">Total ${money(s.total)} · Paid ${money(s.paid)} · <b>Balance ${money(bal)}</b></p>
    <div class="field"><label>Payment amount (₦)</label><input id="p_amt" type="number" min="0" step="0.01" value="${bal}"></div>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="recordPay('${id}')">Save payment</button>`);
}
async function recordPay(id){
  const s=DB.sales.find(x=>x.id===id);
  const newPaid=Math.min(s.total,s.paid+(+val("p_amt")||0));
  try{ await chk(sb.from("sales").update({paid:newPaid}).eq("id",id)); closeModal(); toast("Payment recorded"); await refresh(); }
  catch(e){ fail(e); }
}
async function voidSale(id){
  const s=DB.sales.find(x=>x.id===id);
  if(s.voidedAt) return toast("Already voided");
  confirmAct(`Void invoice ${esc(s.invoiceNo)}? Stock for its items is returned and the invoice is kept, marked VOID.`,"Void invoice", async ()=>{
    try{
      for(const i of s.items){ if(i.productId) await chk(sb.rpc("adjust_stock",{pid:i.productId, delta:i.qty})); }
      await chk(sb.from("sales").update({voided_at:new Date().toISOString(), voided_by:SESSION.name}).eq("id",id));
      toast("Invoice voided"); await refresh();
    }catch(e){ fail(e); }
  });
}

/* =================================================================
   PURCHASES / RESTOCK
================================================================= */
let purSearch="";
function viewPurchases(){
  const list=DB.purchases.slice().reverse().filter(p=>matches({a:p.ref,b:supName(p.supplierId),c:prodName(p.productId)},purSearch,["a","b","c"]));
  $view().innerHTML=`
   <div class="toolbar">
     <div class="search"><span>⌕</span><input id="pQ" placeholder="Filter…" value="${esc(purSearch)}"></div>
     <button class="btn" onclick="newPurchase()">+ Record purchase</button>
   </div>
   <div class="panel"><div class="panel-head"><h3>Stock received</h3></div><div class="panel-body">
   ${list.length?`<table><thead><tr><th>Ref</th><th>Date</th><th>Supplier</th><th>Product</th>
       <th class="right">Qty</th><th class="right">Unit cost</th><th class="right">Total</th></tr></thead>
     <tbody>${list.map(p=>`<tr><td><b>${esc(p.ref)}</b></td><td class="muted">${fmtDate(p.date)}</td>
        <td>${esc(supName(p.supplierId)||"—")}</td><td>${esc(prodName(p.productId))}</td>
        <td class="right num">${qty(p.qty)}</td><td class="right num">${money(p.cost)}</td>
        <td class="right num">${money(p.qty*p.cost)}</td></tr>`).join("")}</tbody></table>`
    : emptyState("No purchases recorded","Record stock you receive to increase inventory.","+ Record purchase","newPurchase()")}
   </div></div>`;
  bindSearch("pQ",v=>{purSearch=v;viewPurchases();});
}
function newPurchase(prefillPid){
  if(!DB.products.length){ toast("Add products first"); go("inventory"); return; }
  openModal("Record purchase / restock",`
    <div class="grid2">
      <div class="field"><label>Product *</label><select id="pu_prod">
        ${DB.products.map(p=>`<option value="${p.id}">${esc(p.name)} (${qty(p.stock)} in stock)</option>`).join("")}</select></div>
      <div class="field"><label>Supplier</label><select id="pu_sup"><option value="">—</option>
        ${DB.suppliers.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div>
      <div class="field"><label>Quantity *</label><input id="pu_qty" type="number" min="1" step="1" value="1"></div>
      <div class="field"><label>Unit cost (₦)</label><input id="pu_cost" type="number" min="0" step="0.01" value="0"></div>
      <div class="field"><label>Date</label><input id="pu_date" type="date" value="${todayISO()}"></div>
    </div>
    <label style="font-size:12px;display:flex;gap:7px;align-items:center;color:var(--gray-700)">
      <input type="checkbox" id="pu_updcost" checked> Update product's cost price to this unit cost</label>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="savePurchase()">Add to stock</button>`);
  if(prefillPid){ const sel=document.getElementById("pu_prod"); if(sel) sel.value=prefillPid; }
}
async function savePurchase(){
  const pid=val("pu_prod"); const q=Math.floor(+val("pu_qty")||0);
  if(!pid||q<1) return toast("Choose product and quantity");
  const c=+val("pu_cost")||0;
  const ref="PO-"+String(DB.purchases.length+1).padStart(4,"0");
  try{
    await chk(sb.from("purchases").insert({ref,date:val("pu_date")||todayISO(),product_id:pid,
      supplier_id:val("pu_sup")||null,qty:q,cost:c,created_by:SESSION.name}));
    await chk(sb.rpc("adjust_stock",{pid, delta:q}));
    if(document.getElementById("pu_updcost").checked && c>0) await chk(sb.from("products").update({cost:c}).eq("id",pid));
    closeModal(); toast("Stock updated"); await refresh();
  }catch(e){ fail(e); }
}

/* =================================================================
   REPORTS
================================================================= */
let rFrom=null, rTo=null;
function viewReports(){
  const from=rFrom||firstOfMonth(), to=rTo||todayISO();
  const sales=DB.sales.filter(s=>!s.voidedAt && s.date>=from && s.date<=to);
  const revenue=sales.reduce((a,s)=>a+s.total,0);
  const collected=sales.reduce((a,s)=>a+s.paid,0);
  const outstanding=revenue-collected;
  const cogs=sales.reduce((a,s)=>a+s.items.reduce((x,i)=>{const p=prod(i.productId);return x+(p?p.cost:0)*i.qty;},0),0);
  const tally={};
  sales.forEach(s=>s.items.forEach(i=>{ tally[i.name]=tally[i.name]||{qty:0,rev:0}; tally[i.name].qty+=i.qty; tally[i.name].rev+=i.qty*i.price; }));
  const top=Object.entries(tally).sort((a,b)=>b[1].rev-a[1].rev).slice(0,8);
  const stockValue=DB.products.reduce((s,p)=>s+p.stock*(p.cost||0),0);
  $view().innerHTML=`
   <div class="toolbar">
     <div class="field" style="margin:0"><label>From</label><input type="date" id="r_from" value="${from}"></div>
     <div class="field" style="margin:0"><label>To</label><input type="date" id="r_to" value="${to}"></div>
     <button class="btn ghost" onclick="applyReport()">Apply</button>
     <button class="btn ghost" onclick="window.print()">Print report</button>
   </div>
   <div class="cards">
     <div class="card"><div class="label">Revenue</div><div class="value num">${money(revenue)}</div><div class="sub">${sales.length} sale(s)</div></div>
     <div class="card"><div class="label">Collected</div><div class="value num">${money(collected)}</div><div class="sub">cash received</div></div>
     <div class="card"><div class="label">Outstanding</div><div class="value num">${money(outstanding)}</div><div class="sub">to be collected</div></div>
     <div class="card"><div class="label">Gross profit (est.)</div><div class="value num">${money(revenue-cogs)}</div><div class="sub">revenue − cost of goods</div></div>
   </div>
   ${reportTrendPanel(from,to)}
   <div class="panel"><div class="panel-head"><h3>Top products in range</h3></div><div class="panel-body">
     ${top.length?`<table><thead><tr><th>Product</th><th class="right">Qty sold</th><th class="right">Revenue</th></tr></thead>
       <tbody>${top.map(([n,d])=>`<tr><td><b>${esc(n)}</b></td><td class="right num">${qty(d.qty)}</td><td class="right num">${money(d.rev)}</td></tr>`).join("")}</tbody></table>`
      :`<div class="empty">No sales in this range.</div>`}
   </div></div>
   <div class="panel"><div class="panel-head"><h3>Inventory snapshot (today)</h3></div><div class="panel-body">
     <table><tbody>
       <tr><td>Total products</td><td class="right num">${DB.products.length}</td></tr>
       <tr><td>Units in stock</td><td class="right num">${qty(DB.products.reduce((s,p)=>s+p.stock,0))}</td></tr>
       <tr><td>Low-stock items</td><td class="right num">${DB.products.filter(p=>p.stock<=(p.reorder||0)).length}</td></tr>
       <tr><td>Stock value (at cost)</td><td class="right num">${money(stockValue)}</td></tr>
     </tbody></table>
   </div></div>`;
}
function applyReport(){ rFrom=val("r_from"); rTo=val("r_to"); viewReports(); }
function firstOfMonth(){ const d=new Date(); return new Date(d.getFullYear(),d.getMonth(),1).toISOString().slice(0,10); }

/* =================================================================
   SETTINGS
================================================================= */
function viewSettings(){
  const s=DB.settings;
  const isAdmin = SESSION.role==="Admin";
  $view().innerHTML=`
   <div class="panel"><div class="panel-head"><h3>Company details (shown on invoices)</h3></div>
   <div class="panel-body" style="padding:18px">
     <div class="grid2">
       <div class="field"><label>Company name</label><input id="set_co" value="${esc(s.company||"")}"></div>
       <div class="field"><label>Phone</label><input id="set_phone" value="${esc(s.phone||"")}"></div>
       <div class="field"><label>Email</label><input id="set_email" value="${esc(s.email||"")}"></div>
       <div class="field"><label>Address</label><input id="set_addr" value="${esc(s.address||"")}"></div>
     </div>
     <button class="btn" onclick="saveSettings()">Save details</button>
   </div></div>

   <div class="panel"><div class="panel-head"><h3>Your account</h3></div>
   <div class="panel-body" style="padding:18px">
     <p style="margin-top:0">Signed in as <b>${esc(SESSION.name)}</b> <span class="muted">(${esc(SESSION.email)})</span> — ${roleTag(SESSION.role)}</p>
     <button class="btn ghost" onclick="logout()">Sign out</button>
   </div></div>

   <div class="panel"><div class="panel-head"><h3>Staff &amp; roles</h3>
     ${isAdmin?`<button class="btn sm" onclick="addStaff()">+ Add staff</button>`:''}</div>
   <div class="panel-body">${staffRows(isAdmin)}
     ${isAdmin?'':'<p class="hint" style="padding:0 18px 12px">Only an Admin can add staff or change roles.</p>'}
   </div></div>

   <div class="panel"><div class="panel-head"><h3>Backup</h3></div>
   <div class="panel-body" style="padding:18px">
     <p class="muted" style="margin-top:0">Your live data is stored safely in Supabase. You can also download a JSON snapshot anytime.</p>
     <button class="btn" onclick="exportData()">⭳ Download data snapshot (.json)</button>
   </div></div>`;
}
async function saveSettings(){
  const row={company:val("set_co").trim()||"My Company",phone:val("set_phone").trim(),
    email:val("set_email").trim(),address:val("set_addr").trim()};
  try{ await chk(sb.from("settings").update(row).eq("id",1)); toast("Settings saved"); await loadAll(); }
  catch(e){ fail(e); }
}
function exportData(){
  const blob=new Blob([JSON.stringify(DB,null,2)],{type:"application/json"});
  const a=document.createElement("a"); a.href=URL.createObjectURL(blob);
  a.download="adoc-inventory-snapshot-"+todayISO()+".json"; a.click();
  toast("Snapshot downloaded");
}

/* ---- staff management ---- */
function roleTag(r){ return `<span class="tag${r==="Admin"?" dark":""}">${esc(r||"Staff")}</span>`; }
function staffRows(isAdmin){
  if(!DB.staff.length) return `<div class="empty">No staff profiles yet.</div>`;
  return `<table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th>${isAdmin?'<th class="right">Actions</th>':''}</tr></thead>
    <tbody>${DB.staff.map(s=>`<tr>
      <td><b>${esc(s.full_name||"—")}</b>${s.id===SESSION.id?' <span class="tag">you</span>':''}</td>
      <td class="muted">${esc(s.email||"")}</td>
      <td>${roleTag(s.role)}</td>
      <td class="muted">${fmtDate(s.created_at)}</td>
      ${isAdmin?`<td class="right"><button class="iconbtn" onclick="editStaff('${s.id}')">Edit</button>${s.id===SESSION.id?'':`<button class="iconbtn" onclick="delStaff('${s.id}')">Delete</button>`}</td>`:''}
    </tr>`).join("")}</tbody></table>`;
}
function addStaff(){
  openModal("Add staff login",`
    <div class="field"><label>Name *</label><input id="st_name"></div>
    <div class="grid2">
      <div class="field"><label>Email *</label><input id="st_email" type="email"></div>
      <div class="field"><label>Role</label><select id="st_role"><option>Staff</option><option>Manager</option><option>Admin</option></select></div>
    </div>
    <div class="field"><label>Temporary password *</label><input id="st_pass" type="text" placeholder="At least 6 characters"></div>
    <p class="hint">Share this email + password with the staff member — they sign in the same way (plus the passkey). You can change their role here anytime.</p>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="saveStaff()">Create login</button>`);
}
async function saveStaff(){
  const name=val("st_name").trim(), email=val("st_email").trim(), pass=val("st_pass"), role=val("st_role");
  if(!name||!email) return toast("Name and email are required");
  if(pass.length<6) return toast("Password must be at least 6 characters");
  try{
    const cfg=getCfg();
    // throwaway client so creating the login does NOT replace the admin's session
    const tmp=supabase.createClient(cfg.url,cfg.key,{auth:{persistSession:false,storageKey:"adoc_tmp_auth"}});
    const {data,error}=await tmp.auth.signUp({email,password:pass,options:{data:{full_name:name}}});
    if(error) throw error;
    const newId=data.user&&data.user.id;
    if(newId) await chk(sb.from("staff").upsert({id:newId,email,full_name:name,role}));
    try{ await tmp.auth.signOut(); }catch(e){}
    closeModal(); toast("Staff login created"); await refresh();
  }catch(e){ fail(e); }
}
function editStaff(id){
  const s=DB.staff.find(x=>x.id===id);
  openModal("Edit staff",`
    <div class="field"><label>Name</label><input id="se_name" value="${esc(s.full_name||"")}"></div>
    <div class="field"><label>Email</label><input value="${esc(s.email||"")}" disabled></div>
    <div class="field"><label>Role</label><select id="se_role">
      ${["Staff","Manager","Admin"].map(r=>`<option ${s.role===r?"selected":""}>${r}</option>`).join("")}</select></div>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button>
     <button class="btn" onclick="saveStaffEdit('${id}')">Save</button>`);
}
async function saveStaffEdit(id){
  try{
    await chk(sb.from("staff").update({full_name:val("se_name").trim(),role:val("se_role")}).eq("id",id));
    closeModal(); toast("Staff updated"); await refresh();
  }catch(e){ fail(e); }
}
async function delStaff(id){
  const s=DB.staff.find(x=>x.id===id);
  confirmDel(`Delete staff "${esc(s.full_name||s.email)}"? This permanently removes their login.`, async ()=>{
    try{ await chk(sb.rpc("delete_staff",{target:id})); toast("Staff removed"); await refresh(); }
    catch(e){ fail(e); }
  });
}

/* =================================================================
   PRINT — INVOICE & RECEIPT
================================================================= */
const LOGO_SRC = "data:image/png;base64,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";
function coBlock(){
  const s=DB.settings;
  return `<div>${LOGO_SRC&&!LOGO_SRC.startsWith("__")?`<img src="${LOGO_SRC}" alt="ADOC" style="height:48px;display:block;margin-bottom:10px">`:""}
    <div class="co">${esc(s.company||"")}</div>
    <div class="co-sub">${[s.address,s.phone,s.email].filter(Boolean).map(esc).join(" · ")}</div></div>`;
}
function printInvoice(id){
  const s=DB.sales.find(x=>x.id===id); const c=cust(s.customerId); const bal=s.total-s.paid;
  document.getElementById("printArea").innerHTML=`<div class="doc">
    <div class="doc-head">${coBlock()}
      <div class="doc-title"><div class="t">INVOICE</div>
        <div style="font-size:13px;margin-top:4px">${esc(s.invoiceNo)}</div>
        <div style="font-size:12px;color:#444">${fmtDate(s.date)}</div></div></div>
    <div class="doc-meta">
      <div><div style="color:#777;font-size:11px;text-transform:uppercase">Bill to</div>
        <b>${esc(c?c.name:"Walk-in customer")}</b>
        ${c?`<div style="font-size:12px;color:#444">${[c.phone,c.email,c.address].filter(Boolean).map(esc).join("<br>")}</div>`:""}</div>
      <div class="right"><div style="color:#777;font-size:11px;text-transform:uppercase">Status</div>
        <b>${bal<=0?"PAID":(s.paid>0?"PART-PAID":"UNPAID")}</b></div>
    </div>
    <table><thead><tr><th>#</th><th>Description</th><th class="right">Qty</th><th class="right">Unit price</th><th class="right">Amount</th></tr></thead>
      <tbody>${s.items.map((i,ix)=>`<tr><td>${ix+1}</td><td>${esc(i.name)}</td>
        <td class="right">${qty(i.qty)} ${esc(i.unit||"")}</td><td class="right">${money(i.price)}</td>
        <td class="right">${money(i.price*i.qty)}</td></tr>`).join("")}</tbody></table>
    <table class="totals">
      <tr><td>Subtotal</td><td class="right">${money(s.subtotal)}</td></tr>
      ${s.discount?`<tr><td>Discount</td><td class="right">- ${money(s.discount)}</td></tr>`:""}
      <tr class="grand"><td>Total</td><td class="right">${money(s.total)}</td></tr>
      <tr><td>Paid</td><td class="right">${money(s.paid)}</td></tr>
      <tr><td><b>Balance due</b></td><td class="right"><b>${money(bal)}</b></td></tr>
    </table>
    ${s.note?`<div style="font-size:12px;color:#444"><b>Note:</b> ${esc(s.note)}</div>`:""}
    <div class="doc-foot"><div>Thank you for your business.</div><div>Served by ${esc(s.by||"")}</div></div>
  </div>`;
  window.print();
}
async function printReceipt(id){
  const s=DB.sales.find(x=>x.id===id); const c=cust(s.customerId); const bal=s.total-s.paid;
  let rcpNo="RCP";
  try{ const {data}=await chk(sb.rpc("next_receipt_no")); rcpNo=data; }catch(e){ fail(e); return; }
  document.getElementById("printArea").innerHTML=`<div class="doc">
    <div class="doc-head">${coBlock()}
      <div class="doc-title"><div class="t">RECEIPT</div>
        <div style="font-size:13px;margin-top:4px">${esc(rcpNo)}</div>
        <div style="font-size:12px;color:#444">${fmtDate(todayISO())}</div></div></div>
    <div class="doc-meta">
      <div><div style="color:#777;font-size:11px;text-transform:uppercase">Received from</div>
        <b>${esc(c?c.name:"Walk-in customer")}</b></div>
      <div class="right"><div style="color:#777;font-size:11px;text-transform:uppercase">For invoice</div><b>${esc(s.invoiceNo)}</b></div>
    </div>
    <table><thead><tr><th>Description</th><th class="right">Amount</th></tr></thead>
      <tbody><tr><td>Payment received against invoice ${esc(s.invoiceNo)}</td><td class="right">${money(s.paid)}</td></tr></tbody></table>
    <table class="totals">
      <tr><td>Invoice total</td><td class="right">${money(s.total)}</td></tr>
      <tr class="grand"><td>Amount paid</td><td class="right">${money(s.paid)}</td></tr>
      <tr><td>Balance</td><td class="right">${money(bal)}</td></tr>
    </table>
    ${bal<=0?`<div class="stamp">PAID IN FULL</div>`:""}
    <div class="doc-foot"><div>This is an official receipt.</div><div>Issued by ${esc(SESSION?SESSION.name:"")}</div></div>
  </div>`;
  window.print();
}
