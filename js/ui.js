'use strict';
var CF = window.CF || (window.CF = {});

/* ============================================================
 * CASE FILE · 界面层（v2 · 纯文本推理）
 * 调查页三栏：左 调查目录 / 中 阅读窗 / 右 笔记本
 * 线索不再自动弹出，也不做任何标记/计数/提示；
 * 玩家细读、停留、划词记录，是否「掌握」只记在内部，界面不露痕迹。
 * ============================================================ */
CF.ui = (function () {
  const $ = id => document.getElementById(id);
  const H = {}; // handlers
  let curSt = null;
  let wired = false;

  function bind(h) { Object.assign(H, h); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  }

  // 嫌疑人体貌特征档（一行紧凑展示），供玩家与现场物证自行对比
  function traitsLine(p) {
    if (!p.traits || !CF.data || !CF.data.TRAITS) return '';
    return Object.keys(CF.data.TRAITS).map(k => `${CF.data.TRAITS[k].label}：${esc(p.traits[k] || '')}`).join(' · ');
  }

  // 完整嫌疑人卡片（姓名/性别年龄职业/与死者关系/声称不在场/体貌特征），简报·案件简报·关系图共用
  function suspectCard(st, s) {
    const p = CF.game.publicSuspect(st, s);
    return `<div class="suspect-card">
      <div class="sname">${esc(p.name)}</div>
      <div class="smeta">${p.gender === 'F' ? '女' : '男'} · ${p.age}岁 · ${esc(p.job)}<br>与死者关系：${esc(p.relation)}</div>
      <div class="salibi">声称案发时在：${esc(p.claimedAlibi)}</div>
      <div class="straits">${traitsLine(p)}</div>
    </div>`;
  }

  function show(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const el = $('screen-' + name);
    if (el) el.classList.add('active');
    window.scrollTo(0, 0);
  }

  /* ---------------- Toast ---------------- */
  let toastTimer = null;
  function toast(msg, type) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (type ? ' ' + type : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 2200);
  }

  /* ---------------- Modal ---------------- */
  function openModal(title, bodyHTML) {
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = bodyHTML;
    $('modal').classList.remove('hidden');
  }
  function closeModal() { $('modal').classList.add('hidden'); }

  const CAT_LABEL = {
    scene: '现场物证', motive: '动机', timeline: '时间线',
    break: '打破伪证', confirm: '不在场证明', herring: '疑点',
    context: '背景', secret: '隐私线索'
  };

  /* ---------------- 简报 ---------------- */
  function renderBriefing(st) {
    curSt = st;
    const c = st.case;
    $('brief-seed').textContent = c.seed;
    $('brief-victim').innerHTML = `
      <div style="color:var(--gold);font-family:Georgia,serif;font-size:20px;letter-spacing:.06em">案件简报</div>
      <div class="vrow">
        <span class="chip gold">死者：${c.victim.name}（${c.victim.gender === 'F' ? '女' : '男'} · ${c.victim.age}岁）</span>
        <span class="chip">职业：${c.victim.job}</span>
        <span class="chip">案发时间：${c.tod}</span>
        <span class="chip">地点：${c.scene.name}</span>
        <span class="chip">死因：${c.scene.method.name}（${c.scene.method.desc}）</span>
        <span class="chip">嫌疑人 ${c.suspects.length} 名</span>
        <span class="chip">可搜证地点 ${c.locations.length} 处</span>
        <span class="chip">待核线索散落在各处，需自行甄别比对</span>
      </div>`;
    $('brief-suspects').innerHTML = c.suspects.map(s => suspectCard(st, s)).join('');
    $('brief-locations').innerHTML = c.locations.map(l => `<span class="loc-pill">${l.name}</span>`).join('');
  }

  /* ---------------- 阅读窗内容 ---------------- */
  function readingSourceLabel(st) {
    if (!st || !st.reading) return '';
    const c = st.case;
    if (st.reading.type === 'location') {
      const l = c.locations.find(x => x.id === st.reading.id);
      return l ? l.name : '地点';
    }
    const s = c.suspects.find(x => x.id === st.reading.id);
    return s ? `${s.name} 的口供` : '口供';
  }

  // 把一段纯文本里出现的各条线索原文包成 <span class="clue-hot">：仅用于判定停留/划词，外观与正文完全一致，不给任何暗示
  // clueList: 候选线索（同地点 / 同口供）；foundFn(cl) -> 是否已发现
  function wrapHotSpans(text, clueList, foundFn) {
    const ranges = [];
    clueList.forEach(cl => {
      if (!cl.text) return;
      const idx = text.indexOf(cl.text);
      if (idx >= 0) ranges.push({ start: idx, end: idx + cl.text.length, cl });
    });
    // 同起点优先长文本，避免短线索吃掉长线索的前缀；重叠区间跳过
    ranges.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
    const kept = [];
    let cursor = 0;
    for (const r of ranges) {
      if (r.start < cursor) continue;
      kept.push(r);
      cursor = r.end;
    }
    let out = '', pos = 0;
    for (const r of kept) {
      out += esc(text.slice(pos, r.start));
      const found = foundFn(r.cl);
      out += `<span class="clue-hot ${found ? 'found' : ''}" data-clue="${r.cl.id}">${esc(text.slice(r.start, r.end))}</span>`;
      pos = r.end;
    }
    out += esc(text.slice(pos));
    return out;
  }

  function renderReader(st) {
    const c = st.case;
    const r = st.reading;
    const el = $('inv-reader');
    if (!r) {
      $('reader-title').textContent = '阅读窗';
      el.innerHTML = '<div class="reader-empty">从左侧选择一个地点或嫌疑人，开始阅读。<br>线索藏在叙述与口供里，不会标出，也不会提示——像侦探一样细读，把可疑之处记进笔记本。</div>';
      return;
    }
    if (r.type === 'location') {
      const loc = c.locations.find(l => l.id === r.id);
      $('reader-title').textContent = loc.name;
      const hereClues = c.clues.filter(cl => cl.placeAt === loc.id);
      const narrativeHtml = wrapHotSpans(loc.narrative, hereClues, cl => CF.game.isClueFound(st, cl));
      el.innerHTML = `<div class="r-desc">${esc(loc.desc)}</div><div class="r-text">${narrativeHtml}</div>`;
    } else {
      const s = c.suspects.find(x => x.id === r.id);
      const p = CF.game.publicSuspect(st, s);
      $('reader-title').textContent = '盘问 · ' + p.name;
      const lines = (c.testimonies[s.id] || []).map(t => `<p>「${esc(t)}」</p>`).join('');
      // 旁证：盘问所得材料，文本始终可见；是否算「已掌握」由玩家自己的判断决定，界面不作标记
      const ev = c.clues.filter(cl => cl.viaTestimony === s.id);
      const evHtml = ev.length
        ? `<div class="r-ev"><div class="r-ev-label">旁证（盘问所得）</div>${ev.map(cl => {
            const found = CF.game.isClueFound(st, cl);
            return `<p>· <span class="clue-hot ${found ? 'found' : ''}" data-clue="${cl.id}">${esc(cl.text)}</span></p>`;
          }).join('')}</div>`
        : '';
      // 盘问追问：已问过的 Q&A + 当前解锁的可追问按钮
      const allQs = (c.questions && c.questions[s.id]) || [];
      const askedSet = st.askedQuestions || new Set();
      const askedHtml = allQs.filter(q => askedSet.has(s.id + ':' + q.id))
        .map(q => `<div class="q-asked"><div class="q-q">问：${esc(q.q)}</div><div class="q-a">答：${esc(q.a)}</div></div>`).join('');
      const avail = CF.game.availableQuestions(st, s.id);
      const availHtml = avail.length
        ? avail.map(q => `<button class="q-btn" data-sid="${s.id}" data-qid="${q.id}">${esc(q.q)}</button>`).join('')
        : '';
      const qBlock = (askedHtml || availHtml)
        ? `<div class="r-questions"><div class="r-q-label">追问记录 · 可追问问题</div>${askedHtml}${availHtml}</div>`
        : `<div class="r-questions"><div class="r-q-label">追问</div><div class="q-hint">尚未掌握可供追问的线索。继续搜证或盘问其他人，线索到位后此处会出现可追问的问题。</div></div>`;
      el.innerHTML = `<div class="r-meta">${p.gender === 'F' ? '女' : '男'} · ${p.age}岁 · ${p.job} · 与死者：${p.relation}<br>声称案发时在：${esc(p.claimedAlibi)}<br><span class="straits">${traitsLine(p)}</span></div>
        <div class="r-testimony">${lines}</div>${evHtml}${qBlock}`;
    }
  }

  function syncNotebookUI(st) {
    const ta = $('inv-notebook');
    if (ta && ta.value !== st.notebook) ta.value = st.notebook;
    const cnt = $('nb-count');
    if (cnt) cnt.textContent = (st.notebook ? st.notebook.length : 0) + ' 字';
  }

  /* ---------------- 调查页 ---------------- */
  function renderInvestigation(st) {
    curSt = st;
    wireOnce();
    const c = st.case;
    $('inv-seed').textContent = c.seed;
    const hearts = '❤'.repeat(st.attempts) + '♡'.repeat(CF.game.MAX_ATTEMPTS - st.attempts);
    $('inv-attempts').innerHTML = '指认机会：<span style="color:#ff7a8a">' + hearts + '</span>';
    const p = CF.game.progress(st);
    $('inv-progress').textContent = `搜证 ${p.searchedLocs}/${p.totalLocs} · 盘问 ${p.interrogated}/${p.totalSuspects}`;

    // 左：地点
    $('inv-locations').innerHTML = c.locations.map(l => {
      const done = st.searched.has(l.id);
      const active = st.reading && st.reading.type === 'location' && st.reading.id === l.id;
      return `<div class="dir-item ${done ? 'done' : ''} ${active ? 'active' : ''}" data-type="location" data-id="${l.id}">
        <span class="dot ${done ? 'ok' : ''}">${done ? '✓' : ''}</span>
        <span class="di-name">${esc(l.name)}</span>
      </div>`;
    }).join('');
    // 左：嫌疑人
    $('inv-suspects').innerHTML = c.suspects.map(s => {
      const p = CF.game.publicSuspect(st, s);
      const done = st.interrogated.has(s.id);
      const wrong = st.wrongAccusations.includes(s.id);
      const active = st.reading && st.reading.type === 'suspect' && st.reading.id === s.id;
      return `<div class="dir-item ${done ? 'done' : ''} ${active ? 'active' : ''} ${wrong ? 'wrong' : ''}" data-type="suspect" data-id="${s.id}">
        <span class="dot ${done ? 'ok' : ''}">${done ? '✓' : ''}</span>
        <span class="di-name">${esc(p.name)}${wrong ? ' <span style="color:var(--red)">✗</span>' : ''}</span>
        <span class="di-sub">${esc(p.job)}</span>
      </div>`;
    }).join('');

    // 绑定目录点击（用委托，避免重复绑定）
    ['inv-locations', 'inv-suspects'].forEach(pid => {
      const box = $(pid);
      box.onclick = e => {
        const item = e.target.closest('.dir-item');
        if (!item) return;
        const type = item.dataset.type, id = item.dataset.id;
        if (type === 'location') {
          H.onSearch(id);             // 标记已勘查（幂等）
          CF.game.setReading(st, 'location', id);
        } else {
          H.onInterrogate(id);        // 标记已盘问（幂等）
          CF.game.setReading(st, 'suspect', id);
        }
        renderInvestigation(st);
      };
    });

    renderReader(st);
    syncNotebookUI(st);
  }

  /* ---------------- 右键菜单 / 笔记本 交互（只绑一次） ---------------- */
  function hideCtx() { $('ctx-menu').classList.add('hidden'); }

  function getReaderSelection() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return '';
    const range = sel.getRangeAt(0);
    const reader = $('inv-reader');
    if (!reader || !reader.contains(range.commonAncestorContainer)) return '';
    return sel.toString();
  }

  function addSelectionToNotebook() {
    if (!curSt) return;
    const txt = getReaderSelection();
    if (!txt) { toast('请先在阅读窗里选中一段文字', 'err'); return; }
    CF.game.appendNotebook(curSt, txt, readingSourceLabel(curSt));
    CF.game.syncFoundFromNotebook(curSt); // 记下的内容若含线索原文，静默记为已掌握（不提示）
    syncNotebookUI(curSt);
    if (H.onNotebookChange) H.onNotebookChange(curSt.notebook);
    renderInvestigation(curSt);
    toast('已加入笔记本', 'ok');
  }

  function wireOnce() {
    if (wired) return;
    wired = true;

    // 阅读窗右键菜单
    $('inv-reader').addEventListener('contextmenu', e => {
      const txt = getReaderSelection();
      if (!txt) return; // 无选中则放行默认菜单
      e.preventDefault();
      const menu = $('ctx-menu');
      menu.style.left = Math.min(e.clientX, window.innerWidth - 160) + 'px';
      menu.style.top = Math.min(e.clientY, window.innerHeight - 90) + 'px';
      menu.classList.remove('hidden');
    });
    $('ctx-menu').querySelectorAll('.ctx-item').forEach(it => {
      it.addEventListener('click', () => {
        const act = it.dataset.act;
        const txt = getReaderSelection();
        hideCtx();
        if (!txt) return;
        if (act === 'add') addSelectionToNotebook();
        else if (act === 'copy') CF.io.copyText(txt).then(ok => toast(ok ? '已复制' : '复制失败', ok ? 'ok' : 'err'));
      });
    });
    // 关闭右键菜单
    document.addEventListener('mousedown', e => {
      if (!$('ctx-menu').contains(e.target)) hideCtx();
    });
    document.addEventListener('scroll', hideCtx, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') hideCtx(); });
    window.addEventListener('resize', hideCtx);

    // 工具栏：加入选中
    $('btn-add-selection').addEventListener('click', addSelectionToNotebook);

    // 盘问追问按钮（委托，阅读窗内容会重渲染）
    $('inv-reader').addEventListener('click', e => {
      const btn = e.target.closest('.q-btn');
      if (!btn || !curSt) return;
      const res = CF.game.askQuestion(curSt, btn.dataset.sid, btn.dataset.qid);
      if (res) {
        renderInvestigation(curSt);
        toast('已追问，对方给出了回答', 'ok');
      }
    });

    // 线索发现：鼠标在某段文字上明显停留，或来回进出（绕圈）数次，静默记为已掌握
    // 刻意外观零变化：不高亮、不弹提示、不看计数，玩家只能靠自己的推理
    const hoverState = {}; // clueId -> { enters, lastEnter, timer }
    const LINGER_MS = 1400, ENTERS_TO_DISCOVER = 3, ENTER_WINDOW_MS = 6000;
    const clearHover = id => { const h = hoverState[id]; if (h && h.timer) { clearTimeout(h.timer); h.timer = null; } };
    const tryDiscover = id => {
      if (!curSt) return;
      if (CF.game.discoverClue(curSt, id)) clearHover(id); // 不重渲染、不提示：身外无痕
    };
    $('inv-reader').addEventListener('mouseover', e => {
      const span = e.target.closest && e.target.closest('.clue-hot');
      if (!span || span.classList.contains('found')) return;
      const rt = e.relatedTarget;
      if (rt && span.contains(rt)) return; // 仍在 span 内部移动，不算新进入
      const id = span.dataset.clue;
      const now = Date.now();
      const h = hoverState[id] || (hoverState[id] = { enters: 0, lastEnter: 0 });
      if (now - h.lastEnter > ENTER_WINDOW_MS) h.enters = 0;
      h.enters += 1; h.lastEnter = now;
      if (h.enters >= ENTERS_TO_DISCOVER) { tryDiscover(id); return; }
      clearHover(id);
      h.timer = setTimeout(() => { if (hoverState[id]) tryDiscover(id); }, LINGER_MS);
    });
    $('inv-reader').addEventListener('mouseout', e => {
      const span = e.target.closest && e.target.closest('.clue-hot');
      if (!span) return;
      const rt = e.relatedTarget;
      if (rt && span.contains(rt)) return; // 只是移到 span 内部子节点，未真正离开
      clearHover(span.dataset.clue);
    });

    // 笔记本：输入即保存
    const ta = $('inv-notebook');
    ta.addEventListener('input', () => {
      if (!curSt) return;
      CF.game.setNotebook(curSt, ta.value);
      CF.game.syncFoundFromNotebook(curSt); // 静默同步，不改动界面与光标
      const cnt = $('nb-count');
      if (cnt) cnt.textContent = ta.value.length + ' 字';
      if (H.onNotebookChange) H.onNotebookChange(ta.value);
    });

    // 导出日志
    $('btn-export-notebook').addEventListener('click', () => {
      if (!curSt) return;
      const txt = CF.game.exportNotebook(curSt);
      CF.io.download('casefile-notebook-' + curSt.case.seed + '.txt', txt);
      toast('日志已导出为 .txt', 'ok');
    });
    // 清空笔记
    $('btn-clear-notebook').addEventListener('click', () => {
      if (!curSt) return;
      if (!confirm('确定清空当前笔记本？此操作不可撤销。')) return;
      CF.game.setNotebook(curSt, '');
      syncNotebookUI(curSt);
      if (H.onNotebookChange) H.onNotebookChange('');
      toast('笔记本已清空', 'ok');
    });
  }

  /* ---------------- 结案页 ---------------- */
  function renderResolution(st) {
    curSt = st;
    const c = st.case;
    const won = st.status === 'won';
    const culprit = c.suspects.find(s => s.id === c.culpritId);
    $('res-banner').className = 'banner ' + (won ? 'win' : 'lose');
    $('res-banner').textContent = won ? '✓ 案件告破 · 真凶落网' : '✗ 案件悬而未决 · 真凶逃脱';
    const wrongNote = st.wrongAccusations.length
      ? `<div class="sol-line" style="color:var(--red)">错误指认：${st.wrongAccusations.map(id => c.suspects.find(s => s.id === id)?.name).join('、')}</div>` : '';

    // 谎言揭示：谁在撒谎、各自掩盖什么
    const lies = [{
      name: culprit.name, topic: '杀人',
      lied: `谎称案发时在 ${culprit.claimedAlibi}`,
      truth: `其实当时就在 ${c.scene.name} 作案`
    }];
    (c.solution.secretsReveal || []).forEach(s => lies.push({
      name: s.name, topic: s.topic,
      lied: `谎称案发时在 ${s.claimed}`,
      truth: `其实在 ${s.actually}——${s.truth}`
    }));
    const liesHtml = lies.map(l =>
      `<div class="lie-row"><span class="lie-topic">${esc(l.topic)}</span>
       <b>${esc(l.name)}</b>：${esc(l.lied)}；<span style="color:var(--muted)">${esc(l.truth)}</span></div>`
    ).join('');

    $('res-solution').innerHTML = `
      <div class="sol-line"><b>真凶</b>：${culprit.name}（${culprit.gender === 'F' ? '女' : '男'} · ${culprit.age}岁 · ${culprit.job}，与死者是${culprit.relation}）</div>
      <div class="sol-line"><b>动机</b>：${c.motive.phrase}</div>
      <div class="sol-line">${c.motive.detail}</div>
      <div class="sol-line" style="margin-top:10px"><b>供述</b>：${c.solution.confession}</div>
      <div class="sol-line" style="margin-top:10px"><b>案发经过</b>：</div>
      ${c.solution.fullTimeline.map(t => `<div class="sol-line">· ${t}</div>`).join('')}
      <div class="sol-line" style="margin-top:14px"><b>谁在撒谎 · 各自掩盖了什么</b></div>
      ${liesHtml}
      ${wrongNote}`;

    // 全线索对照（揭示指向与类别，含你是否读到）
    $('res-clues').innerHTML = c.clues.map(cl => {
      const target = cl.points ? c.suspects.find(s => s.id === cl.points)?.name : '无明确指向';
      const found = CF.game.isClueFound(st, cl);
      const src = cl.placeAt
        ? `地点：${c.locations.find(l => l.id === cl.placeAt)?.name || cl.placeAt}`
        : `口供：${cl.viaTestimony ? c.suspects.find(s => s.id === cl.viaTestimony)?.name : '-'}`;
      return `<div class="clue-card cat-${cl.cat}" style="${found ? '' : 'opacity:.55'}">
        <span class="ctag">${CAT_LABEL[cl.cat] || cl.cat}</span>${esc(cl.text)}
        <div class="csrc">指向：<b style="color:var(--gold)">${target}</b> · ${src} · ${found ? '已读到' : '未读到（你错过了这条）'}</div>
      </div>`;
    }).join('');
  }

  /* ---------------- 弹窗：回看案件简报 / 人物关系 ---------------- */
  function openCaseBrief(st) {
    const c = st.case;
    const susHtml = c.suspects.map(s => suspectCard(st, s)).join('');
    const body = `
      <div class="vrow" style="margin-bottom:14px">
        <span class="chip gold">死者：${esc(c.victim.name)}（${c.victim.gender === 'F' ? '女' : '男'} · ${c.victim.age}岁）</span>
        <span class="chip">职业：${esc(c.victim.job)}</span>
        <span class="chip">案发：${esc(c.tod)}</span>
        <span class="chip">地点：${esc(c.scene.name)}</span>
        <span class="chip">死因：${esc(c.scene.method.name)}</span>
      </div>
      <div class="suspect-grid">${susHtml}</div>`;
    openModal('案件简报 · 人物关系', body);
  }

  /* ---------------- 弹窗：人物关系图（调查中随时可看，免得死记） ---------------- */
  function openRelationGraph(st) {
    const c = st.case;
    const v = c.victim;
    const sus = c.suspects;
    const W = 640, H = 470, cx = 320, cy = 235, R = 168;
    const n = Math.max(sus.length, 1);
    const nodes = sus.map((s, i) => {
      const ang = -Math.PI / 2 + (2 * Math.PI * i) / n;
      return { s, x: cx + R * Math.cos(ang), y: cy + R * Math.sin(ang), ang };
    });
    const edges = nodes.map(({ s, x, y, ang }) => {
      const mx = cx + (x - cx) * 0.62;
      const my = cy + (y - cy) * 0.62;
      let deg = (ang * 180) / Math.PI;
      if (Math.cos(ang) < 0) deg += 180; // 文字始终正向可读
      return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="var(--line)" stroke-width="1.5"/>
        <text x="${mx}" y="${my}" transform="rotate(${deg} ${mx} ${my})" text-anchor="middle" dominant-baseline="middle" fill="var(--gold)" font-size="12" style="paint-order:stroke;stroke:#0c0f14;stroke-width:3.5px;stroke-linejoin:round">${esc(s.relation)}</text>`;
    }).join('');
    const suspectNodes = nodes.map(({ s, x, y }) => `
      <g>
        <circle cx="${x}" cy="${y}" r="33" fill="#151a24" stroke="var(--gold-dim)" stroke-width="1.5"/>
        <text x="${x}" y="${y - 3}" text-anchor="middle" dominant-baseline="middle" fill="#e2e6ee" font-size="14" font-weight="700">${esc(s.name)}</text>
        <text x="${x}" y="${y + 13}" text-anchor="middle" dominant-baseline="middle" fill="var(--muted)" font-size="10">${esc(s.job)}</text>
      </g>`).join('');
    const victimNode = `
      <circle cx="${cx}" cy="${cy}" r="40" fill="rgba(217,179,106,.14)" stroke="var(--gold)" stroke-width="2"/>
      <text x="${cx}" y="${cy - 12}" text-anchor="middle" dominant-baseline="middle" fill="var(--gold)" font-size="11" letter-spacing="2">死 者</text>
      <text x="${cx}" y="${cy + 6}" text-anchor="middle" dominant-baseline="middle" fill="#fff" font-size="16" font-weight="700">${esc(v.name)}</text>`;
    const svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:640px;height:auto;display:block;margin:0 auto">${edges}${victimNode}${suspectNodes}</svg>`;
    const cap = `<div style="text-align:center;color:var(--muted);font-size:12px;margin-top:8px;line-height:1.7">连线标注为该嫌疑人与死者的关系；下方为各人完整档案（关系 · 声称不在场 · 体貌特征），可与现场物证交叉比对。</div>`;
    const grid = `<div style="margin-top:18px"><div style="color:var(--gold);font-size:12px;letter-spacing:.1em;margin:0 0 8px">人物档案 · 完整版</div><div class="suspect-grid">${c.suspects.map(s => suspectCard(st, s)).join('')}</div></div>`;
    openModal('人物关系图', svg + cap + grid);
  }

  /* ---------------- 弹窗：指认 ---------------- */
  function openAccuse(st, onPick) {
    const list = st.case.suspects.map(s =>
      `<label class="accuse-opt"><input type="radio" name="acc" value="${s.id}"><div><div style="font-weight:700">${s.name}</div><div style="color:var(--muted);font-size:12px">${s.job} · ${s.relation}</div></div></label>`
    ).join('');
    openModal('指认凶手', `<p style="color:var(--muted);font-size:13px;margin:0 0 10px">你只有 ${st.attempts} 次指认机会，指错即结案。</p><div class="accuse-list">${list}</div>
      <div class="modal-actions"><button class="btn" id="acc-cancel">取消</button><button class="btn primary" id="acc-ok">确认指认</button></div>`);
    $('acc-cancel').onclick = closeModal;
    $('acc-ok').onclick = () => {
      const sel = document.querySelector('input[name=acc]:checked');
      if (!sel) { toast('请先选择一名嫌疑人', 'err'); return; }
      closeModal();
      onPick(sel.value);
    };
  }

  /* ---------------- 弹窗：输入种子 ---------------- */
  function openSeedModal(onSubmit) {
    openModal('输入案件种子', `<p style="color:var(--muted);font-size:13px;margin:0 0 10px">同一种子生成完全相同的案件，可与朋友比拼推理。</p>
      <input type="text" id="seed-input" placeholder="例如 ABC123" maxlength="16" autocomplete="off">
      <div class="modal-actions"><button class="btn" id="seed-cancel">取消</button><button class="btn primary" id="seed-ok">开始</button></div>`);
    const inp = $('seed-input');
    inp.focus();
    inp.onkeydown = e => { if (e.key === 'Enter') $('seed-ok').click(); };
    $('seed-cancel').onclick = closeModal;
    $('seed-ok').onclick = () => {
      const v = inp.value.trim();
      if (!v) { toast('请输入种子', 'err'); return; }
      closeModal(); onSubmit(v);
    };
  }

  /* ---------------- 弹窗：导入剧本 ---------------- */
  function openImportModal(onSubmit) {
    openModal('导入剧本 JSON', `<p style="color:var(--muted);font-size:13px;margin:0 0 10px">粘贴剧本 JSON，或选择本地 .json 文件。导入的剧本必须可解。</p>
      <input type="file" id="imp-file" accept="application/json,.json" style="margin-bottom:10px;color:var(--muted)">
      <textarea id="imp-text" placeholder='{"schema":"casefile/v1", ...}'></textarea>
      <div class="modal-actions"><button class="btn" id="imp-cancel">取消</button><button class="btn primary" id="imp-ok">导入并开始</button></div>`);
    $('imp-cancel').onclick = closeModal;
    $('imp-file').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const t = await CF.io.readFile(f); $('imp-text').value = t; toast('已读取文件，点击「导入并开始」', 'ok'); }
      catch (err) { toast('读取失败：' + err.message, 'err'); }
    };
    $('imp-ok').onclick = () => {
      const t = $('imp-text').value.trim();
      if (!t) { toast('请粘贴 JSON 或选择文件', 'err'); return; }
      try {
        const caseObj = CF.io.importJSON(t);
        closeModal(); onSubmit(caseObj);
      } catch (err) { toast(err.message, 'err'); }
    };
  }

  return { bind, show, toast, renderBriefing, renderInvestigation, renderResolution, openCaseBrief, openRelationGraph, openAccuse, openSeedModal, openImportModal, closeModal };
})();
