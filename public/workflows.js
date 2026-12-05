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
    const critical = data.predictions.filter(row => row.stock + row.incoming <= row.rop);
    return standardHead(view) + metrics(
      metric('SKU chạm ngưỡng', vn(critical.length), 'Tồn khả dụng và lượng đang về', 'alert', 'amber'),
      metric('SKU được theo dõi', vn(data.predictions.length), 'Có nhà cung cấp hoạt động', 'boxes'),
      metric('Đề xuất cần rà soát', vn(data.rows.filter(row => row.status === 'draft').length), 'Bản nháp chưa trình duyệt', 'file', 'blue')
    ) +
      gridTable(view, data.rows, (row, i) =>
        [code(row.id), nameCell(lookup(data.suppliers, row.supplier)), dateCell(row.date), moneyCell(row.total), pill(row.status),
          rowButton('Chi tiết', 'detail', i) + (row.status === 'draft' ? canBtn('proposals.write', 'Rà soát & trình', 'submit', i) : '')]) +
      (data.missing?.length ? block('Thiếu dữ liệu', 'Các SKU chưa được tính ROP. Cập nhật hồ sơ nhà cung cấp hoặc sản phẩm.', table(
        ['SKU', 'Lý do'], data.missing.map(row => [nameCell(lookup(data.products, row.product), row.product), esc(row.reason)]))) : '') +
      block('Bảng tính điểm đặt lại', 'ROP = Lead time × Run-rate + Tồn an toàn · Tồn mục tiêu = ROP + chu kỳ đặt × Run-rate', table(
        ['SKU', 'Tồn khả dụng', 'Đang về', 'Run-rate/ngày', 'Lead time', 'Tồn an toàn', 'ROP', 'Tồn mục tiêu', 'Quy cách / tối thiểu', 'Gợi ý đặt'],
        data.predictions.map(row => [nameCell(lookup(data.products, row.product), row.product), vn(row.stock), vn(row.incoming),
          vn(row.rate) + (row.estimated ? ' · Ước lượng' : ''), vn(row.lead) + ' ngày', vn(row.safety), vn(row.rop), vn(row.target),
          vn(row.pack) + ' / ' + vn(row.moq),
          row.pendingOrder ? pill('pending', 'Đã có ' + row.pendingOrder + ' chờ duyệt') : row.suggested ? pill('pending', vn(row.suggested)) : '—'])));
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
        ['Phí vận chuyển', currency(row.shipping ?? 0)], ['Tổng thanh toán', currency(row.total)], ['Trạng thái', statusNames[row.status]]]));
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
      { label: 'Trình phê duyệt', size: 'wide-dialog' });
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
      currency(line.quantity * line.cost), vn(line.received), esc(line.approvalNote || line.reason || '—')]));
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
            row.status === 'approved' && canBtn('po.send', 'Ghi nhận gửi', 'send', i))],
        { filter: ['pending', 'draft', 'approved', 'sent', 'partial', 'done', 'rejected'],
          search: row => [row.id, row.poNo, lookup(data.suppliers, row.supplier), row.proposal].join(' ') });
  },
  handlers: {
    detail(i) {
      const row = vm.data.rows[i];
      const removed = row.removedLines?.length ? info('Dòng đã bỏ khi duyệt: ' + row.removedLines.map(item => item.product + ' (' + item.reason + ')').join('; '), 'warning') : '';
      docDialog('Đơn đặt hàng ' + poRef(row), removed + basisTable(row.lines) + detailPairs([['Số PO', row.poNo || 'Chưa cấp (chờ duyệt)'],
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
      block('E-Voucher', 'Mỗi mã sử dụng một lần', table(['Mã', 'Hội viên', 'Giá trị', 'Đơn tối thiểu', 'Hạn dùng', 'Trạng thái'],
        data.vouchers.map(row => [code(row.id), esc(lookup(data.rows, row.member)), moneyCell(row.value), currency(row.min), dateCell(row.expiry),
          pill(row.status === 'active' && dueDays(row.expiry) < 0 ? 'expired' : row.status)])));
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

function ageBand(date) {
  const days = -dueDays(date);
  if (days <= 0) return 'Chưa quá hạn';
  if (days <= 30) return 'Quá hạn 1–30 ngày';
  if (days <= 60) return 'Quá hạn 31–60 ngày';
  if (days <= 90) return 'Quá hạn 61–90 ngày';
  return 'Quá hạn trên 90 ngày';
}

screens.finance = {
  render(data, view) {
    const debt = totalOf(data.suppliers, row => row.debt);
    const overdue = totalOf(data.receipts.filter(row => dueDays(row.due) < 0), row => row.total - row.paid);
    return standardHead(view) + metrics(
      metric('Tổng công nợ phải trả', currency(debt), data.suppliers.length + ' nhà cung cấp', 'money'),
      metric('Công nợ quá hạn', currency(overdue), 'Dư nợ theo hạn thanh toán', 'clock', 'amber'),
      metric('Lệnh chi chờ duyệt', vn(data.rows.filter(row => row.status === 'pending').length), 'Cần quản lý xác nhận', 'file', 'blue')
    ) +
      // Đặc tả QT-11 / Use Case Công nợ: phân loại dư nợ theo tuổi nợ (đến hạn, quá hạn 30/60/90 ngày).
      block('Sổ công nợ nhà cung cấp', 'Đối chiếu phiếu nhập và tuổi nợ', table(['Nhà cung cấp', 'Phải trả', 'Hạn mức', 'Đến hạn', 'Quá hạn ≤ 30', 'Quá hạn 31–60', 'Quá hạn 61–90', 'Quá hạn > 90', ''],
        data.suppliers.map((row, i) => {
          const open = data.receipts.filter(item => item.supplier === row.id && item.paid < item.total);
          const band = (from, to) => currency(totalOf(open.filter(item => dueDays(item.due) >= from && dueDays(item.due) <= to), item => item.total - item.paid));
          return [nameCell(row.name, row.id), moneyCell(row.debt), currency(row.limit), band(0, Infinity), band(-30, -1), band(-60, -31),
            band(-90, -61), band(-Infinity, -91), rowButton('Xem sổ nợ', 'ledger', i)];
        }))) +
      gridTable(view, data.rows, (row, i) =>
        [code(row.id), nameCell(row.recipient, row.note), moneyCell(row.total), dateCell(row.date), pill(row.status), rowButton('Xem chứng từ', 'detail', i) +
          (row.status === 'pending' ? canBtn('finance.approve', 'Xét duyệt', 'approve', i) : '')], { filter: ['pending', 'approved', 'rejected'] });
  },
  handlers: {
    ledger(i) {
      const row = vm.data.suppliers[i];
      const lines = vm.data.receipts.filter(receipt => receipt.supplier === row.id);
      docDialog('Sổ công nợ · ' + row.name, detailPairs([['Dư nợ', currency(row.debt)], ['Hạn mức', currency(row.limit)], ['Thụ hưởng', row.bank]]) +
        table(['Phiếu nhập', 'Hạn thanh toán', 'Tuổi nợ', 'Giá trị', 'Đã trả', 'Còn nợ'], lines.map(line => [
          code(line.id), dateCell(line.due), esc(line.paid === line.total ? 'Đã tất toán' : ageBand(line.due)), currency(line.total), currency(line.paid), currency(line.total - line.paid)
        ])));
    },
    create() {
      const data = vm.data;
      const content = fields(drop('Nhà cung cấp thụ hưởng', 'supplier', optionsOf(data.suppliers, 'Chọn nhà cung cấp')),
        textArea('Nội dung chuyển khoản', 'note')) + renderTemplate('payable-list');
      ask('Lập ủy nhiệm chi', content, 'finance.create', (values, form) => ({
        ...values, lines: [...form.querySelectorAll('[data-pay-id]:checked')].map(node => ({ receipt: node.dataset.payId, value: values['pay-' + node.dataset.payId] }))
      }), { label: 'Trình phê duyệt', size: 'wide-dialog', onOpen: node => {
        const supplier = node.querySelector('[name=supplier]');
        const target = node.querySelector('#payable-list');
        const update = () => {
          const selected = data.suppliers.find(row => row.id === supplier.value);
          // Đặc tả QT-11 bước 4: chỉ hiển thị phiếu nhập đã đến hạn, còn dư nợ và chưa nằm trong lệnh chi chờ duyệt.
          const available = data.receipts.filter(row => row.supplier === supplier.value && row.paid < row.total && row.due <= localDay() &&
            !data.rows.some(payment => payment.status === 'pending' && payment.lines.some(line => line.receipt === row.id)));
          target.innerHTML = (selected ? info('Tài khoản thụ hưởng · ' + (selected.bank || 'Chưa khai báo')) : '') +
            (available.length ? table(['Chọn', 'Phiếu nhập', 'Hạn', 'Dư nợ', 'Thực chi'], available.map(row => [
              renderTemplate('payable-checkbox', { id: row.id }),
              code(row.id), dateCell(row.due), currency(row.total - row.paid),
              number('Số tiền', 'pay-' + row.id, row.total - row.paid, 1)
            ])) : info('Chọn nhà cung cấp có phiếu nhập còn dư nợ và chưa nằm trong lệnh chi chờ duyệt.'));
        };
        supplier.onchange = update;
        update();
      } });
    },
    detail(i) {
      const row = vm.data.rows[i];
      // Đặc tả 2.3.2.19 bước 9–10: chỉ lệnh chi đã duyệt mới là chứng từ dùng để giao dịch ngân hàng.
      const notice = row.status === 'approved' ? '' : info('Lệnh chi ' + (statusNames[row.status] || row.status).toLowerCase() +
        ', chưa dùng để giao dịch ngân hàng.', 'warning');
      docDialog('Ủy nhiệm chi ' + row.id, notice + detailPairs([['Thụ hưởng', row.recipient], ['Tài khoản', row.bank], ['Ngày lập', dateFmt(row.date)],
        ['Số tiền chi', currency(row.total)], ['Nội dung', row.note], ['Trạng thái', statusNames[row.status]], ['Người lập', row.by],
        ['Người duyệt', row.reviewer], ['Ghi chú', row.noteReview || '—']]) +
        table(['Chứng từ nhập', 'Thực chi'], row.lines.map(line => [code(line.receipt), moneyCell(line.value)])));
    },
    approve(i) { decisionForm('Xét duyệt ' + vm.data.rows[i].id, 'finance.approve', vm.data.rows[i].id); }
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
    'fefo', 'fefo.pick', 'fefo.shelve', 'counts', 'counts.enter', 'counts.review',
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
      const { roles, rights, permissions } = vm.data;
      const [role, title] = Object.entries(roles)[i];
      const original = permissions[role];
      const canEdit = can('users.write') && role !== 'admin' && (vm.user.role === 'admin' || role !== 'manager');
      const groupedKeys = new Set(permissionGroups.flatMap(([, keys]) => keys));
      const extraKeys = Object.keys(rights).filter(key => !groupedKeys.has(key));
      const groups = [...permissionGroups, ...(extraKeys.length ? [['Khác', extraKeys]] : [])];
      const renderItem = key => {
        const checked = original.includes(key);
        const disabled = !canEdit || key === 'dashboard' || key === 'users.write' && (role !== 'manager' || vm.user.role !== 'admin') ||
          vm.user.role !== 'admin' && !can(key) && !checked;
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
  'counts.enter': 'Gửi kiểm đếm mù', 'counts.review': 'Đối soát kiểm kê', 'disposal.create': 'Lập biên bản xuất hủy',
  'disposal.approve': 'Xét duyệt xuất hủy', 'disposal.execute': 'Xuất hủy', 'supplierReturns.create': 'Lập phiếu trả NCC',
  'supplierReturns.approve': 'Duyệt trả nhà cung cấp', 'supplierReturns.execute': 'Xuất trả nhà cung cấp',
  'proposals.generate': 'Tạo đề xuất Smart ROP', 'proposals.submit': 'Trình đơn PO', 'po.approve': 'Xét duyệt PO',
  'po.send': 'Ghi nhận gửi PO', 'suppliers.save': 'Cập nhật nhà cung cấp',
  'markdown.save': 'Cập nhật Dynamic Markdown', 'promotions.save': 'Cập nhật khuyến mãi', 'crossSell.save': 'Cấu hình bán chéo',
  'members.save': 'Cập nhật hội viên', 'members.tier': 'Cập nhật hạng thẻ', 'members.voucher': 'Phát hành E-Voucher',
  'complaints.create': 'Tiếp nhận khiếu nại', 'complaints.update': 'Xử lý khiếu nại', 'complaints.approve': 'Duyệt hướng giải quyết',
  'finance.create': 'Lập ủy nhiệm chi', 'finance.approve': 'Xét duyệt ủy nhiệm chi', 'pos.hold': 'Treo đơn', 'pos.release': 'Xử lý đơn treo',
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
