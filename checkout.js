let loc = null;
const wk = () => new Date().toISOString().slice(0, 10);
async function boot() {
  try { await loadMenu(); } catch { $('#app').innerHTML = '<div class="state">Could not load. <button class="add" onclick="location.reload()">Retry</button></div>'; return; }
  $('#biz').textContent = M.settings.business_name; render();
}
function render() {
  const L = lines();
  if (!L.length) { $('#app').innerHTML = '<div class="state">Your cart is empty.<br><br><a class="btn go2" href="/order">Browse Menu</a></div>'; return; }
  $('#app').innerHTML = `<section class="cobox"><h3>Your Order <a class="edit" href="/order">Edit items</a></h3>${L.map(l => `<div class="cl"><div><b>${esc(l.it.name)}</b><br><small>${fq(l.it, l.qty)}${slotsOf(l.it) ? ' thali' + (l.qty > 1 ? 's' : '') : ''}${l.sel ? ' · ' + esc(slotsOf(l.it).map((sl, k) => sl.options[l.sel[k]].name).join(', ')) : ''}</small></div><b>${money(l.total)}</b></div>`).join('')}</section>
  <form id="co" novalidate><section class="cobox"><h3>Your Details</h3><label>Your name</label><input name="name" required autocomplete="name">
  <label>Mobile number</label><input name="phone" type="tel" inputmode="numeric" maxlength="13" required autocomplete="tel">
  <label>Order type</label><select name="type"><option>Delivery</option><option>Pickup</option><option>Event Catering</option></select>
  <div id="addrBox"><label>Address</label><textarea name="address" rows="2" autocomplete="street-address"></textarea><button type="button" class="locbtn" id="loc">📍 Use my current location</button><div class="locmsg" id="locmsg"></div></div>
  <label id="dateL">Required date (optional)</label><input name="date" type="date" min="${wk()}">
  <label>Crockery / Cutlery needed?</label><div class="radios"><label><input type="radio" name="cutlery" value="no" checked>No</label><label><input type="radio" name="cutlery" value="yes">Yes${S_('cutlery_fee') ? ' (+' + money(S_('cutlery_fee')) + ')' : ' (free)'}</label></div>
  <label>Special instructions (optional)</label><textarea name="notes" rows="2"></textarea></section>
  <section class="cobox"><h3>Bill Summary</h3><div class="sum2" id="sum"></div></section><div id="msg"></div>
  <button class="btn go2 big" id="place">Place Order on WhatsApp</button><p class="ds c">Your order is sent to us on WhatsApp. It is confirmed only after we review it.</p></form>`;
  const f = $('#co'); f.onchange = recalc; f.onsubmit = place; $('#loc').onclick = getLoc; recalc();
}
function recalc() {
  const f = $('#co'), t = f.type.value, yes = f.cutlery.value === 'yes'; $('#addrBox').hidden = t === 'Pickup';
  $('#dateL').textContent = t === 'Event Catering' ? 'Event date (required)' : 'Required date (optional)';
  const s = subtotal(), cf = yes ? S_('cutlery_fee') : 0, free = S_('free_delivery_above'), df = t === 'Delivery' && !(free > 0 && s >= free) ? S_('delivery_fee') : 0;
  $('#sum').innerHTML = `<div><span>Subtotal</span><span>${money(s)}</span></div>${yes ? `<div><span>Crockery / Cutlery</span><span>${cf ? money(cf) : 'FREE'}</span></div>` : ''}${t === 'Delivery' ? `<div><span>Delivery charge</span><span>${df ? money(df) : 'FREE'}</span></div>` : ''}<div class="g"><span>Grand Total</span><span>${money(s + cf + df)}</span></div>${t === 'Delivery' && df && free > 0 ? `<div class="hint">Add ${money(free - s)} more for FREE delivery</div>` : ''}`;
}
function getLoc() {
  const m = $('#locmsg'); if (!navigator.geolocation) { m.textContent = 'Location is not supported on this device. Please type your address.'; return; }
  m.className = 'locmsg'; m.textContent = 'Getting your location…';
  navigator.geolocation.getCurrentPosition(p => { loc = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }; m.className = 'locmsg ok'; m.innerHTML = `Location attached ✓ <a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${loc.lat},${loc.lng}">View on Google Maps</a>`; },
    err => { m.className = 'locmsg'; m.textContent = err.code === 1 ? 'Location permission was denied. Allow it in your browser settings, or type your address.' : 'Could not get your location. Please type your address.'; }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}
async function place(e) {
  e.preventDefault(); const b = $('#place'), data = Object.fromEntries(new FormData(e.target)); data.cutlery = data.cutlery === 'yes';
  data.cart = cart.map(c => ({ id: c.id, qty: c.qty, sel: c.sel })); if (loc && data.type !== 'Pickup') { data.lat = loc.lat; data.lng = loc.lng; } $('#msg').innerHTML = '';
  b.disabled = true; b.textContent = 'Placing order…';
  try {
    const r = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Could not place order');
    cart = []; try { localStorage.removeItem('mc_cart2'); } catch {}
    document.querySelector('.steps').innerHTML = '<li class="d">Menu</li><li class="d">Cart</li><li class="d">Details</li><li class="on">WhatsApp</li>';
    $('#app').innerHTML = `<section class="cobox done"><div class="ok">✅</div><h3>Order #${j.id} received!</h3><p>Estimated total: <b>${money(j.total)}</b></p><p>WhatsApp is opening with your order filled in. Just press <b>SEND</b>. We will review it and confirm with the final bill.</p><a class="btn wa2" href="${esc(j.wa)}">Open WhatsApp again</a><p><a class="edit" href="/order">← Back to menu</a></p></section>`;
    scrollTo(0, 0); location.href = j.wa;
  } catch (err) { $('#msg').innerHTML = `<div class="err">${esc(err.message)}</div>`; b.disabled = false; b.textContent = 'Place Order on WhatsApp'; }
}
boot();
