'use strict';
var CF = window.CF || (window.CF = {});

/* ============================================================
 * CASE FILE · 启动入口
 * ============================================================ */
(function () {
  let state = null;

  const UI = CF.ui;

  // 笔记本按种子持久化（刷新不丢，同一种子分享时各自独立）
  const nbKey = seed => 'casefile:notebook:' + String(seed);
  function loadNotebook() {
    if (!state) return;
    try {
      const saved = localStorage.getItem(nbKey(state.case.seed));
      if (saved != null) state.notebook = saved;
      CF.game.syncFoundFromNotebook(state); // 从已保存笔记恢复已发现的线索（刷新不丢）
    } catch (e) { /* 隐私模式等忽略 */ }
  }
  function saveNotebook(text) {
    if (!state) return;
    try { localStorage.setItem(nbKey(state.case.seed), text == null ? '' : text); } catch (e) {}
  }

  function boot() {
    // 标题页统计
    try {
      const space = CF.generator.estimateSpace();
      document.getElementById('title-stats').textContent =
        `理论组合空间 ≈ ${space.toLocaleString()} 种 · 每局种子唯一 · 本地运行，零网络请求`;
    } catch (e) { /* ignore */ }

    // 绑定静态按钮
    document.getElementById('btn-new').onclick = () => startNew(CF.rng.randomSeed());
    document.getElementById('btn-seed').onclick = () => UI.openSeedModal(seed => startNew(seed));
    document.getElementById('btn-import').onclick = () => UI.openImportModal(caseObj => startFromImport(caseObj));

    document.getElementById('btn-copy-seed').onclick = async () => {
      if (!state) return;
      const ok = await CF.io.copyText(state.case.seed);
      UI.toast(ok ? '种子已复制：' + state.case.seed : '复制失败，请手动选择', ok ? 'ok' : 'err');
    };
    document.getElementById('btn-brief-export').onclick = () => exportCase();
    document.getElementById('btn-brief-back').onclick = () => UI.show('title');
    document.getElementById('btn-start-investigate').onclick = () => {
      CF.game.startInvestigating(state);
      UI.show('investigation');
      UI.renderInvestigation(state);
    };

    // 调查页 handlers
    UI.bind({
      onSearch: locId => CF.game.search(state, locId),
      onInterrogate: id => CF.game.interrogate(state, id),
      onNotebookChange: text => saveNotebook(text)
    });
    document.getElementById('btn-case-brief').onclick = () => UI.openCaseBrief(state);
    document.getElementById('btn-rel-graph').onclick = () => UI.openRelationGraph(state);
    document.getElementById('btn-accuse').onclick = () => {
      UI.openAccuse(state, suspectId => {
        const r = CF.game.accuse(state, suspectId);
        if (r.correct) {
          UI.toast('指认正确！案件告破', 'ok');
          setTimeout(finish, 500);
        } else if (r.over) {
          UI.toast('指认错误，机会用尽……案件悬而未决', 'err');
          setTimeout(finish, 700);
        } else {
          const name = state.case.suspects.find(s => s.id === suspectId)?.name;
          UI.toast(`${name} 不是真凶，剩余 ${r.attemptsLeft} 次机会`, 'err');
          UI.renderInvestigation(state);
        }
      });
    };
    document.getElementById('btn-inv-export').onclick = () => exportCase();
    document.getElementById('btn-inv-new').onclick = () => {
      if (confirm('放弃当前案件，开始新案件？')) startNew(CF.rng.randomSeed());
    };

    // 结案页
    document.getElementById('btn-res-again').onclick = () => startNew(CF.rng.randomSeed());
    document.getElementById('btn-res-home').onclick = () => UI.show('title');
    document.getElementById('btn-res-export').onclick = () => exportCase();
    document.getElementById('btn-res-share').onclick = async () => {
      if (!state) return;
      const ok = await CF.io.copyText(state.case.seed);
      UI.toast(ok ? '种子已复制，发给朋友用同一种子开始吧' : '复制失败', ok ? 'ok' : 'err');
    };

    // 关闭弹窗
    document.getElementById('modal-close').onclick = () => UI.closeModal();
    document.getElementById('modal').addEventListener('click', e => {
      if (e.target.id === 'modal') UI.closeModal();
    });

    UI.show('title');
  }

  function startNew(seed) {
    try {
      state = CF.game.newGame(seed);
    } catch (e) {
      UI.toast('生成失败：' + e.message, 'err');
      return;
    }
    loadNotebook();
    UI.show('briefing');
    UI.renderBriefing(state);
  }

  function startFromImport(caseObj) {
    try {
      state = CF.game.loadGame(caseObj);
    } catch (e) {
      UI.toast('载入失败：' + e.message, 'err');
      return;
    }
    loadNotebook();
    UI.show('briefing');
    UI.renderBriefing(state);
    UI.toast('剧本导入成功', 'ok');
  }

  function finish() {
    UI.show('resolution');
    UI.renderResolution(state);
  }

  function exportCase() {
    if (!state) return;
    const text = CF.io.exportJSON(state.case);
    CF.io.download('casefile-' + state.case.seed + '.json', text);
    UI.toast('剧本已导出（含答案，JSON）', 'ok');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
