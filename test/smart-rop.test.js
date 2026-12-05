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

test('Duyệt PO giữ nguyên tổng tiền của PO cũ không có VAT và ghi thời điểm duyệt', () => {
  const data = freshStore();
  const order = data.purchaseOrders.find(row => row.id === 'PO-001');
  const before = order.total;
  actions['po.approve'].work(data, { id: 'PO-001', decision: 'approved' }, manager);
  assert.equal(order.status, 'approved');
  assert.equal(order.total, before);
  assert.ok(order.approvedAt);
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

test('Trả lại: đơn tạm bị hủy, phiếu đề xuất về Nháp kèm yêu cầu; gửi duyệt lại tạo PO mới', () => {
  const { data, draft, order } = submittedFlow();
  assert.throws(() => actions['po.approve'].work(data, { id: order.id, decision: 'returned', reason: '' }, manager), /Lý do trả về/);
  actions['po.approve'].work(data, { id: order.id, decision: 'returned', reason: 'Giảm số lượng' }, manager);
  assert.equal(order.status, 'cancelled');
  assert.equal(draft.status, 'draft');
  assert.equal(draft.returnNote, 'Giảm số lượng');
  assert.equal(predictionOf(data, 'SP002').pendingOrder, '', 'Đơn đã hủy không còn nhãn chờ duyệt');

  actions['proposals.submit'].work(data, { id: draft.id, quantities: draft.lines.map(line => line.suggested), reasons: draft.lines.map(() => '') }, buyer);
  const next = data.purchaseOrders.find(row => row.proposal === draft.id && row.status === 'pending');
  assert.ok(next && next.id !== order.id, 'Gửi duyệt lại phải tạo PO mới');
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
