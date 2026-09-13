// ====== auth.js · 前端账户层（精简版甲：用户名+密码，会话靠 httpOnly cookie，JS 不接触令牌） ======
// 所有请求带 credentials: 'same-origin'，浏览器自动附带会话 cookie；登出仅需清本地状态。
const CRED = 'same-origin';

export async function whoami(timeoutMs = 8000) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch('/api/auth/me', { method: 'GET', credentials: CRED, cache: 'no-store', signal: ctrl.signal });
    clearTimeout(to);
    if (!r.ok) return null;
    const d = await r.json().catch(() => ({}));
    return d && d.ok ? { uid: d.uid, username: d.username } : null;
  } catch (e) { return null; }
}

export async function login(username, password) {
  const r = await fetch('/api/auth/login', {
    method: 'POST', credentials: CRED,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw new Error((d && d.error) || '登录失败');
  return d;
}

export async function register(username, password) {
  const r = await fetch('/api/auth/register', {
    method: 'POST', credentials: CRED,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw new Error((d && d.error) || '注册失败');
  return d;
}

export async function logout() {
  try { await fetch('/api/auth/logout', { method: 'POST', credentials: CRED }); } catch (e) {}
}
