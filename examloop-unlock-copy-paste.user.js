// ==UserScript==
// @name         智慧树考试页解除复制粘贴限制 (examloop)
// @namespace    http://tampermonkey.net/
// @version      1.0.1
// @description  解除 examloop.zhihuishu.com 主观题答题框的粘贴拦截、右键/复制限制与 user-select:none；不影响 CKEditor 自身的粘贴处理
// @author       You
// @match        *://examloop.zhihuishu.com/*
// @match        *://*.zhihuishu.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  /*
   * 原理（基于 examloop.zhihuishu.com 实际前端代码）：
   * 1. ExamPage 根据 taskData.isAllowCopy 提供 isAllowCopyContent = false；
   * 2. QuestionEssay 用 VueUse useEventListener 在编辑器外层容器
   *    DIV.ck5-document-container 上以 capture:true 监听 paste：
   *      !isAllowCopyContent && !answerReadonly && (e.preventDefault(), e.stopPropagation())
   *    同时 window/document 上也可能有同类拦截；
   * 3. CKEditor 自身的 paste 监听挂在 contenteditable 元素的冒泡阶段，负责真正插入内容；
   * 4. 全局工具类 .user-select 设置 user-select: none，禁止选中题干文字。
   *
   * 解决策略：
   * - @run-at document-start 最早注入，抢在站点脚本注册监听器之前；
   * - 包装 addEventListener：对全局对象以及非可编辑元素上的「捕获阶段」复制粘贴类监听器，
   *   临时屏蔽其 preventDefault / stopPropagation / stopImmediatePropagation；
   *   不触碰 contenteditable 自身冒泡阶段的 CKEditor 粘贴处理器；
   * - 同步包装 removeEventListener，避免包装后的监听器无法卸载；
   * - 注入 !important 样式覆盖 user-select: none，并清理内联 on* 拦截属性。
   */

  var BLOCKED_EVENTS = {
    copy: 1, cut: 1, paste: 1,
    beforecopy: 1, beforecut: 1, beforepaste: 1,
    contextmenu: 1, selectstart: 1, dragstart: 1
  };
  var KEY_EVENTS = { keydown: 1, keypress: 1, keyup: 1 };
  var INLINE_ATTRS = [
    'oncopy', 'oncut', 'onpaste', 'oncontextmenu', 'onselectstart',
    'ondragstart', 'onbeforecopy', 'onbeforecut', 'onbeforepaste', 'onkeydown', 'onkeyup', 'onkeypress'
  ];

  function isCopyShortcut(e) {
    if (!e) return false;
    var k = (e.key || '').toLowerCase();
    var c = e.ctrlKey || e.metaKey;
    if (c && (k === 'c' || k === 'v' || k === 'x' || k === 'a')) return true;
    if (k === 'f12') return true;
    if (c && e.shiftKey && (k === 'i' || k === 'j' || k === 'c')) return true;
    return false;
  }

  function isGlobalTarget(t) {
    return t === window || t === document ||
           t === document.documentElement || t === document.body;
  }

  function isCapture(options) {
    return options === true || !!(options && typeof options === 'object' && options.capture);
  }

  function isEditableTarget(t) {
    try {
      return !!(t && (t.isContentEditable ||
        (t.getAttribute && t.getAttribute('contenteditable') != null)));
    } catch (_) { return false; }
  }

  function getFn(listener) {
    if (typeof listener === 'function') return listener;
    if (listener && typeof listener.handleEvent === 'function') {
      return function (e) { return listener.handleEvent(e); };
    }
    return null;
  }

  var origAdd = EventTarget.prototype.addEventListener;
  var origRemove = EventTarget.prototype.removeEventListener;
  var wrappedByOriginal = new WeakMap();
  var wrappedSet = new WeakSet();

  function neutralizeEvent(e) {
    if (e.preventDefault) e.preventDefault = function () {};
    if (e.stopPropagation) e.stopPropagation = function () {};
    if (e.stopImmediatePropagation) e.stopImmediatePropagation = function () {};
    try {
      if ('returnValue' in e) Object.defineProperty(e, 'returnValue', { value: true, configurable: true });
    } catch (_) {}
  }

  function makeSafeListener(listener) {
    var fn = getFn(listener);
    if (!fn) return listener;
    var byCapture = wrappedByOriginal.get(listener);
    if (byCapture) return byCapture;

    var safe = function (e) {
      var relevant = BLOCKED_EVENTS[e.type] ||
                     (KEY_EVENTS[e.type] && isCopyShortcut(e));
      if (!relevant) return fn.apply(this, arguments);

      var pd = e.preventDefault;
      var sp = e.stopPropagation;
      var sip = e.stopImmediatePropagation;
      var rv;
      try { rv = Object.getOwnPropertyDescriptor(e, 'returnValue'); } catch (_) {}
      neutralizeEvent(e);
      try {
        return fn.apply(this, arguments);
      } finally {
        e.preventDefault = pd;
        e.stopPropagation = sp;
        e.stopImmediatePropagation = sip;
        if (rv) {
          try { Object.defineProperty(e, 'returnValue', rv); } catch (_) {}
        }
      }
    };
    wrappedSet.add(safe);
    return safe;
  }

  EventTarget.prototype.addEventListener = function (type, listener, options) {
    var isClip = !!BLOCKED_EVENTS[type];
    var isKey = !!KEY_EVENTS[type];
    var cap = isCapture(options);
    var needWrap = (isClip && (isGlobalTarget(this) || (cap && !isEditableTarget(this)))) ||
                   (isKey && isGlobalTarget(this));
    var fn = getFn(listener);
    if (needWrap && fn) {
      var safe = makeSafeListener(listener);
      var byCapture = wrappedByOriginal.get(listener);
      if (!byCapture) { byCapture = {}; wrappedByOriginal.set(listener, byCapture); }
      byCapture[cap ? '1' : '0'] = safe;
      return origAdd.call(this, type, safe, options);
    }
    return origAdd.call(this, type, listener, options);
  };

  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    var fn = getFn(listener);
    var byCapture = fn && wrappedByOriginal.get(listener);
    var safe = byCapture && byCapture[isCapture(options) ? '1' : '0'];
    if (safe && wrappedSet.has(safe)) {
      return origRemove.call(this, type, safe, options);
    }
    return origRemove.call(this, type, listener, options);
  };

  // 注入强制允许选择的样式
  function injectStyle() {
    if (document.getElementById('zhs-unlock-select-style')) return;
    var style = document.createElement('style');
    style.id = 'zhs-unlock-select-style';
    style.textContent =
      'html,body,*,*::before,*::after{' +
      '-webkit-user-select:text!important;' +
      '-moz-user-select:text!important;' +
      '-ms-user-select:text!important;' +
      'user-select:text!important;' +
      '-webkit-touch-callout:default!important}' +
      '.user-select,.user-select *{cursor:auto!important}';
    (document.head || document.documentElement || document.body).appendChild(style);
  }

  function clearInline(el) {
    if (!el) return;
    for (var i = 0; i < INLINE_ATTRS.length; i++) {
      var attr = INLINE_ATTRS[i];
      try {
        if (el.hasAttribute && el.hasAttribute(attr)) el.removeAttribute(attr);
        if (attr in el) el[attr] = null;
      } catch (_) {}
    }
  }

  function cleanInlineHandlers() {
    clearInline(document);
    clearInline(document.documentElement);
    clearInline(document.body);
    var nodes = document.querySelectorAll('[' + INLINE_ATTRS.join('],[') + ']');
    for (var i = 0; i < nodes.length; i++) clearInline(nodes[i]);
  }

  injectStyle();
  cleanInlineHandlers();

  function init() {
    injectStyle();
    cleanInlineHandlers();
    var observer = new MutationObserver(function () {
      injectStyle();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class'],
      childList: true,
      subtree: true
    });
    var ticks = 0;
    var timer = setInterval(function () {
      cleanInlineHandlers();
      injectStyle();
      if (++ticks >= 20) clearInterval(timer);
    }, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
