/* =================================================================
   Tier 4 — Lightweight inline-SVG charts (no library, black & white)
================================================================= */
function barChartSVG(data, opts){
  opts = opts || {};
  const w = opts.w || 680, h = opts.h || 180, pad = 24;
  const max = Math.max(1, ...data.map(d => d.value));
  const n = data.length || 1;
  const bw = (w - pad*2) / n;
  const bars = data.map((d,i)=>{
    const bh = (h - pad*2) * (d.value / max);
    const x = pad + i*bw, y = h - pad - bh;
    return `<rect x="${(x+bw*0.15).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw*0.7).toFixed(1)}" height="${Math.max(0,bh).toFixed(1)}" fill="#111">`
         + `<title>${esc(d.label)}: ${esc(opts.fmt?opts.fmt(d.value):String(d.value))}</title></rect>`;
  }).join("");
  const labels = data.map((d,i)=>{
    if(n>10 && i%Math.ceil(n/8)!==0 && i!==n-1) return "";
    const x = pad + i*bw + bw/2;
    return `<text x="${x.toFixed(1)}" y="${h-6}" font-size="9" fill="#777" text-anchor="middle">${esc(d.label)}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="xMidYMid meet" style="display:block">
    <line x1="${pad}" y1="${h-pad}" x2="${w-pad}" y2="${h-pad}" stroke="#ddd"/>${bars}${labels}</svg>`;
}

/* revenue per day for a list of ISO dates */
function revenueByDates(isoDates){
  return isoDates.map(iso=>({
    iso,
    label: new Date(iso).toLocaleDateString("en-NG",{day:"2-digit",month:"short"}),
    value: liveSales().filter(s=>s.date===iso).reduce((a,s)=>a+s.total,0)
  }));
}
function lastNDays(days){
  const out=[]; const today=new Date(todayISO());
  for(let i=days-1;i>=0;i--){ const d=new Date(today); d.setDate(today.getDate()-i); out.push(d.toISOString().slice(0,10)); }
  return out;
}
function rangeDays(from,to){
  const out=[]; let d=new Date(from); const end=new Date(to); let guard=0;
  while(d<=end && guard<400){ out.push(d.toISOString().slice(0,10)); d.setDate(d.getDate()+1); guard++; }
  return out;
}

function salesTrendPanel(days,title){
  const data=revenueByDates(lastNDays(days));
  if(data.reduce((a,d)=>a+d.value,0)<=0) return "";   // nothing to plot yet
  return `<div class="panel"><div class="panel-head"><h3>${esc(title)}</h3></div>
    <div class="panel-body" style="padding:14px 16px">${barChartSVG(data,{fmt:money})}</div></div>`;
}
function reportTrendPanel(from,to){
  const data=revenueByDates(rangeDays(from,to));
  if(!data.length) return "";
  return `<div class="panel"><div class="panel-head"><h3>Daily revenue</h3></div>
    <div class="panel-body" style="padding:14px 16px">${barChartSVG(data,{fmt:money})}</div></div>`;
}
