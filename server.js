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

const defaults = { business_name: 'Mohib Cattering', tagline: 'Fresh, flavourful food for every occasion',
  whatsapp: '917566290053', phone: '7566290053', address: 'Indore, Madhya Pradesh', delivery_fee: '50', free_delivery_above: '1500',
  instagram: 'https://www.instagram.com/mohib_catering53', logo: '', hero: '', offer_text: 'Free delivery on orders above ₹1500 · Book 100+ guests and get a free dessert counter' };

async function initDb() {
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
    `CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, sort INTEGER DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '', price REAL NOT NULL, old_price REAL, unit TEXT DEFAULT '', image TEXT DEFAULT '', emoji TEXT DEFAULT '🍽️', available INTEGER DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, mime TEXT, data TEXT)`,
    `CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, created TEXT DEFAULT CURRENT_TIMESTAMP, name TEXT, phone TEXT, address TEXT, type TEXT, event_date TEXT, notes TEXT, subtotal REAL, charges REAL, total REAL, details TEXT, status TEXT DEFAULT 'New')`]) await q(sql);
  for (const [k, v] of Object.entries(defaults)) await q('INSERT OR IGNORE INTO settings (key, value) VALUES (?,?)', [k, v]);
  await q("UPDATE settings SET value=? WHERE key='instagram' AND value IN ('', 'https://www.instagram.com/')", [defaults.instagram]);
  if ((await one('SELECT COUNT(*) c FROM categories')).c) return;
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
}
const getSettings = async () => Object.fromEntries((await all('SELECT key, value FROM settings')).map(r => [r.key, r.value]));

// ---- helpers ----
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const STATIC = new Set(['/index.html', '/admin.html', '/order.html', '/order.js', '/order.css', '/home.css', '/logo.jpg']);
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

async function buildOrder(b) {
  const S = await getSettings();
  const name = str(b.name, 80), phone = str(b.phone, 15).replace(/\D/g, ''), address = str(b.address, 400);
  const type = ['Delivery', 'Pickup', 'Event Catering'].includes(b.type) ? b.type : null;
  if (!name) throw new Error('Please enter your name');
  if (!/^[6-9]\d{9}$/.test(phone.slice(-10)) || phone.length < 10) throw new Error('Enter a valid 10-digit mobile number');
  if (!type) throw new Error('Choose an order type');
  if (type !== 'Pickup' && !address) throw new Error('Please enter the address');
  const date = str(b.date, 20);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date');
  if (type === 'Event Catering' && !date) throw new Error('Please choose the event date');
  if (!Array.isArray(b.cart) || !b.cart.length) throw new Error('Your cart is empty');
  const lines = []; let subtotal = 0;
  for (const c of b.cart.slice(0, 60)) {
    const it = await one('SELECT * FROM items WHERE id=?', [+c.id]), qty = Math.floor(+c.qty);
    if (!it || !(qty > 0 && qty <= 999)) throw new Error('Invalid cart item');
    if (!it.available) throw new Error(`"${it.name}" is currently unavailable. Please remove it from the cart.`);
    lines.push({ name: it.name, unit: it.unit, price: it.price, qty, total: it.price * qty }); subtotal += it.price * qty;
  }
  const charges = type === 'Delivery' && subtotal < +S.free_delivery_above ? +S.delivery_fee : 0, total = subtotal + charges;
  const notes = str(b.notes, 500);
  const id = (await q('INSERT INTO orders (name,phone,address,type,event_date,notes,subtotal,charges,total,details) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [name, phone, address, type, date, notes, subtotal, charges, total, JSON.stringify(lines)])).id;
  const orderDate = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
  const LINE = '--------------------------';
  let m = `*NEW ORDER #${id}*\n*${S.business_name}*\n${LINE}\n\n*Order Date:* ${orderDate}\n\n`;
  m += `*CUSTOMER DETAILS*\n*Name:* ${name}\n*Phone:* ${phone}\n*Order Type:* ${type}\n`;
  m += `*Address:* ${address || 'Not required (Pickup)'}\n`;
  if (date) m += `*${type === 'Event Catering' ? 'Event Date' : 'Required Date'}:* ${date}\n`;
  m += `\n${LINE}\n*ORDER ITEMS*\n\n`;
  m += lines.map((l, i) => `${i + 1}. *${l.name}*${l.unit ? ' (' + l.unit + ')' : ''}\n     ${money(l.price)} x ${l.qty} = *${money(l.total)}*`).join('\n\n');
  m += `\n\n${LINE}\n*Subtotal:* ${money(subtotal)}\n`;
  if (type === 'Delivery') m += `*Delivery Charge:* ${charges ? money(charges) : 'FREE'}\n`;
  m += `*GRAND TOTAL: ${money(total)}*\n${LINE}\n`;
  if (notes) m += `\n*Special Instructions:*\n${notes}\n`;
  return { id, total, wa: `https://wa.me/${S.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(m)}` };
}

// ---- admin CRUD ----
const itemFields = async (b, oldImage = '') => {
  const price = +b.price, old = b.old_price === '' || b.old_price == null ? null : +b.old_price;
  if (!str(b.name) || !(price >= 0) || (old !== null && !(old >= 0))) throw new Error('Name and a valid price are required');
  if (!(await one('SELECT 1 AS x FROM categories WHERE id=?', [+b.category_id]))) throw new Error('Choose a category');
  let image = str(b.image, 200);
  if (b.image_data) image = await saveImage(b.image_data);
  else if (!/^\/img\/[a-f0-9]+$/.test(image)) image = '';
  if (oldImage && oldImage !== image) await delImage(oldImage);
  return [+b.category_id, str(b.name, 100), str(b.description, 400), price, old, str(b.unit, 30), image, str(b.emoji, 8) || '🍽️', b.available ? 1 : 0];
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
    for (const k of Object.keys(defaults)) if (k in b && k !== 'logo' && k !== 'hero') await q('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', [k, str(b[k], 300)]);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/categories' && m === 'POST') {
    const n = str((await body(req)).name, 60); if (!n) return send(res, 400, { error: 'Name required' });
    try { await q('INSERT INTO categories (name, sort) VALUES (?, (SELECT COALESCE(MAX(sort),0)+1 FROM categories))', [n]); } catch { return send(res, 400, { error: 'Category already exists' }); }
    return send(res, 201, { ok: true });
  }
  if ((r = /^\/api\/admin\/categories\/(\d+)$/.exec(p))) {
    if (m === 'PUT') { await q('UPDATE categories SET name=? WHERE id=?', [str((await body(req)).name, 60), +r[1]]); return send(res, 200, { ok: true }); }
    if (m === 'DELETE') { for (const it of await all('SELECT image FROM items WHERE category_id=?', [+r[1]])) await delImage(it.image); await q('DELETE FROM items WHERE category_id=?', [+r[1]]); await q('DELETE FROM categories WHERE id=?', [+r[1]]); return send(res, 200, { ok: true }); }
  }
  if (p === '/api/admin/items' && m === 'POST') { await q('INSERT INTO items (category_id,name,description,price,old_price,unit,image,emoji,available) VALUES (?,?,?,?,?,?,?,?,?)', await itemFields(await body(req))); return send(res, 201, { ok: true }); }
  if ((r = /^\/api\/admin\/items\/(\d+)$/.exec(p))) {
    if (m === 'PUT') { const cur = await one('SELECT image FROM items WHERE id=?', [+r[1]]); await q('UPDATE items SET category_id=?,name=?,description=?,price=?,old_price=?,unit=?,image=?,emoji=?,available=? WHERE id=?', [...(await itemFields(await body(req), cur && cur.image)), +r[1]]); return send(res, 200, { ok: true }); }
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
    let f = url.pathname === '/' ? '/index.html' : url.pathname === '/admin' ? '/admin.html' : url.pathname === '/order' ? '/order.html' : decodeURIComponent(url.pathname);
    if (!STATIC.has(f)) { res.writeHead(404); return res.end('Not found'); }
    const base = PUB;
    const file = path.normalize(path.join(base, f));
    if (!file.startsWith(base) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { if (!res.headersSent) send(res, 400, { error: e.message || 'Something went wrong' }); }
}).listen(PORT, () => console.log(`Mohib Catering running → http://localhost:${PORT}  (admin: /admin)`));
}).catch(e => { console.error('STARTUP FAILED:', e.message); process.exit(1); });
