const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const screens = {};
const vm = { user: null, page: '', data: null, loading: 0, query: '', dashboardRange: 7, demo: null };
const esc = value => String(value ?? '').replace(/[&<>"']/g, match => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[match]);

const templates = new Map([...document.querySelectorAll('template[id^="tpl-"]')].map(node => [node.id.slice(4), node]));

function renderTemplate(id, values = {}) {
  // Text and attribute values are escaped. Slot comments accept rendered HTML.
  return templates.get(id).innerHTML.trim().replace(/<!-- slot:([\w-]+) -->|([\w-]+)="\{\{([\w-]+)\}\}"|\{\{([\w-]+)\}\}/g,
    (_, slot, attr, key, text) => {
      if (slot) return values[slot] ?? '';
      if (!attr) return esc(values[text]);
      const value = values[key];
      if (typeof value === 'boolean') return value ? attr : '';
      return value == null ? '' : attr + '="' + esc(value) + '"';
    });
}

function mountScreen(id, className) {
  app.className = className;
  app.replaceChildren(templates.get(id).content.cloneNode(true));
}

const icon = (name, size = 20) => renderTemplate('icon', { size, href: '#icon-' + (document.getElementById('icon-' + name) ? name : 'file') });
const nfmt = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 });
const vn = value => nfmt.format(Number(value) || 0);
const currency = value => vn(value) + ' ₫';
const parseDate = value => new Date(value.length === 10 ? value + 'T05:00:00Z' : value);
const dateFmt = value => value ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short' }).format(parseDate(value)) : '—';
const timeFmt = value => value ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }).format(parseDate(value)) : '—';
const localDay = (offset = 0) => new Date(Date.now() + 7 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
const vietnamDate = value => value.length === 10 ? value : new Date(Date.parse(value) + 7 * 3600000).toISOString().slice(0, 10);
const dueDays = value => Math.round((Date.parse(value.slice(0, 10)) - Date.parse(localDay())) / 86400000);
const methodName = { cash: 'Tiền mặt', qr: 'VietQR', card: 'Thẻ POS', wallet: 'Ví điện tử' };
const statusNames = { active: 'Hoạt động', inactive: 'Ngừng hoạt động', paid: 'Đã thanh toán', pending: 'Chờ duyệt',
  approved: 'Đã duyệt', rejected: 'Bị từ chối', cancelled: 'Đã hủy', done: 'Hoàn tất', sent: 'Đã gửi', partial: 'Nhập một phần', returned: 'Trả về',
  held: 'Đang treo', draft: 'Bản nháp', open: 'Đang mở', closed: 'Đã đóng', recount: 'Yêu cầu đếm lại',
  processing: 'Đang xử lý', exhausted: 'Chạm ngân sách', waiting: 'Chưa đồng bộ', picked: 'Đã lấy hàng', submitted: 'Đã trình duyệt',
  expired: 'Hết hạn', near: 'Cận hạn', offline: 'Chờ đồng bộ', used: 'Đã sử dụng', awaitingApproval: 'Chờ quản lý duyệt' };
const pill = (value, label = statusNames[value] || value) => renderTemplate('pill', { value, label });
const areaName = { storage: 'Kho lưu trữ', floor: 'Quầy trưng bày' };
const can = permission => vm.user?.permissions.includes(permission);
const lookup = (rows, key, prop = 'name') => rows?.find(row => row.id === key)?.[prop] || key || '—';
const initials = name => name.trim().split(/\s+/).slice(-2).map(word => word[0]?.toUpperCase()).join('');
const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const includes = (text, term) => fold(text).includes(fold(term));
const navigation = Object.fromEntries([...templates.get('workspace-screen').content.querySelectorAll('[data-nav]')].map(link => [
  link.dataset.nav, { key: link.dataset.nav, title: link.querySelector('span').textContent, icon: link.dataset.icon, desc: link.dataset.description }
]));

const pageLink = (key, label, graphic) => renderTemplate('page-link', {
  href: '#' + key, label: label || navigation[key].title, icon: graphic ? icon(graphic, 16) : ''
});
const rowButton = (label, action, row) => renderTemplate('row-button', { label, action, row });
const code = value => renderTemplate('code', { value: value || '—' });

async function api(path, input) {
  const response = await fetch('/api/' + path, input === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input)
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}
const action = (name, input) => api('action/' + name, input);

function toast(message, kind = 'success') {
  const area = document.querySelector('#toast');
  area.insertAdjacentHTML('beforeend', renderTemplate('toast-message', {
    kind, message, icon: icon(kind === 'success' ? 'check' : 'alert', 19)
  }));
  const item = area.lastElementChild;
  setTimeout(() => item.remove(), 5200);
}

function modal(title, content, { subtitle = '', footer = '', size = '', onSubmit, onOpen } = {}) {
  if (dialog.open) dialog.close();
  dialog.className = size;
  const body = renderTemplate('dialog-body', {
    content, closeLabel: onSubmit ? 'Hủy' : 'Đóng',
    footer: footer || (onSubmit ? submitLabel('Lưu thay đổi') : '')
  });
  dialog.innerHTML = renderTemplate('dialog-layout', {
    title, subtitle, hideSubtitle: !subtitle,
    body: renderTemplate(onSubmit ? 'dialog-form' : 'dialog-view', { body })
  });
  dialog.querySelectorAll('[data-close]').forEach(element => element.onclick = () => dialog.close());
  if (onSubmit) dialog.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type=submit]');
    const errorText = document.querySelector('#modal-error');
    submit.disabled = true;
    errorText.hidden = true;
    try { await onSubmit(Object.fromEntries(new FormData(form)), form); }
    catch (error) {
      errorText.textContent = error.message; errorText.hidden = false;
      // Đặc tả 2.3.2.12 bước 8 / sơ đồ 3.33: đơn, lệnh chi đã bị người khác thay đổi → tải lại danh sách mua hàng phía sau hộp thoại.
      if (error.status === 409 && ['po', 'proposals', 'finance'].includes(vm.page)) route({ preserve: true }).catch(() => {});
    }
    finally { submit.disabled = false; }
  };
  dialog.showModal();
  onOpen?.(dialog);
}

const option = (value, label, selected = false) => renderTemplate('select-option', { value, label, selected });

function field(label, name, {
  type = 'text', value = '', choices = [], required = true, min, max, step, placeholder = '', full = false, readonly = false
} = {}) {
  const width = full ? 'full' : '';
  if (type === 'checkbox') return renderTemplate('checkbox-field', { label, name, width, checked: Boolean(value) });

  const attributes = { name, required, readonly };
  let input;
  if (type === 'select') {
    input = renderTemplate('select-field', {
      ...attributes, options: choices.map(([key, text]) => option(key, text, String(key) === String(value))).join('')
    });
  } else if (type === 'textarea') {
    input = renderTemplate('textarea-field', { ...attributes, value, placeholder });
  } else {
    input = renderTemplate('input-field', {
      ...attributes, type, value, placeholder, min, max, step, autocomplete: type === 'password' ? 'new-password' : undefined
    });
  }
  return renderTemplate('field', { label, width, hideRequired: !required, input });
}
const fields = (...input) => renderTemplate('fields', { input: input.join('') });
const optionsOf = (rows, placeholder, format = row => row.name || row.id) =>
  [...(placeholder === undefined ? [] : [['', placeholder]]), ...(rows || []).map(row => [row.id, format(row)])];
const drop = (label, name, choices, value, required = true) => field(label, name, { type: 'select', choices, value, required });
const number = (label, name, value = 0, min = 0, step = 1) => field(label, name, { type: 'number', value, min, step });
const textArea = (label, name, value = '', required = true) => field(label, name, { type: 'textarea', value, required, full: true });
const dateField = (label, name, value = localDay()) => field(label, name, { type: 'date', value });
const stateField = (value = 'active') => drop('Trạng thái', 'status', [['active', 'Hoạt động'], ['inactive', 'Ngừng hoạt động']], value);
const submitLabel = label => renderTemplate('submit-button', { label });

function renderTable(headers, rows, { empty = 'Chưa có dữ liệu', compact = false } = {}) {
  if (!rows.length) return renderTemplate('empty-state', { icon: icon('box', 25), title: empty });
  return renderTemplate('table', {
    className: compact ? 'compact' : undefined,
    headers: headers.map(label => renderTemplate('table-heading', { label })).join(''),
    rows: rows.join('')
  });
}

function tableRow(cells, search, status) {
  return renderTemplate('table-row', {
    search, status, cells: cells.map(value => renderTemplate('table-cell', { value })).join('')
  });
}

const table = (headers, rows, options) => renderTable(headers, rows.map(cells => tableRow(cells)), options);
const block = (title, subtitle, body, controls = '') => renderTemplate('panel', { title, subtitle, body, controls, hideSubtitle: !subtitle });
const pageHead = (title, description, actions = '') => renderTemplate('page-heading', { title, description, actions });
const detailPairs = pairs => renderTemplate('detail-list', {
  pairs: pairs.map(([label, value]) => renderTemplate('detail-pair', { label, value: value ?? '—' })).join('')
});
const info = (message, style = '') => renderTemplate('notice', { style, message, icon: icon(style === 'warning' ? 'alert' : 'help', 19) });
const filterBar = (placeholder, options = '') => renderTemplate('list-filter', { placeholder, options });

function filterRows(query = '', status = '') {
  document.querySelectorAll('#content table tbody tr[data-search]').forEach(row => {
    row.hidden = !includes(row.dataset.search, query) || (status && row.dataset.status !== status);
  });
}

function dataTable(headers, rows, cells, { search = row => Object.values(row).join(' '), empty } = {}) {
  return renderTable(headers, rows.map((row, index) => tableRow(cells(row, index), search(row), row.status || '')), { empty });
}

function appShell() {
  mountScreen('workspace-screen', 'app-shell');
  const { name, roleName } = vm.user;
  app.querySelector('#sidebar-name').textContent = name;
  app.querySelector('#sidebar-role').textContent = roleName;
  app.querySelector('#workspace-date').textContent = dateFmt(localDay());
  app.querySelectorAll('.sidebar-avatar, .top-avatar').forEach(avatar => { avatar.textContent = initials(name); });
  app.querySelector('.top-avatar').title = roleName;
  app.querySelectorAll('[data-nav]').forEach(link => { if (!can(link.dataset.nav)) link.remove(); });
  app.querySelectorAll('.nav-group').forEach(group => { if (!group.querySelector('a')) group.remove(); });
  app.querySelector('.logout').onclick = logout;
  app.querySelector('#toggle-menu').onclick = () => setMenu(!app.classList.contains('menu-open'));
  app.querySelector('#scrim').onclick = () => setMenu(false);
  app.querySelector('#global-search').onclick = globalSearch;
  app.querySelector('#notifications').onclick = notifications;
  app.querySelectorAll('[data-nav]').forEach(link => link.onclick = () => setMenu(false));
}

function setMenu(open) {
  app.classList.toggle('menu-open', open);
  app.querySelector('#toggle-menu')?.setAttribute('aria-expanded', String(open));
}

async function logout() {
  try {
    await api('logout', {});
    sessionStorage.removeItem('greenmart-session');
    localStorage.removeItem('greenmart:' + vm.user.id + ':pos-snapshot');
    vm.user = null;
    vm.page = '';
    vm.data = null;
    history.replaceState(null, '', '/');
    loginScreen();
  } catch (error) { toast(error.message, 'error'); }
}

function loginScreen() {
  mountScreen('login-screen', 'login-shell');
  const form = app.querySelector('#login-form');
  const signIn = async () => {
    const submit = form.querySelector('[type=submit]');
    const errorNode = form.querySelector('#login-error');
    submit.disabled = true;
    submit.textContent = 'Đang đăng nhập…';
    errorNode.hidden = true;
    try {
      vm.user = await api('login', Object.fromEntries(new FormData(form)));
      sessionStorage.setItem('greenmart-session', JSON.stringify(vm.user));
      appShell();
      await route();
    } catch (error) {
      errorNode.textContent = error.message;
      errorNode.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Đăng nhập';
    }
  };
  form.onsubmit = event => { event.preventDefault(); void signIn(); };
  form.querySelector('.reveal').onclick = event => {
    const field = form.elements.password;
    field.type = field.type === 'password' ? 'text' : 'password';
    event.currentTarget.setAttribute('aria-label', field.type === 'text' ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  };
  const demoList = app.querySelector('#demo-list');
  const toggle = app.querySelector('#demo-toggle');
  const populate = expanded => {
    const visible = expanded ? vm.demo.accounts : vm.demo.accounts.filter(row => ['manager', 'cashier'].includes(row.role));
    demoList.innerHTML = visible.map(row => renderTemplate('demo-role', {
      username: row.username, label: row.name, icon: icon(row.role === 'cashier' ? 'scan' : row.role === 'manager' ? 'grid' : 'user', 15)
    })).join('');
    demoList.querySelectorAll('[data-login]').forEach(btn => {
      btn.onclick = () => {
        form.elements.username.value = btn.dataset.login;
        form.elements.password.value = vm.demo.password;
        form.querySelector('[type=submit]').focus();
      };
    });
  };
  toggle.onclick = () => {
    if (!vm.demo) return;
    const expanded = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(expanded));
    populate(expanded);
  };
  api('demo').then(result => { vm.demo = result; if (!vm.user) populate(false); }).catch(() => {});
}

function globalSearch() {
  if (!vm.user) return;
  const links = Object.entries(navigation).filter(([key]) => can(key));
  modal('Tìm chức năng', renderTemplate('command-search-box'), {
    onOpen(el) {
      const input = el.querySelector('#command-search');
      const results = el.querySelector('#command-results');
      const render = () => {
        results.innerHTML = links.filter(([, item]) => includes(item.title, input.value)).map(([key, item]) =>
          renderTemplate('command-link', { href: '#' + key, label: item.title, icon: icon(item.icon, 18), trailing: icon('chevron', 15) })
        ).join('') || renderTemplate('command-empty');
        results.querySelectorAll('a').forEach(anchor => anchor.onclick = () => dialog.close());
      };
      input.oninput = render;
      input.focus();
      render();
    }
  });
}

async function notifications() {
  try {
    const data = await api('view/dashboard');
    const tasks = Object.entries(data.workload).filter(([key, value]) => value > 0 && can(key));
    const links = tasks.map(([key, value]) => renderTemplate('command-link', {
      href: '#' + key, label: navigation[key].title, icon: icon(navigation[key].icon, 18), trailing: pill('pending', value + ' mục')
    })).join('');
    modal('Công việc cần chú ý', links ? renderTemplate('command-list', { links }) : info('Hiện chưa có công việc cần chú ý.'), {
      onOpen: el => el.querySelectorAll('a').forEach(anchor => anchor.onclick = () => dialog.close())
    });
  } catch (error) { toast(error.message, 'error'); }
}

function printDocument(title, content) {
  document.querySelector('#print-zone').innerHTML = renderTemplate('print-document', { title, content });
  window.print();
}

function csv(filename, headers, rows) {
  const quote = value => {
    const raw = String(value ?? '');
    const escaped = typeof value === 'string' && /^[\s]*[=+\-@]/.test(raw) ? "'" + raw : raw;
    return '"' + escaped.replaceAll('"', '""') + '"';
  };
  const blob = new Blob(['\ufeff' + [headers, ...rows].map(row => row.map(quote).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindContent() {
  const container = document.querySelector('#content');
  container.querySelectorAll('.progress [data-width]').forEach(bar => {
    bar.style.setProperty('--width', bar.dataset.width + '%');
  });
  container.querySelectorAll('[data-action]').forEach(element => {
    element.onclick = async () => {
      try { await screens[vm.page]?.handlers?.[element.dataset.action]?.(Number(element.dataset.row), element); }
      catch (error) { toast(error.message, 'error'); }
    };
  });
  const search = container.querySelector('#list-search');
  const state = container.querySelector('#status-filter');
  if (search) search.oninput = () => filterRows(search.value, state?.value);
  if (state) state.onchange = () => filterRows(search?.value, state.value);
  screens[vm.page]?.bind?.(container);
}

function paint() {
  const pretty = navigation[vm.page];
  document.querySelector('#crumb').textContent = pretty.title;
  app.querySelectorAll('[data-nav]').forEach(anchor => {
    if (anchor.dataset.nav === vm.page) anchor.setAttribute('aria-current', 'page');
    else anchor.removeAttribute('aria-current');
  });
  const container = document.querySelector('#content');
  container.innerHTML = screens[vm.page].render(vm.data, pretty);
  container.querySelectorAll('[data-permission]').forEach(control => { if (!can(control.dataset.permission)) control.remove(); });
  bindContent();
}

async function route({ preserve = false } = {}) {
  if (!vm.user) return;
  const requested = location.hash.slice(1) || 'dashboard';
  const page = Object.hasOwn(navigation, requested) ? requested : null;
  const key = ++vm.loading;
  const container = document.querySelector('#content');
  if (!page || !can(page)) {
    vm.page = '';
    vm.data = null;
    document.querySelector('#crumb').textContent = 'Truy cập chức năng';
    app.querySelectorAll('[data-nav]').forEach(anchor => anchor.removeAttribute('aria-current'));
    container.innerHTML = renderTemplate('screen-blocked', {
      icon: icon(page ? 'lock' : 'search', 31), title: page ? 'Bạn không có quyền truy cập' : 'Không tìm thấy chức năng',
      message: page ? 'Chức năng này chưa được cấp cho vai trò ' + vm.user.roleName + '.' : 'Kiểm tra địa chỉ hoặc chọn chức năng từ menu.',
      action: renderTemplate('back-to-dashboard')
    });
    return;
  }
  if (!preserve) {
    container.innerHTML = renderTemplate('screen-loading');
    document.querySelector('.workspace').scrollTop = 0;
    window.scrollTo(0, 0);
  }
  try {
    const data = await api('view/' + page);
    if (key !== vm.loading) return;
    vm.page = page;
    vm.data = data;
    if (page === 'pos') rememberPOS(data);
    paint();
  } catch (error) {
    if (key !== vm.loading) return;
    if (error.status === 401) {
      vm.user = null;
      sessionStorage.removeItem('greenmart-session');
      loginScreen();
    } else if (error.status === 403) {
      vm.user = await api('session');
      appShell();
      await route();
    } else if (page === 'pos' && recallPOS()) {
      vm.page = page;
      vm.data = recallPOS();
      paint();
    } else {
      container.innerHTML = renderTemplate('screen-blocked', {
        icon: icon('alert', 30), title: 'Không tải được dữ liệu', message: error.message, action: renderTemplate('retry-screen')
      });
      container.querySelector('#retry').onclick = () => route();
    }
  }
}

async function saved(name, input, message = 'Đã lưu thay đổi.') {
  const result = await action(name, input);
  dialog.close();
  toast(message);
  await route({ preserve: true });
  return result;
}

function ask(title, content, name, build, { label = 'Xác nhận', size = '', message = 'Đã lưu thay đổi.', onOpen, onResult } = {}) {
  modal(title, content, { size, footer: submitLabel(label), onOpen,
    // Lưu luôn được thực hiện; onResult chỉ là bước sau khi lưu thành công. (Không viết onResult?.(await ...) vì
    // khi không có onResult thì toán tử ?. bỏ qua cả đối số, dẫn đến không lưu gì.)
    onSubmit: async (values, form) => {
      const result = await saved(name, build(values, form), message);
      return onResult?.(result);
    } });
}

function confirmAction(title, message, name, input, { reason = '', label = 'Xác nhận' } = {}) {
  ask(title, info(message) + (reason ? fields(textArea(reason, 'reason')) : ''), name, values => ({ ...input, ...values }), { label });
}

document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && vm.user) {
    event.preventDefault();
    globalSearch();
  }
});
window.addEventListener('hashchange', () => { void route(); });
document.addEventListener('DOMContentLoaded', async () => {
  try {
    vm.user = await api('session');
    sessionStorage.setItem('greenmart-session', JSON.stringify(vm.user));
  } catch (error) {
    if (!error.status && !navigator.onLine) {
      try { vm.user = JSON.parse(sessionStorage.getItem('greenmart-session')); } catch {}
    }
  }
  if (vm.user) { appShell(); await route(); }
  else loginScreen();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
});
