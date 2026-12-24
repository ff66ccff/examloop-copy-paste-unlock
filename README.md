# examloop-copy-paste-unlock

解除 `examloop.zhihuishu.com` 主观题答题框的复制粘贴、右键菜单与文字选择限制的油猴（Tampermonkey）脚本。

## 原理

基于 `examloop.zhihuishu.com` 前端代码分析：

1. `ExamPage` 根据 `taskData.isAllowCopy` 提供 `isAllowCopyContent = false`；
2. `QuestionEssay` 通过 VueUse 的 `useEventListener` 在编辑器外层容器 `DIV.ck5-document-container` 上以捕获阶段监听 `paste`，执行 `e.preventDefault() + e.stopPropagation()`；全局对象上也可能存在同类拦截；
3. 全局工具类 `.user-select` 设置了 `user-select: none`，禁止选中题干文字；
4. CKEditor 自身的粘贴监听位于 `contenteditable` 元素的冒泡阶段，负责将内容写入编辑器模型。

脚本在 `@run-at document-start` 注入，包装 `EventTarget.prototype.addEventListener`：对全局对象及非可编辑元素上捕获阶段的复制粘贴类监听器，临时中和其 `preventDefault / stopPropagation / stopImmediatePropagation`，同时保留 CKEditor 自身的粘贴处理；并注入 `user-select: text !important` 样式、清理内联 `on*` 拦截属性。

## 安装

1. 浏览器安装 [Tampermonkey](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd) 等油猴管理器；
2. 将 [examloop-unlock-copy-paste.user.js](./examloop-unlock-copy-paste.user.js) 导入或复制内容新建脚本并保存；
3. 打开目标页面并刷新即可。

## 适用域名

- `*://examloop.zhihuishu.com/*`
- `*://*.zhihuishu.com/*`

## 免责声明

本脚本仅恢复浏览器原生的选中、复制、粘贴与右键菜单行为，不自动答题、不提交试卷。请遵守所在课程与考试规则，因使用本脚本产生的任何后果由使用者自行承担。

## 许可证

采用 [MIT + No Capture License (MITNC-1.1)](https://github.com/the-shop/mitnc)，完整条款见 [LICENSE](./LICENSE)。SPDX-License-Identifier: `LicenseRef-MITNC-1.1`。注意：该许可证为 Source-Available（非 OSI 认证的开源许可证）。
