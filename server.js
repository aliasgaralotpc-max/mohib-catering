// Mohib Catering - zero-dependency server (Node 22.13+). Run: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeMe123';
if (!process.env.ADMIN_PASSWORD) console.warn('\n!! Using default admin password "ChangeMe123". Set ADMIN_PASSWORD before going live.\n');

// ---- database: Turso (permanent, online) if TURSO_DATABASE_URL is set, otherwise a local file ----
const TURSO_URL = (process.env.TURSO_DATABASE_URL || '').trim().replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');
const TURSO_TOKEN = (process.env.TURSO_AUTH_TOKEN || '').trim();
let local = null;
if (!TURSO_URL) { const { DatabaseSync } = require('node:sqlite'); local = new DatabaseSync(path.join(DATA, 'catering.db')); console.warn('Using LOCAL database file (not permanent on free hosting). Set TURSO_DATABASE_URL to fix.'); }
else console.log('Using Turso database');
const enc = v => v == null ? { type: 'null' } : typeof v === 'number' ? (Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v }) : { type: 'text', value: String(v) };
const dec = c => c.type === 'null' ? null : (c.type === 'integer' || c.type === 'float') ? Number(c.value) : c.value;
async function q(sql, args = []) {
  if (local) { const st = local.prepare(sql); if (/^\s*select/i.test(sql)) return { rows: st.all(...args) }; const r = st.run(...args); return { rows: [], id: Number(r.lastInsertRowid) }; }
  let r;
  try { r = await fetch(TURSO_URL + '/v2/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + TURSO_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql, args: args.map(enc) } }, { type: 'close' }] }) }); }
  catch (e) { throw new Error('Cannot reach the database. Please try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Database error ' + r.status + (r.status === 401 ? ' (check TURSO_AUTH_TOKEN)' : ''));
  const x = j.results && j.results[0];
  if (!x || x.type !== 'ok') throw new Error('Database error: ' + ((x && x.error && x.error.message) || 'unknown'));
  const res = x.response.result, cols = res.cols.map(c => c.name);
  return { rows: res.rows.map(row => Object.fromEntries(row.map((c, i) => [cols[i], dec(c)]))), id: res.last_insert_rowid ? Number(res.last_insert_rowid) : undefined };
}
const one = async (sql, args) => (await q(sql, args)).rows[0];
const all = async (sql, args) => (await q(sql, args)).rows;

const defaults = { business_name: 'Mohib Catering', tagline: 'Fresh, flavourful food for every occasion',
  whatsapp: '917566290053', phone: '7566290053', address: 'Indore, Madhya Pradesh', delivery_fee: '50', free_delivery_above: '1500',
  cutlery_fee: '50', msg_thali: '{no}. *{name}* (per thali)\n{items}\n     {price} x {qty} = *{total}*', msg_item: '{no}. *{name}*{unit}\n     {line}', msg_template: '*NEW ORDER #{order_no}*\n*{business}*\n--------------------------\n\n*CUSTOMER DETAILS*\n\n*Name:* {name}\n\n*Phone:* {phone}\n\n*Order Type:* {order_type}\n\n*Address:* {address}\n\n*Location:* {location}\n\n*Required Date:* {required_date}\n\n--------------------------\n*ORDER ITEMS*\n\n{items}\n\n--------------------------\n*Subtotal:* {subtotal}\n*Crockery/Cutlery:* {cutlery}\n*Delivery Charge:* {delivery}\n*GRAND TOTAL: {total}*\n--------------------------\n\n*Special Instructions:* {notes}\n\n_This is an estimated bill, and your order has not yet been confirmed. Please wait for the caterer to review and confirm your order and provide the final billing details. You will receive confirmation once the caterer approves your order._', half_kg_extra: '25', about_text: 'Mohib Catering prepares fresh, flavourful food for weddings, parties, corporate events and everyday meals. Every dish is cooked to order in our professional kitchen with quality ingredients and delivered on time, so you can enjoy your occasion without worry.', instagram: 'https://www.instagram.com/mohib_catering53', logo: '', hero: '', offer_text: 'Free delivery on orders above ₹1500 · Book 100+ guests and get a free dessert counter' };

function parseThali(t) { try { const j = JSON.parse(t); if (j && Array.isArray(j.slots) && j.slots.length) return j.slots; } catch {} return null; }
const thaliPrice = (slots, sel) => slots.reduce((s, sl, i) => s + sl.options[sel ? sel[i] : sl.default].price, 0);
function cleanThali(t) {
  const raw = (t && Array.isArray(t.slots)) ? t.slots.slice(0, 10) : [];
  const slots = raw.map(sl => {
    const options = (Array.isArray(sl.options) ? sl.options : []).slice(0, 15).map(o => ({ name: str(o.name, 80), price: Math.max(0, +o.price || 0) })).filter(o => o.name);
    return { name: str(sl.name, 40), options, default: Math.min(Math.max(+sl.default || 0, 0), Math.max(options.length - 1, 0)) };
  }).filter(sl => sl.name && sl.options.length);
  if (!slots.length) throw new Error('A thali needs at least one slot with at least one choice');
  return { json: JSON.stringify({ slots }), price: thaliPrice(slots) };
}
async function seedThali() {
  if (await one("SELECT value FROM settings WHERE key='thali_seeded'")) return;
  let cat = await one("SELECT id FROM categories WHERE name='Thali'");
  const cid = cat ? cat.id : (await q('INSERT INTO categories (name, sort) VALUES (?,?)', ['Thali', -1])).id;
  const o = (name, price) => ({ name, price });
  const t = cleanThali({ slots: [
    { name: 'Starter', default: 0, options: [o('Paneer Tikka (2 pcs)', 60), o('Veg Spring Roll (2 pcs)', 45), o('Hara Bhara Kebab (2 pcs)', 50)] },
    { name: 'Main Course', default: 0, options: [o('Shahi Paneer', 90), o('Dal Makhani', 70), o('Mix Veg', 65)] },
    { name: 'Rice', default: 0, options: [o('Jeera Rice', 40), o('Veg Pulao', 50)] },
    { name: 'Dessert', default: 0, options: [o('Gulab Jamun (2 pcs)', 40), o('Rasmalai (1 pc)', 45)] },
    { name: 'Drinks', default: 0, options: [o('Sweet Lassi', 30), o('Masala Chai', 20)] },
    { name: 'Mukhwas', default: 0, options: [o('Saunf Mix', 10), o('Pan Mukhwas', 10)] }] });
  await q("INSERT INTO items (category_id,name,description,price,unit,emoji,veg,sell_by,thali) VALUES (?,?,?,?,?,?,?,?,?)",
    [cid, 'Classic Veg Thali', 'Starter, main course, rice, dessert, drink and mukhwas. Tap to customise every item.', t.price, 'per thali', '🍽️', 'veg', 'each', t.json]);
  await q('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', ['thali_seeded', '1']);
}

async function initDb() {
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
    `CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, sort INTEGER DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '', price REAL NOT NULL, old_price REAL, unit TEXT DEFAULT '', image TEXT DEFAULT '', emoji TEXT DEFAULT '🍽️', available INTEGER DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, mime TEXT, data TEXT)`,
    `CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, created TEXT DEFAULT CURRENT_TIMESTAMP, name TEXT, phone TEXT, address TEXT, type TEXT, event_date TEXT, notes TEXT, subtotal REAL, charges REAL, total REAL, details TEXT, status TEXT DEFAULT 'New')`]) await q(sql);
  for (const sql of ["ALTER TABLE items ADD COLUMN veg TEXT DEFAULT 'veg'", "ALTER TABLE items ADD COLUMN sell_by TEXT DEFAULT 'each'", "ALTER TABLE items ADD COLUMN thali TEXT DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN map TEXT DEFAULT ''", "ALTER TABLE orders ADD COLUMN cutlery REAL DEFAULT 0"]) { try { await q(sql); } catch {} }
  await q("UPDATE settings SET value='Mohib Catering' WHERE key='business_name' AND value='Mohib Cattering'");
  for (const [k, v] of Object.entries(defaults)) await q('INSERT OR IGNORE INTO settings (key, value) VALUES (?,?)', [k, v]);
  await q("UPDATE settings SET value=? WHERE key='instagram' AND value IN ('', 'https://www.instagram.com/')", [defaults.instagram]);
  if ((await one('SELECT COUNT(*) c FROM categories')).c) { await seedThali(); return; }
  const seed = {
    'Starters': [['Paneer Tikka', 'Smoky tandoor-grilled paneer with mint chutney', 220, 260, '6 pcs', '🍢'], ['Veg Spring Rolls', 'Crisp rolls stuffed with seasoned vegetables', 150, null, '6 pcs', '🥟']],
    'Main Course': [['Shahi Paneer', 'Rich creamy tomato-cashew gravy', 260, null, 'per plate', '🍛'], ['Dal Makhani', 'Slow-cooked black lentils with butter', 200, null, 'per plate', '🥘']],
    'Biryani': [['Veg Dum Biryani', 'Aromatic basmati layered with vegetables and saffron', 240, 280, 'per plate', '🍚'], ['Chicken Biryani', 'Hyderabadi-style dum biryani with raita', 320, null, 'per plate', '🍗']],
    'Chinese': [['Veg Hakka Noodles', 'Wok-tossed noodles with crunchy vegetables', 180, null, 'per plate', '🍜'], ['Paneer Manchurian', 'Fried paneer in tangy garlic soy sauce', 230, null, 'per plate', '🥡']],
    'Breads': [['Butter Naan', 'Soft tandoor naan brushed with butter', 40, null, 'each', '🫓'], ['Tandoori Roti', 'Whole-wheat roti from the clay oven', 20, null, 'each', '🫓']],
    'Desserts': [['Gulab Jamun', 'Warm milk dumplings in cardamom syrup', 90, null, '2 pcs', '🍮'], ['Rasmalai', 'Soft cottage-cheese discs in saffron milk', 120, null, '2 pcs', '🍨']],
    'Beverages': [['Sweet Lassi', 'Thick chilled yoghurt drink', 70, null, 'glass', '🥛'], ['Masala Chai', 'Ginger-cardamom tea', 30, null, 'cup', '☕']],
    'Catering Packages': [['Silver Package (50 guests)', 'Welcome drink, 2 starters, 3 mains, rice, breads, 1 dessert', 14999, 16500, 'package', '🎉'], ['Gold Package (100 guests)', 'Welcome drink, 3 starters, 4 mains, biryani, live counter, 2 desserts', 32999, 36000, 'package', '👑']]
  };
  let n = 0;
  for (const [cat, items] of Object.entries(seed)) {
    const id = (await q('INSERT INTO categories (name, sort) VALUES (?,?)', [cat, n++])).id;
    for (const [nm, d, p, o, u, e] of items) await q('INSERT INTO items (category_id,name,description,price,old_price,unit,emoji) VALUES (?,?,?,?,?,?,?)', [id, nm, d, p, o, u, e]);
  }
  await q("UPDATE items SET veg='nonveg' WHERE name='Chicken Biryani'");
  await seedThali();
}
const getSettings = async () => Object.fromEntries((await all('SELECT key, value FROM settings')).map(r => [r.key, r.value]));

// ---- helpers ----
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const STATIC = new Set(['/index.html', '/admin.html', '/order.html', '/order.js', '/order.css', '/home.css', '/logo.jpg', '/checkout.html', '/checkout.js', '/common.js']);
const PUB = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname; // works with or without a public folder
const sessions = new Map(), attempts = new Map();
const send = (res, code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
const body = (req, limit = 4e6) => new Promise((ok, no) => { let b = '', n = 0; req.on('data', c => { n += c.length; if (n > limit) { no(new Error('Too large')); req.destroy(); } else b += c; }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('Bad JSON')); } }); });
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const cookie = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]));
const isAdmin = req => { const t = cookie(req).sid, s = sessions.get(t); return !!s && s > Date.now(); };
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const money = n => '₹' + Number(n).toLocaleString('en-IN');

async function saveImage(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw new Error('Only PNG, JPG or WEBP images allowed');
  if (m[2].length > 1.4e6) throw new Error('Image is too large. Please choose a smaller photo.');
  const id = crypto.randomBytes(10).toString('hex');
  await q('INSERT INTO images (id, mime, data) VALUES (?,?,?)', [id, 'image/' + m[1], m[2]]);
  return '/img/' + id;
}
const delImage = async url => { const m = /^\/img\/([a-f0-9]+)$/.exec(url || ''); if (m) await q('DELETE FROM images WHERE id=?', [m[1]]); };

const fmtDate = d => { const [y, mo, da] = d.split('-').map(Number), dt = new Date(Date.UTC(y, mo - 1, da)); return `${String(da).padStart(2, '0')}/${String(mo).padStart(2, '0')}/${String(y).slice(-2)} (${dt.toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' })})`; };
const fillLine = (t, v) => String(t).split('\n').map(line => { const keys = [...line.matchAll(/\{(\w+)\}/g)].map(x => x[1]).filter(k => k in v);
  if (keys.length && keys.every(k => String(v[k]) === '')) return null; return line.replace(/\{(\w+)\}/g, (x, k) => (k in v ? v[k] : x)); }).filter(l => l !== null).join('\n');
function composeMessage(S, o) {
  const T = k => (S[k] != null && String(S[k]).trim() !== '' ? S[k] : defaults[k]);
  const items = o.lines.map((l, i) => l.parts
    ? fillLine(T('msg_thali'), { no: i + 1, name: l.name, items: l.parts.map(p => `     • ${p.slot}: ${p.name}`).join('\n'), price: money(l.price), qty: l.qty, total: money(l.total) })
    : fillLine(T('msg_item'), { no: i + 1, name: l.name, unit: l.kg ? ' (per kg)' : l.unit ? ' (' + l.unit + ')' : '', price: money(l.price), qty: l.qty, total: money(l.total),
        line: l.kg ? `${l.qty} kg = *${money(l.total)}*` : `${money(l.price)} x ${l.qty} = *${money(l.total)}*` })).join('\n\n');
  const v = { order_no: o.id, business: S.business_name, name: o.name, phone: o.phone, order_type: o.type, address: o.address || (o.type === 'Pickup' ? 'Not required (Pickup)' : 'See location below'),
    location: o.map || '', required_date: o.date ? fmtDate(o.date) : '', items, subtotal: money(o.subtotal), cutlery: o.wantCutlery ? money(o.cutlery) : 'Not needed',
    delivery: o.type === 'Delivery' ? (o.charges ? money(o.charges) : 'FREE') : '', total: money(o.total), notes: o.notes || '' };
  return fillLine(T('msg_template'), v).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

async function buildOrder(b) {
  const S = await getSettings();
  const name = str(b.name, 80), phone = str(b.phone, 15).replace(/\D/g, ''), address = str(b.address, 400);
  const type = ['Delivery', 'Pickup', 'Event Catering'].includes(b.type) ? b.type : null;
  const lat = Number(b.lat), lng = Number(b.lng);
  const map = b.lat != null && b.lng != null && b.lat !== '' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && isFinite(lat) && isFinite(lng) ? `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}` : '';
  if (!name) throw new Error('Please enter your name');
  if (!/^[6-9]\d{9}$/.test(phone.slice(-10)) || phone.length < 10) throw new Error('Enter a valid 10-digit mobile number');
  if (!type) throw new Error('Choose an order type');
  if (type !== 'Pickup' && !address && !map) throw new Error('Please enter your address or share your location');
  const date = str(b.date, 20);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date');
  if (type === 'Event Catering' && !date) throw new Error('Please choose the event date');
  if (!Array.isArray(b.cart) || !b.cart.length) throw new Error('Your cart is empty');
  const lines = []; let subtotal = 0;
  for (const c of b.cart.slice(0, 60)) {
    const it = await one('SELECT * FROM items WHERE id=?', [+c.id]); let qty = +c.qty;
    if (!it) throw new Error('An item in your cart no longer exists. Please remove it.');
    if (!it.available) throw new Error(`"${it.name}" is currently unavailable. Please remove it from the cart.`);
    const slots = it.thali ? parseThali(it.thali) : null; let price = it.price, detail = '', kg = false, parts = null;
    if (slots) {
      qty = Math.floor(qty); if (!(qty >= 1 && qty <= 99)) throw new Error('Invalid number of thalis');
      const sel = Array.isArray(c.sel) ? c.sel.map(Number) : [];
      if (sel.length !== slots.length || !sel.every((x, i) => Number.isInteger(x) && x >= 0 && x < slots[i].options.length)) throw new Error('Please choose your thali items again');
      price = thaliPrice(slots, sel); detail = slots.map((sl, i) => `${sl.name}: ${sl.options[sel[i]].name}`).join(', '); parts = slots.map((sl, i) => ({ slot: sl.name, name: sl.options[sel[i]].name }));
    } else if (it.sell_by === 'kg') {
      kg = true; if (!(qty >= 0.5 && qty <= 500 && Math.abs(qty * 2 - Math.round(qty * 2)) < 1e-9)) throw new Error('Weight must be in steps of 0.5 kg');
    } else { qty = Math.floor(qty); if (!(qty >= 1 && qty <= 999)) throw new Error('Invalid quantity'); }
    const extra = kg && qty % 1 !== 0 ? Math.max(0, +S.half_kg_extra) || 0 : 0, lineTotal = price * qty + extra;
    lines.push({ name: it.name, unit: slots ? 'per thali' : kg ? 'kg' : it.unit, price, qty, total: lineTotal, detail, kg, parts }); subtotal += lineTotal;
  }
  const wantCutlery = b.cutlery === true || b.cutlery === 'yes', cutlery = wantCutlery ? Math.max(0, +S.cutlery_fee || 0) : 0;
  const freeAbove = +S.free_delivery_above || 0;
  const charges = type === 'Delivery' && !(freeAbove > 0 && subtotal >= freeAbove) ? Math.max(0, +S.delivery_fee || 0) : 0, total = subtotal + cutlery + charges;
  const notes = str(b.notes, 500);
  const id = (await q('INSERT INTO orders (name,phone,address,type,event_date,notes,subtotal,charges,total,details,map,cutlery) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [name, phone, address, type, date, notes, subtotal, charges, total, JSON.stringify(lines), map, cutlery])).id;
  const m = composeMessage(S, { id, name, phone, type, address, map, date, lines, subtotal, wantCutlery, cutlery, charges, total, notes });
  return { id, total, wa: `https://wa.me/${S.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(m)}` };
}

const itemFields = async (b, oldImage = '') => {
  let price = +b.price, old = b.old_price === '' || b.old_price == null ? null : +b.old_price, thali = '';
  if (b.is_thali || (typeof b.thali === 'string' && b.thali)) { let tj = b.thali; if (typeof tj === 'string') { try { tj = JSON.parse(tj); } catch { tj = null; } } const t = cleanThali(tj); thali = t.json; price = t.price; old = null; }
  if (!str(b.name) || !(price >= 0) || (old !== null && !(old >= 0))) throw new Error('Name and a valid price are required');
  if (!(await one('SELECT 1 AS x FROM categories WHERE id=?', [+b.category_id]))) throw new Error('Choose a category');
  let image = str(b.image, 200);
  if (b.image_data) image = await saveImage(b.image_data);
  else if (!/^\/img\/[a-f0-9]+$/.test(image)) image = '';
  if (oldImage && oldImage !== image) await delImage(oldImage);
  const sell = !thali && b.sell_by === 'kg' ? 'kg' : 'each', veg = b.veg === 'nonveg' ? 'nonveg' : 'veg';
  const unit = thali ? 'per thali' : str(b.unit, 30) || (sell === 'kg' ? 'per kg' : '');
  return [+b.category_id, str(b.name, 100), str(b.description, 400), price, old, unit, image, '🍽️', b.available ? 1 : 0, veg, sell, thali];
};

async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  if (p === '/api/menu' && m === 'GET') {
    const [S, categories, items] = await Promise.all([getSettings(), all('SELECT * FROM categories ORDER BY sort,id'), all('SELECT * FROM items ORDER BY id')]);
    return send(res, 200, { settings: S, categories, items }, { 'Cache-Control': 'no-store' });
  }
  if (p === '/api/orders' && m === 'POST') return send(res, 201, await buildOrder(await body(req)));
  if (p === '/api/admin/login' && m === 'POST') {
    const ip = req.socket.remoteAddress, a = attempts.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - a.t > 9e5) { a.n = 0; a.t = Date.now(); }
    if (a.n >= 8) return send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const b = await body(req);
    if (!safeEq(b.password, ADMIN_PASSWORD)) { a.n++; attempts.set(ip, a); return send(res, 401, { error: 'Wrong password' }); }
    const t = crypto.randomBytes(32).toString('hex'); sessions.set(t, Date.now() + 12 * 36e5);
    return send(res, 200, { ok: true }, { 'Set-Cookie': `sid=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}` });
  }
  if (!p.startsWith('/api/admin/')) return send(res, 404, { error: 'Not found' });
  if (!isAdmin(req)) return send(res, 401, { error: 'Please log in' });
  if (p === '/api/admin/me') return send(res, 200, { ok: true });
  if (p === '/api/admin/logout') { sessions.delete(cookie(req).sid); return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Max-Age=0; Path=/' }); }
  if (p === '/api/admin/preview' && m === 'POST') {
    const b = await body(req), S = await getSettings(); for (const k of ['msg_template', 'msg_item', 'msg_thali']) if (typeof b[k] === 'string') S[k] = b[k].slice(0, 3000);
    const lines = [{ name: 'Chicken Biryani', unit: 'per plate', price: 320, qty: 2, total: 640, kg: false, parts: null }, { name: 'Dum Biryani', unit: 'kg', price: 800, qty: 0.5, total: 425, kg: true, parts: null },
      { name: 'Classic Veg Thali', unit: 'per thali', price: 255, qty: 2, total: 510, kg: false, parts: [{ slot: 'Starter', name: 'Paneer Tikka' }, { slot: 'Main Course', name: 'Dal Makhani' }, { slot: 'Rice', name: 'Jeera Rice' }] }];
    return send(res, 200, { text: composeMessage(S, { id: 123, name: 'Sample Customer', phone: '9876543210', type: 'Delivery', address: 'Vijay Nagar, Indore', map: 'https://www.google.com/maps?q=22.719600,75.857700', date: '2026-12-21', lines, subtotal: 1575, wantCutlery: true, cutlery: 50, charges: 50, total: 1675, notes: 'Less spicy please' }) });
  }
  if (p === '/api/admin/orders' && m === 'GET') return send(res, 200, await all('SELECT * FROM orders ORDER BY id DESC LIMIT 200'));
  let r;
  if ((r = /^\/api\/admin\/orders\/(\d+)$/.exec(p)) && m === 'PUT') { await q('UPDATE orders SET status=? WHERE id=?', [str((await body(req)).status, 20), +r[1]]); return send(res, 200, { ok: true }); }
  if (p === '/api/admin/settings' && m === 'PUT') {
    const b = await body(req);
    const cur = await getSettings();
    for (const k of ['logo', 'hero']) {
      if (b[k + '_data']) { const u = await saveImage(b[k + '_data']); await delImage(cur[k]); await q('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', [k, u]); }
      else if (b['remove_' + k]) { await delImage(cur[k]); await q('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', [k, '']); }
    }
    for (const k of Object.keys(defaults)) if (k in b && k !== 'logo' && k !== 'hero') await q('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', [k, str(b[k], 3000)]);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/categories' && m === 'POST') {
    const n = str((await body(req)).name, 60); if (!n) return send(res, 400, { error: 'Name required' });
    try { await q('INSERT INTO categories (name, sort) VALUES (?, (SELECT COALESCE(MAX(sort),0)+1 FROM categories))', [n]); } catch { return send(res, 400, { error: 'Category already exists' }); }
    return send(res, 201, { ok: true });
  }
  if ((r = /^\/api\/admin\/categories\/(\d+)$/.exec(p))) {
    if (m === 'PUT') { const bd = await body(req);
      if (bd.move) { const cats = await all('SELECT id FROM categories ORDER BY sort,id'), ix = cats.findIndex(c => c.id === +r[1]), j = ix + (bd.move < 0 ? -1 : 1);
        if (ix >= 0 && j >= 0 && j < cats.length) { const ids = cats.map(c => c.id); [ids[ix], ids[j]] = [ids[j], ids[ix]]; for (let k = 0; k < ids.length; k++) await q('UPDATE categories SET sort=? WHERE id=?', [k, ids[k]]); }
        return send(res, 200, { ok: true }); }
      if (bd.available !== undefined) { await q('UPDATE items SET available=? WHERE category_id=?', [bd.available ? 1 : 0, +r[1]]); return send(res, 200, { ok: true }); }
      await q('UPDATE categories SET name=? WHERE id=?', [str(bd.name, 60), +r[1]]); return send(res, 200, { ok: true }); }
    if (m === 'DELETE') { for (const it of await all('SELECT image FROM items WHERE category_id=?', [+r[1]])) await delImage(it.image); await q('DELETE FROM items WHERE category_id=?', [+r[1]]); await q('DELETE FROM categories WHERE id=?', [+r[1]]); return send(res, 200, { ok: true }); }
  }
  if (p === '/api/admin/items' && m === 'POST') { await q('INSERT INTO items (category_id,name,description,price,old_price,unit,image,emoji,available,veg,sell_by,thali) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', await itemFields(await body(req))); return send(res, 201, { ok: true }); }
  if ((r = /^\/api\/admin\/items\/(\d+)\/duplicate$/.exec(p)) && m === 'POST') {
    const it = await one('SELECT * FROM items WHERE id=?', [+r[1]]); if (!it) return send(res, 404, { error: 'Not found' });
    let img = ''; if (/^\/img\//.test(it.image)) { const row = await one('SELECT mime, data FROM images WHERE id=?', [it.image.slice(5)]); if (row) { const nid = crypto.randomBytes(10).toString('hex'); await q('INSERT INTO images (id, mime, data) VALUES (?,?,?)', [nid, row.mime, row.data]); img = '/img/' + nid; } }
    await q('INSERT INTO items (category_id,name,description,price,old_price,unit,image,emoji,available,veg,sell_by,thali) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [it.category_id, str(it.name + ' (Copy)', 100), it.description, it.price, it.old_price, it.unit, img, it.emoji, it.available, it.veg, it.sell_by, it.thali]);
    return send(res, 201, { ok: true });
  }
  if ((r = /^\/api\/admin\/items\/(\d+)$/.exec(p))) {
    if (m === 'PUT') { const cur = await one('SELECT image FROM items WHERE id=?', [+r[1]]); await q('UPDATE items SET category_id=?,name=?,description=?,price=?,old_price=?,unit=?,image=?,emoji=?,available=?,veg=?,sell_by=?,thali=? WHERE id=?', [...(await itemFields(await body(req), cur && cur.image)), +r[1]]); return send(res, 200, { ok: true }); }
    if (m === 'DELETE') { const cur = await one('SELECT image FROM items WHERE id=?', [+r[1]]); if (cur) await delImage(cur.image); await q('DELETE FROM items WHERE id=?', [+r[1]]); return send(res, 200, { ok: true }); }
  }
  send(res, 404, { error: 'Not found' });
}

initDb().then(() => {
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let im;
    if ((im = /^\/img\/([a-f0-9]+)$/.exec(url.pathname))) { const row = await one('SELECT mime, data FROM images WHERE id=?', [im[1]]); if (!row) { res.writeHead(404); return res.end('Not found'); } res.writeHead(200, { 'Content-Type': row.mime, 'Cache-Control': 'public, max-age=31536000, immutable' }); return res.end(Buffer.from(row.data, 'base64')); }
    let f = url.pathname === '/' ? '/index.html' : url.pathname === '/admin' ? '/admin.html' : url.pathname === '/order' ? '/order.html' : url.pathname === '/checkout' ? '/checkout.html' : decodeURIComponent(url.pathname);
    if (!STATIC.has(f)) { res.writeHead(404); return res.end('Not found'); }
    const base = PUB;
    const file = path.normalize(path.join(base, f));
    if (!file.startsWith(base) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { if (!res.headersSent) send(res, 400, { error: e.message || 'Something went wrong' }); }
}).listen(PORT, () => console.log(`Mohib Catering running → http://localhost:${PORT}  (admin: /admin)`));
}).catch(e => { console.error('STARTUP FAILED:', e.message); process.exit(1); });
