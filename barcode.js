/* =================================================================
   Tier 2 — Barcode scanning for sales
   Two ways to scan, both feed the same lookup:
   1) USB / keyboard-wedge scanner — types the code into the box + Enter
      (works everywhere, no library, most reliable for a counter).
   2) Phone/computer camera — html5-qrcode loaded on demand from a CDN.
      If the camera or library is unavailable, the box still works.
================================================================= */

function findByBarcode(code){
  const c=String(code).trim().toLowerCase();
  if(!c) return null;
  return DB.products.find(p=>String(p.barcode||"").trim().toLowerCase()===c) || null;
}

/* read the box, add the matching product to the sale cart */
function onBarcode(inputId){
  const el=document.getElementById(inputId); if(!el) return;
  const code=el.value.trim(); if(!code) return;
  const p=findByBarcode(code);
  if(!p){ toast("No product has barcode "+code); el.value=""; el.focus(); return; }
  if(p.stock<=0){ toast(`${p.name} is out of stock`); el.value=""; el.focus(); return; }
  addPidToCart(p.id);          // defined in app.js
  el.value=""; el.focus();
}

/* ---- camera scanning (best-effort enhancement) ---- */
let _scanner=null;
async function scanCamera(targetId){
  const host=document.getElementById("s_cam"); if(!host) return;
  if(_scanner){ stopScan(); return; }
  try{ await ensureScanLib(); }
  catch(e){ return toast("Camera scanner unavailable — scan or type into the box instead"); }
  host.innerHTML=`<div id="scanBox" style="width:100%;max-width:320px;margin-top:8px"></div>
     <button class="btn ghost sm" type="button" onclick="stopScan()" style="margin-top:6px">Stop camera</button>`;
  try{
    _scanner=new Html5Qrcode("scanBox");
    await _scanner.start({facingMode:"environment"}, {fps:10, qrbox:{width:250,height:150}},
      (text)=>{ const t=document.getElementById(targetId); if(t){ t.value=text; onBarcode(targetId); } stopScan(); });
  }catch(e){ toast("Could not start camera — check browser permissions"); stopScan(); }
}
async function stopScan(){
  if(_scanner){ try{ await _scanner.stop(); }catch(e){} try{ _scanner.clear(); }catch(e){} _scanner=null; }
  const host=document.getElementById("s_cam"); if(host) host.innerHTML="";
}
function ensureScanLib(){
  return new Promise((resolve,reject)=>{
    if(window.Html5Qrcode) return resolve();
    const sc=document.createElement("script");
    sc.src="https://cdn.jsdelivr.net/npm/html5-qrcode";
    sc.onload=()=> window.Html5Qrcode ? resolve() : reject(new Error("no global"));
    sc.onerror=()=> reject(new Error("load failed"));
    document.head.appendChild(sc);
  });
}
