// Mohib Catering - zero-dependency server (Node 22.13+). Run: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOADS = path.join(DATA, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeMe123';
if (!process.env.ADMIN_PASSWORD) console.warn('\n!! Using default admin password "ChangeMe123". Set ADMIN_PASSWORD before going live.\n');

const db = new DatabaseSync(path.join(DATA, 'catering.db'));
db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL, description TEXT DEFAULT '', price REAL NOT NULL, old_price REAL, unit TEXT DEFAULT '',
  image TEXT DEFAULT '', emoji TEXT DEFAULT '🍽️', available INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, created TEXT DEFAULT CURRENT_TIMESTAMP, name TEXT, phone TEXT, address TEXT,
  type TEXT, event_date TEXT, notes TEXT, subtotal REAL, charges REAL, total REAL, details TEXT, status TEXT DEFAULT 'New');
PRAGMA foreign_keys = ON;`);

// ---- seed (only on first run) ----
const defaults = { business_name: 'Mohib Cattering', tagline: 'Fresh, flavourful food for every occasion',
  whatsapp: '917566290053', phone: '7566290053', address: 'Indore, Madhya Pradesh', delivery_fee: '50', free_delivery_above: '1500',
  offer_text: 'Free delivery on orders above ₹1500 · Book 100+ guests and get a free dessert counter' };
for (const [k, v] of Object.entries(defaults)) db.prepare('INSERT OR IGNORE INTO settings VALUES (?,?)').run(k, v);
if (!db.prepare('SELECT COUNT(*) c FROM categories').get().c) {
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
  let s = 0;
  for (const [cat, items] of Object.entries(seed)) {
    const id = db.prepare('INSERT INTO categories (name, sort) VALUES (?,?)').run(cat, s++).lastInsertRowid;
    for (const [n, d, p, o, u, e] of items) db.prepare('INSERT INTO items (category_id,name,description,price,old_price,unit,emoji) VALUES (?,?,?,?,?,?,?)').run(id, n, d, p, o, u, e);
  }
}
const getSettings = () => Object.fromEntries(db.prepare('SELECT * FROM settings').all().map(r => [r.key, r.value]));

// ---- helpers ----
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const STATIC = new Set(['/index.html', '/admin.html', '/app.js', '/style.css']);
const PUB = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname; // works with or without a public folder
const sessions = new Map(), attempts = new Map();
const send = (res, code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
const body = (req, limit = 6e6) => new Promise((ok, no) => { let b = '', n = 0; req.on('data', c => { n += c.length; if (n > limit) { no(new Error('Too large')); req.destroy(); } else b += c; }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('Bad JSON')); } }); });
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const cookie = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]));
const isAdmin = req => { const t = cookie(req).sid, s = sessions.get(t); return !!s && s > Date.now(); };
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const money = n => '₹' + Number(n).toLocaleString('en-IN');

function saveImage(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw new Error('Only PNG, JPG or WEBP images allowed');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 4e6) throw new Error('Image must be under 4 MB');
  const name = crypto.randomBytes(10).toString('hex') + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
  fs.writeFileSync(path.join(UPLOADS, name), buf);
  return '/uploads/' + name;
}

function buildOrder(b) {
  const S = getSettings();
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
    const it = db.prepare('SELECT * FROM items WHERE id=?').get(+c.id), qty = Math.floor(+c.qty);
    if (!it || !(qty > 0 && qty <= 999)) throw new Error('Invalid cart item');
    if (!it.available) throw new Error(`"${it.name}" is currently unavailable. Please remove it from the cart.`);
    lines.push({ name: it.name, unit: it.unit, price: it.price, qty, total: it.price * qty }); subtotal += it.price * qty;
  }
  const charges = type === 'Delivery' && subtotal < +S.free_delivery_above ? +S.delivery_fee : 0, total = subtotal + charges;
  const notes = str(b.notes, 500);
  const id = db.prepare('INSERT INTO orders (name,phone,address,type,event_date,notes,subtotal,charges,total,details) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(name, phone, address, type, date, notes, subtotal, charges, total, JSON.stringify(lines)).lastInsertRowid;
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
const itemFields = b => {
  const price = +b.price, old = b.old_price === '' || b.old_price == null ? null : +b.old_price;
  if (!str(b.name) || !(price >= 0) || (old !== null && !(old >= 0))) throw new Error('Name and a valid price are required');
  if (!db.prepare('SELECT 1 FROM categories WHERE id=?').get(+b.category_id)) throw new Error('Choose a category');
  let image = str(b.image, 200);
  if (b.image_data) image = saveImage(b.image_data);
  else if (image && !image.startsWith('/uploads/') && !/^https:\/\//.test(image)) image = '';
  return [+b.category_id, str(b.name, 100), str(b.description, 400), price, old, str(b.unit, 30), image, str(b.emoji, 8) || '🍽️', b.available ? 1 : 0];
};

async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  if (p === '/api/menu' && m === 'GET') {
    const S = getSettings(); delete S.admin;
    return send(res, 200, { settings: S, categories: db.prepare('SELECT * FROM categories ORDER BY sort,id').all(), items: db.prepare('SELECT * FROM items ORDER BY id').all() }, { 'Cache-Control': 'no-store' });
  }
  if (p === '/api/orders' && m === 'POST') return send(res, 201, buildOrder(await body(req)));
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
  if (p === '/api/admin/orders' && m === 'GET') return send(res, 200, db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 200').all());
  let r;
  if ((r = /^\/api\/admin\/orders\/(\d+)$/.exec(p)) && m === 'PUT') { db.prepare('UPDATE orders SET status=? WHERE id=?').run(str((await body(req)).status, 20), +r[1]); return send(res, 200, { ok: true }); }
  if (p === '/api/admin/settings' && m === 'PUT') {
    const b = await body(req);
    for (const k of Object.keys(defaults)) if (k in b) db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(k, str(b[k], 300));
    return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/categories' && m === 'POST') {
    const n = str((await body(req)).name, 60); if (!n) return send(res, 400, { error: 'Name required' });
    try { db.prepare('INSERT INTO categories (name, sort) VALUES (?, (SELECT COALESCE(MAX(sort),0)+1 FROM categories))').run(n); } catch { return send(res, 400, { error: 'Category already exists' }); }
    return send(res, 201, { ok: true });
  }
  if ((r = /^\/api\/admin\/categories\/(\d+)$/.exec(p))) {
    if (m === 'PUT') { db.prepare('UPDATE categories SET name=? WHERE id=?').run(str((await body(req)).name, 60), +r[1]); return send(res, 200, { ok: true }); }
    if (m === 'DELETE') { db.prepare('DELETE FROM categories WHERE id=?').run(+r[1]); return send(res, 200, { ok: true }); }
  }
  if (p === '/api/admin/items' && m === 'POST') { db.prepare('INSERT INTO items (category_id,name,description,price,old_price,unit,image,emoji,available) VALUES (?,?,?,?,?,?,?,?,?)').run(...itemFields(await body(req))); return send(res, 201, { ok: true }); }
  if ((r = /^\/api\/admin\/items\/(\d+)$/.exec(p))) {
    if (m === 'PUT') { db.prepare('UPDATE items SET category_id=?,name=?,description=?,price=?,old_price=?,unit=?,image=?,emoji=?,available=? WHERE id=?').run(...itemFields(await body(req)), +r[1]); return send(res, 200, { ok: true }); }
    if (m === 'DELETE') { db.prepare('DELETE FROM items WHERE id=?').run(+r[1]); return send(res, 200, { ok: true }); }
  }
  send(res, 404, { error: 'Not found' });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let f = url.pathname === '/' ? '/index.html' : url.pathname === '/admin' ? '/admin.html' : decodeURIComponent(url.pathname);
    if (!f.startsWith('/uploads/') && !STATIC.has(f)) { res.writeHead(404); return res.end('Not found'); }
    const base = f.startsWith('/uploads/') ? UPLOADS : PUB;
    const file = path.normalize(path.join(base, f.startsWith('/uploads/') ? f.slice(9) : f));
    if (!file.startsWith(base) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': f.startsWith('/uploads/') ? 'public, max-age=604800' : 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { if (!res.headersSent) send(res, 400, { error: e.message || 'Something went wrong' }); }
}).listen(PORT, () => console.log(`Mohib Catering running → http://localhost:${PORT}  (admin: /admin)`));
