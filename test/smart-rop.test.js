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
  assert.equal(draft.status, 'submitted');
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
