// FDE-Study · WorkBuddy Cloud Service 前端公开配置
// 来源：云端激活返回的 publicConfig（仅 endpoint + publishableKey 安全入前端）。
// 由 index.html 以经典 <script> 注入 window，供 js/cloud.js 初始化客户端使用。
// endpoint 严禁硬编码，必须来自此处（发布后域名会变，但本 app 复用同一 appId 故稳定）。
window.WORKBUDDY_PUBLIC_CONFIG = {
  endpoint: 'https://fde-study-v6.app.workbuddy.host',
  publishableKey: 'wbpk_lW1qu6uVvCMo4GP3KnYyIy_sQwBV48kvvacSeY6AhPVUoBK7Fwfh09j',
  resourceId: 'wbcs_WDsqc4IddvhUFZKT6t9Xa1'
};
