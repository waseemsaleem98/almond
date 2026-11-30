(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let data = { settings: {}, categories: [], products: [], orders: [] };
  let tab = 'dashboard';
  let needsSetup = false;
  const filters = { orderStatus: '', productQ: '', productCat: '' };

  const STATUS = { new: 'جديد', processing: 'قيد التجهيز', done: 'مكتمل', cancelled: 'ملغي' };
  const money = (n) => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${data.settings.currency || '₪'}`;
  const catName = (id) => data.categories.find((c) => c.id === id)?.name || '—';
  const fmtDate = (iso) => new Date(iso).toLocaleString('ar', { dateStyle: 'medium', timeStyle: 'short' });

  // ---------- الاتصال بالخادم ----------
  async function api(path, method = 'GET', body) {
    const res = await fetch('/api/admin/' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== 'login') {
      showAuth();
      throw new Error(json.error || 'انتهت الجلسة، سجّل الدخول من جديد');
    }
    if (!res.ok) throw new Error(json.error || 'حدث خطأ');
    return json;
  }

  let toastTimer;
  function toast(text, isError) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.toggle('err', !!isError);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2400);
  }
  const fail = (e) => toast(e.message, true);

  // ---------- الدخول ----------
  function showAuth() {
    $('#layout').hidden = true;
    $('#auth').hidden = false;
    $('#authTitle').textContent = needsSetup ? 'إعداد لوحة التحكم' : 'لوحة التحكم';
    $('#authHint').textContent = needsSetup ? 'أول دخول: اختر كلمة مرور للأدمن (8 أحرف على الأقل)' : 'أدخل كلمة مرور الأدمن للمتابعة';
    $('#confirmField').hidden = !needsSetup;
    $('#authSubmit').textContent = needsSetup ? 'حفظ والدخول' : 'دخول';
    $('#authForm').reset();
  }
  $('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const password = String(fd.get('password') || '');
    const err = $('#authError');
    err.textContent = '';
    if (needsSetup && password !== String(fd.get('confirm') || '')) {
      err.textContent = 'كلمتا المرور غير متطابقتين';
      return;
    }
    try {
      await api(needsSetup ? 'setup' : 'login', 'POST', { password });
      needsSetup = false;
      await enter();
    } catch (ex) {
      err.textContent = ex.message;
    }
  });
  $('#logoutBtn').addEventListener('click', async () => {
    await api('logout', 'POST', {}).catch(() => {});
    showAuth();
  });

  async function enter() {
    data = await api('data');
    $('#auth').hidden = true;
    $('#layout').hidden = false;
    render();
  }
  async function reload() {
    data = await api('data');
    render();
  }

  // ---------- الصفحات ----------
  const views = {
    dashboard() {
      const active = data.orders.filter((o) => o.status !== 'cancelled');
      const revenue = data.orders.filter((o) => o.status === 'done').reduce((s, o) => s + o.total, 0);
      const fresh = data.orders.filter((o) => o.status === 'new').length;
      return `
        <div class="page-head"><h1>نظرة عامة</h1></div>
        <div class="stats">
          <div class="stat"><span>طلبات جديدة</span><strong>${fresh}</strong></div>
          <div class="stat"><span>إجمالي الطلبات</span><strong>${active.length}</strong></div>
          <div class="stat"><span>مبيعات مكتملة</span><strong>${esc(money(revenue))}</strong></div>
          <div class="stat"><span>المنتجات / التصنيفات</span><strong>${data.products.length} / ${data.categories.length}</strong></div>
        </div>
        <div class="panel">
          <h2>أحدث الطلبات</h2>
          ${data.orders.length ? ordersTable(data.orders.slice(0, 5)) : '<p class="empty">لا توجد طلبات بعد</p>'}
        </div>
        ${data.settings.whatsapp ? '' : '<div class="panel"><h2>تنبيه</h2><p>لم تُضف رقم واتساب بعد. أضِفه من «الإعدادات» ليتمكن العملاء من إرسال طلباتهم والتواصل معك مباشرة.</p></div>'}`;
    },

    orders() {
      const list = data.orders.filter((o) => !filters.orderStatus || o.status === filters.orderStatus);
      return `
        <div class="page-head"><h1>الطلبات</h1></div>
        <div class="filters">
          <select data-filter="orderStatus">
            <option value="">كل الحالات</option>
            ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${filters.orderStatus === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </div>
        ${list.length ? ordersTable(list) : '<p class="empty">لا توجد طلبات</p>'}`;
    },

    products() {
      const q = filters.productQ.trim().toLowerCase();
      const list = data.products.filter((p) => (!filters.productCat || p.categoryId === filters.productCat) && (!q || p.name.toLowerCase().includes(q)));
      return `
        <div class="page-head"><h1>المنتجات</h1><button class="btn btn-primary" type="button" data-act="product-new">+ منتج جديد</button></div>
        <div class="filters">
          <input type="search" placeholder="ابحث باسم المنتج..." data-filter="productQ" value="${esc(filters.productQ)}">
          <select data-filter="productCat">
            <option value="">كل التصنيفات</option>
            ${data.categories.map((c) => `<option value="${esc(c.id)}" ${filters.productCat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        ${list.length ? `<div class="table-wrap"><table>
          <thead><tr><th>الصورة</th><th>المنتج</th><th>التصنيف</th><th>السعر</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${list.map((p) => `<tr>
            <td>${thumb(p.image)}</td>
            <td><strong>${esc(p.name)}</strong></td>
            <td>${esc(catName(p.categoryId))}</td>
            <td>${p.priceFrom ? 'من ' : ''}${esc(money(p.price))}${p.oldPrice ? `<br><del class="muted">${esc(money(p.oldPrice))}</del>` : ''}</td>
            <td>
              ${p.visible ? '<span class="tag">ظاهر</span>' : '<span class="tag off">مخفي</span>'}
              ${p.featured ? '<span class="tag">مميّز</span>' : ''}
              ${p.oldPrice && p.oldPrice > p.price ? '<span class="tag sale">عرض</span>' : ''}
            </td>
            <td class="actions">
              <button class="btn btn-outline btn-sm" type="button" data-act="product-edit" data-id="${esc(p.id)}">تعديل</button>
              <button class="btn btn-danger btn-sm" type="button" data-act="product-del" data-id="${esc(p.id)}">حذف</button>
            </td>
          </tr>`).join('')}</tbody></table></div>` : '<p class="empty">لا توجد منتجات</p>'}`;
    },

    categories() {
      return `
        <div class="page-head"><h1>التصنيفات</h1><button class="btn btn-primary" type="button" data-act="cat-new">+ تصنيف جديد</button></div>
        ${data.categories.length ? `<div class="table-wrap"><table>
          <thead><tr><th>الصورة</th><th>التصنيف</th><th>عدد المنتجات</th><th></th></tr></thead>
          <tbody>${data.categories.map((c) => `<tr>
            <td>${thumb(c.image)}</td>
            <td><strong>${esc(c.name)}</strong></td>
            <td>${data.products.filter((p) => p.categoryId === c.id).length}</td>
            <td class="actions">
              <button class="btn btn-outline btn-sm" type="button" data-act="cat-edit" data-id="${esc(c.id)}">تعديل</button>
              <button class="btn btn-danger btn-sm" type="button" data-act="cat-del" data-id="${esc(c.id)}">حذف</button>
            </td>
          </tr>`).join('')}</tbody></table></div>` : '<p class="empty">لا توجد تصنيفات</p>'}`;
    },

    settings() {
      const s = data.settings;
      const f = (k, label, extra = '') => `<label class="field"><span>${label}</span><input name="${k}" value="${esc(s[k])}" ${extra}></label>`;
      return `
        <div class="page-head"><h1>الإعدادات</h1></div>
        <form class="panel" id="settingsForm">
          <h2>معلومات المتجر</h2>
          <div class="row">${f('storeName', 'اسم المتجر', 'required maxlength="60"')}${f('tagline', 'الوصف المختصر', 'maxlength="100"')}</div>
          <div class="row">
            <label class="field"><span>رقم واتساب (مع مفتاح الدولة)</span><input name="whatsapp" value="${esc(s.whatsapp)}" dir="ltr" inputmode="tel" placeholder="9705XXXXXXXX"><small>أرقام فقط بدون + أو أصفار البداية</small></label>
            ${f('currency', 'رمز العملة', 'maxlength="6"')}
          </div>
          ${imageField('logo', 'الشعار', s.logo)}
          <h2 style="margin-top:20px">الواجهة الرئيسية</h2>
          ${f('heroBadge', 'الشارة الصغيرة')}
          ${f('heroTitle', 'العنوان الرئيسي')}
          <label class="field"><span>النص التعريفي</span><textarea name="heroText" rows="2">${esc(s.heroText)}</textarea></label>
          <div class="row">${imageField('heroImage1', 'صورة الواجهة 1', s.heroImage1)}${imageField('heroImage2', 'صورة الواجهة 2', s.heroImage2)}</div>
          <div class="row">${f('bannerTitle', 'عنوان الشريط السفلي')}${f('bannerText', 'نص الشريط السفلي')}</div>
          <label class="field"><span>صفحة «من نحن»</span><textarea name="aboutText" rows="4">${esc(s.aboutText)}</textarea></label>
          <button class="btn btn-primary" type="submit">حفظ الإعدادات</button>
        </form>
        <form class="panel" id="passwordForm">
          <h2>تغيير كلمة المرور</h2>
          <div class="row">
            <label class="field"><span>كلمة المرور الحالية</span><input type="password" name="current" required autocomplete="current-password"></label>
            <label class="field"><span>كلمة المرور الجديدة</span><input type="password" name="next" required minlength="8" autocomplete="new-password"></label>
          </div>
          <button class="btn btn-outline" type="submit">تغيير كلمة المرور</button>
        </form>`;
    },
  };

  const thumb = (src) => (src ? `<img class="thumb" src="${esc(src)}" alt="">` : '<span class="thumb"></span>');

  function ordersTable(list) {
    return `<div class="table-wrap"><table>
      <thead><tr><th>#</th><th>العميل</th><th>المنتجات</th><th>المجموع</th><th>التاريخ</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${list.map((o) => `<tr>
        <td><strong>${esc(o.number)}</strong></td>
        <td>${esc(o.customer.name)}<br><a href="tel:${esc(o.customer.phone)}" dir="ltr">${esc(o.customer.phone)}</a>
          ${o.customer.address ? `<br><span class="muted">${esc(o.customer.address)}</span>` : ''}
          ${o.customer.notes ? `<br><span class="muted">ملاحظة: ${esc(o.customer.notes)}</span>` : ''}</td>
        <td><ul class="order-items">${o.items.map((i) => `<li>${esc(i.name)} × ${i.qty}</li>`).join('')}</ul></td>
        <td><strong>${esc(money(o.total))}</strong></td>
        <td class="muted">${esc(fmtDate(o.createdAt))}</td>
        <td><select class="status s-${esc(o.status)}" data-order-status="${esc(o.id)}" aria-label="حالة الطلب">
          ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select></td>
        <td class="actions"><button class="btn btn-danger btn-sm" type="button" data-act="order-del" data-id="${esc(o.id)}">حذف</button></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function imageField(name, label, value) {
    return `<div class="field" data-image-field>
      <span>${label}</span>
      <div class="image-input">
        ${value ? `<img src="${esc(value)}" alt="">` : '<div class="ph"></div>'}
        <div>
          <input type="hidden" name="${name}" value="${esc(value || '')}">
          <input type="file" accept="image/png,image/jpeg,image/webp" data-upload>
          <br><small>PNG / JPG / WEBP حتى 5 ميجابايت</small>
          ${value ? ' · <button type="button" class="btn btn-outline btn-sm" data-clear-image>إزالة</button>' : ''}
        </div>
      </div>
    </div>`;
  }

  function render() {
    const content = $('#content');
    const focused = document.activeElement?.dataset?.filter;
    content.innerHTML = views[tab]();
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    const fresh = data.orders.filter((o) => o.status === 'new').length;
    const pill = $('#newOrdersPill');
    pill.textContent = fresh;
    pill.hidden = !fresh;
    if (focused) {
      const el = content.querySelector(`[data-filter="${focused}"]`);
      if (el) {
        el.focus();
        if (el.type === 'search') el.setSelectionRange(el.value.length, el.value.length);
      }
    }
  }

  // ---------- النوافذ ----------
  const modal = $('#modal');
  const modalBox = $('#modalBox');
  function openModal(html) {
    modalBox.innerHTML = html;
    modal.hidden = false;
    modalBox.querySelector('input:not([type=hidden])')?.focus();
  }
  const closeModal = () => { modal.hidden = true; modalBox.innerHTML = ''; };

  function productForm(p) {
    const v = p || { name: '', categoryId: filters.productCat || '', price: '', oldPrice: '', priceFrom: false, description: '', image: '', featured: false, visible: true };
    openModal(`
      <h2>${p ? 'تعديل المنتج' : 'منتج جديد'}</h2>
      <form id="productForm" data-id="${esc(p?.id || '')}">
        <label class="field"><span>اسم المنتج *</span><input name="name" required maxlength="120" value="${esc(v.name)}"></label>
        <label class="field"><span>التصنيف</span><select name="categoryId">
          <option value="">بدون تصنيف</option>
          ${data.categories.map((c) => `<option value="${esc(c.id)}" ${v.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select></label>
        <div class="row">
          <label class="field"><span>السعر *</span><input name="price" type="number" min="0" step="0.01" required value="${esc(v.price)}"></label>
          <label class="field"><span>السعر قبل الخصم</span><input name="oldPrice" type="number" min="0" step="0.01" value="${esc(v.oldPrice ?? '')}"><small>اتركه فارغاً إن لم يكن هناك عرض</small></label>
        </div>
        <label class="field"><span>الوصف</span><textarea name="description" rows="3" maxlength="1000">${esc(v.description)}</textarea></label>
        ${imageField('image', 'صورة المنتج', v.image)}
        <label class="check"><input type="checkbox" name="priceFrom" ${v.priceFrom ? 'checked' : ''}> عرض السعر بصيغة «ابتداءً من»</label>
        <label class="check"><input type="checkbox" name="featured" ${v.featured ? 'checked' : ''}> منتج مميّز (يظهر في الصفحة الرئيسية)</label>
        <label class="check"><input type="checkbox" name="visible" ${v.visible ? 'checked' : ''}> ظاهر في المتجر</label>
        <p class="form-error"></p>
        <div class="modal-actions">
          <button class="btn btn-outline" type="button" data-act="modal-close">إلغاء</button>
          <button class="btn btn-primary" type="submit">حفظ</button>
        </div>
      </form>`);
  }

  function categoryForm(c) {
    openModal(`
      <h2>${c ? 'تعديل التصنيف' : 'تصنيف جديد'}</h2>
      <form id="categoryForm" data-id="${esc(c?.id || '')}">
        <label class="field"><span>اسم التصنيف *</span><input name="name" required maxlength="80" value="${esc(c?.name || '')}"></label>
        ${imageField('image', 'صورة التصنيف', c?.image)}
        <p class="form-error"></p>
        <div class="modal-actions">
          <button class="btn btn-outline" type="button" data-act="modal-close">إلغاء</button>
          <button class="btn btn-primary" type="submit">حفظ</button>
        </div>
      </form>`);
  }

  function confirmBox(text, onYes) {
    openModal(`<h2>تأكيد الحذف</h2><p>${esc(text)}</p>
      <div class="modal-actions" style="margin-top:18px">
        <button class="btn btn-outline" type="button" data-act="modal-close">إلغاء</button>
        <button class="btn btn-danger" type="button" id="confirmYes">نعم، احذف</button>
      </div>`);
    $('#confirmYes').addEventListener('click', async () => {
      try {
        await onYes();
        closeModal();
        await reload();
        toast('تم الحذف');
      } catch (e) { fail(e); }
    });
  }

  // ---------- الأحداث ----------
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tab = b.dataset.tab;
    render();
  });

  document.addEventListener('click', (e) => {
    if (e.target === modal) return closeModal();
    const clear = e.target.closest('[data-clear-image]');
    if (clear) {
      const wrap = clear.closest('[data-image-field]');
      wrap.querySelector('input[type=hidden]').value = '';
      const im = wrap.querySelector('img');
      if (im) im.outerHTML = '<div class="ph"></div>';
      clear.remove();
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    switch (b.dataset.act) {
      case 'modal-close': return closeModal();
      case 'product-new': return productForm();
      case 'product-edit': return productForm(data.products.find((p) => p.id === id));
      case 'product-del': {
        const p = data.products.find((x) => x.id === id);
        return confirmBox(`سيتم حذف المنتج «${p?.name}» نهائياً.`, () => api('products/' + id, 'DELETE'));
      }
      case 'cat-new': return categoryForm();
      case 'cat-edit': return categoryForm(data.categories.find((c) => c.id === id));
      case 'cat-del': {
        const c = data.categories.find((x) => x.id === id);
        return confirmBox(`سيتم حذف التصنيف «${c?.name}». المنتجات التابعة له ستبقى بدون تصنيف.`, () => api('categories/' + id, 'DELETE'));
      }
      case 'order-del': {
        const o = data.orders.find((x) => x.id === id);
        return confirmBox(`سيتم حذف الطلب رقم ${o?.number} نهائياً.`, () => api('orders/' + id, 'DELETE'));
      }
    }
  });

  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.orderStatus) {
      try {
        await api('orders/' + t.dataset.orderStatus, 'PUT', { status: t.value });
        await reload();
        toast('تم تحديث حالة الطلب');
      } catch (ex) { fail(ex); }
    } else if (t.dataset.filter && t.tagName === 'SELECT') {
      filters[t.dataset.filter] = t.value;
      render();
    } else if ('upload' in t.dataset && t.files[0]) {
      const file = t.files[0];
      if (file.size > 5 * 1024 * 1024) {
        t.value = '';
        return toast('حجم الصورة يجب ألا يتجاوز 5 ميجابايت', true);
      }
      const wrap = t.closest('[data-image-field]');
      try {
        const dataUrl = await new Promise((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(r.result);
          r.onerror = () => rej(new Error('تعذّرت قراءة الملف'));
          r.readAsDataURL(file);
        });
        const { url } = await api('upload', 'POST', { dataUrl });
        wrap.querySelector('input[type=hidden]').value = url;
        const prev = wrap.querySelector('img, .ph');
        prev.outerHTML = `<img src="${esc(url)}" alt="">`;
        toast('تم رفع الصورة');
      } catch (ex) { fail(ex); }
    }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.filter && t.tagName === 'INPUT') {
      filters[t.dataset.filter] = t.value;
      render();
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (form.id === 'authForm') return;
    e.preventDefault();
    const fd = new FormData(form);
    const err = form.querySelector('.form-error');
    try {
      if (form.id === 'productForm') {
        const body = {
          name: fd.get('name'), categoryId: fd.get('categoryId'), price: fd.get('price'), oldPrice: fd.get('oldPrice'),
          description: fd.get('description'), image: fd.get('image'),
          priceFrom: fd.has('priceFrom'), featured: fd.has('featured'), visible: fd.has('visible'),
        };
        const id = form.dataset.id;
        await api(id ? 'products/' + id : 'products', id ? 'PUT' : 'POST', body);
        closeModal();
        await reload();
        toast('تم حفظ المنتج');
      } else if (form.id === 'categoryForm') {
        const id = form.dataset.id;
        await api(id ? 'categories/' + id : 'categories', id ? 'PUT' : 'POST', { name: fd.get('name'), image: fd.get('image') });
        closeModal();
        await reload();
        toast('تم حفظ التصنيف');
      } else if (form.id === 'settingsForm') {
        await api('settings', 'PUT', Object.fromEntries(fd.entries()));
        await reload();
        toast('تم حفظ الإعدادات');
      } else if (form.id === 'passwordForm') {
        await api('password', 'POST', { current: fd.get('current'), next: fd.get('next') });
        form.reset();
        toast('تم تغيير كلمة المرور');
      }
    } catch (ex) {
      if (err) err.textContent = ex.message;
      else fail(ex);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) closeModal();
  });

  // ---------- البدء ----------
  (async () => {
    try {
      const st = await fetch('/api/admin/status').then((r) => r.json());
      needsSetup = st.needsSetup;
      if (st.authed) await enter();
      else showAuth();
    } catch {
      document.body.innerHTML = '<p class="empty">تعذّر الاتصال بالخادم. شغّل الأمر node server.js ثم أعد تحميل الصفحة.</p>';
    }
  })();
})();
