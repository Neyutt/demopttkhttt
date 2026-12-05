// QT-11 · Theo dõi công nợ và ủy nhiệm chi NCC. Đặc tả Word: use case 2.3.2.19, mục 4.3.19, sơ đồ 3.33, ràng buộc R9.
// Kiểm thử gọi API HTTP của server.js thật, dữ liệu mẫu mới trong thư mục tạm; không đụng .data/store.json.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { day } = require('../store');

async function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qlst-qt11-'));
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
  return { srv, accountant: await srv.as('ketoan01'), manager: await srv.as('quanly01') };
}
const ledger = async accountant => ok(await accountant.view('finance'));
const supplierOf = async (accountant, id) => (await ledger(accountant)).suppliers.find(row => row.id === id);
const receiptOf = async (accountant, id) => (await ledger(accountant)).receipts.find(row => row.id === id);
// Dữ liệu mẫu: PN-001 (Vinamilk, quá hạn 3 ngày, 18.500.000 ₫), PN-002 (Coca-Cola, còn 5 ngày mới đến hạn).
const payPn001 = (accountant, value, note = 'Thanh toán PN-001') =>
  accountant.act('finance.create', { supplier: 'NCC_VNM', lines: [{ receipt: 'PN-001', value }], note });

test('Sổ công nợ: mỗi NCC có hạn mức, công nợ khớp tổng dư nợ phiếu nhập; phiếu nhập có hạn thanh toán, đã trả (2.3.2.19 bước 1–3)', async t => {
  const { accountant } = await fresh(t);
  const data = await ledger(accountant);
  for (const supplier of data.suppliers) {
    const open = data.receipts.filter(row => row.supplier === supplier.id);
    assert.equal(supplier.debt, open.reduce((total, row) => total + row.total - row.paid, 0), supplier.id + ': công nợ khớp sổ phiếu nhập');
    assert.ok(supplier.limit >= supplier.debt);
    assert.ok(supplier.bank, 'Hồ sơ NCC có tài khoản thụ hưởng');
  }
  for (const row of data.receipts) for (const key of ['due', 'total', 'paid']) assert.ok(key in row);
});

test('Chỉ chọn phiếu nhập đã đến hạn thanh toán (2.3.2.19 bước 4)', async t => {
  const { accountant } = await fresh(t);
  fails(await accountant.act('finance.create', { supplier: 'NCC_COCA', lines: [{ receipt: 'PN-002', value: 1000000 }], note: 'Trả sớm' }),
    400, /PN-002 chưa đến hạn thanh toán/);
});

test('Lập UNC: lấy thụ hưởng từ hồ sơ NCC, lưu Chờ duyệt, chưa giảm nợ, thông báo Quản lý; chọn trùng bị cảnh báo đúng câu đặc tả', async t => {
  const { accountant, manager } = await fresh(t);
  const vinamilk = await supplierOf(accountant, 'NCC_VNM');
  const payment = ok(await payPn001(accountant, 18500000));
  assert.match(payment.id, /^UNC-/);
  assert.equal(payment.status, 'pending');
  assert.equal(payment.recipient, 'Vinamilk');
  assert.equal(payment.bank, vinamilk.bank);
  assert.equal(payment.total, 18500000);
  assert.equal(payment.note, 'Thanh toán PN-001');
  assert.equal((await supplierOf(accountant, 'NCC_VNM')).debt, vinamilk.debt, 'Lệnh chi chờ duyệt chưa ghi giảm công nợ');
  assert.ok(ok(await manager.view('dashboard')).notifications.some(item => item.text.includes(payment.id) && item.text.includes('chờ duyệt')));
  fails(await payPn001(accountant, 100000), 400, /Hóa đơn đã tồn tại trong lệnh chi khác, không thể chọn trùng/);
});

test('Số tiền chi hợp lệ: không vượt dư nợ phiếu, không chọn trùng trong một lệnh, đúng NCC, có nội dung chuyển khoản (R9)', async t => {
  const { accountant } = await fresh(t);
  fails(await payPn001(accountant, 18500001), 400, /Số tiền chi của PN-001 phải từ 1 ₫ đến dư nợ còn lại 18500000 ₫/);
  fails(await payPn001(accountant, 0), 400, /Số tiền chi của PN-001 phải từ 1 ₫/);
  fails(await accountant.act('finance.create', { supplier: 'NCC_VNM', lines: [{ receipt: 'PN-001', value: 1 }, { receipt: 'PN-001', value: 1 }],
    note: 'x' }), 400, /chọn trùng/);
  fails(await accountant.act('finance.create', { supplier: 'NCC_VNM', lines: [{ receipt: 'PN-003', value: 1 }], note: 'x' }), 400,
    /PN-003 thuộc nhà cung cấp khác/);
  fails(await accountant.act('finance.create', { supplier: 'NCC_VNM', lines: [{ receipt: 'PN-001', value: 1 }] }), 400, /Nội dung chuyển khoản/);
  assert.equal((await ledger(accountant)).rows.length, 0, 'Không lệnh chi nào được lưu');
});

test('Quản lý từ chối: bắt buộc lý do, công nợ giữ nguyên, thông báo Kế toán; phiếu nhập được chọn lại (2.3.2.19 rẽ nhánh bước 8)', async t => {
  const { accountant, manager } = await fresh(t);
  const debt = (await supplierOf(accountant, 'NCC_VNM')).debt;
  const payment = ok(await payPn001(accountant, 5000000));
  fails(await manager.act('finance.approve', { id: payment.id, decision: 'rejected' }), 400, /Lý do từ chối/);
  const rejected = ok(await manager.act('finance.approve', { id: payment.id, decision: 'rejected', reason: 'Dời kỳ thanh toán' }));
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.noteReview, 'Dời kỳ thanh toán');
  assert.equal((await supplierOf(accountant, 'NCC_VNM')).debt, debt);
  assert.equal((await receiptOf(accountant, 'PN-001')).paid, 0);
  assert.ok(ok(await accountant.view('dashboard')).notifications.some(item => item.text.includes('bị từ chối: Dời kỳ thanh toán')));
  ok(await payPn001(accountant, 5000000), 'Sau khi bị từ chối, phiếu nhập được đưa vào lệnh chi mới');
});

test('Quản lý duyệt: ghi giảm nợ đúng một lần; thanh toán một phần giữ phần dư nợ và lập UNC tiếp cho phần còn lại (bước 9, rẽ nhánh bước 5)', async t => {
  const { accountant, manager } = await fresh(t);
  const debt = (await supplierOf(accountant, 'NCC_VNM')).debt;
  const first = ok(await payPn001(accountant, 10000000, 'Đợt 1'));
  const approved = ok(await manager.act('finance.approve', { id: first.id, decision: 'approved' }));
  assert.equal(approved.status, 'approved');
  assert.equal(approved.reviewer, 'quanly01');
  assert.equal((await receiptOf(accountant, 'PN-001')).paid, 10000000);
  assert.equal((await supplierOf(accountant, 'NCC_VNM')).debt, debt - 10000000);
  fails(await manager.act('finance.approve', { id: first.id, decision: 'approved' }), 409, /đã được xử lý \(trạng thái hiện tại: Đã duyệt\)\. Hãy tải lại danh sách/);
  assert.equal((await supplierOf(accountant, 'NCC_VNM')).debt, debt - 10000000, 'Duyệt lại không giảm nợ lần hai');
  assert.ok(ok(await accountant.view('dashboard')).notifications.some(item => item.text.includes(first.id) && item.text.includes('đã duyệt')));

  fails(await payPn001(accountant, 8500001, 'Đợt 2'), 400, /dư nợ còn lại 8500000 ₫/);
  const second = ok(await payPn001(accountant, 8500000, 'Đợt 2'));
  ok(await manager.act('finance.approve', { id: second.id, decision: 'approved' }));
  assert.equal((await receiptOf(accountant, 'PN-001')).paid, 18500000);
  assert.equal((await supplierOf(accountant, 'NCC_VNM')).debt, debt - 18500000);
  fails(await payPn001(accountant, 1, 'Đợt 3'), 400, /PN-001 đã thanh toán đủ, không còn dư nợ/);
});

test('Chuỗi nhập kho → công nợ → UNC: phiếu nhập đến hạn hôm nay được thanh toán, công nợ về đúng số ban đầu', async t => {
  const { srv, accountant, manager } = await fresh(t);
  const warehouse = await srv.as('nvkho01');
  const debt = (await supplierOf(accountant, 'NCC_COCA')).debt;
  const receipt = ok(await warehouse.act('receipts.create', { supplier: 'NCC_COCA', doc: 'GH-CC-T1', due: day(0), lines: [{ product: 'SP005',
    location: 'KHO-A02-T1', batch: 'LOT-COCA-T1', manufactured: day(-2), expiry: day(180), declared: 24, quantity: 24, cost: 6500 }] }));
  assert.equal((await supplierOf(accountant, 'NCC_COCA')).debt, debt + 156000);
  const payment = ok(await accountant.act('finance.create', { supplier: 'NCC_COCA', lines: [{ receipt: receipt.id, value: 156000 }],
    note: 'Thanh toán ' + receipt.doc }));
  ok(await manager.act('finance.approve', { id: payment.id, decision: 'approved' }));
  assert.equal((await supplierOf(accountant, 'NCC_COCA')).debt, debt);
  assert.equal((await receiptOf(accountant, receipt.id)).paid, 156000);
});

test('Phân quyền QT-11: Kế toán lập UNC, chỉ Quản lý duyệt; vai trò khác không truy cập công nợ', async t => {
  const { srv, accountant, manager } = await fresh(t);
  const payment = ok(await payPn001(accountant, 1000000));
  fails(await accountant.act('finance.approve', { id: payment.id, decision: 'approved' }), 403);
  fails(await manager.act('finance.create', { supplier: 'NCC_VNM', lines: [{ receipt: 'PN-001', value: 1 }], note: 'x' }), 403);
  for (const username of ['nvmuahang01', 'nvkho01', 'thungan01', 'cskh01']) {
    const user = await srv.as(username);
    fails(await user.view('finance'), 403);
    fails(await user.act('finance.approve', { id: payment.id, decision: 'approved' }), 403);
  }
});

test('Trình lại lệnh bị từ chối (sơ đồ 2.22: rà soát → trình lại): lệnh mới liên kết lệnh cũ, không trình lại hai lần', async t => {
  const { accountant, manager } = await fresh(t);
  const first = ok(await payPn001(accountant, 5000000));
  fails(await accountant.act('finance.create', { supplier: 'NCC_VNM', replaces: first.id, lines: [{ receipt: 'PN-001', value: 1 }], note: 'x' }),
    400, /Chỉ trình lại lệnh chi bị từ chối/);
  ok(await manager.act('finance.approve', { id: first.id, decision: 'rejected', reason: 'Sai số tiền' }));
  const again = ok(await accountant.act('finance.create', { supplier: 'NCC_VNM', replaces: first.id, lines: [{ receipt: 'PN-001', value: 4000000 }],
    note: 'Thanh toán PN-001 (đã điều chỉnh)' }));
  assert.equal(again.replaces, first.id);
  const old = (await ledger(accountant)).rows.find(row => row.id === first.id);
  assert.equal(old.status, 'rejected');
  assert.equal(old.replacedBy, again.id);
  assert.ok(ok(await manager.view('dashboard')).notifications.some(item => item.text.includes('trình lại thay ' + first.id)));
  ok(await manager.act('finance.approve', { id: again.id, decision: 'rejected', reason: 'Dời kỳ' }));
  fails(await accountant.act('finance.create', { supplier: 'NCC_VNM', replaces: first.id, lines: [{ receipt: 'PN-001', value: 1 }], note: 'x' }),
    409, new RegExp('đã được trình lại thành ' + again.id));
  fails(await accountant.act('finance.create', { supplier: 'NCC_DALAT', replaces: again.id, lines: [{ receipt: 'PN-003', value: 1 }], note: 'x' }),
    400, /cùng nhà cung cấp/);
});

test('Bước 10: chuyển khoản chỉ sau khi duyệt, lưu mã giao dịch một lần; công nợ không giảm thêm', async t => {
  const { srv, accountant, manager } = await fresh(t);
  const payment = ok(await payPn001(accountant, 3000000));
  fails(await accountant.act('finance.transfer', { id: payment.id, reference: 'FT001' }), 409, /Chỉ lệnh chi đã được Quản lý phê duyệt/);
  ok(await manager.act('finance.approve', { id: payment.id, decision: 'approved' }));
  const debt = (await supplierOf(accountant, 'NCC_VNM')).debt;
  fails(await accountant.act('finance.transfer', { id: payment.id }), 400, /Mã giao dịch ngân hàng/);
  const done = ok(await accountant.act('finance.transfer', { id: payment.id, reference: 'FT26120500123' }));
  assert.equal(done.transferRef, 'FT26120500123');
  assert.equal(done.transferredBy, 'ketoan01');
  assert.equal((await supplierOf(accountant, 'NCC_VNM')).debt, debt);
  fails(await accountant.act('finance.transfer', { id: payment.id, reference: 'FT2' }), 409, /đã ghi nhận chuyển khoản, mã giao dịch FT26120500123/);
  fails(await manager.act('finance.transfer', { id: payment.id, reference: 'FT3' }), 403);
  fails(await (await srv.as('nvkho01')).act('finance.transfer', { id: payment.id, reference: 'FT3' }), 403);
});

test('NCC chưa khai báo tài khoản thụ hưởng thì không lập được lệnh chi (bước 5)', async t => {
  const { srv, accountant } = await fresh(t);
  const buyer = await srv.as('nvmuahang01');
  const vinamilk = ok(await buyer.view('suppliers')).rows.find(row => row.id === 'NCC_VNM');
  ok(await buyer.act('suppliers.save', { ...vinamilk, bank: '' }));
  fails(await payPn001(accountant, 1000), 400, /Vinamilk chưa khai báo tài khoản ngân hàng thụ hưởng/);
});

// Mục 4.3.14: xuất trả NCC "giảm tồn kho và cấn trừ công nợ với nhà cung cấp"; công nợ phải luôn khớp dư nợ phiếu nhập.
async function returnLot(srv, manager, input) {
  const warehouse = await srv.as('nvkho01');
  const row = ok(await warehouse.act('supplierReturns.create', { area: 'storage', reason: 'Hàng lỗi bao bì', ...input }));
  ok(await manager.act('supplierReturns.approve', { id: row.id, decision: 'approved' }));
  return ok(await warehouse.act('supplierReturns.execute', { id: row.id, reason: 'BB-TRA-01' }));
}

test('Xuất trả NCC cấn trừ công nợ: đúng NCC đã giao lô, ghi vào dư nợ phiếu nhập, sổ công nợ vẫn khớp, Kế toán được báo', async t => {
  const { srv, accountant, manager } = await fresh(t);
  const warehouse = await srv.as('nvkho01');
  fails(await warehouse.act('supplierReturns.create', { lot: 'LOT-SP001-01', area: 'storage', quantity: 2, supplier: 'NCC_COCA', reason: 'x' }), 400,
    /LOT-SP001-01 do Vinamilk giao; chỉ trả lại cho đúng nhà cung cấp này/);
  const debt = (await supplierOf(accountant, 'NCC_VNM')).debt;
  const done = await returnLot(srv, manager, { lot: 'LOT-SP001-01', quantity: 2, supplier: 'NCC_VNM' });
  assert.equal(done.value, 51000);
  assert.equal(done.credited, 51000);
  assert.deepEqual(done.credits, [{ receipt: 'PN-001', value: 51000 }]);
  const data = await ledger(accountant);
  const vinamilk = data.suppliers.find(row => row.id === 'NCC_VNM');
  assert.equal(vinamilk.debt, debt - 51000);
  assert.equal(vinamilk.debt, data.receipts.filter(row => row.supplier === 'NCC_VNM').reduce((total, row) => total + row.total - row.paid, 0));
  assert.equal(data.receipts.find(row => row.id === 'PN-001').credit, 51000);
  assert.ok(ok(await accountant.view('dashboard')).notifications.some(item => item.text.includes(done.id) && item.text.includes('cấn trừ 51000')));
  fails(await payPn001(accountant, 18500000), 400, /dư nợ còn lại 18449000 ₫/);
});

test('Hàng trả làm dư nợ nhỏ hơn lệnh chi chờ duyệt: Quản lý bị chặn duyệt, Kế toán được báo lập lại (rẽ nhánh bước 8)', async t => {
  const { srv, accountant, manager } = await fresh(t);
  const payment = ok(await payPn001(accountant, 18500000));
  const done = await returnLot(srv, manager, { lot: 'LOT-SP001-01', quantity: 1, supplier: 'NCC_VNM' });
  assert.ok(ok(await accountant.view('dashboard')).notifications.some(item => item.text.includes(payment.id + ' cần từ chối và lập lại')));
  fails(await manager.act('finance.approve', { id: payment.id, decision: 'approved' }), 409, /Hãy từ chối để Kế toán lập lại/);
  ok(await manager.act('finance.approve', { id: payment.id, decision: 'rejected', reason: 'Chờ đối soát lại hàng lỗi trả về' }));
  const again = ok(await accountant.act('finance.create', { supplier: 'NCC_VNM', replaces: payment.id,
    lines: [{ receipt: 'PN-001', value: 18500000 - done.value }], note: 'Thanh toán PN-001 sau cấn trừ ' + done.id }));
  ok(await manager.act('finance.approve', { id: again.id, decision: 'approved' }));
  assert.equal((await supplierOf(accountant, 'NCC_VNM')).debt, 0);
});

test('Sơ đồ 2.22: chuyển khoản không thành công → ghi lỗi, chuyển lại; NCC chưa xác nhận → đối soát; NCC xác nhận → Đã thanh toán', async t => {
  const { accountant, manager } = await fresh(t);
  const payment = ok(await payPn001(accountant, 2000000));
  fails(await accountant.act('finance.confirm', { id: payment.id, confirmed: 'yes', note: 'x' }), 409, /Chỉ lệnh chi đã chuyển khoản thành công/);
  ok(await manager.act('finance.approve', { id: payment.id, decision: 'approved' }));
  fails(await accountant.act('finance.transfer', { id: payment.id, result: 'failed' }), 400, /Lý do giao dịch không thành công/);
  const failed = ok(await accountant.act('finance.transfer', { id: payment.id, result: 'failed', reason: 'Sai số tài khoản thụ hưởng' }));
  assert.equal(failed.transferAttempts.length, 1);
  assert.equal(failed.transferRef, undefined, 'Giao dịch lỗi thì chưa ghi nhận chuyển khoản');
  fails(await accountant.act('finance.confirm', { id: payment.id, confirmed: 'yes', note: 'x' }), 409);
  const sent = ok(await accountant.act('finance.transfer', { id: payment.id, result: 'success', reference: 'FT2612050099' }));
  assert.equal(sent.transferRef, 'FT2612050099');
  fails(await accountant.act('finance.confirm', { id: payment.id, confirmed: 'no' }), 400, /Nội dung đối soát/);
  const followed = ok(await accountant.act('finance.confirm', { id: payment.id, confirmed: 'no', note: 'Đã lấy sao kê có mộc gửi Vinamilk' }));
  assert.equal(followed.followUps.length, 1);
  assert.equal(followed.paidAt, undefined);
  const paid = ok(await accountant.act('finance.confirm', { id: payment.id, confirmed: 'yes', note: 'Email Vinamilk xác nhận đã thu đủ' }));
  assert.ok(paid.paidAt);
  assert.equal(paid.supplierReceipt, 'Email Vinamilk xác nhận đã thu đủ');
  fails(await accountant.act('finance.confirm', { id: payment.id, confirmed: 'yes', note: 'lần 2' }), 409, /đã được đánh dấu "Đã thanh toán"/);
  fails(await manager.act('finance.confirm', { id: payment.id, confirmed: 'yes', note: 'x' }), 403);
});
