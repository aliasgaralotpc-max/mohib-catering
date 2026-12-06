const $ = s => document.querySelector(s), money = n => '₹' + Number(n).toLocaleString('en-IN');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let M = { settings: {}, categories: [], items: [] }, active = 'all', cart = [], done = false;
try { cart = JSON.parse(localStorage.getItem('mc_cart') || '[]'); } catch { cart = []; }
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); setTimeout(() => e.classList.remove('on'), 1500); };
const qtyOf = id => (cart.find(c => c.id === id) || {}).qty || 0;
const ctl = i => !i.available ? `<button class="add" disabled>Unavailable</button>` : qtyOf(i.id) ? `<div class="step"><button data-q="-1" data-i="${i.id}" aria-label="Remove one">−</button><span>${qtyOf(i.id)}</span><button data-q="1" data-i="${i.id}" aria-label="Add one">+</button></div>` : `<button class="add" data-add="${i.id}">ADD</button>`;
const card = i => `<article class="card"><div class="pic">${i.old_price > i.price ? '<span class="tag">OFFER</span>' : ''}${esc((i.name || '?')[0])}${/^\/img\//.test(i.image) ? `<img loading="lazy" src="${esc(i.image)}" alt="${esc(i.name)}" onerror="this.remove()">` : ''}</div>
<div class="cb"><h4>${esc(i.name)}</h4><p>${esc(i.description)}</p><div class="pr"><div><b>${money(i.price)}</b>${i.old_price > i.price ? `<s>${money(i.old_price)}</s>` : ''}<small>${esc(i.unit)}</small></div><div data-ctl="${i.id}">${ctl(i)}</div></div></div></article>`;

async function load() {
  try { const r = await fetch('/api/menu'); if (!r.ok) throw 0; M = await r.json(); }
  catch { $('#loading').innerHTML = 'Could not load the menu.<br><button class="add" onclick="location.reload()">Retry</button>'; return; }
  const S = M.settings; $('#biz').textContent = S.business_name; document.title = 'Order Food – ' + S.business_name;
  $('#hwa').href = `https://wa.me/${S.whatsapp}?text=${encodeURIComponent('Hello ' + S.business_name)}`;
  if (S.offer_text) { $('#offerText').textContent = S.offer_text; $('#offerText').hidden = false; }
  cart = cart.filter(c => M.items.some(i => i.id === c.id)); save(); renderChips(); renderMenu();
}
function renderChips() { $('#chips').innerHTML = ['all', ...M.categories.map(c => c.id)].map(id => `<button class="chip ${id === active ? 'on' : ''}" data-c="${id}">${id === 'all' ? 'All' : esc(M.categories.find(c => c.id === id).name)}</button>`).join(''); }
function renderMenu() {
  const q = $('#search').value.trim().toLowerCase(); let h = '';
  const offers = M.items.filter(i => i.available && i.old_price > i.price && !q && active === 'all');
  if (offers.length) h += `<h3 class="cat">Special Offers</h3><div class="grid">${offers.map(card).join('')}</div>`;
  for (const c of M.categories) {
    if (active !== 'all' && active !== c.id) continue;
    const its = M.items.filter(i => i.category_id === c.id && (!q || (i.name + ' ' + i.description).toLowerCase().includes(q)));
    if (its.length) h += `<h3 class="cat">${esc(c.name)}</h3><div class="grid">${its.map(card).join('')}</div>`;
  }
  $('#menuBody').innerHTML = h || '<div class="state">No dishes found.</div>';
}
function refreshCtl() { document.querySelectorAll('[data-ctl]').forEach(e => { const i = M.items.find(x => x.id == e.dataset.ctl); if (i) e.innerHTML = ctl(i); }); }
function save() { try { localStorage.setItem('mc_cart', JSON.stringify(cart)); } catch {} done = false; refreshCtl(); renderPill(); if ($('#sheet').classList.contains('on')) renderCart(); }
const lines = () => cart.map(c => ({ ...M.items.find(i => i.id === c.id), qty: c.qty })).filter(l => l.id);
const subtotal = () => lines().reduce((s, l) => s + l.price * l.qty, 0);
const fee = t => t === 'Delivery' && subtotal() < +M.settings.free_delivery_above ? +M.settings.delivery_fee : 0;
function renderPill() {
  const L = lines(), n = L.reduce((s, l) => s + l.qty, 0);
  $('#pill').hidden = !n || $('#sheet').classList.contains('on'); $('#pcount').textContent = n;
  $('#plabel').textContent = n + (n === 1 ? ' item added' : ' items added'); $('#ptotal').textContent = money(subtotal());
  $('#thumbs').innerHTML = L.slice(0, 3).map(l => /^\/img\//.test(l.image) ? `<span style="background-image:url('${esc(l.image)}')"></span>` : `<span>${esc(l.name[0])}</span>`).join('');
}
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.add) { cart.push({ id: +t.dataset.add, qty: 1 }); save(); }
  if (t.dataset.q) { const l = cart.find(c => c.id == t.dataset.i); if (l) { l.qty += +t.dataset.q; if (l.qty < 1) cart = cart.filter(c => c !== l); save(); } }
  if (t.dataset.rm) { cart = cart.filter(c => c.id != t.dataset.rm); save(); }
  if (t.dataset.c) { active = t.dataset.c === 'all' ? 'all' : +t.dataset.c; renderChips(); renderMenu(); scrollTo(0, 0); }
});
$('#search').addEventListener('input', renderMenu);
const openCart = on => { $('#sheet').classList.toggle('on', on); $('#scrim').classList.toggle('on', on); $('#sheet').setAttribute('aria-hidden', !on); if (on) renderCart(); renderPill(); };
$('#pill').onclick = () => openCart(true); $('#closeCart').onclick = $('#scrim').onclick = () => openCart(false);
function renderCart() {
  if (done) return; const L = lines();
  if (!L.length) { $('#cartBody').innerHTML = '<div class="state">Your cart is empty.</div>'; return; }
  const keep = $('#cartBody form') ? new FormData($('#cartBody form')) : null, v = k => esc(keep?.get(k) || '');
  $('#cartBody').innerHTML = L.map(l => `<div class="line"><div><b>${esc(l.name)}</b><br><small>${money(l.price)} ${esc(l.unit)}</small></div><b>${money(l.price * l.qty)}</b>
    <div class="step" style="justify-self:start"><button data-q="-1" data-i="${l.id}" aria-label="Decrease">−</button><span>${l.qty}</span><button data-q="1" data-i="${l.id}" aria-label="Increase">+</button></div><button class="rm" data-rm="${l.id}" style="justify-self:end">Remove</button></div>`).join('') +
    `<div class="sum" id="sum"></div><form id="co" novalidate><label>Your name</label><input name="name" required autocomplete="name" value="${v('name')}">
    <label>Mobile number</label><input name="phone" type="tel" inputmode="numeric" maxlength="13" required autocomplete="tel" value="${v('phone')}">
    <label>Order type</label><select name="type"><option>Delivery</option><option>Pickup</option><option>Event Catering</option></select>
    <label id="addrL">Address</label><textarea name="address" rows="2" autocomplete="street-address">${v('address')}</textarea>
    <label id="dateL">Date needed (optional)</label><input name="date" type="date" min="${new Date().toISOString().slice(0, 10)}">
    <label>Special instructions (optional)</label><textarea name="notes" rows="2">${v('notes')}</textarea><div id="msg"></div><button class="btn" id="place">Place Order on WhatsApp</button></form>`;
  if (keep) { $('#co [name=type]').value = keep.get('type'); $('#co [name=date]').value = keep.get('date') || ''; }
  $('#co [name=type]').onchange = typeChange; typeChange(); $('#co').onsubmit = place;
}
function typeChange() {
  const t = $('#co [name=type]').value; $('#addrL').hidden = $('#co [name=address]').hidden = t === 'Pickup';
  $('#dateL').textContent = t === 'Event Catering' ? 'Event date (required)' : 'Date needed (optional)';
  const s = subtotal(), f = fee(t);
  $('#sum').innerHTML = `<div><span>Subtotal</span><span>${money(s)}</span></div>${t === 'Delivery' ? `<div><span>Delivery charge</span><span>${f ? money(f) : 'FREE'}</span></div>` : ''}<div class="g"><span>Grand Total</span><span>${money(s + f)}</span></div>`;
}
async function place(e) {
  e.preventDefault(); const b = $('#place'), data = Object.fromEntries(new FormData(e.target)); data.cart = cart; $('#msg').innerHTML = '';
  b.disabled = true; b.textContent = 'Placing order…';
  try {
    const r = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }), j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Could not place order');
    cart = []; try { localStorage.removeItem('mc_cart'); } catch {} refreshCtl(); done = true; renderPill();
    $('#cartBody').innerHTML = `<div class="done"><div class="ok">✅</div><h3>Order #${j.id} received!</h3><p>Total: <b>${money(j.total)}</b></p><p>WhatsApp is opening with your order filled in. Just press <b>SEND</b> to confirm.</p><a class="btn wa2" href="${esc(j.wa)}">Open WhatsApp again</a><p><button class="rm" onclick="openCart(false)">Back to menu</button></p></div>`;
    location.href = j.wa;
  } catch (err) { $('#msg').innerHTML = `<div class="err">${esc(err.message)}</div>`; b.disabled = false; b.textContent = 'Place Order on WhatsApp'; }
}
load();
