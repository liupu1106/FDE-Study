// ====== dom.js · 轻量 DOM 选择器工具（所有模块共用） ======
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
