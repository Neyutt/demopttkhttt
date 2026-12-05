const { roles, rights, countPermissionRoles, day, now, vietnamDate, id, daysLeft, sum, qty, available, passwordHash } = require('./store');

const check = (condition, message, status = 400) => {
  if (!condition) throw Object.assign(new Error(message), { status });
};
const find = (list, key, label = 'Bản ghi') => {
  const row = list.find(item => item.id === key);
  check(row, label + ' không tồn tại.', 404);
  return row;
};
const str = (value, label, required = true, max = 1000) => {
  const result = typeof value === 'string' ? value.trim() : '';
  check((!required || result.length > 0) && result.length <= max, label + ' không hợp lệ.');
  return result;
};
const num = (value, label, min = 0, max = 1e12) => {
  const result = Number(value);
  check(value !== '' && value !== null && typeof value !== 'boolean' && Number.isFinite(result) &&
    result >= min && result <= max, label + ' không hợp lệ.');
  return result;
};
const money = (value, label, min = 0) => Math.round(num(value, label, min));
const amount = (value, label, min = 0.001) => qty(num(value, label, min, 1e7));
const date = (value, label) => {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, label + ' không hợp lệ.');
  return value;
};
const select = (value, allowed, label) => {
  check(allowed.includes(value), label + ' không hợp lệ.');
  return value;
};
const list = (input, label) => {
  check(Array.isArray(input) && input.length > 0 && input.length <= 100 && input.every(item => item && typeof item === 'object'), label + ' không hợp lệ.');
  return input;
};
const status = (input) => select(input || 'active', ['active', 'inactive'], 'Trạng thái');
const active = (item) => item.status === 'active' && (!item.start || item.start <= day()) && (!item.end || item.end >= day());
const ensureStatus = (row, ...allowed) => check(allowed.includes(row.status), 'Trạng thái hiện tại không cho phép thao tác này.', 409);
const secureUsers = (users) => users.map(({ hash, ...user }) => user);
// Thông báo điện tử gửi theo vai trò (đặc tả: gửi cho Nhân viên mua hàng, Quản lý, Kế toán); người nhận đánh dấu đã đọc riêng.
const notify = (data, role, text, ref = '') => data.notifications.unshift({ id: id('TB'), date: now(), role, text, ref, readBy: [] });
const openShift = (data, user) => data.shifts.find(item => item.cashier === user.id && item.status === 'open');
const relatedCategory = (data, product, target) => {
  for (let id = product.category, depth = 0; id && depth < 3; depth++) {
    const row = data.categories.find(item => item.id === id);
    if (!row || !active(row)) return false;
    if (id === target) return true;
    id = row.parent;
  }
  return false;
};
const edit = (items, input, fields, prefix) => {
  if (input.id) return Object.assign(find(items, input.id), fields);
  const row = { id: id(prefix), ...fields };
  items.unshift(row);
  return row;
};
const post = (items, prefix, fields) => edit(items, {}, { date: now(), ...fields }, prefix);
const tracked = (lot, area, difference) => {
  check(qty(lot[area] + difference) >= 0, 'Số lượng tồn đã thay đổi. Hãy tải lại và kiểm tra lô.', 409);
  lot[area] = qty(lot[area] + difference);
  lot.version++;
};
const productInfo = data => data.products.map(({ id, name, emoji, category, units }) => ({ id, name, emoji, category, unit: units[0].name }));
const shortSuppliers = data => data.suppliers.map(({ id, name, lead, status, bank }) => ({ id, name, lead, status, bank }));
const tradedProducts = data => [...new Set([
  ...data.invoices.flatMap(row => row.lines.map(line => line.product)),
  ...data.receipts.flatMap(row => row.lines.map(line => line.product)),
  ...data.counts.flatMap(row => row.lines.map(line => line.product))
])];
const simplePositions = data => data.positions.map(({ id, area, product, status }) => ({ id, area, product, status }));
const simpleLots = data => data.lots.map(({ id, product, location, shelf, expiry }) => ({ id, product, location, shelf, expiry }));
const cashierRecord = (row) => ({ ...row, lines: row.lines.map(({ cost, ...line }) => line) });
const userInvoices = (data, user) => user.role === 'cashier' ? data.invoices.filter(item => item.cashier === user.id).map(cashierRecord) : data.invoices;
const reportInvoices = data => data.invoices.filter(row => row.status === 'paid');
const memberTier = (data, spending) => [...data.tiers].sort((a, b) => b.threshold - a.threshold).find(tier => spending >= tier.threshold) || data.tiers[0];
function heldReservations(data) {
  const reserved = new Map();
  for (const hold of data.held) {
    for (const line of hold.reservations || []) reserved.set(line.lot, qty((reserved.get(line.lot) || 0) + line.base));
  }
  return reserved;
}

const stockAreas = ['storage', 'floor'];
const lotPosition = (lot, area) => area === 'floor' ? lot.shelf : lot.location;
const issueLines = row => row.lines || [row];
const issueKey = (lot, area) => lot + '/' + area;

function supplierLinks(data) {
  const defaults = new Map(data.products.map(row => [row.id, row.supplier]));
  const products = new Map(data.products.map(row => [row.id, new Set(row.supplier ? [row.supplier] : [])]));
  const batchSources = new Map();
  const lots = new Map(data.lots.map(row => [row.id, row]));
  for (const receipt of data.receipts.filter(row => row.status === 'done' && row.supplier)) {
    for (const line of receipt.lines.filter(row => row.quantity > 0)) {
      products.get(line.product)?.add(receipt.supplier);
      if (lots.get(line.batch)?.product !== line.product) continue;
      const sources = batchSources.get(line.batch) || new Set();
      sources.add(receipt.supplier);
      batchSources.set(line.batch, sources);
    }
  }
  return { products, lots: new Map(data.lots.map(lot => {
    const sources = batchSources.get(lot.id);
    const supplier = sources ? (sources.size === 1 ? sources.values().next().value : '') : defaults.get(lot.product);
    return [lot.id, lot.supplier || supplier || ''];
  })) };
}

function issueReservations(data, exclude) {
  const held = heldReservations(data);
  const outgoing = new Map();
  for (const row of [...data.disposal, ...data.supplierReturns]) {
    if (row.id === exclude || !['pending', 'approved'].includes(row.status)) continue;
    for (const line of issueLines(row)) {
      const key = issueKey(line.lot, line.area);
      outgoing.set(key, qty((outgoing.get(key) || 0) + line.quantity));
    }
  }
  return { held, outgoing };
}

function stockForIssue(lot, area, { held, outgoing }) {
  return qty(lot[area] - (outgoing.get(issueKey(lot.id, area)) || 0) - (area === 'floor' ? held.get(lot.id) || 0 : 0));
}

function issuePosition(data, lot, area) {
  const id = lotPosition(lot, area);
  return data.positions.find(row => row.id === id && row.area === area)?.id;
}

function issueLots(data, user, suppliers) {
  const reserved = issueReservations(data);
  const areas = user?.role === 'floor' ? ['floor'] : stockAreas;
  return data.lots.map(lot => {
    const sources = areas.flatMap(area => {
      const position = issuePosition(data, lot, area);
      const available = stockForIssue(lot, area, reserved);
      return position && available > 0 ? [{ area, position, available }] : [];
    });
    return { ...lot, ...(suppliers ? { supplier: suppliers.get(lot.id) } : {}), sources };
  });
}

const storageOccupied = (data, position) => sum(data.lots.filter(row => row.location === position), row => row.storage);
const activeCountStatuses = ['open', 'pending', 'recount', 'awaitingApproval'];
const canOpenCount = (data, position) => active(position) && !data.counts.some(row => row.position === position.id &&
  activeCountStatuses.includes(row.status));
const lotsAt = (data, position) => data.lots.filter(lot => lotPosition(lot, position.area) === position.id);
const countLines = (data, position) => lotsAt(data, position)
  .map(lot => ({ lot: lot.id, product: lot.product, book: lot[position.area], version: lot.version, actual: null, reason: '' }));

function countView(row, canReview) {
  const { lines, returnNote, ...details } = row;
  const showBook = canReview && !['open', 'recount'].includes(row.status);
  return { ...details, ...(canReview && returnNote ? { returnNote } : {}), lines: lines.map(line => {
    const { lot, product, actual, book, reason } = line;
    return showBook ? { lot, product, actual, book, reason } : { lot, product, actual };
  }) };
}

function countLots(data, row, message) {
  const lots = new Map(lotsAt(data, { id: row.position, area: row.area }).map(lot => [lot.id, lot]));
  const snapshots = new Map(row.lines.map(line => [line.lot, line]));
  check([...lots.values()].every(lot => lot[row.area] === 0 || snapshots.has(lot.id)), message, 409);
  return row.lines.map(line => {
    const lot = lots.get(line.lot);
    check(lot && lot.version === line.version && lot[row.area] === line.book, message, 409);
    return lot;
  });
}

const posProducts = (data, lots) => data.products.filter(active).map(({ cost, supplier, safety, rate, ...product }) => ({
  ...product, available: qty(sum(lots.filter(row => row.product === product.id && daysLeft(row.expiry) > 0), row => row.floor))
}));
const pending = data => data.purchaseOrders.filter(row => row.status === 'pending').length +
  data.disposal.filter(row => row.status === 'pending').length + data.payments.filter(row => row.status === 'pending').length +
  data.supplierReturns.filter(row => row.status === 'pending').length + data.returns.filter(row => row.status === 'pending').length;

function shiftDetails(data, row) {
  const invoices = reportInvoices(data).filter(item => item.shift === row.id);
  const refunds = data.returns.filter(item => item.shift === row.id && item.status === 'done');
  const totals = Object.fromEntries(['cash', 'qr', 'card', 'wallet'].map(method => [method, sum(invoices.filter(item => item.method === method), item => item.total)]));
  return { ...row, totals, transactions: invoices.length, pointDiscount: sum(invoices, item => item.pointDiscount),
    expected: row.opening + totals.cash - sum(refunds, item => item.cashRefund ?? item.refund) };
}

const views = {
  dashboard(data, user) {
    const perms = data.permissions[user.role];
    const management = perms.includes('reports');
    const stock = perms.includes('stock');
    const invoices = management ? reportInvoices(data) : user.role === 'cashier' ? userInvoices(data, user).filter(row => row.status === 'paid') : [];
    const audit = perms.includes('audit') ? data.audit.slice(0, 6).map(({ old, next, ip, ...entry }) => entry) : [];
    const turnover = Array.from({ length: 7 }, (_, index) => {
      const date = day(index - 6);
      const sales = invoices.filter(row => vietnamDate(row.date) === date);
      const refund = sum(data.returns.filter(row => row.status === 'done' && vietnamDate(row.completedAt || row.date) === date &&
        (management || row.by === user.id)), row => row.refund);
      return { date, amount: sum(sales, row => row.total) - refund, count: sales.length };
    });
    const today = turnover.at(-1);
    return {
      dates: day(), turnover, today, yesterday: turnover.at(-2), audit,
      notifications: data.notifications.filter(item => item.role === user.role).slice(0, 8)
        .map(item => ({ id: item.id, date: item.date, text: item.text, unread: !item.readBy.includes(user.id) })),
      invoices: [...invoices].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6).map(({ id, date, total, method, status, member }) => ({ id, date, total, method, status, member })),
      members: management ? data.members.map(({ id, name }) => ({ id, name })) : [],
      stats: { sales: management || user.role === 'cashier', products: management || stock ? data.products.filter(active).length : null,
        due: management || stock ? data.lots.filter(row => row.storage + row.floor > 0 && daysLeft(row.expiry) > 0 && daysLeft(row.expiry) <= 5).length : null,
        expired: management || stock ? data.lots.filter(row => row.storage + row.floor > 0 && daysLeft(row.expiry) <= 0).length : null,
        awaiting: perms.includes('po.approve') ? pending(data) : null,
        users: perms.includes('users') ? data.users.filter(active).length : null },
      workload: {
        pos: perms.includes('pos') ? data.held.filter(row => row.cashier === user.id).length : undefined,
        fefo: perms.includes('fefo') ? data.transfers.filter(row => ['pending', 'picked'].includes(row.status)).length : undefined,
        counts: perms.includes('counts') ? data.counts.filter(row => activeCountStatuses.includes(row.status)).length : undefined,
        countApprovals: perms.includes('counts') && perms.includes('counts.approve') ?
          data.counts.filter(row => row.status === 'awaitingApproval').length : undefined,
        po: perms.includes('po') ? data.purchaseOrders.filter(row => row.status === 'pending').length : undefined,
        finance: perms.includes('finance') ? data.payments.filter(row => row.status === 'pending').length : undefined,
        complaints: perms.includes('complaints') ? data.complaints.filter(row => row.status !== 'done').length : undefined,
        promotions: perms.includes('promotions') ? data.promotions.filter(row => row.status === 'exhausted' ||
          active(row) && row.used / row.budget * 100 >= (row.warningAt || 80)).length : undefined
      }
    };
  },
  pos(data, user) {
    const reserved = heldReservations(data);
    const lots = data.lots.filter(row => row.floor > (reserved.get(row.id) || 0)).map(({ id, product, floor, expiry, version }) =>
      ({ id, product, floor: qty(floor - (reserved.get(id) || 0)), expiry, version }));
    return { products: posProducts(data, lots), categories: data.categories, shift: openShift(data, user) || null,
      held: data.held.filter(row => row.cashier === user.id), crossRules: data.crossRules.filter(active), lots,
      markdowns: data.markdowns.filter(active), promotions: data.promotions.filter(active) };
  },
  catalog: data => ({ products: data.products, categories: data.categories, suppliers: shortSuppliers(data), traded: tradedProducts(data) }),
  scales: data => ({ products: data.products.filter(row => row.plu && active(row)).map(({ id, name, plu, units }) => ({ id, name, plu, units })), scale: data.scale }),
  stock: data => ({ lots: data.lots, products: productInfo(data), positions: simplePositions(data) }),
  planogram: data => ({ positions: data.positions, products: productInfo(data), lots: data.lots }),
  receipts(data) {
    const links = supplierLinks(data);
    const positions = data.positions.filter(row => row.area === 'storage' && active(row)).map(({ id, product, area, status, capacity }) => ({
      id, product, area, status, free: qty(capacity - storageOccupied(data, id))
    })).filter(row => row.free > 0);
    // QT-06: form nhập kho hiện trực quan R3 (sức chứa, lượng đang chiếm từng vị trí kho) và nhóm hàng NCC cung cấp (Bảng 3.18).
    const storage = data.positions.filter(row => row.area === 'storage').map(row => ({ id: row.id, product: row.product,
      status: row.status, capacity: row.capacity, used: storageOccupied(data, row.id) }));
    return { receipts: data.receipts, positions, storage,
      suppliers: shortSuppliers(data).map(row => ({ ...row, categories: data.suppliers.find(item => item.id === row.id).categories || [] })),
      products: productInfo(data).map(row => ({ ...row, suppliers: [...links.products.get(row.id)] })),
      lots: data.lots.map(({ id, product, location, expiry, manufactured }) => ({ id, product, location, expiry, manufactured, supplier: links.lots.get(id) })),
      orders: data.purchaseOrders.filter(row => ['sent', 'partial'].includes(row.status)) };
  },
  fefo: data => ({ rows: data.transfers, products: productInfo(data), positions: simplePositions(data), needs: shelfNeeds(data),
    targets: [...new Set(fefoPlan(data).map(row => row.target))] }),
  counts(data, user) {
    const permissions = data.permissions[user.role];
    const canReview = permissions.includes('counts.review') || permissions.includes('counts.approve');
    return { rows: data.counts.map(row => countView(row, canReview)),
    products: productInfo(data), lots: simpleLots(data), positions: simplePositions(data).filter(position =>
      canOpenCount(data, position) && lotsAt(data, position).some(lot => lot[position.area] > 0)) };
  },
  disposal: (data, user) => ({ rows: data.disposal, lots: issueLots(data, user), products: productInfo(data) }),
  supplierReturns: (data, user) => ({ rows: data.supplierReturns, lots: issueLots(data, user, supplierLinks(data).lots),
    products: productInfo(data), suppliers: shortSuppliers(data) }),
  suppliers: data => ({ rows: data.suppliers, categories: data.categories.map(({ id, name }) => ({ id, name })) }),
  // Màn hình đề xuất cần thêm nhóm hàng của từng NCC để lọc "Tính đề xuất ngay"; không đổi shortSuppliers dùng chung.
  proposals: data => ({ rows: data.proposals, predictions: predictions(data), missing: missingData(data), manualItems: manualItems(data), products: productInfo(data),
    suppliers: shortSuppliers(data).map(row => ({ ...row, categories: data.suppliers.find(item => item.id === row.id).categories || [] })), categories: data.categories.filter(active).map(({ id, name }) => ({ id, name })), defaultVatPercent: DEFAULT_VAT_PERCENT }),
  // Đặc tả QT-10: danh sách chờ duyệt sắp xếp theo thời gian gửi duyệt (cũ trước).
  po: data => ({ rows: [...data.purchaseOrders].sort((a, b) => String(a.submittedAt || a.date).localeCompare(String(b.submittedAt || b.date))),
    products: productInfo(data), suppliers: shortSuppliers(data),
    limits: data.suppliers.map(({ id, debt, limit }) => ({ id, debt, limit })) }),
  markdown: data => ({ rows: data.markdowns, categories: data.categories, products: productInfo(data) }),
  promotions: data => ({ rows: data.promotions, categories: data.categories, tiers: data.tiers, products: productInfo(data) }),
  crossSell: data => ({ rows: data.crossRules, products: productInfo(data) }),
  members: data => ({ rows: data.members, tiers: data.tiers, vouchers: data.vouchers,
    history: reportInvoices(data).filter(row => row.member).map(({ id, date, total, member }) => ({ id, date, total, member })) }),
  complaints: data => ({ rows: data.complaints, members: data.members.map(({ id, name, phone }) => ({ id, name, phone })),
    suppliers: shortSuppliers(data), invoices: reportInvoices(data).filter(row => row.member).map(({ id, member, date }) => ({ id, member, date })) }),
  finance: data => ({ rows: data.payments, suppliers: data.suppliers, receipts: data.receipts.map(({ lines, ...receipt }) => receipt) }),
  invoices: (data, user) => ({ rows: [...userInvoices(data, user)].sort((a, b) => b.date.localeCompare(a.date)) }),
  returns: (data, user) => ({ rows: data.returns.filter(row => user.role !== 'cashier' || row.by === user.id),
    invoices: userInvoices(data, user).filter(row => row.status === 'paid' && daysLeft(vietnamDate(row.date)) >= -7) }),
  shifts: (data, user) => ({ rows: data.shifts.filter(row => user.role !== 'cashier' || row.cashier === user.id).map(row => shiftDetails(data, row)) }),
  reports: data => ({ invoices: reportInvoices(data), products: productInfo(data), members: data.members, tiers: data.tiers,
    returns: data.returns.filter(row => row.status === 'done'), lots: data.lots, stockEvents: data.audit
      .filter(row => /^(receipts|fefo|disposal|supplierReturns)\./.test(row.action) ||
        ['counts.review', 'counts.approve'].includes(row.action) && row.next?.status === 'done')
      .map(({ date, action, record }) => ({ date, action, record })) }),
  users: data => ({ rows: secureUsers(data.users), permissions: data.permissions, roles, rights, countPermissionRoles }),
  audit: data => ({ rows: data.audit })
};

function shelfNeeds(data) {
  return data.positions.filter(row => row.area === 'floor' && row.product && active(row)).map(row => ({
    position: row.id, product: row.product, current: qty(sum(data.lots.filter(lot => lot.shelf === row.id && daysLeft(lot.expiry) > 0), lot => lot.floor)),
    occupied: qty(sum(data.lots.filter(lot => lot.shelf === row.id), lot => lot.floor)),
    min: row.min, max: row.max, capacity: row.capacity
  })).filter(row => row.current <= row.min);
}

// Giả định (Word không nêu con số cụ thể): N ngày bán gần nhất, chu kỳ đặt hàng và VAT mặc định.
const RUN_RATE_DAYS = 30;
const ORDER_CYCLE_DAYS = 7;
const DEFAULT_VAT_PERCENT = 10;

const supplierOf = (data, product) => data.suppliers.find(row => row.id === product.supplier && active(row));
// Chỉ trừ phiếu xuất hủy của lô còn hạn: lô hết hạn đã bị loại khỏi tồn khả dụng từ trước.
const pendingDisposal = (data, product) => sum(data.disposal.filter(row => row.status === 'pending').flatMap(issueLines)
  .filter(line => data.lots.some(lot => lot.id === line.lot && lot.product === product && daysLeft(lot.expiry) > 0)), line => line.quantity);
const orderTotal = (lines, vatPercent, shipping) => {
  const subtotal = Math.round(sum(lines, line => line.quantity * line.cost));
  const vat = Math.round(subtotal * vatPercent / 100);
  return { subtotal, vat, total: subtotal + vat + shipping };
};
const orValue = (value, fallback) => value === undefined || value === null || value === '' ? fallback : value;
// Mã hiển thị của đơn: số PO khi đã duyệt; khi đang chờ duyệt dùng mã phiếu đề xuất gốc.
const poRef = row => row.poNo || row.proposal || row.id;
// Tên trạng thái đơn/phiếu mua hàng dùng trong thông báo lỗi gửi người dùng.
const statusLabel = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Bị từ chối', sent: 'Đã gửi',
  partial: 'Nhập một phần', done: 'Hoàn tất', closed: 'Đã đóng', cancelled: 'Đã hủy' };
// Số PO chính thức: cấp tuần tự khi duyệt (PO-003, PO-004, …), chỉ tính các số dạng PO-nnn.
function nextPoNo(data) {
  const used = data.purchaseOrders.map(row => /^PO-(\d{3})$/.exec(row.poNo || row.id)).filter(Boolean).map(match => Number(match[1]));
  return 'PO-' + String(Math.max(0, ...used) + 1).padStart(3, '0');
}
// Số lượng đặt hợp lệ nhỏ nhất đáp ứng nhu cầu: không thấp hơn số lượng tối thiểu và luôn là bội số của quy cách đóng gói.
// Ví dụ quy cách 6, tối thiểu 100, cần 20 → 102 (không phải 100, vì 100 không chia hết cho 6 và sẽ bị chặn khi gửi duyệt).
function roundOrder(need, pack, moq) {
  return qty(Math.ceil(qty(Math.max(need, moq) / pack) - 1e-9) * pack);
}
function orderRule(line, quantity) {
  const pack = line.pack || 1;
  const moq = line.moq || 1;
  check(quantity >= moq, 'Số lượng đặt của ' + line.product + ' thấp hơn số lượng đặt tối thiểu ' + moq + '.');
  check(Math.abs(quantity / pack - Math.round(quantity / pack)) < 1e-9,
    'Số lượng đặt của ' + line.product + ' phải là bội số của quy cách đóng gói ' + pack + '.');
}

function missingData(data) {
  return data.products.filter(active).flatMap(product => {
    const supplier = supplierOf(data, product);
    if (!supplier) return [{ product: product.id, reason: 'Chưa gán nhà cung cấp đang hoạt động' }];
    if (!(supplier.lead > 0)) return [{ product: product.id, reason: 'Thiếu Lead Time của nhà cung cấp' }];
    return [];
  });
}

function predictions(data) {
  const recent = reportInvoices(data).filter(invoice => vietnamDate(invoice.date) >= day(1 - RUN_RATE_DAYS));
  const soldOf = new Map(data.products.filter(active).map(product => [product.id, sum(recent.flatMap(invoice => invoice.lines)
    .filter(line => line.product === product.id && !line.gift), line => line.base)]));
  // Đặc tả Smart ROP (dòng phụ, bước 2): chưa có dữ liệu bán thì dùng Run-rate trung bình của mặt hàng cùng nhóm đã có dữ liệu,
  // không có thì dùng Run-rate mặc định. Hàng tặng (line.gift) không tính vào tốc độ tiêu thụ.
  const fallbackRate = product => {
    const peers = data.products.filter(row => row.id !== product.id && row.category === product.category && soldOf.get(row.id) > 0);
    return peers.length ? sum(peers, row => soldOf.get(row.id) / RUN_RATE_DAYS) / peers.length : product.rate;
  };
  return data.products.filter(active).flatMap(product => {
    const supplier = supplierOf(data, product);
    if (!supplier || !(supplier.lead > 0)) return [];
    const observed = soldOf.get(product.id);
    const rate = observed ? qty(observed / RUN_RATE_DAYS) : qty(fallbackRate(product));
    const stock = Math.max(0, qty(available(data, product.id) - pendingDisposal(data, product.id)));
    const incoming = sum(data.purchaseOrders.filter(row => ['approved', 'sent', 'partial'].includes(row.status))
      .flatMap(row => row.lines).filter(row => row.product === product.id), row => row.quantity - row.received);
    const rop = Math.ceil(rate * supplier.lead + product.safety);
    const target = rop + ORDER_CYCLE_DAYS * rate;
    // Đặc tả 2.3.2.11 bước 7: chỉ mặt hàng có tồn khả dụng (gồm hàng đang về) <= ROP mới cần đặt bổ sung.
    // Mặt hàng còn trên ROP hiển thị "Đủ tồn", số lượng đề xuất 0 (Hình 3.19).
    const belowRop = stock + incoming <= rop;
    const need = belowRop ? Math.max(0, target - stock - incoming) : 0;
    const pack = supplier.pack || 1;
    const moq = supplier.moq || 1;
    const suggested = need > 0 ? roundOrder(need, pack, moq) : 0;
    const open = data.purchaseOrders.find(row => row.status === 'pending' && row.lines.some(line => line.product === product.id));
    const draft = data.proposals.find(row => row.status === 'draft' && row.lines.some(line => line.product === product.id));
    return [{ product: product.id, supplier: supplier.id, stock, incoming, rate, estimated: !observed, lead: supplier.lead,
      safety: product.safety, rop, target: qty(target), pack, moq, belowRop, suggested, cost: product.cost,
      pendingOrder: open ? poRef(open) : '', draftRef: draft ? draft.id : '' }];
  });
}

const actions = {};
function register(name, permission, work) {
  actions[name] = { permission, work };
}

register('catalog.category', 'catalog.write', (data, args) => {
  const parent = args.parent || '';
  const state = status(args.status);
  let depth = 1;
  for (let ancestor = parent; ancestor;) {
    check(ancestor !== args.id && depth < 3, 'Danh mục chỉ được phép có tối đa ba cấp.');
    const parentRow = find(data.categories, ancestor, 'Danh mục cha');
    check(ancestor !== parent || state === 'inactive' || active(parentRow), 'Danh mục cha đã ngừng hoạt động.');
    ancestor = parentRow.parent;
    depth++;
  }
  const descendants = (key) => Math.max(0, ...data.categories.filter(row => row.parent === key).map(row => 1 + descendants(row.id)));
  check(!args.id || depth + descendants(args.id) <= 3, 'Danh mục con sẽ vượt quá ba cấp.');
  const name = str(args.name, 'Tên danh mục');
  check(!data.categories.some(row => row.id !== args.id && row.name.toLowerCase() === name.toLowerCase()), 'Tên danh mục đã tồn tại.');
  const row = edit(data.categories, args, { name, parent, status: state }, 'DM');
  if (state === 'inactive') {
    const deactivateChildren = (key) => {
      for (const child of data.categories.filter(item => item.parent === key)) {
        child.status = 'inactive';
        deactivateChildren(child.id);
      }
    };
    deactivateChildren(row.id);
  }
  return row;
});

register('catalog.product', 'catalog.write', (data, args) => {
  const category = find(data.categories, args.category, 'Danh mục');
  const supplierRow = find(data.suppliers, args.supplier, 'Nhà cung cấp');
  const existing = args.id ? find(data.products, args.id, 'Sản phẩm') : null;
  const state = status(args.status);
  check(active(category) || existing?.category === args.category && state === 'inactive', 'Danh mục đã ngừng hoạt động.');
  check(active(supplierRow) || existing?.supplier === args.supplier && state === 'inactive', 'Nhà cung cấp đã ngừng hoạt động.');
  check((supplierRow.categories || []).includes(args.category),
    'Nhà cung cấp ' + supplierRow.name + ' chưa được khai báo cung cấp nhóm hàng này. Hãy thêm nhóm hàng vào nhà cung cấp trước.');
  const plu = str(args.plu, 'PLU', false, 40);
  const units = list(args.units, 'Đơn vị').map(row => ({ name: str(row.name, 'Tên đơn vị', true, 60),
    factor: amount(row.factor, 'Hệ số', 1), barcode: str(row.barcode, 'Mã vạch', true, 40), price: money(row.price, 'Giá bán', 1) }));
  check(units[0].factor === 1, 'Đơn vị cơ sở phải có hệ số 1.');
  check(units.slice(1).every(unit => unit.factor > 1), 'Đơn vị quy đổi phải có hệ số lớn hơn 1.');
  check(new Set(units.map(row => row.name.toLowerCase())).size === units.length, 'Tên đơn vị tính không được trùng nhau.');
  const factorChanged = existing && (existing.units.length !== units.length || existing.units.some((unit, index) => unit.factor !== units[index]?.factor));
  const unitChangeReason = factorChanged && tradedProducts(data).includes(existing.id)
    ? str(args.unitChangeReason, 'Lý do điều chỉnh hệ số quy đổi', true) : str(args.unitChangeReason, 'Lý do điều chỉnh hệ số quy đổi', false);
  check(new Set(units.map(row => row.barcode)).size === units.length &&
    !data.products.some(row => row.id !== args.id && (plu && row.plu === plu ||
      row.units.some(unit => units.some(other => other.barcode === unit.barcode)))), 'Mã vạch hoặc PLU đã tồn tại.');
  const name = str(args.name, 'Tên sản phẩm');
  const scaleDirty = Boolean(plu || existing?.plu) && (!existing || existing.plu !== plu || existing.name !== name ||
    existing.status !== state || existing.units[0]?.name !== units[0].name || existing.units[0]?.price !== units[0].price);
  if (existing && existing.supplier !== args.supplier) {
    const { lots } = supplierLinks(data);
    for (const lot of data.lots.filter(row => row.product === existing.id && !row.supplier)) {
      if (lots.get(lot.id)) lot.supplier = lots.get(lot.id);
    }
  }
  const savedProduct = edit(data.products, args, { name, brand: str(args.brand, 'Thương hiệu', false),
    category: args.category, supplier: args.supplier, plu, units, status: state, safety: amount(args.safety, 'Tồn an toàn', 0),
    rate: amount(args.rate, 'Tốc độ bán', 0), cost: money(args.cost, 'Giá vốn'), markdown: args.markdown === true,
    ...(unitChangeReason ? { unitChangeReason } : {}),
    emoji: existing?.emoji || '📦' }, 'SP');
  if (scaleDirty && data.scale) data.scale.status = 'waiting';
  return savedProduct;
});

register('scales.sync', 'scales.sync', (data) => {
  data.scale = { id: 'PLU', date: now(), version: data.scale.version + 1, status: 'done' };
  return data.scale;
});

register('planogram.save', 'planogram.write', (data, args) => {
  const code = str(args.code, 'Tọa độ vị trí', true, 40).toUpperCase();
  check(/^[A-Z]+-[A-Z]\d+-T\d+$/.test(code), 'Nhập tọa độ dạng KHO-A01-T1 hoặc KE-D01-T2.');
  const area = select(args.area, ['storage', 'floor'], 'Phân vùng');
  const product = args.product || '';
  if (product) find(data.products, product, 'Sản phẩm');
  check(area !== 'floor' || product, 'Chọn SKU trưng bày.');
  const capacity = amount(args.capacity, 'Sức chứa');
  const min = area === 'floor' ? amount(args.min, 'Tồn tối thiểu', 0) : 0;
  const max = area === 'floor' ? amount(args.max, 'Tồn tối đa', min) : 0;
  check(max <= capacity, 'Tồn tối đa vượt sức chứa.');
  check(!data.positions.some(row => row.id === code && row.id !== args.id), 'Mã vị trí đã tồn tại.');
  if (args.id) {
    const existing = find(data.positions, args.id, 'Vị trí');
    const occupied = sum(data.lots.filter(lot => (area === 'floor' ? lot.shelf : lot.location) === args.id), lot => lot[area]);
    check(existing.id === code && existing.area === area, 'Mã và vùng của vị trí đã tạo được giữ cố định.');
    check(!occupied || (existing.product === product && capacity >= occupied && status(args.status) === 'active'),
      'Cần di chuyển hàng trước khi thay đổi SKU, giảm sức chứa hoặc ngừng vị trí này.');
    return edit(data.positions, args, { product, capacity, min, max, status: status(args.status) }, 'VT');
  }
  const row = { id: code, area, product, capacity, min, max, status: status(args.status) };
  data.positions.push(row);
  return row;
});

// Nhà cung cấp phải khai báo ít nhất một nhóm hàng; sản phẩm chỉ được gán vào nhóm hàng đã khai báo.
const supplierCategories = (data, input) => {
  check(Array.isArray(input) && input.length > 0, 'Nhà cung cấp phải có ít nhất một nhóm hàng cung cấp.');
  const keys = [...new Set(input)];
  keys.forEach(key => find(data.categories, key, 'Nhóm hàng'));
  return keys;
};

register('suppliers.save', 'suppliers.write', (data, args) => {
  const categories = supplierCategories(data, args.categories);
  if (args.id) {
    const blocked = data.products.filter(row => row.supplier === args.id && !categories.includes(row.category));
    check(!blocked.length, 'Không thể bỏ nhóm hàng đang dùng: ' + blocked.map(row => row.id + ' ' + row.name).join('; ') +
      '. Hãy chuyển các sản phẩm này sang nhà cung cấp khác trước.');
  }
  return edit(data.suppliers, args, {
    name: str(args.name, 'Tên nhà cung cấp'), phone: str(args.phone, 'Điện thoại', false, 25),
    email: str(args.email, 'Email', false, 120), bank: str(args.bank, 'Thông tin ngân hàng', false),
    lead: amount(args.lead, 'Lead time', 1), limit: money(args.limit, 'Hạn mức'), status: status(args.status),
    pack: amount(orValue(args.pack, 1), 'Quy cách đóng gói', 0.001), moq: amount(orValue(args.moq, 1), 'Số lượng đặt tối thiểu', 0.001),
    debt: data.suppliers.find(row => row.id === args.id)?.debt || 0, categories
  }, 'NCC');
});

// Nhóm hàng NCC khai báo cung cấp (Bảng 3.18). Nhập sai NCC sẽ ghi công nợ cho nhầm đơn vị nên phải chặn.
const suppliedBy = (supplier, product) => (supplier.categories || []).includes(product.category);
// Lỗi ở một dòng lô: thêm "Dòng n · SKU" vào đầu thông báo để Nhân viên kho biết sửa dòng nào.
function onLine(index, product, work) {
  try { return work(); } catch (error) {
    if (error.status) error.message = 'Dòng ' + (index + 1) + (product ? ' · ' + product : '') + ': ' + error.message;
    throw error;
  }
}

// QT-06 / use case Nhập kho hàng hóa theo lô (sơ đồ tuần tự 3.12): kiểm quyền → kiểm PO → kiểm từng dòng lô (sản phẩm, lô,
// NSX/EXP, vị trí, sức chứa) → tạo phiếu, tạo/tăng tồn lô → cập nhật trạng thái PO → nhật ký. Một lỗi bất kỳ thì không ghi gì.
register('receipts.create', 'receipts.create', (data, args, user) => {
  const supplier = find(data.suppliers, args.supplier, 'Nhà cung cấp');
  check(active(supplier), supplier.name + ' đã ngừng giao dịch, không nhập kho được.');
  const doc = str(args.doc, 'Số chứng từ giao hàng', true, 50);
  // Biên bản hàng không đạt (BB-NH) dùng chung số chứng từ với phần hàng đạt của cùng chuyến giao, nên không tính là trùng.
  const used = data.receipts.find(row => row.supplier === supplier.id && row.doc === doc && !row.incident);
  check(!used, 'Chứng từ ' + doc + ' của ' + supplier.name + ' đã được nhập ở phiếu ' + (used?.id || '') + '. Kiểm tra lại số chứng từ.');
  const due = date(args.due, 'Hạn thanh toán');
  check(due >= day(), 'Hạn thanh toán không được trước ngày nhập kho.');
  const po = args.po ? find(data.purchaseOrders, args.po, 'Đơn đặt hàng') : null;
  if (po) {
    check(['sent', 'partial'].includes(po.status), 'Đơn ' + poRef(po) + ' đang ở trạng thái "' + (statusLabel[po.status] || po.status) +
      '": chỉ nhập được đơn đã gửi NCC hoặc đang nhập một phần.', 409);
    check(po.supplier === supplier.id, 'Đơn ' + poRef(po) + ' thuộc nhà cung cấp khác.');
  }
  const { lots: suppliersByLot } = supplierLinks(data);
  const lines = list(args.lines, 'Chi tiết lô hàng').map((line, index) => onLine(index, line?.product, () => {
    const product = find(data.products, line.product, 'Sản phẩm');
    check(active(product), product.name + ' đang ngừng kinh doanh.');
    check(suppliedBy(supplier, product), product.name + ' không thuộc nhóm hàng ' + supplier.name + ' cung cấp.');
    const batch = str(line.batch, 'Mã lô', true, 30).toUpperCase();
    const manufactured = date(line.manufactured, 'Ngày sản xuất');
    const expiry = date(line.expiry, 'Hạn sử dụng');
    // Ràng buộc R2 (Bảng 3.36): EXP > NSX. Hàng quá hạn không nhập kho mà lập biên bản hàng không đạt (dòng sự kiện phụ bước 2).
    check(manufactured <= day(), 'Ngày sản xuất ' + manufactured + ' sau ngày hôm nay.');
    check(expiry > manufactured, 'Hạn sử dụng phải sau ngày sản xuất (EXP > NSX).');
    check(expiry > day(), 'Lô ' + batch + ' đã hết hạn (HSD ' + expiry + '). Không nhập kho; dùng "Hàng không đạt" để lập biên bản.');
    const place = find(data.positions, line.location, 'Vị trí lưu trữ');
    check(place.area === 'storage', place.id + ' là vị trí quầy kệ; hàng nhập phải vào vị trí kho lưu trữ.');
    check(active(place), 'Vị trí ' + place.id + ' đang ngừng sử dụng.');
    check(!place.product || place.product === product.id, 'Vị trí ' + place.id + ' dành riêng cho ' + place.product + '.');
    const quantity = amount(line.quantity, 'Lượng thực nhận');
    const declared = amount(line.declared, 'Lượng theo chứng từ', 0);
    const cost = money(line.cost, 'Đơn giá nhập', 1);
    const ordered = po ? po.lines.find(row => row.product === product.id) : null;
    if (po) {
      check(ordered, product.name + ' không có trong đơn ' + poRef(po) + '.');
      const left = qty(ordered.quantity - ordered.received);
      check(quantity <= left, 'Thực nhận ' + quantity + ' vượt lượng còn lại ' + left + ' của đơn ' + poRef(po) + '.');
    }
    // Đối chiếu chứng từ / PO (dòng sự kiện phụ bước 3): lệch số lượng hoặc đơn giá khác PO thì bắt buộc ghi lý do đã thống nhất với NCC.
    const priceChanged = Boolean(ordered && cost !== ordered.cost);
    const reason = str(line.reason, quantity !== declared ? 'Lý do chênh lệch (thực nhận ' + quantity + ' ≠ chứng từ ' + declared + ')'
      : 'Lý do đơn giá khác giá PO ' + ordered?.cost, quantity !== declared || priceChanged);
    // Ràng buộc R3 (Bảng 3.37): tổng tồn tại một vị trí không vượt sức chứa tối đa.
    const occupied = storageOccupied(data, place.id);
    check(qty(occupied + quantity) <= place.capacity, 'Vị trí ' + place.id + ' còn trống ' + qty(place.capacity - occupied) + '/' +
      place.capacity + ', không đủ chứa ' + quantity + '. Chọn vị trí khác hoặc tách lô.');
    const existing = data.lots.find(row => row.id === batch);
    check(!existing || (existing.product === product.id && existing.location === place.id && existing.expiry === expiry &&
      existing.manufactured === manufactured), 'Mã lô ' + batch + ' đã có (' + (existing?.product || '') + ', vị trí ' +
      (existing?.location || '') + ', NSX ' + (existing?.manufactured || '') + ', HSD ' + (existing?.expiry || '') +
      ') khác thông tin đang nhập. Kiểm tra lại mã lô trên bao bì.');
    // Lô đã có chỉ được nhập thêm từ đúng nhà cung cấp đã giao lô (để xuất trả và cấn trừ công nợ đúng NCC).
    if (existing) check((existing.supplier || suppliersByLot.get(batch)) === supplier.id, 'Mã lô thuộc nhà cung cấp khác hoặc chưa xác định được ' +
      'nguồn nhập: lô ' + batch + ' không phải của ' + supplier.name + '.');
    if (ordered) ordered.received = qty(ordered.received + quantity);
    if (existing) { existing.supplier = supplier.id; tracked(existing, 'storage', quantity); }
    else data.lots.push({ id: batch, product: product.id, supplier: supplier.id, location: place.id, shelf: '', expiry, manufactured,
      storage: quantity, floor: 0, received: day(), version: 1 });
    return { product: product.id, batch, quantity, declared, cost, reason, location: place.id, expiry, manufactured };
  }));
  // Nhập theo PO làm đổi lượng còn lại của đơn: tăng phiên bản để thao tác đóng đơn mở từ trước bị khóa lạc quan chặn.
  if (po) Object.assign(po, { status: po.lines.every(row => row.received === row.quantity) ? 'done' : 'partial', version: (po.version || 1) + 1 });
  const total = Math.round(sum(lines, row => row.cost * row.quantity));
  // Ràng buộc CSDL NhaCungCap: congNoHienTai <= hanMucCongNo. Nhập kho làm tăng công nợ nên không được vượt hạn mức.
  check(supplier.debt + total <= supplier.limit, 'Phiếu nhập làm công nợ ' + supplier.name + ' vượt hạn mức ' +
    supplier.limit + ' ₫. Hãy thanh toán bớt công nợ hoặc điều chỉnh hạn mức trước khi nhập.');
  supplier.debt += total;
  // poNo: số PO chính thức để nhân viên kho đối chiếu với chứng từ NCC (phiếu cũ không có trường này thì hiển thị mã đơn).
  return post(data.receipts, 'PN', { supplier: supplier.id, po: po?.id || '', poNo: po?.poNo || '', doc, due, lines, total, paid: 0, status: 'done', by: user.id });
});

register('receipts.incident', 'receipts.create', (data, args, user) => {
  const supplier = find(data.suppliers, args.supplier, 'Nhà cung cấp');
  const product = find(data.products, args.product, 'Sản phẩm');
  check(suppliedBy(supplier, product), product.name + ' không thuộc nhóm hàng ' + supplier.name + ' cung cấp.');
  const doc = str(args.doc, 'Số chứng từ giao hàng', true, 50);
  const incident = {
    product: product.id, batch: str(args.batch, 'Mã lô', true, 30).toUpperCase(), quantity: amount(args.quantity, 'Số lượng từ chối'),
    reason: str(args.reason, 'Tình trạng và phương án xử lý'), contact: str(args.contact, 'Đầu mối thông báo NCC')
  };
  const record = post(data.receipts, 'BB-NH', { supplier: supplier.id, doc, due: day(), total: 0, paid: 0, status: 'rejected',
    lines: [], incident, by: user.id });
  // Đặc tả 2.3.2.10 (dòng phụ bước 2): hàng không đạt thì lập biên bản và thông báo NCC để phối hợp xử lý. Hệ thống chưa có
  // kênh gửi NCC: ghi đầu mối NCC đã được báo và thông báo nội bộ cho NV mua hàng (người làm việc với NCC theo QT-10).
  notify(data, 'buyer', 'Hàng không đạt từ ' + supplier.name + ': ' + product.name + ', lô ' + incident.batch + ', SL ' +
    incident.quantity + '. Liên hệ ' + incident.contact + ' để phối hợp xử lý.', record.id);
  return record;
});

function fefoPlan(data, position) {
  const needs = shelfNeeds(data).filter(row => (!position || row.position === position) &&
    !data.transfers.some(order => ['pending', 'picked'].includes(order.status) &&
    order.lines.some(line => line.target === row.position)));
  const storage = new Set(data.positions.filter(row => row.area === 'storage' && active(row)).map(row => row.id));
  const outgoing = issueReservations(data);
  const lines = [];
  const reserved = new Map();
  for (const order of data.transfers.filter(row => row.status === 'pending')) {
    for (const line of order.lines) reserved.set(line.lot, (reserved.get(line.lot) || 0) + line.quantity);
  }
  for (const need of needs) {
    let remaining = qty(Math.min(need.max - need.current, need.capacity - need.occupied));
    const lots = data.lots.filter(row => row.product === need.product && storage.has(row.location) && daysLeft(row.expiry) > 0 &&
      (!row.floor || row.shelf === need.position))
      .sort((a, b) => a.expiry.localeCompare(b.expiry) || a.location.localeCompare(b.location));
    for (const lot of lots) {
      const quantity = qty(Math.min(remaining, stockForIssue(lot, 'storage', outgoing) - (reserved.get(lot.id) || 0)));
      if (quantity <= 0) continue;
      lines.push({ lot: lot.id, product: lot.product, expiry: lot.expiry, origin: lot.location, target: need.position, quantity });
      reserved.set(lot.id, (reserved.get(lot.id) || 0) + quantity);
      remaining = qty(remaining - quantity);
    }
  }
  return lines.sort((a, b) => a.origin.localeCompare(b.origin) || a.target.localeCompare(b.target) || a.expiry.localeCompare(b.expiry));
}

register('fefo.generate', 'fefo.pick', (data, args, user) => {
  const lines = fefoPlan(data, args.position);
  check(lines.length, 'Hiện chưa có kệ thiếu hàng có thể bổ sung từ kho.');
  return post(data.transfers, 'FEFO', { lines, status: 'pending', by: user.id });
});

register('fefo.pick', 'fefo.pick', (data, args, user) => {
  const row = find(data.transfers, args.id, 'Lệnh châm hàng');
  ensureStatus(row, 'pending');
  const reserved = issueReservations(data);
  row.lines.forEach((line, index) => {
    const lot = find(data.lots, line.lot, 'Lô hàng');
    line.picked = amount(args.quantities?.[index], 'Lượng thực lấy', 0);
    check(line.picked <= line.quantity && (line.picked === 0 || daysLeft(lot.expiry) > 0), 'Lượng lấy vượt yêu cầu hoặc lô đã hết hạn.');
    check(!line.picked || (lot.location === line.origin && line.picked <= stockForIssue(lot, 'storage', reserved)),
      'Vị trí hoặc tồn có thể lấy của lô đã thay đổi.', 409);
    line.pickReason = str(args.reasons?.[index], 'Lý do chênh lệch', line.picked !== line.quantity);
    tracked(lot, 'storage', -line.picked);
  });
  return Object.assign(row, { status: 'picked', picker: user.id });
});

register('fefo.shelve', 'fefo.shelve', (data, args, user) => {
  const row = find(data.transfers, args.id, 'Lệnh châm hàng');
  ensureStatus(row, 'picked');
  row.lines.forEach((line, index) => {
    const lot = find(data.lots, line.lot, 'Lô hàng');
    const target = find(data.positions, line.target, 'Kệ');
    line.placed = amount(args.quantities?.[index], 'Lượng thực xếp', 0);
    const occupied = sum(data.lots.filter(item => item.shelf === target.id), item => item.floor);
    check(line.placed <= line.picked && (!line.placed || daysLeft(lot.expiry) > 0 && active(target) &&
      target.product === lot.product && (!lot.floor || lot.shelf === target.id) && qty(occupied + line.placed) <= target.capacity),
    'Lượng xếp hoặc vị trí kệ không hợp lệ.');
    line.placeReason = str(args.reasons?.[index], 'Lý do chênh lệch', line.placed !== line.picked);
    if (line.placed) lot.shelf = target.id;
    tracked(lot, 'floor', line.placed);
    tracked(lot, 'storage', line.picked - line.placed);
  });
  return Object.assign(row, { status: 'done', shelver: user.id });
});

register('counts.create', 'counts.review', (data, args, user) => {
  const source = args.sourceCount ? find(data.counts, args.sourceCount, 'Phiếu kiểm kê') : null;
  if (source) {
    check(source.status === 'done' && !source.approver, 'Chỉ có thể mở lại từ phiếu đã chốt theo luồng cũ.');
  }
  const position = find(data.positions, source?.position || args.position, 'Vị trí');
  check(canOpenCount(data, position), 'Vị trí đã ngừng hoạt động hoặc có đợt kiểm kê chưa hoàn tất.');
  const lines = countLines(data, position);
  check(lines.some(line => line.book > 0), 'Vị trí này chưa có lô còn tồn để kiểm kê.');
  return post(data.counts, 'KK', { position: position.id, area: position.area, lines, status: 'open', by: user.id,
    version: 1, ...(source ? { sourceCount: source.id } : {}) });
});

register('counts.enter', 'counts.enter', (data, args, user) => {
  const row = find(data.counts, args.id, 'Phiếu kiểm kê');
  ensureStatus(row, 'open', 'recount');
  checkVersion(row, args.version, 'Phiếu kiểm kê');
  row.lines = row.lines.map((line, index) => ({ ...line, actual: amount(args.quantities?.[index], 'Lượng thực đếm', 0) }));
  Object.assign(row, { status: 'pending', counter: user.id, version: (row.version || 1) + 1 });
  notify(data, 'accountant', 'Phiếu kiểm kê ' + row.id + ' đã có kết quả kiểm đếm và đang chờ đối soát.', row.id);
  return countView(row, false);
});

function submitCount(data, args, user) {
  const row = find(data.counts, args.id, 'Phiếu kiểm kê');
  ensureStatus(row, 'pending');
  checkVersion(row, args.version, 'Phiếu kiểm kê');
  countLots(data, row, 'Tồn kho đã biến động. Hãy yêu cầu kiểm đếm lại.');
  row.lines = row.lines.map((line, index) => ({ ...line,
    reason: str(args.reasons?.[index], 'Giải trình chênh lệch của ' + line.lot, qty(line.actual - line.book) !== 0) }));
  delete row.returnNote;
  notify(data, 'manager', 'Phiếu kiểm kê ' + row.id + ' đang chờ phê duyệt điều chỉnh tồn kho.', row.id);
  return Object.assign(row, { status: 'awaitingApproval', reviewer: user.id, submittedAt: now(), version: (row.version || 1) + 1 });
}

register('counts.submit', 'counts.review', submitCount);

register('counts.review', 'counts.review', (data, args, user) => {
  const decision = select(args.decision, ['submit', 'done', 'recount'], 'Kết quả đối soát');
  // Các giao diện cũ gửi "done" hoặc "submit" qua counts.review.
  if (decision !== 'recount') return submitCount(data, args, user);

  const row = find(data.counts, args.id, 'Phiếu kiểm kê');
  ensureStatus(row, 'pending');
  checkVersion(row, args.version, 'Phiếu kiểm kê');
  const note = str(args.reason, 'Yêu cầu kiểm đếm lại');
  const lines = countLines(data, { id: row.position, area: row.area });
  delete row.returnNote;
  delete row.reviewer;
  delete row.counter;
  delete row.submittedAt;
  Object.assign(row, { lines, note, status: 'recount', version: (row.version || 1) + 1 });
  notify(data, 'warehouse', 'Phiếu kiểm kê ' + row.id + ' cần kiểm đếm lại.', row.id);
  return row;
});

register('counts.approve', 'counts.approve', (data, args, user) => {
  const row = find(data.counts, args.id, 'Phiếu kiểm kê');
  ensureStatus(row, 'awaitingApproval');
  checkVersion(row, args.version, 'Phiếu kiểm kê');
  const version = (row.version || 1) + 1;
  const decision = select(args.decision, ['approve', 'return'], 'Quyết định');
  if (decision === 'return') {
    row.returnNote = str(args.reason, 'Lý do trả về đối soát');
    notify(data, 'accountant', 'Quản lý đã trả phiếu kiểm kê ' + row.id + ' về để đối soát lại.', row.id);
    return Object.assign(row, { status: 'pending', version });
  }
  const lots = countLots(data, row, 'Tồn kho đã biến động. Hãy trả phiếu về kế toán để yêu cầu kiểm đếm lại.');
  const reserved = issueReservations(data);
  const adjustments = row.lines.map((line, index) => {
    const lot = lots[index];
    const difference = qty(line.actual - line.book);
    check(difference >= 0 || qty(stockForIssue(lot, row.area, reserved) + difference) >= 0,
      'Lô ' + line.lot + ' có lượng hàng đang giữ vượt số thực đếm. Hãy xử lý lượng đang giữ trước khi duyệt.', 409);
    return { lot, difference };
  });
  for (const { lot, difference } of adjustments) {
    if (difference) tracked(lot, row.area, difference);
  }
  return Object.assign(row, { status: 'done', approver: user.id, approvedAt: now(), version });
});

// Phiếu nhập và đơn giá nhập của một lô (để tính giá trị hàng trả và ưu tiên cấn trừ đúng phiếu); lô dữ liệu mẫu chưa có
// phiếu nhập thì lấy giá vốn sản phẩm. NCC nguồn của lô do supplierLinks quyết định.
function lotSource(data, lot) {
  const product = data.products.find(row => row.id === lot.product);
  const receipt = data.receipts.find(row => !row.incident && (row.lines || []).some(line => line.batch === lot.id));
  const line = receipt?.lines.find(item => item.batch === lot.id);
  return { receipt: receipt?.id || '', cost: line ? line.cost : product?.cost || 0 };
}

// Mục 4.3.14: kho bàn giao hàng trả thực tế thì cấn trừ công nợ NCC. Trừ vào dư nợ phiếu nhập để công nợ NCC luôn bằng tổng dư nợ
// phiếu nhập (sổ QT-11): ưu tiên phiếu không nằm trong lệnh chi chờ duyệt, phiếu đã nhập chính lô này, rồi phiếu đến hạn sớm hơn.
function creditSupplier(data, row) {
  const supplier = find(data.suppliers, row.supplier, 'Nhà cung cấp');
  const held = id => data.payments.find(payment => payment.status === 'pending' && payment.lines.some(line => line.receipt === id));
  // Phiếu trả có thể gồm nhiều lô (issueLines): ưu tiên các phiếu nhập đã nhập chính những lô này.
  const sources = new Set(issueLines(row).map(line => lotSource(data, data.lots.find(lot => lot.id === line.lot) || { id: line.lot }).receipt)
    .filter(Boolean));
  const open = data.receipts.filter(receipt => receipt.supplier === supplier.id && receipt.total > receipt.paid)
    .sort((a, b) => Boolean(held(a.id)) - Boolean(held(b.id)) || sources.has(b.id) - sources.has(a.id) || a.due.localeCompare(b.due));
  let left = row.value;
  const credits = [];
  for (const receipt of open) {
    if (!left) break;
    const value = Math.min(left, receipt.total - receipt.paid);
    receipt.paid += value;
    receipt.credit = (receipt.credit || 0) + value;
    left -= value;
    credits.push({ receipt: receipt.id, value });
  }
  const credited = row.value - left;
  supplier.debt -= credited;
  const blocked = [...new Set(credits.map(item => held(item.receipt)?.id).filter(Boolean))];
  notify(data, 'accountant', 'Phiếu trả hàng ' + row.id + ' đã cấn trừ ' + credited + ' ₫ công nợ ' + supplier.name +
    (credits.length ? ' (' + credits.map(item => item.receipt).join(', ') + ')' : '') + (left ? '; còn ' + left + ' ₫ chưa cấn trừ, đề nghị NCC hoàn tiền' : '') +
    (blocked.length ? '. Lệnh chi ' + blocked.join(', ') + ' cần từ chối và lập lại vì dư nợ đã thay đổi.' : '.'), row.id);
  return { credits, credited, uncredited: left };
}

for (const [module, prefix] of [['disposal', 'XH'], ['supplierReturns', 'TRN']]) {
  const isReturn = module === 'supplierReturns';
  register(module + '.create', module + '.create', (data, args, user) => {
    const supplier = isReturn ? find(data.suppliers, args.supplier, 'Nhà cung cấp').id : '';
    const suppliersByLot = isReturn ? supplierLinks(data).lots : null;
    const reserved = issueReservations(data);
    const seen = new Set();
    const lines = list(args.lines ?? [args], 'Chi tiết xuất hàng').map(input => {
      const lot = find(data.lots, input.lot, 'Lô hàng');
      const owner = isReturn ? suppliersByLot.get(lot.id) : '';
      check(!isReturn || owner === supplier, 'Lô ' + lot.id + ' không thuộc nhà cung cấp đã chọn' + (owner ? ': lô do ' +
        (data.suppliers.find(row => row.id === owner)?.name || owner) + ' giao' : '') + '; chỉ trả lại cho đúng nhà cung cấp đã giao lô.');
      const area = select(input.area, stockAreas, 'Khu vực');
      const position = issuePosition(data, lot, area);
      check(position && (input.position === undefined || input.position === position), 'Vị trí xuất không khớp với lô ' + lot.id + '.');
      const quantity = amount(input.quantity, 'Số lượng');
      check((user.role !== 'floor' || area === 'floor') && stockForIssue(lot, area, reserved) >= quantity,
        'Số lượng hoặc khu vực không hợp lệ.');
      const key = issueKey(lot.id, area);
      check(!seen.has(key), 'Lô và vị trí xuất bị chọn trùng.');
      seen.add(key);
      // Hàng trả NCC tính theo đơn giá nhập của lô để cấn trừ công nợ đúng số (mục 4.3.14); xuất hủy theo giá vốn sản phẩm.
      const cost = isReturn ? lotSource(data, lot).cost : find(data.products, lot.product).cost;
      return { lot: lot.id, area, position, quantity, value: Math.round(quantity * cost) };
    });
    return post(data[module], prefix, { ...(args.lines ? { lines } : lines[0]), supplier, status: 'pending',
      reason: str(args.reason, 'Lý do'), value: sum(lines, line => line.value), by: user.id });
  });
  register(module + '.approve', module + '.approve', (data, args, user) => {
    const row = find(data[module], args.id);
    ensureStatus(row, 'pending');
    check(row.by !== user.id, 'Người lập không được tự duyệt chứng từ.', 403);
    const decision = select(args.decision, ['approved', 'rejected'], 'Quyết định');
    if (isReturn && decision === 'approved') {
      const { lots } = supplierLinks(data);
      check(row.supplier && issueLines(row).every(line => lots.get(line.lot) === row.supplier),
        'Phiếu có lô thuộc nhà cung cấp khác hoặc chưa rõ nguồn nhập.');
    }
    return Object.assign(row, { status: decision, approver: user.id, approvalNote: str(args.reason, 'Lý do từ chối', decision === 'rejected') });
  });
  register(module + '.execute', module + '.execute', (data, args, user) => {
    const row = find(data[module], args.id);
    ensureStatus(row, 'approved');
    const suppliersByLot = isReturn ? supplierLinks(data).lots : null;
    const reserved = issueReservations(data, row.id);
    for (const line of issueLines(row)) {
      const lot = find(data.lots, line.lot, 'Lô hàng');
      check(!isReturn || (row.supplier && suppliersByLot.get(lot.id) === row.supplier), 'Lô ' + lot.id + ' không thuộc nhà cung cấp trên phiếu.', 409);
      const position = issuePosition(data, lot, line.area);
      check(position && (!line.position || line.position === position), 'Vị trí xuất của lô ' + lot.id + ' đã thay đổi.', 409);
      check(stockForIssue(lot, line.area, reserved) >= line.quantity, 'Tồn có thể xuất của lô ' + lot.id + ' đã thay đổi.', 409);
      tracked(lot, line.area, -line.quantity);
    }
    Object.assign(row, { status: 'done', execution: str(args.reason, 'Chứng từ / minh chứng thực hiện'), executor: user.id, executedAt: now() });
    // Mục 4.3.14: bàn giao hàng trả thực tế thì cấn trừ công nợ NCC (QT-11).
    return isReturn ? Object.assign(row, creditSupplier(data, row)) : row;
  });
}

// Mã phiếu nháp hoặc PO chờ duyệt đang giữ SKU này (rỗng nếu chưa có). Dùng để không tạo dòng trùng.
const openRef = (data, product) => {
  const draft = data.proposals.find(row => row.status === 'draft' && row.lines.some(line => line.product === product));
  if (draft) return draft.id;
  const order = data.purchaseOrders.find(row => row.status === 'pending' && row.lines.some(line => line.product === product));
  return order ? poRef(order) : '';
};

// Ghi các dòng đã chọn vào phiếu nháp của từng nhà cung cấp: thêm vào phiếu nháp có sẵn, hoặc lập phiếu mới.
function writeDrafts(data, groups, user) {
  const ids = [];
  const created = [];
  for (const [supplier, lines] of groups) {
    const draft = data.proposals.find(row => row.status === 'draft' && row.supplier === supplier);
    let proposal = draft;
    if (draft) {
      draft.lines.push(...lines);
      draft.total = orderTotal(draft.lines, draft.vatPercent ?? DEFAULT_VAT_PERCENT, draft.shipping ?? 0).total;
    } else {
      proposal = post(data.proposals, 'DX', { supplier, lines, status: 'draft', by: user.id,
        total: orderTotal(lines, DEFAULT_VAT_PERCENT, 0).total });
    }
    ids.push(proposal.id);
    // merged: dòng được gộp vào phiếu nháp có sẵn của NCC (không tạo phiếu mới), để người dùng biết tìm ở phiếu nào.
    created.push(...lines.map(line => ({ product: line.product, supplier, quantity: line.quantity, proposal: proposal.id, merged: Boolean(draft) })));
  }
  return { ids, created };
}

// Tính đề xuất Smart ROP. Trả về cả SKU được tạo mới lẫn SKU không đủ điều kiện kèm lý do, để thấy rõ ràng buộc của luồng.
register('proposals.generate', 'proposals.write', (data, args, user) => {
  // Ràng buộc nhà cung cấp – nhóm hàng: không cho lọc theo cặp mà NCC không cung cấp.
  if (args.supplier && args.category) {
    const picked = find(data.suppliers, args.supplier, 'Nhà cung cấp');
    check((picked.categories || []).includes(args.category),
      picked.name + ' không cung cấp nhóm hàng đã chọn. Hãy chọn nhóm hàng thuộc nhà cung cấp này.');
  }
  const categoryOf = product => data.products.find(row => row.id === product)?.category;
  const groups = new Map();
  const skipped = [];
  const skip = (product, supplier, reason) => skipped.push({ product, supplier, reason });
  for (const gap of missingData(data)) skip(gap.product, '', 'Thiếu dữ liệu: ' + gap.reason);
  for (const item of predictions(data)) {
    const outOfScope = (args.supplier && item.supplier !== args.supplier) || (args.category && categoryOf(item.product) !== args.category);
    if (outOfScope) { skip(item.product, item.supplier, 'Ngoài bộ lọc đã chọn'); continue; }
    if (item.stock + item.incoming > item.rop) {
      skip(item.product, item.supplier, 'Chưa đến ngưỡng ROP: tồn khả dụng ' + (item.stock + item.incoming) + ' lớn hơn ROP ' + item.rop);
      continue;
    }
    const open = openRef(data, item.product);
    if (open) { skip(item.product, item.supplier, 'Đã có trong phiếu nháp hoặc PO chờ duyệt ' + open); continue; }
    if (!item.suggested) { skip(item.product, item.supplier, 'Đã đủ tồn mục tiêu, không cần đặt thêm'); continue; }
    if (!groups.has(item.supplier)) groups.set(item.supplier, []);
    groups.get(item.supplier).push({ ...item, quantity: item.suggested, origin: 'Smart ROP' });
  }
  const { ids, created } = writeDrafts(data, groups, user);
  if (ids.length) notify(data, 'buyer', 'Có ' + ids.length + ' phiếu đề xuất Smart ROP mới ở trạng thái Nháp: ' + ids.join(', ') + '.', ids.join(', '));
  // Đặc tả 2.3.2.11 (dòng phụ): SKU chưa gán NCC hoặc thiếu Lead Time thì đưa vào danh sách "Thiếu dữ liệu"
  // và cảnh báo Nhân viên mua hàng cập nhật hồ sơ.
  const missing = missingData(data);
  if (missing.length) notify(data, 'buyer', 'Thiếu dữ liệu, chưa tính ROP cho ' + missing.length + ' SKU: ' +
    missing.map(row => row.product + ' (' + row.reason + ')').join('; ') + '. Hãy cập nhật hồ sơ nhà cung cấp hoặc sản phẩm.',
  missing.map(row => row.product).join(', '));
  const message = ids.length ? '' : args.scheduled ? 'Không phát sinh đề xuất mua hàng' : 'Chưa có SKU mới đủ điều kiện tạo đề xuất.';
  return { id: ids.join(', '), count: ids.length, lines: created.length, created, skipped,
    missing: missing.map(row => row.product), message };
});

// Sản phẩm người mua hàng được lập tay: đang hoạt động, có NCC đủ điều kiện và nằm trong nhóm hàng NCC khai báo.
const manualItems = data => data.products.filter(active).flatMap(product => {
  const supplier = supplierOf(data, product);
  if (!supplier || !(supplier.lead > 0) || !(supplier.categories || []).includes(product.category)) return [];
  return [{ id: product.id, name: product.name, supplier: supplier.id, pack: supplier.pack || 1, moq: supplier.moq || 1, pending: openRef(data, product.id) }];
});

// Lập đề xuất thủ công: nhập số lượng theo SKU, hệ thống tách theo NCC và áp dụng cùng quy tắc như Smart ROP.
register('proposals.manual', 'proposals.write', (data, args, user) => {
  const reason = str(args.reason, 'Lý do lập đề xuất thủ công');
  const requested = list(args.lines, 'Danh sách sản phẩm').map(line => ({
    product: str(line.product, 'Sản phẩm'), quantity: num(line.quantity, 'Số lượng', 0, 1e7)
  }));
  const chosen = requested.filter(line => line.quantity > 0);
  check(chosen.length > 0, 'Nhập số lượng cho ít nhất một sản phẩm.');
  const rows = new Map(predictions(data).map(row => [row.product, row]));
  const groups = new Map();
  for (const entry of chosen) {
    const product = find(data.products, entry.product, 'Sản phẩm');
    check(active(product), product.name + ' đang ngừng kinh doanh.');
    const row = rows.get(product.id);
    check(row, product.name + ' chưa có nhà cung cấp đang hoạt động hoặc thiếu lead time.');
    const supplier = find(data.suppliers, row.supplier, 'Nhà cung cấp');
    check((supplier.categories || []).includes(product.category),
      product.name + ' không thuộc nhóm hàng mà ' + supplier.name + ' cung cấp.');
    const quantity = qty(entry.quantity);
    orderRule({ product: product.id, pack: row.pack, moq: row.moq }, quantity);
    const open = openRef(data, product.id);
    check(!open, product.name + ' đã có trong phiếu nháp hoặc PO chờ duyệt ' + open + '.');
    if (!groups.has(row.supplier)) groups.set(row.supplier, []);
    groups.get(row.supplier).push({ ...row, quantity, suggested: quantity, origin: 'Lập thủ công: ' + reason });
  }
  const { ids, created } = writeDrafts(data, groups, user);
  return { id: ids.join(', '), count: ids.length, lines: created.length, created, skipped: [], missing: [], message: '' };
});

// Khóa lạc quan: đơn đã đổi bởi người khác thì từ chối thao tác (sơ đồ tuần tự 3.22, bước 12a).
const checkVersion = (row, version, label = 'Đơn') => check(version === undefined || Number(version) === (row.version || 1),
  label + ' đã được thay đổi bởi người khác. Hãy tải lại danh sách trước khi thao tác.', 409);

register('proposals.submit', 'proposals.write', (data, args, user) => {
  const row = find(data.proposals, args.id, 'Phiếu đề xuất');
  ensureStatus(row, 'draft');
  const supplier = find(data.suppliers, row.supplier, 'Nhà cung cấp');
  check(active(supplier), 'Nhà cung cấp đang ngừng hoạt động, không thể gửi duyệt.');
  const removed = [];
  const lines = row.lines.flatMap((line, index) => {
    // Số lượng 0 nghĩa là xóa dòng khỏi phiếu; mọi thay đổi so với gợi ý đều bắt buộc có lý do (2.3.2.11, bước 12).
    const quantity = num(args.quantities?.[index], 'Số lượng đặt', 0, 1e7);
    if (quantity !== 0) orderRule(line, qty(quantity));
    const reason = str(args.reasons?.[index], quantity === 0 ? 'Lý do xóa dòng hàng' : 'Lý do điều chỉnh', quantity !== line.suggested);
    if (quantity === 0) {
      removed.push({ product: line.product, quantity: line.suggested, reason, by: user.id, date: now() });
      return [];
    }
    return [{ ...line, quantity: qty(quantity), reason }];
  });
  check(lines.length > 0, 'Phiếu phải còn ít nhất một dòng hàng. Hãy hủy phiếu nếu không cần đặt.');
  const vatPercent = num(orValue(args.vatPercent, row.vatPercent ?? DEFAULT_VAT_PERCENT), 'Thuế VAT', 0, 100);
  const shipping = money(orValue(args.shipping, row.shipping ?? 0), 'Phí vận chuyển');
  const amounts = orderTotal(lines, vatPercent, shipping);
  check(supplier.debt + amounts.total <= supplier.limit, 'Tổng giá trị vượt hạn mức công nợ của nhà cung cấp. Phiếu được giữ ở trạng thái Nháp.');
  Object.assign(row, { lines, vatPercent, shipping, ...amounts, status: 'pending', removedLines: [...(row.removedLines || []), ...removed] });
  // Đơn bị trả lại vẫn là một bản ghi ở trạng thái Nháp: gửi duyệt lại thì cập nhật đúng đơn đó, không tạo đơn thứ hai.
  const fields = { proposal: row.id, supplier: row.supplier, lines: lines.map(line => ({ ...line, received: 0 })),
    due: day(Math.ceil(supplier.lead)), ...amounts, vatPercent, shipping, status: 'pending', by: user.id,
    submittedAt: now(), paymentTerms: 'Chuyển khoản', deliveryPlace: 'Kho siêu thị' };
  const returned = data.purchaseOrders.find(order => order.proposal === row.id && order.status === 'draft');
  const order = returned ? Object.assign(returned, fields, { note: '', version: (returned.version || 1) + 1 })
    : post(data.purchaseOrders, 'PO', { ...fields, version: 1 });
  notify(data, 'manager', 'Đơn ' + poRef(order) + ' của ' + supplier.name + ' chờ duyệt, tổng ' + amounts.total + ' ₫.', poRef(order));
  return order;
});

// Hủy phiếu đề xuất đang Nháp khi không cần đặt nữa (kể cả phiếu bị Quản lý trả lại). Bắt buộc lý do; SKU được giải phóng
// để lần tính Smart ROP sau xét lại. Đơn PO đã trả về Nháp gắn với phiếu cũng được hủy theo, không còn treo trong danh sách.
register('proposals.cancel', 'proposals.write', (data, args, user) => {
  const row = find(data.proposals, args.id, 'Phiếu đề xuất');
  ensureStatus(row, 'draft');
  const reason = str(args.reason, 'Lý do hủy phiếu');
  Object.assign(row, { status: 'cancelled', cancelReason: reason, cancelledBy: user.id, cancelledAt: now() });
  const order = data.purchaseOrders.find(item => item.proposal === row.id && item.status === 'draft');
  if (order) Object.assign(order, { status: 'cancelled', note: reason, version: (order.version || 1) + 1 });
  return row;
});

// Rút lại đơn đang Chờ duyệt để sửa tiếp (đặc tả 2.3.2.12 bước 8 nhắc trường hợp đơn "bị rút lại"). Đơn và phiếu về Nháp,
// phiên bản tăng nên màn hình duyệt đang mở của Quản lý sẽ bị khóa lạc quan chặn lại. Quản lý được thông báo.
register('proposals.withdraw', 'proposals.write', (data, args, user) => {
  const row = find(data.proposals, args.id, 'Phiếu đề xuất');
  ensureStatus(row, 'pending');
  const order = data.purchaseOrders.find(item => item.proposal === row.id && item.status === 'pending');
  check(order, 'Đơn đã được Quản lý xử lý, không thể rút lại. Hãy tải lại danh sách.', 409);
  const reason = str(args.reason, 'Lý do rút lại');
  Object.assign(order, { status: 'draft', note: 'Rút lại: ' + reason, version: (order.version || 1) + 1 });
  Object.assign(row, { status: 'draft', returnNote: '', withdrawnBy: user.id, withdrawnAt: now() });
  notify(data, 'manager', 'Đơn ' + poRef(order) + ' đã được rút lại để chỉnh sửa: ' + reason, poRef(order));
  return order;
});

register('po.approve', 'po.approve', (data, args, user) => {
  const row = find(data.purchaseOrders, args.id, 'Đơn đặt hàng');
  // Đặc tả 2.3.2.12 bước 8 / sơ đồ 3.22 bước 12a: đơn đã được duyệt, bị rút lại hoặc thay đổi bởi người khác thì từ chối,
  // báo trạng thái hiện tại và yêu cầu tải lại danh sách.
  const stale = row.status !== 'pending' || (args.version !== undefined && Number(args.version) !== (row.version || 1));
  check(!stale, 'Đơn đã được xử lý hoặc thay đổi bởi người khác (trạng thái hiện tại: ' + (statusLabel[row.status] || row.status) +
    '). Hãy tải lại danh sách trước khi thao tác.', 409);
  check(row.by !== user.id, 'Người lập không được tự duyệt đơn.', 403);
  const decision = select(args.decision, ['approved', 'returned', 'rejected'], 'Quyết định');
  const supplier = find(data.suppliers, row.supplier, 'Nhà cung cấp');
  if (args.quantities && decision === 'approved') {
    // Số lượng 0 nghĩa là xóa dòng hàng; mọi thay đổi số lượng hoặc xóa dòng đều bắt buộc có lý do.
    const kept = [];
    const removed = [];
    row.lines.forEach((line, index) => {
      const next = num(args.quantities[index], 'Số lượng duyệt', 0, 1e7);
      if (next !== 0) orderRule(line, qty(next));
      const reason = str(args.reasons?.[index], next === 0 ? 'Lý do xóa dòng hàng' : 'Lý do điều chỉnh số lượng', next !== line.quantity);
      if (next === 0) return removed.push({ product: line.product, quantity: line.quantity, reason, by: user.id, date: now() });
      const quantity = qty(next);
      kept.push({ ...line, quantity, approvalNote: reason });
    });
    check(kept.length > 0, 'Đơn phải còn ít nhất một dòng hàng. Hãy từ chối đơn nếu không cần nhập.');
    row.lines = kept;
    if (removed.length) row.removedLines = [...(row.removedLines || []), ...removed];
  }
  // Đơn cũ chưa ghi VAT được tính theo mức VAT mặc định, để tổng tiền không đổi âm thầm khi duyệt.
  Object.assign(row, { vatPercent: row.vatPercent ?? DEFAULT_VAT_PERCENT, shipping: row.shipping ?? 0 },
    orderTotal(row.lines, row.vatPercent ?? DEFAULT_VAT_PERCENT, row.shipping ?? 0));
  check(decision !== 'approved' || active(supplier),
    supplier.name + ' đang ngừng hoạt động, không thể phê duyệt. Chọn "Trả lại" để Nhân viên mua hàng đổi nhà cung cấp.');
  check(decision !== 'approved' || supplier.debt + row.total <= supplier.limit,
    'Công nợ hiện tại ' + supplier.debt + ' ₫ cộng tổng đơn ' + row.total + ' ₫ vượt hạn mức ' + supplier.limit +
    ' ₫. Giảm số lượng, trả lại hoặc từ chối đơn.');
  const approving = decision === 'approved';
  const reason = str(args.reason, approving ? 'Ghi chú duyệt' : 'Lý do trả về / từ chối', !approving);
  const proposal = data.proposals.find(item => item.id === row.proposal);
  row.version = (row.version || 1) + 1;
  if (approving) {
    if (proposal) proposal.status = 'approved';
    const order = Object.assign(row, { status: 'approved', reviewer: user.id, approvedAt: now(), poNo: nextPoNo(data), note: reason });
    notify(data, 'buyer', 'Đơn ' + order.poNo + ' đã duyệt. Xuất đơn và gửi cho ' + supplier.name + '.', order.poNo);
    return order;
  }
  if (decision === 'rejected') {
    if (proposal) proposal.status = 'rejected';
    const order = Object.assign(row, { status: 'rejected', reviewer: user.id, note: reason });
    notify(data, 'buyer', 'Đơn ' + poRef(order) + ' bị từ chối: ' + reason, poRef(order));
    return order;
  }
  // Trả lại (đặc tả QT-10, bước 7): đơn về Nháp kèm yêu cầu chỉnh sửa; người mua hàng sửa rồi gửi duyệt lại trên cùng đơn.
  if (proposal) Object.assign(proposal, { status: 'draft', returnNote: reason, returnedBy: user.id, returnedAt: now() });
  const order = Object.assign(row, { status: 'draft', reviewer: user.id, note: reason });
  notify(data, 'buyer', 'Đơn ' + poRef(order) + ' được trả lại để chỉnh sửa: ' + reason, poRef(order));
  return order;
});

register('po.send', 'po.send', (data, args, user) => {
  const row = find(data.purchaseOrders, args.id, 'Đơn đặt hàng');
  ensureStatus(row, 'approved');
  return Object.assign(row, { status: 'sent', sentBy: user.id, sentAt: now(), dispatch: str(args.reference, 'Kênh / mã gửi PO'),
    version: (row.version || 1) + 1 });
});

// QT-10 dòng thay thế bước 5 (NCC không đủ hàng): NV mua hàng ghi nhận phản hồi của NCC, đóng phần chưa giao của PO và báo
// lại Quản lý. Phần đóng không còn tính vào "hàng đang về", nên Smart ROP xét lại mặt hàng ở lần tính sau.
register('po.close', 'po.send', (data, args, user) => {
  const row = find(data.purchaseOrders, args.id, 'Đơn đặt hàng');
  ensureStatus(row, 'approved', 'sent', 'partial');
  checkVersion(row, args.version);
  const reason = str(args.reason, 'Phản hồi của nhà cung cấp / lý do đóng đơn');
  const open = row.lines.filter(line => qty(line.quantity - line.received) > 0);
  check(open.length > 0, 'Đơn đã nhận đủ hàng, không còn phần nào để đóng.');
  const closedLines = open.map(line => ({ product: line.product, quantity: qty(line.quantity - line.received) }));
  for (const line of row.lines) line.closed = qty(line.quantity - line.received);
  Object.assign(row, { status: 'closed', closedBy: user.id, closedAt: now(), closeReason: reason, closedLines,
    version: (row.version || 1) + 1 });
  const supplier = find(data.suppliers, row.supplier, 'Nhà cung cấp');
  notify(data, 'manager', 'Đơn ' + poRef(row) + ' của ' + supplier.name + ' đã đóng phần chưa giao (' +
    closedLines.map(line => line.product + ': ' + line.quantity).join(', ') + '). Phản hồi NCC: ' + reason, poRef(row));
  return row;
});

function markdownDraft(data, args) {
  const product = args.product || '';
  const category = args.category || '';
  check(Boolean(product) !== Boolean(category), 'Chọn một sản phẩm hoặc một danh mục.');
  if (product) find(data.products, product, 'Sản phẩm');
  const state = status(args.status);
  const previous = data.markdowns.find(row => row.id === args.id);
  if (category) check(active(find(data.categories, category, 'Danh mục')) || previous?.category === category && state === 'inactive', 'Danh mục đã ngừng hoạt động.');
  const bands = list(args.bands, 'Bậc giảm').map(row => {
    const from = Math.floor(num(row.from, 'Ngày bắt đầu bậc', 1, 999));
    return { from, to: Math.floor(num(row.to, 'Ngày kết thúc bậc', from, 999)), rate: num(row.rate, 'Tỷ lệ giảm', 0.01, 100) };
  }).sort((a, b) => a.from - b.from);
  check(bands.every((band, index) => !index || bands[index - 1].to + 1 === band.from &&
    bands[index - 1].rate >= band.rate), 'Các bậc phải nối tiếp, với mức giảm tăng dần khi hạn sử dụng đến gần.');
  const start = date(args.start, 'Ngày bắt đầu');
  const end = date(args.end, 'Ngày kết thúc');
  check(start < end, 'Ngày kết thúc phải sau ngày bắt đầu.');
  return { name: str(args.name, 'Tên quy tắc'), product, category, start, end, bands,
    floor: money(args.floor, 'Giá sàn'), priority: select(args.priority || 'markdown', ['markdown', 'stack'], 'Ưu tiên'),
    version: (previous?.version || 0) + 1, status: state };
}

register('markdown.preview', 'markdown.write', (data, args) => {
  const draft = markdownDraft(data, args);
  const startIn = Math.max(0, daysLeft(draft.start));
  return data.lots.filter(row => row.floor > 0).flatMap(lot => {
    const product = find(data.products, lot.product);
    const remaining = daysLeft(lot.expiry) - startIn;
    if (!active(product) || !product.markdown || remaining <= 0 || !(draft.product === product.id ||
      draft.category && relatedCategory(data, product, draft.category))) return [];
    const unit = product.units[0];
    const rate = draft.bands.find(band => band.from <= remaining && band.to >= remaining)?.rate || 0;
    const projected = Math.round(unit.price * (1 - rate / 100));
    return [{ id: lot.id, name: product.name, remaining, original: unit.price,
      price: rate ? Math.min(unit.price, Math.max(draft.floor, projected)) : unit.price,
      rate, atFloor: Boolean(rate && projected < draft.floor) }];
  });
});

register('markdown.save', 'markdown.write', (data, args) => {
  const next = markdownDraft(data, args);
  const conflicts = data.markdowns.filter(row => row.id !== args.id && next.status === 'active' && row.status === 'active' &&
    row.category === next.category && row.product === next.product && row.start <= next.end && next.start <= row.end);
  check(!conflicts.length || args.replace === true, 'Có quy tắc trùng phạm vi và thời gian. Chọn thay thế nếu cần.');
  for (const row of conflicts) {
    const previousDay = new Date(Date.parse(next.start) - 86400000).toISOString().slice(0, 10);
    if (row.start <= previousDay) row.end = previousDay;
    else row.status = 'inactive';
  }
  if (args.id && next.status === 'inactive') next.reason = str(args.reason, 'Lý do ngừng áp dụng');
  return edit(data.markdowns, args, next, 'DMK');
});

register('promotions.save', 'promotions.write', (data, args) => {
  const type = select(args.type, ['percent', 'fixed', 'gift'], 'Loại khuyến mãi');
  const start = date(args.start, 'Ngày bắt đầu');
  const end = date(args.end, 'Ngày kết thúc');
  check(start <= end, 'Khoảng hiệu lực không hợp lệ.');
  const category = args.category || '';
  const tier = args.tier || '';
  const state = status(args.status);
  const previous = data.promotions.find(row => row.id === args.id);
  if (category) check(active(find(data.categories, category, 'Danh mục')) || previous?.category === category && state === 'inactive', 'Danh mục đã ngừng hoạt động.');
  if (tier) find(data.tiers, tier, 'Hạng thẻ');
  const gift = type === 'gift' ? find(data.products, args.gift, 'Quà tặng').id : '';
  const used = previous?.used || 0;
  const gifted = previous?.gifted || 0;
  const budget = money(args.budget, 'Ngân sách', Math.max(1, used));
  const giftCap = gift ? Math.floor(num(args.giftCap, 'Giới hạn quà', Math.max(1, gifted))) : 0;
  const value = type === 'gift' ? 0 : num(args.value, 'Mức giảm', 0.01, type === 'percent' ? 100 : 1e12);
  const listSku = (value, name) => [...new Set(str(value, name, false).toUpperCase().split(/[\s,]+/).filter(Boolean))]
    .map(key => find(data.products, key, name).id);
  const sku = listSku(args.sku, 'SKU áp dụng');
  const excluded = listSku(args.excluded, 'SKU loại trừ');
  const warningAt = num(args.warningAt ?? 80, 'Ngưỡng cảnh báo', 1, 100);
  const priority = num(args.priority ?? 1, 'Thứ tự ưu tiên', 1, 100);
  const changeNote = str(args.changeNote, 'Lý do tăng ngân sách và tái kích hoạt', previous?.status === 'exhausted' && args.status === 'active');
  check(previous?.status !== 'exhausted' || args.status !== 'active' || budget > used, 'Cần nâng trần ngân sách để tái kích hoạt.');
  return edit(data.promotions, args, { name: str(args.name, 'Tên chương trình'), type, start, end, category, tier, gift,
    min: money(args.min, 'Giá trị đơn tối thiểu'), value, budget, used, giftCap, gifted, sku, excluded, warningAt, priority, changeNote,
    status: status(args.status) }, 'KM');
});

register('crossSell.save', 'crossSell.write', (data, args) => {
  find(data.products, args.anchor, 'Sản phẩm gốc');
  const item = find(data.products, args.product, 'Sản phẩm gợi ý');
  check(args.anchor !== args.product, 'Chọn hai sản phẩm khác nhau.');
  const price = money(args.price, 'Giá bán kèm', 1);
  check(price <= item.units[0].price, 'Giá bán kèm vượt giá niêm yết.');
  return edit(data.crossRules, args, { anchor: args.anchor, product: args.product, price, priority: num(args.priority, 'Thứ tự', 1, 1000),
    status: status(args.status) }, 'BC');
});

register('members.save', 'members.write', (data, args) => {
  const phone = str(args.phone, 'Số điện thoại', true, 14);
  check(/^\+?\d{9,13}$/.test(phone) && !data.members.some(row => row.id !== args.id && row.phone === phone), 'Số điện thoại không hợp lệ hoặc đã được đăng ký.');
  const previous = data.members.find(row => row.id === args.id);
  const spending = previous?.spending || 0;
  return edit(data.members, args, { name: str(args.name, 'Tên hội viên'), phone, spending, points: previous?.points || 0,
    tier: memberTier(data, spending).id, status: status(args.status) }, 'HV');
});

register('members.tier', 'members.write', (data, args) => {
  const threshold = money(args.threshold, 'Ngưỡng chi tiêu');
  const existing = data.tiers.find(row => row.id === args.id);
  check(!existing || existing.threshold !== 0 || threshold === 0, 'Hạng mặc định cần có ngưỡng chi tiêu 0.');
  check(!data.tiers.some(row => row.id !== args.id && row.threshold === threshold), 'Ngưỡng đã được dùng cho hạng khác.');
  const row = edit(data.tiers, args, { name: str(args.name, 'Tên hạng'), threshold, rate: num(args.rate, 'Tỷ lệ tích', 0, 100),
    value: money(args.value, 'Giá trị một điểm', 1) }, 'HT');
  data.members.forEach(member => { member.tier = memberTier(data, member.spending).id; });
  return row;
});

register('members.voucher', 'members.write', (data, args) => {
  const member = find(data.members, args.member, 'Hội viên');
  const tier = find(data.tiers, member.tier, 'Hạng thẻ');
  const points = Math.floor(num(args.points, 'Số điểm đổi', 1, member.points));
  const expiry = date(args.expiry, 'Hạn voucher');
  check(active(member) && expiry >= day(), 'Hội viên hoặc hạn voucher không hợp lệ.');
  member.points -= points;
  return post(data.vouchers, 'VC', { member: member.id, value: points * tier.value, min: money(args.min, 'Giá trị đơn tối thiểu'), expiry, status: 'active' });
});

register('members.voucherEdit', 'members.write', (data, args) => {
  const voucher = find(data.vouchers, String(args.id).trim().toUpperCase(), 'E-Voucher');
  check(voucher.status === 'active' && voucher.expiry >= day(), 'Chỉ được sửa E-Voucher còn hiệu lực.');
  const expiry = date(args.expiry, 'Hạn voucher');
  check(expiry >= day(), 'Hạn voucher phải từ hôm nay trở đi.');
  voucher.min = money(args.min, 'Giá trị đơn tối thiểu');
  voucher.expiry = expiry;
  return voucher;
});

register('members.voucherCancel', 'members.write', (data, args) => {
  const voucher = find(data.vouchers, String(args.id).trim().toUpperCase(), 'E-Voucher');
  check(voucher.status === 'active', 'Chỉ được hủy E-Voucher đang hoạt động.');
  voucher.status = 'cancelled';
  return voucher;
});

register('complaints.create', 'complaints.write', (data, args, user) => {
  find(data.members, args.member, 'Hội viên');
  if (args.supplier) find(data.suppliers, args.supplier, 'Nhà cung cấp');
  if (args.invoice) check(find(data.invoices, args.invoice, 'Hóa đơn').member === args.member, 'Hóa đơn không thuộc hội viên.');
  return post(data.complaints, 'KN', { member: args.member, supplier: args.supplier || '', invoice: args.invoice || '',
    type: select(args.type, ['Giá cả', 'Chất lượng', 'Phục vụ', 'Khác'], 'Phân loại'),
    content: str(args.content, 'Nội dung'), solution: '', status: 'processing', by: user.id });
});

register('complaints.update', 'complaints.write', (data, args) => {
  const row = find(data.complaints, args.id, 'Phiếu khiếu nại');
  ensureStatus(row, 'processing', 'approved');
  const decision = select(args.decision, ['pending', 'done'], 'Thao tác');
  check(row.status === 'processing' || decision === 'done', 'Phiếu đã có ý kiến phê duyệt.');
  row.followup = str(args.reason, decision === 'done' ? 'Kết quả thông báo khách' : 'Nội dung chuyển quản lý');
  if (row.status === 'processing' && decision === 'done') row.solution = row.followup;
  row.status = decision;
  return row;
});

register('complaints.approve', 'complaints.approve', (data, args, user) => {
  const row = find(data.complaints, args.id, 'Phiếu khiếu nại');
  ensureStatus(row, 'pending');
  return Object.assign(row, { status: 'approved', solution: str(args.solution, 'Phương án giải quyết'), reviewer: user.id });
});

// QT-11 / use case Theo dõi công nợ & Ủy nhiệm chi (sơ đồ 2.22, 3.33). Lập lệnh chi: chỉ phiếu nhập đã đến hạn, còn dư nợ,
// chưa nằm trong lệnh chi chờ duyệt khác; số tiền mỗi phiếu ≤ dư nợ còn lại, tổng ≤ công nợ hiện tại (R9). Chưa giảm nợ khi lập.
register('finance.create', 'finance.create', (data, args, user) => {
  const supplier = find(data.suppliers, args.supplier, 'Nhà cung cấp');
  // Bước 5: thông tin thụ hưởng lấy từ hồ sơ NCC; thiếu thì không lập được lệnh chi.
  check(String(supplier.bank || '').trim(), supplier.name + ' chưa khai báo tài khoản ngân hàng thụ hưởng. Cập nhật hồ sơ nhà cung cấp trước khi lập lệnh chi.');
  // Rẽ nhánh từ bước 8 (sơ đồ 2.22): lệnh bị từ chối được rà soát, điều chỉnh rồi trình lại thành lệnh mới có liên kết lệnh cũ.
  const previous = args.replaces ? find(data.payments, args.replaces, 'Lệnh chi bị từ chối') : null;
  if (previous) {
    check(previous.status === 'rejected' && previous.supplier === supplier.id, 'Chỉ trình lại lệnh chi bị từ chối của cùng nhà cung cấp.');
    check(!previous.replacedBy, 'Lệnh chi ' + previous.id + ' đã được trình lại thành ' + previous.replacedBy + '.', 409);
  }
  const lines = list(args.lines, 'Danh sách phiếu nhập cần thanh toán').map(line => {
    const receipt = find(data.receipts, line.receipt, 'Phiếu nhập kho');
    check(receipt.supplier === supplier.id, 'Phiếu nhập ' + receipt.id + ' thuộc nhà cung cấp khác.');
    const balance = receipt.total - receipt.paid;
    check(balance > 0, 'Phiếu nhập ' + receipt.id + ' đã thanh toán đủ, không còn dư nợ.');
    // Bước 4: chỉ chọn các hóa đơn nhập đã đến hạn thanh toán.
    check(receipt.due <= day(), 'Phiếu nhập ' + receipt.id + ' chưa đến hạn thanh toán (hạn ' + receipt.due + ').');
    // Rẽ nhánh từ bước 4: dùng đúng câu cảnh báo trong đặc tả.
    const holder = data.payments.find(row => row.status === 'pending' && row.lines.some(item => item.receipt === receipt.id));
    check(!holder, 'Hóa đơn đã tồn tại trong lệnh chi khác, không thể chọn trùng: phiếu nhập ' + receipt.id + ' đang ở lệnh chi ' + (holder?.id || '') + ' chờ duyệt.');
    // Rẽ nhánh từ bước 5: được chi một phần, nhưng không vượt dư nợ còn lại của phiếu.
    const value = Math.round(num(line.value, 'Số tiền chi của ' + receipt.id));
    check(value >= 1 && value <= balance, 'Số tiền chi của ' + receipt.id + ' phải từ 1 ₫ đến dư nợ còn lại ' + balance + ' ₫.');
    return { receipt: receipt.id, value, balance };
  });
  const twice = lines.find((line, index) => lines.findIndex(other => other.receipt === line.receipt) !== index);
  check(!twice, 'Phiếu nhập ' + (twice?.receipt || '') + ' bị chọn trùng trong cùng lệnh chi.');
  const total = sum(lines, row => row.value);
  // R9: số tiền chi trên lệnh ủy nhiệm chi không vượt công nợ hiện tại của NCC.
  check(total <= supplier.debt, 'Tổng chi ' + total + ' ₫ vượt công nợ hiện tại ' + supplier.debt + ' ₫ của ' + supplier.name + ' (R9).');
  const payment = post(data.payments, 'UNC', { supplier: supplier.id, recipient: supplier.name, bank: supplier.bank, lines, total,
    note: str(args.note, 'Nội dung chuyển khoản', true, 255), status: 'pending', by: user.id, debtBefore: supplier.debt, ...(previous ? { replaces: previous.id } : {}) });
  if (previous) previous.replacedBy = payment.id;
  notify(data, 'manager', 'Lệnh chi ' + payment.id + ' của ' + supplier.name + ' chờ duyệt, tổng ' + total + ' ₫' +
    (previous ? ' (trình lại thay ' + previous.id + ')' : '') + '.', payment.id);
  return payment;
});

// Bước 8–9: Quản lý duyệt thì ghi giảm công nợ NCC và dư nợ từng phiếu nhập đúng một lần; từ chối thì công nợ giữ nguyên.
register('finance.approve', 'finance.approve', (data, args, user) => {
  const row = find(data.payments, args.id, 'Ủy nhiệm chi');
  check(row.status === 'pending', 'Lệnh chi ' + row.id + ' đã được xử lý (trạng thái hiện tại: ' + ({ approved: 'Đã duyệt', rejected: 'Bị từ chối' }[row.status] ||
    row.status) + '). Hãy tải lại danh sách.', 409);
  check(row.by !== user.id, 'Người lập không được tự duyệt lệnh chi.', 403);
  const decision = select(args.decision, ['approved', 'rejected'], 'Quyết định');
  const reason = str(args.reason, decision === 'rejected' ? 'Lý do từ chối' : 'Ghi chú duyệt', decision === 'rejected');
  if (decision === 'approved') {
    const supplier = find(data.suppliers, row.supplier);
    // Khóa lạc quan (sơ đồ 3.33 bước 57): số liệu công nợ đã đổi sau khi lập lệnh thì không ghi giảm sai.
    check(supplier.debt >= row.total, 'Công nợ hiện tại của ' + supplier.name + ' (' + supplier.debt + ' ₫) đã nhỏ hơn số tiền chi. Hãy từ chối để Kế toán lập lại.', 409);
    for (const item of row.lines) {
      const receipt = find(data.receipts, item.receipt);
      check(receipt.paid + item.value <= receipt.total, 'Dư nợ phiếu nhập ' + receipt.id + ' đã thay đổi. Hãy từ chối để Kế toán lập lại.', 409);
      receipt.paid += item.value;
    }
    supplier.debt -= row.total;
    row.debtAfter = supplier.debt;
  }
  const reviewed = Object.assign(row, { status: decision, reviewer: user.id, reviewedAt: now(), noteReview: reason });
  notify(data, 'accountant', decision === 'approved' ? 'Ủy nhiệm chi ' + row.id + ' đã duyệt, công nợ đã được ghi giảm. Tải chứng từ để chuyển khoản.'
    : 'Ủy nhiệm chi ' + row.id + ' bị từ chối: ' + reason + '. Rà soát chứng từ rồi trình lại.', row.id);
  return reviewed;
});

// Bước 10 / sơ đồ 2.22 "Chuyển khoản thành công?": Kế toán chuyển khoản theo lệnh đã duyệt. Thành công → lưu mã giao dịch ngân hàng
// (sổ quỹ). Không thành công (lỗi mạng, sai số tài khoản) → ghi lại lần lỗi, kiểm tra thông tin thụ hưởng rồi thực hiện lại.
// Công nợ đã được ghi giảm khi Quản lý duyệt nên không đổi ở bước này.
register('finance.transfer', 'finance.create', (data, args, user) => {
  const row = find(data.payments, args.id, 'Ủy nhiệm chi');
  check(row.status === 'approved', 'Chỉ lệnh chi đã được Quản lý phê duyệt mới được chuyển khoản.', 409);
  check(!row.transferRef, 'Lệnh chi ' + row.id + ' đã ghi nhận chuyển khoản, mã giao dịch ' + row.transferRef + '.', 409);
  const result = select(args.result || 'success', ['success', 'failed'], 'Kết quả chuyển khoản');
  if (result === 'failed') {
    row.transferAttempts = [...(row.transferAttempts || []), { at: now(), by: user.id,
      reason: str(args.reason, 'Lý do giao dịch không thành công', true, 255) }];
    return row;
  }
  return Object.assign(row, { transferRef: str(args.reference, 'Mã giao dịch ngân hàng', true, 60), transferredAt: now(), transferredBy: user.id });
});

// Sơ đồ 2.22 "NCC đã nhận tiền và xác nhận?": Có → đánh dấu "Đã thanh toán" và lưu chứng từ ngân hàng; Không → Kế toán liên hệ
// ngân hàng lấy UNC / sao kê có mộc để đối soát với NCC, ghi lại nội dung đối soát, chờ NCC xác nhận.
register('finance.confirm', 'finance.create', (data, args, user) => {
  const row = find(data.payments, args.id, 'Ủy nhiệm chi');
  check(row.status === 'approved' && row.transferRef, 'Chỉ lệnh chi đã chuyển khoản thành công mới ghi nhận xác nhận của nhà cung cấp.', 409);
  check(!row.paidAt, 'Lệnh chi ' + row.id + ' đã được đánh dấu "Đã thanh toán".', 409);
  const confirmed = select(args.confirmed, ['yes', 'no'], 'NCC đã nhận tiền và xác nhận');
  if (confirmed === 'no') {
    row.followUps = [...(row.followUps || []), { at: now(), by: user.id,
      note: str(args.note, 'Nội dung đối soát với ngân hàng / NCC', true, 255) }];
    return row;
  }
  return Object.assign(row, { paidAt: now(), confirmedBy: user.id, supplierReceipt: str(args.note, 'Biên nhận / email xác nhận của NCC', true, 255) });
});

// Đánh dấu đã đọc thông báo của chính vai trò đang đăng nhập; không đọc được thông báo của vai trò khác.
register('notifications.read', 'dashboard', (data, args, user) => {
  for (const item of data.notifications) {
    if (item.role === user.role && (!args.id || item.id === args.id) && !item.readBy.includes(user.id)) item.readBy.push(user.id);
  }
  return { id: args.id || '', message: 'Đã đánh dấu đã đọc.' };
});

function quote(data, args, user) {
  check(openShift(data, user), 'Mở ca bán hàng trước khi tính tiền.', 409);
  const lines = [];
  const reserved = heldReservations(data);
  const cart = list(args.cart, 'Giỏ hàng');
  for (const entry of cart) {
    const product = find(data.products, entry.product, 'Sản phẩm');
    check(active(product), 'Sản phẩm đã ngừng bán.');
    const unit = product.units.find(row => row.barcode === entry.barcode);
    check(unit, 'Không tìm thấy mã vạch đơn vị bán.');
    const quantity = amount(entry.quantity, 'Số lượng bán');
    const required = qty(quantity * unit.factor);
    const cross = entry.cross ? find(data.crossRules, entry.cross, 'Quy tắc bán chéo') : null;
    check(!cross || (active(cross) && cross.product === product.id && unit === product.units[0] &&
      cart.some(row => row.product === cross.anchor)), 'Ưu đãi bán chéo không đủ điều kiện.');
    let left = required;
    const lots = data.lots.filter(row => row.product === product.id && row.floor > 0 && daysLeft(row.expiry) > 0 &&
      (!entry.lot || row.id === entry.lot)).sort((a, b) => a.expiry.localeCompare(b.expiry) || a.id.localeCompare(b.id));
    for (const lot of lots) {
      const taking = qty(Math.min(left, lot.floor - (reserved.get(lot.id) || 0)));
      if (taking <= 0) continue;
      reserved.set(lot.id, qty((reserved.get(lot.id) || 0) + taking));
      const rules = product.markdown ? data.markdowns.filter(row => active(row) &&
        (row.product === product.id || row.category && relatedCategory(data, product, row.category))) : [];
      const eligible = rules.map(rule => {
        const band = rule.bands.find(item => item.from <= daysLeft(lot.expiry) && item.to >= daysLeft(lot.expiry));
        return { rule, band, price: band ? Math.min(unit.price, Math.max(rule.floor * unit.factor, Math.round(unit.price * (1 - band.rate / 100)))) : unit.price };
      }).filter(item => item.band).sort((a, b) => (Boolean(b.rule.product) - Boolean(a.rule.product)) || a.price - b.price);
      const markdown = eligible[0];
      const discounted = Math.min(unit.price, markdown?.price ?? unit.price, cross?.price ?? unit.price);
      const sold = taking / unit.factor;
      const gross = Math.round(sold * unit.price);
      const total = Math.round(sold * discounted);
      lines.push({ product: product.id, name: product.name, lot: lot.id, version: lot.version, unit: unit.name, factor: unit.factor, listPrice: unit.price,
        quantity: sold, base: taking, price: discounted, gross, total, cost: Math.round(taking * product.cost),
        markdown: markdown && discounted === markdown.price ? gross - total : 0,
        crossDiscount: cross && (!markdown || discounted < markdown.price) ? gross - total : 0,
        stack: !markdown?.band && discounted === unit.price || markdown?.rule.priority === 'stack' });
      left = qty(left - taking);
      if (!left) break;
    }
    check(left === 0, 'Tồn quầy không đủ cho ' + product.name + ' (khả dụng ' + qty(required - left) + ' đơn vị cơ sở).', 409);
  }
  const member = args.member ? find(data.members, args.member, 'Hội viên') : null;
  check(!member || active(member), 'Hội viên đã ngừng hoạt động.');
  const tier = member ? find(data.tiers, member.tier, 'Hạng hội viên') : null;
  let subtotal = sum(lines, row => row.total);
  let promo = 0;
  let promotion = null;
  let additionalSavings = 0;
  const campaigns = data.promotions.filter(row => active(row) && (!row.tier || tier?.id === row.tier))
    .sort((a, b) => (a.priority || 1) - (b.priority || 1));
  for (const rule of campaigns) {
    const matching = lines.filter(row => (!rule.sku?.length || rule.sku.includes(row.product)) &&
      !rule.excluded?.includes(row.product) && (!rule.category || relatedCategory(data, find(data.products, row.product), rule.category)));
    const replaces = matching.filter(row => !row.stack);
    const removed = sum(replaces, row => row.gross - row.total);
    const eligible = sum(matching, row => row.stack ? row.total : row.gross);
    const basis = rule.type === 'gift' ? subtotal : subtotal + removed;
    if (basis < rule.min) continue;
    if (!eligible) continue;
    const discount = Math.min(eligible, Math.round(rule.type === 'percent' ? eligible * rule.value / 100 : rule.value));
    if (rule.type === 'gift') {
      const giftProduct = find(data.products, rule.gift, 'Quà tặng');
      const unit = giftProduct.units[0];
      const giftLot = data.lots.filter(lot => lot.product === rule.gift && daysLeft(lot.expiry) > 0 &&
        qty(lot.floor - (reserved.get(lot.id) || 0)) >= unit.factor).sort((a, b) => a.expiry.localeCompare(b.expiry))[0];
      if (!promotion && active(giftProduct) && giftLot && rule.gifted < rule.giftCap && rule.used + unit.price <= rule.budget) {
        promotion = { rule, budgetCost: unit.price, gift: giftProduct, giftLot, unit };
      }
    } else if (discount - removed > additionalSavings && rule.used + discount <= rule.budget) {
      promotion = { rule, budgetCost: discount, replaces };
      promo = discount;
      additionalSavings = discount - removed;
    }
  }
  if (promotion?.gift) {
    const { gift, giftLot, unit } = promotion;
    lines.push({ product: gift.id, name: gift.name, lot: giftLot.id, version: giftLot.version, unit: unit.name, factor: unit.factor,
      quantity: 1, base: unit.factor, price: 0, gross: unit.price, total: 0, cost: Math.round(gift.cost * unit.factor), gift: true });
  }
  for (const row of promotion?.replaces || []) {
    subtotal += row.gross - row.total;
    Object.assign(row, { price: row.listPrice, total: row.gross, markdown: 0, crossDiscount: 0 });
  }
  const voucher = args.voucher ? find(data.vouchers, String(args.voucher).trim().toUpperCase(), 'E-Voucher') : null;
  check(!voucher || (active(voucher) && voucher.expiry >= day() && subtotal - promo >= voucher.min &&
    (!voucher.member || voucher.member === member?.id)), 'E-Voucher đã hết hạn hoặc không đủ điều kiện.');
  const voucherDiscount = voucher ? Math.min(subtotal - promo, voucher.value) : 0;
  const points = Math.floor(num(args.points ?? 0, 'Điểm sử dụng', 0, member?.points ?? 0));
  const pointDiscount = points * (tier?.value || 0);
  check(pointDiscount <= subtotal - promo - voucherDiscount, 'Điểm quy đổi vượt số tiền cần thanh toán.');
  const total = subtotal - promo - voucherDiscount - pointDiscount;
  const gross = sum(lines, row => row.gross);
  const markdown = sum(lines, row => row.markdown || 0);
  const crossDiscount = sum(lines, row => row.crossDiscount || 0);
  let unallocated = promo + voucherDiscount + pointDiscount;
  let remaining = subtotal;
  for (const line of lines) {
    const deduction = remaining ? Math.min(line.total, Math.round(unallocated * line.total / remaining)) : 0;
    line.net = line.total - deduction;
    unallocated -= deduction;
    remaining -= line.total;
  }
  return { lines, gross, markdown, crossDiscount, promo, giftDiscount: promotion?.gift ? promotion.budgetCost : 0,
    promotion: promotion?.rule.id || '', promotionName: promotion?.rule.name || '', budgetCost: promotion?.budgetCost || 0,
    voucher: voucher?.id || '', voucherDiscount, points, pointDiscount, total,
    earned: tier ? Math.floor(total * tier.rate / 100 / tier.value) : 0,
    member: member?.id || '', memberName: member?.name || '', tier: tier?.name || '', signature: lines.map(line => [line.lot, line.version, line.base, line.net]).join('|') };
}

register('pos.member', 'pos', (data, args) => {
  const key = str(args.key, 'Số điện thoại hoặc mã hội viên', true, 50).toUpperCase();
  const row = data.members.find(member => active(member) && (member.id === key || member.phone === key));
  check(row, 'Không tìm thấy hội viên đang hoạt động.', 404);
  const tier = find(data.tiers, row.tier);
  return { id: row.id, name: row.name, points: row.points, tier: tier.name, value: tier.value };
});

register('pos.quote', 'pos', (data, args, user) => cashierRecord(quote(data, args, user)));
register('pos.hold', 'pos', (data, args, user) => {
  const pricing = quote(data, args, user);
  return post(data.held, 'TREO', { cashier: user.id, shift: openShift(data, user).id, cart: args.cart, total: pricing.total,
    reservations: pricing.lines.map(({ lot, base }) => ({ lot, base })),
    member: pricing.member, points: pricing.points, voucher: pricing.voucher, status: 'held' });
});

register('pos.release', 'pos', (data, args, user) => {
  const row = find(data.held, args.id, 'Đơn treo');
  check(row.cashier === user.id, 'Đơn treo thuộc thu ngân khác.', 403);
  if (args.cancel) str(args.reason, 'Lý do hủy');
  data.held.splice(data.held.indexOf(row), 1);
  return { ...row, status: args.cancel ? 'cancelled' : 'restored', reason: args.reason || '' };
});

register('pos.cancel', 'pos', (data, args, user) => {
  check(openShift(data, user), 'Chưa mở ca bán hàng.', 409);
  const cart = list(args.cart, 'Giỏ hàng');
  return { id: id('HUY'), reason: str(args.reason, 'Lý do hủy'), items: cart.length, status: 'cancelled' };
});

register('pos.checkout', 'pos', (data, args, user) => {
  const clientRef = str(args.clientRef, 'Mã yêu cầu', true, 90);
  const duplicate = data.invoices.find(row => row.clientRef === clientRef && row.cashier === user.id);
  if (duplicate) return cashierRecord(duplicate);
  const pricing = quote(data, args, user);
  check(pricing.total === args.expected && (args.offline === true || pricing.signature === args.signature),
    'Tồn kho hoặc giá đã thay đổi. Hãy tính lại đơn trước khi thanh toán.', 409);
  const method = select(args.method, ['cash', 'qr', 'card', 'wallet'], 'Phương thức thanh toán');
  check(args.offline !== true || method === 'cash', 'Giao dịch ngoại tuyến chỉ dùng tiền mặt.');
  const shift = openShift(data, user);
  let occurredAt = now();
  if (args.offline === true) {
    const timestamp = Date.parse(args.occurredAt);
    check(args.shift === shift.id && Number.isFinite(timestamp) && timestamp >= Date.parse(shift.date) &&
      timestamp <= Date.now() + 60000, 'Ca hoặc giờ thanh toán ngoại tuyến không khớp.', 409);
    occurredAt = new Date(timestamp).toISOString();
  }
  const tendered = method === 'cash' ? money(args.tendered, 'Tiền khách đưa', pricing.total) : pricing.total;
  const reference = method === 'cash' ? '' : str(args.reference, 'Mã xác nhận thanh toán mô phỏng', true, 100);
  check(!reference || !data.invoices.some(row => row.reference === reference), 'Mã xác nhận đã được sử dụng.', 409);
  if (pricing.promotion) {
    const promo = find(data.promotions, pricing.promotion);
    promo.used += pricing.budgetCost;
    if (pricing.giftDiscount) promo.gifted++;
    if (promo.used >= promo.budget || promo.type === 'gift' && promo.gifted >= promo.giftCap) promo.status = 'exhausted';
  }
  if (pricing.voucher) find(data.vouchers, pricing.voucher).status = 'used';
  if (pricing.member) {
    const member = find(data.members, pricing.member);
    member.points += pricing.earned - pricing.points;
    member.spending += pricing.total;
    member.tier = memberTier(data, member.spending).id;
  }
  for (const line of pricing.lines) tracked(find(data.lots, line.lot), 'floor', -line.base);
  const { signature, budgetCost, ...rest } = pricing;
  return cashierRecord(post(data.invoices, 'HD', { ...rest, clientRef, method, tendered, change: tendered - pricing.total, reference,
    offline: args.offline === true, cashier: user.id, shift: shift.id, date: occurredAt, status: 'paid' }));
});

register('returns.create', 'returns.create', (data, args, user) => {
  check(openShift(data, user), 'Cần một ca bán hàng đang mở.', 409);
  const invoice = find(userInvoices(data, user), args.invoice, 'Hóa đơn');
  check(invoice.status === 'paid' && daysLeft(vietnamDate(invoice.date)) >= -7, 'Hóa đơn không hợp lệ hoặc đã quá 7 ngày.');
  const index = num(args.index, 'Dòng hàng', 0, invoice.lines.length - 1);
  const line = invoice.lines[index];
  check(line && !line.gift, 'Mặt hàng không đủ điều kiện đổi trả.');
  const orderQty = amount(args.quantity, 'Lượng trả');
  const previous = data.returns.filter(row => row.invoice === invoice.id && row.index === index && row.status !== 'rejected');
  const previousQty = sum(previous, row => row.quantity);
  check(orderQty <= qty(line.quantity - previousQty), 'Số lượng trả vượt lượng còn lại trên hóa đơn.');
  const lineNet = line.net ?? line.total;
  const refund = Math.round(lineNet * (previousQty + orderQty) / line.quantity) - sum(previous, row => row.refund);
  const flow = select(args.flow, ['refund', 'exchange'], 'Loại đổi trả');
  check(flow !== 'exchange' || data.permissions[user.role].includes('pos'), 'Cần quyền POS để bán sản phẩm đổi.', 403);
  const replacement = flow === 'exchange' ? find(data.products.filter(active), args.replacement, 'Sản phẩm đổi') : null;
  const type = select(args.condition, ['resell', 'damaged'], 'Tình trạng hàng');
  const lot = find(data.lots, line.lot, 'Lô hàng gốc');
  check(type === 'damaged' || daysLeft(lot.expiry) > 0, 'Lô gốc hết hạn, cần ghi nhận hàng không thể bán.');
  const replacementQuantity = replacement ? amount(args.replacementQuantity, 'Số lượng đổi') : 0;
  return post(data.returns, 'DT', { invoice: invoice.id, index, product: line.product, name: line.name, lot: line.lot, quantity: orderQty,
    base: qty(orderQty * line.factor), refund, condition: type, reason: str(args.reason, 'Lý do đổi trả'), status: 'pending',
    flow, replacement: replacement?.id || '', replacementQuantity, by: user.id });
});

register('returns.approve', 'returns.approve', (data, args, user) => {
  const row = find(data.returns, args.id, 'Phiếu đổi trả');
  ensureStatus(row, 'pending');
  check(row.by !== user.id, 'Người lập không được tự duyệt phiếu đổi trả.', 403);
  const decision = select(args.decision, ['approved', 'rejected'], 'Quyết định');
  return Object.assign(row, { status: decision, reviewer: user.id, note: str(args.reason, 'Lý do từ chối', decision === 'rejected') });
});

register('returns.complete', 'returns.create', (data, args, user) => {
  const row = find(data.returns, args.id, 'Phiếu đổi trả');
  check(row.by === user.id, 'Phiếu đổi trả thuộc thu ngân khác.', 403);
  ensureStatus(row, 'approved');
  const shift = openShift(data, user);
  check(shift, 'Mở ca trước khi hoàn tiền.', 409);
  const theoretical = shiftDetails(data, shift).expected;
  const lot = find(data.lots, row.lot);
  const invoice = find(data.invoices, row.invoice);
  if (row.condition === 'resell') {
    const shelf = find(data.positions, lot.shelf, 'Kệ hàng gốc');
    check(daysLeft(lot.expiry) > 0 && active(shelf) && shelf.product === lot.product &&
      qty(sum(data.lots.filter(l => l.shelf === shelf.id), l => l.floor) + row.base) <= shelf.capacity,
    'Lô hoặc kệ hàng không còn đủ điều kiện nhập lại.', 409);
    tracked(lot, 'floor', row.base);
  }
  if (row.flow === 'exchange') {
    check(data.permissions[user.role].includes('pos'), 'Cần quyền POS để bán sản phẩm đổi.', 403);
    const product = find(data.products, row.replacement);
    const cart = [{ product: product.id, barcode: product.units[0].barcode, quantity: row.replacementQuantity }];
    const replacement = quote(data, { cart }, user);
    const difference = replacement.total - row.refund;
    check(args.difference !== '' && Number(args.difference) === difference, 'Chênh lệch đổi hàng hiện tại là ' + difference.toLocaleString('vi-VN') + ' ₫. Nhập số chính xác để xác nhận.', 409);
    check(theoretical >= -difference, 'Két tiền không đủ để hoàn chênh lệch.', 409);
    const newInvoice = actions['pos.checkout'].work(data, { cart, expected: replacement.total, signature: replacement.signature,
      method: 'cash', tendered: replacement.total, clientRef: 'DOI-' + row.id }, user);
    Object.assign(row, { exchangeInvoice: newInvoice.id, difference });
  } else {
    check(theoretical >= row.refund, 'Két tiền không đủ để hoàn tiền.', 409);
  }
  if (invoice.member) {
    const member = find(data.members, invoice.member);
    const cumulative = sum(data.returns.filter(item => item.invoice === invoice.id && item.status === 'done'), item => item.refund) + row.refund;
    const recovered = sum(data.returns.filter(item => item.invoice === invoice.id && item.status === 'done'), item => item.pointsRecovered || 0);
    const target = invoice.total ? Math.floor((invoice.earned || 0) * Math.min(1, cumulative / invoice.total)) : 0;
    row.pointsRecovered = Math.min(member.points, Math.max(0, target - recovered));
    member.points -= row.pointsRecovered;
    member.spending = Math.max(0, member.spending - row.refund);
    member.tier = memberTier(data, member.spending).id;
  }
  return Object.assign(row, { status: 'done', shift: shift.id, completedAt: now() });
});

register('shifts.open', 'shifts.operate', (data, args, user) => {
  check(!data.shifts.some(row => row.cashier === user.id && ['open', 'recount'].includes(row.status)), 'Bạn đã có ca làm việc chưa kết thúc.');
  return post(data.shifts, 'CA', { cashier: user.id, opening: money(args.opening, 'Quỹ đầu ca'), status: 'open' });
});

register('shifts.close', 'shifts.operate', (data, args, user) => {
  const row = find(data.shifts, args.id, 'Ca bán hàng');
  check(row.cashier === user.id, 'Ca bán hàng thuộc thu ngân khác.', 403);
  ensureStatus(row, 'open', 'recount');
  check(!data.held.some(item => item.shift === row.id), 'Còn đơn hàng đang treo. Hãy xử lý trước khi đóng ca.', 409);
  const actual = money(args.actual, 'Tiền mặt thực đếm');
  const difference = actual - shiftDetails(data, row).expected;
  return Object.assign(row, { actual, difference, reason: str(args.reason, 'Giải trình chênh lệch', difference !== 0),
    status: 'pending', closedAt: now() });
});

register('shifts.reconcile', 'shifts.reconcile', (data, args, user) => {
  const row = find(data.shifts, args.id, 'Ca bán hàng');
  ensureStatus(row, 'pending');
  check(row.cashier !== user.id, 'Thu ngân không được tự đối soát ca.', 403);
  const decision = select(args.decision, ['closed', 'recount'], 'Quyết định');
  return Object.assign(row, { status: decision, reconciledBy: user.id, reconcileNote: str(args.reason, 'Lý do kiểm đếm lại', decision === 'recount') });
});

register('users.save', 'users.write', (data, args, user) => {
  const existing = args.id ? find(data.users, args.id, 'Tài khoản') : null;
  const role = select(args.role, Object.keys(roles), 'Vai trò');
  check(user.role === 'admin' || !['admin', 'manager'].includes(role) && !['admin', 'manager'].includes(existing?.role),
    'Chỉ quản trị viên được sửa tài khoản quản trị hoặc quản lý.', 403);
  const username = existing?.id || str(args.username, 'Tên đăng nhập', true, 40).toLowerCase();
  const state = status(args.status);
  check(existing || /^[a-z0-9._-]{3,40}$/.test(username) && !data.users.some(row => row.id === username), 'Tên đăng nhập không hợp lệ hoặc đã tồn tại.');
  check(username !== user.id || role === user.role && state === 'active', 'Không thể tự khóa hoặc tự đổi vai trò.', 403);
  check(existing?.role !== 'admin' || role === 'admin' && state === 'active' ||
    data.users.some(row => row.id !== username && row.role === 'admin' && active(row)), 'Phải giữ ít nhất một quản trị viên đang hoạt động.');
  const password = str(args.password, 'Mật khẩu', !existing, 128);
  check(!password || password.length >= 8, 'Mật khẩu phải có ít nhất 8 ký tự.');
  const row = { id: username, name: str(args.name, 'Họ tên'), role, status: state,
    hash: password ? passwordHash(password) : existing.hash };
  if (existing) Object.assign(existing, row);
  else data.users.push(row);
  return secureUsers([row])[0];
});

register('users.permissions', 'users.write', (data, args, user) => {
  const role = select(args.role, Object.keys(roles), 'Vai trò');
  check(role !== 'admin' && (user.role === 'admin' || role !== 'manager'), 'Vai trò được bảo vệ.', 403);
  check(Array.isArray(args.permissions) && args.permissions.every(permission => Object.hasOwn(rights, permission)), 'Danh sách quyền không hợp lệ.');
  for (const permission of args.permissions) {
    check(!Object.hasOwn(countPermissionRoles, permission) || countPermissionRoles[permission] === role,
      'Quyền kiểm kê này chỉ dành cho vai trò ' + roles[countPermissionRoles[permission]] + '.', 403);
    check(permission !== 'users.write' || role === 'manager' && user.role === 'admin', 'Quyền quản trị tài khoản chỉ dành cho quản trị viên và quản lý.', 403);
    check(user.role === 'admin' || data.permissions[user.role].includes(permission) || data.permissions[role].includes(permission),
      'Không thể cấp quyền vượt thẩm quyền của bạn.', 403);
  }
  const previous = [...data.permissions[role]];
  data.permissions[role] = [...new Set(['dashboard', ...args.permissions])];
  return { id: role, previousPermissions: previous, permissions: data.permissions[role] };
});

module.exports = { actions, views, check, secureUsers };
