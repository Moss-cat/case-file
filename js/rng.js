'use strict';
var CF = window.CF || (window.CF = {});

/* ============================================================
 * CASE FILE · 种子随机层
 * 同一种子 → 完全一致的案件；不同种子 → 组合爆炸式不重复
 *
 * 设计要点：
 *   - 种子为 12 位完整 36 进制（26 字母 + 10 数字），空间 36^12 ≈ 4.7e18
 *   - 字符串 → 128 位状态哈希，避免长种子被 32 位截断造成大量碰撞
 *   - PRNG 使用 xoshiro128**（4×uint32 状态，128 位熵），JS 原生 32 位运算
 *   - 种子输入统一转大写，保证分享时大小写不敏感
 * ============================================================ */
CF.rng = (function () {
  var SEED_LEN = 12;
  var BASE36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  /* ---------- 128 位字符串哈希 ---------- */
  // 输出 4 个 uint32，充分雪崩，保证相似种子也扩散到完全不同的状态
  function hashSeed128(str) {
    var s = String(str == null ? '' : str).toUpperCase();
    var h0 = 0x9e3779b9 >>> 0;
    var h1 = 0x85ebca6b >>> 0;
    var h2 = 0xc2b2ae35 >>> 0;
    var h3 = 0x27d4eb2f >>> 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charCodeAt(i);
      h0 = Math.imul(h0 ^ ch, 2654435761) >>> 0;
      h1 = Math.imul(h1 ^ ch, 1597334677) >>> 0;
      h2 = Math.imul(h2 ^ ch, 2246822519) >>> 0;
      h3 = Math.imul(h3 ^ ch, 3266489917) >>> 0;
    }
    // 混入长度，避免只差长度的种子退化
    h0 = Math.imul(h0 ^ s.length, 2246822519) >>> 0;
    h1 = Math.imul(h1 ^ s.length, 3266489917) >>> 0;
    h2 = Math.imul(h2 ^ (s.length + 0x9e3779b9), 668265263) >>> 0;
    h3 = Math.imul(h3 ^ (s.length + 0x85ebca6b), 1274126177) >>> 0;
    // 四轮雪崩（splitmix 风格终结器）
    for (var r = 0; r < 4; r++) {
      h0 = Math.imul(h0 ^ (h0 >>> 16), 2246822519) >>> 0;
      h1 = Math.imul(h1 ^ (h1 >>> 16), 3266489917) >>> 0;
      h2 = Math.imul(h2 ^ (h2 >>> 17), 668265263) >>> 0;
      h3 = Math.imul(h3 ^ (h3 >>> 17), 1274126177) >>> 0;
    }
    // xoshiro 状态不能全 0
    if ((h0 | h1 | h2 | h3) === 0) {
      h0 = 0x9e3779b9 >>> 0; h1 = 0x85ebca6b >>> 0;
      h2 = 0xc2b2ae35 >>> 0; h3 = 0x27d4eb2f >>> 0;
    }
    return [h0, h1, h2, h3];
  }

  /* ---------- 32 位循环左移 ---------- */
  function rotl32(x, k) {
    x = x >>> 0;
    return ((x << k) | (x >>> (32 - k))) >>> 0;
  }

  /* ---------- xoshiro128**（4×uint32 状态） ---------- */
  function xoshiro128ss(s) {
    return function () {
      var result = Math.imul(rotl32(Math.imul(s[1], 5), 7), 9) >>> 0;
      var t = (s[1] << 9) >>> 0;
      s[2] = (s[2] ^ s[0]) >>> 0;
      s[3] = (s[3] ^ s[1]) >>> 0;
      s[1] = (s[1] ^ s[2]) >>> 0;
      s[0] = (s[0] ^ s[3]) >>> 0;
      s[2] = (s[2] ^ t) >>> 0;
      s[3] = rotl32(s[3], 11);
      return result / 4294967296; // [0,1)
    };
  }

  function makeRng(seed) {
    var key = (typeof seed === 'number') ? String(seed) : (seed == null ? '' : String(seed));
    var state = hashSeed128(key);   // 只读原始状态（用于比对/调试）
    var s = state.slice();          // 可变工作状态
    var next = xoshiro128ss(s);
    return {
      state: state,
      seed: key,
      next: next,
      // [0,1)
      r: next,
      // [min, max] 整数
      int: function (min, max) {
        return Math.floor(next() * (max - min + 1)) + min;
      },
      // [0,1)
      float: function () { return next(); },
      // 从数组取一个
      pick: function (arr) { return arr[Math.floor(next() * arr.length)]; },
      // 取 n 个不重复
      sample: function (arr, n) {
        var copy = arr.slice();
        var out = [];
        for (var i = 0; i < n && copy.length; i++) {
          var idx = Math.floor(next() * copy.length);
          out.push(copy.splice(idx, 1)[0]);
        }
        return out;
      },
      // 洗牌（返回新数组）
      shuffle: function (arr) {
        var copy = arr.slice();
        for (var i = copy.length - 1; i > 0; i--) {
          var j = Math.floor(next() * (i + 1));
          var tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp;
        }
        return copy;
      },
      // 加权 pick：items 为 [{v, w}]
      weighted: function (items) {
        var total = 0;
        for (var i = 0; i < items.length; i++) total += items[i].w || 1;
        var r = next() * total;
        for (var k = 0; k < items.length; k++) {
          r -= (items[k].w || 1);
          if (r <= 0) return items[k].v;
        }
        return items[items.length - 1].v;
      },
      // 布尔
      chance: function (p) { return next() < p; }
    };
  }

  // 生成一个 12 位完整 36 进制种子（26 字母 + 10 数字）
  function randomSeed(len) {
    var n = (typeof len === 'number' && len > 0) ? len : SEED_LEN;
    var out = '';
    var g = (typeof globalThis !== 'undefined' && globalThis.crypto) ? globalThis.crypto :
            (typeof window !== 'undefined' && window.crypto) ? window.crypto : null;
    if (g && g.getRandomValues) {
      var buf = new Uint32Array(n);
      g.getRandomValues(buf);
      for (var i = 0; i < n; i++) out += BASE36[buf[i] % 36];
    } else {
      for (var j = 0; j < n; j++) out += BASE36[Math.floor(Math.random() * 36)];
    }
    return out;
  }

  return { makeRng: makeRng, hashSeed: hashSeed128, randomSeed: randomSeed, SEED_LEN: SEED_LEN };
})();
