// Rentupia 纯浏览器本地 Mock API（基于 localStorage，无后端依赖）
(function () {
  'use strict';

  const KEY_USERS = 'rt_demo_users_v1';
  const KEY_ORDERS = 'rt_demo_orders_v1';
  const KEY_CONVS = 'rt_demo_convs_v1';

  const PRODUCTS = (window.RT_MOCK_PRODUCTS || []).map((p) => ({ ...p }));

  function readJSON(k, fallback) {
    try {
      const raw = localStorage.getItem(k);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function writeJSON(k, v) {
    localStorage.setItem(k, JSON.stringify(v));
  }

  function ensureUsers() {
    let users = readJSON(KEY_USERS, null);
    if (!Array.isArray(users) || users.length === 0) {
      users = [{
        id: 1,
        email: 'demo@rentupia.test',
        name: '演示用户',
        password: 'password123',
        email_verified: 1,
        created_at: new Date().toISOString(),
      }];
      writeJSON(KEY_USERS, users);
    }
    return users;
  }

  function makeToken(user) {
    const payload = {
      uid: user.id,
      email: user.email,
      exp: Date.now() + 30 * 86400000,
    };
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return b64 + '.demo-browser-sig';
  }

  function currentUser() {
    const t = localStorage.getItem('rt_token');
    if (!t) return null;
    try {
      const b64 = t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(decodeURIComponent(escape(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)))));
      if (!payload.exp || Date.now() > payload.exp) return null;
      const users = ensureUsers();
      return users.find((u) => u.id === payload.uid) || null;
    } catch {
      return null;
    }
  }

  function safeUser(u) {
    return { id: u.id, email: u.email, name: u.name, email_verified: u.email_verified ? 1 : 0, created_at: u.created_at };
  }

  function fail(status, message) {
    const err = new Error(message);
    err.status = status;
    throw err;
  }

  function addDays(dateStr, n) {
    const d = new Date(dateStr + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  window.RT_MOCK_API = async function mockApi(rawPath, { method = 'GET', body } = {}) {
    const url = new URL(rawPath, 'https://demo.local');
    const p = url.pathname;
    const qs = url.searchParams;
    const m = String(method || 'GET').toUpperCase();

    // ---- Products ----
    if (m === 'GET' && p === '/api/categories') {
      const counts = {};
      for (const item of PRODUCTS) counts[item.category] = (counts[item.category] || 0) + 1;
      const items = Object.entries(counts).map(([category, count]) => ({ category, count }));
      return { items };
    }

    if (m === 'GET' && p === '/api/products') {
      let list = PRODUCTS.slice();
      const q = (qs.get('q') || '').trim().toLowerCase();
      const cat = (qs.get('category') || '').trim();
      const sort = (qs.get('sort') || 'featured').trim();
      if (cat && cat !== 'all') list = list.filter((x) => x.category === cat);
      if (q) {
        list = list.filter((x) =>
          (x.name || '').toLowerCase().includes(q) ||
          (x.description || '').toLowerCase().includes(q) ||
          (x.tags || '').toLowerCase().includes(q) ||
          (x.category || '').toLowerCase().includes(q)
        );
      }
      if (sort === 'price_asc') list.sort((a, b) => a.daily_price - b.daily_price);
      else if (sort === 'price_desc') list.sort((a, b) => b.daily_price - a.daily_price);
      else if (sort === 'popular' || sort === 'rentals') list.sort((a, b) => b.rentals - a.rentals);
      else if (sort === 'newest') list.sort((a, b) => b.id - a.id);
      else list.sort((a, b) => (b.featured - a.featured) || (b.rentals - a.rentals));

      const page = Math.max(1, Number(qs.get('page')) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(qs.get('page_size')) || 24));
      const start = (page - 1) * pageSize;
      return {
        items: list.slice(start, start + pageSize),
        total: list.length,
        page,
        page_size: pageSize,
      };
    }

    const prodMatch = p.match(/^\/api\/products\/(\d+)$/);
    if (m === 'GET' && prodMatch) {
      const id = Number(prodMatch[1]);
      const row = PRODUCTS.find((x) => x.id === id);
      if (!row) fail(404, '商品不存在');
      const related = PRODUCTS.filter((x) => x.category === row.category && x.id !== id).slice(0, 4);
      return { ...row, related };
    }

    // ---- Auth ----
    if (m === 'POST' && p === '/api/auth/register') {
      const name = String((body && body.name) || '').trim();
      const email = String((body && body.email) || '').trim().toLowerCase();
      const password = String((body && body.password) || '');
      if (!name || !email || !password) fail(400, '请填写完整信息');
      if (password.length < 6) fail(400, '密码至少 6 位');
      const users = ensureUsers();
      if (users.some((u) => u.email === email)) fail(409, '该邮箱已注册，请直接登录');
      const u = {
        id: users.reduce((mx, x) => Math.max(mx, x.id), 0) + 1,
        email,
        name,
        password,
        email_verified: 1,
        created_at: new Date().toISOString(),
      };
      users.push(u);
      writeJSON(KEY_USERS, users);
      return { token: makeToken(u), user: safeUser(u), email_verification_sent: false };
    }

    if (m === 'POST' && p === '/api/auth/login') {
      const email = String((body && body.email) || '').trim().toLowerCase();
      const password = String((body && body.password) || '');
      const users = ensureUsers();
      const u = users.find((x) => x.email === email && x.password === password);
      if (!u) fail(401, '邮箱或密码错误（演示账号：demo@rentupia.test / password123，或直接注册新账号）');
      return { token: makeToken(u), user: safeUser(u) };
    }

    if (m === 'POST' && p === '/api/auth/logout') {
      return { ok: true };
    }

    if (m === 'GET' && p === '/api/auth/me') {
      const u = currentUser();
      if (!u) fail(401, '请先登录');
      return { user: safeUser(u) };
    }

    if (m === 'POST' && p === '/api/auth/change-password') {
      const u = currentUser();
      if (!u) fail(401, '请先登录');
      const cur = String((body && body.current_password) || '');
      const next = String((body && body.new_password) || '');
      if (u.password !== cur) fail(400, '当前密码不正确');
      if (next.length < 6) fail(400, '新密码至少 6 位');
      const users = ensureUsers();
      const target = users.find((x) => x.id === u.id);
      target.password = next;
      writeJSON(KEY_USERS, users);
      return { ok: true, token: makeToken(target), user: safeUser(target) };
    }

    if (m === 'POST' && (p === '/api/auth/forgot-password' || p === '/api/auth/resend-verification' || p === '/api/auth/verify-email' || p === '/api/auth/reset-password')) {
      return { ok: true, message: '纯浏览器演示版不发送真实邮件' };
    }

    // ---- Orders ----
    if (p.startsWith('/api/orders')) {
      const u = currentUser();
      if (!u) fail(401, '请先登录');
      const allOrders = readJSON(KEY_ORDERS, []);

      if (m === 'POST' && p === '/api/orders') {
        const items = Array.isArray(body && body.items) ? body.items : [];
        const contact = (body && body.contact) || {};
        if (!items.length) fail(400, '租赁清单为空');
        if (!contact.name || !contact.phone) fail(400, '请填写联系人信息');
        let rentTotal = 0, depositTotal = 0;
        const lines = items.map((it) => {
          const prod = PRODUCTS.find((x) => x.id === Number(it.product_id));
          if (!prod) fail(400, '商品不存在');
          const days = Math.max(1, Math.round((new Date(it.end) - new Date(it.start)) / 86400000));
          const subtotal = days * prod.daily_price;
          rentTotal += subtotal;
          depositTotal += prod.deposit;
          return {
            product_id: prod.id,
            product_name: prod.name,
            product_image: prod.image,
            start_date: it.start,
            end_date: it.end,
            days,
            daily_price: prod.daily_price,
            deposit: prod.deposit,
            subtotal,
          };
        });
        const id = allOrders.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
        const order = {
          id,
          user_id: u.id,
          status: 'pending',
          contact_name: String(contact.name).trim(),
          contact_phone: String(contact.phone).trim(),
          contact_address: String(contact.address || '').trim(),
          rent_total: rentTotal,
          deposit_total: depositTotal,
          created_at: new Date().toISOString(),
          items: lines,
        };
        allOrders.unshift(order);
        writeJSON(KEY_ORDERS, allOrders);
        return { id, rent_total: rentTotal, deposit_total: depositTotal };
      }

      if (m === 'GET' && p === '/api/orders') {
        return { items: allOrders.filter((o) => o.user_id === u.id) };
      }

      const ordAct = p.match(/^\/api\/orders\/(\d+)(?:\/(cancel|renew|return|tracking))?$/);
      if (ordAct) {
        const id = Number(ordAct[1]);
        const action = ordAct[2] || '';
        const o = allOrders.find((x) => x.id === id && x.user_id === u.id);
        if (!o) fail(404, '订单不存在');

        if (m === 'GET' && !action) return o;
        if (m === 'GET' && action === 'tracking') {
          return {
            order_id: o.id,
            status: o.status,
            virtual: true,
            events: [
              { time: o.created_at.slice(0, 16).replace('T', ' '), title: '演示订单已创建', desc: '纯浏览器演示轨迹（未真实扣款）' },
              { time: '待接入物流', title: '等待配送安排', desc: '正式版上线后对接真实承运商' },
            ],
          };
        }
        if (m === 'POST' && action === 'cancel') {
          o.status = 'cancelled';
          writeJSON(KEY_ORDERS, allOrders);
          return { id: o.id, status: o.status };
        }
        if (m === 'POST' && action === 'renew') {
          const add = Math.min(30, Math.max(1, Number(body && body.days) || 7));
          let rent = 0, endDate = '';
          for (const it of o.items) {
            it.days += add;
            it.end_date = addDays(it.end_date, add);
            it.subtotal = it.days * it.daily_price;
            rent += it.subtotal;
            endDate = it.end_date;
          }
          o.rent_total = rent;
          writeJSON(KEY_ORDERS, allOrders);
          return { id: o.id, rent_total: rent, deposit_total: o.deposit_total, end_date: endDate, days_added: add };
        }
        if (m === 'POST' && action === 'return') {
          o.status = 'returned';
          writeJSON(KEY_ORDERS, allOrders);
          return { id: o.id, status: o.status, deposit_refund: o.deposit_total };
        }
      }
    }

    // ---- Conversations & Messages ----
    if (p.startsWith('/api/conversations')) {
      const u = currentUser();
      if (!u) fail(401, '请先登录');
      const allConvs = readJSON(KEY_CONVS, []);

      if (m === 'GET' && p === '/api/conversations') {
        const items = allConvs
          .filter((c) => c.user_id === u.id)
          .map((c) => {
            const last = c.messages[c.messages.length - 1];
            return {
              id: c.id,
              product_id: c.product_id,
              product_name: c.product_name,
              product_image: c.product_image,
              owner_name: c.owner_name,
              last_message: last ? last.body : '',
              updated_at: last ? last.created_at : c.created_at,
            };
          });
        return { items };
      }

      if (m === 'POST' && p === '/api/conversations') {
        const pid = Number(body && body.product_id);
        const prod = PRODUCTS.find((x) => x.id === pid);
        if (!prod) fail(404, '商品不存在');
        let conv = allConvs.find((c) => c.user_id === u.id && c.product_id === pid);
        if (!conv) {
          const id = allConvs.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
          conv = {
            id,
            user_id: u.id,
            product_id: prod.id,
            product_name: prod.name,
            product_image: prod.image,
            owner_name: 'Rentupia 演示租主',
            created_at: new Date().toISOString(),
            messages: [{
              id: 1,
              sender: 'owner',
              body: `您好！关于「${prod.name}」的档期、押金和配送，当前为纯浏览器演示对话，欢迎随时测试。`,
              created_at: new Date().toISOString(),
            }],
          };
          allConvs.unshift(conv);
          writeJSON(KEY_CONVS, allConvs);
        }
        return { id: conv.id };
      }

      const msgMatch = p.match(/^\/api\/conversations\/(\d+)\/messages$/);
      if (msgMatch) {
        const id = Number(msgMatch[1]);
        const conv = allConvs.find((c) => c.id === id && c.user_id === u.id);
        if (!conv) fail(404, '会话不存在');
        if (m === 'GET') {
          return {
            conversation: {
              id: conv.id,
              product_id: conv.product_id,
              product_name: conv.product_name,
              product_image: conv.product_image,
              owner_name: conv.owner_name,
            },
            items: conv.messages,
          };
        }
        if (m === 'POST') {
          const text = String((body && body.body) || '').trim();
          if (!text) fail(400, '消息不能为空');
          const nextId = conv.messages.length + 1;
          conv.messages.push({ id: nextId, sender: 'user', body: text, created_at: new Date().toISOString() });
          conv.messages.push({
            id: nextId + 1,
            sender: 'owner',
            body: '已收到你的留言（纯浏览器演示自动回复，正式版上线后由真实租主回复）。',
            created_at: new Date().toISOString(),
          });
          writeJSON(KEY_CONVS, allConvs);
          return { items: conv.messages };
        }
      }
    }

    fail(404, '纯浏览器演示版暂不支持该接口：' + p);
  };
})();
