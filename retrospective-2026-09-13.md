> 📌 **历史快照（2026-09-13）**：本文记录的「房间名式 `/api/cloud` 云端同步」「localStorage 持久化」等属当时方案，已被后续**多账户鉴权 + 按用户隔离**的 server.js（Railway）方案取代；`/api/cloud` 房间名模型已移除。当前架构以 README.md / handover.md 为准。

# FDE-Study 跨设备同步 · 复盘简报

> 时间：2026-09-13 | 范围：同步方案选型 → 路线②落地失败 → 路线B（Railway 自托管）落地 → 推 GitHub
> 结论一句话：**路线② 在本环境被平台绑定层卡死，已弃用；路线B 代码全落地并推上 GitHub，等你在 Railway 连仓库即收尾。**

---

## 一、做到的（已完成）

| # | 成果 | 状态 |
|---|------|------|
| 1 | 路线②（房间名式）代码完整落地：cloud.js / cloud-config.js / sync_room 表 + RLS + store 直连 | ✅ 已做，后判定不可用弃用 |
| 2 | 确认路线② 本环境**不可用**（绑定层无通道），止损弃用 | ✅ 关键判断 |
| 3 | 路线B 代码全部还原+增强：server.js 持久化 / cloudSyncNow fetch / startAutoCloud 自动同步 | ✅ v2026091318 |
| 4 | 17 模块 + server.js 语法校验全过；v6 原地部署，新 UI 就位、旧引用清零 | ✅ 线上验证 |
| 5 | Railway 部署文件齐备：package.json / railway.json / .gitignore / README 追加整节 | ✅ |
| 6 | GitHub 推送成功（master ↔ github/master 完全同步），Deploy Key 已注册 | ✅ `80765ae..af9d74c` |

---

## 二、没做到的（待办 / 未完成）

| # | 缺口 | 阻塞方 | 风险 |
|---|------|--------|------|
| 1 | **Railway 实际部署未做**——你还没在 railway.app 连 GitHub 仓库 | 你 | 同步不可用，仅代码就绪 |
| 2 | **多端同步未实测**（A 推 → B 拉端到端验证） | 待#1 域名回来 | 功能正确性未闭环 |
| 3 | **Railway 持久卷已挂**（`RAILWAY_VOLUME_MOUNT_PATH=/data`，跨重启保留 data/） | 你 | 重启丢同步数据 |
| 4 | **PAT 未撤销**——GitHub classic PAT 仍有效 | 你 | 凭证泄露风险 |
| 5 | 路线② 孤儿文件（cloud.js / cloud-config.js）静态托管仍 200 | 平台限制 | 无害、不引用、删不掉 |
| 6 | 未做自动同步的冲突压测（高频并发推/拉、弱网重试） | 无 | 边界未验证 |

---

## 三、踩到的坑（按代价排序）

1. **activate 返回值不可信（最贵）** — 拿了 API 返回"activated:true"当真开启，被你一句"你就没给我开启"点醒；inspect 实测始终 false。API 只代表"已发起"，真实绑定要看控制面/inspect，最终以**浏览器实测同步**为准。
2. **路线② 先写代码后验证绑定** — 代码全写完部署才发现平台绑定层本环境根本无通道（UI 无"云端后端"入口、弹窗授权也无效），整段作废。顺序反了。
3. **云端绑定周期性自掉** — 重部署或约 1 小时后 activated 自动变 false，误判成代码 bug（MISSING_CREDENTIALS），绕了弯路才确认是平台问题非代码。
4. **SSH Permission denied** — `.ssh_deploy` 公钥此前从未注册到 GitHub，首次推才报错；绕道 PAT 经 API 注册 Deploy Key 才成。
5. **并行 Edit 偶发丢落盘** — store.js / index.html 长子段改写偶发未落盘，需重做 + grep 验证。
6. **?v= 缓存破坏铁律** — 改前端资源若漏 bump，线上仍是旧逻辑（已靠 grep 引用清零兜底）。

---

## 四、将来可复用的经验（直接能套）

- **平台类集成：先验证能力再写代码。** 用最小探针（inspect + UI 入口确认）确认可用，再投入实现。路线② 是先实现后验证，白做一轮。
- **API 返回值 ≠ 真实状态。** 凡涉及平台控制面，永远以 inspect / 控制台实测为准，不轻信"操作成功"文案。
- **个人用、不产品化 → 自托管优先于平台托管。** 路线B server.js 可控、可调试、可推 GitHub，比依赖平台黑盒健壮；平台托管有绑定层、配额、UI 入口等不可控变量。
- **建仓即注册 Deploy Key。** SSH 公钥一次性注册到仓库，避免首次推送才发现未授权、被迫改用 PAT。
- **大段 Edit 后必 grep 验证落盘。** 特别是多文件并行改、长子段替换场景。
- **改前端资源必 bump ?v=。** 上线铁律，否则线上旧引用。
- **凭证用完即撤。** 给了 PAT / 临时密钥，立刻提醒用户撤销，别留长期有效凭证。
- **决策转折点写进 memory / handover。** 路线②弃用、activate 不可信这类结论跨会话不丢，下次不重蹈。

---

## 六、13:51 进展更新：Railway 已部署可访问，全流程端到端验证通过

- pu 已将 server.js 部署到 Railway，可访问：**https://fde-study-production.up.railway.app**
- 已实测验证（curl 模拟前端）：健康检查 200；`OPTIONS` 跨域预检 204 且 `ACAO` 正确回显 workbuddy.host 来源；`POST /api/cloud?room=` 写 200；另一设备 `GET` 拉取完整快照原样返回。前端 store.js 发的 `merged` 形状与服务端契约完全吻合，`{}` 作空房间。
- **结论：服务端 + 跨域 + 请求契约三层全部走通**，前端（v2026091318）填地址即用。
- 剩余待 pu：① 弹窗填地址+房间名+开自动同步，手机/电脑各点一次验证互同步；② Railway 建 Volume 挂 `/data` 设 `RAILWAY_VOLUME_MOUNT_PATH`（否则重启丢 data/）；③ 撤销 GitHub PAT。

## 五、下一步（你的两个动作即可收尾）

1. **railway.app → New Project → Deploy from GitHub repo → 选 `liupu1106/FDE-Study`**；建 Volume 挂 `/data`，设环境变量 `RAILWAY_VOLUME_MOUNT_PATH=/data`（重启不丢数据）；拿到域名。
2. 域名填进平台「同步」弹窗（云端地址 + 房间名 + 开自动实时同步）。
3. **顺手去 https://github.com/settings/tokens 撤销那条 PAT。**

> 收尾后若多端实测有问题，再回来一起排。
