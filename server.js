const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { roles, countPermissionRoles, demo, demoPassword, passwordHash, verifyPassword, openStore, id, now, day } = require('./store');
const { actions, views, check } = require('./operations');

const staticFiles = {
  '/': ['index.html', 'text/html'], '/styles.css': ['styles.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'], '/screens.js': ['screens.js', 'text/javascript'],
  '/workflows.js': ['workflows.js', 'text/javascript'],
  '/pos.js': ['pos.js', 'text/javascript'], '/sw.js': ['sw.js', 'text/javascript']
};
const store = openStore();
const sessions = new Map();
const fallbackHash = passwordHash(randomBytes(32).toString('hex'));
const attempts = new Map();
const ttl = 8 * 60 * 60 * 1000;
const readOnly = new Set(['pos.quote', 'pos.member', 'markdown.preview']);

function body(req) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes <= 256 * 1024) chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        check(bytes <= 256 * 1024, 'Dữ liệu gửi lên quá lớn.', 413);
        const value = JSON.parse(Buffer.concat(chunks).toString() || '{}');
        check(value && typeof value === 'object' && !Array.isArray(value), 'Dữ liệu gửi lên không hợp lệ.');
        resolve(value);
      } catch (error) {
        reject(error.status ? error : Object.assign(new Error('JSON không hợp lệ.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

const tokenOf = req => req.headers.cookie?.match(/(?:^|;\s*)qlst_session=([a-f0-9]+)/)?.[1];
const cookie = (token, age, req) => 'qlst_session=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age +
  (req.socket.encrypted ? '; Secure' : '');
const sessionView = user => ({ id: user.id, name: user.name, role: user.role, roleName: roles[user.role],
  permissions: store.data.permissions[user.role] });

function snapshot(data, record) {
  for (const rows of Object.values(data)) {
    if (!Array.isArray(rows)) continue;
    const item = rows.find(row => row.id === record);
    if (item) {
      const { hash, ...safe } = item;
      return safe;
    }
  }
  return null;
}

function audit(data, previous, action, result, user, ip) {
  data.audit.unshift({
    id: id('LOG'), date: now(), action, record: result.id || '', by: user.id, ip,
    old: result.previousPermissions || snapshot(previous, result.id),
    next: Object.fromEntries(Object.entries(result).filter(([key]) => key !== 'previousPermissions'))
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'");
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const token = tokenOf(req);
    const session = sessions.get(token);
    const user = session?.expires > Date.now() && store.data.users.find(row => row.id === session.user && row.status === 'active' && row.hash === session.hash);
    const ip = req.socket.remoteAddress;
    if (!pathname.startsWith('/api/')) {
      const file = Object.hasOwn(staticFiles, pathname) ? staticFiles[pathname] : null;
      if (!file || !['GET', 'HEAD'].includes(req.method)) return send(res, 404, { error: 'Không tìm thấy trang.' });
      res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(path.join(__dirname, 'public', file[0])));
      return;
    }
    if (req.method === 'POST') {
      check(!(req.headers['sec-fetch-site'] === 'cross-site' ||
        req.headers.origin && new URL(req.headers.origin).host !== req.headers.host), 'Nguồn yêu cầu không hợp lệ.', 403);
    }
    if (pathname === '/api/demo' && req.method === 'GET') {
      return send(res, 200, { accounts: demo.map(([username, role]) => ({ username, role, name: roles[role] })), password: demoPassword });
    }
    if (pathname === '/api/login' && req.method === 'POST') {
      const input = await body(req);
      const username = typeof input.username === 'string' ? input.username.trim().toLowerCase().slice(0, 40) : '';
      const password = typeof input.password === 'string' ? input.password.slice(0, 129) : '';
      const key = ip + '/' + username;
      let tracker = attempts.get(key);
      if (!tracker || tracker.until < Date.now()) tracker = { count: 0, until: Date.now() + 60000 };
      check(tracker.count < 8, 'Bạn đã thử nhiều lần. Hãy thử lại sau một phút.', 429);
      const account = store.data.users.find(row => row.id === username);
      const valid = verifyPassword(password, account?.hash || fallbackHash);
      if (!valid || account?.status !== 'active') {
        tracker.count++;
        attempts.set(key, tracker);
        return send(res, 401, { error: 'Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản đã bị khóa.' });
      }
      attempts.delete(key);
      sessions.delete(token);
      const keySession = randomBytes(32).toString('hex');
      sessions.set(keySession, { user: account.id, hash: account.hash, expires: Date.now() + ttl });
      res.setHeader('Set-Cookie', cookie(keySession, ttl / 1000, req));
      return send(res, 200, sessionView(account));
    }
    if (pathname === '/api/logout' && req.method === 'POST') {
      sessions.delete(token);
      res.setHeader('Set-Cookie', cookie('', 0, req));
      return send(res, 200, { success: true });
    }
    check(user, 'Vui lòng đăng nhập để tiếp tục.', 401);
    if (pathname === '/api/session' && req.method === 'GET') return send(res, 200, sessionView(user));
    const matchView = pathname.match(/^\/api\/view\/([A-Za-z]+)$/);
    if (matchView && req.method === 'GET') {
      const name = matchView[1];
      check(Object.hasOwn(views, name), 'Không tìm thấy chức năng.', 404);
      check(store.data.permissions[user.role].includes(name), 'Vai trò của bạn không có quyền truy cập chức năng này.', 403);
      return send(res, 200, views[name](store.data, user));
    }
    const matchAction = pathname.match(/^\/api\/action\/([A-Za-z]+\.[A-Za-z]+)$/);
    if (matchAction && req.method === 'POST') {
      const name = matchAction[1];
      check(Object.hasOwn(actions, name), 'Không tìm thấy thao tác.', 404);
      const input = await body(req);
      const current = store.data.users.find(row => row.id === user.id && row.status === 'active' && row.hash === session.hash);
      check(current && sessions.has(token), 'Vui lòng đăng nhập để tiếp tục.', 401);
      const action = actions[name];
      const permissions = store.data.permissions[current.role];
      const requiredRole = countPermissionRoles[action.permission];
      check(permissions.includes(name.split('.')[0]) && permissions.includes(action.permission) &&
        (!requiredRole || current.role === requiredRole),
        'Vai trò của bạn không có quyền thực hiện thao tác này.', 403);
      if (readOnly.has(name)) return send(res, 200, action.work(store.data, input, current));
      const next = structuredClone(store.data);
      const result = action.work(next, input, current);
      const previouslyProcessed = name === 'pos.checkout' && store.data.invoices.some(row => row.id === result.id);
      if (!previouslyProcessed) {
        audit(next, store.data, name, result, current, ip);
        store.save(next);
        store.data = next;
      }
      return send(res, 200, result);
    }
    return send(res, 404, { error: 'Không tìm thấy chức năng.' });
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'Có lỗi khi xử lý yêu cầu.' });
  }
});

const cleanup = setInterval(() => {
  for (const [token, session] of sessions) if (session.expires <= Date.now()) sessions.delete(token);
  for (const [key, tracker] of attempts) if (tracker.until <= Date.now()) attempts.delete(key);
}, 60000);
cleanup.unref();

const demandScan = setInterval(() => {
  const today = day();
  const hour = new Date(Date.now() + 7 * 3600000).getUTCHours();
  if (hour < 6 || store.data.lastRopRun === today) return;
  try {
    const data = structuredClone(store.data);
    const system = { id: 'Hệ thống' };
    const result = actions['proposals.generate'].work(data, { scheduled: true }, system);
    audit(data, store.data, 'proposals.generate', result, system, 'Lịch Smart ROP');
    data.lastRopRun = today;
    store.save(data);
    store.data = data;
  } catch (error) { console.error('Smart ROP:', error.message); }
}, 5 * 60000);
demandScan.unref();

const port = Number(process.env.QLST_PORT || 3000);
server.listen(port, '127.0.0.1', () => console.log('GreenMart · http://127.0.0.1:' + server.address().port));
