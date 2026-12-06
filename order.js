let active = 'all', vf = 'all', modal = null;
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); setTimeout(() => e.classList.remove('on'), 1500); };
const vrow = i => `<div class="vrow ${i.veg === 'nonveg' ? 'nonveg' : 'veg'}"><span class="vb ${i.veg === 'nonveg' ? 'nonveg' : 'veg'}"><i></i></span>${i.veg === 'nonveg' ? 'NON-VEG' : 'VEG'}</div>`;
const unitTxt = i => slotsOf(i) ? 'per thali · customisable' : isKg(i) ? 'per kg' : i.unit;
const qtyKey = k => (cart.find(c => c.key === k) || {}).qty || 0;
const ctl = i => { if (!i.available) return '<button class="add" disabled>Unavailable</button>'; if (slotsOf(i)) return `<button class="add" data-open="${i.id}">CUSTOMISE</button>`;
  const k = String(i.id), q = qtyKey(k); return q ? `<div class="step"><button data-k="${k}" data-d="-1" aria-label="Less">−</button><span>${fq(i, isKg(i) ? q : q)}</span><button data-k="${k}" data-d="1" aria-label="More">+</button></div>` : `<button class="add" data-add="${i.id}">ADD</button>`; };
const photo = i => `${esc((i.name || '?')[0])}${/^\/img\//.test(i.image) ? `<img loading="lazy" src="${esc(i.image)}" alt="${esc(i.name)}" onerror="this.remove()">` : ''}`;
const card = i => `<article class="card" data-card="${i.id}"><div class="pic">${i.old_price > i.price ? '<span class="tag">OFFER</span>' : ''}${photo(i)}</div>
<div class="cb">${vrow(i)}<h4>${esc(i.name)}</h4><p>${esc(i.description)}</p><div class="pr"><div><b>${money(i.price)}</b>${i.old_price > i.price ? `<s>${money(i.old_price)}</s>` : ''}<small>${esc(unitTxt(i))}</small></div><div data-ctl="${i.id}">${ctl(i)}</div></div></div></article>`;

async function init() {
  try { await loadMenu(); } catch { $('#loading').innerHTML = 'Could not load the menu.<br><button class="add" onclick="location.reload()">Retry</button>'; return; }
  const S = M.settings; $('#biz').textContent = S.business_name; document.title = 'Order Food – ' + S.business_name;
  const wa = `https://wa.me/${S.whatsapp}?text=${encodeURIComponent('Hello ' + S.business_name)}`; $('#hwa').href = wa; $('#aWa').href = wa;
  $('#aCall').href = 'tel:+91' + S.phone.slice(-10); $('#aCall').textContent = 'Call ' + S.phone; $('#aIg').href = /^https:\/\//.test(S.instagram) ? S.instagram : 'https://www.instagram.com/';
  $('#aAddr').textContent = S.address; if (S.about_text) { $('#aboutText').textContent = S.about_text; } $('#about').hidden = false;
  if (S.offer_text) { $('#offerText').textContent = S.offer_text; $('#offerText').hidden = false; }
  renderPill(); renderChips(); renderMenu();
}
function renderChips() { $('#chips').innerHTML = ['all', ...M.categories.map(c => c.id)].map(id => `<button class="chip ${id === active ? 'on' : ''}" data-c="${id}">${id === 'all' ? 'All' : esc(M.categories.find(c => c.id === id).name)}</button>`).join(''); }
function reveal() { const els = document.querySelectorAll('.card:not(.in)'); if (!('IntersectionObserver' in window)) return els.forEach(e => e.classList.add('in'));
  const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -30px 0px' }); els.forEach(e => io.observe(e)); }
function renderMenu() {
  const q = $('#search').value.trim().toLowerCase(), ok = i => (vf === 'all' || i.veg === vf || (vf === 'veg' && i.veg !== 'nonveg')) && (!q || (i.name + ' ' + i.description).toLowerCase().includes(q)); let h = '';
  const offers = M.items.filter(i => i.available && i.old_price > i.price && !q && active === 'all' && ok(i));
  if (offers.length) h += `<h3 class="cat">Special Offers</h3><div class="grid">${offers.map(card).join('')}</div>`;
  for (const c of M.categories) { if (active !== 'all' && active !== c.id) continue; const its = M.items.filter(i => i.category_id === c.id && ok(i)); if (its.length) h += `<h3 class="cat">${esc(c.name)}</h3><div class="grid">${its.map(card).join('')}</div>`; }
  $('#menuBody').innerHTML = h || '<div class="state">No dishes found.</div>'; reveal();
}
function refreshCtl() { document.querySelectorAll('[data-ctl]').forEach(e => { const i = item(e.dataset.ctl); if (i) e.innerHTML = ctl(i); }); }
function save() { persist(); refreshCtl(); renderPill(); if ($('#sheet').classList.contains('on')) renderCart(); }
function addToCart(id, qty, sel) { const key = keyOf(id, sel), l = cart.find(c => c.key === key); l ? l.qty += qty : cart.push({ key, id: +id, qty, sel: sel || undefined }); save(); }
function bump(key, d) { const l = cart.find(c => c.key === key); if (!l) return; l.qty = Math.round((l.qty + d) * 2) / 2; if (l.qty < step(item(l.id))) cart = cart.filter(c => c !== l); save(); }
function renderPill() {
  const L = lines(), n = L.reduce((s, l) => s + (isKg(l.it) ? 1 : l.qty), 0);
  $('#pill').hidden = !n || $('#sheet').classList.contains('on') || !!modal; $('#pcount').textContent = n;
  $('#plabel').textContent = n + (n === 1 ? ' item added' : ' items added'); $('#ptotal').textContent = money(subtotal());
  $('#thumbs').innerHTML = L.slice(0, 3).map(l => /^\/img\//.test(l.it.image) ? `<span style="background-image:url('${esc(l.it.image)}')"></span>` : `<span>${esc(l.it.name[0])}</span>`).join('');
}
/* ---- item popup ---- */
function openItem(id) { const i = item(id); if (!i) return; modal = { id: i.id, qty: 1, sel: slotsOf(i) ? slotsOf(i).map(s => s.default) : null }; $('#modal').classList.add('on'); document.body.classList.add('lock'); renderModal(); renderPill(); }
function closeItem() { modal = null; $('#modal').classList.remove('on'); document.body.classList.remove('lock'); renderPill(); }
function renderModal() {
  const i = item(modal.id), t = slotsOf(i), old = $('.mbody'), top = old ? old.scrollTop : 0, unit = uPrice(i, modal.sel);
  $('#mbox').innerHTML = `<button class="mx" data-x aria-label="Close">✕</button><div class="mphoto">${photo(i)}</div><div class="mbody">${vrow(i)}<h3>${esc(i.name)}</h3><div class="p">${money(unit)} <small>${esc(unitTxt(i))}</small>${i.old_price > i.price ? ` <s style="color:var(--mute);font-size:.85rem">${money(i.old_price)}</s>` : ''}</div><p class="d">${esc(i.description)}</p>
  ${t ? '<p class="ds">Customise your thali – choose one item in each section.</p>' + t.map((sl, k) => `<div class="slot"><h5>${esc(sl.name)}</h5>${sl.options.map((o, j) => `<label class="opt ${modal.sel[k] === j ? 'on' : ''}"><input type="radio" name="s${k}" data-s="${k}" value="${j}" ${modal.sel[k] === j ? 'checked' : ''}><span>${esc(o.name)}</span><em>${money(o.price)}</em></label>`).join('')}</div>`).join('') : ''}</div>
  <div class="mfoot"><div class="step"><button data-mq="-1" aria-label="Less">−</button><span>${isKg(i) ? modal.qty + ' kg' : modal.qty}${t ? '' : ''}</span><button data-mq="1" aria-label="More">+</button></div><button class="go" data-go>${i.available ? 'Add to cart · ' + money(lineTotal(i, modal.sel, modal.qty)) : 'Unavailable'}</button></div>`;
  const nb = $('.mbody'); if (nb) nb.scrollTop = top;
}
$('#modal').addEventListener('click', e => {
  if (e.target.id === 'modal' || e.target.closest('[data-x]')) return closeItem();
  const i = modal && item(modal.id); if (!i) return;
  const mq = e.target.closest('[data-mq]'); if (mq) { modal.qty = Math.round((modal.qty + step(i) * +mq.dataset.mq) * 2) / 2; if (modal.qty < step(i)) modal.qty = step(i); if (slotsOf(i)) modal.qty = Math.min(99, modal.qty); renderModal(); }
  if (e.target.closest('[data-go]') && i.available) { addToCart(i.id, modal.qty, modal.sel); closeItem(); toast('Added to cart'); }
});
$('#modal').addEventListener('change', e => { if (e.target.dataset.s != null) { modal.sel[+e.target.dataset.s] = +e.target.value; renderModal(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal) closeItem(); });
/* ---- clicks on menu ---- */
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b && b.closest('#modal')) return;
  if (b) {
    if (b.dataset.add) { const i = item(b.dataset.add); addToCart(i.id, isKg(i) ? 1 : 1); return; }
    if (b.dataset.k) return bump(b.dataset.k, +b.dataset.d * step(item(b.dataset.k.split(':')[0])));
    if (b.dataset.rm) { cart = cart.filter(c => c.key !== b.dataset.rm); return save(); }
    if (b.dataset.c) { active = b.dataset.c === 'all' ? 'all' : +b.dataset.c; renderChips(); renderMenu(); return scrollTo(0, 0); }
    if (b.dataset.v) { vf = b.dataset.v; document.querySelectorAll('.vchip').forEach(x => x.classList.toggle('on', x.dataset.v === vf)); return renderMenu(); }
    if (b.dataset.open) return openItem(b.dataset.open);
    return;
  }
  const c = e.target.closest('[data-card]'); if (c) openItem(c.dataset.card);
});
$('#search').addEventListener('input', renderMenu);
/* ---- cart sheet ---- */
const openCart = on => { $('#sheet').classList.toggle('on', on); $('#scrim').classList.toggle('on', on); $('#sheet').setAttribute('aria-hidden', !on); if (on) renderCart(); renderPill(); };
$('#pill').onclick = () => openCart(true); $('#closeCart').onclick = $('#scrim').onclick = () => openCart(false);
function renderCart() {
  const L = lines();
  if (!L.length) { $('#cartBody').innerHTML = '<div class="state">Your cart is empty.</div>'; return; }
  $('#cartBody').innerHTML = L.map(l => `<div class="line"><div><b>${esc(l.it.name)}</b><br><small>${money(l.price)} ${isKg(l.it) ? 'per kg' : slotsOf(l.it) ? 'per thali' : esc(l.it.unit)}</small>${l.sel ? `<br><small>${esc(slotsOf(l.it).map((sl, k) => sl.options[l.sel[k]].name).join(' · '))}</small>` : ''}</div><b>${money(l.total)}</b>
    <div class="step" style="justify-self:start"><button data-k="${l.key}" data-d="-1" aria-label="Decrease">−</button><span>${fq(l.it, l.qty)}</span><button data-k="${l.key}" data-d="1" aria-label="Increase">+</button></div><button class="rm" data-rm="${l.key}" style="justify-self:end">Remove</button></div>`).join('') +
    `<div class="sum"><div class="g"><span>Subtotal</span><span>${money(subtotal())}</span></div><div class="ds" style="margin-top:6px">Delivery, cutlery and the final total are shown at checkout.</div></div><a class="btn go2" href="/checkout">Proceed to Checkout →</a>`;
}
// small entrance animation for banner + sticky header shadow
addEventListener('scroll', () => $('.sticky').classList.toggle('stuck', scrollY > 150), { passive: true });
init();
