const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { day, openStore } = require('../store');
const { actions, views } = require('../operations');

const warehouse = { id: 'nvkho01', role: 'warehouse' };
const manager = { id: 'quanly01', role: 'manager' };
const accountant = { id: 'ketoan01', role: 'accountant' };
const floor = { id: 'nvquayke01', role: 'floor' };

function freshStore(t) {
  const directory = fs.mkdtempSync(path.join(tmpdir(), 'greenmart-warehouse-'));
  const file = path.join(directory, 'store.json');
  const previous = process.env.QLST_DATA_FILE;
  process.env.QLST_DATA_FILE = file;
  try {
    const { data } = openStore();
    t.after(() => {
      fs.unlinkSync(file);
      fs.rmdirSync(directory);
    });
    return data;
  } finally {
    if (previous === undefined) delete process.env.QLST_DATA_FILE;
    else process.env.QLST_DATA_FILE = previous;
  }
}

test('Xuất trả theo nhà cung cấp của từng lô và vị trí còn hàng', t => {
  const data = freshStore(t);
  // Bảng 3.18: sản phẩm nhập phải thuộc nhóm hàng NCC cung cấp, nên cho Coca cung cấp thêm nhóm sữa trong dữ liệu thử.
  data.suppliers.find(row => row.id === 'NCC_COCA').categories.push('DM_SUATT');
  const batch = 'LOT-TEST-COCA';
  const line = { product: 'SP002', batch, location: 'KHO-A02-T1', expiry: day(15), manufactured: day(-1), quantity: 2, declared: 2, cost: 3900 };
  const receipt = { supplier: 'NCC_COCA', doc: 'GIAO-TEST-COCA', due: day(), lines: [line] };
  actions['receipts.create'].work(data, receipt, warehouse);
  const received = data.lots.find(row => row.id === batch);
  assert.equal(received.supplier, 'NCC_COCA');
  delete received.supplier;
  const returnedLots = () => views.supplierReturns(data, warehouse).lots;
  const readLot = () => returnedLots().find(row => row.id === batch);
  assert.equal(returnedLots().find(row => row.id === 'LOT-SP002-01').supplier, 'NCC_VNM');
  assert.equal(readLot().supplier, 'NCC_COCA');
  assert.deepEqual(readLot().sources, [{ area: 'storage', position: line.location, available: 2 }]);
  assert.deepEqual(views.disposal(data, floor).lots.find(row => row.id === batch).sources, []);
  assert(views.receipts(data).products.find(row => row.id === line.product).suppliers.includes('NCC_COCA'));

  const input = { supplier: 'NCC_COCA', reason: 'Trả theo lô', lot: batch, area: 'storage', position: line.location, quantity: 2 };
  const create = args => actions['supplierReturns.create'].work(data, args, warehouse);
  assert.throws(() => create({ ...input, supplier: 'NCC_VNM' }), /không thuộc nhà cung cấp/);
  assert.throws(() => create({ ...input, position: 'KHO-A01-T1' }), /Vị trí xuất không khớp/);
  assert.throws(() => create({ ...input, area: 'floor' }), /Vị trí xuất không khớp/);
  assert.throws(() => actions['receipts.create'].work(data, { ...receipt, supplier: 'NCC_VNM', doc: 'GIAO-TRUNG' }, warehouse), /Mã lô thuộc nhà cung cấp khác/);

  const order = create(input);
  assert.equal(order.position, line.location);
  assert.deepEqual(readLot().sources, []);
  assert.throws(() => create(input), /Số lượng hoặc khu vực không hợp lệ/);
  actions['supplierReturns.approve'].work(data, { id: order.id, decision: 'approved' }, manager);
  actions['supplierReturns.execute'].work(data, { id: order.id, reason: 'BB-TEST' }, warehouse);
  assert.equal(received.storage, 0);
  assert.equal(order.status, 'done');
});

test('FEFO và kiểm kê chỉ hiện vị trí đủ điều kiện', t => {
  const data = freshStore(t);
  const fefoTargets = () => views.fefo(data).targets;
  assert(fefoTargets().includes('KE-D01-T3'));
  assert(!fefoTargets().includes('KE-D03-T2'));
  const transfer = actions['fefo.generate'].work(data, { position: 'KE-D01-T3' }, warehouse);
  assert(transfer.lines.every(row => row.target === 'KE-D01-T3' && row.product === 'SP002'));
  assert(!fefoTargets().includes('KE-D01-T3'));

  const canCount = id => views.counts(data, accountant).positions.some(row => row.id === id);
  assert(canCount('KE-D04-T2'));
  actions['counts.create'].work(data, { position: 'KE-D04-T2' }, accountant);
  assert(!canCount('KE-D04-T2'));
  data.lots.find(row => row.shelf === 'KE-D04-T1').floor = 0;
  assert(!canCount('KE-D04-T1'));
});

test('Chỉ bước phê duyệt kiểm kê mới điều chỉnh tồn và lượt đếm của kho giữ chế độ mù', t => {
  const data = freshStore(t);
  const create = actions['counts.create'];
  const enter = actions['counts.enter'];
  const submit = actions['counts.submit'];
  const approve = actions['counts.approve'];
  assert(data.permissions.accountant.includes(submit.permission));
  assert(!data.permissions.accountant.includes(approve.permission));
  assert(data.permissions.manager.includes(approve.permission));
  assert(!data.permissions.manager.includes(submit.permission));
  assert.throws(() => actions['users.permissions'].work(data, {
    role: 'accountant', permissions: [...data.permissions.accountant, approve.permission]
  }, { role: 'admin' }), error => error.status === 403);

  const position = 'KE-D04-T2';
  const row = create.work(data, { position }, accountant);
  const lots = row.lines.map(line => data.lots.find(lot => lot.id === line.lot));
  const original = lots.map(lot => lot.floor);
  const actual = original.map((book, index) => book + (index === 0 ? 1 : 0));
  const savedVersions = lots.map(lot => lot.version);
  const getRow = user => views.counts(data, user).rows.find(item => item.id === row.id);
  assert(getRow(accountant).lines.every(line => !Object.hasOwn(line, 'book')));
  assert.throws(() => approve.work(data, { id: row.id, decision: 'approve' }, manager), error => error.status === 409);

  const submittedCount = enter.work(data, { id: row.id, quantities: actual }, warehouse);
  assert.equal(submittedCount.status, 'pending');
  assert(submittedCount.lines.every(line => !Object.hasOwn(line, 'book') && !Object.hasOwn(line, 'version')));
  assert.deepEqual(getRow(accountant).lines.map(line => line.book), original);
  assert.throws(() => submit.work(data, { id: row.id }, accountant), /Giải trình chênh lệch/);
  submit.work(data, { id: row.id, reasons: ['Kiểm đếm thừa một đơn vị'] }, accountant);
  assert.equal(getRow(manager).status, 'awaitingApproval');
  assert(row.submittedAt);
  assert.equal(getRow(manager).lines[0].reason, 'Kiểm đếm thừa một đơn vị');
  assert(getRow(warehouse).lines.every(line => !Object.hasOwn(line, 'book') && !Object.hasOwn(line, 'reason')));
  assert.equal(views.dashboard(data, manager).workload.countApprovals, 1);
  assert(views.dashboard(data, manager).notifications.some(item => item.text.includes(row.id)));
  assert(!views.counts(data, accountant).positions.some(item => item.id === position));
  assert.deepEqual(lots.map(lot => lot.floor), original);
  assert.deepEqual(lots.map(lot => lot.version), savedVersions);

  approve.work(data, { id: row.id, decision: 'approve' }, manager);
  assert.equal(row.status, 'done');
  assert.equal(row.reviewer, accountant.id);
  assert.equal(row.approver, manager.id);
  assert.deepEqual(lots.map(lot => lot.floor), actual);
  assert.equal(lots[0].version, savedVersions[0] + 1);
  assert.throws(() => approve.work(data, { id: row.id, decision: 'approve' }, manager), error => error.status === 409);
});

test('Tồn biến động lúc chờ duyệt thì quản lý có thể trả kế toán để kiểm đếm lại', t => {
  const data = freshStore(t);
  const row = actions['counts.create'].work(data, { position: 'KE-D04-T2' }, accountant);
  const lot = data.lots.find(item => item.id === row.lines[0].lot);
  const enter = quantities => actions['counts.enter'].work(data, { id: row.id, quantities }, warehouse);
  const review = (decision, inputs) => actions['counts.review'].work(data, { id: row.id, decision, ...inputs }, accountant);
  const approve = (decision, reason) => actions['counts.approve'].work(data, { id: row.id, decision, reason }, manager);
  enter(row.lines.map(line => line.book));
  review('done');
  assert.equal(row.status, 'awaitingApproval');
  const oldVersion = row.version;
  lot.floor++;
  lot.version++;
  assert.throws(() => approve('approve'), error => error.status === 409);
  assert.equal(row.status, 'awaitingApproval');
  approve('return', 'Tồn kho đã thay đổi');
  assert.equal(row.status, 'pending');
  assert.equal(views.counts(data, accountant).rows[0].returnNote, 'Tồn kho đã thay đổi');
  assert(!Object.hasOwn(views.counts(data, warehouse).rows[0], 'returnNote'));
  review('recount', { reason: 'Kiểm đếm lại vị trí' });
  assert.equal(row.status, 'recount');
  assert.equal(row.lines[0].book, lot.floor);
  assert(row.lines.every(line => line.actual === null));
  enter(row.lines.map(line => line.book));
  review('submit');
  assert.throws(() => actions['counts.approve'].work(data, {
    id: row.id, decision: 'approve', version: oldVersion
  }, manager), error => error.status === 409);
  approve('approve');
  assert.equal(row.status, 'done');
});

test('Mở đợt mới từ phiếu cũ lấy tồn hiện tại và giữ số liệu của phiếu đã chốt', t => {
  const data = freshStore(t);
  const create = actions['counts.create'];
  const previous = create.work(data, { position: 'KE-D04-T2' }, accountant);
  previous.status = 'done';
  previous.reviewer = accountant.id;
  const lot = data.lots.find(item => item.id === previous.lines[0].lot);
  previous.lines[0].actual = lot.floor + 1;
  lot.floor++;
  lot.version++;
  const history = structuredClone(previous);
  const count = create.work(data, { sourceCount: previous.id }, accountant);
  assert.equal(count.sourceCount, previous.id);
  assert.equal(count.position, previous.position);
  assert.equal(count.status, 'open');
  assert.equal(count.lines[0].book, lot.floor);
  assert.equal(count.lines[0].version, lot.version);
  assert.deepEqual(previous, history);
  assert.throws(() => create.work(data, { sourceCount: previous.id }, accountant), /chưa hoàn tất/);
});
