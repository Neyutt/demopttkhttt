// Nhập kho hàng hóa theo lô. Đặc tả Word: use case 2.3.2.10, mục 4.3.9, bảng 3.18 (NhaCungCap), 3.22–3.23 (PhieuNhapKho).
// Kiểm thử gọi API HTTP của server.js thật, dữ liệu mẫu mới trong thư mục tạm; không đụng .data/store.json.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { day } = require('../store');

async function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qlst-nhapkho-'));
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, QLST_DATA_FILE: path.join(dir, 'store.json'), QLST_PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const port = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('Máy chủ không khởi động: ' + out)), 20000);
    child.stdout.on('data', chunk => {
      out += chunk;
      const match = /127\.0\.0\.1:(\d+)/.exec(out);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    });
    child.stderr.on('data', chunk => { out += chunk; });
    child.on('exit', code => { clearTimeout(timer); reject(new Error('Máy chủ dừng (' + code + '): ' + out)); });
  });
  const base = 'http://127.0.0.1:' + port;
  const cookies = new Map();
  async function as(username) {
    if (!cookies.has(username)) {
      const res = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: 'SieuThi@123' }) });
      assert.equal(res.status, 200, 'Đăng nhập ' + username);
      cookies.set(username, res.headers.get('set-cookie').split(';')[0]);
    }
    const call = async (method, url, payload) => {
      const res = await fetch(base + url, { method, headers: { Cookie: cookies.get(username), 'Content-Type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload) });
      return { status: res.status, body: await res.json() };
    };
    return { view: name => call('GET', '/api/view/' + name), act: (name, payload = {}) => call('POST', '/api/action/' + name, payload) };
  }
  const stop = () => new Promise(resolve => { child.once('exit', resolve); child.kill(); })
    .then(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { as, stop };
}
const ok = (res, label = '') => { assert.equal(res.status, 200, label + ' ' + JSON.stringify(res.body)); return res.body; };
const fails = (res, status, pattern) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (pattern) assert.match(res.body.error, pattern);
};
async function fresh(t) {
  const srv = await startServer();
  t.after(srv.stop);
  return { srv, warehouse: await srv.as('nvkho01'), manager: await srv.as('quanly01') };
}
// Một dòng lô hàng hợp lệ; ghi đè từng trường khi cần thử ràng buộc.
const lot = (fields = {}) => ({ product: 'SP004', location: 'KHO-B01-T1', batch: 'LOT-XL-01', manufactured: day(-1), expiry: day(10),
  declared: 5, quantity: 5, cost: 26000, ...fields });
const receipt = (fields = {}, lines = [lot()]) => ({ supplier: 'NCC_DALAT', doc: 'GH-DL-T1', due: day(14), lines, ...fields });
const debtOf = async (manager, supplier) => ok(await manager.view('suppliers')).rows.find(row => row.id === supplier).debt;
const lotOf = async (warehouse, id) => ok(await warehouse.view('stock')).lots.find(row => row.id === id);

test('Nhập không theo PO: lập phiếu nhập số hóa, ghi lô (mã lô, NSX, HSD, vị trí, thực nhận), tăng tồn theo lô và ghi công nợ NCC', async t => {
  const { warehouse, manager } = await fresh(t);
  const debt = await debtOf(manager, 'NCC_DALAT');
  const created = ok(await warehouse.act('receipts.create', receipt({}, [lot({ batch: 'lot-xl-01' })])), 'Nhập kho');
  assert.match(created.id, /^PN-/);
  assert.equal(created.status, 'done');
  assert.equal(created.by, 'nvkho01');
  assert.equal(created.total, 5 * 26000);
  assert.deepEqual(created.lines[0], { product: 'SP004', batch: 'LOT-XL-01', quantity: 5, declared: 5, cost: 26000, reason: '',
    location: 'KHO-B01-T1', expiry: day(10), manufactured: day(-1) });
  const stored = await lotOf(warehouse, 'LOT-XL-01');
  assert.equal(stored.storage, 5, 'Tồn kho lưu trữ tăng theo lô');
  assert.equal(stored.floor, 0);
  assert.equal(stored.expiry, day(10));
  assert.equal(await debtOf(manager, 'NCC_DALAT'), debt + created.total, 'Công nợ phải trả NCC tăng theo phiếu nhập (mục 4.3.9)');
  assert.ok(ok(await warehouse.view('receipts')).receipts.some(row => row.id === created.id));
});

test('Kiểm tra lô khi nhập: HSD, NSX, sức chứa vị trí, mã lô trùng khác thông tin, chứng từ trùng; lỗi thì không ghi gì', async t => {
  const { warehouse } = await fresh(t);
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ expiry: day(0) })])), 400, /Dòng 1 · SP004: Lô LOT-XL-01 đã hết hạn.*Hàng không đạt/);
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ manufactured: day(1) })])), 400, /Ngày sản xuất .* sau ngày hôm nay/);
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ quantity: 100, declared: 100 })])), 400, /Vị trí KHO-B01-T1 còn trống \d+\/100, không đủ chứa 100/);
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ location: 'KE-D02-T2' })])), 400, /KE-D02-T2 là vị trí quầy kệ/);
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ batch: 'LOT-SP004-02' })])), 400, /Mã lô LOT-SP004-02 đã có .* khác thông tin đang nhập/);
  assert.equal(await lotOf(warehouse, 'LOT-XL-01'), undefined, 'Phiếu lỗi không tạo lô');
  assert.equal(ok(await warehouse.view('receipts')).receipts.filter(row => row.doc === 'GH-DL-T1').length, 0);

  ok(await warehouse.act('receipts.create', receipt()));
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ batch: 'LOT-XL-02' })])), 400, /Chứng từ GH-DL-T1 của DalatGAP đã được nhập ở phiếu PN-/);
  // Cùng mã lô, cùng sản phẩm, vị trí, NSX, HSD (giao bổ sung theo chứng từ khác) thì cộng dồn vào lô.
  ok(await warehouse.act('receipts.create', receipt({ doc: 'GH-DL-T2' })));
  assert.equal((await lotOf(warehouse, 'LOT-XL-01')).storage, 10);
});

test('Số lượng thực nhận không khớp chứng từ: bắt buộc lý do chênh lệch; ghi nhận cả số theo chứng từ và số thực nhận (2.3.2.10 dòng phụ bước 3)', async t => {
  const { warehouse } = await fresh(t);
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ declared: 10, quantity: 8 })])), 400, /Lý do chênh lệch/);
  const created = ok(await warehouse.act('receipts.create', receipt({}, [lot({ declared: 10, quantity: 8, reason: 'Thiếu 2 kg, tài xế xác nhận' })])));
  assert.equal(created.lines[0].declared, 10);
  assert.equal(created.lines[0].quantity, 8);
  assert.equal(created.lines[0].reason, 'Thiếu 2 kg, tài xế xác nhận');
  assert.equal(created.total, 8 * 26000, 'Tiền nhập tính theo số thực nhận');
  assert.equal((await lotOf(warehouse, 'LOT-XL-01')).storage, 8);
});

test('Nhập theo PO nhiều lần: đối chiếu lượng còn lại, PO chuyển Nhập một phần rồi Hoàn tất; nhập vượt hoặc nhập thêm bị chặn', async t => {
  const { warehouse } = await fresh(t);
  const line = fields => lot({ product: 'SP008', location: 'KHO-B02-T1', batch: 'LOT-PS-01', expiry: day(300), cost: 24000, ...fields });
  const first = ok(await warehouse.act('receipts.create', { supplier: 'NCC_UNILV', po: 'PO-002', doc: 'GH-UL-T1', due: day(30),
    lines: [line({ declared: 20, quantity: 20 })] }));
  assert.equal(first.po, 'PO-002');
  let order = ok(await warehouse.view('receipts')).orders.find(row => row.id === 'PO-002');
  assert.equal(order.status, 'partial');
  assert.equal(order.lines[0].received, 20);

  fails(await warehouse.act('receipts.create', { supplier: 'NCC_UNILV', po: 'PO-002', doc: 'GH-UL-T2', due: day(30),
    lines: [line({ declared: 50, quantity: 50 })] }), 400, /Thực nhận 50 vượt lượng còn lại 40 của đơn PO-002/);
  fails(await warehouse.act('receipts.create', { supplier: 'NCC_DALAT', po: 'PO-002', doc: 'GH-UL-T2', due: day(30),
    lines: [line({ declared: 40, quantity: 40 })] }), 400, /PO-002 thuộc nhà cung cấp khác/);
  ok(await warehouse.act('receipts.create', { supplier: 'NCC_UNILV', po: 'PO-002', doc: 'GH-UL-T2', due: day(30),
    lines: [line({ declared: 40, quantity: 40 })] }));
  order = ok(await warehouse.view('receipts')).orders.find(row => row.id === 'PO-002');
  assert.equal(order, undefined, 'PO đã nhập đủ không còn trong danh sách chờ nhập');
  fails(await warehouse.act('receipts.create', { supplier: 'NCC_UNILV', po: 'PO-002', doc: 'GH-UL-T3', due: day(30),
    lines: [line({ declared: 1, quantity: 1 })] }), 409);
  assert.equal((await lotOf(warehouse, 'LOT-PS-01')).storage, 60);
});

test('Nhập theo PO vừa duyệt: PO chưa gửi NCC thì chưa nhập được; phiếu nhập ghi số PO chính thức để đối chiếu', async t => {
  const { srv, warehouse, manager } = await fresh(t);
  const buyer = await srv.as('nvmuahang01');
  const approved = ok(await manager.act('po.approve', { id: 'PO-001', version: 1, decision: 'approved' }));
  assert.equal(approved.poNo, 'PO-003');
  const payload = { supplier: 'NCC_VNM', po: 'PO-001', doc: 'GH-VNM-T1', due: day(20), lines: [lot({ product: 'SP002', location: 'KHO-A01-T1',
    batch: 'LOT-PROBI-01', expiry: day(30), declared: 80, quantity: 80, cost: 3900 })] };
  fails(await warehouse.act('receipts.create', payload), 409, /trạng thái "Đã duyệt": chỉ nhập được đơn đã gửi NCC/);
  ok(await buyer.act('po.send', { id: 'PO-001', reference: 'Email' }));
  const offered = ok(await warehouse.view('receipts')).orders.find(row => row.id === 'PO-001');
  assert.equal(offered.poNo, 'PO-003', 'Danh sách PO chờ nhập có số PO chính thức');
  const created = ok(await warehouse.act('receipts.create', payload));
  assert.equal(created.po, 'PO-001');
  assert.equal(created.poNo, 'PO-003');
  assert.equal(ok(await manager.view('po')).rows.find(row => row.id === 'PO-001').status, 'done');
});

test('Hàng không đạt: lập biên bản sự cố, không tăng tồn, không ghi công nợ, thông báo NV mua hàng liên hệ NCC (2.3.2.10 dòng phụ bước 2)', async t => {
  const { srv, warehouse, manager } = await fresh(t);
  const debt = await debtOf(manager, 'NCC_DALAT');
  const before = await lotOf(warehouse, 'LOT-SP004-02');
  fails(await warehouse.act('receipts.incident', { supplier: 'NCC_DALAT', product: 'SP004', doc: 'GH-DL-HONG', batch: 'LOT-HONG-1', quantity: 3,
    contact: 'Anh Hùng 0901' }), 400, /Tình trạng và phương án xử lý/);
  const record = ok(await warehouse.act('receipts.incident', { supplier: 'NCC_DALAT', product: 'SP004', doc: 'GH-DL-HONG', batch: 'LOT-HONG-1',
    quantity: 3, contact: 'Anh Hùng 0901', reason: 'Dập nát, trả lại tài xế' }));
  assert.match(record.id, /^BB-NH-/);
  assert.equal(record.status, 'rejected');
  assert.equal(record.total, 0);
  assert.equal(record.incident.batch, 'LOT-HONG-1');
  assert.deepEqual(await lotOf(warehouse, 'LOT-SP004-02'), before, 'Không tăng tồn');
  assert.equal(await lotOf(warehouse, 'LOT-HONG-1'), undefined);
  assert.equal(await debtOf(manager, 'NCC_DALAT'), debt, 'Không ghi công nợ');
  const buyer = await srv.as('nvmuahang01');
  assert.ok(ok(await buyer.view('dashboard')).notifications.some(item => item.text.includes('Hàng không đạt') && item.text.includes('LOT-HONG-1')));
});

test('Ràng buộc bảng 3.18 (congNoHienTai ≤ hanMucCongNo): phiếu nhập làm công nợ vượt hạn mức bị chặn, không ghi tồn', async t => {
  const { srv, warehouse, manager } = await fresh(t);
  const buyer = await srv.as('nvmuahang01');
  const dalat = ok(await buyer.view('suppliers')).rows.find(row => row.id === 'NCC_DALAT');
  ok(await buyer.act('suppliers.save', { ...dalat, limit: dalat.debt + 100000 }));
  fails(await warehouse.act('receipts.create', receipt()), 400, /vượt hạn mức/);
  assert.equal(await lotOf(warehouse, 'LOT-XL-01'), undefined);
  assert.equal(await debtOf(manager, 'NCC_DALAT'), dalat.debt);
  ok(await warehouse.act('receipts.create', receipt({}, [lot({ quantity: 3, declared: 3 })])), 'Trong hạn mức thì nhập được');
});

test('Phân quyền nhập kho: chỉ Nhân viên kho lập phiếu nhập và biên bản; kho không xem công nợ', async t => {
  const { srv, warehouse } = await fresh(t);
  const buyer = await srv.as('nvmuahang01');
  const accountant = await srv.as('ketoan01');
  const manager = await srv.as('quanly01');
  for (const user of [buyer, accountant, manager]) {
    fails(await user.act('receipts.create', receipt()), 403);
    fails(await user.act('receipts.incident', {}), 403);
  }
  fails(await warehouse.view('finance'), 403);
  fails(await warehouse.act('finance.create', {}), 403);
});

// ---- Rà soát QT-06 đối chiếu Word (use case Nhập kho hàng hóa theo lô, sơ đồ 2.12 / 3.12, R2, R3, Bảng 3.18) ----

test('Hàng không đạt một phần: lập biên bản rồi nhập phần hàng đạt với cùng số chứng từ (sơ đồ 2.12); chứng từ đã nhập thì không nhập lại', async t => {
  const { warehouse, manager } = await fresh(t);
  const debt = await debtOf(manager, 'NCC_DALAT');
  ok(await warehouse.act('receipts.incident', { supplier: 'NCC_DALAT', product: 'SP004', doc: 'GH-DL-T1', batch: 'lot-xl-hong', quantity: 2,
    contact: 'Anh Hùng 0901', reason: 'Dập nát 2 kg, trả tài xế' }), 'Biên bản phần không đạt');
  const created = ok(await warehouse.act('receipts.create', receipt({}, [lot({ declared: 7, quantity: 5, reason: 'Trả lại 2 kg dập (biên bản)' })])),
    'Phần đạt cùng chứng từ vẫn nhập được');
  assert.equal(created.doc, 'GH-DL-T1');
  assert.equal(await debtOf(manager, 'NCC_DALAT'), debt + 5 * 26000, 'Công nợ chỉ tính phần đạt');
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ batch: 'LOT-XL-02' })])), 400, new RegExp('đã được nhập ở phiếu ' + created.id));
});

test('Sản phẩm phải thuộc nhóm hàng NCC cung cấp (Bảng 3.18): nhập kho và biên bản đều chặn, công nợ không ghi nhầm NCC', async t => {
  const { warehouse, manager } = await fresh(t);
  const debt = await debtOf(manager, 'NCC_DALAT');
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ product: 'SP001', location: 'KHO-A01-T1', cost: 25500 })])), 400,
    /Dòng 1 · SP001: .* không thuộc nhóm hàng DalatGAP cung cấp/);
  fails(await warehouse.act('receipts.incident', { supplier: 'NCC_DALAT', product: 'SP001', doc: 'GH-X', batch: 'L', quantity: 1, contact: 'A', reason: 'x' }),
    400, /không thuộc nhóm hàng DalatGAP/);
  assert.equal(await debtOf(manager, 'NCC_DALAT'), debt);
});

test('Ngày tháng: hạn thanh toán không trước ngày nhập; EXP phải sau NSX (R2); lô hết hạn hướng sang biên bản hàng không đạt', async t => {
  const { warehouse } = await fresh(t);
  fails(await warehouse.act('receipts.create', receipt({ due: day(-1) })), 400, /Hạn thanh toán không được trước ngày nhập/);
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ manufactured: day(-5), expiry: day(-5) })])), 400, /EXP > NSX/);
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ manufactured: day(-30), expiry: day(-2) })])), 400, /đã hết hạn .*"Hàng không đạt"/);
});

test('Lỗi ghi rõ dòng nào và vì sao: vị trí quầy kệ, sức chứa còn trống, lô thứ hai vượt sức chứa do dòng đầu đã chiếm chỗ', async t => {
  const { warehouse } = await fresh(t);
  fails(await warehouse.act('receipts.create', receipt({}, [lot(), lot({ batch: 'LOT-XL-02', location: 'KE-D02-T2' })])), 400,
    /^Dòng 2 · SP004: KE-D02-T2 là vị trí quầy kệ/);
  const view = ok(await warehouse.view('receipts'));
  const place = view.storage.find(row => row.id === 'KHO-B01-T1');
  assert.ok(place.capacity > 0 && place.used >= 0, 'Màn hình nhận sức chứa và lượng đang dùng của vị trí kho');
  const free = place.capacity - place.used;
  fails(await warehouse.act('receipts.create', receipt({}, [lot({ quantity: free - 1, declared: free - 1 }), lot({ batch: 'LOT-XL-02', quantity: 2, declared: 2 })])),
    400, new RegExp('^Dòng 2 · SP004: Vị trí KHO-B01-T1 còn trống 1/' + place.capacity));
  assert.ok(view.suppliers.find(row => row.id === 'NCC_DALAT').categories.includes('DM_RAUCU'), 'Màn hình nhận nhóm hàng của NCC để lọc sản phẩm');
});

test('Nhập theo PO: sản phẩm không có trong đơn báo đúng lý do; đơn giá khác giá PO bắt buộc lý do; lô mới ghi ngày nhập', async t => {
  const { warehouse } = await fresh(t);
  const base = { supplier: 'NCC_UNILV', po: 'PO-002', doc: 'GH-UL-T9', due: day(30) };
  const line = fields => lot({ product: 'SP008', location: 'KHO-B02-T1', batch: 'LOT-PS-09', expiry: day(300), cost: 24000, declared: 10, quantity: 10, ...fields });
  fails(await warehouse.act('receipts.create', { ...base, lines: [line({ product: 'SP007' })] }), 400, /SP007: .* không có trong đơn PO-002/);
  fails(await warehouse.act('receipts.create', { ...base, lines: [line({ cost: 25000 })] }), 400, /Lý do đơn giá khác giá PO 24000/);
  const created = ok(await warehouse.act('receipts.create', { ...base, lines: [line({ cost: 25000, reason: 'NCC tăng giá, mua hàng đã xác nhận' })] }));
  assert.equal(created.total, 250000);
  assert.equal((await lotOf(warehouse, 'LOT-PS-09')).received, day(), 'Lô ghi ngày nhập (LoHang.ngayNhap)');
});
