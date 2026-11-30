// متجر ألموند — خادم بسيط بدون أي مكتبات خارجية (Node.js 18+)
// التشغيل: node server.js  ثم افتح http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
// DATA_DIR: مكان حفظ البيانات والصور المرفوعة (على الاستضافة يكون القرص الدائم، مثل /var/data)
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const UPLOADS = path.join(DATA_DIR, 'uploads'); // صور يرفعها الأدمن
const DB_FILE = path.join(DATA_DIR, 'db.json');

const ORDER_STATUSES = ['new', 'processing', 'done', 'cancelled'];

// ---------- قاعدة البيانات (ملف JSON) ----------
function seed() {
  return {
    admin: { salt: null, hash: null },
    settings: {
      storeName: 'ألموند',
      tagline: 'مستلزمات كافيهات ومطاعم',
      logo: '/uploads/logo.png',
      currency: '₪',
      whatsapp: '',
      heroBadge: 'كل ما يحتاجه مشروعك',
      heroTitle: 'كل مستلزمات الكافيهات والمطاعم في مكان واحد',
      heroText: 'تشكيلة مميزة من المواد والأدوات لمشروعك بجودة عالية وأسعار مناسبة.',
      heroImage1: '/uploads/hero-1.png',
      heroImage2: '/uploads/hero-2.png',
      bannerTitle: 'تجهيزات مشروعك تبدأ من هنا',
      bannerText: 'تواصل معنا لطلبات الجملة وعروض تجهيز المشاريع',
      aboutText:
        'ألموند متجر متخصص في مستلزمات الكافيهات والمطاعم ومحلات الحلويات. نوفّر لك المواد الخام والأدوات التي يحتاجها مشروعك بجودة عالية وأسعار مناسبة، مع خدمة طلبات الجملة وتجهيز المشاريع.',
    },
    categories: [
      { id: 'c1', name: 'مستلزمات الحلويات', image: '/uploads/cat-sweets.png' },
      { id: 'c2', name: 'أدوات الباريستا', image: '/uploads/cat-barista.png' },
      { id: 'c3', name: 'الصوصات والسيرب', image: '/uploads/cat-syrup.png' },
      { id: 'c4', name: 'الشوكولاتة', image: '/uploads/cat-chocolate.png' },
    ],
    products: [
      { id: 'p1', name: 'كريمة وحشوات حلويات', categoryId: 'c1', price: 54, oldPrice: 58, priceFrom: false, description: 'كريمات وحشوات جاهزة للحلويات والكيك.', image: '/uploads/p-cream.png', featured: true, visible: true },
      { id: 'p2', name: 'شوكولاتة كاليبوت', categoryId: 'c4', price: 300, oldPrice: 330, priceFrom: false, description: 'شوكولاتة بلجيكية فاخرة للحلويات والمشروبات.', image: '/uploads/p-chocolate.png', featured: true, visible: true },
      { id: 'p3', name: 'طقم شيكر باريستا', categoryId: 'c2', price: 120, oldPrice: null, priceFrom: false, description: 'طقم شيكر متكامل مع ستاند خشبي.', image: '/uploads/p-shaker.png', featured: true, visible: true },
      { id: 'p4', name: 'سيرب مشروبات بنكهات متنوعة', categoryId: 'c3', price: 100, oldPrice: null, priceFrom: true, description: 'سيرب بنكهات متعددة للمشروبات الباردة والساخنة.', image: '/uploads/p-syrup.png', featured: true, visible: true },
    ],
    orders: [],
  };
}

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS, { recursive: true });
let db;
try {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
} catch {
  db = seed();
  save();
}
function save() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
const newId = (p) => p + crypto.randomBytes(5).toString('hex');

// ---------- المصادقة ----------
const sessions = new Map(); // token -> expiry
const SESSION_MS = 1000 * 60 * 60 * 12;
const loginAttempts = new Map(); // ip -> {n, until}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
function setPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  db.admin = { salt, hash: hashPassword(password, salt) };
}
function checkPassword(password) {
  if (!db.admin.hash) return false;
  const a = Buffer.from(hashPassword(String(password), db.admin.salt), 'hex');
  const b = Buffer.from(db.admin.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function getToken(req) {
  const m = /(?:^|;\s*)almond_sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}
function isAuthed(req) {
  const t = getToken(req);
  if (!t) return false;
  const exp = sessions.get(t);
  if (!exp || exp < Date.now()) {
    sessions.delete(t);
    return false;
  }
  return true;
}
function startSession(req, res) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, Date.now() + SESSION_MS);
  const secure = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted ? '; Secure' : '';
  res.setHeader('Set-Cookie', `almond_sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`);
}
function clientIp(req) {
  // خلف الاستضافة: آخر عنوان في X-Forwarded-For هو الذي أضافه الخادم الوسيط
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return xff.length ? xff[xff.length - 1] : req.socket.remoteAddress || '';
}

// كلمة مرور الأدمن من متغير البيئة ADMIN_PASSWORD (تُستخدم عند عدم وجود كلمة مرور بعد)
if (!db.admin.hash && process.env.ADMIN_PASSWORD) {
  if (process.env.ADMIN_PASSWORD.length < 8) {
    console.warn('تنبيه: ADMIN_PASSWORD أقصر من 8 أحرف، لم يتم استخدامها.');
  } else {
    setPassword(process.env.ADMIN_PASSWORD);
    save();
    console.log('تم ضبط كلمة مرور الأدمن من ADMIN_PASSWORD.');
  }
}
if (!db.admin.hash) {
  console.warn('تنبيه: لا توجد كلمة مرور للأدمن بعد — أول من يفتح /admin سيختارها.');
}

// ---------- أدوات ----------
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readJson(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json/i.test(req.headers['content-type'] || '')) {
      return reject(new HttpError(415, 'نوع المحتوى غير مدعوم'));
    }
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'حجم البيانات كبير جداً'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!v || typeof v !== 'object') throw 0;
        resolve(v);
      } catch {
        reject(new HttpError(400, 'بيانات غير صالحة'));
      }
    });
    req.on('error', reject);
  });
}
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
function num(v, { min = 0, max = 1e7, nullable = false } = {}) {
  if (nullable && (v === null || v === undefined || v === '')) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, 'قيمة رقمية غير صالحة');
  return Math.round(n * 100) / 100;
}
function imagePath(v) {
  const s = str(v, 300);
  if (!s) return '';
  if (!/^\/uploads\/[\w.-]+$/.test(s)) throw new HttpError(400, 'مسار الصورة غير صالح');
  return s;
}

function cleanProduct(b) {
  const name = str(b.name, 120);
  if (!name) throw new HttpError(400, 'اسم المنتج مطلوب');
  const categoryId = str(b.categoryId, 40);
  if (categoryId && !db.categories.some((c) => c.id === categoryId)) throw new HttpError(400, 'التصنيف غير موجود');
  return {
    name,
    categoryId,
    price: num(b.price),
    oldPrice: num(b.oldPrice, { nullable: true }),
    priceFrom: !!b.priceFrom,
    description: str(b.description, 1000),
    image: imagePath(b.image),
    featured: !!b.featured,
    visible: b.visible !== false,
  };
}
function cleanCategory(b) {
  const name = str(b.name, 80);
  if (!name) throw new HttpError(400, 'اسم التصنيف مطلوب');
  return { name, image: imagePath(b.image) };
}
const SETTING_KEYS = ['storeName', 'tagline', 'currency', 'whatsapp', 'heroBadge', 'heroTitle', 'heroText', 'bannerTitle', 'bannerText', 'aboutText'];
const SETTING_IMAGES = ['logo', 'heroImage1', 'heroImage2'];

// ---------- مسارات API ----------
async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const seg = p.split('/').filter(Boolean); // ['api', ...]

  // --- عام ---
  if (p === '/api/store' && m === 'GET') {
    return send(res, 200, {
      settings: db.settings,
      categories: db.categories,
      products: db.products.filter((x) => x.visible),
    });
  }
  if (p === '/api/orders' && m === 'POST') {
    const b = await readJson(req, 100 * 1024);
    const c = b.customer || {};
    const customer = { name: str(c.name, 80), phone: str(c.phone, 30), address: str(c.address, 200), notes: str(c.notes, 500) };
    if (!customer.name || !customer.phone) throw new HttpError(400, 'الاسم ورقم الهاتف مطلوبان');
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100) throw new HttpError(400, 'السلة فارغة');
    const items = b.items.map((it) => {
      const prod = db.products.find((x) => x.id === it.id && x.visible);
      if (!prod) throw new HttpError(400, 'أحد المنتجات لم يعد متوفراً');
      const qty = Math.floor(Number(it.qty));
      if (!(qty >= 1 && qty <= 999)) throw new HttpError(400, 'كمية غير صالحة');
      return { id: prod.id, name: prod.name, price: prod.price, qty };
    });
    const total = Math.round(items.reduce((s, i) => s + i.price * i.qty, 0) * 100) / 100;
    const number = (db.orders.reduce((mx, o) => Math.max(mx, o.number || 0), 1000)) + 1;
    const order = { id: newId('o'), number, createdAt: new Date().toISOString(), status: 'new', customer, items, total };
    db.orders.unshift(order);
    save();
    return send(res, 201, { number, total, items });
  }

  // --- الأدمن: الحالة والدخول ---
  if (seg[1] !== 'admin') throw new HttpError(404, 'غير موجود');
  const action = seg[2];
  const id = seg[3];

  if (action === 'status' && m === 'GET') {
    return send(res, 200, { needsSetup: !db.admin.hash, authed: isAuthed(req) });
  }
  if (action === 'setup' && m === 'POST') {
    if (db.admin.hash) throw new HttpError(403, 'تم إعداد كلمة المرور مسبقاً');
    const b = await readJson(req, 10 * 1024);
    const pw = String(b.password || '');
    if (pw.length < 8) throw new HttpError(400, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل');
    setPassword(pw);
    save();
    startSession(req, res);
    return send(res, 200, { ok: true });
  }
  if (action === 'login' && m === 'POST') {
    const ip = clientIp(req);
    const a = loginAttempts.get(ip) || { n: 0, until: 0 };
    if (a.until > Date.now()) throw new HttpError(429, 'محاولات كثيرة، حاول بعد دقيقة');
    const b = await readJson(req, 10 * 1024);
    if (!checkPassword(b.password || '')) {
      a.n += 1;
      if (a.n >= 5) {
        a.n = 0;
        a.until = Date.now() + 60 * 1000;
      }
      loginAttempts.set(ip, a);
      throw new HttpError(401, 'كلمة المرور غير صحيحة');
    }
    loginAttempts.delete(ip);
    startSession(req, res);
    return send(res, 200, { ok: true });
  }
  if (action === 'logout' && m === 'POST') {
    const t = getToken(req);
    if (t) sessions.delete(t);
    res.setHeader('Set-Cookie', 'almond_sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    return send(res, 200, { ok: true });
  }

  // --- كل ما بعد هذا يتطلب تسجيل الدخول ---
  if (!isAuthed(req)) throw new HttpError(401, 'يجب تسجيل الدخول');

  if (action === 'data' && m === 'GET') {
    return send(res, 200, { settings: db.settings, categories: db.categories, products: db.products, orders: db.orders });
  }

  if (action === 'upload' && m === 'POST') {
    const b = await readJson(req);
    const mm = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dataUrl || ''));
    if (!mm) throw new HttpError(400, 'الصورة غير صالحة (PNG / JPG / WEBP فقط)');
    const buf = Buffer.from(mm[2], 'base64');
    if (buf.length > 5 * 1024 * 1024) throw new HttpError(413, 'حجم الصورة يجب ألا يتجاوز 5 ميجابايت');
    const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${mm[1] === 'jpeg' ? 'jpg' : mm[1]}`;
    fs.writeFileSync(path.join(UPLOADS, name), buf);
    return send(res, 201, { url: '/uploads/' + name });
  }

  if (action === 'products') {
    if (m === 'POST' && !id) {
      const prod = { id: newId('p'), ...cleanProduct(await readJson(req)) };
      db.products.unshift(prod);
      save();
      return send(res, 201, prod);
    }
    const i = db.products.findIndex((x) => x.id === id);
    if (i < 0) throw new HttpError(404, 'المنتج غير موجود');
    if (m === 'PUT') {
      db.products[i] = { id, ...cleanProduct(await readJson(req)) };
      save();
      return send(res, 200, db.products[i]);
    }
    if (m === 'DELETE') {
      db.products.splice(i, 1);
      save();
      return send(res, 200, { ok: true });
    }
  }

  if (action === 'categories') {
    if (m === 'POST' && !id) {
      const cat = { id: newId('c'), ...cleanCategory(await readJson(req)) };
      db.categories.push(cat);
      save();
      return send(res, 201, cat);
    }
    const i = db.categories.findIndex((x) => x.id === id);
    if (i < 0) throw new HttpError(404, 'التصنيف غير موجود');
    if (m === 'PUT') {
      db.categories[i] = { id, ...cleanCategory(await readJson(req)) };
      save();
      return send(res, 200, db.categories[i]);
    }
    if (m === 'DELETE') {
      db.categories.splice(i, 1);
      db.products.forEach((x) => {
        if (x.categoryId === id) x.categoryId = '';
      });
      save();
      return send(res, 200, { ok: true });
    }
  }

  if (action === 'orders' && id) {
    const i = db.orders.findIndex((x) => x.id === id);
    if (i < 0) throw new HttpError(404, 'الطلب غير موجود');
    if (m === 'PUT') {
      const b = await readJson(req, 10 * 1024);
      if (!ORDER_STATUSES.includes(b.status)) throw new HttpError(400, 'حالة غير صالحة');
      db.orders[i].status = b.status;
      save();
      return send(res, 200, db.orders[i]);
    }
    if (m === 'DELETE') {
      db.orders.splice(i, 1);
      save();
      return send(res, 200, { ok: true });
    }
  }

  if (action === 'settings' && m === 'PUT') {
    const b = await readJson(req);
    for (const k of SETTING_KEYS) if (k in b) db.settings[k] = str(b[k], k === 'aboutText' ? 3000 : 300);
    for (const k of SETTING_IMAGES) if (k in b) db.settings[k] = imagePath(b[k]);
    db.settings.whatsapp = db.settings.whatsapp.replace(/[^\d]/g, '');
    if (!db.settings.storeName) db.settings.storeName = 'ألموند';
    if (!db.settings.currency) db.settings.currency = '₪';
    save();
    return send(res, 200, db.settings);
  }

  if (action === 'password' && m === 'POST') {
    const b = await readJson(req, 10 * 1024);
    if (!checkPassword(b.current || '')) throw new HttpError(400, 'كلمة المرور الحالية غير صحيحة');
    if (String(b.next || '').length < 8) throw new HttpError(400, 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل');
    setPassword(String(b.next));
    save();
    return send(res, 200, { ok: true });
  }

  throw new HttpError(404, 'غير موجود');
}

// ---------- الملفات الثابتة ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};
function serveStatic(req, res, url) {
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    rel = '/';
  }
  if (rel === '/admin') {
    res.writeHead(302, { Location: '/admin/' });
    return res.end();
  }
  if (rel.endsWith('/')) rel += 'index.html';
  // الصور المرفوعة في مجلد البيانات أولاً، ثم الصور الأساسية في public/uploads
  const roots = rel.startsWith('/uploads/') ? [UPLOADS, path.join(PUBLIC, 'uploads')] : [PUBLIC];
  const subPath = rel.startsWith('/uploads/') ? rel.slice('/uploads'.length) : rel;
  let file = null;
  let st = null;
  for (const base of roots) {
    const f = path.normalize(path.join(base, subPath));
    if (!f.startsWith(base + path.sep)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    try {
      const s = fs.statSync(f);
      if (s.isFile()) {
        file = f;
        st = s;
        break;
      }
    } catch {}
  }
  {
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('الصفحة غير موجودة');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  }
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      try {
        await api(req, res, url);
      } catch (e) {
        if (!(e instanceof HttpError)) console.error(e);
        if (!res.headersSent) send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'خطأ في الخادم' });
      }
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }
    serveStatic(req, res, url);
  })
  .listen(PORT, () => {
    console.log(`متجر ألموند يعمل على:  http://localhost:${PORT}`);
    console.log(`لوحة التحكم:           http://localhost:${PORT}/admin`);
  });
