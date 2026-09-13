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
 *   2) GET  /api/state  → 返回已保存的进度（data/state.json），没有则返回 {}。
 *   3) POST /api/state  → 把前端发来的全量状态原子写入 data/state.json。
 *
 * 这样「关闭/重启服务器」「关机/重启电脑」「清空浏览器缓存」都不会丢进度，
 * 因为进度是服务器的磁盘文件，而不是浏览器的内存/缓存。
 *
 * 注意：这是本机服务，仅供你自己本地使用；不要长期暴露在公网。
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const PUBLIC = __dirname;
// 数据目录：默认在项目 data/；若 Railway 挂载了持久卷（RAILWAY_VOLUME_MOUNT_PATH），用卷内 data/ 保证跨重启不丢同步数据
const VOL = process.env.RAILWAY_VOLUME_MOUNT_PATH || '';
const DATA_DIR = VOL ? path.join(VOL, 'data') : path.join(PUBLIC, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const CLOUD_DIR = path.join(DATA_DIR, 'cloud');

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

  // ---------- API: 进度状态（落盘到 data/state.json） ----------
  if (url.pathname === '/api/state') {
    if (req.method === 'GET') {
      const st = await readState();
      sendJSON(res, 200, st || {});
      return;
    }
    if (req.method === 'POST' || req.method === 'PUT') {
      let body = '';
      let tooBig = false;
      req.on('data', c => {
        body += c;
        if (body.length > 8 * 1024 * 1024) { tooBig = true; req.destroy(); } // 上限 8MB，防滥用
      });
      req.on('end', async () => {
        if (tooBig) { sendJSON(res, 413, { ok: false, error: 'payload too large' }); return; }
        try {
          const obj = JSON.parse(body);
          if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('not an object');
          await writeState(obj);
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

  // ---------- API: 云端共享槽（跨设备同步，带 CORS，供任意来源前端调用） ----------
  if (url.pathname === '/api/cloud') {
    const room = url.searchParams.get('room');
    if (!room || !/^[A-Za-z0-9._-]{1,64}$/.test(room)) {
      sendJSON(res, 400, { ok: false, error: 'invalid room (1-64 chars: A-Za-z0-9._-)' });
      return;
    }
    const file = path.join(CLOUD_DIR, room + '.json');
    // CORS：允许任意来源（房间名即密钥，不依赖同源）；并支持预检
    const origin = req.headers.origin || '*';
    res.setHeader('Access-Control-Allow-Origin', origin === '*' ? '*' : origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

    if (req.method === 'GET') {
      try { sendJSON(res, 200, JSON.parse(await fsp.readFile(file, 'utf8'))); }
      catch (e) { sendJSON(res, 200, {}); } // 没有则返回空对象（首次同步）
      return;
    }
    if (req.method === 'POST' || req.method === 'PUT') {
      let body = '';
      let tooBig = false;
      req.on('data', c => {
        body += c;
        if (body.length > 8 * 1024 * 1024) { tooBig = true; req.destroy(); } // 上限 8MB，防滥用
      });
      req.on('end', async () => {
        if (tooBig) { sendJSON(res, 413, { ok: false, error: 'payload too large' }); return; }
        try {
          const obj = JSON.parse(body);
          if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('not an object');
          await fsp.mkdir(CLOUD_DIR, { recursive: true });
          const tmp = file + '.tmp';
          await fsp.writeFile(tmp, JSON.stringify(obj, null, 2), 'utf8');
          await fsp.rename(tmp, file); // 原子写，避免读一半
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
        sendJSON(res, 200, { ok: true, text });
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
  console.log('FDE-Study 本地服务已启动：');
  console.log('  ➜  打开  http://localhost:' + PORT + '/');
  console.log('  ➜  进度自动保存在  ' + STATE_FILE);
  console.log('  ➜  关闭/重启服务器、关机重启电脑都不会丢进度（数据在磁盘文件里）');
  console.log('  ➜  云端同步槽：GET/POST ' + 'http://localhost:' + PORT + '/api/cloud?room=<房间名>');
  console.log('  ➜  把它部署到可公网访问处，即成为手机⇄电脑共用的「云端同步中心」。');
  console.log('  ➜  本机自用即可，勿长期暴露到公网。Ctrl+C 停止。');
});
