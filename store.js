const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const roles = {
  admin: 'Quản trị viên hệ thống', manager: 'Quản lý siêu thị', cashier: 'Thu ngân',
  warehouse: 'Nhân viên kho', floor: 'Nhân viên quầy kệ', buyer: 'Nhân viên mua hàng',
  accountant: 'Kế toán', service: 'Nhân viên CSKH'
};

const countPermissionRoles = {
  'counts.review': 'accountant',
  'counts.enter': 'warehouse',
  'counts.approve': 'manager'
};

const defaults = {
  admin: ['dashboard', 'users', 'audit'],
  manager: ['dashboard', 'catalog', 'catalog.write', 'scales', 'planogram', 'planogram.write',
    'stock', 'receipts', 'fefo', 'counts', 'counts.approve', 'disposal', 'disposal.approve',
    'supplierReturns', 'supplierReturns.approve', 'suppliers', 'proposals', 'po', 'po.approve',
    'markdown', 'markdown.write', 'promotions', 'promotions.write', 'crossSell', 'crossSell.write',
    'members', 'complaints', 'complaints.approve', 'finance', 'finance.approve',
    'invoices', 'returns', 'returns.approve', 'shifts', 'reports', 'users', 'audit'],
  cashier: ['dashboard', 'pos', 'invoices', 'returns', 'returns.create', 'shifts', 'shifts.operate'],
  warehouse: ['dashboard', 'stock', 'receipts', 'receipts.create', 'fefo', 'fefo.pick',
    'counts', 'counts.enter', 'disposal', 'disposal.create', 'disposal.execute',
    'supplierReturns', 'supplierReturns.create', 'supplierReturns.execute', 'planogram'],
  floor: ['dashboard', 'planogram', 'scales', 'scales.sync', 'fefo', 'fefo.shelve', 'stock',
    'disposal', 'disposal.create'],
  buyer: ['dashboard', 'suppliers', 'suppliers.write', 'proposals', 'proposals.write', 'po', 'po.send'],
  accountant: ['dashboard', 'shifts', 'shifts.reconcile', 'counts', 'counts.review',
    'finance', 'finance.create', 'invoices', 'reports'],
  service: ['dashboard', 'members', 'members.write', 'complaints', 'complaints.write']
};

const rights = {
  dashboard: 'Tổng quan', pos: 'Vận hành POS', invoices: 'Xem hóa đơn',
  returns: 'Xem đổi trả', 'returns.create': 'Lập / hoàn tiền đổi trả', 'returns.approve': 'Duyệt đổi trả',
  shifts: 'Xem ca bán hàng', 'shifts.operate': 'Mở / đóng ca của mình', 'shifts.reconcile': 'Đối soát ca',
  catalog: 'Xem danh mục', 'catalog.write': 'Sửa danh mục, sản phẩm, giá & ĐVT',
  scales: 'Xem bảng giá PLU', 'scales.sync': 'Đồng bộ bảng giá PLU',
  stock: 'Xem tồn kho', planogram: 'Xem Planogram', 'planogram.write': 'Cấu hình Planogram',
  receipts: 'Xem phiếu nhập', 'receipts.create': 'Nhập kho theo lô',
  fefo: 'Xem lệnh FEFO', 'fefo.pick': 'Lập lệnh và lấy hàng', 'fefo.shelve': 'Xác nhận xếp kệ',
  counts: 'Xem phiếu kiểm kê', 'counts.enter': 'Nhập kiểm đếm mù', 'counts.review': 'Lập và đối soát kiểm kê',
  'counts.approve': 'Phê duyệt điều chỉnh tồn kho',
  disposal: 'Xem biên bản xuất hủy', 'disposal.create': 'Lập biên bản xuất hủy',
  'disposal.approve': 'Duyệt xuất hủy', 'disposal.execute': 'Thực hiện xuất hủy',
  supplierReturns: 'Xem phiếu trả NCC', 'supplierReturns.create': 'Lập phiếu trả NCC',
  'supplierReturns.approve': 'Duyệt trả NCC', 'supplierReturns.execute': 'Xuất trả NCC',
  suppliers: 'Xem nhà cung cấp', 'suppliers.write': 'Quản lý nhà cung cấp',
  proposals: 'Xem đề xuất mua', 'proposals.write': 'Tính ROP và trình đơn',
  po: 'Xem đơn PO', 'po.approve': 'Duyệt đơn PO', 'po.send': 'Gửi đơn PO',
  markdown: 'Xem Dynamic Markdown', 'markdown.write': 'Cấu hình Dynamic Markdown',
  promotions: 'Xem khuyến mãi', 'promotions.write': 'Cấu hình khuyến mãi',
  crossSell: 'Xem quy tắc bán chéo', 'crossSell.write': 'Cấu hình bán chéo',
  members: 'Xem hội viên', 'members.write': 'Quản lý hội viên, hạng thẻ & voucher',
  complaints: 'Xem khiếu nại', 'complaints.write': 'Tiếp nhận / xử lý khiếu nại',
  'complaints.approve': 'Duyệt hướng giải quyết khiếu nại',
  finance: 'Xem công nợ', 'finance.create': 'Lập ủy nhiệm chi', 'finance.approve': 'Duyệt ủy nhiệm chi',
  reports: 'Xem báo cáo', users: 'Xem tài khoản', 'users.write': 'Quản lý tài khoản và quyền', audit: 'Xem Audit Log'
};
defaults.admin.push('users.write');
defaults.manager.push('users.write', 'scales.sync');

const demo = [
  ['admin', 'admin', 'Quản trị hệ thống'], ['quanly01', 'manager', 'Nguyễn Trọng Tuyển'],
  ['thungan01', 'cashier', 'Mai Thúy Vy'], ['nvkho01', 'warehouse', 'Phạm Quốc Tiến'],
  ['nvquayke01', 'floor', 'Trần Minh Khôi'], ['nvmuahang01', 'buyer', 'Phạm Thị Khánh Hòa'],
  ['ketoan01', 'accountant', 'Lê Hoàng Anh'], ['cskh01', 'service', 'Võ Ngọc Hân']
];
const demoPassword = 'SieuThi@123';
const day = (offset = 0) => {
  const vietnam = new Date(Date.now() + 7 * 3600000 + offset * 86400000);
  return vietnam.toISOString().slice(0, 10);
};
const now = () => new Date().toISOString();
const vietnamDate = (value) => value.length === 10 ? value : new Date(Date.parse(value) + 7 * 3600000).toISOString().slice(0, 10);
const id = (prefix) => prefix + '-' + randomBytes(4).toString('hex').toUpperCase();
const daysLeft = (date) => Math.round((Date.parse(date) - Date.parse(day())) / 86400000);
const sum = (items, get) => items.reduce((total, item) => total + get(item), 0);
const qty = (value) => Math.round(value * 1000) / 1000;
const available = (data, product, area) => qty(sum(data.lots.filter(l => l.product === product && daysLeft(l.expiry) > 0), l =>
  area ? l[area] : l.storage + l.floor));

function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password, hash) {
  const actual = Buffer.from(hash.split(':')[1], 'hex');
  const calculated = Buffer.from(passwordHash(password, hash.split(':')[0]).split(':')[1], 'hex');
  return timingSafeEqual(actual, calculated);
}

function seed() {
  const categories = [
    ['DM_TPK', 'Thực phẩm khô & Đồ uống'], ['DM_TPTS', 'Thực phẩm tươi sống'],
    ['DM_SUA', 'Sữa & Chế phẩm từ sữa'], ['DM_HMP', 'Hóa mỹ phẩm'],
    ['DM_NGK', 'Nước giải khát', 'DM_TPK'], ['DM_BK', 'Bánh kẹo & Snack', 'DM_TPK'],
    ['DM_RAUCU', 'Rau củ quả sạch', 'DM_TPTS'], ['DM_THIT', 'Thịt tươi sống', 'DM_TPTS'],
    ['DM_SUATT', 'Sữa tươi tiệt trùng', 'DM_SUA'], ['DM_VSCN', 'Chăm sóc cá nhân', 'DM_HMP'],
    ['DM_NGK_GAS', 'Nước ngọt có gas', 'DM_NGK'], ['DM_SNACK', 'Snack đóng gói', 'DM_BK']
  ].map(([id, name, parent = '']) => ({ id, name, parent, status: 'active' }));
  const suppliers = [
    ['NCC_VNM', 'Vinamilk', '02854155555', 'sales@vinamilk.com.vn', 2, 100000000, 18500000, 6, 12],
    ['NCC_COCA', 'Coca-Cola Việt Nam', '02838961000', 'order@cocacola.vn', 3, 80000000, 12000000],
    ['NCC_DALAT', 'DalatGAP', '02633822111', 'cungung@dalatgap.vn', 1, 40000000, 5400000],
    ['NCC_UNILV', 'Unilever Việt Nam', '02854135678', 'b2b@unilever.vn', 4, 90000000, 22000000]
  ].map(([id, name, phone, email, lead, limit, debt, pack = 1, moq = 1], i) => ({
    id, name, phone, email, lead, limit, debt, pack, moq, bank: 'Tài khoản minh họa • 012345670' + i, status: 'active'
  }));
  const products = [
    ['SP001', 'Sữa tươi Vinamilk ít đường 1L', 'Vinamilk', 'DM_SUATT', 'NCC_VNM', '', 30, 10, 25500, true, '🥛', [['Hộp 1L', 1, '8934673100011', 38000], ['Thùng', 12, '8934673100012', 432000]]],
    ['SP002', 'Sữa chua uống Probi 65ml', 'Vinamilk', 'DM_SUATT', 'NCC_VNM', '', 25, 7, 3900, true, '🥤', [['Chai', 1, '8934673100022', 6000], ['Lốc', 5, '8934673100021', 28000]]],
    ['SP003', 'Thịt ba rọi heo VietGAP', 'DalatMeat', 'DM_THIT', 'NCC_DALAT', 'PLU1001', 10, 5, 102000, true, '🥩', [['Kg', 1, '2001001000001', 145000]]],
    ['SP004', 'Xà lách thủy canh Đà Lạt', 'DalatGAP', 'DM_RAUCU', 'NCC_DALAT', 'PLU1002', 12, 5, 26000, true, '🥬', [['Kg', 1, '2001002000002', 42000]]],
    ['SP005', 'Coca-Cola lon 330ml', 'Coca-Cola', 'DM_NGK_GAS', 'NCC_COCA', '', 60, 20, 6500, false, '🥫', [['Lon', 1, '8935049500330', 10000], ['Lốc', 6, '8935049500336', 57000], ['Thùng', 24, '8935049500324', 216000]]],
    ['SP006', 'Snack Oishi vị phô mai 45g', 'Oishi', 'DM_SNACK', 'NCC_COCA', '', 30, 12, 7500, false, '🍟', [['Gói', 1, '8934803000451', 12000]]],
    ['SP007', 'Bàn chải P/S lông tơ mềm mại', 'P/S', 'DM_VSCN', 'NCC_UNILV', '', 15, 3, 19000, false, '🪥', [['Cây', 1, '8934868100111', 29000]]],
    ['SP008', 'Kem đánh răng P/S Bảo vệ 123', 'P/S', 'DM_VSCN', 'NCC_UNILV', '', 20, 6, 24000, false, '🫧', [['Tuýp', 1, '8934868100222', 36000]]],
    ['SP009', 'Bánh mì Sandwich Lạt 350g', 'Kinh Đô', 'DM_BK', 'NCC_VNM', 'PLU2001', 10, 6, 17000, true, '🍞', [['Túi', 1, '8934680002001', 26000]]]
  ].map(([id, name, brand, category, supplier, plu, safety, rate, cost, markdown, emoji, units]) => ({
    id, name, brand, category, supplier, plu, safety, rate, cost, markdown, emoji, status: 'active',
    units: units.map(([name, factor, barcode, price]) => ({ name, factor, barcode, price }))
  }));
  const positions = [
    ['KHO-A01-T1', 'storage', '', 300, 0, 0], ['KHO-A02-T1', 'storage', '', 500, 0, 0],
    ['KHO-B01-T1', 'storage', '', 100, 0, 0], ['KHO-B02-T1', 'storage', '', 150, 0, 0],
    ['KE-D01-T2', 'floor', 'SP001', 60, 15, 50], ['KE-D02-T1', 'floor', 'SP003', 30, 8, 25],
    ['KE-D03-T2', 'floor', 'SP005', 120, 24, 96], ['KE-D03-T3', 'floor', 'SP006', 80, 15, 60],
    ['KE-D04-T1', 'floor', 'SP007', 50, 10, 40], ['KE-D04-T2', 'floor', 'SP008', 50, 10, 40],
    ['KE-D01-T1', 'floor', 'SP009', 40, 8, 30], ['KE-D01-T3', 'floor', 'SP002', 60, 15, 50],
    ['KE-D02-T2', 'floor', 'SP004', 50, 12, 35]
  ].map(([id, area, product, capacity, min, max]) => ({ id, area, product, capacity, min, max, status: 'active' }));
  const lots = [
    ['SP001-01', 'SP001', 20, 12, 2, 'KHO-A01-T1', 'KE-D01-T2'],
    ['SP001-02', 'SP001', 60, 28, 120, 'KHO-A01-T1', 'KE-D01-T2'],
    ['SP002-01', 'SP002', 8, 10, 4, 'KHO-A01-T1', 'KE-D01-T3'],
    ['SP003-01', 'SP003', 10, 6, 1, 'KHO-B01-T1', 'KE-D02-T1'],
    ['SP004-EXP', 'SP004', 0, 4, -2, 'KHO-B01-T1', 'KE-D02-T2'],
    ['SP004-02', 'SP004', 6, 10, 3, 'KHO-B01-T1', 'KE-D02-T2'],
    ['SP005-01', 'SP005', 160, 80, 300, 'KHO-A02-T1', 'KE-D03-T2'],
    ['SP006-01', 'SP006', 55, 40, 180, 'KHO-A02-T1', 'KE-D03-T3'],
    ['SP007-01', 'SP007', 20, 20, 700, 'KHO-B02-T1', 'KE-D04-T1'],
    ['SP008-01', 'SP008', 4, 8, 500, 'KHO-B02-T1', 'KE-D04-T2'],
    ['SP009-01', 'SP009', 4, 10, 2, 'KHO-A01-T1', 'KE-D01-T1']
  ].map(([batch, product, storage, floor, due, location, shelf]) => ({
    id: 'LOT-' + batch, product, supplier: products.find(row => row.id === product).supplier,
    storage, floor, expiry: day(due), manufactured: day(-25), location, shelf, version: 1
  }));
  const tiers = [
    ['Đồng', 0, 1], ['Bạc', 5000000, 2], ['Vàng', 15000000, 3], ['Kim Cương', 30000000, 5]
  ].map(([name, threshold, rate], index) => ({ id: 'HT00' + (index + 1), name, threshold, rate, value: 1000 }));
  const members = [
    ['Nguyễn Văn An', '0912345678', 120, 6500000, 2], ['Trần Thị Bích', '0987654321', 450, 18200000, 3],
    ['Lê Minh Tuấn', '0933112233', 35, 1200000, 1], ['Phạm Thảo Nhi', '0909888777', 980, 35400000, 4]
  ].map(([name, phone, points, spending, tier], index) => ({
    id: 'HV00' + (index + 1), name, phone, points, spending, tier: 'HT00' + tier, status: 'active'
  }));
  const invoices = [];
  const sales = [[12, 4, 1, 3], [18, 5, 3, 2], [15, 6, 2, 4], [25, 6, 3, 6], [19, 4, 4, 4], [31, 9, 3, 5], [29, 6, 5, 7]];
  sales.forEach((period, index) => period.forEach((amount, n) => {
    const p = products[[4, 0, 2, 5][n]];
    const unit = p.units[0];
    const lot = lots.find(l => l.product === p.id);
    const total = amount * unit.price;
    invoices.push({ id: 'HD-' + String(1001 + invoices.length), date: day(index - 6) + 'T0' + (n + 2) + ':15:00.000Z',
      cashier: 'thungan01', shift: index === 6 ? 'CA-02' : 'CA-01', method: ['cash', 'qr', 'card', 'wallet'][n],
      member: index % 2 === 0 ? members[n].id : '', gross: total, total, markdown: 0, promo: 0, pointDiscount: 0,
      status: 'paid', lines: [{ product: p.id, name: p.name, lot: lot.id, unit: unit.name, factor: 1, quantity: amount,
        base: amount, price: unit.price, gross: total, total, cost: p.cost * amount }] });
  }));
  return {
    users: demo.map(([id, role, name]) => ({ id, role, name, status: 'active', hash: passwordHash(demoPassword) })),
    permissions: structuredClone(defaults), categories, suppliers, products, positions, lots, tiers, members, invoices,
    shifts: [
      { id: 'CA-01', cashier: 'thungan01', date: day(-1), opening: 2000000, actual: 2000000, difference: 0, status: 'closed' },
      { id: 'CA-02', cashier: 'thungan01', date: day() + 'T00:00:00.000Z', opening: 2000000, status: 'open' }
    ],
    markdowns: [
      { id: 'DMK-SUA', name: 'Giảm giá sữa cận hạn', category: 'DM_SUATT', product: '', floor: 15000,
        bands: [{ from: 1, to: 1, rate: 50 }, { from: 2, to: 3, rate: 30 }, { from: 4, to: 5, rate: 20 }] },
      { id: 'DMK-THIT', name: 'Giảm giá thịt tươi cận hạn', category: 'DM_THIT', product: '', floor: 60000,
        bands: [{ from: 1, to: 1, rate: 50 }, { from: 2, to: 3, rate: 25 }] }
    ].map(r => ({ ...r, start: day(-7), end: day(60), priority: 'markdown', status: 'active', version: 1 })),
    promotions: [
      { id: 'KM-001', name: 'Giảm 10% đồ uống', type: 'percent', value: 10, category: 'DM_NGK', min: 0, budget: 20000000, used: 1450000, start: day(-5), end: day(20), status: 'active' },
      { id: 'KM-002', name: 'Giảm 50.000₫ đơn từ 500.000₫', type: 'fixed', value: 50000, category: '', min: 500000, budget: 10000000, used: 3500000, start: day(-5), end: day(15), status: 'active' }
    ],
    crossRules: [
      { id: 'BC-001', anchor: 'SP005', product: 'SP006', price: 10000, priority: 1, status: 'active' },
      { id: 'BC-002', anchor: 'SP007', product: 'SP008', price: 32000, priority: 1, status: 'active' },
      { id: 'BC-003', anchor: 'SP001', product: 'SP009', price: 24000, priority: 2, status: 'active' }
    ],
    complaints: [
      { id: 'KN-001', date: now(), member: 'HV003', supplier: 'NCC_DALAT', type: 'Chất lượng', invoice: '',
        content: 'Xà lách bị dập lá bên trong túi đóng gói.', solution: '', status: 'processing', by: 'cskh01' },
      { id: 'KN-002', date: day(-2), member: 'HV001', supplier: '', type: 'Giá cả', invoice: '',
        content: 'Giá trên kệ khác với giá tính tại POS.', solution: 'Hoàn chênh lệch và cập nhật bảng giá.', status: 'done', by: 'cskh01' }
    ],
    receipts: [
      { id: 'PN-001', date: day(-6), due: day(-3), supplier: 'NCC_VNM', doc: 'GH-VNM001', total: 18500000, paid: 0, status: 'done', lines: [] },
      { id: 'PN-002', date: day(-10), due: day(5), supplier: 'NCC_COCA', doc: 'GH-CC001', total: 12000000, paid: 0, status: 'done', lines: [] },
      { id: 'PN-003', date: day(-40), due: day(-32), supplier: 'NCC_DALAT', doc: 'GH-DL001', total: 5400000, paid: 0, status: 'done', lines: [] },
      { id: 'PN-004', date: day(-11), due: day(10), supplier: 'NCC_UNILV', doc: 'GH-UL001', total: 22000000, paid: 0, status: 'done', lines: [] }
    ],
    // Tiền PO mẫu ghi sẵn VAT 10% (tiền hàng + VAT + phí vận chuyển), cùng cách tính với gửi duyệt và duyệt PO.
    purchaseOrders: [
      { id: 'PO-001', date: day(), due: day(2), supplier: 'NCC_VNM', status: 'pending', vatPercent: 10, shipping: 0,
        subtotal: 312000, vat: 31200, total: 343200,
        lines: [{ product: 'SP002', quantity: 80, cost: 3900, received: 0 }], by: 'nvmuahang01' },
      { id: 'PO-002', date: day(-2), due: day(2), supplier: 'NCC_UNILV', status: 'sent', vatPercent: 10, shipping: 0,
        subtotal: 1440000, vat: 144000, total: 1584000,
        lines: [{ product: 'SP008', quantity: 60, cost: 24000, received: 0 }], by: 'nvmuahang01' }
    ],
    disposal: [{ id: 'XH-001', date: day(), lot: 'LOT-SP004-EXP', area: 'floor', quantity: 2,
      reason: 'Hàng hết hạn sử dụng', status: 'pending', by: 'nvkho01' }],
    transfers: [], counts: [], proposals: [], payments: [], returns: [], supplierReturns: [], held: [],
    vouchers: [{ id: 'GREEN20', member: '', value: 20000, min: 100000, expiry: day(35), status: 'active' }],
    audit: [
      { id: 'LOG-003', date: now(), by: 'nvkho01', action: 'disposal.create', record: 'XH-001', old: null, next: { status: 'pending' }, ip: 'Dữ liệu mẫu' },
      { id: 'LOG-002', date: day(-1) + 'T08:30:00.000Z', by: 'nvmuahang01', action: 'po.send', record: 'PO-002', old: { status: 'approved' }, next: { status: 'sent' }, ip: 'Dữ liệu mẫu' },
      { id: 'LOG-001', date: day(-2) + 'T02:00:00.000Z', by: 'quanly01', action: 'markdown.save', record: 'DMK-SUA', old: null, next: { version: 1 }, ip: 'Dữ liệu mẫu' }
    ],
    scale: { date: '', version: 0, status: 'waiting' }
  };
}

// Nhóm hàng mà mỗi nhà cung cấp được phép cung cấp. Dữ liệu cũ chưa có trường này thì suy ra từ các sản phẩm đang gán,
// nên không phát sinh vi phạm ngay khi nạp.
function fillSupplierCategories(data) {
  for (const supplier of data.suppliers) {
    if (Array.isArray(supplier.categories)) continue;
    supplier.categories = [...new Set(data.products.filter(row => row.supplier === supplier.id).map(row => row.category))];
  }
  return data;
}

// Đơn mua cũ chưa ghi VAT và còn chờ duyệt (hoặc bị trả về Nháp): gán VAT mặc định 10% và tính lại tiền theo cùng cách
// với gửi duyệt, để tổng tiền khớp hạn mức công nợ và không đổi khi duyệt. Đơn đã duyệt, đã gửi, đã nhập hoặc bị từ chối
// giữ nguyên tổng tiền đã ghi: không sửa số liệu của chứng từ đã chốt.
function fillOrderVat(data) {
  for (const order of data.purchaseOrders) {
    if (order.vatPercent !== undefined || !['pending', 'draft'].includes(order.status)) continue;
    const subtotal = Math.round(sum(order.lines, line => line.quantity * line.cost));
    const vat = Math.round(subtotal * 10 / 100);
    Object.assign(order, { vatPercent: 10, shipping: 0, subtotal, vat, total: subtotal + vat });
  }
  return data;
}

function openStore() {
  const file = process.env.QLST_DATA_FILE || path.join(__dirname, '.data', 'store.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const save = (data) => {
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(temp, file);
  };
  const data = fillOrderVat(fillSupplierCategories(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : seed()));
  data.notifications ||= [];
  if (data.permissions.manager.includes('counts.review') && !data.permissions.manager.includes('counts.approve')) {
    data.permissions.manager.push('counts.approve');
  }
  for (const [role, permissions] of Object.entries(data.permissions)) {
    data.permissions[role] = permissions.filter(permission => !Object.hasOwn(countPermissionRoles, permission) ||
      countPermissionRoles[permission] === role);
  }
  if (!fs.existsSync(file)) save(data);
  return { data, save };
}

module.exports = { roles, rights, countPermissionRoles, demo, demoPassword, day, now, vietnamDate, id, daysLeft, sum, qty, available, passwordHash, verifyPassword, openStore };
