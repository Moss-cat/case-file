'use strict';
var CF = window.CF || (window.CF = {});

/* ============================================================
 * CASE FILE · 调查状态机
 * 纯模型层：不操作 DOM，只维护状态与判定
 * ============================================================ */
CF.game = (function () {
  const MAX_ATTEMPTS = 1;

  function makeState(caseObj) {
    // 防御性拷贝线索的 found 状态（不污染源对象，便于重开）
    const c = JSON.parse(JSON.stringify(caseObj));
    c.clues.forEach(cl => { cl.found = false; });
    return {
      case: c,
      searched: new Set(),
      interrogated: new Set(),
      attempts: MAX_ATTEMPTS,
      status: 'briefing', // briefing | investigating | won | lost
      wrongAccusations: [],
      log: [],
      notebook: '',          // 玩家手写的调查笔记（字符串）
      reading: null,         // 当前阅读窗：{ type:'location'|'suspect', id }
      askedQuestions: new Set()  // 已追问过的问题 key：`${suspectId}:${qId}`
    };
  }

  function newGame(seed) {
    const caseObj = CF.generator.genCase(seed);
    const st = makeState(caseObj);
    st.status = 'briefing';
    return st;
  }

  function loadGame(caseObj) {
    CF.generator.verify(caseObj); // 导入的剧本也要可解
    const st = makeState(caseObj);
    st.status = 'briefing';
    return st;
  }

  function startInvestigating(st) { if (st.status === 'briefing') st.status = 'investigating'; }

  // 某条线索是否已被发现：只有玩家主动（停留/绕圈/加入笔记）才算发现
  function isClueFound(st, cl) { return !!cl.found; }

  // 只登记「已勘查」进度；线索不再自动发现，需玩家停留/绕圈/加入笔记
  function search(st, locId) {
    if (st.status !== 'investigating') return { found: [], already: true };
    if (st.searched.has(locId)) return { found: [], already: true };
    st.searched.add(locId);
    return { found: [], already: false };
  }

  function interrogate(st, suspectId) {
    if (st.status !== 'investigating') return { lines: [], found: [], already: true };
    if (st.interrogated.has(suspectId)) return { lines: [], found: [], already: true };
    st.interrogated.add(suspectId);
    const lines = (st.case.testimonies[suspectId] || []).slice();
    return { lines, found: [], already: false };
  }

  // 玩家主动发现一条线索（停留/绕圈/加入笔记），幂等，返回是否为新发现
  function discoverClue(st, clueId) {
    const cl = st.case.clues.find(x => x.id === clueId);
    if (!cl || cl.found) return false;
    cl.found = true;
    return true;
  }

  // 根据笔记本内容反查：玩家记下的文本若包含某条线索原文，则视为已发现（刷新后也能恢复）
  function syncFoundFromNotebook(st) {
    if (!st.notebook) return 0;
    let n = 0;
    st.case.clues.forEach(cl => {
      if (!cl.found && cl.text && st.notebook.indexOf(cl.text) >= 0) { cl.found = true; n++; }
    });
    return n;
  }

  function accuse(st, suspectId) {
    if (st.status !== 'investigating') return { correct: false, over: true };
    const correct = suspectId === st.case.culpritId;
    if (correct) {
      st.status = 'won';
      return { correct: true, over: true, attemptsLeft: st.attempts };
    } else {
      st.attempts -= 1;
      st.wrongAccusations.push(suspectId);
      if (st.attempts <= 0) {
        st.status = 'lost';
        return { correct: false, over: true, attemptsLeft: 0 };
      }
      return { correct: false, over: false, attemptsLeft: st.attempts };
    }
  }

  /* ---------- 阅读窗 ---------- */
  function setReading(st, type, id) {
    st.reading = (type && id) ? { type, id } : null;
  }

  /* ---------- 笔记本（玩家手写） ---------- */
  function setNotebook(st, text) { st.notebook = String(text == null ? '' : text); }

  // 追加一段（通常来自划词右键）；source 可选，作为来源标注
  function appendNotebook(st, text, source) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return false;
    const head = source ? `【${source}】\n` : '';
    const sep = st.notebook && !st.notebook.endsWith('\n') ? '\n\n' : (st.notebook ? '' : '');
    st.notebook = st.notebook + sep + head + t + '\n';
    return true;
  }

  // 导出为 .txt 文本
  function exportNotebook(st) {
    const c = st.case;
    const lines = [];
    lines.push('CASE FILE · 调查笔记');
    lines.push('种子：' + c.seed);
    lines.push(`死者：${c.victim.name}（${c.victim.gender === 'F' ? '女' : '男'} · ${c.victim.age}岁 · ${c.victim.job}）`);
    lines.push(`案发：${c.tod}  地点：${c.scene.name}  死因：${c.scene.method.name}`);
    try { lines.push('导出时间：' + new Date().toLocaleString()); } catch (e) {}
    lines.push('────────────────────────────────────');
    lines.push(st.notebook || '（笔记为空）');
    lines.push('────────────────────────────────────');
    return lines.join('\n');
  }

  // 对外暴露的嫌疑人公开信息（隐藏真凶标记与真实不在场）
  function publicSuspect(st, s) {
    return {
      id: s.id,
      name: s.name,
      gender: s.gender,
      age: s.age,
      job: s.job,
      relation: s.relation,
      claimedAlibi: s.claimedAlibi,
      traits: s.traits || {}
    };
  }

  function foundClues(st) {
    return st.case.clues.filter(cl => cl.found);
  }

  function progress(st) {
    const total = st.case.clues.length;
    const found = st.case.clues.filter(cl => isClueFound(st, cl)).length;
    return {
      foundClues: found,
      totalClues: total,
      searchedLocs: st.searched.size,
      totalLocs: st.case.locations.length,
      interrogated: st.interrogated.size,
      totalSuspects: st.case.suspects.length
    };
  }

  // 推理辅助：根据已发现线索，给出每个嫌疑人的"疑点计数"（仅用于 UI 提示，不替玩家下结论）
  function suspicionBoard(st) {
    const counts = {};
    st.case.suspects.forEach(s => { counts[s.id] = { inc: 0, clear: 0, herring: 0 }; });
    st.case.clues.forEach(cl => {
      if (!isClueFound(st, cl) || !cl.points) return;
      const b = counts[cl.points];
      if (!b) return;
      if (cl.cat === 'confirm') b.clear += 1;
      else if (cl.cat === 'herring') b.herring += 1;
      else b.inc += 1; // scene/motive/break/timeline
    });
    return counts;
  }

  // 盘问可追问问题：只有当 requires 指向的线索已被「调查到」（或 requires=null 且已发现任意线索）才解锁，且未被问过
  function availableQuestions(st, suspectId) {
    const qs = (st.case.questions && st.case.questions[suspectId]) || [];
    if (!qs.length) return [];
    const found = new Set();
    let anyFound = false;
    st.case.clues.forEach(cl => { if (cl.found) { found.add(cl.id); anyFound = true; } });
    const asked = st.askedQuestions || (st.askedQuestions = new Set());
    return qs.filter(q => {
      if (asked.has(suspectId + ':' + q.id)) return false;
      if (q.requires === null) return anyFound;
      return found.has(q.requires);
    });
  }

  // 执行一次追问：校验解锁条件后标记已问，返回 { q, a }；不满足则返回 null
  function askQuestion(st, suspectId, qId) {
    const q = availableQuestions(st, suspectId).find(x => x.id === qId);
    if (!q) return null;
    (st.askedQuestions || (st.askedQuestions = new Set())).add(suspectId + ':' + qId);
    return { q: q.q, a: q.a };
  }

  return {
    newGame, loadGame, startInvestigating,
    search, interrogate, accuse,
    setReading, setNotebook, appendNotebook, exportNotebook,
    isClueFound, publicSuspect, foundClues, progress, suspicionBoard,
    availableQuestions, askQuestion,
    discoverClue, syncFoundFromNotebook,
    MAX_ATTEMPTS
  };
})();
