// FDE-Study · 云端同步客户端（路线②：房间名式，无登录）
// SDK 由 index.html 通过 CDN <script> 注入全局 WorkBuddyCloud（plain HTML 项目，无构建步骤）。
// 配置由 js/cloud-config.js 注入 window.WORKBUDDY_PUBLIC_CONFIG（来自云端激活返回的 publicConfig）。
// 仅用 Database 模块：sync_room 表（room 为主键，payload 为合并后的完整快照 JSONB）。
// 房间名即「共享密钥」——知道房间名的人可读写该份进度（个人单用户场景下足够）。

function getCfg() {
  try { return window.WORKBUDDY_PUBLIC_CONFIG || null; } catch (e) { return null; }
}

let _cloud = null;
function getClient() {
  if (_cloud) return _cloud;
  const cfg = getCfg();
  const W = (typeof window !== 'undefined' && window.WorkBuddyCloud) || null;
  if (!cfg || !cfg.endpoint || !cfg.publishableKey || !W) return null;
  try {
    _cloud = W.createWorkBuddyCloud({
      endpoint: cfg.endpoint,
      publishableKey: cfg.publishableKey
    });
  } catch (e) { _cloud = null; }
  return _cloud;
}

// 前端是否已可调用云端（SDK 已加载 + 配置就位）
export function isCloudReady() {
  return !!getClient();
}

// 读取某房间当前 payload；不存在返回 null；出错抛出（调用方区分 network / 42P01 / 42501）
export async function readRoom(room) {
  const cloud = getClient();
  if (!cloud) throw new Error('云端客户端未初始化');
  const { data, error } = await cloud.database
    .from('sync_room')
    .select('payload')
    .eq('room', room)
    .maybeSingle();
  if (error) throw error;
  return (data && data.payload) ? data.payload : null;
}

// 写入某房间（upsert：room 主键冲突则更新，保证两端收敛到同一份）
export async function writeRoom(room, payload) {
  const cloud = getClient();
  if (!cloud) throw new Error('云端客户端未初始化');
  const { data, error } = await cloud.database
    .from('sync_room')
    .upsert({ room, payload, updated_at: new Date().toISOString() })
    .select();
  if (error) throw error;
  return data;
}
