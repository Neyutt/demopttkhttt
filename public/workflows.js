function supplierForm(row) {
  const categories = vm.data.categories || [];
  const chosen = new Set(row?.categories || []);
  ask(row ? 'Cập nhật nhà cung cấp' : 'Thêm nhà cung cấp',
    info('Chỉ các nhóm hàng được tích mới được gán cho sản phẩm của nhà cung cấp này. Không thể bỏ nhóm hàng đang có sản phẩm sử dụng.') +
    fields(
      field('Tên nhà cung cấp', 'name', { value: row?.name, full: true }),
      field('Điện thoại', 'phone', { value: row?.phone, required: false }),
      field('Email', 'email', { type: 'email', value: row?.email, required: false }),
      field('Thông tin tài khoản ngân hàng', 'bank', { value: row?.bank, required: false, full: true }),
      number('Thời gian giao (ngày)', 'lead', row?.lead || 1, 1, .001),
      number('Quy cách đóng gói', 'pack', row?.pack || 1, 0.001, .001),
      number('Số lượng đặt tối thiểu', 'moq', row?.moq || 1, 0.001, .001),
      number('Hạn mức công nợ', 'limit', row?.limit), stateField(row?.status),
      ...categories.map(category => field('Cung cấp: ' + category.name, 'cat_' + category.id, { type: 'checkbox', value: chosen.has(category.id) }))),
    'suppliers.save', values => ({ ...values, id: row?.id,
      categories: categories.filter(category => values['cat_' + category.id] === 'on').map(category => category.id) }));
}

screens.suppliers = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.rows, (row, i) => [
        nameCell(row.name, row.id), nameCell(row.phone || '—', row.email), vn(row.lead) + ' ngày',
        nameCell(currency(row.debt), 'Hạn mức ' + currency(row.limit)), pill(row.status), canBtn('suppliers.write', 'Sửa', 'edit', i)
      ], { filter: ['active', 'inactive'] });
  },
  handlers: { create: () => supplierForm(), edit: i => supplierForm(vm.data.rows[i]) }
};

screens.proposals = {
  render(data, view) {
    const critical = data.predictions.filter(row => row.belowRop);
    return standardHead(view) + metrics(
      metric('SKU chạm ngưỡng', vn(critical.length), 'Tồn khả dụng và lượng đang về', 'alert', 'amber'),
      metric('SKU được theo dõi', vn(data.predictions.length), 'Có nhà cung cấp hoạt động', 'boxes'),
      metric('Đề xuất cần rà soát', vn(data.rows.filter(row => row.status === 'draft').length), 'Bản nháp chưa trình duyệt', 'file', 'blue')
    ) +
      gridTable(view, data.rows, (row, i) =>
        [code(row.id), nameCell(lookup(data.suppliers, row.supplier), row.status === 'draft' && row.returnNote ? 'Bị trả lại: ' + row.returnNote : ''), dateCell(row.date), moneyCell(row.total), pill(row.status),
          rowLinks(rowButton('Chi tiết', 'detail', i),
            row.status === 'draft' && canBtn('proposals.write', 'Rà soát & trình', 'submit', i),
            row.status === 'draft' && canBtn('proposals.write', 'Hủy phiếu', 'cancel', i),
            row.status === 'pending' && canBtn('proposals.write', 'Rút lại', 'withdraw', i))],
        { filter: ['draft', 'pending', 'approved', 'rejected', 'cancelled'], search: row => [row.id, lookup(data.suppliers, row.supplier)].join(' ') }) +
      (data.missing?.length ? block('Thiếu dữ liệu', 'Các SKU chưa được tính ROP. Cập nhật hồ sơ nhà cung cấp hoặc sản phẩm.', table(
        ['SKU', 'Lý do'], data.missing.map(row => [nameCell(lookup(data.products, row.product), row.product), esc(row.reason)]))) : '') +
      block('Bảng tính điểm đặt lại', 'ROP = Lead time × Run-rate + Tồn an toàn · Tồn mục tiêu = ROP + chu kỳ đặt × Run-rate · Chỉ SKU "Dưới ROP" mới được đề xuất', table(
        ['SKU', 'Tồn khả dụng', 'Đang về', 'Run-rate/ngày', 'Lead time', 'Tồn an toàn', 'ROP', 'Tình trạng', 'Tồn mục tiêu', 'Quy cách / tối thiểu', 'Gợi ý đặt'],
        data.predictions.map(row => [nameCell(lookup(data.products, row.product), row.product), vn(row.stock), vn(row.incoming),
          vn(row.rate) + (row.estimated ? ' · Ước lượng' : ''), vn(row.lead) + ' ngày', vn(row.safety), vn(row.rop),
          row.belowRop ? pill('near', 'Dưới ROP') : pill('done', 'Đủ tồn'), vn(row.target),
          vn(row.pack) + ' / ' + vn(row.moq),
          row.pendingOrder ? pill('pending', 'Đã có ' + row.pendingOrder + ' chờ duyệt')
            : row.draftRef ? pill('open', 'Đang trong phiếu nháp ' + row.draftRef)
              : row.suggested ? pill('pending', vn(row.suggested)) : '0'])));
  },
  handlers: {
    generate: () => ask('Tính đề xuất Smart ROP', info('Tính lại ROP và tạo phiếu theo từng nhà cung cấp đủ điều kiện. Chọn nhà cung cấp thì chỉ hiện nhóm hàng nhà cung cấp đó cung cấp.') +
      fields(drop('Nhà cung cấp', 'supplier', optionsOf(vm.data.suppliers, 'Tất cả nhà cung cấp'), '', false),
        drop('Nhóm hàng', 'category', categoryChoices(''), '', false)),
      'proposals.generate', values => ({ supplier: values.supplier, category: values.category }), {
        label: 'Tính và tạo phiếu', onResult: showRopReport,
        onOpen: dialog => {
          const supplier = dialog.querySelector('select[name=supplier]');
          const category = dialog.querySelector('select[name=category]');
          supplier.onchange = () => {
            category.innerHTML = categoryChoices(supplier.value).map(([key, text]) => option(key, text, key === '')).join('');
          };
        } }),
    manual: () => manualForm(),
    detail(i) {
      const row = vm.data.rows[i];
      docDialog('Đề xuất ' + row.id, (row.returnNote ? info('Quản lý yêu cầu chỉnh sửa: ' + row.returnNote, 'warning') : '') +
        basisTable(row.lines) + poLines(row) + detailPairs([['Nhà cung cấp', lookup(vm.data.suppliers, row.supplier)],
        ['Tiền hàng', currency(row.subtotal ?? row.total)], ['VAT', row.vatPercent !== undefined ? vn(row.vatPercent) + '% · ' + currency(row.vat) : '—'],
        ['Phí vận chuyển', currency(row.shipping ?? 0)], ['Tổng thanh toán', currency(row.total)], ['Trạng thái', statusNames[row.status]],
        ...(row.cancelReason ? [['Lý do hủy', row.cancelReason]] : [])]) +
        (row.removedLines?.length ? info('Dòng đã bỏ: ' + row.removedLines.map(item => item.product + ' (' + item.reason + ')').join('; ')) : ''));
    },
    submit(i) {
      const row = vm.data.rows[i];
      const vatDefault = row.vatPercent ?? vm.data.defaultVatPercent;
      ask('Rà soát & trình ' + row.id, (row.returnNote ? info('Quản lý yêu cầu chỉnh sửa: ' + row.returnNote, 'warning') : '') +
        info('Nhập 0 để bỏ dòng khỏi phiếu. Mọi thay đổi so với gợi ý đều bắt buộc có lý do.') +
        fields(number('Thuế VAT (%)', 'vatPercent', vatDefault, 0, .01), number('Phí vận chuyển', 'shipping', row.shipping ?? 0, 0)) +
        qtyLines(row.lines, { caption: line => lookup(vm.data.products, line.product) + ' · Nguồn: ' + sourceOf(line) + ' · Tồn KD ' + vn(line.stock ?? 0) +
          ' · Run-rate ' + vn(line.rate ?? 0) + (line.estimated ? ' (ước lượng)' : '') + ' · Lead ' + vn(line.lead ?? 0) + ' ngày' +
          ' · ROP ' + vn(line.rop) + ' · Gợi ý ' + vn(line.suggested) + ' · Quy cách ' + vn(line.pack || 1) + ' · Tối thiểu ' + vn(line.moq || 1),
        current: line => line.quantity }),
      'proposals.submit', values => ({ id: row.id, vatPercent: values.vatPercent, shipping: values.shipping, ...readQty(values, row.lines) }),
      { label: 'Trình phê duyệt', size: 'wide-dialog', message: 'Đã gửi duyệt. Quản lý siêu thị đã được thông báo.' });
    },
    cancel(i) {
      const row = vm.data.rows[i];
      confirmAction('Hủy phiếu ' + row.id, 'Phiếu chuyển sang "Đã hủy" và không thể trình duyệt nữa. Các SKU trong phiếu sẽ được Smart ROP xét lại ở lần tính sau.',
        'proposals.cancel', { id: row.id }, { reason: 'Lý do hủy phiếu', label: 'Hủy phiếu' });
    },
    withdraw(i) {
      const row = vm.data.rows[i];
      confirmAction('Rút lại ' + row.id, 'Đơn đang chờ duyệt sẽ về trạng thái Nháp để chỉnh sửa và gửi duyệt lại. Quản lý siêu thị được thông báo.',
        'proposals.withdraw', { id: row.id }, { reason: 'Lý do rút lại', label: 'Rút lại đơn' });
    }
  }
};

// Nhóm hàng hiển thị theo nhà cung cấp đã chọn: chỉ các nhóm NCC đó được khai báo cung cấp.
// Chưa chọn NCC thì hiện hợp của các NCC đang hoạt động.
function categoryChoices(supplierId) {
  const suppliers = vm.data.suppliers || [];
  const allowed = supplierId
    ? (suppliers.find(row => row.id === supplierId)?.categories || [])
    : [...new Set(suppliers.filter(row => row.status === 'active').flatMap(row => row.categories || []))];
  return optionsOf((vm.data.categories || []).filter(category => allowed.includes(category.id)), 'Tất cả nhóm hàng');
}

// Kết quả tính Smart ROP: SKU đưa vào phiếu nháp và SKU không đủ điều kiện kèm lý do (đặc tả: rõ ràng buộc của luồng).
function showRopReport(result) {
  const created = result.created || [];
  const skipped = result.skipped || [];
  const merged = [...new Set(created.filter(row => row.merged).map(row => row.proposal))];
  docDialog('Kết quả tính đề xuất', info(created.length ? 'Đã tạo hoặc cập nhật ' + result.count + ' phiếu nháp, gồm ' + created.length + ' dòng hàng.' +
    ' Phiếu ở trạng thái Nháp, chưa gửi đi: mở "Rà soát & trình" để gửi Quản lý duyệt.'
    : (result.message || 'Chưa có SKU mới đủ điều kiện tạo đề xuất.'), created.length ? '' : 'warning') +
    (merged.length ? info('Dòng hàng được gộp vào phiếu nháp có sẵn của cùng nhà cung cấp: ' + merged.join(', ') + '. Không tạo phiếu mới.') : '') +
    block('Đề xuất mới', 'Các SKU đủ điều kiện, đã đưa vào phiếu nháp', table(['SKU', 'Nhà cung cấp', 'Số lượng', 'Phiếu'], created.map(row => [
      nameCell(lookup(vm.data.products, row.product), row.product), lookup(vm.data.suppliers, row.supplier), vn(row.quantity),
      code(row.proposal) + (row.merged ? ' · gộp vào phiếu có sẵn' : ' · phiếu mới')]))) +
    block('Không đủ điều kiện', 'Các SKU không đưa vào đề xuất và lý do', table(['SKU', 'Nhà cung cấp', 'Lý do'], skipped.map(row => [
      nameCell(lookup(vm.data.products, row.product), row.product), row.supplier ? lookup(vm.data.suppliers, row.supplier) : '—', esc(row.reason)]))));
}

// Lập đề xuất thủ công: nhập số lượng theo SKU; hệ thống tách theo nhà cung cấp và kiểm tra cùng quy tắc như Smart ROP.
function manualForm() {
  const items = vm.data.manualItems || [];
  ask('Lập đề xuất thủ công', info('Nhập số lượng cho từng sản phẩm cần đặt, 0 là bỏ qua. Hệ thống tách phiếu theo nhà cung cấp và kiểm tra quy cách, số lượng tối thiểu, nhóm hàng và phiếu đang mở.') +
    textArea('Lý do lập đề xuất thủ công', 'reason') +
    qtyLines(items, { caption: item => lookup(vm.data.products, item.id) + ' · ' + lookup(vm.data.suppliers, item.supplier) +
      ' · Quy cách ' + vn(item.pack) + ' · Tối thiểu ' + vn(item.moq) + (item.pending ? ' · Đang có ' + item.pending : ''),
      current: () => 0, reason: false, label: 'Số lượng' }),
  'proposals.manual', values => ({ reason: values.reason, lines: items.map((item, index) => ({ product: item.id, quantity: values['quantity' + index] })) }),
  { label: 'Lập đề xuất', size: 'wide-dialog', onResult: showRopReport });
}

function poLines(row) {
  return table(['Sản phẩm', 'Số lượng', 'Đơn giá', 'Thành tiền', 'Đã nhận', 'Giải trình'], row.lines.map(line =>
    [nameCell(lookup(vm.data.products, line.product), line.product), vn(line.quantity), currency(line.cost),
      currency(line.quantity * line.cost), vn(line.received) + (line.closed ? ' · đóng ' + vn(line.closed) : ''), esc(line.approvalNote || line.reason || '—')]));
}

const poRef = row => row.poNo || row.proposal || row.id;
const supplierInfo = row => vm.data.suppliers?.find(item => item.id === row.supplier);

// Nguồn của dòng hàng (truy vết theo hậu điều kiện 2.3.2.11): "Smart ROP" hoặc "Lập thủ công: <lý do>". Dòng cũ không có thì "—".
const sourceOf = line => line.origin || '—';

// Căn cứ tính toán đã lưu trên từng dòng: nguồn, tồn khả dụng, đang về, Run-rate, Lead time, ROP, tồn mục tiêu, gợi ý.
function basisTable(lines) {
  return table(['SKU', 'Nguồn', 'Tồn khả dụng', 'Đang về', 'Run-rate/ngày', 'Lead time', 'ROP', 'Tồn mục tiêu', 'Gợi ý', 'Số lượng'],
    lines.map(line => [nameCell(lookup(vm.data.products, line.product), line.product), esc(sourceOf(line)), vn(line.stock ?? 0), vn(line.incoming ?? 0),
      vn(line.rate ?? 0) + (line.estimated ? ' · Ước lượng' : ''), line.lead ? vn(line.lead) + ' ngày' : '—', vn(line.rop ?? 0),
      vn(line.target ?? 0), vn(line.suggested ?? 0), vn(line.quantity)]));
}

screens.po = {
  render(data, view) {
    // Đặc tả 2.3.2.12 (dòng phụ bước 2): không có đơn chờ duyệt thì báo rõ cho người duyệt.
    const nothingPending = can('po.approve') && !data.rows.some(row => row.status === 'pending');
    return standardHead(view) + (nothingPending ? info('Không có đơn đặt hàng chờ duyệt.') : '') +
      gridTable(view, data.rows,
        (row, i) => [code(poRef(row)), nameCell(lookup(data.suppliers, row.supplier)), dateCell(row.date), esc(row.by || '—'), vn(row.lines.length), moneyCell(row.total), pill(row.status),
          rowLinks(rowButton('Xem PO', 'detail', i), row.status === 'pending' && canBtn('po.approve', 'Xét duyệt', 'approve', i),
            row.status === 'approved' && canBtn('po.send', 'Ghi nhận gửi', 'send', i),
            ['approved', 'sent', 'partial'].includes(row.status) && canBtn('po.send', 'NCC không đủ hàng', 'close', i))],
        { filter: ['pending', 'draft', 'approved', 'sent', 'partial', 'done', 'closed', 'rejected', 'cancelled'],
          search: row => [row.id, row.poNo, lookup(data.suppliers, row.supplier), row.proposal].join(' ') });
  },
  handlers: {
    detail(i) {
      const row = vm.data.rows[i];
      const removed = row.removedLines?.length ? info('Dòng đã bỏ khi rà soát / duyệt: ' + row.removedLines.map(item => item.product + ' (' + item.reason + ')').join('; '), 'warning') : '';
      const closed = row.status === 'closed' ? info('Đã đóng phần chưa giao: ' + (row.closedLines || []).map(item => lookup(vm.data.products, item.product) + ' ' + vn(item.quantity)).join(', ') +
        '. Phản hồi NCC: ' + row.closeReason, 'warning') : '';
      docDialog('Đơn đặt hàng ' + poRef(row), removed + closed + basisTable(row.lines) + detailPairs([['Số PO', row.poNo || 'Chưa cấp (chờ duyệt)'],
        ['Phiếu đề xuất', row.proposal || '—'], ['Nhà cung cấp', lookup(vm.data.suppliers, row.supplier)], ['Lead time', supplierInfo(row) ? vn(supplierInfo(row).lead) + ' ngày' : '—'],
        ['Hạn mức công nợ', currency(vm.data.limits.find(item => item.id === row.supplier)?.limit)], ['Công nợ hiện tại', currency(vm.data.limits.find(item => item.id === row.supplier)?.debt)], ['Ngày lập', dateFmt(row.date)],
        ['Dự kiến giao', dateFmt(row.due)], ['Trạng thái', statusNames[row.status]], ['Tiền hàng', currency(row.subtotal ?? row.total)],
        ['VAT', row.vatPercent !== undefined ? vn(row.vatPercent) + '% · ' + currency(row.vat) : '—'], ['Phí vận chuyển', currency(row.shipping ?? 0)],
        ['Tổng thanh toán', currency(row.total)], ['Thanh toán', row.paymentTerms || '—'], ['Giao hàng tại', row.deliveryPlace || '—'],
        ['Người lập', row.by], ['Người duyệt', row.reviewer], ['Ghi chú', row.note || '—'], ['Chứng từ gửi', row.dispatch || '—']]) + poLines(row));
    },
    approve(i) {
      const row = vm.data.rows[i];
      const balance = vm.data.limits.find(item => item.id === row.supplier);
      const supplier = vm.data.suppliers?.find(item => item.id === row.supplier);
      const debtAfter = (balance?.debt ?? 0) + row.total;
      const within = debtAfter <= (balance?.limit ?? 0);
      ask('Xét duyệt ' + poRef(row), detailPairs([['Lead time', supplier ? vn(supplier.lead) + ' ngày' : '—'], ['Công nợ hiện tại', currency(balance?.debt)],
          ['Hạn mức', currency(balance?.limit)], ['Tổng tiền', currency(row.total)]]) +
        info(within ? 'Công nợ hiện tại cộng tổng tiền đơn nằm trong hạn mức.' : 'Công nợ hiện tại cộng tổng tiền đơn vượt hạn mức. Giảm số lượng, trả lại hoặc từ chối đơn.', within ? undefined : 'warning') +
        info('Nhập số lượng 0 để xóa dòng hàng. Mọi thay đổi số lượng hoặc xóa dòng đều bắt buộc nhập lý do.') +
        fields(drop('Quyết định', 'decision', [['approved', 'Phê duyệt'], ['returned', 'Trả lại để chỉnh sửa'], ['rejected', 'Từ chối']]),
          textArea('Lý do / yêu cầu chỉnh sửa (bắt buộc khi trả lại hoặc từ chối)', 'reason', '', false)) +
        qtyLines(row.lines, { caption: line => lookup(vm.data.products, line.product) + ' · Nguồn: ' + sourceOf(line) + ' · Tồn KD ' + vn(line.stock ?? 0) +
          ' · Run-rate ' + vn(line.rate ?? 0) + ' · ROP ' + vn(line.rop ?? 0) + ' · Lý do ' + (line.reason || '—'),
          label: 'Số lượng duyệt', current: line => line.quantity }),
      'po.approve', values => ({ id: row.id, version: row.version || 1, ...values, ...readQty(values, row.lines) }), { size: 'wide-dialog' });
    },
    send(i) {
      const row = vm.data.rows[i];
      ask('Ghi nhận gửi ' + poRef(row), info('Mở chi tiết PO để in hoặc lưu PDF gửi nhà cung cấp. Nhập thông tin bàn giao sau khi gửi.') +
        fields(field('Kênh gửi hoặc mã xác nhận', 'reference', { placeholder: 'Ví dụ: Email đơn đặt hàng' })),
      'po.send', values => ({ id: row.id, ...values }), { label: 'Đánh dấu đã gửi' });
    },
    // QT-10 dòng thay thế bước 5: NCC báo không đủ hàng → ghi nhận phản hồi, đóng phần chưa giao, báo lại Quản lý.
    close(i) {
      const row = vm.data.rows[i];
      const left = row.lines.filter(line => line.quantity - line.received > 0);
      ask('NCC không đủ hàng · ' + poRef(row), info('Phần chưa giao của đơn sẽ được đóng và không còn tính vào hàng đang về. Hàng đã nhập giữ nguyên. ' +
        'Quản lý siêu thị được thông báo; Smart ROP sẽ đề xuất lại nếu mặt hàng vẫn dưới ROP.', 'warning') +
        table(['Sản phẩm', 'Đặt', 'Đã nhận', 'Sẽ đóng'], left.map(line => [nameCell(lookup(vm.data.products, line.product), line.product),
          vn(line.quantity), vn(line.received), vn(line.quantity - line.received)])) +
        fields(textArea('Phản hồi của nhà cung cấp / lý do đóng đơn', 'reason')),
      'po.close', values => ({ id: row.id, version: row.version || 1, reason: values.reason }),
      { label: 'Đóng phần chưa giao', message: 'Đã đóng phần chưa giao và báo Quản lý siêu thị.' });
    }
  }
};

function markdownForm(row) {
  const data = vm.data;
  const body = fields(field('Tên quy tắc', 'name', { value: row?.name, full: true }),
    drop('Danh mục áp dụng', 'category', optionsOf(data.categories.filter(item => item.status === 'active' || item.id === row?.category), 'Không chọn danh mục'), row?.category, false),
    drop('SKU áp dụng', 'product', productOptions(data.products, 'Không chọn SKU'), row?.product, false),
    number('Giá sàn / ĐVT cơ sở', 'floor', row?.floor),
    dateField('Ngày bắt đầu', 'start', row?.start), dateField('Ngày kết thúc', 'end', row?.end || localDay(30)), stateField(row?.status),
    ...(row ? [field('Lý do ngừng áp dụng', 'reason', { value: row.reason, required: false })] : []),
    field('Thay thế quy tắc trùng phạm vi trong cùng kỳ', 'replace', { type: 'checkbox', full: true })) +
    info('Chọn danh mục hoặc một SKU. Các bậc ngày cần nối tiếp và tăng mức giảm khi hạn sử dụng đến gần.') +
    repeatBox('Các bậc giảm', 'Thêm bậc') + renderTemplate('markdown-preview');
  const draft = (values, form) => ({ ...values, id: row?.id, priority: 'markdown', replace: values.replace === 'on',
    bands: readRepeat(form, values, ['from', 'to', 'rate']) });
  modal(row ? 'Sửa quy tắc giảm giá' : 'Tạo quy tắc giảm giá', body, {
    size: 'wide-dialog', footer: renderTemplate('markdown-preview-button') + submitLabel('Lưu quy tắc'),
    onSubmit: (values, form) => saved('markdown.save', draft(values, form)),
    onOpen(node) {
      const form = node.querySelector('form');
      const target = node.querySelector('#markdown-preview');
      setupRepeat(node, row?.bands, (band, index) => [
        number('Từ ngày còn lại', 'from' + index, band.from ?? 1, 1), number('Đến ngày còn lại', 'to' + index, band.to ?? 1, 1),
        number('Giảm (%)', 'rate' + index, band.rate ?? 10, .01, .01)
      ]);
      node.querySelector('#preview-price').onclick = async () => {
        if (!form.reportValidity()) return;
        try {
          const rows = await action('markdown.preview', draft(Object.fromEntries(new FormData(form)), form));
          target.innerHTML = renderTemplate('markdown-preview-heading') + table(['Lô', 'Sản phẩm', 'Còn lại', 'Giá niêm yết', 'Giá dự kiến'],
            rows.map(item => [code(item.id), esc(item.name), vn(item.remaining) + ' ngày', currency(item.original),
              nameCell(currency(item.price), item.atFloor ? 'Áp giá sàn' : item.rate ? 'Giảm ' + vn(item.rate) + '%' : 'Chưa đến bậc giảm')]));
        } catch (error) { target.innerHTML = info(error.message, 'warning'); }
      };
    }
  });
}

screens.markdown = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.rows, (row, i) => [
        nameCell(row.name, row.id + ' · v' + row.version), esc(row.product ? lookup(data.products, row.product) : lookup(data.categories, row.category)),
        moneyCell(row.floor), row.bands.map(band => pill('near', band.from + '–' + band.to + ' ngày · ' + vn(band.rate) + '%')).join(' '),
        nameCell(dateFmt(row.start), 'đến ' + dateFmt(row.end)), campaignPill(row), canBtn('markdown.write', 'Sửa', 'edit', i)
      ], { filter: ['active', 'inactive'] });
  },
  handlers: { create: () => markdownForm(), edit: i => markdownForm(vm.data.rows[i]) }
};

const promoTypes = { percent: 'Giảm theo %', fixed: 'Chiết khấu hóa đơn', gift: 'Tặng sản phẩm' };
const campaignPill = row => row.status !== 'active' ? pill(row.status) : dueDays(row.start) > 0 ? pill('pending', 'Chờ hiệu lực') :
  dueDays(row.end) < 0 ? pill('expired', 'Hết hiệu lực') : pill('active', 'Đang hiệu lực');
function promotionForm(row) {
  const data = vm.data;
  ask(row ? 'Sửa khuyến mãi' : 'Tạo khuyến mãi', fields(
    field('Tên chương trình', 'name', { value: row?.name, full: true }), drop('Loại ưu đãi', 'type', Object.entries(promoTypes), row?.type),
    number('Mức giảm (% hoặc đồng)', 'value', row?.value, 0, .01),
    drop('Danh mục', 'category', optionsOf(data.categories.filter(item => item.status === 'active' || item.id === row?.category), 'Tất cả danh mục'), row?.category, false),
    drop('Hạng hội viên', 'tier', optionsOf(data.tiers, 'Tất cả khách hàng'), row?.tier, false),
    field('SKU áp dụng (cách nhau bằng dấu phẩy)', 'sku', { value: row?.sku?.join(', '), required: false, placeholder: 'SP001, SP002' }),
    field('SKU loại trừ', 'excluded', { value: row?.excluded?.join(', '), required: false }),
    number('Đơn từ (₫)', 'min', row?.min),
    number('Trần ngân sách (₫)', 'budget', row?.budget || 1000000, 1),
    number('Cảnh báo khi đã dùng (%)', 'warningAt', row?.warningAt || 80, 1, .01),
    number('Thứ tự ưu tiên khi ưu đãi bằng nhau', 'priority', row?.priority || 1, 1),
    drop('SKU làm quà', 'gift', productOptions(data.products, 'Không chọn quà'), row?.gift, false),
    number('Số quà tối đa', 'giftCap', row?.giftCap), dateField('Bắt đầu', 'start', row?.start),
    dateField('Kết thúc', 'end', row?.end || localDay(30)), stateField(row?.status === 'exhausted' ? 'inactive' : row?.status),
    ...(row?.status === 'exhausted' ? [textArea('Lý do nâng trần và tái kích hoạt', 'changeNote', '', false)] : [])),
  'promotions.save', values => ({ ...values, id: row?.id }), { size: 'wide-dialog' });
}

screens.promotions = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.rows, (row, i) => [
        nameCell(row.name, row.id + (row.min ? ' · Đơn từ ' + currency(row.min) : '')), nameCell(promoTypes[row.type],
          row.type === 'percent' ? vn(row.value) + '%' : row.type === 'fixed' ? currency(row.value) : lookup(data.products, row.gift) + ' · ' + row.gifted + '/' + row.giftCap),
        renderTemplate('promotion-budget', {
          amount: nameCell(currency(row.used), 'Trần ' + currency(row.budget)),
          barClass: row.used / row.budget * 100 >= (row.warningAt || 80) ? 'warning-bar' : '',
          width: Math.min(100, row.used / row.budget * 100)
        }),
        nameCell(dateFmt(row.start), 'đến ' + dateFmt(row.end)), campaignPill(row), canBtn('promotions.write', 'Sửa', 'edit', i)
      ], { filter: ['active', 'inactive', 'exhausted'] });
  },
  handlers: { create: () => promotionForm(), edit: i => promotionForm(vm.data.rows[i]) }
};

function crossForm(row) {
  ask(row ? 'Chỉnh quy tắc bán chéo' : 'Thêm quy tắc bán chéo', fields(
    drop('Khi giỏ hàng có', 'anchor', productOptions(vm.data.products), row?.anchor),
    drop('Sản phẩm gợi ý', 'product', productOptions(vm.data.products), row?.product),
    number('Giá bán kèm', 'price', row?.price, 1), number('Thứ tự ưu tiên', 'priority', row?.priority || 1, 1), stateField(row?.status)),
  'crossSell.save', values => ({ ...values, id: row?.id }));
}
screens.crossSell = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.rows, (row, i) =>
        [code(row.id), nameCell(lookup(data.products, row.anchor)), nameCell(lookup(data.products, row.product)),
          moneyCell(row.price), vn(row.priority), pill(row.status), canBtn('crossSell.write', 'Sửa', 'edit', i)]);
  },
  handlers: { create: () => crossForm(), edit: i => crossForm(vm.data.rows[i]) }
};

function memberForm(row) {
  ask(row ? 'Cập nhật hội viên' : 'Đăng ký hội viên', fields(field('Họ tên', 'name', { value: row?.name, full: true }),
    field('Số điện thoại', 'phone', { value: row?.phone, type: 'tel' }), stateField(row?.status)),
  'members.save', values => ({ ...values, id: row?.id }));
}

screens.members = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.rows, (row, i) =>
        [nameCell(row.name, row.id), esc(row.phone), pill('active', lookup(data.tiers, row.tier)), vn(row.points), moneyCell(row.spending),
          pill(row.status), rowButton('Lịch sử', 'history', i) + canBtn('members.write', 'Sửa', 'edit', i)]) +
      block('Cấu hình hạng thẻ', 'Tự động xếp hạng theo chi tiêu tích lũy', table(['Hạng', 'Từ mức chi tiêu', 'Tỷ lệ tích', 'Giá trị / điểm', ''],
        data.tiers.map((row, i) => [nameCell(row.name), moneyCell(row.threshold), vn(row.rate) + '%', moneyCell(row.value), canBtn('members.write', 'Sửa', 'tier', i)]))) +
      block('E-Voucher', 'Mỗi mã sử dụng một lần', table(['Mã', 'Hội viên', 'Giá trị', 'Đơn tối thiểu', 'Hạn dùng', 'Trạng thái', ''],
        data.vouchers.map((row, i) => [code(row.id), esc(lookup(data.rows, row.member)), moneyCell(row.value), currency(row.min), dateCell(row.expiry),
          pill(row.status === 'active' && dueDays(row.expiry) < 0 ? 'expired' : row.status),
          row.status === 'active' ? rowLinks(canBtn('members.write', 'Sửa', 'voucher-edit', i), canBtn('members.write', 'Hủy', 'voucher-cancel', i)) : ''])));
  },
  handlers: {
    create: () => memberForm(), edit: i => memberForm(vm.data.rows[i]),
    history(i) {
      const row = vm.data.rows[i];
      modal('Lịch sử · ' + row.name, detailPairs([['Mã hội viên', row.id], ['Hạng thẻ', lookup(vm.data.tiers, row.tier)], ['Điểm', vn(row.points)]]) +
        table(['Hóa đơn', 'Ngày mua', 'Tổng thanh toán'], vm.data.history.filter(item => item.member === row.id).map(item =>
          [code(item.id), dateCell(item.date), moneyCell(item.total)])), { size: 'wide-dialog' });
    },
    tier(i) {
      const row = vm.data.tiers[i];
      ask('Cập nhật hạng thẻ', fields(field('Tên hạng', 'name', { value: row.name }), number('Ngưỡng chi tiêu', 'threshold', row.threshold),
        number('Tỷ lệ tích (%)', 'rate', row.rate, 0, .01), number('Giá trị một điểm', 'value', row.value, 1)),
      'members.tier', values => ({ id: row.id, ...values }));
    },
    voucher() {
      ask('Đổi điểm lấy E-Voucher', fields(drop('Hội viên', 'member',
        optionsOf(vm.data.rows.filter(row => row.status === 'active'), 'Chọn hội viên', row => row.name + ' · ' + vn(row.points) + ' điểm')),
      number('Điểm cần đổi', 'points', 1, 1), number('Đơn tối thiểu', 'min'), dateField('Hạn dùng', 'expiry', localDay(30))),
      'members.voucher', values => values, { label: 'Phát hành voucher' });
    },
    'voucher-edit'(i) {
      const row = vm.data.vouchers[i];
      ask('Sửa E-Voucher ' + row.id, fields(number('Đơn tối thiểu', 'min', row.min), dateField('Hạn dùng', 'expiry', row.expiry)),
        'members.voucherEdit', values => ({ id: row.id, ...values }));
    },
    'voucher-cancel'(i) {
      const row = vm.data.vouchers[i];
      confirmAction('Hủy E-Voucher ' + row.id, 'Voucher sẽ không thể sử dụng sau khi hủy.',
        'members.voucherCancel', { id: row.id }, { label: 'Xác nhận hủy' });
    }
  }
};

screens.complaints = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.rows, (row, i) => [
        code(row.id), nameCell(lookup(data.members, row.member), row.invoice), esc(row.type), esc(row.content), dateCell(row.date),
        pill(row.status), rowLinks(rowButton('Chi tiết', 'detail', i),
          ['processing', 'approved'].includes(row.status) && canBtn('complaints.write', 'Cập nhật', 'update', i),
          row.status === 'pending' && canBtn('complaints.approve', 'Đưa phương án', 'approve', i))
      ], { filter: ['processing', 'pending', 'approved', 'done'], search: row => [row.id, row.content, row.type, lookup(data.members, row.member)].join(' ') });
  },
  handlers: {
    create() {
      const data = vm.data;
      ask('Tiếp nhận khiếu nại', fields(drop('Hội viên', 'member', optionsOf(data.members, 'Chọn hội viên', row => row.name + ' · ' + row.phone)),
        drop('Loại khiếu nại', 'type', ['Giá cả', 'Chất lượng', 'Phục vụ', 'Khác'].map(name => [name, name])),
        drop('Hóa đơn liên quan', 'invoice', [['', 'Không có hóa đơn']], '', false),
        drop('Nhà cung cấp liên quan', 'supplier', optionsOf(data.suppliers, 'Không có nhà cung cấp'), '', false),
        textArea('Nội dung phản ánh', 'content')), 'complaints.create', values => values, { label: 'Lập phiếu', onOpen: node => {
        const member = node.querySelector('[name=member]');
        const invoice = node.querySelector('[name=invoice]');
        member.onchange = () => { invoice.innerHTML = optionsOf(data.invoices.filter(row => row.member === member.value), 'Không có hóa đơn')
          .map(([key, label]) => option(key, label)).join(''); };
      } });
    },
    detail(i) {
      const row = vm.data.rows[i];
      modal('Phiếu khiếu nại ' + row.id, detailPairs([['Hội viên', lookup(vm.data.members, row.member)], ['Nhà cung cấp', lookup(vm.data.suppliers, row.supplier)],
        ['Hóa đơn', row.invoice || '—'], ['Loại', row.type], ['Tiếp nhận', row.by], ['Trạng thái', statusNames[row.status]]]) +
        renderTemplate('complaint-detail', {
          content: row.content, solution: row.solution || 'Chưa có phương án',
          followup: row.followup ? renderTemplate('complaint-followup', { note: row.followup }) : ''
        }));
    },
    update(i) {
      const row = vm.data.rows[i];
      ask('Cập nhật ' + row.id, fields(drop('Kết quả', 'decision', row.status === 'processing' ?
        [['done', 'Đã giải quyết và thông báo'], ['pending', 'Chuyển quản lý']] : [['done', 'Đã giải quyết và thông báo']]),
      textArea('Ghi chú / kết quả thông báo', 'reason')), 'complaints.update', values => ({ id: row.id, ...values }));
    },
    approve(i) {
      ask('Phương án xử lý ' + vm.data.rows[i].id, fields(textArea('Giải pháp đã phê duyệt', 'solution')),
        'complaints.approve', values => ({ id: vm.data.rows[i].id, ...values }));
    },
    quality() {
      const rows = vm.data.rows.filter(row => row.type === 'Chất lượng' && row.status === 'done' && row.supplier)
        .sort((a, b) => a.supplier.localeCompare(b.supplier));
      if (!rows.length) return toast('Chưa có phản ánh chất lượng đã xử lý để tổng hợp.', 'error');
      csv('greenmart-phan-hoi-nha-cung-cap', ['Nhà cung cấp', 'Số phiếu cùng NCC', 'Phiếu', 'Ngày', 'Nội dung', 'Phương án'],
        rows.map(row => [lookup(vm.data.suppliers, row.supplier), rows.filter(item => item.supplier === row.supplier).length, row.id,
          dateFmt(row.date), row.content, row.solution]));
    }
  }
};

// ---- QT-11 · Theo dõi công nợ & Ủy nhiệm chi (use case 2.3.2.19, sơ đồ 2.22 / 3.33, giao diện 3.30 / 4.19, R9, Bảng 3.24) ----
function ageBand(date) {
  const days = -dueDays(date);
  if (days < 0) return 'Chưa đến hạn (còn ' + (-days) + ' ngày)';
  if (days === 0) return 'Đến hạn hôm nay';
  if (days <= 30) return 'Quá hạn ' + days + ' ngày (1–30)';
  if (days <= 60) return 'Quá hạn ' + days + ' ngày (31–60)';
  if (days <= 90) return 'Quá hạn ' + days + ' ngày (61–90)';
  return 'Quá hạn ' + days + ' ngày (> 90)';
}

// Đọc số tiền bằng chữ cho mẫu Ủy nhiệm chi (đọc theo nhóm ba chữ số: trăm, mươi, linh, mốt, lăm).
function moneyWords(value) {
  const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const triple = (n, full) => {
    const [h, t, u] = [Math.floor(n / 100), Math.floor(n / 10) % 10, n % 10];
    const words = [];
    if (full || h) words.push(digits[h] + ' trăm');
    if (t === 0) { if (u && (full || h)) words.push('linh'); }
    else words.push(t === 1 ? 'mười' : digits[t] + ' mươi');
    if (u) words.push(u === 1 && t > 1 ? 'mốt' : u === 5 && t > 0 ? 'lăm' : digits[u]);
    return words.join(' ');
  };
  let n = Math.round(Math.abs(Number(value) || 0));
  if (!n) return 'Không đồng';
  const groups = [];
  while (n) { groups.push(n % 1000); n = Math.floor(n / 1000); }
  const units = ['', ' nghìn', ' triệu', ' tỷ', ' nghìn tỷ', ' triệu tỷ'];
  const text = groups.map((group, index) => group ? triple(group, index < groups.length - 1) + units[index] : '').reverse().filter(Boolean).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1) + ' đồng';
}

// Ràng buộc của một phiếu nhập khi đưa vào lệnh chi, đúng thứ tự máy chủ kiểm tra (operations.js · finance.create).
function payableCheck(data, receipt, value, ignore) {
  const balance = receipt.total - receipt.paid;
  const holder = data.rows.find(row => row.status === 'pending' && row.id !== ignore && row.lines.some(line => line.receipt === receipt.id));
  if (holder) return { tone: 'bad', text: 'Hóa đơn đã tồn tại trong lệnh chi khác (' + holder.id + '), không thể chọn trùng' };
  const days = dueDays(receipt.due);
  if (days > 0) return { tone: 'bad', text: 'Chưa đến hạn thanh toán (còn ' + days + ' ngày)' };
  if (!(value >= 1)) return { tone: 'bad', text: 'Nhập số tiền thực chi ≥ 1 ₫' };
  if (value > balance) return { tone: 'bad', text: 'Vượt dư nợ còn lại ' + currency(balance) };
  if (value < balance) return { tone: 'info', text: 'Thanh toán một phần · còn nợ ' + currency(balance - value) };
  return { tone: 'ok', text: 'Tất toán phiếu' };
}

function uncForm(prefill = {}) {
  const data = vm.data;
  const previous = prefill.replaces ? data.rows.find(row => row.id === prefill.replaces) : null;
  const intro = previous ? info('Trình lại thay lệnh ' + previous.id + ' bị từ chối. Lý do của Quản lý: "' + (previous.noteReview || '—') +
    '". Điều chỉnh số tiền / phiếu nhập theo yêu cầu rồi trình lại; lệnh cũ giữ nguyên để đối chiếu.', 'warning') : '';
  const supplierChoices = previous ? optionsOf(data.suppliers.filter(row => row.id === previous.supplier))
    : optionsOf(data.suppliers, 'Chọn nhà cung cấp', row => row.name + ' · nợ ' + currency(row.debt));
  const content = intro + fields(drop('Nhà cung cấp thụ hưởng', 'supplier', supplierChoices, prefill.supplier || ''),
    textArea('Nội dung chuyển khoản', 'note', prefill.note || '')) + renderTemplate('payable-list') + '<p class="unc-caption">Đối chiếu công nợ & phê duyệt chi</p><div id="unc-summary" class="receipt-summary"></div>';
  ask(previous ? 'Trình lại ủy nhiệm chi thay ' + previous.id : 'Lập ủy nhiệm chi', content, 'finance.create', (values, form) => ({
    supplier: values.supplier, note: values.note, ...(previous ? { replaces: previous.id } : {}),
    lines: [...form.querySelectorAll('[data-pay-id]:checked')].map(node => ({ receipt: node.dataset.payId, value: values['pay-' + node.dataset.payId] }))
  }), { label: 'Trình phê duyệt lệnh chi', size: 'wide-dialog', message: 'Đã trình lệnh chi, chờ Quản lý duyệt.', onOpen: node => {
    const form = node.querySelector('form');
    const supplier = node.querySelector('[name=supplier]');
    const note = node.querySelector('[name=note]');
    const target = node.querySelector('#payable-list');
    let noteTouched = Boolean(prefill.note);
    note.addEventListener('input', () => { noteTouched = true; });
    const selectedIds = () => [...form.querySelectorAll('[data-pay-id]:checked')].map(box => box.dataset.payId);
    const refresh = () => {
      const selected = data.suppliers.find(row => row.id === supplier.value);
      let total = 0, errors = 0;
      for (const box of form.querySelectorAll('[data-pay-id]')) {
        const receipt = data.receipts.find(row => row.id === box.dataset.payId);
        const input = form.querySelector('[name="pay-' + receipt.id + '"]');
        input.disabled = !box.checked;
        const value = input.value === '' ? NaN : Number(input.value);
        const result = payableCheck(data, receipt, value);
        // Phiếu chưa chọn: vẫn báo trước lý do không chọn được (chưa đến hạn / đang ở lệnh chi khác).
        const blocked = payableCheck(data, receipt, receipt.total - receipt.paid);
        form.querySelector('[data-pay-check="' + receipt.id + '"]').innerHTML = box.checked ? chip(result.tone, result.text)
          : blocked.tone === 'bad' ? chip('warn', blocked.text) : chip('wait', 'Chưa chọn');
        if (box.checked) { total += Number.isFinite(value) ? value : 0; if (result.tone === 'bad') errors++; }
      }
      const picked = selectedIds();
      if (!selected) errors++;
      else if (!selected.bank) errors++;
      if (!picked.length) errors++;
      const debt = selected?.debt || 0;
      const overR9 = selected && total > debt;
      if (overR9) errors++;
      if (selected && !noteTouched) note.value = picked.length ? 'Thanh toán công nợ theo phiếu nhập ' + picked.join(', ') + ' - ' + selected.name : '';
      node.querySelector('#unc-summary').innerHTML = !selected ? '<div>' + chip('wait', 'Chọn nhà cung cấp để xem phiếu nhập còn dư nợ') + '</div>' :
        '<div><span>Hạn mức công nợ</span><strong>' + currency(selected.limit) + '</strong></div>' +
        '<div><span>Công nợ hiện tại</span><strong>' + currency(debt) + '</strong></div>' +
        '<div><span>Số tiền lập lệnh UNC (' + picked.length + ' phiếu)</span><strong>' + currency(total) + '</strong></div>' +
        '<div><span>Công nợ dự kiến sau chi</span><strong>' + currency(debt - total) + '</strong></div>' +
        '<div class="unc-state">' + (overR9 ? chip('bad', 'Vượt công nợ hiện tại (R9)') : errors ? chip('bad', 'Còn ' + errors + ' điểm cần xử lý') : chip('ok', 'Sẵn sàng trình phê duyệt lệnh chi')) + '</div>';
    };
    const render = () => {
      const selected = data.suppliers.find(row => row.id === supplier.value);
      if (!selected) { target.innerHTML = ''; refresh(); return; }
      const open = data.receipts.filter(row => row.supplier === selected.id && row.paid < row.total).sort((a, b) => a.due.localeCompare(b.due));
      const preset = new Map((prefill.lines || []).map(line => [line.receipt, line.value]));
      target.innerHTML = detailPairs([['Đơn vị thụ hưởng', selected.name], ['Số tài khoản thụ hưởng', selected.bank || '—'],
        ['Ngày lập lệnh', dateFmt(localDay())], ['Trạng thái UNC', 'Chờ duyệt (sau khi trình)']]) +
        (selected.bank ? '' : info(selected.name + ' chưa khai báo tài khoản ngân hàng thụ hưởng: cập nhật hồ sơ nhà cung cấp trước khi lập lệnh chi.', 'warning')) +
        (selected.debt > selected.limit ? info('Công nợ hiện tại vượt hạn mức ' + currency(selected.limit) + ': ưu tiên thanh toán các phiếu quá hạn.', 'warning') : '') +
        (open.length ? table(['Chọn', 'Phiếu nhập', 'Hạn thanh toán', 'Dư nợ còn lại', 'Số tiền thực chi', 'Kiểm tra'],
          open.map(row => {
            const balance = row.total - row.paid;
            return [renderTemplate('payable-checkbox', { id: row.id }), nameCell(row.id, 'Chứng từ ' + (row.doc || '—')),
              nameCell(dateFmt(row.due), ageBand(row.due)), nameCell(currency(balance), 'Giá trị ' + currency(row.total) + ' · đã trả ' + currency(row.paid) +
                (row.credit ? ' (cấn trừ trả hàng ' + currency(row.credit) + ')' : '')),
              number('Số tiền', 'pay-' + row.id, preset.get(row.id) ?? balance, 1), '<span data-pay-check="' + esc(row.id) + '"></span>'];
          })) : info(selected.name + ' không còn phiếu nhập nào có dư nợ.'));
      target.querySelectorAll('[data-pay-id]').forEach(box => {
        box.checked = preset.size ? preset.has(box.dataset.payId) : false;
      });
      refresh();
    };
    supplier.onchange = () => { prefill = { ...prefill, lines: [] }; if (!previous) noteTouched = false; render(); };
    target.addEventListener('input', refresh);
    target.addEventListener('change', refresh);
    render();
  } });
}

// Trạng thái lệnh chi theo use case (Chờ duyệt, Đã duyệt, Từ chối) và sơ đồ 2.22 (đã chuyển khoản, Đã thanh toán khi NCC xác nhận).
const uncPill = row => row.paidAt ? pill('paid', 'Đã thanh toán') : row.transferRef ? pill('sent', 'Đã chuyển khoản · chờ NCC xác nhận') : pill(row.status);

// Bảng đối chiếu từng phiếu của lệnh chi với dư nợ hiện tại (Quản lý xem trước khi duyệt, Kế toán xem trong chứng từ).
function uncLines(data, row, live) {
  const lines = row.lines.map((line, index) => {
    const receipt = data.receipts.find(item => item.id === line.receipt) || { total: 0, paid: 0, due: '' };
    const balance = receipt.total - receipt.paid;
    const cells = [vn(index + 1), code(line.receipt), esc(receipt.doc || '—'), dateCell(receipt.due)];
    if (!live) return [...cells, moneyCell(line.value)];
    const state = line.value > balance ? chip('bad', 'Dư nợ đã thay đổi') : line.value < balance ? chip('info', 'Một phần · còn ' + currency(balance - line.value))
      : chip('ok', 'Tất toán');
    return [...cells, currency(balance), moneyCell(line.value), state];
  });
  const total = ['', '<strong>Cộng</strong>', '', '', ...(live ? [''] : []), '<strong>' + currency(row.total) + '</strong>', ...(live ? [''] : [])];
  return table(['STT', 'Phiếu nhập', 'Chứng từ NCC', 'Hạn thanh toán', ...(live ? ['Dư nợ hiện tại'] : []), 'Số tiền chi', ...(live ? ['Đối chiếu'] : [])],
    [...lines, total]);
}

screens.finance = {
  render(data, view) {
    const debt = totalOf(data.suppliers, row => row.debt);
    const overdue = totalOf(data.receipts.filter(row => dueDays(row.due) < 0), row => row.total - row.paid);
    const waiting = data.rows.filter(row => row.status === 'approved' && !row.paidAt).length;
    return standardHead(view) + metrics(
      metric('Tổng công nợ phải trả', currency(debt), data.suppliers.length + ' nhà cung cấp', 'money'),
      metric('Công nợ quá hạn', currency(overdue), 'Dư nợ đã qua hạn thanh toán', 'clock', 'amber'),
      metric('Lệnh chi chờ duyệt', vn(data.rows.filter(row => row.status === 'pending').length), waiting ? waiting + ' lệnh đã duyệt chưa đánh dấu Đã thanh toán' : 'Cần Quản lý phê duyệt', 'file', 'blue')
    ) +
      // Bước 2: tổng hợp công nợ theo tuổi nợ (chưa đến hạn, đến hạn, quá hạn 30/60/90 ngày) và hạn mức từng NCC.
      block('Sổ công nợ nhà cung cấp', 'Dư nợ phiếu nhập theo tuổi nợ · đến hạn = hạn thanh toán là hôm nay',
        table(['Nhà cung cấp', 'Phải trả', 'Hạn mức', 'Chưa đến hạn', 'Đến hạn', 'Quá hạn 1–30', 'Quá hạn 31–60', 'Quá hạn 61–90', 'Quá hạn > 90', ''],
          data.suppliers.map((row, i) => {
            const open = data.receipts.filter(item => item.supplier === row.id && item.paid < item.total);
            const band = (from, to) => {
              const value = totalOf(open.filter(item => -dueDays(item.due) >= from && -dueDays(item.due) <= to), item => item.total - item.paid);
              return value ? currency(value) : '—';
            };
            return [nameCell(row.name, row.bank ? 'TK: ' + row.bank : 'Chưa khai báo tài khoản thụ hưởng'), moneyCell(row.debt),
              currency(row.limit) + (row.debt > row.limit ? ' ' + chip('bad', 'Vượt hạn mức') : ''),
              band(-Infinity, -1), band(0, 0), band(1, 30), band(31, 60), band(61, 90), band(91, Infinity),
              rowButton('Xem sổ nợ', 'ledger', i) + (row.debt > 0 ? canBtn('finance.create', 'Lập UNC', 'createFor', i) : '')];
          }))) +
      gridTable(view, data.rows, (row, i) => {
        const notes = [row.note, row.replaces ? 'Trình lại thay ' + row.replaces : '', row.replacedBy ? 'Đã trình lại thành ' + row.replacedBy : '',
          row.status === 'rejected' && row.noteReview ? 'Lý do từ chối: ' + row.noteReview : '', row.transferRef ? 'Mã GD ' + row.transferRef : '',
          row.transferAttempts?.length && !row.transferRef ? 'Chuyển khoản lỗi ' + row.transferAttempts.length + ' lần' : '',
          row.followUps?.length && !row.paidAt ? 'Đang đối soát với NCC' : '']
          .filter(Boolean).join(' · ');
        return [code(row.id), nameCell(row.recipient, notes), dateCell(row.date), moneyCell(row.total), uncPill(row),
          rowButton('Xem chứng từ', 'detail', i) +
          (row.status === 'pending' && row.by !== vm.user.id ? canBtn('finance.approve', 'Xét duyệt', 'approve', i) : '') +
          (row.status === 'rejected' && !row.replacedBy ? canBtn('finance.create', 'Trình lại', 'resubmit', i) : '') +
          (row.status === 'approved' && !row.transferRef ? canBtn('finance.create', 'Chuyển khoản', 'transfer', i) : '') +
          (row.transferRef && !row.paidAt ? canBtn('finance.create', 'NCC xác nhận', 'confirm', i) : '')];
      }, { filter: ['pending', 'approved', 'rejected'], search: row => [row.id, row.recipient, row.note, row.transferRef, ...row.lines.map(line => line.receipt)].join(' ') });
  },
  handlers: {
    // Bước 3: chi tiết sổ công nợ của một NCC (phiếu nhập, đã trả, còn nợ, tuổi nợ, lệnh chi liên quan).
    ledger(i) {
      const data = vm.data;
      const row = data.suppliers[i];
      const lines = data.receipts.filter(receipt => receipt.supplier === row.id).sort((a, b) => a.due.localeCompare(b.due));
      const inPayment = id => data.rows.filter(payment => payment.lines.some(line => line.receipt === id))
        .map(payment => payment.id + ' (' + (statusNames[payment.status] || payment.status).toLowerCase() + ')').join(', ');
      docDialog('Sổ công nợ · ' + row.name, detailPairs([['Công nợ hiện tại', currency(row.debt)], ['Hạn mức', currency(row.limit)],
        ['Tài khoản thụ hưởng', row.bank || 'Chưa khai báo']]) +
        table(['Phiếu nhập', 'Chứng từ NCC', 'Hạn thanh toán', 'Tuổi nợ', 'Giá trị', 'Đã trả', 'Còn nợ', 'Lệnh chi'], lines.map(line => [
          code(line.id), esc(line.doc || '—'), dateCell(line.due), esc(line.paid >= line.total ? 'Đã tất toán' : ageBand(line.due)), currency(line.total),
          nameCell(currency(line.paid), line.credit ? 'gồm cấn trừ trả hàng ' + currency(line.credit) : ''), moneyCell(line.total - line.paid),
          esc(inPayment(line.id) || '—')
        ])));
    },
    create() { uncForm(); },
    createFor(i) { uncForm({ supplier: vm.data.suppliers[i].id }); },
    // Rẽ nhánh từ bước 8 (sơ đồ 2.22): lệnh bị từ chối → rà soát, điều chỉnh → trình lại.
    resubmit(i) {
      const row = vm.data.rows[i];
      uncForm({ supplier: row.supplier, replaces: row.id, note: row.note, lines: row.lines });
    },
    // Mẫu Ủy nhiệm chi: chỉ lệnh đã duyệt mới dùng để giao dịch ngân hàng (bước 9–10).
    detail(i) {
      const data = vm.data;
      const row = data.rows[i];
      const notice = row.status === 'approved' ? (row.paidAt ? '' : info(row.transferRef ? 'Đã chuyển khoản, chờ nhà cung cấp gửi biên nhận / email xác nhận ' +
        'rồi bấm "NCC xác nhận".' : 'Lệnh chi đã duyệt, công nợ đã ghi giảm. In chứng từ này để chuyển khoản rồi bấm "Chuyển khoản" để ghi kết quả.')) : info('Lệnh chi ' + (statusNames[row.status] || row.status).toLowerCase() +
        ', chưa dùng để giao dịch ngân hàng.', 'warning');
      docDialog('Ủy nhiệm chi ' + row.id, notice + detailPairs([['Số UNC', row.id], ['Ngày lập', dateFmt(row.date)],
        ['Đơn vị trả tiền', 'Siêu thị GreenMart'], ['Đơn vị thụ hưởng', row.recipient], ['Số tài khoản thụ hưởng', row.bank],
        ['Số tiền bằng số', currency(row.total)], ['Số tiền bằng chữ', moneyWords(row.total)], ['Nội dung chuyển khoản', row.note],
        ['Người lập', row.by], ['Người duyệt', row.reviewer || '—'], ['Trạng thái', statusNames[row.status] || row.status],
        ['Ghi chú duyệt', row.noteReview || '—'], ...(row.debtBefore !== undefined ? [['Công nợ NCC lúc lập', currency(row.debtBefore)]] : []),
        ...(row.debtAfter !== undefined ? [['Công nợ NCC sau duyệt', currency(row.debtAfter)]] : []),
        ...(row.replaces ? [['Trình lại thay', row.replaces]] : []), ...(row.replacedBy ? [['Đã trình lại thành', row.replacedBy]] : []),
        ...(row.transferAttempts || []).map((item, n) => ['Chuyển khoản lỗi lần ' + (n + 1), dateFmt(item.at) + ' · ' + item.reason]),
        ...(row.transferRef ? [['Mã giao dịch ngân hàng', row.transferRef], ['Ngày chuyển khoản', dateFmt(row.transferredAt)]] : []),
        ...(row.followUps || []).map((item, n) => ['Đối soát với NCC lần ' + (n + 1), dateFmt(item.at) + ' · ' + item.note]),
        ...(row.paidAt ? [['Đã thanh toán (NCC xác nhận)', dateFmt(row.paidAt) + ' · ' + row.supplierReceipt]] : [])]) +
        uncLines(data, row, false));
    },
    // Bước 8: Quản lý đối soát thụ hưởng, số tiền từng phiếu với dư nợ hiện tại và công nợ trước/sau rồi quyết định.
    approve(i) {
      const data = vm.data;
      const row = data.rows[i];
      const supplier = data.suppliers.find(item => item.id === row.supplier) || { debt: 0, limit: 0 };
      const changed = supplier.debt < row.total || row.lines.some(line => {
        const receipt = data.receipts.find(item => item.id === line.receipt);
        return !receipt || receipt.paid + line.value > receipt.total;
      });
      ask('Xét duyệt ủy nhiệm chi ' + row.id, info('Phê duyệt: công nợ NCC và dư nợ từng phiếu nhập được ghi giảm ngay. Từ chối: công nợ giữ nguyên, ' +
        'Kế toán nhận thông báo kèm lý do để rà soát và trình lại.') +
        (changed ? info('Dư nợ đã thay đổi sau khi lập lệnh: hệ thống sẽ chặn phê duyệt. Hãy từ chối để Kế toán lập lại.', 'warning') : '') +
        detailPairs([['Đơn vị thụ hưởng', row.recipient], ['Số tài khoản', row.bank], ['Nội dung chuyển khoản', row.note], ['Người lập', row.by],
          ['Ngày lập', dateFmt(row.date)], ...(row.replaces ? [['Trình lại thay', row.replaces]] : [])]) +
        uncLines(data, row, true) +
        '<p class="unc-caption">Đối chiếu công nợ & phê duyệt chi</p><div class="receipt-summary"><div><span>Hạn mức công nợ</span><strong>' + currency(supplier.limit) + '</strong></div>' +
        '<div><span>Công nợ hiện tại</span><strong>' + currency(supplier.debt) + '</strong></div>' +
        '<div><span>Số tiền lập lệnh UNC</span><strong>' + currency(row.total) + '</strong></div>' +
        '<div><span>Công nợ dự kiến sau chi</span><strong>' + currency(supplier.debt - row.total) + '</strong></div></div>' +
        fields(drop('Quyết định', 'decision', [['approved', 'Phê duyệt'], ['rejected', 'Từ chối']]),
          textArea('Lý do (bắt buộc khi từ chối)', 'reason', '', false)),
      'finance.approve', values => ({ id: row.id, ...values }), { size: 'wide-dialog', message: 'Đã lưu quyết định duyệt lệnh chi.' });
    },
    // Bước 10 / sơ đồ 2.22 "Chuyển khoản thành công?": Có → lưu mã giao dịch; Không → ghi lỗi, kiểm tra thụ hưởng, chuyển lại.
    transfer(i) {
      const row = vm.data.rows[i];
      ask('Chuyển khoản theo lệnh chi ' + row.id, info('Nộp ủy nhiệm chi tại ngân hàng hoặc chuyển qua Internet Banking rồi ghi kết quả. ' +
        'Không thành công (lỗi mạng, sai số tài khoản): ghi lý do, kiểm tra lại thông tin thụ hưởng rồi thực hiện lại. ' +
        'Công nợ đã được ghi giảm khi Quản lý phê duyệt nên không đổi ở bước này.') +
        (row.transferAttempts?.length ? info('Đã có ' + row.transferAttempts.length + ' lần chuyển khoản không thành công, lần gần nhất: ' +
          row.transferAttempts.at(-1).reason, 'warning') : '') +
        detailPairs([['Đơn vị thụ hưởng', row.recipient], ['Số tài khoản', row.bank], ['Số tiền', currency(row.total)], ['Bằng chữ', moneyWords(row.total)],
          ['Nội dung', row.note]]) +
        fields(drop('Chuyển khoản thành công?', 'result', [['success', 'Có · ngân hàng báo thành công'], ['failed', 'Không · giao dịch lỗi']]),
          field('Mã giao dịch ngân hàng (khi thành công)', 'reference', { placeholder: 'Ví dụ: FT26120512345', required: false }),
          textArea('Lý do lỗi (khi không thành công)', 'reason', '', false)),
      'finance.transfer', values => ({ id: row.id, ...values }), { label: 'Ghi kết quả chuyển khoản', message: 'Đã ghi kết quả chuyển khoản.' });
    },
    // Sơ đồ 2.22 "NCC đã nhận tiền và xác nhận?": Có → đánh dấu "Đã thanh toán", lưu chứng từ; Không → đối soát với ngân hàng / NCC.
    confirm(i) {
      const row = vm.data.rows[i];
      ask('Xác nhận của nhà cung cấp · ' + row.id, info('Có: nhà cung cấp đã gửi biên nhận / email xác nhận đã thu đủ tiền → lệnh được đánh dấu ' +
        '"Đã thanh toán" và lưu chứng từ ngân hàng. Không: liên hệ ngân hàng lấy ủy nhiệm chi / sao kê có mộc để đối soát với nhà cung cấp, ' +
        'ghi lại nội dung đối soát; khi nhà cung cấp xác nhận thì ghi lại "Có".') +
        detailPairs([['Nhà cung cấp', row.recipient], ['Số tiền', currency(row.total)], ['Mã giao dịch', row.transferRef],
          ['Ngày chuyển khoản', dateFmt(row.transferredAt)]]) +
        (row.followUps?.length ? info('Đã đối soát ' + row.followUps.length + ' lần, gần nhất: ' + row.followUps.at(-1).note, 'warning') : '') +
        fields(drop('NCC đã nhận tiền và xác nhận?', 'confirmed', [['yes', 'Có'], ['no', 'Không']]),
          textArea('Biên nhận / email xác nhận của NCC, hoặc nội dung đối soát với ngân hàng', 'note')),
      'finance.confirm', values => ({ id: row.id, ...values }), { label: 'Lưu', message: 'Đã lưu xác nhận của nhà cung cấp.' });
    }
  }
};

function accountForm(row) {
  const data = vm.data;
  const roles = Object.entries(data.roles).filter(([key]) => vm.user.role === 'admin' || !['admin', 'manager'].includes(key));
  ask(row ? 'Cập nhật tài khoản' : 'Tạo tài khoản', fields(
    field('Tên đăng nhập', 'username', { value: row?.id, readonly: Boolean(row) }),
    field('Họ và tên', 'name', { value: row?.name }), drop('Vai trò', 'role', roles, row?.role),
    stateField(row?.status), field('Mật khẩu' + (row ? ' mới' : ''), 'password', { type: 'password', required: !row, full: true })),
  'users.save', values => ({ ...values, id: row?.id }));
}

const permissionGroups = [
  ['Tổng quan', ['dashboard']],
  ['Bán hàng', ['pos', 'invoices', 'returns', 'returns.create', 'returns.approve', 'shifts', 'shifts.operate', 'shifts.reconcile']],
  ['Hàng hóa & Kho', ['catalog', 'catalog.write', 'stock', 'receipts', 'receipts.create', 'planogram', 'planogram.write',
    'fefo', 'fefo.pick', 'fefo.shelve', 'counts', 'counts.enter', 'counts.review', 'counts.approve',
    'disposal', 'disposal.create', 'disposal.approve', 'disposal.execute',
    'supplierReturns', 'supplierReturns.create', 'supplierReturns.approve', 'supplierReturns.execute', 'scales', 'scales.sync']],
  ['Mua hàng & Tài chính', ['suppliers', 'suppliers.write', 'proposals', 'proposals.write', 'po', 'po.approve', 'po.send',
    'finance', 'finance.create', 'finance.approve']],
  ['Khuyến mãi & CRM', ['markdown', 'markdown.write', 'promotions', 'promotions.write', 'crossSell', 'crossSell.write',
    'members', 'members.write', 'complaints', 'complaints.write', 'complaints.approve']],
  ['Quản trị', ['reports', 'users', 'users.write', 'audit']]
];

screens.users = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.rows, (row, i) =>
        [nameCell(row.name), code(row.id), esc(lookup(Object.entries(data.roles).map(([id, name]) => ({ id, name })), row.role)), pill(row.status),
          (vm.user.role === 'admin' || !['admin', 'manager'].includes(row.role)) ? canBtn('users.write', 'Chỉnh sửa', 'edit', i) : ''],
        { filter: ['active', 'inactive'] }) +
      block('Ma trận quyền theo vai trò', 'Quyền xem chức năng và quyền thao tác được kiểm tra riêng', table(['Vai trò', 'Số quyền', ''], Object.entries(data.roles)
        .map(([key, title], i) => [nameCell(title), vn(data.permissions[key].length), rowButton('Xem quyền', 'permissions', i)])));
  },
  handlers: {
    create: () => accountForm(), edit: i => accountForm(vm.data.rows[i]),
    permissions(i) {
      const { roles, rights, permissions, countPermissionRoles } = vm.data;
      const [role, title] = Object.entries(roles)[i];
      const original = permissions[role];
      const canEdit = can('users.write') && role !== 'admin' && (vm.user.role === 'admin' || role !== 'manager');
      const groupedKeys = new Set(permissionGroups.flatMap(([, keys]) => keys));
      const extraKeys = Object.keys(rights).filter(key => !groupedKeys.has(key));
      const groups = [...permissionGroups, ...(extraKeys.length ? [['Khác', extraKeys]] : [])];
      const renderItem = key => {
        const checked = original.includes(key);
        const requiredRole = countPermissionRoles?.[key];
        const disabled = !canEdit || key === 'dashboard' || key === 'users.write' && (role !== 'manager' || vm.user.role !== 'admin') ||
          requiredRole && requiredRole !== role || vm.user.role !== 'admin' && !can(key) && !checked;
        return renderTemplate('permission-checkbox', { key, label: rights[key], checked, disabled });
      };
      const content = groups.map(([group, keys]) => {
        const valid = keys.filter(key => Object.hasOwn(rights, key));
        if (!valid.length) return '';
        return '<section class="permission-group"><h3>' + esc(group) + '</h3>' +
          renderTemplate('permission-list', { items: valid.map(renderItem).join('') }) + '</section>';
      }).join('');
      if (!canEdit) return modal(title, content, { size: 'wide-dialog' });
      modal(title, content, { size: 'wide-dialog', footer: submitLabel('Lưu phân quyền'), onSubmit: async (_, form) => {
        const selection = [...form.querySelectorAll('input:checked')].map(node => node.value);
        await action('users.permissions', { role, permissions: selection });
        vm.user = await api('session');
        sessionStorage.setItem('greenmart-session', JSON.stringify(vm.user));
        dialog.close();
        appShell();
        toast('Đã cập nhật phân quyền.');
        await route();
      } });
    }
  }
};

const operationLabels = {
  'catalog.category': 'Cập nhật danh mục', 'catalog.product': 'Cập nhật giá & sản phẩm', 'scales.sync': 'Đồng bộ PLU',
  'planogram.save': 'Cập nhật vị trí', 'receipts.create': 'Nhập kho theo lô', 'receipts.incident': 'Ghi nhận hàng giao không đạt', 'fefo.generate': 'Lập lệnh châm FEFO',
  'fefo.pick': 'Xác nhận lấy hàng', 'fefo.shelve': 'Xác nhận xếp kệ', 'counts.create': 'Mở đợt kiểm kê',
  'counts.enter': 'Gửi kiểm đếm mù', 'counts.review': 'Đối soát kiểm kê', 'counts.submit': 'Gửi phiếu kiểm kê cho quản lý duyệt',
  'counts.approve': 'Xét duyệt điều chỉnh tồn kho',
  'disposal.create': 'Lập biên bản xuất hủy',
  'disposal.approve': 'Xét duyệt xuất hủy', 'disposal.execute': 'Xuất hủy', 'supplierReturns.create': 'Lập phiếu trả NCC',
  'supplierReturns.approve': 'Duyệt trả nhà cung cấp', 'supplierReturns.execute': 'Xuất trả nhà cung cấp',
  'proposals.generate': 'Tạo đề xuất Smart ROP', 'proposals.manual': 'Lập đề xuất thủ công', 'proposals.submit': 'Trình đơn PO',
  'proposals.cancel': 'Hủy phiếu đề xuất', 'proposals.withdraw': 'Rút lại đơn chờ duyệt', 'po.close': 'Đóng phần PO NCC không giao đủ', 'po.approve': 'Xét duyệt PO',
  'po.send': 'Ghi nhận gửi PO', 'suppliers.save': 'Cập nhật nhà cung cấp',
  'markdown.save': 'Cập nhật Dynamic Markdown', 'promotions.save': 'Cập nhật khuyến mãi', 'crossSell.save': 'Cấu hình bán chéo',
  'members.save': 'Cập nhật hội viên', 'members.tier': 'Cập nhật hạng thẻ', 'members.voucher': 'Phát hành E-Voucher',
  'complaints.create': 'Tiếp nhận khiếu nại', 'complaints.update': 'Xử lý khiếu nại', 'complaints.approve': 'Duyệt hướng giải quyết',
  'finance.create': 'Lập ủy nhiệm chi', 'finance.approve': 'Xét duyệt ủy nhiệm chi', 'finance.transfer': 'Ghi kết quả chuyển khoản UNC', 'finance.confirm': 'Ghi nhận NCC xác nhận đã nhận tiền', 'pos.hold': 'Treo đơn', 'pos.release': 'Xử lý đơn treo',
  'pos.cancel': 'Hủy giỏ hàng', 'pos.checkout': 'Thanh toán POS', 'returns.create': 'Lập phiếu đổi trả', 'returns.approve': 'Duyệt đổi trả',
  'returns.complete': 'Hoàn tất đổi trả', 'shifts.open': 'Mở ca', 'shifts.close': 'Kết ca', 'shifts.reconcile': 'Đối soát ca',
  'users.save': 'Cập nhật tài khoản', 'users.permissions': 'Thay đổi phân quyền'
};
const actionLabel = name => operationLabels[name] || name;

screens.audit = {
  render(data, view) {
    return standardHead(view) +
      info('Nhật ký được hệ thống tự động ghi khi thay đổi dữ liệu. Tra cứu theo thời gian, người thực hiện hoặc thao tác.') +
      gridTable(view, data.rows, (row, i) =>
        [nameCell(dateFmt(row.date), timeFmt(row.date)), code(row.by), nameCell(actionLabel(row.action)), code(row.record), esc(row.ip),
          rowButton('Chi tiết', 'detail', i)], { search: row => [row.id, row.by, row.record, row.ip, dateFmt(row.date), row.date, actionLabel(row.action)].join(' ') });
  },
  handlers: {
    export() { csv('greenmart-audit-log', ['Thời điểm', 'Tác nhân', 'Thao tác', 'Bản ghi', 'Nguồn'], vm.data.rows.map(row => [row.date, row.by, actionLabel(row.action), row.record, row.ip])); },
    detail(i) {
      const row = vm.data.rows[i];
      modal('Nhật ký ' + row.id, detailPairs([['Thao tác', actionLabel(row.action)], ['Người dùng', row.by], ['Thời điểm', dateFmt(row.date) + ' ' + timeFmt(row.date)],
        ['Bản ghi', row.record], ['Nguồn', row.ip]]) +
        renderTemplate('audit-detail', { before: JSON.stringify(row.old, null, 2), after: JSON.stringify(row.next, null, 2) }), { size: 'wide-dialog' });
    }
  }
};

const reportWindow = { from: localDay(-6), to: localDay() };
function reportRows(data) {
  const inRange = value => vietnamDate(value) >= reportWindow.from && vietnamDate(value) <= reportWindow.to;
  const invoices = data.invoices.filter(row => inRange(row.date));
  const returns = data.returns.filter(row => inRange(row.completedAt || row.date));
  const turnover = totalOf(invoices, row => row.total) - totalOf(returns, row => row.refund);
  const cost = totalOf(invoices.flatMap(row => row.lines), line => line.cost || 0);
  const recovered = totalOf(returns.filter(row => row.condition === 'resell'), row => {
    const line = data.invoices.find(invoice => invoice.id === row.invoice)?.lines[row.index];
    return line?.base ? line.cost * row.base / line.base : 0;
  });
  const products = data.products.map(product => {
    const lines = invoices.flatMap(row => row.lines).filter(line => line.product === product.id);
    return { ...product, quantity: totalOf(lines, line => line.base), sales: totalOf(lines, line => line.net ?? line.total) };
  }).sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, 'vi'));
  return { invoices, returns, turnover, cost: cost - recovered, products, events: data.stockEvents.filter(row => inRange(row.date)) };
}
const skuGroup = (row, index, total) => row.quantity === 0 ? 'Chưa bán' : index < 3 ? 'Bán chạy' :
  index >= total - 3 ? 'Bán chậm' : 'Theo dõi';

function reportTables(data, model) {
  const skuRows = model.products.map((row, index) => ({
    ...row, group: skuGroup(row, index, model.products.length)
  }));
  const memberRows = data.members.map(row => {
    const orders = model.invoices.filter(item => item.member === row.id);
    return { ...row, tierName: lookup(data.tiers, row.tier), orders: orders.length, periodSpending: totalOf(orders, item => item.total) };
  });
  return { skuRows, memberRows };
}

screens.reports = {
  render(data, view) {
    const model = reportRows(data);
    const { skuRows, memberRows } = reportTables(data, model);
    return standardHead(view) +
      renderTemplate('report-filter', { from: reportWindow.from, to: reportWindow.to }) +
      metrics(
        metric('Doanh thu thuần', currency(model.turnover), 'Đã cấn trừ tiền hoàn', 'money'),
        metric('Lợi nhuận gộp ước tính', currency(model.turnover - model.cost), 'Doanh thu thuần trừ giá vốn', 'trend', 'blue'),
        metric('Giao dịch bán', vn(model.invoices.length), vn(model.returns.length) + ' giao dịch đổi trả hoàn tất', 'receipt', 'purple'),
        metric('Biến động kho', vn(model.events.length), 'Thao tác kho trong kỳ', 'boxes', 'amber')
      ) +
      block('Sức bán theo SKU', 'Sắp theo số lượng bán từ cao xuống thấp', table(['SKU', 'Sản phẩm', 'Lượng bán', 'Doanh thu dòng', 'Nhóm'],
        skuRows.map(row => [code(row.id), nameCell(row.name), vn(row.quantity), moneyCell(row.sales),
          pill(row.group === 'Bán chạy' ? 'active' : 'inactive', row.group)]))) +
      block('Phân khúc hội viên', 'Tần suất mua trong kỳ và chi tiêu tích lũy', table(['Hội viên', 'Hạng', 'Lượt mua', 'Chi tiêu trong kỳ', 'Tổng chi tiêu'],
        memberRows.map(row => [nameCell(row.name, row.id), pill('active', row.tierName), vn(row.orders),
          moneyCell(row.periodSpending), moneyCell(row.spending)]))) +
      block('Lịch sử biến động kho', 'Phiếu nhập, châm hàng, kiểm kê, xuất hủy và xuất trả', table(['Ngày', 'Loại biến động', 'Mã chứng từ'],
        model.events.map(row => [dateCell(row.date), esc(actionLabel(row.action)), code(row.record)])));
  },
  bind(root) {
    root.querySelector('#report-filter').onsubmit = event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.target));
      if (values.from > values.to) return toast('Ngày bắt đầu phải trước ngày kết thúc.', 'error');
      Object.assign(reportWindow, values);
      paint();
    };
  },
  handlers: {
    export() {
      const model = reportRows(vm.data);
      const { skuRows, memberRows } = reportTables(vm.data, model);
      csv('greenmart-bao-cao-' + reportWindow.from + '_' + reportWindow.to,
        ['Mục', 'Chỉ tiêu / Mã', 'Tên / Nội dung', 'Giá trị 1', 'Giá trị 2', 'Ghi chú'],
        [
          ['Tổng hợp', 'Kỳ báo cáo', dateFmt(reportWindow.from) + ' - ' + dateFmt(reportWindow.to), '', '', ''],
          ['Tổng hợp', 'Doanh thu thuần', '', model.turnover, '', 'Đã cấn trừ tiền hoàn'],
          ['Tổng hợp', 'Lợi nhuận gộp ước tính', '', model.turnover - model.cost, '', 'Doanh thu thuần trừ giá vốn'],
          ['Tổng hợp', 'Giao dịch bán', '', model.invoices.length, model.returns.length, 'Cột 2: Đổi trả hoàn tất'],
          ['Tổng hợp', 'Biến động kho', '', model.events.length, '', 'Thao tác kho trong kỳ'],
          [],
          ['Sức bán SKU', 'SKU', 'Sản phẩm', 'Lượng bán', 'Doanh thu dòng', 'Nhóm'],
          ...skuRows.map(row => ['Sức bán SKU', row.id, row.name, row.quantity, row.sales, row.group]),
          [],
          ['Hội viên', 'Mã hội viên', 'Họ tên', 'Lượt mua', 'Chi tiêu trong kỳ', 'Hạng / Tổng chi tiêu'],
          ...memberRows.map(row => ['Hội viên', row.id, row.name, row.orders, row.periodSpending, row.tierName + ' · ' + row.spending]),
          [],
          ['Biến động kho', 'Ngày', 'Loại biến động', 'Mã chứng từ', '', ''],
          ...model.events.map(row => ['Biến động kho', dateFmt(row.date), actionLabel(row.action), row.record, '', ''])
        ]);
    },
    print() {
      const model = reportRows(vm.data);
      const { skuRows, memberRows } = reportTables(vm.data, model);
      printDocument('Báo cáo quản trị (' + dateFmt(reportWindow.from) + ' – ' + dateFmt(reportWindow.to) + ')',
        detailPairs([
          ['Doanh thu thuần', currency(model.turnover)],
          ['Lợi nhuận gộp ước tính', currency(model.turnover - model.cost)],
          ['Giao dịch bán', vn(model.invoices.length) + ' (' + vn(model.returns.length) + ' đổi trả)'],
          ['Biến động kho', vn(model.events.length)]
        ]) +
        renderTemplate('section-label', { label: 'Sức bán theo SKU' }) +
        table(['SKU', 'Sản phẩm', 'Lượng bán', 'Doanh thu dòng', 'Nhóm'],
          skuRows.map(row => [code(row.id), esc(row.name), vn(row.quantity), moneyCell(row.sales), esc(row.group)])) +
        renderTemplate('section-label', { label: 'Phân khúc hội viên' }) +
        table(['Hội viên', 'Hạng', 'Lượt mua', 'Chi tiêu trong kỳ', 'Tổng chi tiêu'],
          memberRows.map(row => [nameCell(row.name, row.id), esc(row.tierName), vn(row.orders), moneyCell(row.periodSpending), moneyCell(row.spending)])) +
        renderTemplate('section-label', { label: 'Lịch sử biến động kho' }) +
        table(['Ngày', 'Loại biến động', 'Mã chứng từ'],
          model.events.map(row => [dateCell(row.date), esc(actionLabel(row.action)), code(row.record)])));
    }
  }
};
