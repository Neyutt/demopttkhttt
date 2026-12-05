const pos = { owner: '', cart: [], member: null, voucher: '', points: 0, category: '', search: '', method: 'cash', syncing: false };
const localKey = suffix => 'greenmart:' + vm.user?.id + ':' + suffix;

function getLocal(suffix, fallback) {
  try { return JSON.parse(localStorage.getItem(localKey(suffix))) ?? fallback; }
  catch { return fallback; }
}
function setLocal(suffix, value) {
  try { localStorage.setItem(localKey(suffix), JSON.stringify(value)); return true; }
  catch { return false; }
}
function rememberPOS(data) {
  setLocal('pos-snapshot', { ...data, cachedAt: Date.now() });
}
function recallPOS() {
  const snapshot = getLocal('pos-snapshot', null);
  if (!snapshot?.cachedAt || Date.now() - snapshot.cachedAt > 8 * 3600000) return null;
  return { ...snapshot, offline: true };
}
function initializePOS() {
  if (pos.owner === vm.user.id) return;
  Object.assign(pos, { owner: vm.user.id, cart: [], member: null, voucher: '', points: 0, category: '', search: '', method: 'cash' },
    getLocal('cart', {}));
}
function persistCart() {
  const { cart, member, voucher, points } = pos;
  setLocal('cart', { cart, member, voucher, points });
}
function clearCart() {
  Object.assign(pos, { cart: [], member: null, voucher: '', points: 0 });
  persistCart();
}
const posOffline = () => Boolean(vm.data?.offline || !navigator.onLine);
const cartInput = () => ({ cart: pos.cart, member: pos.member?.id || '', voucher: pos.voucher, points: pos.points });
const queueRows = () => getLocal('offline-orders', []);
const productBy = key => vm.data.products.find(row => row.id === key);

function categoryMatch(product, target, data = vm.data) {
  let key = product.category;
  for (let index = 0; key && index < 3; index++) {
    const row = data.categories.find(item => item.id === key);
    if (!row || row.status !== 'active') return false;
    if (key === target) return true;
    key = row.parent;
  }
  return false;
}

function offlineQuote() {
  if (pos.member || pos.voucher || pos.points) throw new Error('Giao dịch ngoại tuyến chỉ tính tiền mặt, không dùng hội viên hoặc voucher.');
  const data = vm.data;
  const reserved = {};
  for (const item of queueRows()) {
    for (const line of item.invoice.lines) reserved[line.lot] = (reserved[line.lot] || 0) + line.base;
  }
  const lines = [];
  for (const entry of pos.cart) {
    const product = productBy(entry.product);
    const unit = product.units.find(row => row.barcode === entry.barcode);
    const cross = data.crossRules.find(row => row.id === entry.cross && pos.cart.some(item => item.product === row.anchor));
    let remaining = entry.quantity * unit.factor;
    const lots = data.lots.filter(lot => lot.product === product.id && (!entry.lot || lot.id === entry.lot) && dueDays(lot.expiry) > 0)
      .sort((a, b) => a.expiry.localeCompare(b.expiry) || a.id.localeCompare(b.id));
    for (const lot of lots) {
      const taking = Math.round(Math.min(remaining, lot.floor - (reserved[lot.id] || 0)) * 1000) / 1000;
      if (taking <= 0) continue;
      reserved[lot.id] = (reserved[lot.id] || 0) + taking;
      const matches = product.markdown ? data.markdowns.filter(rule => rule.product === product.id ||
        rule.category && categoryMatch(product, rule.category)) : [];
      const pricing = matches.map(rule => {
        const band = rule.bands.find(row => row.from <= dueDays(lot.expiry) && row.to >= dueDays(lot.expiry));
        const price = band ? Math.min(unit.price, Math.max(rule.floor * unit.factor, Math.round(unit.price * (1 - band.rate / 100)))) : unit.price;
        return { rule, band, price };
      }).filter(row => row.band).sort((a, b) => Number(Boolean(b.rule.product)) - Number(Boolean(a.rule.product)) || a.price - b.price)[0];
      const price = Math.min(unit.price, pricing?.price ?? unit.price, cross?.price ?? unit.price);
      const quantity = taking / unit.factor;
      const gross = Math.round(quantity * unit.price);
      const total = Math.round(quantity * price);
      lines.push({ product: product.id, name: product.name, lot: lot.id, unit: unit.name, quantity, base: taking, gross, price, total, listPrice: unit.price,
        markdown: pricing && price === pricing.price ? gross - total : 0,
        crossDiscount: cross && (!pricing || price < pricing.price) ? gross - total : 0,
        stack: !pricing?.band && price === unit.price || pricing?.rule.priority === 'stack' });
      remaining = Math.round((remaining - taking) * 1000) / 1000;
      if (!remaining) break;
    }
    if (remaining > 0) throw new Error('Tồn quầy đã lưu không đủ cho ' + product.name + '.');
  }
  let subtotal = totalOf(lines, line => line.total);
  let promo = 0;
  let selected = null;
  let additionalSavings = 0;
  const campaigns = (data.promotions || []).filter(row => !row.tier && row.start <= localDay() && row.end >= localDay())
    .sort((a, b) => (a.priority || 1) - (b.priority || 1));
  for (const rule of campaigns) {
    const matching = lines.filter(line => (!rule.sku?.length || rule.sku.includes(line.product)) &&
      !rule.excluded?.includes(line.product) && (!rule.category || categoryMatch(productBy(line.product), rule.category)));
    const replaces = matching.filter(line => !line.stack);
    const removed = totalOf(replaces, line => line.gross - line.total);
    const eligible = totalOf(matching, line => line.stack ? line.total : line.gross);
    const basis = rule.type === 'gift' ? subtotal : subtotal + removed;
    if (basis < rule.min) continue;
    if (!eligible) continue;
    const pendingBudget = totalOf(queueRows().filter(item => item.invoice.promotion === rule.id), item => item.invoice.budgetCost);
    if (rule.type === 'gift') {
      const product = productBy(rule.gift);
      const unit = product?.units[0];
      const lot = unit && data.lots.filter(row => row.product === rule.gift && dueDays(row.expiry) > 0 &&
        row.floor - (reserved[row.id] || 0) >= unit.factor).sort((a, b) => a.expiry.localeCompare(b.expiry))[0];
      const pendingGifts = queueRows().filter(item => item.invoice.promotion === rule.id && item.invoice.giftDiscount).length;
      if (!selected && lot && rule.gifted + pendingGifts < rule.giftCap && rule.used + pendingBudget + unit.price <= rule.budget) {
        selected = { rule, cost: unit.price, gift: { product: product.id, name: product.name, lot: lot.id,
          unit: unit.name, quantity: 1, base: unit.factor, price: 0, gross: unit.price, total: 0, gift: true } };
      }
    } else {
      const discount = Math.min(eligible, Math.round(rule.type === 'percent' ? eligible * rule.value / 100 : rule.value));
      if (discount - removed > additionalSavings && rule.used + pendingBudget + discount <= rule.budget) {
        promo = discount;
        additionalSavings = discount - removed;
        selected = { rule, cost: discount, replaces };
      }
    }
  }
  if (selected?.gift) lines.push(selected.gift);
  for (const row of selected?.replaces || []) {
    subtotal += row.gross - row.total;
    Object.assign(row, { price: row.listPrice, total: row.gross, markdown: 0, crossDiscount: 0 });
  }
  return { total: subtotal - promo, gross: totalOf(lines, row => row.gross), promo, lines,
    markdown: totalOf(lines, row => row.markdown || 0), crossDiscount: totalOf(lines, row => row.crossDiscount || 0),
    promotion: selected?.rule.id || '', budgetCost: selected?.cost || 0, giftDiscount: selected?.gift ? selected.cost : 0, offline: true };
}

function itemAdd(product, barcode, { lot = '', cross = '', quantity = 1 } = {}) {
  if (!vm.data.shift) return toast('Mở ca bán hàng trước khi thêm sản phẩm.', 'error');
  const unit = product.units.find(row => row.barcode === barcode);
  const inCart = totalOf(pos.cart.filter(row => row.product === product.id), row => {
    const chosen = product.units.find(item => item.barcode === row.barcode);
    return row.quantity * chosen.factor;
  });
  const max = lot ? vm.data.lots.find(row => row.id === lot)?.floor ?? 0 : product.available;
  const lotReserved = lot ? totalOf(pos.cart.filter(row => row.lot === lot), row => row.quantity * product.units.find(item => item.barcode === row.barcode).factor) : 0;
  if (inCart + quantity * unit.factor > product.available + .0001 || lot && lotReserved + quantity * unit.factor > max + .0001) {
    return toast('Lượng yêu cầu vượt tồn quầy khả dụng của ' + product.name + '.', 'error');
  }
  const row = pos.cart.find(item => item.barcode === barcode && item.lot === lot && item.cross === cross);
  if (row) row.quantity = Math.round((row.quantity + quantity) * 1000) / 1000;
  else pos.cart.push({ product: product.id, barcode, lot, cross, quantity });
  pos.search = '';
  persistCart();
  paint();
  document.querySelector('#pos-search')?.focus();
}

function posPick(product) {
  const lots = vm.data.lots.filter(row => row.product === product.id && dueDays(row.expiry) > 0 && row.floor > 0)
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
  modal(product.name, fields(drop('Đơn vị bán', 'barcode', product.units.map(unit => [unit.barcode, unit.name + ' · ' + currency(unit.price)])),
    number('Số lượng / trọng lượng', 'quantity', 1, .001, .001),
    drop('Lô xuất bán', 'lot', optionsOf(lots, 'Tự chọn lô theo FEFO', row => row.id + ' · EXP ' + dateFmt(row.expiry) + ' · còn ' + vn(row.floor)), '', false)),
  { footer: submitLabel('Thêm vào giỏ'), onSubmit(values) {
    dialog.close();
    itemAdd(product, values.barcode, { lot: values.lot, quantity: Number(values.quantity) });
  } });
}

function posItemSearch(query, data) {
  const term = query.trim().toUpperCase();
  const lot = data.lots.find(row => row.id === term);
  if (lot) return { product: productBy(lot.product), lot: lot.id };
  const exact = data.products.find(row => row.id === term || row.plu === term || row.units.some(unit => unit.barcode === term));
  if (exact) return { product: exact, barcode: exact.units.find(unit => unit.barcode === term)?.barcode };
  const weighted = /^2(\d{4})(\d{5})\d{3}$/.exec(term);
  if (weighted) {
    const product = data.products.find(row => row.plu === 'PLU' + weighted[1] && fold(row.units[0].name) === 'kg');
    const quantity = Number(weighted[2]) / 1000;
    if (product && quantity > 0) return { product, quantity };
  }
  return null;
}

function posCatalog(data) {
  const matching = data.products.filter(row => (!pos.category || categoryMatch(row, pos.category, data)) &&
    includes([row.name, row.id, row.plu, ...row.units.map(unit => unit.barcode)].join(' '), pos.search));
  if (!matching.length) return table([], [], { empty: 'Không tìm thấy sản phẩm phù hợp' });
  return renderTemplate('pos-products', { products: matching.map(row => renderTemplate('pos-product', {
    id: row.id, disabled: !data.shift || row.available <= 0, emoji: row.emoji, name: row.name,
    price: currency(row.units[0].price), available: vn(row.available)
  })).join('') });
}

function cartView(data) {
  const base = totalOf(pos.cart, row => {
    const product = productBy(row.product);
    return (product?.units.find(unit => unit.barcode === row.barcode)?.price || 0) * row.quantity;
  });
  const suggestions = data.crossRules.filter(rule => pos.cart.some(row => row.product === rule.anchor) &&
    !pos.cart.some(row => row.product === rule.product) && productBy(rule.product)?.available > 0).sort((a, b) => a.priority - b.priority);
  const products = pos.cart.map((row, i) => {
    const product = productBy(row.product);
    const unit = product?.units.find(unit => unit.barcode === row.barcode);
    const name = product?.name || row.product;
    return renderTemplate('cart-line', {
      index: i, quantity: row.quantity, name,
      product: nameCell(name, (unit?.name || '') + ' · ' + currency(unit?.price) +
        (row.lot ? ' · ' + row.lot : '') + (row.cross ? ' · Giá bán chéo' : ''))
    });
  }).join('');
  const crossSell = suggestions.length ? renderTemplate('cart-suggestions', { items: suggestions.map(row =>
    renderTemplate('cart-suggestion', { id: row.id, name: productBy(row.product).name, price: currency(row.price) })
  ).join('') }) : '';
  return renderTemplate('cart-content', {
    products: products || renderTemplate('cart-empty'), crossSell,
    member: pos.member ? nameCell(pos.member.name, (pos.member.tier || '') + ' · ' + vn(pos.member.points) + ' điểm') : '',
    hideMember: !pos.member, hideOnline: posOffline(), total: currency(base),
    memberFields: posOffline() ? '' : renderTemplate('cart-member-fields', {
      voucher: pos.voucher, pointsField: pos.member ? renderTemplate('cart-points-field', { points: pos.points }) : ''
    })
  });
}

screens.pos = {
  render(data, view) {
    initializePOS();
    const queue = queueRows();
    return renderTemplate('pos-screen', {
      heading: standardHead(view, renderTemplate('pos-actions', {
        shift: data.shift ? 'Ca ' + data.shift.id : 'Mở ca bán hàng', held: data.held.length, queued: queue.length,
        hideHeld: posOffline(), hideSync: !queue.length
      })),
      shiftWarning: !data.shift ? renderTemplate('pos-no-shift') : '',
      offlineWarning: posOffline() ? renderTemplate('pos-offline') : '',
      queueWarning: queue.length ? renderTemplate('pos-queued', { count: queue.length }) : '',
      catalog: renderTemplate('pos-catalog', {
        search: pos.search, products: posCatalog(data),
        categories: data.categories.filter(row => !row.parent && row.status === 'active').map(row => option(row.id, row.name, pos.category === row.id)).join('')
      }),
      cart: cartView(data), count: pos.cart.length, hideCartLink: !pos.cart.length,
      shiftStatus: pill(data.shift ? 'active' : 'inactive', data.shift ? 'Ca đang mở' : 'Chưa mở ca')
    });
  },
  bind(root) {
    const data = vm.data;
    const products = root.querySelector('#pos-products');
    const filter = root.querySelector('#pos-category');
    const search = root.querySelector('#pos-search');
    const cartJump = root.querySelector('#go-cart');
    if (cartJump) cartJump.onclick = event => {
      event.preventDefault();
      root.querySelector('#pos-cart').scrollIntoView({ block: 'start' });
      cartJump.hidden = true;
    };
    let estimateTimer;
    let version = 0;
    const estimate = () => {
      const target = root.querySelector('#live-pricing');
      if (!target || !pos.cart.length || !data.shift) return;
      clearTimeout(estimateTimer);
      const refresh = ++version;
      estimateTimer = setTimeout(async () => {
        try {
          const value = posOffline() ? offlineQuote() : await action('pos.quote', cartInput());
          if (!target.isConnected || refresh !== version) return;
          const labels = [['Dynamic Markdown', value.markdown], ['Bán chéo', value.crossDiscount],
            [value.promotionName || 'Khuyến mãi', value.promo || value.giftDiscount], ['E-Voucher', value.voucherDiscount], ['Điểm', value.pointDiscount]];
          target.innerHTML = labels.filter(([, discount]) => discount > 0)
            .map(([label, discount]) => renderTemplate('price-line', { tone: 'saving', label, amount: '−' + currency(discount) })).join('') +
            renderTemplate('cart-total', { total: currency(value.total) });
        } catch (error) {
          if (!target.isConnected || refresh !== version) return;
          target.innerHTML = info(error.message, 'warning');
        }
      }, 190);
    };
    estimate();
    const update = () => { products.innerHTML = posCatalog(data); };
    search.oninput = () => { pos.search = search.value; update(); };
    filter.onchange = () => { pos.category = filter.value; update(); };
    search.onkeydown = event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const entry = posItemSearch(search.value, data);
      if (entry?.product) return itemAdd(entry.product, entry.barcode || entry.product.units[0].barcode, entry);
      const only = products.querySelectorAll('[data-product]:not(:disabled)');
      if (only.length === 1) only[0].click();
      else toast('Không nhận diện được mã. Hãy chọn sản phẩm trong kết quả tìm kiếm.', 'error');
    };
    products.onclick = event => {
      const key = event.target.closest('[data-product]')?.dataset.product;
      if (key) posPick(productBy(key));
    };
    root.querySelectorAll('[data-remove]').forEach(node => node.onclick = () => {
      pos.cart.splice(Number(node.dataset.remove), 1);
      persistCart();
      paint();
    });
    root.querySelectorAll('[data-qty]').forEach(node => node.onchange = () => {
      const index = Number(node.dataset.qty);
      if (!node.checkValidity()) { node.reportValidity(); return; }
      pos.cart[index].quantity = Number(node.value);
      persistCart();
      paint();
    });
    root.querySelectorAll('[data-cross]').forEach(node => node.onclick = () => {
      const row = data.crossRules.find(item => item.id === node.dataset.cross);
      const product = productBy(row.product);
      itemAdd(product, product.units[0].barcode, { cross: row.id });
    });
    const points = root.querySelector('[name=pos-points]');
    const voucher = root.querySelector('[name=pos-voucher]');
    if (points) points.oninput = () => { pos.points = Number(points.value); persistCart(); estimate(); };
    if (voucher) voucher.oninput = () => { pos.voucher = voucher.value.trim().toUpperCase(); persistCart(); estimate(); };
    const member = root.querySelector('[name=pos-member]');
    if (member) member.onkeydown = event => { if (event.key === 'Enter') void screens.pos.handlers.member().catch(error => toast(error.message, 'error')); };
  },
  handlers: {
    async member() {
      const key = document.querySelector('[name=pos-member]').value.trim();
      if (!key) return toast('Nhập số điện thoại hoặc mã thẻ hội viên.', 'error');
      pos.member = await action('pos.member', { key });
      pos.points = 0;
      persistCart();
      paint();
    },
    removeMember() { pos.member = null; pos.points = 0; persistCart(); paint(); },
    async pay() {
      if (!pos.cart.length) return toast('Thêm ít nhất một sản phẩm để tính tiền.', 'error');
      const input = cartInput();
      let pricing;
      try { pricing = posOffline() ? offlineQuote() : await action('pos.quote', input); }
      catch (error) {
        if (error.status || !recallPOS()) throw error;
        vm.data = recallPOS();
        pricing = offlineQuote();
      }
      checkoutDialog(input, pricing);
    },
    async hold() {
      if (!pos.cart.length) return toast('Giỏ hàng đang trống.', 'error');
      await action('pos.hold', cartInput());
      clearCart();
      toast('Đã treo đơn.');
      await route({ preserve: true });
    },
    cancel() {
      if (!pos.cart.length) return toast('Giỏ hàng đang trống.', 'error');
      modal('Hủy giỏ hàng', fields(textArea('Lý do hủy', 'reason')), { footer: submitLabel('Xác nhận hủy'), onSubmit: async values => {
        await action('pos.cancel', { ...cartInput(), ...values });
        clearCart();
        dialog.close();
        toast('Đã hủy giỏ hàng.');
        paint();
      } });
    },
    held() {
      const orders = vm.data.held;
      modal('Đơn hàng đang treo', table(['Đơn', 'Giờ lưu', 'Tạm tính', ''], orders.map((row, index) => [
        code(row.id), esc(timeFmt(row.date)), moneyCell(row.total), renderTemplate('held-order-actions', { index })
      ])), { size: 'wide-dialog', onOpen(node) {
        node.querySelectorAll('[data-restore]').forEach(element => element.onclick = async () => {
          if (pos.cart.length) return toast('Hãy thanh toán, treo hoặc hủy giỏ hiện tại trước.', 'error');
          try {
            const order = await action('pos.release', { id: orders[Number(element.dataset.restore)].id });
            let member = null;
            if (order.member) member = await action('pos.member', { key: order.member }).catch(() => ({ id: order.member, name: order.member }));
            Object.assign(pos, { cart: order.cart, member, points: order.points, voucher: order.voucher });
            persistCart();
            dialog.close();
            await route({ preserve: true });
          } catch (error) { toast(error.message, 'error'); }
        });
        node.querySelectorAll('[data-cancel-held]').forEach(element => element.onclick = () => {
          confirmAction('Hủy đơn treo', 'Đơn treo sẽ được ghi nhận hủy trong nhật ký.',
            'pos.release', { id: orders[Number(element.dataset.cancelHeld)].id, cancel: true }, { reason: 'Lý do hủy', label: 'Xác nhận hủy' });
        });
      } });
    },
    async sync() {
      if (posOffline()) return toast('Kết nối lại với máy chủ để đồng bộ.', 'error');
      await syncQueue(true);
    }
  }
};

function checkoutDialog(input, pricing) {
  const offline = pricing.offline === true;
  let method = 'cash';
  const clientRef = crypto.randomUUID();
  const ref = 'DEMO-' + clientRef.slice(0, 8).toUpperCase();
  const choices = offline ? ['cash'] : Object.keys(methodName);
  const lines = table(['Sản phẩm / lô', 'Số lượng', 'Giá tính', 'Thành tiền'], pricing.lines.map(line => [
    nameCell(line.name, line.lot + (line.gift ? ' · Quà tặng' : line.markdown ? ' · Dynamic Markdown' : line.crossDiscount ? ' · Bán chéo' : '')),
    vn(line.quantity) + ' ' + esc(line.unit), currency(line.price), moneyCell(line.total)
  ]));
  const discounts = [['Giá niêm yết', pricing.gross], ['Dynamic Markdown', -pricing.markdown], ['Bán chéo', -pricing.crossDiscount],
    ['Khuyến mãi', -pricing.promo], ['Quà tặng', -pricing.giftDiscount], ['E-Voucher', -pricing.voucherDiscount], ['Cấn trừ điểm', -pricing.pointDiscount]];
  const content = renderTemplate('checkout', {
    lines, total: currency(pricing.total),
    discounts: discounts.filter(([, value], index) => index === 0 || value).map(([label, value]) =>
      renderTemplate('price-line', { tone: value < 0 ? 'saving' : '', label, amount: currency(value) })).join(''),
    choices: choices.map(key => renderTemplate('payment-choice', {
      key, pressed: String(key === 'cash'), label: methodName[key],
      icon: icon(({ cash: 'money', qr: 'qr', card: 'card', wallet: 'bag' })[key], 17)
    })).join('')
  });
  modal(offline ? 'Thanh toán tiền mặt ngoại tuyến' : 'Thanh toán hóa đơn', content, {
    size: 'wide-dialog', footer: submitLabel(offline ? 'Lưu hóa đơn tạm' : 'Xác nhận thanh toán'),
    onOpen(node) {
      const box = node.querySelector('#payment-detail');
      const update = () => {
        node.querySelectorAll('[data-method]').forEach(button => {
          button.setAttribute('aria-pressed', String(button.dataset.method === method));
          button.classList.toggle('primary', button.dataset.method === method);
        });
        if (method === 'cash') {
          box.innerHTML = fields(number('Tiền khách đưa', 'tendered', pricing.total, pricing.total),
            field('Tiền thừa', 'change', { readonly: true, value: currency(0) }));
          box.querySelector('[name=tendered]').oninput = event => {
            box.querySelector('[name=change]').value = currency(Math.max(0, Number(event.target.value) - pricing.total));
          };
        } else {
          box.innerHTML = info('Thanh toán ' + methodName[method] + ' mô phỏng. Không chuyển tiền thật.') +
            detailPairs([['Mã giao dịch mẫu', ref], ['Số tiền', currency(pricing.total)]]) +
            fields(field('Xác nhận giao dịch mẫu thành công', 'confirmed', { type: 'checkbox', full: true }));
        }
      };
      node.querySelectorAll('[data-method]').forEach(button => button.onclick = () => { method = button.dataset.method; update(); });
      update();
    },
    async onSubmit(values) {
      if (method !== 'cash' && values.confirmed !== 'on') throw new Error('Xác nhận trạng thái giao dịch mô phỏng trước khi hoàn tất.');
      const request = { ...input, clientRef, method, tendered: values.tendered, reference: method === 'cash' ? '' : ref,
        expected: pricing.total, signature: pricing.signature, offline };
      let invoice;
      if (offline) {
        const tendered = Number(values.tendered);
        invoice = { ...pricing, status: 'offline', method, cashier: vm.user.id, shift: vm.data.shift.id, date: new Date().toISOString(),
          id: 'TAM-' + clientRef.slice(0, 8).toUpperCase(), tendered, change: tendered - pricing.total };
        Object.assign(request, { shift: invoice.shift, occurredAt: invoice.date });
        if (!setLocal('offline-orders', [...queueRows(), { request, invoice }])) throw new Error('Không lưu được giao dịch. Hãy kiểm tra dung lượng trình duyệt.');
      } else invoice = await action('pos.checkout', request);
      clearCart();
      dialog.close();
      if (offline) paint(); else await route({ preserve: true });
      toast(offline ? 'Đã lưu hóa đơn tạm để đồng bộ.' : 'Thanh toán thành công.');
      docDialog('Hóa đơn ' + invoice.id, invoiceDetail(invoice));
    }
  });
}

async function syncQueue(manual = false) {
  if (pos.syncing || !can('pos') || !navigator.onLine || !queueRows().length) return;
  pos.syncing = true;
  try {
    const pending = queueRows();
    while (pending.length) {
      const first = pending[0];
      await action('pos.checkout', first.request);
      pending.shift();
      if (!setLocal('offline-orders', pending)) throw new Error('Không cập nhật được hàng đợi trên máy.');
    }
    if (vm.page === 'pos') await route({ preserve: true });
    toast('Đã đồng bộ giao dịch ngoại tuyến.');
  } catch (error) {
    if (manual) {
      const pending = queueRows();
      modal('Giao dịch chờ rà soát', info(error.message, 'warning') +
        table(['Mã tạm', 'Thời gian', 'Tổng cộng'], pending.map(row => [
          code(row.invoice.id), nameCell(dateFmt(row.invoice.date), timeFmt(row.invoice.date)), moneyCell(row.invoice.total)
        ])), { footer: renderTemplate('offline-export'), onOpen(node) {
        node.querySelector('#export-offline').onclick = () => csv('greenmart-giao-dich-cho-dong-bo', ['Mã tạm', 'Thời điểm', 'Tổng tiền'],
          pending.map(row => [row.invoice.id, row.invoice.date, row.invoice.total]));
      } });
    }
  } finally { pos.syncing = false; }
}
window.addEventListener('online', () => {
  if (vm.page === 'pos') void route({ preserve: true }).then(() => syncQueue());
  else if (can('pos')) void syncQueue();
});
window.addEventListener('offline', () => {
  if (vm.page !== 'pos' || !recallPOS()) return;
  vm.data = recallPOS();
  paint();
});

function invoiceDetail(row) {
  return detailPairs([['Số hóa đơn', row.id], ['Ngày lập', dateFmt(row.date) + ' ' + timeFmt(row.date)],
    ['Thu ngân', row.cashier], ['Ca', row.shift], ['Thanh toán', methodName[row.method]], ['Hội viên', row.memberName || row.member || 'Khách lẻ'],
    ...(row.offline ? [['Chế độ', row.status === 'offline' ? 'Hóa đơn tạm · Chờ đồng bộ' : 'POS ngoại tuyến · Đã đồng bộ']] : [])]) +
    table(['Sản phẩm', 'Lô', 'Số lượng', 'Đơn giá', 'Thành tiền'], row.lines.map(line => [nameCell(line.name, line.gift ? 'Quà tặng' : ''),
      code(line.lot), vn(line.quantity) + ' ' + esc(line.unit), currency(line.price), moneyCell(line.total)])) +
    detailPairs([['Tiền hàng', currency(row.gross)], ['Giảm giá', currency(row.gross - row.total)], ['Tổng phải trả', currency(row.total)],
      ['Tiền khách đưa', row.tendered === undefined ? '—' : currency(row.tendered)], ['Tiền thừa', currency(row.change)],
      ['Điểm đã tích', vn(row.earned)], ['Mã giao dịch', row.reference || '—']]);
}

screens.invoices = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.rows, (row, i) =>
        [code(row.id), nameCell(dateFmt(row.date), timeFmt(row.date)), esc(row.cashier), nameCell(methodName[row.method], row.offline ? 'Giao dịch ngoại tuyến' : ''),
          moneyCell(row.total), pill(row.status), rowButton('Xem hóa đơn', 'detail', i)],
      { search: row => [row.id, row.cashier, row.memberName, row.member, methodName[row.method], dateFmt(row.date)].join(' ') });
  },
  handlers: { detail(i) { const row = vm.data.rows[i]; docDialog('Hóa đơn ' + row.id, invoiceDetail(row)); } }
};

screens.returns = {
  render(data, view) {
    return standardHead(view) +
      info('Đổi trả theo hóa đơn đã thanh toán trong 7 ngày. Quản lý phê duyệt trước khi thu ngân thực hiện hoàn tiền hoặc đổi hàng.') +
      gridTable(view, data.rows, (row, i) =>
        [code(row.id), code(row.invoice), nameCell(row.name, 'SL ' + vn(row.quantity)), esc(row.flow === 'exchange' ? 'Đổi hàng' : 'Hoàn tiền'),
          moneyCell(row.refund), pill(row.status), rowLinks(rowButton('Biên lai', 'detail', i),
            row.status === 'pending' && canBtn('returns.approve', 'Xét duyệt', 'approve', i),
            row.status === 'approved' && canBtn('returns.create', 'Thực hiện', 'complete', i))],
      { filter: ['pending', 'approved', 'done', 'rejected'] });
  },
  handlers: {
    async create() {
      const invoices = vm.data.invoices;
      const products = can('pos') ? (await api('view/pos')).products : [];
      ask('Lập phiếu đổi trả', fields(drop('Hóa đơn gốc', 'invoice', optionsOf(invoices, 'Chọn mã hóa đơn', row => row.id + ' · ' + dateFmt(row.date)),
        invoices[0]?.id), drop('Mặt hàng cần trả', 'index', []), number('Số lượng trả', 'quantity', 1, .001, .001),
      drop('Tình trạng', 'condition', [['resell', 'Nguyên vẹn / bán lại'], ['damaged', 'Không thể bán lại']]),
      drop('Hình thức', 'flow', [['refund', 'Trả hàng / hoàn tiền'], ['exchange', 'Đổi sang hàng khác']]), textArea('Lý do', 'reason')) +
        renderTemplate('exchange-fields', { fields: fields(drop('Sản phẩm đổi', 'replacement', productOptions(products), '', false),
          number('Số lượng hàng đổi', 'replacementQuantity', 1, .001, .001)) }),
      'returns.create', values => values, { size: 'wide-dialog', label: 'Trình phê duyệt', onOpen(node) {
        const invoice = node.querySelector('[name=invoice]');
        const items = node.querySelector('[name=index]');
        const flow = node.querySelector('[name=flow]');
        const refresh = () => {
          const selected = invoices.find(row => row.id === invoice.value);
          items.innerHTML = selected ? selected.lines.map((row, index) => row.gift ? '' : option(index, row.name + ' · SL ' + vn(row.quantity) + ' · ' + row.lot)).join('') : option('', 'Chọn hóa đơn');
        };
        invoice.onchange = refresh;
        flow.onchange = () => { node.querySelector('#exchange-fields').hidden = flow.value !== 'exchange'; };
        refresh();
      } });
    },
    detail(i) {
      const row = vm.data.rows[i];
      docDialog('Biên lai đổi trả ' + row.id, detailPairs([['Hóa đơn gốc', row.invoice], ['Sản phẩm', row.name], ['Lô', row.lot], ['Số lượng', vn(row.quantity)],
        ['Tiền hoàn gốc', currency(row.refund)], ['Lý do', row.reason], ['Trạng thái', statusNames[row.status]], ['Người duyệt', row.reviewer],
        ...(row.flow === 'exchange' ? [['Hóa đơn đổi', row.exchangeInvoice || '—'], ['Chênh lệch', row.difference === undefined ? '—' : currency(row.difference)]] : [])]));
    },
    approve(i) { decisionForm('Duyệt đổi trả ' + vm.data.rows[i].id, 'returns.approve', vm.data.rows[i].id); },
    complete(i) {
      const row = vm.data.rows[i];
      const content = info('Giá trị hoàn theo hóa đơn gốc · ' + currency(row.refund)) +
        (row.flow === 'exchange' ? fields(number('Chênh lệch (âm nếu hoàn cho khách)', 'difference', 0, -1e12)) : '');
      ask('Thực hiện ' + row.id, content, 'returns.complete', values => ({ id: row.id, ...values }), { label: 'Xác nhận hoàn tất' });
    }
  }
};

const denominations = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100];
screens.shifts = {
  render(data, view) {
    return standardHead(view) +
      gridTable(view, data.rows, (row, i) =>
        [code(row.id), esc(row.cashier), nameCell(dateFmt(row.date), timeFmt(row.date)), moneyCell(row.expected),
          row.actual === undefined ? '—' : currency(row.actual), row.difference === undefined ? '—' : currency(row.difference), pill(row.status,
            row.status === 'pending' ? 'Chờ bàn giao' : undefined), rowLinks(rowButton('Z-Report', 'report', i),
          ['open', 'recount'].includes(row.status) && canBtn('shifts.operate', 'Đóng ca', 'close', i),
          row.status === 'pending' && canBtn('shifts.reconcile', 'Đối soát', 'reconcile', i))], { filter: ['open', 'pending', 'recount', 'closed'] });
  },
  handlers: {
    open() { ask('Mở ca bán hàng', fields(number('Quỹ tiền mặt đầu ca', 'opening', 2000000)), 'shifts.open', values => values, { label: 'Xác nhận mở ca' }); },
    close(i) {
      const row = vm.data.rows[i];
      if (queueRows().length) return toast('Cần đồng bộ giao dịch ngoại tuyến trước khi đóng ca.', 'error');
      ask('Kiểm đếm cuối ca ' + row.id, detailPairs([['Tiền lý thuyết', currency(row.expected)]]) +
        fields(number('Tiền mặt thực đếm', 'actual', row.actual ?? row.expected), textArea('Giải trình khi lệch két', 'reason', row.reason, false)) +
        renderTemplate('denomination-fields', { fields: fields(...denominations.map(value => number(currency(value), 'denom-' + value, 0))) }), 'shifts.close',
      values => ({ id: row.id, ...values }), { label: 'Gửi bàn giao', onOpen(node) {
        node.querySelectorAll('[name^=denom-]').forEach(input => input.oninput = () => {
          node.querySelector('[name=actual]').value = denominations.reduce((sum, value) => sum + value * Number(node.querySelector('[name=denom-' + value + ']').value), 0);
        });
      } });
    },
    reconcile(i) { decisionForm('Đối soát ca ' + vm.data.rows[i].id, 'shifts.reconcile', vm.data.rows[i].id,
      [['closed', 'Xác nhận nhận bàn giao'], ['recount', 'Yêu cầu kiểm đếm lại']]); },
    report(i) {
      const row = vm.data.rows[i];
      docDialog('Z-Report ' + row.id, detailPairs([['Thu ngân', row.cashier], ['Mở ca', dateFmt(row.date) + ' ' + timeFmt(row.date)],
        ['Trạng thái', statusNames[row.status]], ['Tiền đầu ca', currency(row.opening)], ['Két lý thuyết', currency(row.expected)],
        ['Két thực đếm', row.actual === undefined ? '—' : currency(row.actual)], ['Chênh lệch', row.difference === undefined ? '—' : currency(row.difference)],
        ['Giao dịch', vn(row.transactions)], ['Điểm đã cấn trừ', currency(row.pointDiscount)], ['Giải trình', row.reason || '—'],
        ['Kế toán đối soát', row.reconciledBy || '—'], ['Ghi chú đối soát', row.reconcileNote || '—']]) +
        table(['Kênh thanh toán', 'Số tiền thu'], Object.entries(row.totals).map(([key, value]) => [esc(methodName[key]), moneyCell(value)])));
    }
  }
};
