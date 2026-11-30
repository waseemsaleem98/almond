(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = { settings: {}, categories: [], products: [] };
  const CART_KEY = 'almond_cart';
  let cart = {};
  try {
    cart = JSON.parse(localStorage.getItem(CART_KEY) || '{}') || {};
  } catch { cart = {}; }
  const saveCart = () => {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch {}
  };

  const app = $('#app');
  const cur = () => state.settings.currency || '₪';
  const money = (n) => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${cur()}`;
  const product = (id) => state.products.find((p) => p.id === id);
  const category = (id) => state.categories.find((c) => c.id === id);
  const waLink = (text) => {
    const n = (state.settings.whatsapp || '').replace(/\D/g, '');
    return n ? `https://wa.me/${n}${text ? '?text=' + encodeURIComponent(text) : ''}` : '';
  };

  // ---------- عناصر العرض ----------
  const img = (src, cls, alt = '') =>
    src ? `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy">` : `<div class="${cls} placeholder">🌿</div>`;

  function priceHtml(p) {
    const old = p.oldPrice && p.oldPrice > p.price ? `<del>${esc(money(p.oldPrice))}</del>` : '';
    return `<span class="price">${p.priceFrom ? 'ابتداءً من ' : ''}${esc(money(p.price))}${old}</span>`;
  }
  function productCard(p) {
    const sale = p.oldPrice && p.oldPrice > p.price;
    return `<article class="card product-card">
      ${sale ? '<span class="badge-sale">عرض</span>' : ''}
      <div data-open="${esc(p.id)}">${img(p.image, 'card-img', p.name)}</div>
      <h3 data-open="${esc(p.id)}">${esc(p.name)}</h3>
      <div class="product-meta">
        ${priceHtml(p)}
        <button class="add-btn" type="button" data-add="${esc(p.id)}" aria-label="أضف ${esc(p.name)} إلى السلة">+</button>
      </div>
    </article>`;
  }
  function categoryCard(c) {
    const count = state.products.filter((p) => p.categoryId === c.id).length;
    return `<a class="card cat-card" href="#/products?cat=${encodeURIComponent(c.id)}">
      ${img(c.image, 'card-img', c.name)}
      <h3>${esc(c.name)}</h3>
      <small>${count} منتج</small>
    </a>`;
  }
  const grid = (items, render, emptyText) =>
    items.length ? `<div class="grid">${items.map(render).join('')}</div>` : `<p class="empty">${esc(emptyText)}</p>`;

  function bannerHtml() {
    const s = state.settings;
    const link = waLink('مرحباً، أرغب بالاستفسار عن طلبات الجملة');
    const inner = `<h2>${esc(s.bannerTitle)}</h2><p>${esc(s.bannerText)}</p>`;
    return link ? `<a class="banner" href="${esc(link)}" target="_blank" rel="noopener">${inner}</a>` : `<div class="banner">${inner}</div>`;
  }

  // ---------- الصفحات ----------
  const pages = {
    home() {
      const s = state.settings;
      const featured = state.products.filter((p) => p.featured);
      const list = (featured.length ? featured : state.products).slice(0, 8);
      return `
      <section class="hero">
        <div class="hero-text">
          ${s.heroBadge ? `<span class="hero-badge">${esc(s.heroBadge)}</span>` : ''}
          <h1>${esc(s.heroTitle)}</h1>
          <p>${esc(s.heroText)}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="#/products">تسوق المنتجات</a>
            <a class="btn btn-outline" href="#/offers">تصفح العروض</a>
          </div>
        </div>
        <div class="hero-media">
          ${s.heroImage1 ? `<img class="img-1" src="${esc(s.heroImage1)}" alt="">` : ''}
          ${s.heroImage2 ? `<img class="img-2" src="${esc(s.heroImage2)}" alt="">` : ''}
        </div>
      </section>
      <section class="section">
        <div class="section-head"><h2>تسوق حسب التصنيف</h2><p>اختر القسم المناسب لمستلزمات مشروعك</p></div>
        ${grid(state.categories, categoryCard, 'لا توجد تصنيفات بعد')}
      </section>
      <section class="section">
        <div class="section-head"><h2>منتجات مختارة لك</h2><p>أبرز المنتجات من متجرنا</p></div>
        ${grid(list, productCard, 'لا توجد منتجات بعد')}
      </section>
      ${bannerHtml()}`;
    },

    products(q) {
      const cat = q.get('cat') || '';
      const term = (q.get('q') || '').trim().toLowerCase();
      let list = state.products;
      if (cat) list = list.filter((p) => p.categoryId === cat);
      if (term) {
        list = list.filter((p) => `${p.name} ${p.description || ''} ${category(p.categoryId)?.name || ''}`.toLowerCase().includes(term));
      }
      const qs = term ? `&q=${encodeURIComponent(term)}` : '';
      const chips = [`<a class="chip ${cat ? '' : 'active'}" href="#/products${term ? '?q=' + encodeURIComponent(term) : ''}">الكل</a>`]
        .concat(state.categories.map((c) => `<a class="chip ${c.id === cat ? 'active' : ''}" href="#/products?cat=${encodeURIComponent(c.id)}${qs}">${esc(c.name)}</a>`))
        .join('');
      return `
      <div class="page-head">
        <div><h1>${term ? `نتائج البحث عن «${esc(term)}»` : esc(category(cat)?.name || 'كل المنتجات')}</h1><p>${list.length} منتج</p></div>
      </div>
      <div class="chips">${chips}</div>
      ${grid(list, productCard, 'لا توجد منتجات مطابقة')}`;
    },

    categories() {
      return `
      <div class="page-head"><div><h1>التصنيفات</h1><p>اختر القسم المناسب لمستلزمات مشروعك</p></div></div>
      ${grid(state.categories, categoryCard, 'لا توجد تصنيفات بعد')}`;
    },

    offers() {
      const list = state.products.filter((p) => p.oldPrice && p.oldPrice > p.price);
      return `
      <div class="page-head"><div><h1>العروض</h1><p>منتجات بأسعار مخفّضة</p></div></div>
      ${grid(list, productCard, 'لا توجد عروض حالياً، تابعنا قريباً')}`;
    },

    about() {
      const s = state.settings;
      const link = waLink('مرحباً');
      return `<section class="about">
        <h1>من نحن</h1>
        <p>${esc(s.aboutText)}</p>
        ${link ? `<a class="btn btn-primary" href="${esc(link)}" target="_blank" rel="noopener">تواصل معنا عبر واتساب</a>` : ''}
      </section>`;
    },
  };

  function route() {
    const hash = location.hash.replace(/^#\/?/, '');
    const [name, query = ''] = hash.split('?');
    const page = pages[name] ? name : 'home';
    const q = new URLSearchParams(query);
    app.innerHTML = pages[page](q);
    if (!modal.hidden) closeModal();
    toggleCart(false);
    document.querySelectorAll('#mainNav a').forEach((a) => a.classList.toggle('active', a.dataset.route === page));
    if (page !== 'products') $('#searchInput').value = '';
    else if (document.activeElement !== $('#searchInput')) $('#searchInput').value = q.get('q') || '';
    window.scrollTo(0, 0);
  }

  // ---------- السلة ----------
  function cartItems() {
    const out = [];
    for (const [id, qty] of Object.entries(cart)) {
      const p = product(id);
      if (p && qty > 0) out.push({ p, qty });
      else delete cart[id];
    }
    return out;
  }
  const cartTotal = () => cartItems().reduce((s, i) => s + i.p.price * i.qty, 0);

  function renderCart() {
    const items = cartItems();
    const count = items.reduce((s, i) => s + i.qty, 0);
    const badge = $('#cartCount');
    badge.textContent = count;
    badge.hidden = !count;
    $('#cartBody').innerHTML = items.length
      ? items.map(({ p, qty }) => `<div class="cart-item">
            ${p.image ? `<img src="${esc(p.image)}" alt="">` : '<div class="ph"></div>'}
            <div>
              <h4>${esc(p.name)}</h4>
              <span class="price">${esc(money(p.price))}</span><br>
              <span class="qty">
                <button type="button" data-qty="${esc(p.id)}" data-d="1" aria-label="زيادة">+</button>
                <span>${qty}</span>
                <button type="button" data-qty="${esc(p.id)}" data-d="-1" aria-label="إنقاص">−</button>
              </span>
            </div>
            <button class="remove" type="button" data-remove="${esc(p.id)}">حذف</button>
          </div>`).join('')
      : '<p class="empty">سلتك فارغة</p>';
    $('#cartFoot').innerHTML = items.length
      ? `<div class="total-row"><span>المجموع</span><span>${esc(money(cartTotal()))}</span></div>
         <button class="btn btn-primary btn-block" type="button" id="checkoutBtn">إتمام الطلب</button>`
      : '<a class="btn btn-outline btn-block" href="#/products" data-close-cart>تصفح المنتجات</a>';
  }
  function addToCart(id, qty = 1) {
    if (!product(id)) return;
    cart[id] = Math.min(999, (cart[id] || 0) + qty);
    saveCart();
    renderCart();
    toast('تمت الإضافة إلى السلة');
  }
  function toggleCart(open) {
    $('#cartDrawer').hidden = !open;
    $('#overlay').hidden = !open;
  }

  // ---------- النوافذ ----------
  const modal = $('#modal');
  const modalBox = $('#modalBox');
  function openModal(html) {
    modalBox.innerHTML = `<button class="icon-btn modal-close" type="button" data-close-modal aria-label="إغلاق">✕</button>${html}`;
    modal.hidden = false;
  }
  const closeModal = () => { modal.hidden = true; modalBox.innerHTML = ''; };

  function openProduct(id) {
    const p = product(id);
    if (!p) return;
    openModal(`
      ${p.image ? `<img class="detail-img" src="${esc(p.image)}" alt="${esc(p.name)}">` : ''}
      <span class="detail-cat">${esc(category(p.categoryId)?.name || '')}</span>
      <h2>${esc(p.name)}</h2>
      <p class="detail-desc">${esc(p.description || '')}</p>
      <div class="detail-foot">
        ${priceHtml(p)}
        <button class="btn btn-primary" type="button" data-add="${esc(p.id)}" data-then-close>أضف إلى السلة</button>
      </div>`);
  }

  function openCheckout() {
    const items = cartItems();
    if (!items.length) return;
    toggleCart(false);
    openModal(`
      <h2>إتمام الطلب</h2>
      <div class="summary">
        ${items.map(({ p, qty }) => `<div><span>${esc(p.name)} × ${qty}</span><span>${esc(money(p.price * qty))}</span></div>`).join('')}
        <div class="sum-total"><span>المجموع</span><span>${esc(money(cartTotal()))}</span></div>
      </div>
      <form id="checkoutForm" novalidate>
        <label class="field"><span>الاسم الكامل *</span><input name="name" required maxlength="80" autocomplete="name"></label>
        <label class="field"><span>رقم الهاتف *</span><input name="phone" required maxlength="30" inputmode="tel" autocomplete="tel" dir="ltr" style="text-align:right"></label>
        <label class="field"><span>العنوان</span><input name="address" maxlength="200" autocomplete="street-address"></label>
        <label class="field"><span>ملاحظات</span><textarea name="notes" rows="2" maxlength="500"></textarea></label>
        <p class="form-error" id="checkoutError"></p>
        <button class="btn btn-primary btn-block" type="submit">تأكيد الطلب</button>
      </form>`);
  }

  async function submitOrder(form) {
    const fd = new FormData(form);
    const customer = Object.fromEntries(['name', 'phone', 'address', 'notes'].map((k) => [k, String(fd.get(k) || '').trim()]));
    const err = $('#checkoutError');
    if (!customer.name || !customer.phone) {
      err.textContent = 'الرجاء إدخال الاسم ورقم الهاتف';
      return;
    }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    err.textContent = '';
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer, items: cartItems().map(({ p, qty }) => ({ id: p.id, qty })) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذّر إرسال الطلب');
      const lines = [
        `طلب جديد رقم #${data.number}`,
        ...data.items.map((i) => `• ${i.name} × ${i.qty} = ${money(i.price * i.qty)}`),
        `المجموع: ${money(data.total)}`,
        `الاسم: ${customer.name}`,
        `الهاتف: ${customer.phone}`,
        customer.address && `العنوان: ${customer.address}`,
        customer.notes && `ملاحظات: ${customer.notes}`,
      ].filter(Boolean);
      const link = waLink(lines.join('\n'));
      cart = {};
      saveCart();
      renderCart();
      openModal(`<div class="success">
        <div class="tick">✓</div>
        <h2>تم استلام طلبك</h2>
        <p>رقم الطلب <strong>#${esc(data.number)}</strong> — المجموع ${esc(money(data.total))}<br>سنتواصل معك قريباً لتأكيد الطلب.</p>
        ${link ? `<a class="btn btn-primary btn-block" href="${esc(link)}" target="_blank" rel="noopener">إرسال الطلب عبر واتساب</a>` : ''}
        <button class="btn btn-outline btn-block" style="margin-top:10px" type="button" data-close-modal>متابعة التسوق</button>
      </div>`);
    } catch (e) {
      err.textContent = e.message;
      btn.disabled = false;
    }
  }

  let toastTimer;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 1800);
  }

  // ---------- الأحداث ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-add],[data-open],[data-qty],[data-remove],[data-close-modal],[data-close-cart],#cartBtn,#cartClose,#overlay,#checkoutBtn');
    if (!t) {
      if (e.target === modal) closeModal();
      return;
    }
    if (t.dataset.add) {
      addToCart(t.dataset.add);
      if ('thenClose' in t.dataset) closeModal();
    } else if (t.dataset.open) openProduct(t.dataset.open);
    else if (t.dataset.qty) {
      const id = t.dataset.qty;
      cart[id] = (cart[id] || 0) + Number(t.dataset.d);
      if (cart[id] <= 0) delete cart[id];
      saveCart();
      renderCart();
    } else if (t.dataset.remove) {
      delete cart[t.dataset.remove];
      saveCart();
      renderCart();
    } else if ('closeModal' in t.dataset) closeModal();
    else if (t.id === 'cartBtn') toggleCart(true);
    else if (t.id === 'cartClose' || t.id === 'overlay' || 'closeCart' in t.dataset) toggleCart(false);
    else if (t.id === 'checkoutBtn') openCheckout();
  });
  document.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'checkoutForm') submitOrder(e.target);
    else if (e.target.id === 'searchForm') doSearch();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeModal(); toggleCart(false); }
  });
  let searchTimer;
  function doSearch() {
    const v = $('#searchInput').value.trim();
    location.hash = v ? `#/products?q=${encodeURIComponent(v)}` : '#/products';
  }
  $('#searchInput').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(doSearch, 300);
  });
  window.addEventListener('hashchange', route);

  // ---------- البدء ----------
  async function init() {
    try {
      const res = await fetch('/api/store');
      if (!res.ok) throw new Error();
      Object.assign(state, await res.json());
    } catch {
      app.innerHTML = '<p class="empty">تعذّر تحميل المتجر. تأكد من تشغيل الخادم ثم أعد تحميل الصفحة.</p>';
      return;
    }
    const s = state.settings;
    document.title = `${s.storeName} — ${s.tagline}`;
    $('#brandName').textContent = s.storeName;
    $('#brandTagline').textContent = s.tagline;
    const logo = $('#brandLogo');
    if (s.logo) logo.src = s.logo;
    else logo.remove();
    $('#footerText').textContent = `© ${new Date().getFullYear()} ${s.storeName} — ${s.tagline}`;
    const fw = $('#footerWhatsapp');
    const link = waLink('');
    if (link) { fw.href = link; fw.hidden = false; }
    renderCart();
    route();
  }
  init();
})();
