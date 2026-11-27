'use strict';
var CF = window.CF || (window.CF = {});

/* ============================================================
 * CASE FILE · 剧本导入 / 导出 JSON
 * 导出的是完整案件（含答案），用于分享、复盘或二次创作；
 * 玩家游玩时界面默认隐藏答案，直到指认结束。
 * ============================================================ */
CF.io = (function () {
  const SCHEMA = 'casefile/v1';

  function exportJSON(caseObj) {
    const clean = JSON.parse(JSON.stringify(caseObj));
    clean.schema = SCHEMA;
    clean.exportedAt = new Date().toISOString();
    // 线索 found 状态重置，确保导入方从零开始
    if (Array.isArray(clean.clues)) clean.clues.forEach(cl => { cl.found = false; });
    return JSON.stringify(clean, null, 2);
  }

  function importJSON(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { throw new Error('JSON 解析失败：' + e.message); }
    if (!obj || obj.schema !== SCHEMA) throw new Error('不是合法的 CASE FILE 剧本（schema 应为 ' + SCHEMA + '）');
    if (!Array.isArray(obj.suspects) || !Array.isArray(obj.clues) || !Array.isArray(obj.locations)) {
      throw new Error('剧本缺少必要字段（suspects / clues / locations）');
    }
    if (!obj.culpritId || !obj.victim || !obj.motive) throw new Error('剧本结构不完整');
    // 可解性校验
    CF.generator.verify(obj);
    obj.clues.forEach(cl => { cl.found = false; });
    return obj;
  }

  function download(filename, text) {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取文件失败'));
      reader.readAsText(file, 'utf-8');
    });
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fall through */ }
    // 降级
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch (e) { return false; }
  }

  return { exportJSON, importJSON, download, readFile, copyText, SCHEMA };
})();
