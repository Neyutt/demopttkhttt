const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../store');
const { actions, views } = require('../operations');

const buyer = { id: 'nvmuahang01', role: 'buyer' };
const manager = { id: 'quanly01', role: 'manager' };
const system = { id: 'Hệ thống' };

// Mỗi kiểm thử dùng một bản sao dữ liệu mới trong thư mục tạm, không đụng tới .data/store.json.
function freshStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qlst-rop-'));
  process.env.QLST_DATA_FILE = path.join(dir, 'store.json');
  return store.openStore().data;
}

// Trạng thái sạch: không có hóa đơn, PO, phiếu, xuất hủy; mọi lô còn hạn và tồn bằng 0.
function quiet(data) {
  data.invoices = [];
  data.purchaseOrders = [];
  data.proposals = [];
  data.disposal = [];
  for (const lot of data.lots) {
    lot.storage = 0;
    lot.floor = 0;
    lot.expiry = store.day(30);
  }
  return data;
}

const setLot = (data, lotId, storage, floor) => {
  const lot = data.lots.find(row => row.id === lotId);
  lot.storage = storage;
  lot.floor = floor;
};
const predictionOf = (data, product) => views.proposals(data, buyer).predictions.find(row => row.product === product);

test('ROP = Lead time × Run-rate + Tồn an toàn, Run-rate dự phòng khi chưa có hóa đơn', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  const row = predictionOf(data, 'SP002');
  assert.equal(row.rate, 7);
  assert.equal(row.estimated, true, 'Không có hóa đơn 30 ngày nên Run-rate phải được đánh dấu Ước lượng');
  assert.equal(row.rop, 2 * 7 + 25);
  assert.equal(row.stock, 18);
  assert.equal(row.target, row.rop + 7 * row.rate);
});

test('Run-rate lấy từ hóa đơn 30 ngày gần nhất, không đánh dấu Ước lượng', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  data.invoices = [{ id: 'HD-T1', date: store.day(-1), status: 'paid', lines: [{ product: 'SP002', base: 60 }] }];
  const row = predictionOf(data, 'SP002');
  assert.equal(row.rate, 2, '60 chai trong 30 ngày = 2 chai/ngày');
  assert.equal(row.estimated, false);
});

test('Tồn khả dụng loại trừ hàng đang chờ xuất hủy', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  data.disposal = [{ id: 'XH-T1', lot: 'LOT-SP002-01', area: 'floor', quantity: 5, status: 'pending' }];
  assert.equal(predictionOf(data, 'SP002').stock, 13);
});

test('Phiếu xuất hủy của lô đã hết hạn không bị trừ thêm lần nữa', () => {
  const data = quiet(freshStore());
  // Lô hết hạn (không tính vào tồn) và lô còn hạn 18 chai; phiếu xuất hủy chỉ nằm ở lô hết hạn.
  setLot(data, 'LOT-SP002-01', 8, 10);
  data.lots.find(row => row.id === 'LOT-SP002-01').expiry = store.day(-1);
  data.lots.push({ id: 'LOT-SP002-02', product: 'SP002', storage: 8, floor: 10, expiry: store.day(30), manufactured: store.day(-5),
    location: 'KHO-A01-T1', shelf: 'KE-D01-T3', version: 1 });
  data.disposal = [{ id: 'XH-T2', lot: 'LOT-SP002-01', area: 'floor', quantity: 5, status: 'pending' }];
  assert.equal(predictionOf(data, 'SP002').stock, 18, 'Phiếu của lô hết hạn không được trừ vào tồn của lô còn hạn');
});

test('Số lượng đề xuất: làm tròn theo quy cách đóng gói và không thấp hơn số lượng tối thiểu', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  const supplier = data.suppliers.find(row => row.id === 'NCC_VNM');
  supplier.pack = 6;
  supplier.moq = 12;
  // Tồn mục tiêu 88 − tồn 18 = 70, làm tròn lên bội số 6 = 72.
  assert.equal(predictionOf(data, 'SP002').suggested, 72);
  supplier.pack = 1;
  supplier.moq = 1;
  assert.equal(predictionOf(data, 'SP002').suggested, 70);
});

test('Dữ liệu cũ không có quy cách và số lượng tối thiểu vẫn chạy với mặc định 1', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  const supplier = data.suppliers.find(row => row.id === 'NCC_VNM');
  delete supplier.pack;
  delete supplier.moq;
  const row = predictionOf(data, 'SP002');
  assert.equal(row.suggested, 70);
  assert.equal(row.pack, 1);
  assert.equal(row.moq, 1);
});

test('Sản phẩm thiếu nhà cung cấp hoặc Lead Time được đưa vào danh sách Thiếu dữ liệu', () => {
  const data = quiet(freshStore());
  data.products.find(row => row.id === 'SP004').supplier = '';
  const missing = views.proposals(data, buyer).missing;
  assert.ok(missing.some(row => row.product === 'SP004'));
  assert.equal(predictionOf(data, 'SP004'), undefined, 'Sản phẩm thiếu dữ liệu không được tính ROP');
});

test('Sinh đề xuất theo nhà cung cấp, không tạo dòng trùng, và gộp vào phiếu nháp cùng NCC', () => {
  const data = quiet(freshStore());
  const first = actions['proposals.generate'].work(data, { category: 'DM_SUATT' }, buyer);
  assert.equal(first.count, 1);
  const draft = data.proposals.find(row => row.status === 'draft');
  assert.deepEqual(draft.lines.map(line => line.product).sort(), ['SP001', 'SP002']);

  const second = actions['proposals.generate'].work(data, { category: 'DM_BK' }, buyer);
  assert.equal(second.count, 1);
  assert.equal(data.proposals.length, 1, 'Phải gộp vào phiếu nháp hiện có, không tạo phiếu mới');
  assert.ok(draft.lines.some(line => line.product === 'SP009'));

  const again = actions['proposals.generate'].work(data, { category: 'DM_SUATT', scheduled: true }, system);
  assert.equal(again.count, 0, 'SKU đã có trong phiếu nháp không được tạo dòng trùng');
});

test('Lịch tự động không phát sinh đề xuất thì ghi thông báo rõ ràng', () => {
  const data = quiet(freshStore());
  for (const lot of data.lots) lot.storage = 100000;
  const result = actions['proposals.generate'].work(data, { scheduled: true }, system);
  assert.equal(result.count, 0);
  assert.equal(result.message, 'Không phát sinh đề xuất mua hàng');
});

test('Gửi duyệt: kiểm tra số lượng tối thiểu, tính VAT và phí vận chuyển, giữ Nháp khi vượt hạn mức', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  actions['proposals.generate'].work(data, { category: 'DM_SUATT' }, buyer);
  const draft = data.proposals.find(row => row.status === 'draft');
  const supplier = data.suppliers.find(row => row.id === 'NCC_VNM');
  const probi = draft.lines.findIndex(line => line.product === 'SP002');
  const quantities = draft.lines.map(line => line.suggested);

  const belowMoq = [...quantities];
  belowMoq[probi] = 5;
  assert.throws(() => actions['proposals.submit'].work(data, { id: draft.id, quantities: belowMoq, reasons: [] }, buyer), /tối thiểu/);
  assert.equal(draft.status, 'draft');

  supplier.debt = supplier.limit;
  assert.throws(() => actions['proposals.submit'].work(data, { id: draft.id, quantities, reasons: [] }, buyer), /hạn mức/);
  assert.equal(draft.status, 'draft', 'Vượt hạn mức phải giữ phiếu ở trạng thái Nháp');
  supplier.debt = 0;

  const po = actions['proposals.submit'].work(data, { id: draft.id, quantities, reasons: [], vatPercent: 10, shipping: 50000 }, buyer);
  assert.equal(draft.status, 'pending');
  assert.equal(po.status, 'pending');
  assert.equal(po.vat, Math.round(po.subtotal * 0.1));
  assert.equal(po.total, po.subtotal + po.vat + 50000);
});

test('Duyệt PO giữ nguyên tổng tiền đã tính (PO mẫu có VAT 10%) và ghi thời điểm duyệt', () => {
  const data = freshStore();
  const order = data.purchaseOrders.find(row => row.id === 'PO-001');
  const before = order.total;
  assert.equal(order.vatPercent, 10);
  actions['po.approve'].work(data, { id: 'PO-001', decision: 'approved' }, manager);
  assert.equal(order.status, 'approved');
  assert.equal(order.total, before);
  assert.ok(order.approvedAt);
});

test('PO cũ chưa ghi VAT: khi duyệt áp VAT mặc định 10%, tổng tiền được tính lại đúng', () => {
  const data = freshStore();
  const order = data.purchaseOrders.find(row => row.id === 'PO-001');
  delete order.vatPercent;
  order.total = 312000;
  actions['po.approve'].work(data, { id: 'PO-001', decision: 'approved' }, manager);
  assert.equal(order.vatPercent, 10);
  assert.equal(order.vat, 31200);
  assert.equal(order.total, 343200);
});

test('Người lập không được tự duyệt PO', () => {
  const data = freshStore();
  assert.throws(() => actions['po.approve'].work(data, { id: 'PO-001', decision: 'approved' }, buyer), /không được tự duyệt/);
});

test('SKU đang có PO chờ duyệt được gắn nhãn số phiếu thay cho số gợi ý', () => {
  const data = freshStore();
  const row = views.proposals(data, buyer).predictions.find(item => item.product === 'SP002');
  assert.equal(row.pendingOrder, 'PO-001');
  assert.equal(row.incoming, 0, 'PO chờ duyệt không được tính vào hàng đang về');
});

test('PO đã duyệt được tính vào hàng đang về; PO trả về thì không', () => {
  const data = freshStore();
  actions['po.approve'].work(data, { id: 'PO-001', decision: 'approved' }, manager);
  assert.equal(predictionOf(data, 'SP002').incoming, 80);
  const order = data.purchaseOrders.find(row => row.id === 'PO-001');
  order.status = 'returned';
  assert.equal(predictionOf(data, 'SP002').incoming, 0);
});

test('Số PO chính thức chỉ cấp khi duyệt, mã đơn giữ nguyên', () => {
  const data = freshStore();
  const order = data.purchaseOrders.find(row => row.id === 'PO-001');
  assert.equal(order.poNo, undefined);
  actions['po.approve'].work(data, { id: 'PO-001', decision: 'approved' }, manager);
  assert.equal(order.id, 'PO-001');
  assert.equal(order.poNo, 'PO-003', 'Seed đã có PO-001 và PO-002, nên số tiếp theo là PO-003');
});

test('Xóa dòng khi duyệt: số lượng 0 bắt buộc có lý do và phải còn ít nhất một dòng', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  actions['proposals.generate'].work(data, { category: 'DM_SUATT' }, buyer);
  const draft = data.proposals.find(row => row.status === 'draft');
  const quantities = draft.lines.map(line => line.suggested);
  actions['proposals.submit'].work(data, { id: draft.id, quantities, reasons: [], vatPercent: 10, shipping: 0 }, buyer);
  const order = data.purchaseOrders.find(row => row.proposal === draft.id);
  assert.equal(order.lines.length, 2);
  const removeFirst = [0, order.lines[1].quantity];

  assert.throws(() => actions['po.approve'].work(data, { id: order.id, decision: 'approved', quantities: removeFirst, reasons: [] }, manager),
    /Lý do xóa dòng hàng/);
  assert.equal(order.status, 'pending');

  assert.throws(() => actions['po.approve'].work(data, { id: order.id, decision: 'approved', quantities: [0, 0], reasons: ['Ngừng kinh doanh', 'Ngừng kinh doanh'] }, manager),
    /còn ít nhất một dòng/);

  actions['po.approve'].work(data, { id: order.id, decision: 'approved', quantities: removeFirst, reasons: ['Ngừng kinh doanh', ''] }, manager);
  assert.equal(order.status, 'approved');
  assert.equal(order.lines.length, 1);
  assert.equal(order.removedLines.length, 1);
  assert.equal(order.removedLines[0].reason, 'Ngừng kinh doanh');
});

test('Gửi duyệt: thay đổi số lượng so với gợi ý bắt buộc có lý do', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  actions['proposals.generate'].work(data, { category: 'DM_SUATT' }, buyer);
  const draft = data.proposals.find(row => row.status === 'draft');
  const quantities = draft.lines.map(line => line.suggested);
  quantities[0] = quantities[0] + 6;
  assert.throws(() => actions['proposals.submit'].work(data, { id: draft.id, quantities, reasons: [] }, buyer), /Lý do điều chỉnh/);
  assert.equal(draft.status, 'draft');
  const reasons = draft.lines.map((line, index) => index === 0 ? 'Tăng để kịp khuyến mãi' : '');
  actions['proposals.submit'].work(data, { id: draft.id, quantities, reasons }, buyer);
  assert.equal(draft.status, 'pending');
});

test('Từ chối: bắt buộc lý do, không ghi hàng đang về', () => {
  const data = freshStore();
  assert.throws(() => actions['po.approve'].work(data, { id: 'PO-001', decision: 'rejected', reason: '' }, manager), /Lý do trả về/);
  actions['po.approve'].work(data, { id: 'PO-001', decision: 'rejected', reason: 'Chưa cần nhập thêm' }, manager);
  const order = data.purchaseOrders.find(row => row.id === 'PO-001');
  assert.equal(order.status, 'rejected');
  assert.equal(order.poNo, undefined, 'Đơn bị từ chối không được cấp số PO');
});

// Tạo một phiếu đề xuất theo NCC, trình duyệt và trả về PO đang chờ duyệt.
function submittedFlow() {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  actions['proposals.generate'].work(data, { category: 'DM_SUATT' }, buyer);
  const draft = data.proposals.find(row => row.status === 'draft');
  const quantities = draft.lines.map(line => line.suggested);
  actions['proposals.submit'].work(data, { id: draft.id, quantities, reasons: draft.lines.map(() => '') }, buyer);
  const order = data.purchaseOrders.find(row => row.proposal === draft.id);
  return { data, draft, order };
}

test('Trả lại: đơn về Nháp kèm yêu cầu chỉnh sửa; gửi duyệt lại trên cùng một đơn, không tạo đơn thứ hai', () => {
  const { data, draft, order } = submittedFlow();
  assert.throws(() => actions['po.approve'].work(data, { id: order.id, decision: 'returned', reason: '' }, manager), /Lý do trả về/);
  actions['po.approve'].work(data, { id: order.id, decision: 'returned', reason: 'Giảm số lượng' }, manager);
  assert.equal(order.status, 'draft', 'Đặc tả QT-10: đơn trả lại chuyển về Nháp');
  assert.equal(draft.status, 'draft');
  assert.equal(draft.returnNote, 'Giảm số lượng');
  assert.equal(predictionOf(data, 'SP002').pendingOrder, '', 'Đơn Nháp không còn nhãn chờ duyệt');

  actions['proposals.submit'].work(data, { id: draft.id, quantities: draft.lines.map(line => line.suggested), reasons: draft.lines.map(() => '') }, buyer);
  const sameOrders = data.purchaseOrders.filter(row => row.proposal === draft.id);
  assert.equal(sameOrders.length, 1, 'Gửi duyệt lại phải cập nhật đúng đơn cũ');
  assert.equal(order.status, 'pending');
  assert.equal(order.version, 3, 'Mỗi lần đổi trạng thái tăng phiên bản');
});

test('Trình lại phiếu: thay đổi so với gợi ý phải có lý do, số lượng vẫn kiểm tra quy cách', () => {
  const { data, draft } = submittedFlow();
  actions['po.approve'].work(data, { id: data.purchaseOrders.find(row => row.proposal === draft.id).id, decision: 'returned', reason: 'Sửa' }, manager);
  const quantities = draft.lines.map(line => line.suggested);
  quantities[0] += 6;
  assert.throws(() => actions['proposals.submit'].work(data, { id: draft.id, quantities, reasons: [] }, buyer), /Lý do điều chỉnh/);
  assert.equal(draft.status, 'draft');
});

test('Rà soát đề xuất: số lượng 0 bỏ dòng và bắt buộc lý do; không được bỏ hết dòng', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  actions['proposals.generate'].work(data, { category: 'DM_SUATT' }, buyer);
  const draft = data.proposals.find(row => row.status === 'draft');
  const suggested = draft.lines.map(line => line.suggested);
  assert.throws(() => actions['proposals.submit'].work(data, { id: draft.id, quantities: [0, suggested[1]], reasons: ['', ''] }, buyer), /Lý do xóa dòng/);
  assert.throws(() => actions['proposals.submit'].work(data, { id: draft.id, quantities: [0, 0], reasons: ['Ngừng', 'Ngừng'] }, buyer), /còn ít nhất/);
  actions['proposals.submit'].work(data, { id: draft.id, quantities: [0, suggested[1]], reasons: ['Ngừng kinh doanh', ''] }, buyer);
  assert.equal(draft.lines.length, 1);
  assert.equal(draft.removedLines[0].reason, 'Ngừng kinh doanh');
  assert.equal(draft.status, 'pending');
});

test('Khóa lạc quan: đơn đã đổi bởi người khác thì từ chối thao tác duyệt', () => {
  const data = freshStore();
  assert.throws(() => actions['po.approve'].work(data, { id: 'PO-001', decision: 'approved', version: 7 }, manager), /tải lại/);
  actions['po.approve'].work(data, { id: 'PO-001', decision: 'approved', version: 1 }, manager);
  assert.equal(data.purchaseOrders.find(row => row.id === 'PO-001').version, 2);
});

test('Trạng thái phiếu đề xuất đồng bộ với PO: duyệt thì Đã duyệt, từ chối thì Bị từ chối', () => {
  const approved = submittedFlow();
  actions['po.approve'].work(approved.data, { id: approved.order.id, decision: 'approved' }, manager);
  assert.equal(approved.draft.status, 'approved');
  assert.equal(approved.order.status, 'approved');

  const rejected = submittedFlow();
  assert.throws(() => actions['po.approve'].work(rejected.data, { id: rejected.order.id, decision: 'rejected', reason: '' }, manager), /Lý do trả về/);
  actions['po.approve'].work(rejected.data, { id: rejected.order.id, decision: 'rejected', reason: 'Chưa cần nhập' }, manager);
  assert.equal(rejected.draft.status, 'rejected');
  assert.equal(rejected.order.status, 'rejected');
});

// ---- Đặc tả Smart ROP, Phê duyệt PO, Nhập kho theo lô và Công nợ/UNC ----

const accountant = { id: 'ketoan01', role: 'accountant' };

test('Phân quyền: mỗi nghiệp vụ chỉ đúng một vai trò được thực hiện', () => {
  const data = freshStore();
  const holders = permission => Object.keys(data.permissions).filter(role => data.permissions[role].includes(permission)).sort();
  assert.deepEqual(holders('proposals.write'), ['buyer'], 'Chỉ nhân viên mua hàng tính và trình đề xuất');
  assert.deepEqual(holders('po.send'), ['buyer'], 'Chỉ nhân viên mua hàng ghi nhận gửi PO');
  assert.deepEqual(holders('po.approve'), ['manager'], 'Chỉ quản lý duyệt PO');
  assert.deepEqual(holders('finance.create'), ['accountant'], 'Chỉ kế toán lập ủy nhiệm chi');
  assert.deepEqual(holders('finance.approve'), ['manager'], 'Chỉ quản lý duyệt ủy nhiệm chi');
  assert.deepEqual(holders('receipts.create'), ['warehouse'], 'Chỉ nhân viên kho nhập kho theo lô');
  assert.deepEqual(holders('suppliers.write'), ['buyer'], 'Chỉ nhân viên mua hàng quản lý nhà cung cấp');
});

test('Hàng tặng không tính vào Run-rate', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  data.invoices = [{ id: 'HD-G1', date: store.day(-1), status: 'paid',
    lines: [{ product: 'SP002', base: 30 }, { product: 'SP002', base: 60, gift: true }] }];
  assert.equal(predictionOf(data, 'SP002').rate, 1, '30 chai bán trong 30 ngày = 1 chai/ngày, 60 chai tặng không được tính');
});

test('Mặt hàng chưa có dữ liệu bán dùng Run-rate trung bình của mặt hàng cùng nhóm', () => {
  const data = quiet(freshStore());
  data.invoices = [{ id: 'HD-S1', date: store.day(-1), status: 'paid', lines: [{ product: 'SP001', base: 60 }] }];
  const row = predictionOf(data, 'SP002');
  assert.equal(row.rate, 2, 'SP001 cùng nhóm bán 60 trong 30 ngày = 2/ngày');
  assert.equal(row.estimated, true, 'Run-rate suy ra từ mặt hàng khác phải đánh dấu Ước lượng');
});

test('Nhà cung cấp chỉ cung cấp nhóm hàng đã khai báo: sản phẩm và đổi nhóm đều bị kiểm tra', () => {
  const data = quiet(freshStore());
  const coca = data.suppliers.find(row => row.id === 'NCC_COCA');
  const snack = data.products.find(row => row.id === 'SP006');
  assert.throws(() => actions['catalog.product'].work(data, { ...snack, id: 'SP006', category: 'DM_SUATT', supplier: 'NCC_COCA', units: snack.units }, buyer),
    /chưa được khai báo/);
  assert.throws(() => actions['suppliers.save'].work(data, { ...coca, id: 'NCC_COCA', categories: coca.categories.filter(item => item !== 'DM_SNACK') }, buyer),
    /Không thể bỏ nhóm hàng/, 'Không bỏ nhóm hàng khi còn sản phẩm đang dùng nhóm đó');
  assert.throws(() => actions['suppliers.save'].work(data, { ...coca, id: 'NCC_COCA', categories: [] }, buyer), /ít nhất một nhóm hàng/);
  actions['suppliers.save'].work(data, { ...coca, id: 'NCC_COCA', categories: [...coca.categories, 'DM_SUATT'] }, buyer);
  assert.ok(coca.categories.includes('DM_SUATT'));
});

test('Tính đề xuất báo rõ SKU được tạo và SKU không đủ điều kiện kèm lý do', () => {
  const data = quiet(freshStore());
  setLot(data, 'LOT-SP002-01', 8, 10);
  for (const lot of data.lots.filter(row => row.product === 'SP005')) lot.storage = 100000;
  const first = actions['proposals.generate'].work(data, {}, buyer);
  assert.ok(first.created.some(row => row.product === 'SP002' && row.proposal), 'SKU đủ điều kiện phải có phiếu');
  assert.ok(first.skipped.some(row => row.product === 'SP005' && row.reason.includes('Chưa đến ngưỡng ROP')), 'SKU còn đủ tồn phải có lý do');
  assert.ok(data.notifications.some(item => item.role === 'buyer' && item.text.includes('phiếu đề xuất Smart ROP mới')));

  const second = actions['proposals.generate'].work(data, {}, buyer);
  assert.equal(second.count, 0);
  assert.equal(second.message, 'Chưa có SKU mới đủ điều kiện tạo đề xuất.', 'Lập tay không có SKU mới thì báo rõ, không ném lỗi');
  assert.ok(second.skipped.some(row => row.product === 'SP002' && row.reason.includes('Đã có trong phiếu nháp')));
});

test('Lập đề xuất thủ công: bắt buộc lý do, đúng quy cách và tối thiểu, không trùng phiếu mở, tách phiếu theo NCC', () => {
  const data = quiet(freshStore());
  const lines = [{ product: 'SP001', quantity: 12 }, { product: 'SP004', quantity: 36 }];
  assert.throws(() => actions['proposals.manual'].work(data, { reason: '', lines }, buyer), /Lý do lập đề xuất thủ công/);
  assert.throws(() => actions['proposals.manual'].work(data, { reason: 'Khuyến mãi', lines: [{ product: 'SP001', quantity: 5 }] }, buyer), /tối thiểu/);
  const result = actions['proposals.manual'].work(data, { reason: 'Khuyến mãi', lines }, buyer);
  assert.equal(result.count, 2, 'Mỗi nhà cung cấp một phiếu nháp');
  assert.throws(() => actions['proposals.manual'].work(data, { reason: 'Lặp', lines: [{ product: 'SP001', quantity: 12 }] }, buyer), /đã có trong phiếu nháp/);
});

test('UNC: chỉ chọn phiếu nhập đã đến hạn, không trùng lệnh chờ duyệt, thông báo hai chiều', () => {
  const data = quiet(freshStore());
  data.receipts.push({ id: 'PN-T1', supplier: 'NCC_COCA', due: store.day(5), total: 1000000, paid: 0, status: 'done', lines: [] });
  data.receipts.push({ id: 'PN-T2', supplier: 'NCC_COCA', due: store.day(-1), total: 500000, paid: 0, status: 'done', lines: [] });
  assert.throws(() => actions['finance.create'].work(data, { supplier: 'NCC_COCA', lines: [{ receipt: 'PN-T1', value: 100 }] }, accountant),
    /chưa đến hạn thanh toán/);

  actions['finance.create'].work(data, { supplier: 'NCC_COCA', lines: [{ receipt: 'PN-T2', value: 200000 }], note: 'Đợt 1' }, accountant);
  const payment = data.payments[0];
  assert.equal(payment.status, 'pending');
  assert.ok(data.notifications.some(item => item.role === 'manager' && item.ref === payment.id), 'Quản lý được thông báo lệnh chi chờ duyệt');
  assert.throws(() => actions['finance.create'].work(data, { supplier: 'NCC_COCA', lines: [{ receipt: 'PN-T2', value: 100000 }] }, accountant),
    /không thể chọn trùng: phiếu nhập PN-T2 đang ở lệnh chi UNC-/);

  actions['finance.approve'].work(data, { id: payment.id, decision: 'approved' }, manager);
  const receipt = data.receipts.find(row => row.id === 'PN-T2');
  assert.equal(receipt.paid, 200000, 'Thanh toán một phần: phần dư nợ còn lại được theo dõi');
  assert.ok(data.notifications.some(item => item.role === 'accountant' && item.ref === payment.id && item.text.includes('đã duyệt')));
});

const warehouse = { id: 'nvkho01', role: 'warehouse' };
const storagePlace = data => data.positions.find(row => row.area === 'storage' && row.status === 'active' && (!row.product || row.product === 'SP004'));
const dalatReceipt = (place, doc, cost) => ({ supplier: 'NCC_DALAT', doc, due: store.day(10), lines: [{
  product: 'SP004', location: place.id, batch: 'LOT-' + doc, expiry: store.day(60), manufactured: store.day(-5), quantity: 1, declared: 1, cost }] });

test('Nhập kho: phiếu làm công nợ NCC vượt hạn mức bị chặn; trong hạn mức thì ghi nhận và cộng công nợ', () => {
  const blocked = quiet(freshStore());
  const dalat = blocked.suppliers.find(row => row.id === 'NCC_DALAT');
  dalat.limit = dalat.debt + 500000;
  assert.throws(() => actions['receipts.create'].work(blocked, dalatReceipt(storagePlace(blocked), 'GH-T-VUOT', 1000000), warehouse),
    /vượt hạn mức/, 'Ràng buộc CSDL: công nợ hiện tại không được vượt hạn mức');

  const data = quiet(freshStore());
  const supplier = data.suppliers.find(row => row.id === 'NCC_DALAT');
  supplier.limit = supplier.debt + 2000000;
  const debtBefore = supplier.debt;
  const receipt = actions['receipts.create'].work(data, dalatReceipt(storagePlace(data), 'GH-T-OK', 1000000), warehouse);
  assert.equal(receipt.total, 1000000);
  assert.equal(supplier.debt, debtBefore + 1000000);
});

test('Sự cố hàng không đạt từ nhà cung cấp: lập biên bản và thông báo cho nhân viên mua hàng để liên hệ NCC', () => {
  const data = quiet(freshStore());
  const record = actions['receipts.incident'].work(data, { supplier: 'NCC_DALAT', product: 'SP004', batch: 'LOT-HONG-1', quantity: 2,
    reason: 'Dập nát, ôi thối', contact: 'Anh Hùng 0901', doc: 'GH-T-HONG' }, warehouse);
  assert.equal(record.status, 'rejected');
  assert.equal(record.total, 0, 'Hàng không đạt không ghi nhận công nợ');
  assert.ok(data.notifications.some(item => item.role === 'buyer' && item.ref === record.id && item.text.includes('Hàng không đạt') && item.text.includes('LOT-HONG-1')));
});

test('Dữ liệu mẫu nhất quán: công nợ NCC khớp phiếu nhập chưa thanh toán, không vượt hạn mức; tiền PO khớp dòng hàng và VAT', () => {
  const data = freshStore();
  for (const supplier of data.suppliers) {
    const unpaid = store.sum(data.receipts.filter(row => row.supplier === supplier.id), row => row.total - row.paid);
    assert.equal(supplier.debt, unpaid, supplier.id + ': công nợ phải bằng phiếu nhập chưa thanh toán');
    assert.ok(supplier.debt <= supplier.limit, supplier.id + ': công nợ không được vượt hạn mức');
  }
  for (const order of data.purchaseOrders) {
    const subtotal = Math.round(store.sum(order.lines, line => line.quantity * line.cost));
    assert.equal(order.subtotal, subtotal, order.id + ': tiền hàng phải khớp dòng hàng');
    assert.equal(order.vat, Math.round(subtotal * order.vatPercent / 100), order.id + ': VAT phải khớp thuế suất');
    assert.equal(order.total, subtotal + order.vat + order.shipping, order.id + ': tổng thanh toán phải khớp');
  }
});

test('Luồng đầu-cuối QT-10 → QT-06 → QT-11: đề xuất, duyệt PO, nhập theo PO, UNC và công nợ khớp từng bước', () => {
  const data = quiet(freshStore());
  const vinamilk = data.suppliers.find(row => row.id === 'NCC_VNM');
  const debt0 = vinamilk.debt;

  // QT-10: nhân viên mua hàng lập đề xuất, gửi duyệt; quản lý duyệt.
  const manual = actions['proposals.manual'].work(data, { reason: 'Bổ sung kệ', lines: [{ product: 'SP001', quantity: 12 }] }, buyer);
  const proposal = manual.created[0].proposal;
  actions['proposals.submit'].work(data, { id: proposal, quantities: [12] }, buyer);
  const order = data.purchaseOrders.find(row => row.proposal === proposal);
  assert.equal(order.status, 'pending');
  assert.equal(order.total, 336600, '12 × 25.500 + VAT 10%');
  assert.equal(vinamilk.debt, debt0, 'Chưa nhập hàng thì công nợ chưa đổi');
  assert.throws(() => actions['po.approve'].work(data, { id: order.id, decision: 'approved' }, buyer), /Người lập không được tự duyệt/);
  actions['po.approve'].work(data, { id: order.id, decision: 'approved' }, manager);
  assert.equal(order.status, 'approved');
  assert.ok(order.poNo, 'Duyệt xong mới cấp số PO chính thức');
  assert.equal(views.proposals(data, buyer).predictions.find(row => row.product === 'SP001').incoming, 12, 'PO đã duyệt tính vào hàng đang về');
  actions['po.send'].work(data, { id: order.id, reference: 'Email' }, buyer);

  // QT-06: nhân viên kho nhập theo PO; công nợ tăng đúng bằng tiền hàng nhập; PO chuyển Hoàn tất.
  const place = data.positions.find(row => row.area === 'storage' && row.status === 'active' && (!row.product || row.product === 'SP001'));
  const receipt = actions['receipts.create'].work(data, { supplier: 'NCC_VNM', po: order.id, doc: 'GH-FLOW-1', due: store.day(0), lines: [{
    product: 'SP001', location: place.id, batch: 'LOT-FLOW-1', expiry: store.day(120), manufactured: store.day(-3), quantity: 12, declared: 12, cost: 25500 }] }, warehouse);
  assert.equal(receipt.total, 306000);
  assert.equal(order.status, 'done');
  assert.equal(order.lines[0].received, 12);
  assert.equal(vinamilk.debt, debt0 + 306000);
  assert.throws(() => actions['receipts.create'].work(data, { supplier: 'NCC_VNM', po: order.id, doc: 'GH-FLOW-2', due: store.day(0), lines: [{
    product: 'SP001', location: place.id, batch: 'LOT-FLOW-2', expiry: store.day(120), manufactured: store.day(-3), quantity: 1, declared: 1, cost: 25500 }] }, warehouse),
  /trạng thái "Hoàn tất"/, 'PO đã nhập đủ thì không nhập thêm');

  // QT-11: kế toán lập UNC cho phiếu đã đến hạn; quản lý duyệt; công nợ giảm đúng số tiền chi.
  const payment = actions['finance.create'].work(data, { supplier: 'NCC_VNM', lines: [{ receipt: receipt.id, value: 306000 }], note: 'Thanh toán GH-FLOW-1' }, accountant);
  assert.equal(payment.status, 'pending');
  assert.equal(vinamilk.debt, debt0 + 306000, 'Lệnh chi chờ duyệt chưa ghi giảm công nợ');
  assert.throws(() => actions['finance.approve'].work(data, { id: payment.id, decision: 'approved' }, accountant), /Người lập không được tự duyệt/);
  actions['finance.approve'].work(data, { id: payment.id, decision: 'approved' }, manager);
  assert.equal(payment.status, 'approved');
  assert.equal(receipt.paid, 306000);
  assert.equal(vinamilk.debt, debt0, 'Duyệt UNC xong thì công nợ về đúng số ban đầu');
});

test('Tính đề xuất theo NCC + nhóm hàng: chỉ nhận nhóm hàng NCC đã khai báo; view cung cấp nhóm hàng để lọc', () => {
  const data = quiet(freshStore());
  const proposals = views.proposals(data, buyer);
  const vinamilk = proposals.suppliers.find(row => row.id === 'NCC_VNM');
  assert.deepEqual(vinamilk.categories.slice().sort(), ['DM_BK', 'DM_SUATT'].sort(), 'Vinamilk chỉ có các nhóm đã khai báo');
  assert.throws(() => actions['proposals.generate'].work(data, { supplier: 'NCC_VNM', category: 'DM_NGK_GAS' }, buyer),
    /không cung cấp nhóm hàng đã chọn/, 'Cặp NCC – nhóm hàng không khớp phải bị chặn');
  const ok = actions['proposals.generate'].work(data, { supplier: 'NCC_VNM', category: 'DM_SUATT' }, buyer);
  assert.equal(ok.count >= 0, true, 'Cặp hợp lệ chạy bình thường');
});
