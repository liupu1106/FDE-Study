#!/usr/bin/env node
/**
 * FDE-Study 本地部署服务器（零依赖，纯 Node 标准库）。
 *
 * 运行：
 *   node server.js            # 默认 http://localhost:4173
 *   node server.js 8080       # 自定义端口
 *   PORT=8080 node server.js  # 或用环境变量
 *
 * 作用：
 *   1) 托管本目录的静态文件（index.html / js / css ...）。
 *   2) 账户鉴权：/api/auth/register|login|logout|me（scrypt 哈希密码 + HMAC 签名 httpOnly cookie 会话，sessionVer 支持无状态登出）。
 *   3) GET  /api/state  → 按当前登录用户返回其进度 data/users/<uid>/state.json，未登录返回 401。
 *   4) POST /api/state  → 把前端发来的全量状态原子写入当前用户的 data/users/<uid>/state.json（tmp+rename 防损坏）。
 *   5) POST /api/asr    → 浏览器录音代理到 DashScope 异步转写（需登录）。
 *
 * 多账户隔离：每个账户进度独立存于 data/users/<uid>/state.json，互不可见；
 * 模型 Key / Base / Model 等配置仅存浏览器 localStorage，绝不经过本服务（隐私隔离）。
 * 进度落服务器磁盘，因此「重启服务器」「重启电脑」「清空浏览器缓存」都不会丢进度。
 *
 * 已部署：Railway（零依赖，自动从 GitHub master 重部署），公网可用但所有读写操作均要求登录鉴权。
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const PUBLIC = __dirname;
// 数据目录：默认在项目 data/；若 Railway 挂载了持久卷（RAILWAY_VOLUME_MOUNT_PATH），用卷内 data/ 保证跨重启不丢同步数据
const VOL = process.env.RAILWAY_VOLUME_MOUNT_PATH || '';
const DATA_DIR = VOL ? path.join(VOL, 'data') : path.join(PUBLIC, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const USERS_DIR = path.join(DATA_DIR, 'users');

// 会话签名密钥：优先环境变量；否则落到磁盘 data/.session_secret，保证重启后会话不失效
const SESSION_SECRET = (() => {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = path.join(DATA_DIR, '.session_secret');
  try { return fs.readFileSync(f, 'utf8').trim(); }
  catch (e) {
    const s = crypto.randomBytes(32).toString('hex');
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(f, s, { mode: 0o600 }); } catch (_) {}
    return s;
  }
})();

const PORT = Number(process.argv[2]) || Number(process.env.PORT) || 4173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json'
};

async function readState() {
  try { return JSON.parse(await fsp.readFile(STATE_FILE, 'utf8')); }
  catch (e) { return null; }
}

async function writeState(obj) {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const tmp = STATE_FILE + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(obj, null, 2), 'utf8');
  await fsp.rename(tmp, STATE_FILE); // 同盘 rename 为原子操作，避免写一半被读到
}

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
// gzip 版 JSON 响应：客户端 Accept-Encoding 含 gzip 且体量大时压缩，跨网络下载降一个数量级（零依赖，浏览器/undici 自动解压）
function sendJSONgzip(res, code, obj, req) {
  const ae = (req && req.headers && (req.headers['accept-encoding'] || '')) || '';
  const raw = JSON.stringify(obj);
  if (ae.includes('gzip') && raw.length > 1024) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store' });
    res.end(zlib.gzipSync(Buffer.from(raw, 'utf8')));
  } else {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(raw);
  }
}

// ====== 多账户鉴权（精简版甲：用户名+密码 scrypt + 签名 httpOnly cookie 会话；零新依赖） ======
function parseCookies(req) {
  const h = req.headers.cookie; if (!h) return {};
  const out = {};
  h.split(';').forEach(c => { const i = c.indexOf('='); if (i < 0) return; const k = c.slice(0, i).trim(); const v = c.slice(i + 1).trim(); if (k) out[k] = decodeURIComponent(v); });
  return out;
}
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return salt + '$' + hash;
}
function verifyPassword(pw, stored) {
  if (!stored || stored.indexOf('$') < 0) return false;
  const [salt, hash] = stored.split('$');
  const calc = crypto.scryptSync(pw, salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex'), b = Buffer.from(calc, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function uidOf(username) { return crypto.createHash('sha256').update(String(username).toLowerCase()).digest('hex').slice(0, 32); }
// 会话令牌含版本号 sessionVer（写入 user.json），登出时自增版本即可让旧令牌签名失效（无状态也能真正登出）
async function signSession(uid) {
  const u = await readUser(uid);
  const ver = (u && u.sessionVer) || 0;
  const payload = uid + '.' + ver;
  return payload + '.' + crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
}
function uidFromToken(token) {
  if (!token || token.indexOf('.') < 0) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [uid, ver, sig] = parts;
  const expect = crypto.createHmac('sha256', SESSION_SECRET).update(uid + '.' + ver).digest('hex');
  const a = Buffer.from(sig || '', 'hex'), b = Buffer.from(expect, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return uid;
}
async function uidFromReq(req) {
  const c = parseCookies(req);
  const uid = uidFromToken(c.sid);
  if (!uid) return null;
  // 比对当前用户的会话版本：登出会自增 sessionVer，使旧令牌签名失效（真正的无状态登出）
  const u = await readUser(uid);
  if (!u || (u.sessionVer || 0) !== Number(String(c.sid).split('.')[1] || 0)) return null;
  return uid;
}
function cookieSecure(req) {
  return req.socket.encrypted || (req.headers['x-forwarded-proto'] === 'https') || !!process.env.RAILWAY_PUBLIC_DOMAIN;
}
function setSessionCookie(res, token, req) {
  const parts = ['sid=' + token, 'HttpOnly', 'SameSite=Lax', 'Path=/'];
  if (cookieSecure(req)) parts.push('Secure');
  parts.push('Max-Age=2592000');
  res.setHeader('Set-Cookie', parts.join('; '));
}
function clearSessionCookie(res) { res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0'); }
async function readUser(uid) {
  try { return JSON.parse(await fsp.readFile(path.join(USERS_DIR, uid, 'user.json'), 'utf8')); } catch (e) { return null; }
}
async function writeUserState(uid, obj) {
  const dir = path.join(USERS_DIR, uid);
  await fsp.mkdir(dir, { recursive: true });
  const f = path.join(dir, 'state.json');
  const tmp = f + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(obj, null, 2), 'utf8');
  await fsp.rename(tmp, f);
}
async function readUserState(uid) {
  try { return JSON.parse(await fsp.readFile(path.join(USERS_DIR, uid, 'state.json'), 'utf8')); } catch (e) { return null; }
}
// 登录失败轻量限速（内存，单 IP 1 分钟 ≤5 次，挡随手爆破；朋友规模够用）
const _loginFails = new Map();
function loginRateOK(ip) {
  const now = Date.now(); const w = _loginFails.get(ip);
  if (!w || now - w.t > 60000) { _loginFails.set(ip, { t: now, n: 1 }); return true; }
  w.n++; return w.n <= 5;
}
// 首次注册认领旧全局 state.json（迁移 pu 原有进度），仅当还没有任何用户时
async function maybeClaimLegacy(uid) {
  try {
    let users = [];
    try { users = await fsp.readdir(USERS_DIR); } catch (e) {}
    // 仅当「除自己外没有任何其他用户」时才认领旧进度（注册自身目录已先建好，故排除自己）
    if (users.filter(u => u !== uid).length) return;
    const legacy = path.join(DATA_DIR, 'state.json');
    let data; try { data = JSON.parse(await fsp.readFile(legacy, 'utf8')); } catch (e) { return; }
    if (data && typeof data === 'object') {
      await writeUserState(uid, data);
      await fsp.rename(legacy, legacy + '.migrated').catch(() => {});
      console.log('[auth] 已将旧全局进度迁移到首个账户 ' + uid);
    }
  } catch (e) {}
}

// 解析 DashScope 录音文件转写结果：从 JSON 提取纯文本正文。
// 兼容：transcripts[].sentences[].words/text、直接 transcription 字符串、纯文本。
function parseDashscope(rawText) {
  if (!rawText) return '';
  let data;
  try { data = JSON.parse(rawText); } catch (e) { return String(rawText).trim(); }
  if (typeof data === 'string') return data.trim();
  const transcripts = (data && data.transcripts) || [];
  if (!transcripts.length) {
    return String((data && (data.transcription || data.text)) || rawText).trim();
  }
  const out = [];
  for (const tr of transcripts) {
    const sents = (tr && tr.sentences) || [];
    if (!sents.length) { if (tr && tr.text) out.push(tr.text); continue; }
    const line = sents.map(s => {
      const words = (s && s.words) || [];
      const txt = words.map(w => (w && w.text) || '').join('');
      return txt || (s && s.text) || '';
    }).join('');
    if (line.trim()) out.push(line.trim());
  }
  return out.join('\n\n').trim() || String(rawText).trim();
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (e) { res.writeHead(400); res.end('bad url'); return; }

  // ---------- API: 进度状态（按用户隔离，落盘到 data/users/<uid>/state.json） ----------
  if (url.pathname === '/api/state') {
    const uid = await uidFromReq(req);
    if (!uid) { sendJSON(res, 401, { ok: false, error: 'unauthorized' }); return; }
    if (req.method === 'GET') {
      const st = await readUserState(uid);
      sendJSONgzip(res, 200, st || {}, req);
      return;
    }
    if (req.method === 'POST' || req.method === 'PUT') {
      let body = '';
      let tooBig = false;
      req.on('data', c => {
        body += c;
        // 上限 128MB：同步文件（进度+笔记+苏格拉底对话+在线教练对话）可含数十 MB 内容，
        // 原先 8MB 会导致 20MB 导入被拒(502)、旧数据残留在服务器被 auto-sync 并集翻倍(导出 40MB)。
        if (body.length > 128 * 1024 * 1024) { tooBig = true; req.destroy(); }
      });
      req.on('end', async () => {
        if (tooBig) { sendJSON(res, 413, { ok: false, error: 'payload too large' }); return; }
        try {
          const obj = JSON.parse(body);
          if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('not an object');
          await writeUserState(uid, obj);
          sendJSON(res, 200, { ok: true });
        } catch (e) {
          sendJSON(res, 400, { ok: false, error: 'invalid json' });
        }
      });
      return;
    }
    res.writeHead(405, { 'Content-Type': 'application/json' }); res.end('{"ok":false}');
    return;
  }

  // ---------- API: 语音识别代理（浏览器录音 → 本服务 → DashScope 异步转写 → 返回文本） ----------
  // 背景：DashScope 文件转写要求音频以公网 URL 提供（input.file_urls），浏览器 Blob 直传不行。
  // 故由本服务暂存音频并暴露公网 URL 给 DashScope 回拉，全程复用视频字幕项目的已验证逻辑。
  if (url.pathname === '/api/asr') {
    if (!(await uidFromReq(req))) { sendJSON(res, 401, { ok: false, error: 'unauthorized' }); return; }
    const origin = req.headers.origin || '*';
    res.setHeader('Access-Control-Allow-Origin', origin === '*' ? '*' : origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.method !== 'POST') { res.writeHead(405, { 'Content-Type': 'application/json' }); res.end('{"ok":false}'); return; }
    let body = '';
    let tooBig = false;
    req.on('data', c => { body += c; if (body.length > 12 * 1024 * 1024) { tooBig = true; req.destroy(); } });
    req.on('end', async () => {
      if (tooBig) { sendJSON(res, 413, { ok: false, error: 'audio too large' }); return; }
      try {
        const { audio, model = 'paraformer-v2', key = '', publicBase = '' } = JSON.parse(body);
        if (!key) { sendJSON(res, 400, { ok: false, error: 'missing DashScope key' }); return; }
        if (!audio) { sendJSON(res, 400, { ok: false, error: 'missing audio' }); return; }
        const b64 = String(audio).includes(',') ? String(audio).split(',')[1] : String(audio);
        const buf = Buffer.from(b64, 'base64');
        // 暂存音频，暴露为公网 URL 供 DashScope 回拉
        const id = (crypto.randomUUID ? crypto.randomUUID() : (Date.now() + '-' + Math.random().toString(36).slice(2)));
        const tmpDir = path.join(DATA_DIR, 'asr-tmp');
        await fsp.mkdir(tmpDir, { recursive: true });
        const tmpPath = path.join(tmpDir, id + '.webm');
        await fsp.writeFile(tmpPath, buf);
        // 推导本服务公网基址（Railway 环境优先环境变量，否则反向代理头）
        const base = publicBase
          || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '')
          || (req.headers['x-forwarded-host'] ? (req.headers['x-forwarded-proto'] || 'https') + '://' + req.headers['x-forwarded-host'] : '')
          || ('http://' + req.headers.host);
        const audioUrl = base.replace(/\/$/, '') + '/api/asr-tmp/' + id;
        // 提交 DashScope 异步转写
        const DASH = 'https://dashscope.aliyuncs.com/api/v1/services/audio/asr/transcription';
        const sub = await fetch(DASH, {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'X-DashScope-Async': 'enable' },
          body: JSON.stringify({ model, input: { file_urls: [audioUrl] } })
        });
        const subJson = await sub.json().catch(() => ({}));
        const taskId = subJson.output && subJson.output.task_id;
        if (!taskId) { await fsp.unlink(tmpPath).catch(() => {}); sendJSON(res, 502, { ok: false, error: 'DashScope submit failed: ' + String(subJson.message || JSON.stringify(subJson)).slice(0, 300) }); return; }
        // 轮询任务状态
        const getUrl = 'https://dashscope.aliyuncs.com/api/v1/tasks/' + taskId;
        const auth = { Authorization: 'Bearer ' + key };
        let text = '';
        for (let i = 0; i < 60; i++) {
          await new Promise(r => setTimeout(r, 3000));
          const g = await fetch(getUrl, { headers: auth }).then(x => x.json()).catch(() => ({}));
          const st = g.output && g.output.task_status;
          if (st === 'SUCCEEDED') {
            const res0 = (g.output.results || [])[0] || {};
            const txtUrl = res0.transcription_url || res0.url;
            if (txtUrl) {
              const raw = await fetch(txtUrl).then(x => x.text()).catch(() => '');
              text = parseDashscope(raw);
            } else {
              text = (res0.transcription || (res0.transcripts ? JSON.stringify(res0) : '')).trim();
            }
            break;
          }
          if (st === 'FAILED') { await fsp.unlink(tmpPath).catch(() => {}); sendJSON(res, 502, { ok: false, error: 'DashScope ASR failed: ' + String((g.output && g.output.message) || 'unknown') }); return; }
        }
        await fsp.unlink(tmpPath).catch(() => {});
        if (!text) { sendJSON(res, 502, { ok: false, error: 'DashScope ASR returned empty' }); return; }
        sendJSONgzip(res, 200, { ok: true, text }, req);
      } catch (e) {
        sendJSON(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
      }
    });
    return;
  }

  // ---------- API: 临时音频暴露（仅供 DashScope 回拉，任务内短暂存在） ----------
  if (url.pathname.startsWith('/api/asr-tmp/')) {
    const id = url.pathname.slice('/api/asr-tmp/'.length).replace(/\.webm$/, '');
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) { res.writeHead(400); res.end('bad id'); return; }
    const p = path.join(DATA_DIR, 'asr-tmp', id + '.webm');
    try {
      const data = await fsp.readFile(p);
      res.writeHead(200, { 'Content-Type': 'audio/webm', 'Cache-Control': 'no-store' });
      res.end(data);
    } catch (e) { res.writeHead(404); res.end('not found'); }
    return;
  }

  // ---------- API: 账户鉴权（精简版甲：用户名+密码，scrypt 哈希，签名 httpOnly cookie 会话） ----------
  if (url.pathname.startsWith('/api/auth/')) {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (url.pathname === '/api/auth/me') {
      if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
      const uid = await uidFromReq(req);
      if (!uid) { sendJSON(res, 401, { ok: false, error: 'unauthorized' }); return; }
      const u = await readUser(uid);
      sendJSON(res, 200, { ok: true, uid, username: u ? u.username : '' });
      return;
    }
    if (url.pathname === '/api/auth/register' || url.pathname === '/api/auth/login') {
      if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
      let body = '';
      req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
      req.on('end', async () => {
        try {
          const { username, password } = JSON.parse(body || '{}');
          if (!/^[A-Za-z0-9_]{3,32}$/.test(username || '')) { sendJSON(res, 400, { ok: false, error: '用户名需 3-32 位字母/数字/下划线' }); return; }
          if (!password || password.length < 6) { sendJSON(res, 400, { ok: false, error: '密码至少 6 位' }); return; }
          const uid = uidOf(username);
          if (url.pathname === '/api/auth/register') {
            if (await readUser(uid)) { sendJSON(res, 409, { ok: false, error: '用户名已存在' }); return; }
            await fsp.mkdir(path.join(USERS_DIR, uid), { recursive: true });
            await fsp.writeFile(path.join(USERS_DIR, uid, 'user.json'), JSON.stringify({ username, pwHash: hashPassword(password), sessionVer: 0 }), 'utf8');
            await maybeClaimLegacy(uid);
            setSessionCookie(res, await signSession(uid), req);
            sendJSON(res, 200, { ok: true, uid, username });
          } else {
            if (!loginRateOK(ip)) { sendJSON(res, 429, { ok: false, error: '尝试过于频繁，请稍后再试' }); return; }
            const u = await readUser(uid);
            if (!u || !verifyPassword(password, u.pwHash)) { sendJSON(res, 401, { ok: false, error: '用户名或密码错误' }); return; }
            setSessionCookie(res, await signSession(uid), req);
            sendJSON(res, 200, { ok: true, uid, username });
          }
        } catch (e) { sendJSON(res, 400, { ok: false, error: '请求格式错误' }); }
      });
      return;
    }
    if (url.pathname === '/api/auth/logout') {
      if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
      const uid = await uidFromReq(req);
      if (uid) { const u = await readUser(uid); if (u) { u.sessionVer = (u.sessionVer || 0) + 1; await fsp.writeFile(path.join(USERS_DIR, uid, 'user.json'), JSON.stringify(u), 'utf8'); } }
      clearSessionCookie(res); sendJSON(res, 200, { ok: true }); return;
    }
    res.writeHead(404); res.end(); return;
  }

  // ---------- 静态文件 ----------
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  if (pathname.endsWith('/')) pathname += 'index.html';

  const filePath = path.normalize(path.join(PUBLIC, pathname));
  // 防目录穿越 + 禁止访问敏感目录（按路径段判断，避免 .git 等以非单词字符开头漏判）
  const segs = pathname.split('/').filter(Boolean);
  const FORBIDDEN = new Set(['.git', '.ssh_deploy', 'data']);
  if (!filePath.startsWith(PUBLIC) || segs.some(s => FORBIDDEN.has(s))) {
    res.writeHead(403); res.end('forbidden'); return;
  }

  try {
    const st = await fsp.stat(filePath);
    if (st.isDirectory()) { res.writeHead(403); res.end('forbidden'); return; }
    const data = await fsp.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache' // 本地部署不缓存，改完刷新即生效
    });
    res.end(data);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
});

server.listen(PORT, () => {
  console.log('FDE-Study 本地服务已启动（多账户版）：');
  console.log('  ➜  打开  http://localhost:' + PORT + '/');
  console.log('  ➜  进度按用户隔离保存在  ' + path.join(DATA_DIR, 'users', '<uid>', 'state.json'));
  console.log('  ➜  关闭/重启服务器、关机重启电脑都不会丢进度（数据在磁盘文件里）');
  console.log('  ➜  建议仅可信人员使用；暴露公网请确保域名 HTTPS + 强密码。Ctrl+C 停止。');
  // 持久化自检：Railway 默认临时磁盘，每次部署/重启会清空 data/（含 per-user state.json 与会话密钥）→ 用户被登出+进度丢失。
  // 挂持久卷后 RAILWAY_VOLUME_MOUNT_PATH 自动注入，DATA_DIR 落到卷内即可跨部署保留。此告警用于一眼看出是否漏挂卷。
  if (VOL) {
    console.log('  ✅ [storage] 持久卷已挂载：' + DATA_DIR + '（跨重启/部署保留，用户进度与会话不丢）');
  } else {
    console.warn('  ⚠️  [storage] 未挂载 Railway 持久卷（RAILWAY_VOLUME_MOUNT_PATH 未设置）→ data/ 在临时磁盘上，'
      + '每次部署/重启都会清空：用户进度(data/users/<uid>/state.json)与会话密钥(data/.session_secret)将全部丢失、用户会被强制登出！'
      + '请在 Railway 控制台为本服务挂一个 Volume（挂载路径建议 /data），挂载后本服务会自动把数据写入卷内。');
  }
});
