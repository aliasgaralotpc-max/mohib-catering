const $ = s => document.querySelector(s), money = n => '₹' + Number(n).toLocaleString('en-IN');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let M = { settings: {}, categories: [], items: [] }, active = 'all', cart = [], checkoutOpen = false;
try { cart = JSON.parse(localStorage.getItem('mc_cart') || '[]'); } catch { cart = []; }
const saveCart = () => { checkoutOpen = false; try { localStorage.setItem('mc_cart', JSON.stringify(cart)); } catch {} renderCart(); };
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); setTimeout(() => e.classList.remove('on'), 1800); };

async function load() {
  try {
    const r = await fetch('/api/menu'); if (!r.ok) throw 0; M = await r.json();
  } catch { $('#loading').innerHTML = 'Could not load the menu. <button class="btn gold" onclick="location.reload()">Retry</button>'; return; }
  const S = M.settings; document.title = S.business_name + ' – Order Food Online';
  $('#bizName').textContent = $('#fName').textContent = S.business_name; $('#tagline').textContent = S.tagline;
  $('#callBtn').href = 'tel:+91' + S.phone.slice(-10); $('#fPhone').href = $('#callBtn').href; $('#fPhone').textContent = S.phone;
  $('#waBtn').href = $('#floatWa').href = `https://wa.me/${S.whatsapp}?text=${encodeURIComponent('Hello ' + S.business_name + ', I would like to enquire about catering.')}`;
  $('#fAddr').textContent = S.address; $('#offerText').textContent = S.offer_text;
  cart = cart.filter(c => M.items.some(i => i.id === c.id)); saveCart();
  $('#loading').remove(); renderChips(); renderMenu();
}
const card = i => `<article class="card"><div class="pic">${i.old_price > i.price ? '<span class="tag">OFFER</span>' : ''}<span>${esc(i.emoji)}</span>${i.image ? `<img loading="lazy" src="${esc(i.image)}" alt="${esc(i.name)}" onerror="this.remove()">` : ''}</div>
<div class="cb"><h4>${esc(i.name)}</h4><p>${esc(i.description)}</p><div class="pr"><div><b>${money(i.price)}</b>${i.old_price > i.price ? `<s>${money(i.old_price)}</s>` : ''}<br><small>${esc(i.unit)}</small></div>
<button class="add" data-id="${i.id}" ${i.available ? '' : 'disabled'}>${i.available ? 'Add to Cart' : 'Unavailable'}</button></div></div></article>`;
function renderChips() {
  $('#chips').innerHTML = ['all', ...M.categories.map(c => c.id)].map(id => `<button class="chip ${id === active ? 'on' : ''}" data-c="${id}">${id === 'all' ? 'All' : esc(M.categories.find(c => c.id === id).name)}</button>`).join('');
}
function renderMenu() {
  const q = $('#search').value.trim().toLowerCase(); let html = '';
  for (const c of M.categories) {
    if (active !== 'all' && active !== c.id) continue;
    const its = M.items.filter(i => i.category_id === c.id && (!q || (i.name + ' ' + i.description).toLowerCase().includes(q)));
    if (its.length) html += `<h3 class="cat">${esc(c.name)}</h3><div class="grid">${its.map(card).join('')}</div>`;
  }
  $('#menuBody').innerHTML = html || '<div class="state">No dishes found.</div>';
  const offers = M.items.filter(i => i.available && i.old_price > i.price);
  $('#offers').hidden = !offers.length && !M.settings.offer_text; $('#offerGrid').innerHTML = offers.map(card).join('');
}
document.addEventListener('click', e => {
  const t = e.target;
  if (t.dataset.id && t.classList.contains('add')) { const id = +t.dataset.id, l = cart.find(c => c.id === id); l ? l.qty++ : cart.push({ id, qty: 1 }); saveCart(); toast('Added to cart'); }
  if (t.dataset.c) { active = t.dataset.c === 'all' ? 'all' : +t.dataset.c; renderChips(); renderMenu(); }
});
$('#search').addEventListener('input', renderMenu);

// ---- cart ----
const lines = () => cart.map(c => ({ ...M.items.find(i => i.id === c.id), qty: c.qty })).filter(l => l.id);
const subtotal = () => lines().reduce((s, l) => s + l.price * l.qty, 0);
const fee = type => type === 'Delivery' && subtotal() < +M.settings.free_delivery_above ? +M.settings.delivery_fee : 0;
const openCart = on => { $('#drawer').classList.toggle('on', on); $('#scrim').classList.toggle('on', on); $('#drawer').setAttribute('aria-hidden', !on); };
$('#openCart').onclick = () => openCart(true); $('#closeCart').onclick = $('#scrim').onclick = () => openCart(false);
function renderCart() {
  $('#cartCount').textContent = cart.reduce((s, c) => s + c.qty, 0);
  if (checkoutOpen === 'done') return; if (!M.items.length) return;
  const L = lines();
  if (!L.length) { $('#cartBody').innerHTML = '<div class="state">Your cart is empty.<br>Add some delicious dishes!</div>'; return; }
  const keep = $('#cartBody form') ? new FormData($('#cartBody form')) : null; const v = k => esc(keep?.get(k) || '');
  $('#cartBody').innerHTML = L.map(l => `<div class="line"><div><b>${esc(l.name)}</b><br><small>${money(l.price)} ${esc(l.unit)}</small></div><b>${money(l.price * l.qty)}</b>
    <div class="qty"><button data-q="-1" data-i="${l.id}" aria-label="Decrease">−</button>${l.qty}<button data-q="1" data-i="${l.id}" aria-label="Increase">+</button></div><button class="rm" data-rm="${l.id}">Remove</button></div>`).join('') +
    `<div class="sum" id="sum"></div>
    <form id="co" novalidate><label>Your name</label><input name="name" required autocomplete="name" value="${v('name')}">
    <label>Mobile number</label><input name="phone" type="tel" inputmode="numeric" maxlength="13" required autocomplete="tel" value="${v('phone')}">
    <label>Order type</label><select name="type"><option>Delivery</option><option>Pickup</option><option>Event Catering</option></select>
    <label id="addrL">Delivery address</label><textarea name="address" rows="2" autocomplete="street-address">${v('address')}</textarea>
    <div id="dateBox"><label id="dateL">Date needed (optional)</label><input name="date" type="date" min="${new Date().toISOString().slice(0, 10)}"></div>
    <label>Special instructions (optional)</label><textarea name="notes" rows="2">${v('notes')}</textarea>
    <div id="msg"></div><button class="btn" id="place">Place Order on WhatsApp</button></form>`;
  if (keep) { $('#co [name=type]').value = keep.get('type'); $('#co [name=date]').value = keep.get('date') || ''; }
  $('#co [name=type]').onchange = typeChange; typeChange(); $('#co').onsubmit = place;
}
function typeChange() {
  const t = $('#co [name=type]').value; $('#dateL').textContent = t === 'Event Catering' ? 'Event date (required)' : 'Date needed (optional)'; $('#addrL').hidden = $('#co [name=address]').hidden = t === 'Pickup';
  const s = subtotal(), f = fee(t), tot = s + f;
  $('#sum').innerHTML = `<div><span>Subtotal</span><span>${money(s)}</span></div>${t === 'Delivery' ? `<div><span>Delivery charge</span><span>${f ? money(f) : 'FREE'}</span></div>` : ''}<div class="g"><span>Grand Total</span><span>${money(tot)}</span></div>`;
}
$('#cartBody').addEventListener('click', e => {
  const t = e.target, l = cart.find(c => c.id == (t.dataset.i || t.dataset.rm));
  if (t.dataset.q && l) { l.qty += +t.dataset.q; if (l.qty < 1) cart = cart.filter(c => c !== l); saveCart(); }
  if (t.dataset.rm) { cart = cart.filter(c => c !== l); saveCart(); }
});
async function place(e) {
  e.preventDefault(); const f = e.target, b = $('#place'), data = Object.fromEntries(new FormData(f)); data.cart = cart; $('#msg').innerHTML = '';
  b.disabled = true; b.textContent = 'Placing order…';
  try {
    const r = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Could not place order');
    cart = []; try { localStorage.removeItem('mc_cart'); } catch {} checkoutOpen = 'done'; $('#cartCount').textContent = 0;
    $('#cartBody').innerHTML = `<div class="done"><div class="ok">✅</div><h3>Order #${j.id} received!</h3><p>Total: <b>${money(j.total)}</b></p><p>WhatsApp is opening with your order filled in. Just press <b>SEND</b> to confirm it with us.</p>
      <a class="btn wa" href="${esc(j.wa)}">Open WhatsApp again</a><p><button class="rm" onclick="checkoutOpen=false;openCart(false);renderCart()">Back to menu</button></p></div>`;
    location.href = j.wa;
  } catch (err) { $('#msg').innerHTML = `<div class="err">${esc(err.message)}</div>`; b.disabled = false; b.textContent = 'Place Order on WhatsApp'; }
}
renderCart(); load();
