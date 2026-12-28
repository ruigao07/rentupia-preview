// Rentupia 共享前端逻辑：API / 购物车 / 导航 / 下拉面板 / 聊天侧栏 / 客服弹窗
(function () {
  'use strict';

  // ---------- 工具 ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const fmt = (n) => '¥' + Number(n || 0).toLocaleString('zh-CN');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const daysBetween = (start, end) =>
    Math.max(0, Math.round((new Date(end) - new Date(start)) / 86400000));
  const todayStr = (offset = 0) => {
    const d = new Date(Date.now() + offset * 86400000);
    return d.toISOString().slice(0, 10);
  };

  // ---------- 运行时配置 ----------
  const CONFIG = window.RT_CONFIG || {};
  // API 根地址：默认同源；跨域部署时由 config.js 指定
  const API_BASE = String(CONFIG.apiBase || '').replace(/\/+$/, '');
  const SITE_URL = String(CONFIG.siteUrl || '').replace(/\/+$/, '');
  const absUrl = (path) => (SITE_URL ? SITE_URL + path : location.origin + path);

  // ---------- API ----------
  const token = () => localStorage.getItem('rt_token');
  const user = () => JSON.parse(localStorage.getItem('rt_user') || 'null');

  async function api(path, { method = 'GET', body } = {}) {
    if (CONFIG.mockApi && typeof window.RT_MOCK_API === 'function') {
      return await window.RT_MOCK_API(path, { method, body });
    }
    let res;
    try {
      res = await fetch(API_BASE + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token() ? { Authorization: 'Bearer ' + token() } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      const err = new Error('网络连接失败，请检查网络后重试');
      err.status = 0;
      throw err;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `请求失败（${res.status}）`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function saveAuth(tokenStr, userObj) {
    localStorage.setItem('rt_token', tokenStr);
    localStorage.setItem('rt_user', JSON.stringify(userObj));
  }
  function clearAuth() {
    localStorage.removeItem('rt_token');
    localStorage.removeItem('rt_user');
  }
  // 令牌过期：本地先判断，避免进入需要登录的页面后再被接口拒绝
  function tokenExpired() {
    const t = token();
    if (!t) return true;
    try {
      const b64 = t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
      return !payload.exp || Date.now() > payload.exp;
    } catch {
      return true;
    }
  }
  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* 网络异常也清理本地登录态 */ }
    clearAuth();
    location.href = 'login.html';
  }
  function requireAuth() {
    if (tokenExpired()) {
      clearAuth();
      location.href = 'login.html?next=' + encodeURIComponent((location.pathname.split('/').pop() || 'index.html') + location.search);
      return false;
    }
    return true;
  }
  // 当前是否有有效的登录态（刷新、重开浏览器后依然有效）
  function hasSession() {
    return !tokenExpired();
  }

  // ---------- 购物车（localStorage） ----------
  const CART_KEY = 'rt_cart';
  const cart = {
    all: () => JSON.parse(localStorage.getItem(CART_KEY) || '[]'),
    save: (items) => {
      localStorage.setItem(CART_KEY, JSON.stringify(items));
      updateBadge();
    },
    add(item) {
      const items = cart.all();
      const hit = items.find(
        (i) => i.product_id === item.product_id && i.start === item.start && i.end === item.end
      );
      if (!hit) items.push(item);
      cart.save(items);
    },
    remove(product_id, start, end) {
      cart.save(
        cart.all().filter(
          (i) => !(i.product_id === product_id && i.start === start && i.end === end)
        )
      );
    },
    clear() {
      cart.save([]);
    },
    count: () => cart.all().length,
  };

  function updateBadge() {
    const badge = $('#cartBadge');
    if (!badge) return;
    const n = cart.count();
    badge.textContent = n;
    badge.style.display = n ? 'inline-flex' : 'none';
  }

  // ---------- Toast ----------
  let toastTimer;
  function toast(msg, type = 'ok') {
    let el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.className = 'toast show ' + type;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // ---------- 导航 / 页脚注入 ----------
  // 全站统一顶部导航：左品牌 + 右四个图标（首页 / 消息 / 账户 / 客服）
  function renderNav(active) {
    const host = $('#nav');
    if (!host) return;
    host.innerHTML = `
      <nav class="nav">
        <div class="nav-inner">
          <a class="brand" href="index.html">
            <span class="brand-word"><span class="rent">RENT</span>UPIA</span><span class="cn">万物皆可租</span>
          </a>
          <div class="nav-links">
            <a class="nav-icon ${active === 'home' ? 'active' : ''}" href="index.html" aria-label="首页" title="首页">
              <svg width="15" height="15" viewBox="0 0 576 512" aria-hidden="true"><path d="M575.8 255.5c0 18-15 32.1-32 32.1h-32l.7 160.2c0 2.7-.2 5.4-.5 8.1V472c0 22.1-17.9 40-40 40H456c-1.1 0-2.2 0-3.3-.1c-1.4 .1-2.8 .1-4.2 .1H416 392c-22.1 0-40-17.9-40-40V448 384c0-17.7-14.3-32-32-32H256c-17.7 0-32 14.3-32 32v64 24c0 22.1-17.9 40-40 40H160 128.1c-1.5 0-3-.1-4.5-.2c-1.2 .1-2.4 .2-3.6 .2H104c-22.1 0-40-17.9-40-40V360c0-.9 0-1.9 .1-2.8V287.6H32c-18 0-32-14-32-32.1c0-9 3-17 10-24L266.4 8c7-7 15-8 22-8s15 2 21 7L564.8 231.5c8 7 12 15 11 24z"/></svg>
            </a>
            <button type="button" class="nav-icon ${active === 'chat' || active === 'messages' ? 'active' : ''}" id="navChat" aria-label="消息" title="消息">
              <svg width="15" height="15" viewBox="0 0 512 512" aria-hidden="true"><path d="M256 448c141.4 0 256-93.1 256-208S397.4 32 256 32S0 125.1 0 240c0 45.1 17.7 86.8 47.7 120.9c-1.9 24.5-11.4 46.3-21.4 62.9c-5.5 9.2-11.1 16.6-15.2 21.6c-2.1 2.5-3.7 4.4-4.9 5.7c-.6 .6-1 1.1-1.3 1.4l-.3 .3 0 0 0 0 0 0 0 0c-4.6 4.6-5.9 11.4-3.4 17.4c2.5 6 8.3 9.9 14.8 9.9c28.7 0 57.6-8.9 81.6-19.3c22.9-10 42.4-21.9 54.3-30.6c31.8 11.5 67 17.9 104.1 17.9zM128 208a32 32 0 1 1 0 64 32 32 0 1 1 0-64zm128 0a32 32 0 1 1 0 64 32 32 0 1 1 0-64zm96 32a32 32 0 1 1 64 0 32 32 0 1 1 -64 0z"/></svg>
            </button>
            <button type="button" class="nav-icon ${active === 'orders' ? 'active' : ''}" id="navUser" aria-label="我的账户" title="我的账户">
              <svg width="13" height="13" viewBox="0 0 448 512" aria-hidden="true"><path d="M224 256A128 128 0 1 0 224 0a128 128 0 1 0 0 256zm-45.7 48C79.8 304 0 383.8 0 482.3C0 498.7 13.3 512 29.7 512H418.3c16.4 0 29.7-13.3 29.7-29.7C448 383.8 368.2 304 269.7 304H178.3z"/></svg>
            </button>
            <button type="button" class="nav-icon" id="navHelp" aria-label="客服" title="客服">
              <svg width="15" height="15" viewBox="0 0 512 512" aria-hidden="true"><path d="M256 512A256 256 0 1 0 256 0a256 256 0 1 0 0 512zM169.8 165.3c7.9-22.3 29.1-37.3 52.8-37.3h58.3c34.9 0 63.1 28.3 63.1 63.1c0 22.6-12.1 43.5-31.7 54.8L280 264.4c-.2 13-10.9 23.6-24 23.6c-13.3 0-24-10.7-24-24V250.5c0-8.6 4.6-16.5 12.1-20.8l44.3-25.4c4.7-2.7 7.6-7.7 7.6-13.1c0-8.4-6.8-15.1-15.1-15.1H222.6c-3.4 0-6.4 2.1-7.5 5.3l-.4 1.2c-4.4 12.5-18.2 19-30.6 14.6s-19-18.2-14.6-30.6l.4-1.2zM224 352a32 32 0 1 1 64 0 32 32 0 1 1 -64 0z"/></svg>
            </button>
          </div>
        </div>
      </nav>`;
    const navChat = $('#navChat');
    if (navChat) navChat.addEventListener('click', (e) => { e.preventDefault(); openChat(); });
    const navHelp = $('#navHelp');
    if (navHelp) navHelp.addEventListener('click', (e) => { e.preventDefault(); openHelp(); });
    const navUser = $('#navUser');
    if (navUser) {
      navUser.addEventListener('click', (e) => {
        e.preventDefault();
        location.href = hasSession()
          ? 'orders.html'
          : 'login.html?next=' + encodeURIComponent('orders.html');
      });
    }
    updateBadge();
  }

  // ============================================================
  // 一、分类下拉面板：悬停即展开，展开后常驻不消失
  // ============================================================
  const DEPT_CATS = [
    { key: 'Vehicle', cn: '出行载具', desc: '汽车 · 踏板车 · 房车' },
    { key: 'Luxury', cn: '奢侈品', desc: '画册 · 摄影集 · 限量读本' },
    { key: 'Cloths', cn: '服装首饰', desc: '礼服 · 正装 · 手包' },
    { key: 'Devices', cn: '数码设备', desc: '相机 · 无人机 · 云台' },
    { key: 'House', cn: '功能场地', desc: '摄影棚 · 露台 · 派对空间' },
    { key: 'Data', cn: '问卷数据', desc: '5G 热点 · 漫游卡' },
  ];

  // 分类值（接口/链接仍是英文）→ 首页使用的中文名
  const CAT_CN = {
    Vehicle: '出行载具', Luxury: '奢侈品', Cloths: '服装首饰',
    Devices: '数码设备', House: '功能场地', Data: '问卷数据',
    Sports: '运动', Instruments: '乐器', Outdoor: '户外', Tools: '工具',
  };
  const catCn = (c) => CAT_CN[c] || c;

  const DEPT_W = 1080;
  const DEPT_H = 700;

  let deptAnchor = null;
  let deptItems = null;
  let activeDeptKey = null;
  let deptHideTimer = null;

  // 面板覆盖在触发图标之上，并按视口裁剪宽高
  function layoutDept() {
    const panel = $('#deptPanel .dept-panel');
    if (!panel) return;
    const btn = deptAnchor || $('#pd') || $('#deptTrigger');
    const r = btn ? btn.getBoundingClientRect() : { left: 12, top: 120 };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(DEPT_W, vw - 24);
    const left = clamp(r.left, 8, Math.max(8, vw - w - 8));
    const top = clamp(r.top, 8, Math.max(8, vh - 240));
    const h = Math.min(DEPT_H, vh - top - 12);
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.style.width = w + 'px';
    panel.style.height = h + 'px';
  }

  function mountDeptPanel() {
    if ($('#deptPanel')) return;
    const wrap = document.createElement('div');
    wrap.id = 'deptPanel';
    wrap.className = 'dept-wrap';
    wrap.hidden = true;
    wrap.innerHTML = `
      <div class="dept-panel" role="dialog" aria-label="分类导航">
        <div class="dept-head">
          <span class="dept-title">按分类选购</span>
          <button type="button" class="dept-close" aria-label="关闭分类面板">✕</button>
        </div>
        <div class="dept-body">
          <nav class="dept-list" id="deptList" aria-label="商品分类"></nav>
          <div class="dept-content" id="deptContent"></div>
        </div>
      </div>`;
    document.body.appendChild(wrap);

    $('.dept-close', wrap).addEventListener('click', closeDept);
    $('#deptList', wrap).addEventListener('mouseover', (e) => {
      const b = e.target.closest('[data-cat]');
      if (b) showDeptCategory(b.dataset.cat);
    });
    $('#deptList', wrap).addEventListener('focusin', (e) => {
      const b = e.target.closest('[data-cat]');
      if (b) showDeptCategory(b.dataset.cat);
    });
    $('#deptList', wrap).addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]');
      if (b) showDeptCategory(b.dataset.cat);
    });

    renderDeptCats();
  }

  function renderDeptCats() {
    const list = $('#deptList');
    if (!list || list.children.length) return;
    list.innerHTML = DEPT_CATS.map(
      (c) => `<button type="button" class="dept-cat" data-cat="${c.key}">
          <b>${c.cn}</b><i>${c.key}</i>
        </button>`
    ).join('');
  }

  const DEPT_CACHE_KEY = 'rt_dept_products_v1';
  function loadDeptItems() {
    if (deptItems) return Promise.resolve(deptItems);
    try {
      const cached = JSON.parse(sessionStorage.getItem(DEPT_CACHE_KEY) || 'null');
      if (cached && cached.items && Date.now() - cached.at < 5 * 60_000) {
        deptItems = cached.items;
        return Promise.resolve(deptItems);
      }
    } catch { /* 忽略缓存异常 */ }
    return api('/api/products?page_size=100').then(({ items }) => {
      deptItems = items;
      try {
        sessionStorage.setItem(DEPT_CACHE_KEY, JSON.stringify({ at: Date.now(), items }));
      } catch { /* 存储已满时忽略 */ }
      return items;
    });
  }

  function showDeptCategory(key) {
    if (key === activeDeptKey) return; // 同一分类不重复渲染，避免悬停时反复重排
    activeDeptKey = key;
    const root = $('#deptPanel');
    $$('.dept-cat', root).forEach((b) => b.classList.toggle('active', b.dataset.cat === key));
    const meta = DEPT_CATS.find((c) => c.key === key) || { cn: key, desc: '' };
    const list = (deptItems || []).filter((p) => p.category === key).slice(0, 8);
    $('#deptContent').innerHTML = `
      <div class="dept-content-head">
        <h3>${esc(meta.cn)} · ${esc(key)}</h3>
        <p>${esc(meta.desc)}</p>
        <a class="dept-more" href="search.html?category=${encodeURIComponent(key)}">查看全部 →</a>
      </div>
      <div class="dept-items">
        ${list.map((p) => `
          <a class="dept-item" href="product.html?id=${p.id}">
            <img src="${esc(p.image)}" srcset="${esc(imgSrcset(p.image))}" sizes="80px" alt="${esc(p.name)}" loading="lazy" decoding="async">
            <span class="nm">${esc(p.name)}</span>
            <span class="pr">${fmt(p.daily_price)}<small> /天</small></span>
          </a>`).join('')}
      </div>`;
  }

  function setDeptExpanded(v) {
    ['pd', 'deptTrigger'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.setAttribute('aria-expanded', v ? 'true' : 'false');
    });
  }

  function openDept(anchor) {
    if (anchor) deptAnchor = anchor;
    if (!deptAnchor) deptAnchor = $('#pd') || $('#deptTrigger');
    mountDeptPanel();
    const wrap = $('#deptPanel');
    if (!wrap) return;
    clearTimeout(deptHideTimer);
    if (!wrap.hidden) { layoutDept(); setDeptExpanded(true); return; }
    wrap.hidden = false;
    layoutDept();
    requestAnimationFrame(() => wrap.classList.add('open'));
    setDeptExpanded(true);
    loadDeptItems()
      .then(() => {
        if (!$('.dept-cat.active')) showDeptCategory(DEPT_CATS[0].key);
      })
      .catch((e) => toast(e.message, 'err'));
  }

  function closeDept() {
    const wrap = $('#deptPanel');
    if (!wrap || wrap.hidden) return;
    wrap.classList.remove('open');
    clearTimeout(deptHideTimer);
    deptHideTimer = setTimeout(() => { wrap.hidden = true; }, 160);
    setDeptExpanded(false);
  }

  // 悬停只负责“打开”；离开不会关闭，必须显式关闭（✕ / 外部点击 / Esc）
  function bindDeptHover(el) {
    if (!el) return;
    el.addEventListener('mouseenter', () => openDept(el));
    el.addEventListener('focus', () => openDept(el));
  }

  // ============================================================
  // 二、消息侧边栏：左列表 + 右聊天，双栏同时可见
  // ============================================================
  let chatBooted = false;
  let chatHideTimer = null;
  let chatConvId = null;
  let chatConvs = [];
  let csEmptyHTML = '';

  function mountChat() {
    if (chatBooted) return;
    chatBooted = true;
    const wrap = document.createElement('div');
    wrap.id = 'chatSide';
    wrap.className = 'chat-side';
    wrap.hidden = true;
    wrap.innerHTML = `
      <div class="chat-mask"></div>
      <aside class="chat-panel" role="dialog" aria-label="我的消息">
        <header class="cs-head">
          <div>
            <b>消息</b>
            <span>与租主对话</span>
          </div>
          <button type="button" class="cs-close" aria-label="关闭消息面板">✕</button>
        </header>
        <div class="cs-body">
          <div class="cs-list" id="csList">
            <div class="cs-list-empty" id="csListEmpty">还没有对话</div>
          </div>
          <div class="cs-main">
            <div class="cs-empty" id="csEmpty">
              <p>选择一个对话开始</p>
              <span>或在商品页点「联系租主」发起新对话</span>
            </div>
            <div class="cs-thread" id="csThread" hidden>
              <div class="cs-thread-head">
                <img id="csAvatar" alt="" width="38" height="38">
                <div class="cs-thread-meta">
                  <b id="csOwner"></b>
                  <a id="csProduct" href="#"></a>
                </div>
              </div>
              <div class="chat-log" id="csLog"></div>
              <form class="chat-input" id="csForm">
                <input type="text" id="csInput" placeholder="输入消息，回车发送…" maxlength="500" autocomplete="off">
                <button type="submit" class="btn btn-primary">发送</button>
              </form>
            </div>
          </div>
        </div>
      </aside>`;
    document.body.appendChild(wrap);

    csEmptyHTML = $('#csEmpty', wrap).innerHTML;
    $('.chat-mask', wrap).addEventListener('click', closeChat);
    $('.cs-close', wrap).addEventListener('click', closeChat);

    $('#csList', wrap).addEventListener('click', (e) => {
      if (e.target.closest('[data-chat-retry]')) {
        openChat();
        return;
      }
      const b = e.target.closest('.msg-conv');
      if (b) openChatConv(Number(b.dataset.id));
    });
    $('#csLog', wrap).addEventListener('click', (e) => {
      if (e.target.closest('[data-chat-retry]') && chatConvId) openChatConv(chatConvId);
    });
    $('#csForm', wrap).addEventListener('submit', sendChatMsg);
  }

  function openChat(convId) {
    closeDept();
    closeHelp();
    mountChat();
    const wrap = $('#chatSide');
    if (!wrap) return;
    clearTimeout(chatHideTimer);
    wrap.hidden = false;
    requestAnimationFrame(() => wrap.classList.add('open'));
    // 未登录也先打开面板，只在面板内提示登录，不再整页跳登录
    if (!token()) { showChatGuest(); return; }
    loadChatList()
      .then(() => {
        if (convId) openChatConv(Number(convId));
      })
      .catch((e) => {
        if (e.status === 401) { showChatGuest(); return; }
        if (e.status === 404 && convId) toast('该对话不存在或已删除', 'err');
        showChatError(e.message);
      });
  }

  function showChatGuest() {
    const list = $('#csList');
    if (list) list.innerHTML = '<div class="cs-list-empty">登录后查看会话</div>';
    const box = $('#csEmpty');
    if (box) {
      box.hidden = false;
      box.innerHTML = `<p>登录后可查看与租主的对话</p>
        <span>登录后即可联系租主、查看聊天记录</span>
        <a class="btn btn-primary btn-sm" href="${chatLoginHref()}">去登录</a>`;
    }
    const thread = $('#csThread');
    if (thread) thread.hidden = true;
  }

  function chatLoginHref() {
    const page = location.pathname.split('/').pop() || 'index.html';
    const next = page === 'login.html' ? 'index.html' : (page + location.search);
    return 'login.html?next=' + encodeURIComponent(next);
  }

  function restoreChatIntro() {
    const box = $('#csEmpty');
    if (box && csEmptyHTML) { box.innerHTML = csEmptyHTML; box.hidden = false; }
  }

  function closeChat() {
    const wrap = $('#chatSide');
    if (!wrap || wrap.hidden) return;
    wrap.classList.remove('open');
    clearTimeout(chatHideTimer);
    chatHideTimer = setTimeout(() => { wrap.hidden = true; }, 240);
  }

  function timeOf(s) {
    const m = String(s || '').match(/\d{1,2}:\d{2}/);
    return m ? m[0] : '';
  }

  async function loadChatList() {
    const host = $('#csList');
    if (host && !chatConvs.length) host.innerHTML = '<div class="cs-list-empty">正在加载会话…</div>';
    const { items } = await api('/api/conversations');
    chatConvs = items || [];
    if (!host) return;
    restoreChatIntro();
    const emptyEl = $('#csListEmpty');
    if (!chatConvs.length) {
      host.innerHTML = '<div class="cs-list-empty">还没有对话</div>';
      const box = $('#csEmpty');
      if (box) {
        box.hidden = false;
        box.innerHTML = `<p>还没有和租主聊过</p>
          <span>在商品页点「联系租主」即可发起对话</span>
          <a class="btn btn-primary btn-sm" href="search.html">去逛商品</a>`;
      }
      return;
    }
    if (emptyEl) emptyEl.remove();
    host.innerHTML = chatConvs.map((c) => `
      <button type="button" class="msg-conv ${c.id === chatConvId ? 'active' : ''}" data-id="${c.id}">
        <img src="${esc(c.product_image)}" alt="${esc(c.product_name)}" loading="lazy" decoding="async">
        <div class="meta">
          <b>${esc(c.owner_name)}</b>
          <span class="pn">${esc(c.product_name)}</span>
          <span class="last">${c.last ? (c.last.sender === 'user' ? '我: ' : '') + esc(c.last.body) : '开始对话'}</span>
        </div>
        ${c.unread ? `<span class="unread-dot">${c.unread}</span>` : ''}
      </button>`).join('');
  }

  function showChatError(msg) {
    const host = $('#csList');
    if (host) {
      host.innerHTML = `<div class="cs-list-empty">加载失败：${esc(msg)}
        <button type="button" class="btn btn-sm" data-chat-retry style="margin-top:10px">重新加载</button>
      </div>`;
    }
    const thread = $('#csThread');
    if (thread) thread.hidden = true;
  }

  function appendChatMsg(m) {
    const log = $('#csLog');
    if (!log) return;
    const el = document.createElement('div');
    el.className = 'chat-msg ' + (m.sender === 'user' ? 'me' : 'them');
    el.innerHTML = `${esc(m.body)}<time>${timeOf(m.created_at)}</time>`;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
  }

  async function openChatConv(id) {
    chatConvId = id;
    $$('#csList .msg-conv').forEach((b) => b.classList.toggle('active', Number(b.dataset.id) === id));
    const conv = chatConvs.find((c) => c.id === id);
    $('#csAvatar').src = conv ? conv.product_image : '';
    $('#csOwner').textContent = conv ? conv.owner_name : '';
    $('#csProduct').textContent = conv ? conv.product_name : '';
    if (conv) $('#csProduct').href = 'product.html?id=' + conv.product_id;
    $('#csEmpty').hidden = true;
    $('#csThread').hidden = false;
    $('#csLog').innerHTML = '<div class="state-box"><span class="spinner"></span></div>';
    try {
      const d = await api(`/api/conversations/${id}/messages`);
      $('#csLog').innerHTML = '';
      (d.items || []).forEach(appendChatMsg);
      const inp = $('#csInput');
      if (inp) inp.focus();
      loadChatList().catch(() => {});
    } catch (e) {
      $('#csLog').innerHTML = `<div class="state-box"><span class="glyph">◆</span><p>${esc(e.message)}</p>
        <button type="button" class="btn btn-sm" data-chat-retry>重新加载对话</button></div>`;
    }
  }

  async function sendChatMsg(e) {
    e.preventDefault();
    const input = $('#csInput');
    const text = input.value.trim();
    if (!text || !chatConvId) return;
    const btn = $('#csForm button[type="submit"]');
    input.disabled = true;
    if (btn) { btn.disabled = true; btn.textContent = '发送中…'; }
    try {
      const { items } = await api(`/api/conversations/${chatConvId}/messages`, {
        method: 'POST', body: { body: text },
      });
      input.value = '';
      items.forEach(appendChatMsg);
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      input.disabled = false;
      if (btn) { btn.disabled = false; btn.textContent = '发送'; }
      input.focus();
    }
  }

  // ============================================================
  // 三、客服弹窗：搜索框 + 常见疑问
  // ============================================================
  const FAQ = [
    { q: '押金什么时候退？', a: '归还并验收通过后 3 个工作日内，押金按原支付渠道退回。' },
    { q: '租金怎么计算？', a: '按天计费，不足一天按一天计；租期 7 天以上 9 折，14 天以上 85 折。' },
    { q: '可以延长租期吗？', a: '在订单页提交「续租」，该商品档期空闲即可顺延，押金不变。' },
    { q: '商品损坏怎么赔？', a: '正常磨损不扣押金；人为损坏按维修成本从押金扣除，并提供维修明细。' },
    { q: '支持配送吗？运费多少？', a: '市区内满 100 元免运费，18:00 前下单次日送达，也支持到店自取。' },
    { q: '怎么取消订单？', a: '取货前可在「我的订单」取消，押金全额退回，不收取手续费。' },
    { q: '需要实名认证吗？', a: '租用高价值商品需上传身份证完成实名核验，信息仅用于风控。' },
    { q: '发票怎么开？', a: '订单完成后在订单页提交开票申请，电子发票 1 个工作日内发送至邮箱。' },
  ];

  let helpBooted = false;
  let helpHideTimer = null;

  function mountHelp() {
    if (helpBooted) return;
    helpBooted = true;
    const wrap = document.createElement('div');
    wrap.id = 'helpModal';
    wrap.className = 'help-modal';
    wrap.hidden = true;
    wrap.innerHTML = `
      <div class="help-mask"></div>
      <div class="help-window" role="dialog" aria-modal="true" aria-label="联系客服">
        <header class="help-head">
          <div><b>联系客服</b></div>
          <button type="button" class="cs-close" aria-label="关闭客服窗口">✕</button>
        </header>
        <div class="help-search">
          <input type="search" id="helpQ" placeholder="搜索问题：押金 / 配送 / 损坏 …" autocomplete="off">
        </div>
        <div class="help-list" id="helpList"></div>
        <footer class="help-foot">
          <span>没找到答案？</span>
          <button type="button" class="btn btn-sm help-fb-open">留言反馈</button>
        </footer>
        <div class="help-fb" id="helpFb" hidden>
          <textarea id="helpFbText" rows="3" maxlength="300" placeholder="写下你的问题或建议，我们会尽快回复…"></textarea>
          <div class="help-fb-row">
            <span id="helpFbCount">0 / 300</span>
            <button type="button" class="btn btn-primary btn-sm help-fb-send">提交反馈</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(wrap);

    $('.help-mask', wrap).addEventListener('click', closeHelp);
    $('.cs-close', wrap).addEventListener('click', closeHelp);
    $('#helpQ', wrap).addEventListener('input', (e) => renderFaq(e.target.value));
    $('#helpList', wrap).addEventListener('click', (e) => {
      const b = e.target.closest('.help-item');
      if (!b) return;
      const ans = b.nextElementSibling;
      if (!ans) return;
      const on = ans.classList.toggle('show');
      b.setAttribute('aria-expanded', on ? 'true' : 'false');
    });

    // 留言反馈：展开输入区 → 提交到本地缓存
    const fb = $('#helpFb', wrap);
    const fbText = $('#helpFbText', wrap);
    $('.help-fb-open', wrap).addEventListener('click', () => {
      fb.hidden = !fb.hidden;
      if (!fb.hidden) fbText.focus();
    });
    fbText.addEventListener('input', () => {
      $('#helpFbCount', wrap).textContent = fbText.value.length + ' / 300';
    });
    $('.help-fb-send', wrap).addEventListener('click', () => {
      const text = fbText.value.trim();
      if (!text) { toast('请先写下你的问题或建议', 'err'); return; }
      try {
        const list = JSON.parse(localStorage.getItem('rt_feedback') || '[]');
        list.unshift({ text, at: new Date().toISOString() });
        localStorage.setItem('rt_feedback', JSON.stringify(list.slice(0, 50)));
      } catch { /* 忽略存储异常 */ }
      fbText.value = '';
      $('#helpFbCount', wrap).textContent = '0 / 300';
      fb.hidden = true;
      toast('反馈已提交，我们会尽快处理');
      closeHelp();
    });
  }

  function renderFaq(kw) {
    const host = $('#helpList');
    if (!host) return;
    const q = String(kw || '').trim().toLowerCase();
    let list = FAQ.filter((f) => !q || f.q.toLowerCase().includes(q));
    if (q && !list.length) list = FAQ.filter((f) => f.a.toLowerCase().includes(q));
    if (!list.length) {
      host.innerHTML = `<div class="help-none">
        <p>没有匹配的问题</p>
        <span>换个关键词，或点下方「留言反馈」</span>
      </div>`;
      return;
    }
    host.innerHTML = list.map((f) => `
      <button type="button" class="help-item" aria-expanded="false">
        <span class="q">${esc(f.q)}</span><span class="arrow">›</span>
      </button>
      <div class="help-answer">${esc(f.a)}</div>`).join('');
  }

  function openHelp(anchor) {
    closeDept();
    closeChat();
    mountHelp();
    const wrap = $('#helpModal');
    if (!wrap) return;
    clearTimeout(helpHideTimer);
    wrap.hidden = false;
    requestAnimationFrame(() => wrap.classList.add('open'));
    const q = $('#helpQ');
    if (q) { q.value = ''; renderFaq(''); setTimeout(() => q.focus(), 260); }
  }

  function closeHelp() {
    const wrap = $('#helpModal');
    if (!wrap || wrap.hidden) return;
    wrap.classList.remove('open');
    clearTimeout(helpHideTimer);
    helpHideTimer = setTimeout(() => { wrap.hidden = true; }, 200);
  }

  // ---------- 全局：外部点击 / Esc / 缩放 ----------
  document.addEventListener('mousedown', (e) => {
    const wrap = $('#deptPanel');
    if (!wrap || wrap.hidden) return;
    if (e.target.closest('#deptPanel')) return;
    if (e.target.closest('#pd') || e.target.closest('#deptTrigger')) return;
    closeDept();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeDept();
    closeChat();
    closeHelp();
  });

  window.addEventListener('resize', () => {
    const wrap = $('#deptPanel');
    if (wrap && !wrap.hidden) layoutDept();
  });

  // ---------- 预热：页面空闲时预建下拉面板与数据 ----------
  function warm() {
    const run = () => {
      mountDeptPanel();
      loadDeptItems().catch(() => {});
    };
    if ('requestIdleCallback' in window) {
      requestIdleCallback(run, { timeout: 2000 });
    } else {
      setTimeout(run, 250);
    }
  }

  function renderFooter() {
    const host = $('#footer');
    if (!host) return;
    host.innerHTML = `
      <footer class="footer">
        <div class="container">
          <div class="footer-grid">
            <div>
              <a class="brand" href="index.html"><span class="brand-word"><span class="rent">RENT</span>UPIA</span></a>
              <p class="brand-sub">拥有，不必占有。</p>
            </div>
            <div>
              <h4>租主与伙伴</h4>
              <a href="owner.html">成为租主</a>
              <a href="submit.html">提交好物</a>
              <a href="creator.html">创作者计划</a>
              <a href="partner.html">品牌合作</a>
            </div>
            <div>
              <h4>关于</h4>
              <a href="about.html">关于 Rentupia</a>
              <a href="terms.html">租赁规则</a>
              <a href="privacy.html">隐私政策</a>
              <a href="contact.html">联系我们</a>
            </div>
            <div>
              <h4>分类</h4>
              <a href="search.html">全部租赁</a>
              <a href="search.html?category=Vehicle">Vehicle</a>
              <a href="search.html?category=Luxury">Luxury</a>
              <a href="search.html?category=Cloths">Cloths</a>
              <a href="search.html?category=Devices">Devices</a>
              <a href="search.html?category=House">House</a>
              <a href="search.html?category=Data">Data</a>
              <a href="search.html?category=Sports">Sports</a>
              <a href="search.html?category=Instruments">Instruments</a>
              <a href="search.html?category=Outdoor">Outdoor</a>
              <a href="search.html?category=Tools">Tools</a>
              <a href="search.html?sort=newest">最新上架</a>
            </div>
          </div>
          <div class="footer-bottom">
            <span>© 2026 RENTUPIA · 万物皆可租</span>
            <span class="serif-i">Own less. Experience more.</span>
          </div>
        </div>
      </footer>`;
  }

  // ---------- 滚动显现 ----------
  function observeReveals() {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && e.target.classList.add('is-visible')),
      { threshold: 0.12 }
    );
    $$('[data-animate]').forEach((el) => io.observe(el));
  }

  // 本地商品图有 640 / 1280 两档响应式变体
  function imgSrcset(src) {
    if (!/^(?:\.?\/)?images\/[^/]+\.jpg$/.test(String(src || ''))) return '';
    const base = String(src).replace(/\.jpg$/, '');
    return `${base}-640.jpg 640w, ${base}-1280.jpg 1280w, ${src} 1920w`;
  }

  // ---------- 商品卡 ----------
  function productCard(p, idx = 0) {
    return `
      <a class="product-card" href="product.html?id=${Number(p.id)}" data-animate="${(idx % 4) + 1}">
        <div class="thumb"><img src="${esc(p.image)}" srcset="${esc(imgSrcset(p.image))}" sizes="(max-width: 700px) 50vw, 25vw" alt="${esc(p.name)}" loading="lazy" decoding="async"></div>
        <div class="body">
          <div class="cat">${esc(catCn(p.category))}</div>
          <div class="name">${esc(p.name)}</div>
          <div class="meta">
            <span class="price">${fmt(p.daily_price)}<small> /天</small></span>
            <span class="rating">★ ${p.rating} · ${p.rentals} 次租赁</span>
          </div>
        </div>
      </a>`;
  }

  // ---------- 导出 ----------
  window.RT = {
    $, $$, esc, imgSrcset, fmt, daysBetween, todayStr,
    config: CONFIG, absUrl,
    api, token, user, saveAuth, clearAuth, logout, requireAuth, hasSession,
    cart, toast, renderNav, renderFooter, observeReveals, productCard,
    catCn,
    openDept, closeDept, bindDeptHover,
    openChat, closeChat, openHelp, closeHelp,
  };

  if (document.readyState === 'complete') warm();
  else window.addEventListener('load', warm);
})();
