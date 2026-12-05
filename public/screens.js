const totalOf = (rows, getter) => rows.reduce((total, row) => total + getter(row), 0);
const dateCell = value => renderTemplate('date-cell', { value: dateFmt(value) });
const moneyCell = value => renderTemplate('money-cell', { value: currency(value) });
const nameCell = (name, caption = '') => renderTemplate('name-cell', {
  name, caption: caption ? renderTemplate('cell-caption', { caption }) : ''
});
const fmtArea = value => areaName[value] || '—';
const docDialog = (title, content) => modal(title, content, { size: 'wide-dialog', footer: renderTemplate('print-button'),
  onOpen: node => { node.querySelector('#document-print').onclick = () => printDocument(title, content); } });
const statusFilter = (keys, labels = {}) => renderTemplate('status-filter', {
  options: keys.map(key => option(key, labels[key] || statusNames[key])).join('')
});
const standardHead = (view, actions = templates.get('actions-' + view.key)?.innerHTML.trim() || '') =>
  pageHead(view.title, view.desc, actions);

function gridTable(view, rows, getter, { description = '', placeholder = 'Tìm theo mã, tên hoặc nội dung…', filter = [], labels, search, extra = '' } = {}) {
  const list = templates.get('list-' + view.key);
  const headers = [...list.content.querySelectorAll('th')].map(heading => heading.textContent);
  const filters = filterBar(placeholder, filter.length ? statusFilter(filter, labels) : '');
  return block(list.dataset.title, description || rows.length + ' bản ghi', filters + dataTable(headers, rows, getter, { search }), extra);
}
const rowLinks = (...elements) => elements.filter(Boolean).join('');
const canBtn = (permission, title, name, index) => can(permission) ? rowButton(title, name, index) : '';

const metric = (label, value, foot, graphic, tone = '', delta = '') =>
  renderTemplate('metric-card', { label, value, foot, tone, delta, icon: icon(graphic, 18) });
const metrics = (...cards) => renderTemplate('metric-grid', { cards: cards.join('') });

function task(title, caption, graphic, key, count) {
  const linked = key && can(key);
  const body = renderTemplate('task-body', {
    title, caption, icon: icon(graphic, 16),
    trailing: count === undefined ? (linked ? icon('chevron', 15) : '') : pill(count > 0 ? 'pending' : 'done', count + ' mục')
  });
  return linked ? renderTemplate('task-link', { body, href: '#' + key }) : renderTemplate('task-item', { body });
}

function moneyAxis(value) {
  if (value >= 1000000) return vn(Math.round(value / 100000) / 10) + ' tr';
  return vn(Math.round(value / 1000)) + 'k';
}

function salesChart(turnover) {
  const rows = turnover.slice(-vm.dashboardRange);
  const max = Math.max(1000, ...rows.map(row => row.amount));
  const step = 10 ** Math.floor(Math.log10(max)) / 2;
  const high = Math.ceil(max / step) * step;
  const selected = rows.find(row => row.date === vm.chartDate);
  return renderTemplate('sales-chart', {
    caption: selected ? dateFmt(selected.date) : 'Tổng doanh thu',
    value: currency(selected ? selected.amount : totalOf(rows, row => row.amount)),
    axis: [high, high * .75, high * .5, high * .25].map(value => renderTemplate('chart-tick', { value: moneyAxis(value) })).join(''),
    bars: rows.map(row => {
      const date = dateFmt(row.date);
      return renderTemplate('chart-bar', {
        date: row.date, pressed: String(vm.chartDate === row.date), label: date + ' · ' + currency(row.amount),
        height: Math.max(0, row.amount / high * 100), day: date.split('/').slice(0, 2).join('/')
      });
    }).join('')
  });
}

screens.dashboard = {
  render(data) {
    const stats = data.stats;
    const change = data.yesterday.amount > 0 ? (data.today.amount - data.yesterday.amount) / data.yesterday.amount * 100 : null;
    const delta = change === null ? '' : renderTemplate('metric-delta', {
      tone: change < 0 ? 'negative' : '', value: (change >= 0 ? '+' : '') + vn(Math.round(change * 10) / 10) + '%'
    });
    const tiles = [
      stats.sales ? metric('Doanh thu hôm nay', currency(data.today.amount), 'So với ngày hôm qua', 'money', '', delta) : '',
      stats.sales ? metric('Hóa đơn hôm nay', vn(data.today.count), 'Giao dịch đã thanh toán', 'receipt', 'blue') : '',
      stats.products !== null ? metric('Sản phẩm kinh doanh', vn(stats.products), 'SKU đang hoạt động', 'boxes', stats.sales ? 'purple' : 'blue') : '',
      stats.due !== null ? metric('Lô hàng cận hạn', vn(stats.due), 'Hết hạn trong 5 ngày tới', 'clock', 'amber') : '',
      !stats.sales && stats.users !== null ? metric('Tài khoản hoạt động', vn(stats.users), 'Tài khoản nội bộ', 'users') : '',
      !stats.sales && stats.expired !== null ? metric('Lô đã hết hạn', vn(stats.expired), 'Cần kiểm tra và xử lý', 'alert', 'amber') : ''
    ].filter(Boolean);
    const roleLinks = {
      manager: ['reports', 'Xem báo cáo'], cashier: ['pos', 'Mở quầy POS'], warehouse: ['receipts', 'Nhập kho'],
      floor: ['fefo', 'Châm hàng'], buyer: ['proposals', 'Đề xuất mua hàng'], accountant: ['finance', 'Xem công nợ'],
      service: ['complaints', 'Xem khiếu nại'], admin: ['users', 'Quản lý tài khoản']
    };
    const [key, label] = roleLinks[vm.user.role] || ['dashboard', 'Tổng quan'];
    const hero = renderTemplate('dashboard-hero', {
      name: vm.user.name.split(' ').at(-1), role: vm.user.roleName,
      action: can(key) ? pageLink(key, label, navigation[key].icon) : ''
    });
    const tasks = [
      stats.awaiting !== null ? task('Hồ sơ chờ phê duyệt', 'Đơn mua, xuất hủy và lệnh chi', 'file', 'po', stats.awaiting) : '',
      stats.expired !== null ? task('Hàng hết hạn', 'Rà soát lô và lập biên bản', 'alert', 'disposal', stats.expired) : '',
      data.workload.fefo !== undefined ? task('Lệnh châm hàng', 'Theo dõi lấy hàng và xếp kệ', 'truck', 'fefo', data.workload.fefo) : '',
      data.workload.countApprovals !== undefined ? task('Kiểm kê chờ duyệt', 'Phê duyệt điều chỉnh tồn kho', 'scan', 'counts', data.workload.countApprovals) : '',
      data.workload.counts !== undefined && !stats.sales ? task('Phiếu kiểm kê', 'Các đợt kiểm kê chưa hoàn tất', 'scan', 'counts', data.workload.counts) : '',
      data.workload.po !== undefined && stats.awaiting === null ? task('Đơn đang chờ duyệt', 'Theo dõi tiến độ mua hàng', 'box', 'po', data.workload.po) : '',
      data.workload.finance !== undefined && stats.awaiting === null ? task('Ủy nhiệm chi', 'Các lệnh đang chờ duyệt', 'money', 'finance', data.workload.finance) : '',
      data.workload.complaints !== undefined ? task('Khiếu nại đang mở', 'Theo dõi phản hồi khách hàng', 'users', 'complaints', data.workload.complaints) : '',
      data.workload.promotions > 0 ? task('Khuyến mãi gần hoặc chạm trần', 'Kiểm tra ngân sách chương trình', 'tag', 'promotions', data.workload.promotions) : '',
      data.workload.pos !== undefined ? task('Hóa đơn đang treo', 'Tiếp tục xử lý tại quầy POS', 'receipt', 'pos', data.workload.pos) : ''
    ].filter(Boolean);
    const shortcuts = Object.entries(navigation).filter(([route]) => route !== 'dashboard' && can(route)).slice(0, 5)
      .map(([route, item]) => task(item.title, item.desc, item.icon, route)).join('');
    const controls = renderTemplate('dashboard-range', { week: vm.dashboardRange === 7, threeDays: vm.dashboardRange === 3 });
    const main = stats.sales ? block('Doanh thu bán hàng', 'Giao dịch ghi nhận theo ngày', salesChart(data.turnover), controls) :
      block('Truy cập nhanh', 'Các chức năng theo vai trò của bạn', renderTemplate('task-list', { tasks: shortcuts }));
    const recent = tasks.length ? tasks.join('') : data.audit.slice(0, 4).map(row =>
      task(actionLabel(row.action), row.by + ' · ' + dateFmt(row.date), 'shield', 'audit')).join('') || shortcuts;
    const side = block(tasks.length ? 'Cần chú ý' : 'Hoạt động gần đây', tasks.length ? 'Các đầu việc đang theo dõi' : 'Thao tác mới trên hệ thống',
      renderTemplate('task-list', { tasks: recent }));
    const last = stats.sales ? block('Giao dịch gần đây', 'Các hóa đơn thanh toán mới nhất',
      table(['Mã hóa đơn', 'Thời gian', 'Phương thức', 'Tổng tiền', 'Trạng thái'], data.invoices.map(row => [
        code(row.id), nameCell(dateFmt(row.date), timeFmt(row.date)), esc(methodName[row.method]), moneyCell(row.total), pill(row.status)
      ])), can('invoices') ? pageLink('invoices', 'Xem hóa đơn') : '') : '';
    // Thông báo điện tử theo vai trò (đặc tả: đề xuất mới, PO chờ duyệt, kết quả duyệt, lệnh chi).
    const unread = data.notifications.filter(item => item.unread).length;
    const inbox = data.notifications.length ? block('Thông báo', unread ? vn(unread) + ' thông báo chưa đọc' : 'Không có thông báo mới',
      table(['Thời gian', 'Nội dung', 'Trạng thái'], data.notifications.map(item => [nameCell(dateFmt(item.date), timeFmt(item.date)),
        esc(item.text), esc(item.unread ? 'Chưa đọc' : 'Đã đọc')])) +
      (unread ? '<button type="button" class="button secondary" data-action="readAll">Đánh dấu đã đọc</button>' : '')) : '';
    return renderTemplate('dashboard-screen', { hero, metrics: tiles.length ? metrics(...tiles) : '', main, side: inbox + side, last });
  },
  handlers: {
    async readAll() {
      await action('notifications.read', {});
      await route({ preserve: true });
    }
  },
  bind(root) {
    const until = root.querySelector('#dashboard-range');
    if (until) until.onchange = () => { vm.dashboardRange = Number(until.value); vm.chartDate = ''; paint(); root.querySelector('#dashboard-range').focus(); };
    root.querySelectorAll('.chart-bar').forEach(button => {
      const bar = button.querySelector('[data-height]');
      bar.style.setProperty('--h', bar.dataset.height + '%');
      button.onclick = () => {
        vm.chartDate = button.dataset.date;
        const row = vm.data.turnover.find(item => item.date === vm.chartDate);
        root.querySelector('#chart-caption').textContent = dateFmt(row.date);
        root.querySelector('#chart-value').textContent = currency(row.amount);
        root.querySelectorAll('.chart-bar').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
      };
    });
  }
};

const repeatBox = (title, add) => renderTemplate('repeater', { title, add });

function setupRepeat(node, rows, renderRow, onAppend) {
  const container = node.querySelector('.repeater');
  let index = 0;
  const append = (row = {}) => {
    const item = document.createElement('div');
    item.className = 'repeat-row';
    item.dataset.line = index;
    item.innerHTML = renderTemplate('repeater-row', { fields: fields(...renderRow(row, index++)) });
    item.querySelector('[data-repeat-remove]').onclick = () => {
      if (container.children.length > 1) item.remove();
      else toast('Cần giữ ít nhất một dòng.', 'error');
    };
    container.append(item);
    onAppend?.(item);
  };
  (rows?.length ? rows : [{}]).forEach(append);
  node.querySelector('[data-repeat-add]').onclick = () => append();
}

const readRepeat = (form, values, keys) => [...form.querySelectorAll('[data-line]')].map(node =>
  Object.fromEntries(keys.map(key => [key, values[key + node.dataset.line]])));
const plainDay = value => value?.slice(0, 10) || localDay();
const productOptions = (products, placeholder = 'Chọn sản phẩm') => optionsOf(products, placeholder, row => row.id + ' · ' + row.name);

function setChoices(select, choices, previous = select.value) {
  select.innerHTML = choices.map(([value, label]) => option(value, label)).join('');
  if (choices.some(([value]) => value === previous)) select.value = previous;
}

function requireWarehouseData(available) {
  if (!available) throw new Error('Máy chủ đang chạy phiên bản cũ. Hãy khởi động lại máy chủ rồi tải lại trang.');
}

function receiptSuppliers(data) {
  requireWarehouseData(Array.isArray(data.lots) && data.products.every(row => Array.isArray(row.suppliers)));
  return data.suppliers.filter(supplier => supplier.status === 'active' &&
    (data.products.some(row => row.suppliers.includes(supplier.id)) || data.orders.some(row => row.supplier === supplier.id)));
}

function productForm(row) {
  const { categories, suppliers, traded } = vm.data;
  const hasHistory = Boolean(row && traded?.includes(row.id));
  const unitKeys = ['name', 'factor', 'barcode', 'price'];
  const content = fields(field('Tên sản phẩm', 'name', { value: row?.name, full: true }), field('Thương hiệu', 'brand', { value: row?.brand, required: false }),
    field('Mã PLU', 'plu', { value: row?.plu, required: false }), drop('Danh mục', 'category', optionsOf(categories.filter(item => item.status === 'active' || item.id === row?.category), 'Chọn danh mục'), row?.category),
    drop('Nhà cung cấp mặc định', 'supplier', optionsOf(suppliers.filter(item => item.status === 'active' || item.id === row?.supplier), 'Chọn nhà cung cấp'), row?.supplier),
    number('Tồn an toàn', 'safety', row?.safety), number('Run-rate dự phòng', 'rate', row?.rate, 0, .001),
    number('Giá vốn / ĐVT cơ sở', 'cost', row?.cost), stateField(row?.status),
    field('Áp dụng Dynamic Markdown cho sản phẩm', 'markdown', { type: 'checkbox', value: row?.markdown, full: true })) +
    info('Khai báo đơn vị cơ sở với hệ số 1 ở dòng đầu. Các đơn vị lớn hơn có mã vạch và giá bán riêng.') +
    repeatBox('Đơn vị tính và giá bán', 'Thêm đơn vị') +
    (hasHistory ? '<div id="unit-change-guard" hidden>' +
      info('Sản phẩm đã có dữ liệu giao dịch. Việc thay đổi hệ số quy đổi sẽ ảnh hưởng đến thuật toán tính tồn kho lịch sử. Bạn có chắc chắn muốn điều chỉnh?', 'warning') +
      fields(textArea('Lý do điều chỉnh hệ số quy đổi', 'unitChangeReason', '', false)) + '</div>' : '');
  ask(row ? 'Cập nhật sản phẩm' : 'Thêm sản phẩm', content, 'catalog.product', (values, form) => ({
    ...values, id: row?.id, markdown: values.markdown === 'on', units: readRepeat(form, values, unitKeys)
  }), { size: 'wide-dialog', onOpen: node => {
    setupRepeat(node, row?.units, (unit, index) => [
      field('Tên đơn vị', 'name' + index, { value: unit.name }), number('Hệ số', 'factor' + index, unit.factor || 1, 1, .001),
      field('Mã vạch', 'barcode' + index, { value: unit.barcode }), number('Giá bán', 'price' + index, unit.price, 1)
    ]);
    if (!hasHistory) return;
    const guard = node.querySelector('#unit-change-guard');
    const reason = guard.querySelector('[name=unitChangeReason]');
    const syncGuard = () => {
      const lines = [...node.querySelectorAll('.repeater [data-line]')];
      const changed = lines.length !== row.units.length ||
        row.units.some((unit, index) => Number(lines[index]?.querySelector('[name^=factor]')?.value) !== unit.factor);
      guard.hidden = !changed;
      reason.required = changed;
      if (!changed) reason.value = '';
    };
    node.querySelector('.repeater').addEventListener('input', syncGuard);
    node.querySelector('.repeater').addEventListener('click', event => {
      if (event.target.closest('[data-repeat-remove]')) setTimeout(syncGuard);
    });
    node.querySelector('[data-repeat-add]').addEventListener('click', () => setTimeout(syncGuard));
  } });
}

function categoryForm(row) {
  ask(row ? 'Cập nhật danh mục' : 'Thêm danh mục', fields(field('Tên danh mục', 'name', { value: row?.name, full: true }),
    drop('Danh mục cha', 'parent', optionsOf(vm.data.categories.filter(item => row?.id !== item.id && (item.status === 'active' || item.id === row?.parent)), 'Danh mục gốc'), row?.parent, false),
    stateField(row?.status)), 'catalog.category', values => ({ ...values, id: row?.id }));
}

screens.catalog = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.products, (row, i) => [
        nameCell(row.emoji + ' ' + row.name, row.id + ' · ' + row.units[0].barcode), esc(lookup(data.categories, row.category)),
        esc(row.units[0].name), moneyCell(row.units[0].price), code(row.plu), pill(row.status), rowButton('Đơn vị', 'units', i) +
        canBtn('catalog.write', 'Sửa', 'editProduct', i)
      ], { search: row => [row.id, row.name, row.plu, row.brand, lookup(data.categories, row.category), ...row.units.map(unit => unit.barcode)].join(' '),
        filter: ['active', 'inactive'], placeholder: 'Tên sản phẩm, SKU hoặc mã vạch…' }) +
      block('Cây danh mục', 'Tối đa ba cấp', table(['Mã danh mục', 'Tên danh mục', 'Thuộc danh mục', 'Trạng thái', ''],
        data.categories.map((row, i) => [code(row.id), nameCell(row.name), esc(lookup(data.categories, row.parent)), pill(row.status),
          canBtn('catalog.write', 'Sửa', 'editCategory', i)])));
  },
  handlers: { category: () => categoryForm(), product: () => productForm(), editProduct: i => productForm(vm.data.products[i]),
    editCategory: i => categoryForm(vm.data.categories[i]), units(i) {
      const row = vm.data.products[i];
      modal(row.name, table(['Đơn vị', 'Hệ số', 'Mã vạch', 'Giá'], row.units.map(unit =>
        [esc(unit.name), vn(unit.factor), code(unit.barcode), moneyCell(unit.price)])), { size: 'wide-dialog' });
    } }
};

const lotStatus = row => dueDays(row.expiry) <= 0 ? 'expired' : dueDays(row.expiry) <= 5 ? 'near' : 'active';
screens.stock = {
  render(data, view) {
    const summary = metrics(
      metric('Lô đang có hàng', vn(data.lots.filter(row => row.storage + row.floor > 0).length), 'Kho lưu trữ và quầy kệ', 'box'),
      metric('Lô cận hạn', vn(data.lots.filter(row => lotStatus(row) === 'near' && row.storage + row.floor > 0).length), 'Trong 5 ngày tới', 'clock', 'amber'),
      metric('Lô hết hạn', vn(data.lots.filter(row => lotStatus(row) === 'expired' && row.storage + row.floor > 0).length), 'Cần xử lý', 'alert', 'purple')
    );
    const rows = data.lots.map(row => ({ ...row, status: lotStatus(row) }));
    return standardHead(view) + summary +
      gridTable(view, rows,
        row => [code(row.id), nameCell(lookup(data.products, row.product), row.product), nameCell(row.location, row.shelf), dateCell(row.expiry),
          vn(row.storage), vn(row.floor), pill(row.status, row.status === 'active' ? 'Trong hạn' : undefined)],
        { filter: ['active', 'near', 'expired'], search: row => [row.id, row.location, row.shelf, lookup(data.products, row.product)].join(' ') });
  }
};

function positionForm(row) {
  ask(row ? 'Cập nhật vị trí' : 'Thêm vị trí', fields(field('Tọa độ dãy – kệ – tầng', 'code', { value: row?.id, readonly: Boolean(row), placeholder: 'KE-D01-T2' }),
    drop('Phân vùng', 'area', Object.entries(areaName), row?.area || 'storage'),
    drop('Sản phẩm liên kết', 'product', productOptions(vm.data.products, 'Chưa chỉ định'), row?.product, false),
    number('Sức chứa tối đa', 'capacity', row?.capacity || 100, .001, .001),
    number('Ngưỡng tối thiểu trên kệ', 'min', row?.min, 0, .001),
    number('Mục tiêu châm kệ', 'max', row?.max, 0, .001), stateField(row?.status)), 'planogram.save',
  values => ({ ...values, id: row?.id }));
}

screens.planogram = {
  render(data, view) {
    return standardHead(view) +
      Object.entries(areaName).map(([area, label]) => {
        const positions = data.positions.map((row, i) => {
          if (row.area !== area) return '';
          const current = totalOf(data.lots.filter(lot => (area === 'floor' ? lot.shelf : lot.location) === row.id), lot => lot[area]);
          return renderTemplate('plan-slot', {
            code: code(row.id), name: row.product ? lookup(data.products, row.product) : 'Nhiều SKU',
            stock: vn(current) + ' / ' + vn(row.capacity), width: Math.min(100, current / row.capacity * 100),
            limits: area === 'floor' ? renderTemplate('plan-limits', { min: vn(row.min), max: vn(row.max) }) : '',
            edit: canBtn('planogram.write', 'Chỉnh sửa', 'editPosition', i)
          });
        }).join('');
        return block(label, 'Dãy · Kệ · Tầng', renderTemplate('plan-grid', { positions }));
      }).join('');
  },
  handlers: { newPosition: () => positionForm(), editPosition: i => positionForm(vm.data.positions[i]) }
};

screens.scales = {
  render(data, view) {
    return standardHead(view) +
      info('Đồng bộ thiết bị được mô phỏng. Có thể tải bảng giá CSV để kiểm tra dữ liệu xuất.') +
      block('Danh bạ cân điện tử', 'Phiên bản ' + data.scale.version + (data.scale.date ? ' · ' + dateFmt(data.scale.date) + ' ' + timeFmt(data.scale.date) : ''),
        table(['Mã PLU', 'Mặt hàng', 'Đơn vị', 'Đơn giá niêm yết'], data.products.map(row =>
          [code(row.plu), nameCell(row.name, row.id), esc(row.units[0].name), moneyCell(row.units[0].price)])), pill(data.scale.status));
  },
  handlers: {
    download() { csv('greenmart-bang-gia-plu', ['PLU', 'SKU', 'Mặt hàng', 'ĐVT', 'Giá'], vm.data.products.map(row =>
      [row.plu, row.id, row.name, row.units[0].name, row.units[0].price])); },
    sync() { confirmAction('Đồng bộ bảng giá', 'Tạo phiên bản bảng giá PLU mới cho các mặt hàng đang bán.', 'scales.sync', {}, { label: 'Đồng bộ' }); }
  }
};

// ---- QT-06 · Nhập kho hàng hóa theo lô (use case 2.3.2.10, sơ đồ 2.12 / 3.12, giao diện 3.9 và 4.9, mẫu phiếu 1.1) ----
// Form hiển thị ràng buộc ngay khi nhập: mỗi dòng lô có nhãn kiểm tra (đỏ: sẽ bị chặn, vàng: cần lý do, xanh: hợp lệ) và khung tổng hợp.
// Máy chủ vẫn kiểm tra lại toàn bộ; nhãn trên form chỉ giúp nhân viên kho thấy lỗi trước khi bấm ghi nhận.
const receiptKeys = ['product', 'batch', 'manufactured', 'expiry', 'location', 'declared', 'quantity', 'cost', 'reason'];
const chip = (tone, text) => '<span class="check-chip ' + tone + '">' + esc(text) + '</span>';

function supplierProducts(data, supplierId) {
  const supplier = data.suppliers.find(row => row.id === supplierId);
  return supplier ? data.products.filter(product => (supplier.categories || []).includes(product.category)) : data.products;
}

// Kiểm tra một dòng lô theo đúng thứ tự máy chủ kiểm tra; trả về danh sách nhãn và số lỗi chặn.
function checkReceiptLine(data, line, ctx) {
  const chips = [];
  let errors = 0;
  const bad = text => { errors++; chips.push(chip('bad', text)); };
  const product = data.products.find(row => row.id === line.product);
  if (!product) return { chips: [chip('wait', 'Chọn sản phẩm')], errors: 1 };
  if (ctx.supplier && !(ctx.supplier.categories || []).includes(product.category)) bad(ctx.supplier.name + ' không cung cấp nhóm hàng này');
  if (ctx.order) {
    const ordered = ctx.order.lines.find(row => row.product === product.id);
    if (!ordered) bad('Không có trong đơn ' + (ctx.order.poNo || ctx.order.id));
    else {
      const left = ordered.quantity - ordered.received - (ctx.poUsed.get(product.id) || 0);
      if (Number(line.quantity) > left + 1e-9) bad('Vượt PO: còn lại ' + vn(Math.max(0, left)));
      else chips.push(chip('ok', 'Theo PO còn lại ' + vn(left)));
      ctx.poUsed.set(product.id, (ctx.poUsed.get(product.id) || 0) + (Number(line.quantity) || 0));
      if (line.cost !== '' && Number(line.cost) !== ordered.cost) {
        chips.push(chip(line.reason ? 'ok' : 'warn', 'Đơn giá khác giá PO ' + vn(ordered.cost) + (line.reason ? ' · đã ghi lý do' : ' → cần lý do')));
        if (!line.reason) errors++;
      }
    }
  }
  if (!line.batch) bad('Thiếu mã lô');
  if (line.manufactured && line.manufactured > localDay()) bad('NSX sau hôm nay');
  if (line.manufactured && line.expiry && line.expiry <= line.manufactured) bad('EXP phải sau NSX');
  else if (line.expiry) {
    const left = dueDays(line.expiry);
    if (left <= 0) bad('Đã hết hạn → lập biên bản "Hàng không đạt"');
    else chips.push(chip(left <= 5 ? 'warn' : 'ok', 'HSD còn ' + vn(left) + ' ngày' + (left <= 5 ? ' (cận hạn)' : '')));
  }
  const place = data.storage.find(row => row.id === line.location);
  if (!place) { errors++; chips.push(chip('wait', 'Chọn vị trí kho')); }
  else {
    const before = place.used + (ctx.placeUsed.get(place.id) || 0);
    const after = before + (Number(line.quantity) || 0);
    ctx.placeUsed.set(place.id, (ctx.placeUsed.get(place.id) || 0) + (Number(line.quantity) || 0));
    if (place.product && place.product !== product.id) bad(place.id + ' dành riêng cho ' + place.product);
    else if (after > place.capacity + 1e-9) bad(place.id + ' vượt sức chứa: còn trống ' + vn(Math.max(0, place.capacity - before)) + '/' + vn(place.capacity));
    else chips.push(chip('ok', place.id + ' sau nhập ' + vn(after) + '/' + vn(place.capacity)));
  }
  const quantity = Number(line.quantity) || 0;
  const declared = Number(line.declared) || 0;
  if (!(quantity > 0)) bad('Thực nhận phải lớn hơn 0');
  else if (quantity !== declared) {
    chips.push(chip(line.reason ? 'ok' : 'warn', 'Lệch chứng từ ' + (quantity > declared ? '+' : '') + vn(quantity - declared) + (line.reason ? ' · đã ghi lý do' : ' → cần lý do')));
    if (!line.reason) errors++;
  } else chips.push(chip('ok', 'Khớp chứng từ'));
  if (line.cost !== '' && quantity > 0) chips.push(chip('info', 'Thành tiền ' + currency(Math.round(quantity * Number(line.cost)))));
  return { chips, errors };
}

function receiptForm() {
  const data = vm.data;
  const header = fields(drop('Nhà cung cấp', 'supplier', optionsOf(data.suppliers.filter(row => row.status === 'active'), 'Chọn nhà cung cấp')),
    drop('Đơn đặt hàng PO liên kết', 'po', optionsOf(data.orders, 'Không theo PO (nhập theo chứng từ giao hàng)',
      row => (row.poNo || row.id) + ' · ' + lookup(data.suppliers, row.supplier) + ' · ' + statusNames[row.status]), '', false),
    field('Số chứng từ giao hàng NCC', 'doc', { placeholder: 'Ví dụ: GH-VNM-0125' }), dateField('Hạn thanh toán', 'due', localDay(14)));
  ask('Lập phiếu nhập kho theo lô', header + '<div id="po-panel"></div>' + repeatBox('Chi tiết lô hàng nhập', 'Thêm dòng lô hàng') +
    '<div id="receipt-summary" class="receipt-summary"></div>', 'receipts.create',
  (values, form) => ({ ...values, lines: readRepeat(form, values, receiptKeys) }),
  { size: 'wide-dialog', label: 'Xác nhận nhập kho & tăng tồn', message: 'Đã nhập kho, tồn kho theo lô đã tăng.',
    onResult: receipt => receiptDocument(receipt),
    onOpen: node => {
      const form = node.querySelector('form');
      const supplierSelect = node.querySelector('[name=supplier]');
      const poSelect = node.querySelector('[name=po]');
      const repeater = node.querySelector('.repeater');
      const storageOptions = () => optionsOf(data.storage.filter(row => row.status === 'active'), 'Chọn vị trí kho',
        row => row.id + ' · trống ' + vn(Math.max(0, row.capacity - row.used)) + '/' + vn(row.capacity) + (row.product ? ' · chỉ ' + row.product : ''));
      setupRepeat(node, [], (_, index) => [
        drop('Sản phẩm', 'product' + index, productOptions(supplierProducts(data, supplierSelect.value))),
        field('Mã lô (Batch No)', 'batch' + index, { placeholder: 'LOT-…' }),
        drop('Vị trí kho', 'location' + index, storageOptions()),
        dateField('Ngày sản xuất', 'manufactured' + index, localDay(-1)), dateField('Hạn sử dụng (EXP)', 'expiry' + index, localDay(30)),
        number('Lượng theo chứng từ', 'declared' + index, 1, 0, .001), number('Thực nhận', 'quantity' + index, 1, .001, .001),
        number('Đơn giá nhập', 'cost' + index, '', 1), field('Lý do chênh lệch', 'reason' + index, { required: false })
      ]);
      const rows = () => [...repeater.querySelectorAll('[data-line]')];
      const setOptions = (select, choices) => {
        const keep = select.value;
        select.innerHTML = choices.map(([key, text]) => option(key, text, String(key) === keep)).join('');
      };
      const order = () => data.orders.find(row => row.id === poSelect.value);
      const refresh = () => {
        const current = order();
        const supplier = data.suppliers.find(row => row.id === supplierSelect.value);
        const ctx = { supplier, order: current, poUsed: new Map(), placeUsed: new Map() };
        const values = Object.fromEntries(new FormData(form));
        let lots = 0, total = 0, amount = 0, errors = 0;
        for (const row of rows()) {
          const line = Object.fromEntries(receiptKeys.map(key => [key, values[key + row.dataset.line] ?? '']));
          let box = row.querySelector('.line-check');
          if (!box) { box = document.createElement('div'); box.className = 'line-check'; row.append(box); }
          const result = checkReceiptLine(data, line, ctx);
          box.innerHTML = result.chips.join('');
          errors += result.errors;
          lots++; total += Number(line.quantity) || 0; amount += Math.round((Number(line.quantity) || 0) * (Number(line.cost) || 0));
        }
        if (!supplier) errors++;
        node.querySelector('#receipt-summary').innerHTML =
          '<div><span>Số dòng lô</span><strong>' + vn(lots) + '</strong></div><div><span>Tổng thực nhận</span><strong>' + vn(total) + '</strong></div>' +
          '<div><span>Tổng tiền nhập</span><strong>' + currency(amount) + '</strong></div>' +
          '<div>' + (errors ? chip('bad', 'Còn ' + errors + ' điểm cần xử lý') : chip('ok', 'Sẵn sàng ghi nhận')) + '</div>';
      };
      const filterProducts = () => rows().forEach(row =>
        setOptions(row.querySelector('[name^=product]'), productOptions(order() ? order().lines.map(line => data.products.find(item => item.id === line.product)).filter(Boolean)
          : supplierProducts(data, supplierSelect.value))));
      supplierSelect.onchange = () => {
        if (order() && order().supplier !== supplierSelect.value) poSelect.value = '';
        renderPoPanel(); filterProducts(); refresh();
      };
      // Chọn PO: khóa NCC theo đơn, tạo sẵn một dòng lô cho mỗi mặt hàng còn lại của PO (đơn giá, số lượng theo PO).
      function renderPoPanel() {
        const current = order();
        node.querySelector('#po-panel').innerHTML = current ? block('Đối chiếu đơn ' + (current.poNo || current.id), 'Lượng còn lại là mức tối đa được nhập theo đơn này',
          table(['Sản phẩm', 'Đặt', 'Đã nhận', 'Còn lại', 'Đơn giá PO'], current.lines.map(line => [nameCell(lookup(data.products, line.product), line.product),
            vn(line.quantity), vn(line.received), vn(line.quantity - line.received), currency(line.cost)]))) : '';
      }
      poSelect.onchange = () => {
        const current = order();
        renderPoPanel();
        if (current) {
          supplierSelect.value = current.supplier;
          repeater.innerHTML = '';
          const remaining = current.lines.filter(line => line.quantity - line.received > 0);
          remaining.forEach(() => node.querySelector('[data-repeat-add]').click());
          rows().forEach((row, index) => {
            const line = remaining[index];
            const at = row.dataset.line;
            setOptions(row.querySelector('[name=product' + at + ']'), productOptions(current.lines.map(item => data.products.find(product => product.id === item.product)).filter(Boolean)));
            row.querySelector('[name=product' + at + ']').value = line.product;
            row.querySelector('[name=declared' + at + ']').value = line.quantity - line.received;
            row.querySelector('[name=quantity' + at + ']').value = line.quantity - line.received;
            row.querySelector('[name=cost' + at + ']').value = line.cost;
          });
        } else filterProducts();
        refresh();
      };
      form.addEventListener('input', refresh);
      form.addEventListener('change', refresh);
      new MutationObserver(() => { filterProducts(); refresh(); }).observe(repeater, { childList: true });
      refresh();
    } });
}

// Phiếu nhập kho theo Mẫu 01-VT (Hình 1.1) mở rộng thông tin lô: mã lô, NSX/HSD, vị trí lưu kho.
function receiptDocument(row) {
  const data = vm.data;
  if (row.incident) {
    const incident = row.incident;
    return docDialog('Biên bản giao hàng không đạt ' + row.id, info('Hàng không đạt không nhập kho: không tăng tồn, không ghi công nợ. ' +
      'Nhân viên mua hàng đã được thông báo để phối hợp với nhà cung cấp.', 'warning') +
      detailPairs([['Ngày lập', dateFmt(row.date)], ['Người lập', row.by], ['Nhà cung cấp', lookup(data.suppliers, row.supplier)], ['Chứng từ giao', row.doc],
        ['Sản phẩm', lookup(data.products, incident.product)], ['Mã lô', incident.batch], ['Số lượng từ chối', vn(incident.quantity)],
        ['Đầu mối NCC đã báo', incident.contact], ['Tình trạng & phương án', incident.reason]]));
  }
  const unit = product => data.products.find(item => item.id === product)?.unit || '—';
  const declared = row.lines.reduce((total, line) => total + line.declared, 0);
  const received = row.lines.reduce((total, line) => total + line.quantity, 0);
  docDialog('Phiếu nhập kho ' + row.id, detailPairs([['Số phiếu', row.id], ['Ngày nhập', dateFmt(row.date)], ['Người giao (NCC)', lookup(data.suppliers, row.supplier)],
    ['Theo chứng từ số', row.doc], ['Đơn đặt hàng', row.poNo || row.po || 'Không theo PO'], ['Nhập tại kho', [...new Set(row.lines.map(line => line.location))].join(', ') || '—'],
    ['Hạn thanh toán', dateFmt(row.due)], ['Người lập phiếu', row.by || '—'], ['Tổng tiền', currency(row.total)]]) +
    table(['STT', 'Tên hàng hóa', 'Mã số', 'ĐVT', 'Mã lô', 'NSX → HSD', 'Vị trí', 'Theo chứng từ', 'Thực nhập', 'Đơn giá', 'Thành tiền', 'Ghi chú'], [
      ...row.lines.map((line, index) => [vn(index + 1), esc(lookup(data.products, line.product)), code(line.product), esc(unit(line.product)), code(line.batch),
        esc(dateFmt(line.manufactured) + ' → ' + dateFmt(line.expiry)), code(line.location), vn(line.declared), vn(line.quantity), currency(line.cost),
        currency(Math.round(line.quantity * line.cost)), esc(line.reason || '—')]),
      ...(row.lines.length ? [['', '<strong>Cộng</strong>', '', '', '', '', '', vn(declared), vn(received), '', '<strong>' + currency(row.total) + '</strong>', '']] : [])
    ], { empty: 'Phiếu mẫu chỉ có thông tin tổng hợp' }));
}

screens.receipts = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.receipts,
        (row, i) => [code(row.id), dateCell(row.date), nameCell(lookup(data.suppliers, row.supplier)),
          nameCell(row.doc, row.incident ? 'Lô ' + row.incident.batch + ' · SL ' + vn(row.incident.quantity) : row.poNo ? 'Theo ' + row.poNo : ''),
          moneyCell(row.total), row.incident ? pill('rejected', 'Biên bản không đạt') : pill(row.status), rowButton('Xem phiếu', 'detail', i)], {
          search: row => [row.id, row.doc, row.po, row.poNo, lookup(data.suppliers, row.supplier)].join(' ')
        });
  },
  handlers: {
    create: receiptForm,
    // Dòng sự kiện phụ bước 2: hàng hư hỏng / quá hạn → biên bản sự cố, báo NCC; phần hàng đạt vẫn nhập với cùng số chứng từ.
    incident() {
      const data = vm.data;
      ask('Biên bản hàng giao không đạt', fields(drop('Nhà cung cấp', 'supplier', optionsOf(data.suppliers, 'Chọn nhà cung cấp')),
          drop('Sản phẩm bị từ chối', 'product', productOptions(data.products)), field('Số chứng từ giao', 'doc'), field('Mã lô', 'batch'),
          number('Lượng từ chối', 'quantity', 1, .001, .001), field('Đầu mối NCC đã thông báo', 'contact', { placeholder: 'Tên, số điện thoại' }),
          textArea('Tình trạng và phương án xử lý', 'reason')), 'receipts.incident', values => values,
      { label: 'Lưu biên bản', message: 'Đã lập biên bản và thông báo Nhân viên mua hàng.', onResult: record => receiptDocument(record),
        onOpen: node => {
          const supplier = node.querySelector('[name=supplier]');
          const product = node.querySelector('[name=product]');
          supplier.onchange = () => { product.innerHTML = productOptions(supplierProducts(data, supplier.value)).map(([key, text]) => option(key, text, key === product.value)).join(''); };
        } });
    },
    detail(i) { receiptDocument(vm.data.receipts[i]); }
  }
};

function qtyLines(lines, { caption, current, reason = true, label = 'Số lượng', max } = {}) {
  return lines.map((line, index) => renderTemplate('section-label', { label: caption?.(line, index) || line.lot || line.product }) +
    fields(field(label, 'quantity' + index, { type: 'number', value: current?.(line) ?? '', min: 0, max: max?.(line), step: .001 }),
      ...(reason ? [field('Lý do / ghi chú', 'reason' + index, { required: false, value: line.reason })] : []))).join('');
}

const readQty = (values, lines) => ({
  quantities: lines.map((_, i) => values['quantity' + i]),
  reasons: lines.map((_, i) => values['reason' + i])
});

screens.fefo = {
  render(data, view) {
    return standardHead(view) +
      block('Kệ chạm ngưỡng', 'Bổ sung đến mức mục tiêu từ lô có hạn sử dụng gần nhất',
        table(['Vị trí đích', 'Sản phẩm', 'Tồn kệ', 'Ngưỡng tối thiểu', 'Mục tiêu'], data.needs.map(row =>
          [code(row.position), esc(lookup(data.products, row.product)), vn(row.current), vn(row.min), vn(row.max)]))) +
      gridTable(view, data.rows, (row, i) => [
        code(row.id), dateCell(row.date), vn(row.lines.length), pill(row.status, row.status === 'pending' ? 'Chờ lấy hàng' : undefined),
        rowLinks(rowButton('Lộ trình', 'detail', i), row.status === 'pending' && canBtn('fefo.pick', 'Xác nhận lấy', 'pick', i),
          row.status === 'picked' && canBtn('fefo.shelve', 'Xác nhận xếp', 'shelve', i))
      ], { filter: ['pending', 'picked', 'done'] });
  },
  handlers: {
    generate() {
      const { needs, targets, products } = vm.data;
      requireWarehouseData(Array.isArray(targets));
      const choices = needs.filter(row => targets.includes(row.position)).map(row => [row.position, row.position + ' · ' + lookup(products, row.product)]);
      if (!choices.length) return docDialog('Lập lộ trình FEFO', info('Hiện chưa có kệ thiếu hàng có thể bổ sung từ kho.'));
      ask('Lập lộ trình FEFO', fields(drop('Kệ cần bổ sung', 'position', [['', 'Tất cả kệ có thể bổ sung'], ...choices], '', false)),
        'fefo.generate', values => values, { label: 'Tạo lệnh' });
    },
    detail(i) {
      const row = vm.data.rows[i];
      docDialog('Lộ trình ' + row.id, table(['Điểm lấy', 'Điểm xếp', 'Sản phẩm / lô', 'EXP', 'Yêu cầu', 'Thực lấy', 'Thực xếp'], row.lines.map(line =>
        [code(line.origin), code(line.target), nameCell(lookup(vm.data.products, line.product), line.lot), dateCell(line.expiry), vn(line.quantity),
          line.picked === undefined ? '—' : vn(line.picked), line.placed === undefined ? '—' : vn(line.placed)])));
    },
    pick: i => transferForm(vm.data.rows[i], false),
    shelve: i => transferForm(vm.data.rows[i], true)
  }
};

function transferForm(row, shelve) {
  const key = shelve ? 'picked' : 'quantity';
  const title = shelve ? 'Xác nhận xếp hàng' : 'Xác nhận lấy hàng';
  ask(title, qtyLines(row.lines, {
    caption: line => (shelve ? line.target : line.origin) + ' · ' + lookup(vm.data.products, line.product) + ' · ' + line.lot,
    label: shelve ? 'Lượng thực xếp' : 'Lượng thực lấy', current: line => line[key], max: line => line[key]
  }), shelve ? 'fefo.shelve' : 'fefo.pick', values => ({ id: row.id, ...readQty(values, row.lines) }), { label: title, size: 'wide-dialog' });
}

const countStatusLabels = { pending: 'Chờ kế toán đối soát' };
const isLegacyCount = row => row.status === 'done' && !row.approver;
const countStatusLabel = row => isLegacyCount(row) ? 'Đã chốt theo luồng cũ' : countStatusLabels[row.status] || statusNames[row.status];

function countDetails(row) {
  const showBook = row.lines.some(line => Object.hasOwn(line, 'book'));
  return detailPairs([['Vị trí', row.position], ['Trạng thái', countStatusLabel(row)],
    ['Người mở đợt', row.by || '—'], ['Người đếm', row.counter || '—'],
    ...(row.sourceCount ? [['Kiểm kê lại từ phiếu', row.sourceCount]] : []),
    ...(showBook ? [['Kế toán đối soát', row.reviewer || '—'], ['Quản lý phê duyệt', row.approver || '—']] : []),
    ...(row.submittedAt ? [['Gửi duyệt lúc', dateFmt(row.submittedAt) + ' ' + timeFmt(row.submittedAt)]] : []),
    ...(row.approvedAt ? [['Ngày duyệt', dateFmt(row.approvedAt)]] : [])]) +
    (isLegacyCount(row) ? info('Phiếu này đã được xử lý theo luồng cũ. Kế toán có thể mở đợt kiểm kê lại tại cùng vị trí.', 'warning') : '') +
    (row.returnNote ? info(row.returnNote, 'warning') : '') +
    (row.status === 'recount' && row.note ? info(row.note, 'warning') : '') +
    table(['Lô / SKU', 'Thực đếm', ...(showBook ? ['Sổ sách', 'Chênh lệch', 'Giải trình'] : [])], row.lines.map(line =>
      [nameCell(line.lot, lookup(vm.data.products, line.product)), line.actual === null ? '—' : vn(line.actual),
        ...(showBook ? [vn(line.book), vn(line.actual - line.book), esc(line.reason || '—')] : [])]));
}

screens.counts = {
  render(data, view) {
    const help = can('counts.approve') ? 'Mở phiếu Chờ quản lý duyệt để xem giải trình và phê duyệt điều chỉnh tồn kho.' :
      can('counts.review') ? 'Đối chiếu số thực đếm với sổ sách. Yêu cầu đếm lại hoặc giải trình chênh lệch và gửi quản lý duyệt.' :
        'Kiểm đếm thực tế và nhập số lượng từng lô theo vị trí được giao.';
    return standardHead(view) +
      info(help) +
      gridTable(view, data.rows, (row, i) => [
        code(row.id), nameCell(row.position, fmtArea(row.area)), dateCell(row.date), vn(row.lines.length), pill(row.status, countStatusLabel(row)),
        rowLinks(rowButton('Xem phiếu', 'detail', i), ['open', 'recount'].includes(row.status) && canBtn('counts.enter', 'Kiểm đếm', 'count', i),
          row.status === 'pending' && canBtn('counts.review', 'Đối soát', 'review', i),
          row.status === 'pending' && canBtn('counts.review', 'Yêu cầu đếm lại', 'recount', i),
          isLegacyCount(row) && data.positions.some(position => position.id === row.position) &&
            canBtn('counts.review', 'Mở đợt kiểm kê lại', 'restartCount', i),
          row.status === 'awaitingApproval' && canBtn('counts.approve', 'Duyệt điều chỉnh', 'approve', i),
          row.status === 'awaitingApproval' && canBtn('counts.approve', 'Trả về đối soát', 'returnToReview', i))
      ], { filter: ['open', 'pending', 'recount', 'awaitingApproval', 'done'], labels: { ...countStatusLabels, done: 'Đã đóng' } });
  },
  bind(root) {
    if (can('counts.approve') && vm.data.rows.some(row => row.status === 'awaitingApproval')) {
      const filter = root.querySelector('#status-filter');
      filter.value = 'awaitingApproval';
      filterRows('', filter.value);
    }
  },
  handlers: {
    create() {
      if (!vm.data.positions.length) return docDialog('Mở đợt kiểm kê', info('Hiện chưa có vị trí đủ điều kiện để mở đợt kiểm kê.'));
      ask('Mở đợt kiểm kê', fields(drop('Vị trí kiểm kê', 'position', optionsOf(vm.data.positions, 'Chọn vị trí', row => row.id + ' · ' + fmtArea(row.area)))),
        'counts.create', values => values, { label: 'Mở đợt' });
    },
    restartCount(i) {
      const row = vm.data.rows[i];
      confirmAction('Mở đợt kiểm kê lại', 'Tạo phiếu mới tại ' + row.position + ' để kiểm đếm theo tồn hiện tại.', 'counts.create',
        { sourceCount: row.id }, { label: 'Mở đợt kiểm kê lại' });
    },
    count(i) {
      const row = vm.data.rows[i];
      const content = info('Vị trí ' + row.position + '. Nhập số lượng thực tế cho từng lô.') + (row.note ? info(row.note, 'warning') : '') +
        qtyLines(row.lines, { caption: line => line.lot + ' · ' + lookup(vm.data.products, line.product),
          label: 'Thực đếm', current: line => line.actual, reason: false });
      ask('Kiểm đếm mù ' + row.id, content, 'counts.enter', values => ({ id: row.id, version: row.version || 1, ...readQty(values, row.lines) }),
        { label: 'Gửi kết quả', size: 'wide-dialog' });
    },
    detail(i) {
      const row = vm.data.rows[i];
      docDialog('Phiếu kiểm kê ' + row.id, countDetails(row));
    },
    review(i) {
      const row = vm.data.rows[i];
      const content = (row.returnNote ? info(row.returnNote, 'warning') : '') + row.lines.map((line, index) =>
        renderTemplate('section-label', { label: line.lot }) +
        detailPairs([['Sổ sách', vn(line.book)], ['Thực đếm', vn(line.actual)], ['Chênh lệch', vn(line.actual - line.book)]]) +
        (line.actual !== line.book ? fields(textArea('Giải trình chênh lệch', 'reason' + index, line.reason || '')) : '')).join('');
      ask('Đối soát ' + row.id, content, 'counts.submit', values => ({
        id: row.id, version: row.version || 1, reasons: row.lines.map((_, index) => values['reason' + index])
      }), { label: 'Gửi quản lý duyệt', message: 'Phiếu đã chuyển sang Chờ quản lý duyệt.', size: 'wide-dialog' });
    },
    recount(i) {
      const row = vm.data.rows[i];
      confirmAction('Yêu cầu đếm lại ' + row.id, 'Phiếu sẽ được chuyển về nhân viên kho để kiểm đếm lại.', 'counts.review',
        { id: row.id, version: row.version || 1, decision: 'recount' }, { reason: 'Lý do yêu cầu đếm lại', label: 'Yêu cầu đếm lại' });
    },
    approve(i) {
      const row = vm.data.rows[i];
      ask('Duyệt điều chỉnh tồn kho ' + row.id, info('Khi duyệt, hệ thống sẽ cập nhật tồn theo số lượng thực đếm.') + countDetails(row),
        'counts.approve', () => ({ id: row.id, version: row.version || 1, decision: 'approve' }),
        { label: 'Phê duyệt và cập nhật tồn', message: 'Đã hoàn tất kiểm kê và cập nhật tồn kho.', size: 'wide-dialog' });
    },
    returnToReview(i) {
      const row = vm.data.rows[i];
      confirmAction('Trả phiếu ' + row.id + ' về đối soát', 'Kế toán sẽ nhận lại phiếu để xem xét kết quả kiểm đếm.',
        'counts.approve', { id: row.id, version: row.version || 1, decision: 'return' }, { reason: 'Lý do trả phiếu', label: 'Trả về kế toán' });
    }
  }
};

function stockIssue(module) {
  const isDisposal = module === 'disposal';
  const title = isDisposal ? 'biên bản xuất hủy' : 'phiếu xuất trả';
  const linesOf = row => row.lines || [row];
  const locationOf = (line, lots) => {
    const lot = lots.find(row => row.id === line.lot);
    return line.position || (line.area === 'floor' ? lot?.shelf : lot?.location) || fmtArea(line.area);
  };
  const issueDetails = row => table(['Mã lô', 'Vị trí xuất', 'Số lượng'], linesOf(row).map(line =>
    [code(line.lot), code(locationOf(line, vm.data.lots)), vn(line.quantity)]));
  return {
    render(data, view) {
      return standardHead(view) +
        gridTable(view, data.rows, (row, i) => [
          code(row.id), nameCell(linesOf(row).map(line => line.lot).join(', '),
            linesOf(row).map(line => lookup(data.products, lookup(data.lots, line.lot, 'product'))).join(', ')),
          esc([...new Set(linesOf(row).map(line => locationOf(line, data.lots)))].join(', ')), vn(totalOf(linesOf(row), line => line.quantity)),
          esc(row.reason), pill(row.status), rowLinks(rowButton('Chi tiết', 'detail', i), row.status === 'pending' && canBtn(module + '.approve', 'Xét duyệt', 'approve', i),
            row.status === 'approved' && canBtn(module + '.execute', 'Xác nhận xuất', 'execute', i))
        ], { filter: ['pending', 'approved', 'rejected', 'done'] });
    },
    handlers: {
      create() {
        const { lots, products, suppliers } = vm.data;
        requireWarehouseData(lots.every(row => Array.isArray(row.sources)));
        const availableLots = lots.filter(row => row.sources.length);
        const supplierOptions = (suppliers || []).filter(row => availableLots.some(lot => lot.supplier === row.id));
        ask('Lập ' + title, fields(
          ...(isDisposal ? [] : [drop('Nhà cung cấp nhận', 'supplier', optionsOf(supplierOptions,
            supplierOptions.length ? 'Chọn nhà cung cấp' : 'Không có nhà cung cấp có lô để trả'))]),
          drop('Mã lô', 'lot', []), drop('Vị trí xuất', 'area', []), number('Lượng xuất', 'quantity', 1, .001, .001),
          textArea('Lý do', 'reason')), module + '.create', values => ({ ...values,
          position: availableLots.find(row => row.id === values.lot)?.sources.find(source => source.area === values.area)?.position
        }), { label: 'Trình duyệt', onOpen: node => {
          const supplier = node.querySelector('[name=supplier]');
          const lot = node.querySelector('[name=lot]');
          const area = node.querySelector('[name=area]');
          const quantity = node.querySelector('[name=quantity]');
          const sources = () => availableLots.find(row => row.id === lot.value)?.sources || [];
          area.onchange = () => {
            const source = sources().find(row => row.area === area.value);
            if (source) {
              quantity.max = source.available;
              if (Number(quantity.value) > source.available) quantity.value = source.available;
            } else {
              quantity.removeAttribute('max');
            }
          };
          lot.onchange = () => {
            const choices = sources().map(row => [row.area, row.position + ' · ' + fmtArea(row.area) + ' · Còn ' + vn(row.available)]);
            setChoices(area, choices.length === 1 ? choices : [['', lot.value ? 'Chọn vị trí xuất' : 'Chọn lô hàng trước'], ...choices], '');
            area.onchange();
          };
          const updateLots = () => {
            const eligible = isDisposal ? availableLots : availableLots.filter(row => row.supplier === supplier.value);
            const prompt = supplier && !supplier.value ? 'Chọn nhà cung cấp trước' : eligible.length ? 'Chọn lô hàng' : 'Không có lô có thể xuất';
            setChoices(lot, optionsOf(eligible, prompt, row => row.id + ' · ' + lookup(products, row.product) + ' · EXP ' + dateFmt(row.expiry)));
            lot.onchange();
          };
          if (supplier) supplier.onchange = updateLots;
          updateLots();
        } });
      },
      detail(i) {
        const row = vm.data.rows[i];
        docDialog('Chi tiết ' + row.id, detailPairs([
          ['Giá trị ước tính', currency(row.value)], ['Trạng thái', statusNames[row.status]], ['Người lập', row.by], ['Người duyệt', row.approver],
          ['Lý do', row.reason], ['Ghi chú duyệt', row.approvalNote || '—'], ['Chứng từ xuất', row.execution || '—'],
          ...(row.supplier ? [['Nhà cung cấp', lookup(vm.data.suppliers, row.supplier)]] : []),
          ...(row.credits ? [['Cấn trừ công nợ NCC', currency(row.credited) + (row.credits.length ? ' · ' + row.credits.map(item => item.receipt + ' ' +
            currency(item.value)).join(', ') : '')], ['Chưa cấn trừ (NCC hoàn tiền)', currency(row.uncredited)]] : [])]) + issueDetails(row));
      },
      approve(i) { decisionForm('Xét duyệt ' + title, module + '.approve', vm.data.rows[i].id); },
      execute(i) {
        const row = vm.data.rows[i];
        // Mục 4.3.14: bàn giao hàng trả NCC thì giá trị hàng trả được cấn trừ công nợ (QT-11).
        ask('Xác nhận xuất hàng', issueDetails(row) + (isDisposal ? '' : info('Giá trị hàng trả ' + currency(row.value) + ' được cấn trừ vào công nợ ' +
          lookup(vm.data.suppliers, row.supplier) + '.')) + fields(textArea('Mã chứng từ / minh chứng bàn giao', 'reason')),
          module + '.execute', values => ({ id: row.id, ...values }), { label: 'Xác nhận xuất' });
      }
    }
  };
}

function decisionForm(title, name, id, choices = [['approved', 'Phê duyệt'], ['rejected', 'Từ chối']]) {
  ask(title, fields(drop('Quyết định', 'decision', choices), textArea('Lý do khi trả về hoặc từ chối', 'reason', '', false)),
    name, values => ({ id, ...values }));
}

screens.disposal = stockIssue('disposal');
screens.supplierReturns = stockIssue('supplierReturns');
