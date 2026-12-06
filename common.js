const $ = s => document.querySelector(s), money = n => '₹' + Number(n).toLocaleString('en-IN');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let M = { settings: {}, categories: [], items: [] }, cart = [];
try { cart = JSON.parse(localStorage.getItem('mc_cart2') || '[]'); } catch { cart = []; }
const persist = () => { try { localStorage.setItem('mc_cart2', JSON.stringify(cart)); } catch {} };
const item = id => M.items.find(i => i.id === +id);
const isKg = i => i.sell_by === 'kg', slotsOf = i => i._t, step = i => isKg(i) ? 0.5 : 1;
const fq = (i, q) => isKg(i) ? q + ' kg' : q;
const S_ = k => +M.settings[k] || 0;
const halfExtra = () => M.settings.half_kg_extra == null ? 25 : S_('half_kg_extra');
const uPrice = (i, sel) => slotsOf(i) ? slotsOf(i).reduce((s, sl, k) => s + sl.options[sel ? sel[k] : sl.default].price, 0) : i.price;
const lineTotal = (i, sel, qty) => uPrice(i, sel) * qty + (isKg(i) && qty % 1 !== 0 ? halfExtra() : 0);
const keyOf = (id, sel) => sel ? id + ':' + sel.join(',') : String(id);
const lines = () => cart.map(c => ({ ...c, it: item(c.id) })).filter(l => l.it).map(l => ({ ...l, price: uPrice(l.it, l.sel), total: lineTotal(l.it, l.sel, l.qty) }));
const subtotal = () => lines().reduce((s, l) => s + l.total, 0);
async function loadMenu() {
  const r = await fetch('/api/menu'); if (!r.ok) throw new Error('menu'); M = await r.json();
  M.items.forEach(i => { i._t = null; if (i.thali) { try { i._t = JSON.parse(i.thali).slots; } catch {} } });
  cart = cart.filter(c => { const i = item(c.id); return i && i.available && (!slotsOf(i) || (c.sel && c.sel.length === slotsOf(i).length && c.sel.every((x, k) => slotsOf(i)[k].options[x]))); });
  persist(); return M;
}
