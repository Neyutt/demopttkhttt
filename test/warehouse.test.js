const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { day, openStore } = require('../store');
const { actions, views } = require('../operations');

const warehouse = { id: 'nvkho01', role: 'warehouse' };
const manager = { id: 'quanly01', role: 'manager' };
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

  const canCount = id => views.counts(data, manager).positions.some(row => row.id === id);
  assert(canCount('KE-D04-T2'));
  actions['counts.create'].work(data, { position: 'KE-D04-T2' }, manager);
  assert(!canCount('KE-D04-T2'));
  data.lots.find(row => row.shelf === 'KE-D04-T1').floor = 0;
  assert(!canCount('KE-D04-T1'));
});
