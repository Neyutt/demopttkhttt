// QT-10 · Dự báo nhu cầu và đặt hàng NCC (Smart ROP, lập đề xuất, gửi duyệt, duyệt PO).
// Đặc tả Word: use case 2.3.2.11 (Lập đề xuất mua hàng), 2.3.2.12 (Phê duyệt đơn đặt hàng), mục 4.3.17, sơ đồ 3.22 và 3.23.
// Kiểm thử gọi API HTTP của server.js thật, dữ liệu mẫu mới trong thư mục tạm; không đụng .data/store.json.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qlst-qt10-'));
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
  return { srv, buyer: await srv.as('nvmuahang01'), manager: await srv.as('quanly01') };
}
const draftOf = async (buyer, supplier) => ok(await buyer.view('proposals')).rows.find(row => row.supplier === supplier && row.status === 'draft');
const submitAsSuggested = (buyer, draft, extra = {}) =>
  buyer.act('proposals.submit', { id: draft.id, quantities: draft.lines.map(line => line.suggested), ...extra });

test('Bảng tính Smart ROP: ROP = Lead time × Run-rate + Tồn an toàn, nhãn Ước lượng, nhãn PO chờ duyệt (2.3.2.11 bước 2–8)', async t => {
  const { buyer } = await fresh(t);
  const view = ok(await buyer.view('proposals'));
  assert.equal(view.missing.length, 0, 'Dữ liệu mẫu: mọi SKU đều có NCC hoạt động và Lead Time');
  for (const row of view.predictions) {
    assert.equal(row.rop, Math.ceil(row.rate * row.lead + row.safety), row.product + ': sai công thức ROP');
    assert.ok(Math.abs(row.target - (row.rop + 7 * row.rate)) < 0.01, row.product + ': tồn mục tiêu = ROP + 7 ngày × Run-rate');
    if (row.suggested) {
      assert.equal(row.suggested % row.pack, 0, row.product + ': gợi ý phải là bội số quy cách');
      assert.ok(row.suggested >= row.moq, row.product + ': gợi ý không thấp hơn số lượng tối thiểu');
    }
  }
  const milk = view.predictions.find(row => row.product === 'SP001');
  const probi = view.predictions.find(row => row.product === 'SP002');
  assert.equal(milk.estimated, false, 'SP001 có hóa đơn 30 ngày: Run-rate thực tế');
  assert.equal(probi.estimated, true, 'SP002 chưa bán: Run-rate ước lượng');
  assert.equal(probi.rate, milk.rate, 'Run-rate ước lượng lấy theo mặt hàng cùng nhóm đã có dữ liệu');
  assert.equal(probi.pendingOrder, 'PO-001', 'SKU có PO chờ duyệt được gắn nhãn số đơn');
});

test('Tính đề xuất: gom theo NCC thành phiếu Nháp, lưu căn cứ, thông báo NV mua hàng; tính lại không tạo trùng (2.3.2.11 bước 9–10)', async t => {
  const { buyer } = await fresh(t);
  const view = ok(await buyer.view('proposals'));
  const expected = view.predictions.filter(row => row.stock + row.incoming <= row.rop && !row.pendingOrder && row.suggested > 0)
    .map(row => row.product).sort();
  assert.deepEqual(expected, ['SP004', 'SP009'], 'Dữ liệu mẫu: hai SKU chạm ngưỡng ROP và chưa có phiếu mở');

  const result = ok(await buyer.act('proposals.generate', {}));
  assert.deepEqual(result.created.map(row => row.product).sort(), expected);
  assert.ok(result.skipped.some(row => row.product === 'SP002' && row.reason.includes('PO-001')), 'SP002 bị bỏ qua vì đã có PO chờ duyệt');
  const rows = ok(await buyer.view('proposals')).rows;
  assert.equal(rows.length, 2, 'Một phiếu cho mỗi nhà cung cấp');
  for (const proposal of rows) {
    assert.equal(proposal.status, 'draft');
    for (const line of proposal.lines) {
      assert.equal(line.supplier, proposal.supplier, 'Phiếu chỉ gồm mặt hàng của một NCC');
      for (const key of ['stock', 'incoming', 'rate', 'lead', 'safety', 'rop', 'target', 'suggested']) assert.ok(key in line, 'Thiếu căn cứ ' + key);
    }
  }
  const dashboard = ok(await buyer.view('dashboard'));
  assert.ok(dashboard.notifications.some(item => item.text.includes('phiếu đề xuất Smart ROP mới')), 'NV mua hàng được thông báo');

  const again = ok(await buyer.act('proposals.generate', {}));
  assert.equal(again.lines, 0, 'SKU đã có phiếu nháp không bị tạo trùng');
  assert.equal(ok(await buyer.view('proposals')).rows.length, 2);
});

test('Gửi duyệt rồi Quản lý phê duyệt: cấp số PO chính thức, phiếu đề xuất chuyển Đã duyệt, ghi hàng đang về (lỗi kẹt Chờ duyệt)', async t => {
  const { buyer, manager } = await fresh(t);
  ok(await buyer.act('proposals.generate', {}));
  const draft = await draftOf(buyer, 'NCC_VNM');
  const order = ok(await submitAsSuggested(buyer, draft, { vatPercent: 10, shipping: 20000 }), 'Gửi duyệt');
  assert.equal(order.status, 'pending');
  assert.equal(order.poNo, undefined, 'Chưa duyệt thì chưa có số PO');
  assert.equal(order.total, order.subtotal + order.vat + 20000);
  let proposal = ok(await buyer.view('proposals')).rows.find(row => row.id === draft.id);
  assert.equal(proposal.status, 'pending', 'Phiếu chuyển Chờ duyệt');
  assert.ok(ok(await manager.view('dashboard')).notifications.some(item => item.text.includes('chờ duyệt')), 'Quản lý được thông báo');

  const approved = ok(await manager.act('po.approve', { id: order.id, version: order.version, decision: 'approved' }), 'Phê duyệt');
  assert.equal(approved.status, 'approved');
  assert.equal(approved.poNo, 'PO-003', 'Số PO cấp tuần tự khi duyệt');
  assert.equal(approved.reviewer, 'quanly01');
  assert.ok(approved.approvedAt);
  proposal = ok(await buyer.view('proposals')).rows.find(row => row.id === draft.id);
  assert.equal(proposal.status, 'approved', 'Phiếu đề xuất không còn kẹt ở Chờ duyệt sau khi PO được duyệt');
  const sp009 = ok(await buyer.view('proposals')).predictions.find(row => row.product === 'SP009');
  assert.equal(sp009.incoming, approved.lines.find(line => line.product === 'SP009').quantity, 'PO đã duyệt tính vào hàng đang về');
  assert.ok(ok(await buyer.view('dashboard')).notifications.some(item => item.text.includes('PO-003') && item.text.includes('đã duyệt')));

  const sent = ok(await buyer.act('po.send', { id: order.id, reference: 'Email đơn hàng' }));
  assert.equal(sent.status, 'sent');
});

test('Trả lại: đơn và phiếu đề xuất về Nháp kèm yêu cầu; NV mua hàng sửa và gửi lại trên cùng đơn (2.3.2.12 dòng phụ bước 7)', async t => {
  const { buyer, manager } = await fresh(t);
  ok(await buyer.act('proposals.generate', {}));
  const draft = await draftOf(buyer, 'NCC_DALAT');
  const order = ok(await submitAsSuggested(buyer, draft));
  fails(await manager.act('po.approve', { id: order.id, version: order.version, decision: 'returned' }), 400, /Lý do trả về/);
  const returned = ok(await manager.act('po.approve', { id: order.id, version: order.version, decision: 'returned', reason: 'Giảm số lượng xà lách' }));
  assert.equal(returned.status, 'draft');
  const proposal = ok(await buyer.view('proposals')).rows.find(row => row.id === draft.id);
  assert.equal(proposal.status, 'draft', 'Phiếu đề xuất về Nháp');
  assert.equal(proposal.returnNote, 'Giảm số lượng xà lách');
  assert.equal(ok(await buyer.view('proposals')).predictions.find(row => row.product === 'SP004').incoming, 0, 'Đơn trả lại không ghi hàng đang về');
  assert.ok(ok(await buyer.view('dashboard')).notifications.some(item => item.text.includes('trả lại')));

  const resent = ok(await buyer.act('proposals.submit', { id: draft.id, quantities: [30], reasons: ['Theo yêu cầu quản lý'] }));
  assert.equal(resent.id, order.id, 'Gửi lại trên cùng đơn, không tạo đơn thứ hai');
  assert.equal(resent.status, 'pending');
  assert.ok(resent.version > returned.version);
  assert.equal(ok(await manager.view('po')).rows.filter(row => row.proposal === draft.id).length, 1);
});

test('Từ chối: bắt buộc lý do; đơn và phiếu Bị từ chối; không ghi hàng đang về (2.3.2.12 dòng phụ bước 7)', async t => {
  const { buyer, manager } = await fresh(t);
  ok(await buyer.act('proposals.generate', {}));
  const draft = await draftOf(buyer, 'NCC_VNM');
  const order = ok(await submitAsSuggested(buyer, draft));
  fails(await manager.act('po.approve', { id: order.id, version: order.version, decision: 'rejected' }), 400, /Lý do trả về \/ từ chối/);
  const rejected = ok(await manager.act('po.approve', { id: order.id, version: order.version, decision: 'rejected', reason: 'Chưa cần nhập thêm' }));
  assert.equal(rejected.status, 'rejected');
  assert.equal(ok(await buyer.view('proposals')).rows.find(row => row.id === draft.id).status, 'rejected');
  assert.equal(ok(await buyer.view('proposals')).predictions.find(row => row.product === 'SP009').incoming, 0);
  assert.ok(ok(await buyer.view('dashboard')).notifications.some(item => item.text.includes('bị từ chối: Chưa cần nhập thêm')));
});

test('Khóa lạc quan: phiên bản cũ hoặc đơn đã xử lý thì từ chối với mã 409 (2.3.2.12 dòng phụ bước 8, sơ đồ 3.22 bước 12a)', async t => {
  const { manager } = await fresh(t);
  fails(await manager.act('po.approve', { id: 'PO-001', version: 7, decision: 'approved' }), 409, /tải lại/);
  const approved = ok(await manager.act('po.approve', { id: 'PO-001', version: 1, decision: 'approved' }));
  assert.equal(approved.status, 'approved');
  fails(await manager.act('po.approve', { id: 'PO-001', version: approved.version, decision: 'rejected', reason: 'x' }), 409);
});

test('Rà soát trước khi gửi: sửa số lượng hoặc xóa dòng bắt buộc lý do; kiểm quy cách và số lượng tối thiểu (2.3.2.11 bước 12)', async t => {
  const { buyer } = await fresh(t);
  ok(await buyer.act('proposals.generate', {}));
  const draft = await draftOf(buyer, 'NCC_VNM');
  assert.equal(draft.lines[0].suggested, 54, 'SP009: gợi ý 54 = làm tròn lên bội số 6 của nhu cầu 50');
  fails(await buyer.act('proposals.submit', { id: draft.id, quantities: [60] }), 400, /Lý do điều chỉnh/);
  fails(await buyer.act('proposals.submit', { id: draft.id, quantities: [50], reasons: ['Bớt'] }), 400, /bội số của quy cách đóng gói 6/);
  fails(await buyer.act('proposals.submit', { id: draft.id, quantities: [6], reasons: ['Bớt'] }), 400, /thấp hơn số lượng đặt tối thiểu 12/);
  fails(await buyer.act('proposals.submit', { id: draft.id, quantities: [0] }), 400, /Lý do xóa dòng hàng/);
  fails(await buyer.act('proposals.submit', { id: draft.id, quantities: [0], reasons: ['Ngừng kinh doanh'] }), 400, /ít nhất một dòng/);
  assert.equal(ok(await buyer.view('proposals')).rows.find(row => row.id === draft.id).status, 'draft', 'Lỗi thì phiếu giữ Nháp');
  const order = ok(await buyer.act('proposals.submit', { id: draft.id, quantities: [60], reasons: ['Chuẩn bị cao điểm'] }));
  assert.equal(order.lines[0].quantity, 60);
  assert.equal(order.lines[0].reason, 'Chuẩn bị cao điểm', 'Lý do điều chỉnh được lưu để quản lý xem');
});

test('Hạn mức công nợ: vượt khi gửi duyệt thì giữ Nháp; công nợ tăng sau khi gửi thì không duyệt nguyên trạng, vẫn trả lại được', async t => {
  const { buyer, manager } = await fresh(t);
  ok(await buyer.act('proposals.generate', {}));
  const vinamilk = ok(await buyer.view('suppliers')).rows.find(row => row.id === 'NCC_VNM');
  ok(await buyer.act('suppliers.save', { ...vinamilk, limit: vinamilk.debt + 1000 }));
  const draft = await draftOf(buyer, 'NCC_VNM');
  fails(await submitAsSuggested(buyer, draft), 400, /vượt hạn mức công nợ.*Nháp/);
  assert.equal(ok(await buyer.view('proposals')).rows.find(row => row.id === draft.id).status, 'draft');

  fails(await manager.act('po.approve', { id: 'PO-001', version: 1, decision: 'approved' }), 400, /vượt hạn mức/);
  assert.equal(ok(await manager.act('po.approve', { id: 'PO-001', version: 1, decision: 'returned', reason: 'Chờ thanh toán bớt công nợ' })).status, 'draft');
});

test('Thiếu dữ liệu: SKU có NCC ngừng hoạt động không được tính ROP, vào danh sách Thiếu dữ liệu và NV mua hàng được cảnh báo', async t => {
  const { buyer } = await fresh(t);
  const dalat = ok(await buyer.view('suppliers')).rows.find(row => row.id === 'NCC_DALAT');
  ok(await buyer.act('suppliers.save', { ...dalat, status: 'inactive' }));
  const view = ok(await buyer.view('proposals'));
  assert.deepEqual(view.missing.map(row => row.product).sort(), ['SP003', 'SP004']);
  assert.ok(!view.predictions.some(row => ['SP003', 'SP004'].includes(row.product)), 'Không tính ROP cho SKU thiếu dữ liệu');
  const result = ok(await buyer.act('proposals.generate', {}));
  assert.deepEqual(result.missing.sort(), ['SP003', 'SP004']);
  assert.ok(!result.created.some(row => row.product === 'SP004'));
  const warning = ok(await buyer.view('dashboard')).notifications.find(item => item.text.startsWith('Thiếu dữ liệu'));
  assert.ok(warning && warning.text.includes('SP004'), 'Cảnh báo NV mua hàng cập nhật hồ sơ');
});

test('Tính đề xuất ngay theo nhóm hàng hoặc NCC: chỉ trong phạm vi lọc; cặp NCC – nhóm hàng không khớp bị chặn (2.3.2.11 dòng phụ bước 1)', async t => {
  const { buyer } = await fresh(t);
  fails(await buyer.act('proposals.generate', { supplier: 'NCC_VNM', category: 'DM_RAUCU' }), 400, /không cung cấp nhóm hàng/);
  const byCategory = ok(await buyer.act('proposals.generate', { category: 'DM_RAUCU' }));
  assert.deepEqual(byCategory.created.map(row => row.product), ['SP004']);
  const bySupplier = ok(await buyer.act('proposals.generate', { supplier: 'NCC_VNM' }));
  assert.deepEqual(bySupplier.created.map(row => row.product), ['SP009']);
});

test('Phân quyền QT-10: chỉ NV mua hàng lập và gửi đề xuất, chỉ Quản lý duyệt PO', async t => {
  const { srv } = await fresh(t);
  const warehouse = await srv.as('nvkho01');
  const accountant = await srv.as('ketoan01');
  const buyer = await srv.as('nvmuahang01');
  const manager = await srv.as('quanly01');
  fails(await warehouse.act('proposals.generate', {}), 403);
  fails(await accountant.act('proposals.generate', {}), 403);
  fails(await manager.act('proposals.generate', {}), 403);
  fails(await buyer.act('po.approve', { id: 'PO-001', decision: 'approved' }), 403);
  fails(await accountant.act('po.approve', { id: 'PO-001', decision: 'approved' }), 403);
  fails(await warehouse.view('proposals'), 403);
});

test('Lập đề xuất thủ công: phiếu ở Nháp của NV mua hàng, dòng ghi nguồn "Lập thủ công: <lý do>", gộp vào phiếu nháp có sẵn được báo rõ', async t => {
  const { buyer, manager } = await fresh(t);
  fails(await buyer.act('proposals.manual', { lines: [{ product: 'SP003', quantity: 5 }] }), 400, /Lý do lập đề xuất thủ công/);
  const first = ok(await buyer.act('proposals.manual', { reason: 'Bổ sung trước lễ', lines: [{ product: 'SP003', quantity: 5 }] }));
  assert.equal(first.created[0].merged, false, 'Chưa có phiếu nháp DalatGAP: tạo phiếu mới');
  const proposalId = first.created[0].proposal;
  let proposal = ok(await buyer.view('proposals')).rows.find(row => row.id === proposalId);
  assert.equal(proposal.status, 'draft', 'Lập thủ công chưa gửi đi đâu: phiếu ở Nháp chờ Rà soát & trình');
  assert.equal(proposal.by, 'nvmuahang01');
  assert.equal(proposal.lines[0].origin, 'Lập thủ công: Bổ sung trước lễ', 'Lý do lập thủ công lưu trên dòng hàng để truy vết');
  assert.equal(ok(await manager.view('po')).rows.filter(row => row.proposal === proposalId).length, 0, 'Quản lý chưa thấy đơn khi chưa trình');

  const smart = ok(await buyer.act('proposals.generate', {}));
  const sp004 = smart.created.find(row => row.product === 'SP004');
  assert.equal(sp004.proposal, proposalId, 'Smart ROP gộp vào phiếu nháp có sẵn của cùng NCC');
  assert.equal(sp004.merged, true);
  proposal = ok(await buyer.view('proposals')).rows.find(row => row.id === proposalId);
  assert.deepEqual(proposal.lines.map(line => line.origin), ['Lập thủ công: Bổ sung trước lễ', 'Smart ROP']);

  const order = ok(await buyer.act('proposals.submit', { id: proposalId, quantities: proposal.lines.map(line => line.suggested) }));
  assert.deepEqual(order.lines.map(line => line.origin), ['Lập thủ công: Bổ sung trước lễ', 'Smart ROP'], 'Quản lý thấy nguồn từng dòng khi duyệt');
});

// Lỗi thật trên giao diện: ask() viết onResult?.(await saved(...)); khi không truyền onResult, toán tử ?. bỏ qua cả đối số
// nên không gửi yêu cầu lưu. Hộp thoại xét duyệt PO, gửi duyệt đề xuất, nhập kho, lập UNC đều không lưu được.
// Kiểm thử này nạp đúng hàm ask() trong public/app.js (không cần trình duyệt) để chặn lỗi tái diễn.
test('Giao diện: hộp thoại ask() luôn gửi yêu cầu lưu, kể cả khi không có onResult (xét duyệt PO không bị bỏ qua)', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const body = /function ask\([\s\S]*?\r?\n}\r?\n/.exec(source)?.[0];
  assert.ok(body, 'Không tìm thấy hàm ask() trong public/app.js');
  const calls = [];
  let options;
  const ask = new Function('modal', 'saved', 'submitLabel', body + '\nreturn ask;')(
    (title, content, opts) => { options = opts; },
    async (name, input, message) => { calls.push({ name, input, message }); return { id: 'KQ' }; },
    label => label);
  ask('Xét duyệt PO', '', 'po.approve', values => ({ id: 'PO-001', ...values }));
  await options.onSubmit({ decision: 'approved' }, null);
  assert.deepEqual(calls, [{ name: 'po.approve', input: { id: 'PO-001', decision: 'approved' }, message: 'Đã lưu thay đổi.' }]);
  let received;
  ask('Tính đề xuất', '', 'proposals.generate', () => ({}), { onResult: result => { received = result; } });
  await options.onSubmit({}, null);
  assert.equal(calls.length, 2);
  assert.deepEqual(received, { id: 'KQ' }, 'onResult nhận kết quả sau khi lưu');
});

// ---- Sửa lỗi sau rà soát QT-10 (đối chiếu đặc tả 2.3.2.11, 2.3.2.12, QT-10 dòng thay thế, Hình 3.19) ----

const isoDay = offset => new Date(Date.now() + 7 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
async function receive(srv, order, product, quantity, doc) {
  const warehouse = await srv.as('nvkho01');
  const view = ok(await warehouse.view('receipts'));
  const place = view.positions.find(row => row.area === 'storage' && row.status === 'active' && (!row.product || row.product === product));
  const line = order.lines.find(row => row.product === product);
  return warehouse.act('receipts.create', { supplier: order.supplier, po: order.id, doc, due: isoDay(10), lines: [{ product, location: place.id,
    batch: 'LOT-' + doc, expiry: isoDay(60), manufactured: isoDay(0), quantity, declared: quantity, cost: line.cost }] });
}

test('Số lượng tối thiểu không chia hết quy cách: gợi ý làm tròn lên bội số quy cách, trình đúng gợi ý không bị chặn (2.3.2.11 bước 8)', async t => {
  const { buyer } = await fresh(t);
  const vinamilk = ok(await buyer.view('suppliers')).rows.find(row => row.id === 'NCC_VNM');
  ok(await buyer.act('suppliers.save', { ...vinamilk, pack: 6, moq: 100 }));
  const sp009 = ok(await buyer.view('proposals')).predictions.find(row => row.product === 'SP009');
  assert.equal(sp009.suggested, 102, 'Cần 50, tối thiểu 100, quy cách 6 → 102 (bội số 6 nhỏ nhất ≥ 100)');
  ok(await buyer.act('proposals.generate', { supplier: 'NCC_VNM' }));
  const draft = await draftOf(buyer, 'NCC_VNM');
  assert.equal(draft.lines[0].suggested, 102);
  ok(await submitAsSuggested(buyer, draft), 'Trình đúng gợi ý phải hợp lệ');
});

test('Bảng ROP: SKU trên ROP là "Đủ tồn", gợi ý 0; SKU đang trong phiếu nháp được gắn mã phiếu (Hình 3.19, 2.3.2.11 bước 7)', async t => {
  const { buyer } = await fresh(t);
  let view = ok(await buyer.view('proposals'));
  for (const row of view.predictions) {
    assert.equal(row.belowRop, row.stock + row.incoming <= row.rop, row.product);
    if (!row.belowRop) assert.equal(row.suggested, 0, row.product + ': chưa chạm ROP thì số lượng đề xuất 0');
  }
  assert.equal(view.predictions.find(row => row.product === 'SP007').suggested, 0, 'SP007 tồn 40 > ROP 27');
  const created = ok(await buyer.act('proposals.generate', {})).created;
  const generated = new Set(created.map(row => row.product));
  // Mọi SKU có gợi ý trên bảng (chưa có phiếu mở) đều được Tính đề xuất đưa vào phiếu: bảng và kết quả không còn lệch nhau.
  assert.deepEqual([...generated].sort(), view.predictions.filter(row => row.suggested && !row.pendingOrder).map(row => row.product).sort());
  view = ok(await buyer.view('proposals'));
  const sp004 = view.predictions.find(row => row.product === 'SP004');
  assert.equal(sp004.draftRef, created.find(row => row.product === 'SP004').proposal);
  assert.equal(sp004.pendingOrder, '', 'Phiếu nháp không mang nhãn chờ duyệt');
});

test('Hủy phiếu nháp: bắt buộc lý do, chuyển Đã hủy, không trình được nữa; SKU được tính lại ở lần sau; đơn bị trả lại cũng hủy theo', async t => {
  const { buyer, manager } = await fresh(t);
  ok(await buyer.act('proposals.generate', {}));
  const draft = await draftOf(buyer, 'NCC_DALAT');
  fails(await buyer.act('proposals.cancel', { id: draft.id }), 400, /Lý do hủy phiếu/);
  fails(await manager.act('proposals.cancel', { id: draft.id, reason: 'x' }), 403);
  const cancelled = ok(await buyer.act('proposals.cancel', { id: draft.id, reason: 'Đổi sang nhà cung cấp khác' }));
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.cancelReason, 'Đổi sang nhà cung cấp khác');
  fails(await submitAsSuggested(buyer, draft), 409);
  fails(await buyer.act('proposals.cancel', { id: draft.id, reason: 'Lần hai' }), 409);
  const again = ok(await buyer.act('proposals.generate', { supplier: 'NCC_DALAT' }));
  assert.deepEqual(again.created.map(row => row.product), ['SP004'], 'SKU của phiếu đã hủy được Smart ROP xét lại');
  assert.notEqual(again.created[0].proposal, draft.id, 'Phiếu mới, không gộp vào phiếu đã hủy');

  // Phiếu bị Quản lý trả lại rồi hủy: đơn PO gắn với phiếu cũng chuyển Đã hủy, không còn treo ở Nháp.
  const next = await draftOf(buyer, 'NCC_DALAT');
  const order = ok(await submitAsSuggested(buyer, next));
  ok(await manager.act('po.approve', { id: order.id, version: order.version, decision: 'returned', reason: 'Xem lại' }));
  ok(await buyer.act('proposals.cancel', { id: next.id, reason: 'Không cần nhập nữa' }));
  assert.equal(ok(await manager.view('po')).rows.find(row => row.id === order.id).status, 'cancelled');
});

test('Rút lại đơn chờ duyệt: về Nháp, Quản lý được báo; màn hình duyệt cũ bị khóa lạc quan chặn và báo trạng thái hiện tại (2.3.2.12 bước 8)', async t => {
  const { buyer, manager } = await fresh(t);
  ok(await buyer.act('proposals.generate', {}));
  const draft = await draftOf(buyer, 'NCC_VNM');
  const order = ok(await submitAsSuggested(buyer, draft));
  fails(await buyer.act('proposals.withdraw', { id: draft.id }), 400, /Lý do rút lại/);
  const withdrawn = ok(await buyer.act('proposals.withdraw', { id: draft.id, reason: 'NCC báo đổi giá' }));
  assert.equal(withdrawn.status, 'draft');
  assert.equal(ok(await buyer.view('proposals')).rows.find(row => row.id === draft.id).status, 'draft');
  assert.ok(ok(await manager.view('dashboard')).notifications.some(item => item.text.includes('rút lại') && item.text.includes('NCC báo đổi giá')));
  // Quản lý vẫn đang mở hộp thoại với phiên bản cũ.
  fails(await manager.act('po.approve', { id: order.id, version: order.version, decision: 'approved' }), 409, /trạng thái hiện tại: Nháp.*tải lại/);
  const resent = ok(await submitAsSuggested(buyer, draft));
  assert.equal(resent.id, order.id, 'Gửi lại trên cùng đơn');
  ok(await manager.act('po.approve', { id: order.id, version: resent.version, decision: 'approved' }));
  fails(await buyer.act('proposals.withdraw', { id: draft.id, reason: 'Muộn' }), 409, /Trạng thái hiện tại/);
});

test('Phê duyệt: NCC ngừng hoạt động và vượt hạn mức báo hai lý do riêng (2.3.2.12 bước 5, bước 8)', async t => {
  const { buyer, manager } = await fresh(t);
  const vinamilk = ok(await buyer.view('suppliers')).rows.find(row => row.id === 'NCC_VNM');
  ok(await buyer.act('suppliers.save', { ...vinamilk, status: 'inactive' }));
  fails(await manager.act('po.approve', { id: 'PO-001', version: 1, decision: 'approved' }), 400, /ngừng hoạt động.*Trả lại/);
  ok(await buyer.act('suppliers.save', { ...vinamilk, status: 'active', limit: vinamilk.debt + 1000 }));
  fails(await manager.act('po.approve', { id: 'PO-001', version: 1, decision: 'approved' }), 400, /vượt hạn mức.*Giảm số lượng, trả lại hoặc từ chối/);
});

test('NCC không đủ hàng: NV mua hàng đóng phần chưa giao, báo Quản lý; phần đóng không còn là hàng đang về, không nhập thêm được (QT-10 dòng thay thế bước 5)', async t => {
  const { srv, buyer, manager } = await fresh(t);
  ok(await buyer.act('proposals.generate', {}));
  const draft = await draftOf(buyer, 'NCC_VNM');
  const order = ok(await submitAsSuggested(buyer, draft));
  const approved = ok(await manager.act('po.approve', { id: order.id, version: order.version, decision: 'approved' }));
  const sent = ok(await buyer.act('po.send', { id: order.id, reference: 'Email' }));
  ok(await receive(srv, sent, 'SP009', 24, 'GH-THIEU1'), 'Nhập một phần');
  let po = ok(await buyer.view('po')).rows.find(row => row.id === order.id);
  assert.equal(po.status, 'partial');
  assert.equal(ok(await buyer.view('proposals')).predictions.find(row => row.product === 'SP009').incoming, 30);

  fails(await manager.act('po.close', { id: order.id, reason: 'x' }), 403, undefined);
  fails(await buyer.act('po.close', { id: order.id }), 400, /Phản hồi của nhà cung cấp/);
  fails(await buyer.act('po.close', { id: order.id, version: approved.version, reason: 'x' }), 409);
  const closed = ok(await buyer.act('po.close', { id: order.id, version: po.version, reason: 'Vinamilk chỉ giao được 24 hộp đợt này' }));
  assert.equal(closed.status, 'closed');
  assert.deepEqual(closed.closedLines, [{ product: 'SP009', quantity: 30 }]);
  assert.equal(closed.lines[0].received, 24, 'Hàng đã nhập giữ nguyên');
  assert.equal(ok(await buyer.view('proposals')).predictions.find(row => row.product === 'SP009').incoming, 0, 'Phần đóng không còn tính là hàng đang về');
  assert.ok(ok(await manager.view('dashboard')).notifications.some(item => item.text.includes('đã đóng phần chưa giao') && item.text.includes('SP009: 30')));
  fails(await receive(srv, closed, 'SP009', 6, 'GH-THIEU2'), 409, /trạng thái "Đã đóng"/);
  fails(await buyer.act('po.close', { id: order.id, reason: 'Lần hai' }), 409);
  po = ok(await buyer.view('po')).rows.find(row => row.id === order.id);
  assert.equal(po.closeReason, 'Vinamilk chỉ giao được 24 hộp đợt này');
});
