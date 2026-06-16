/* =================================================================
   Tier 4 — Price tiers / bulk pricing
   A product keeps its retail "price" plus optional wholesale and
   distributor prices. A customer has a price_tier; sales auto-apply it.
   A tier price of 0 means "fall back to retail".
================================================================= */
function tierPrice(p, tier){
  if(!p) return 0;
  if(tier === "wholesale"   && num(p.price_wholesale)   > 0) return num(p.price_wholesale);
  if(tier === "distributor" && num(p.price_distributor) > 0) return num(p.price_distributor);
  return num(p.price);
}

/* the tier of the customer currently selected in the sale form */
function currentSaleTier(){
  const c = cust(val("s_cust"));
  return (c && c.price_tier) || "retail";
}

/* re-price every cart line to the selected customer's tier */
function repriceCart(){
  const tier = currentSaleTier();
  cart.forEach(i => { const p = prod(i.productId); if(p) i.price = tierPrice(p, tier); });
  renderCart();
}
