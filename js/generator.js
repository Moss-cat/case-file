'use strict';
var CF = window.CF || (window.CF = {});

/* ============================================================
 * CASE FILE · 案件生成引擎
 * 设计原则（v2 · 纯文本推理）：
 *   - 线索不再以「卡片」自动弹出，而是织进地点勘查的叙事段落里；
 *     玩家需要自己阅读、自己甄别、自己记笔记。
 *   - 不是只有凶手会撒谎：部分无辜者会为掩盖与凶案无关的私事作伪证，
 *     戳破的谎言可能只是在掩盖秘密，而非杀人——需玩家自行判断。
 * 保证可解的不变量：
 *   凶手   ≥1 现场物证 + ≥1 动机证据 + ≥1 打破其伪证的证据
 *   每个无辜者 ≥1 条可验证的不在场证明（即便撒谎，也会被证据戳穿并洗清嫌疑）
 *   带秘密的无辜者：其声称 ≠ 真实，且真实地点 ≠ 现场，并有一条暗示秘密的线索
 * ============================================================ */
CF.generator = (function () {
  const D = CF.data;

  function fill(text, vars) {
    if (text == null) return '';
    return text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''));
  }

  function endsPunct(s) { return /[。！？!?\.]$/.test(s || ''); }

  // 按地点类型返回可用氛围句池（避免“冰箱”出现在停车场）
  function flavorPool(loc) {
    const g = D.FLAVOR.general;
    if (loc.icon === 'home' || loc.icon === 'suspect') return g.concat(D.FLAVOR.home);
    if (loc.icon === 'office') return g.concat(D.FLAVOR.office);
    return g.concat(D.FLAVOR.public); // scene / public
  }

  function genName(rng, gender, age, used) {
    const oldP = gender === 'F' ? D.FEMALE_NAMES_OLD : D.MALE_NAMES_OLD;
    const yngP = gender === 'F' ? D.FEMALE_NAMES_YOUNG : D.MALE_NAMES_YOUNG;
    // 年长者(>=50)用老一代用字，年轻者(<=38)用新一代用字，中间世代两可，避免「56岁叫婧萌」式代际错位
    const pool = (age >= 50) ? oldP : (age <= 38) ? yngP : (rng.chance(0.5) ? oldP : yngP);
    let tries = 0;
    while (tries++ < 50) {
      const sn = rng.pick(D.SURNAMES);
      const given = rng.pick(pool);
      const name = rng.chance(0.55) ? sn + given : sn + given + rng.pick(pool);
      if (!used.has(name)) { used.add(name); return name; }
    }
    return rng.pick(D.SURNAMES) + rng.pick(pool) + tries;
  }

  function genCase(seed) {
    const rng = CF.rng.makeRng(seed);
    const used = new Set();
    const usedJobs = new Set();
    // 同案职业去重：避免出现两人同为「宠物店老板」这类撞卡
    function pickJobUniq() {
      let j = rng.pick(D.OCCUPATIONS).job, guard = 0;
      while (usedJobs.has(j) && guard++ < 200) j = rng.pick(D.OCCUPATIONS).job;
      usedJobs.add(j);
      return j;
    }
    const vars = {};

    /* ---------- 死者 ---------- */
    const vGender = rng.chance(0.5) ? 'M' : 'F';
    const vAge = rng.int(28, 68);
    const vName = genName(rng, vGender, vAge, used);
    const vJob = pickJobUniq();
    vars.V = vName;

    /* ---------- 案发时间 / 现场 / 手法 ---------- */
    const tod = rng.pick(D.TODS);
    const sceneType = rng.pick(D.SCENE_TYPES);
    const method = rng.pick(D.METHODS);
    vars.T = tod;
    vars.W = method.name;

    /* ---------- 嫌疑人（5~6 名，信息量撑到 20~30 分钟） ---------- */
    const N = rng.int(5, 6);
    const suspects = [];
    const relPool = rng.shuffle(D.RELATIONS);
    for (let i = 0; i < N; i++) {
      const g = rng.chance(0.5) ? 'M' : 'F';
      const age = rng.int(22, 65);
      const name = genName(rng, g, age, used);
      suspects.push({
        id: 's' + (i + 1),
        name, gender: g, age,
        job: pickJobUniq(),
        relation: relPool[i % relPool.length]
      });
    }
    // 恋爱类关系（前任/暗恋者）必须与死者异性，避免出现同性恋人；
    // 并保证至少一条职场/交易关系，不让整桌关系全是业余私交
    const ROMANCE = ['前任', '暗恋者'];
    const WORK_REL = ['同事', '上下级', '生意合伙人', '前雇主', '竞争对手', '前同事', '客户', '供货商'];
    suspects.forEach((s, i) => {
      if (ROMANCE.includes(s.relation) && s.gender === vGender) {
        const j = suspects.findIndex((t, k) => k !== i && !ROMANCE.includes(t.relation) && t.gender !== vGender);
        if (j >= 0) { const tmp = s.relation; s.relation = suspects[j].relation; suspects[j].relation = tmp; }
        else { s.relation = rng.pick(D.RELATIONS.filter(r => !ROMANCE.includes(r))); }
      }
    });
    if (!suspects.some(s => WORK_REL.includes(s.relation))) {
      const cand = D.RELATIONS.filter(r => WORK_REL.includes(r) && !suspects.some(s => s.relation === r));
      if (cand.length) suspects[0].relation = rng.pick(cand);
    }
    const culpritIdx = rng.int(0, N - 1);
    const culprit = suspects[culpritIdx];
    vars.C = culprit.name;

    /* ---------- 动机 ---------- */
    const motive = rng.pick(D.MOTIVES);
    vars.M = motive.phrase;
    culprit.motiveKey = motive.key;

    /* ---------- 体貌特征（每人一份，展示在案件简报，供玩家与物证自行对比） ----------
     * 鞋按性别分池；外套/鞋/车/头发/笔迹在同案内去重，减少「藏蓝×3 / 红高跟×2」撞卡感 */
    const dedupKeys = ['coat', 'shoe', 'car', 'hair', 'handwriting'];
    const usedTrait = {};
    dedupKeys.forEach(k => { usedTrait[k] = new Set(); });
    suspects.forEach(s => {
      s.traits = {};
      Object.keys(D.TRAITS).forEach(k => {
        let pool = (k === 'shoe')
          ? (s.gender === 'F' ? D.SHOE_FEMALE : D.SHOE_MALE).slice()
          : D.TRAITS[k].values.slice();
        if (usedTrait[k]) {
          const fresh = pool.filter(v => !usedTrait[k].has(v));
          if (fresh.length) pool = fresh;
        }
        const v = rng.pick(pool);
        s.traits[k] = v;
        if (usedTrait[k]) usedTrait[k].add(v);
      });
    });

    /* ---------- 地点 ---------- */
    const locations = [];
    locations.push({ id: 'scene', name: '案发现场 · ' + sceneType, desc: `死者被发现于${sceneType}。${method.desc}。`, icon: 'scene' });
    locations.push({ id: 'vhome', name: `${vName}的住所`, desc: '死者的居所，可能藏有动机线索。', icon: 'home' });
    locations.push({ id: 'voffice', name: `${vName}的办公室`, desc: '死者办公场所，同事可能知情。', icon: 'office' });
    const pubs = rng.sample(D.PUBLIC_SPOTS, 3);
    pubs.forEach(p => locations.push({ id: p.id, name: p.name, desc: p.desc, icon: 'public' }));
    suspects.forEach(s => locations.push({ id: 'home_' + s.id, name: `${s.name}的住所`, desc: `${s.name}的私人空间。`, icon: 'suspect' }));

    /* ---------- 不在场证明 ---------- */
    // 无辜者：真实地点 = 非现场；说真话者 声称=真实；带秘密者 声称≠真实（撒谎）
    // 凶手：真实 = 现场；声称 = 一个假地点
    // 不在场地点统一去掉前缀「在」，避免与模板里的「在」叠加成「在在」
    const normSpot = sp => String(sp).replace(/^在+/, '');
    const alibiSpots = rng.shuffle(D.ALIBI_SPOTS.map(normSpot)).filter(s => s !== sceneType);
    // 退休人员不应出现在「夜班岗位 / 加班的办公室」等工作类不在场证明里
    function spotPoolFor(s, base) {
      let pool = base || alibiSpots;
      if (/退休/.test(s.job)) pool = pool.filter(x => !/夜班|加班|岗位/.test(x));
      return pool.length ? pool : (base || alibiSpots);
    }
    suspects.forEach((s, i) => {
      if (i === culpritIdx) {
        s.trueAlibi = sceneType;
        s.claimedAlibi = rng.pick(spotPoolFor(s, alibiSpots));
        s.isCulprit = true;
      } else {
        const spot = rng.pick(spotPoolFor(s, alibiSpots));
        s.trueAlibi = spot;
        s.claimedAlibi = spot; // 先默认说真话，下面可能被秘密覆盖
        s.isCulprit = false;
      }
    });

    /* ---------- 给部分无辜者植入「私事谎言」 ---------- */
    const innocents = suspects.filter((s, i) => i !== culpritIdx);
    // 约 60% 的无辜者带秘密，但至少保证 2 个，体验上一定有「无辜者也撒谎」
    const wantSecrets = Math.max(2, Math.round(innocents.length * 0.6));
    const secretTargets = rng.sample(innocents, Math.min(wantSecrets, innocents.length));
    const usedSecretTypes = new Set();
    secretTargets.forEach(s => {
      let sec = rng.pick(D.SECRETS);
      let guard = 0;
      while (usedSecretTypes.has(sec.topic) && guard++ < 12) sec = rng.pick(D.SECRETS);
      usedSecretTypes.add(sec.topic);
      s.secret = { topic: sec.topic, truth: sec.truth, lie: sec.lie };
      // 声称一个与真实地点不同的假不在场
      const falsePool = spotPoolFor(s, D.FALSE_ALIBIS.map(normSpot));
      let falseSpot = rng.pick(falsePool);
      let g2 = 0;
      while ((falseSpot === s.trueAlibi || falseSpot === sceneType) && g2++ < 12) {
        falseSpot = rng.pick(falsePool);
      }
      s.claimedAlibi = falseSpot;
    });

    /* ---------- 生成线索 ---------- */
    const clues = [];
    let cid = 0;
    const addClue = (cat, text, points, opts = {}) => {
      clues.push({
        id: 'c' + (++cid),
        cat, text, points,
        placeAt: opts.placeAt || null,
        viaTestimony: opts.viaTestimony || null,
        resolvesSecret: opts.resolvesSecret || null,
        found: false,
        tag: opts.tag || cat
      });
    };

    const sceneTplUsed = new Set(); // 现场物证模板去重（凶手与无辜者共用一池）

    const pubIds = locations.filter(l => l.icon === 'public').map(l => l.id);
    const cctv = pubIds.includes('cctv') ? 'cctv' : pubIds[0];
    const bar = pubIds.includes('bar') ? 'bar' : pubIds[pubIds.length - 1];
    const store = pubIds.includes('store') ? 'store' : pubIds[0];
    const anotherPub = pubIds.find(id => id !== cctv && id !== bar) || cctv;

    const witnessOf = (excludeId) => {
      const pool = innocents.filter(s => s.id !== excludeId);
      return pool.length ? rng.pick(pool) : (innocents[0] || culprit);
    };

    /* 1) 现场物证 → 指向凶手（1~2 条）
     *    文本只客观描述证物特征，用凶手的特征值填入，不点凶手名、不下“一致”结论，
     *    玩家需自行把描述与案件简报里的体貌特征档对比。 */
    {
      const n = rng.int(1, 2);
      const tpls = rng.sample(D.CLUE_TEMPLATES.scene, n);
      tpls.forEach(t => sceneTplUsed.add(t));
      const ct = culprit.traits;
      tpls.forEach(t => addClue('scene', fill(t, {
        coat: ct.coat, shoe: ct.shoe, hair: ct.hair, build: ct.build,
        smoke: ct.smoke, car: ct.car, handwriting: ct.handwriting,
        blood: ct.blood, watch: ct.watch
      }), culprit.id, { placeAt: 'scene', tag: '物证' }));
    }
    /* 1.5) 无辜者也会在现场留下痕迹（1~2 人，各 1 条）
     *     只证明"曾到过现场"，不等于案发时在场；其 confirm 不在场证明仍可洗清杀人嫌疑。
     *     模板与凶手物证去重，避免同案出现两条同模板不同特征的描述。 */
    {
      const pool = D.CLUE_TEMPLATES.scene.filter(t => !sceneTplUsed.has(t));
      const frames = rng.sample(innocents, rng.int(1, Math.min(2, innocents.length)));
      const tpls = rng.sample(pool, frames.length); // 无辜者之间也去重模板，避免同模板同特征撞文本
      frames.forEach((s, idx) => {
        const t = tpls[idx];
        const st = s.traits;
        addClue('scene', fill(t, {
          coat: st.coat, shoe: st.shoe, hair: st.hair, build: st.build,
          smoke: st.smoke, car: st.car, handwriting: st.handwriting,
          blood: st.blood, watch: st.watch
        }), s.id, { placeAt: 'scene', tag: '物证' });
      });
    }
    /* 2) 动机证据 → 指向凶手（1~2 条，放死者家 / 凶手家） */
    {
      const tpls = rng.sample(D.CLUE_TEMPLATES.motive, rng.int(1, 2));
      const places = ['vhome', 'home_' + culprit.id];
      tpls.forEach((t, idx) => addClue('motive', fill(t, { C: culprit.name, M: motive.phrase }), culprit.id, { placeAt: places[idx % places.length], tag: '动机' }));
    }
    /* 3) 时间线线索 → 指向凶手（1~2 条，放监控/现场） */
    {
      const tpls = rng.sample(D.CLUE_TEMPLATES.timeline, rng.int(1, 2));
      tpls.forEach(t => addClue('timeline', fill(t, { C: culprit.name, T: tod }), culprit.id, { placeAt: rng.pick([cctv, 'scene']), tag: '时间线' }));
    }
    /* 4) 打破凶手伪证 → 指向凶手（1~2 条，证词或公共地点） */
    {
      const tpls = rng.sample(D.CLUE_TEMPLATES.break, rng.int(1, 2));
      tpls.forEach(t => {
        const w = witnessOf(culprit.id);
        const usesWitness = t.includes('{O}');
        addClue('break', fill(t, { C: culprit.name, O: w ? w.name : '' }), culprit.id,
          (usesWitness && w) ? { viaTestimony: w.id, tag: '打破伪证' } : { placeAt: rng.pick([bar, cctv, anotherPub]), tag: '打破伪证' });
      });
    }
    /* 5) 每个无辜者的不在场证明（1~2 条）
     *    说真话者：直接印证其声称；撒谎者：把他/她钉在真实地点，与其声称矛盾 → 戳破谎言但洗清杀人嫌疑 */
    innocents.forEach(s => {
      const n = rng.int(1, 2);
      const tpls = rng.sample(D.CLUE_TEMPLATES.confirm, n);
      tpls.forEach(t => {
        const w = witnessOf(s.id);
        const usesWitness = t.includes('{O}');
        addClue('confirm', fill(t, { S: s.name, O: w ? w.name : '', T: tod }), s.id,
          (usesWitness && w) ? { viaTestimony: w.id, tag: '不在场证明' } : { placeAt: rng.pick([cctv, store, 'voffice', anotherPub]), tag: '不在场证明' });
      });
    });
    /* 6) 红鲱鱼 → 表面指向 2~3 个无辜者（干扰信息，均被其不在场证明推翻） */
    if (innocents.length >= 1 && rng.chance(0.95)) {
      const targets = rng.sample(innocents, Math.min(innocents.length, rng.int(2, 3)));
      targets.forEach(s => {
        const t = rng.pick(D.CLUE_TEMPLATES.herring);
        addClue('herring', fill(t, { S: s.name }), s.id, { placeAt: rng.pick(['scene', 'home_' + s.id, 'vhome']), tag: '疑点' });
      });
    }
    /* 7) 背景/废物信息（不指向任何人，纯干扰，分散在多处）
     *    general：任何地点都可能出现；home：只投放到住所类地点，避免“冰箱”出现在停车场 */
    {
      const homeLocIds = locations.filter(l => l.icon === 'home' || l.icon === 'suspect').map(l => l.id);
      const anySpots = ['scene', 'vhome', 'voffice', cctv, bar, store, anotherPub];
      const gens = rng.sample(D.CLUE_TEMPLATES.context_general, rng.int(2, 3));
      gens.forEach(t => addClue('context', fill(t, {}), null, { placeAt: rng.pick(anySpots), tag: '背景' }));
      if (homeLocIds.length && rng.chance(0.85)) {
        const t = rng.pick(D.CLUE_TEMPLATES.context_home);
        addClue('context', fill(t, {}), null, { placeAt: rng.pick(homeLocIds), tag: '背景' });
      }
    }
    /* 8) 秘密提示线索 → 暗示带秘密者在掩盖什么（不构成杀人证据，只解释谎言） */
    secretTargets.forEach(s => {
      const sec = D.SECRETS.find(x => x.topic === s.secret.topic);
      const text = fill(sec.hint, { S: s.name, V: vName });
      const w = witnessOf(s.id);
      if (rng.chance(0.5) && w) {
        addClue('secret', text, s.id, { viaTestimony: w.id, resolvesSecret: s.id, tag: '隐私' });
      } else {
        addClue('secret', text, s.id, { placeAt: rng.pick([cctv, bar, store, anotherPub, 'home_' + s.id, 'vhome']), resolvesSecret: s.id, tag: '隐私' });
      }
    });

    /* ---------- 嫌疑人证词（盘问揭示） ---------- */
    const testimonies = {};
    suspects.forEach((s, i) => {
      const lines = [];
      if (i === culpritIdx) {
        // 凶手：谎言 + 可能嫁祸
        lines.push(fill(rng.pick(D.TESTIMONY.culprit_lie), { L: s.claimedAlibi }));
        if (rng.chance(0.8) && innocents.length) {
          const target = rng.pick(innocents);
          lines.push(fill(rng.pick(D.TESTIMONY.culprit_deflect), { S: target.name }));
        }
        lines.push(fill(rng.pick(D.TESTIMONY.neutral), { R: s.relation }));
      } else if (s.secret) {
        // 带秘密的无辜者：用秘密谎话替换不在场陈述
        lines.push(fill(s.secret.lie, { L: s.claimedAlibi }));
        if (rng.chance(0.6)) {
          lines.push(fill(rng.pick(D.TESTIMONY.innocent_suspicion), { C: culprit.name, M: motive.phrase }));
        }
        lines.push(fill(rng.pick(D.TESTIMONY.neutral), { R: s.relation }));
      } else {
        // 诚实无辜者：真实不在场 + 可能怀疑凶手
        const w = witnessOf(s.id);
        lines.push(fill(rng.pick(D.TESTIMONY.innocent_alibi), { L: s.trueAlibi, O: w ? w.name : '' }));
        if (rng.chance(0.7)) {
          lines.push(fill(rng.pick(D.TESTIMONY.innocent_suspicion), { C: culprit.name, M: motive.phrase }));
        }
        lines.push(fill(rng.pick(D.TESTIMONY.neutral), { R: s.relation }));
      }
      testimonies[s.id] = lines;
    });

    /* ---------- 把地点线索织进「勘查叙事」段落（玩家读到的就是这段文字） ---------- */
    locations.forEach(loc => {
      const here = clues.filter(cl => cl.placeAt === loc.id);
      const parts = [];
      const desc = loc.desc + (endsPunct(loc.desc) ? '' : '。');
      parts.push(`你来到「${loc.name}」。${desc}`);
      const nf = rng.int(1, 2);
      const fpool = flavorPool(loc);
      for (let i = 0; i < nf; i++) parts.push(rng.pick(fpool));
      here.forEach(cl => parts.push(cl.text));
      if (rng.chance(0.5)) parts.push(rng.pick(fpool));
      loc.narrative = parts.join('');
    });

    /* ---------- 结案信息 ---------- */
    const confession = fill(rng.pick(D.CONFESSION), { C: culprit.name, M: motive.phrase });
    const motiveDetail = fill(motive.detail, { C: culprit.name });

    const fullTimeline = [
      `${tod} 前后，${culprit.name}以「${motive.phrase}」为由约见/尾随${vName}来到${sceneType}。`,
      `在${sceneType}，两人发生冲突，${culprit.name}用${method.weapon || '暴力手段'}致${vName}死亡（${method.desc}）。`,
      `案发后${culprit.name}逃离，并谎称案发时在${culprit.claimedAlibi}。`,
      `然而现场物证、监控与证人证词戳穿了谎言，动机证据亦指向${culprit.name}。`
    ];

    // 揭示：谁撒了谎、各自在掩盖什么
    const secretsReveal = secretTargets.map(s => ({
      name: s.name, topic: s.secret.topic, truth: s.secret.truth,
      claimed: s.claimedAlibi, actually: s.trueAlibi
    }));

    /* ---------- 盘问「可追问问题」：每条 requires 一条指向该嫌疑人的线索被调查到后解锁 ---------- */
    const questions = {};
    suspects.forEach(s => {
      const qs = [];
      const w = witnessOf(s.id);
      const fillVars = { T: tod, L: s.claimedAlibi, R: s.relation, O: w ? w.name : '' };
      const seenCat = new Set();
      // 指向自己的线索 → 对应类别问题（最多 3 条）
      clues.filter(cl => cl.points === s.id).forEach(cl => {
        if (qs.length >= 3) return;
        const tmpl = D.QUESTIONS.find(q => q.cat === cl.cat);
        if (!tmpl || seenCat.has(tmpl.cat)) return;
        seenCat.add(tmpl.cat);
        qs.push({
          id: `q${s.id}_${cl.cat}`, cat: cl.cat, requires: cl.id,
          q: fill(tmpl.q, fillVars),
          a: fill(s.isCulprit ? tmpl.aCulprit : tmpl.aInnocent, fillVars)
        });
      });
      // 通用关系问题：requires=null，只要调查到过任意线索即解锁
      const relT = D.QUESTIONS.find(q => q.cat === 'relation');
      if (relT) {
        qs.push({
          id: `q${s.id}_rel`, cat: 'relation', requires: null,
          q: fill(relT.q, fillVars),
          a: fill(s.isCulprit ? relT.aCulprit : relT.aInnocent, fillVars)
        });
      }
      questions[s.id] = qs;
    });

    const caseObj = {
      schema: 'casefile/v1',
      seed: String(seed),
      victim: { name: vName, gender: vGender, age: vAge, job: vJob },
      tod,
      scene: { name: sceneType, method },
      culpritId: culprit.id,
      motive: { key: motive.key, phrase: motive.phrase, detail: motiveDetail },
      suspects,
      locations,
      clues,
      testimonies,
      questions,
      solution: { culpritId: culprit.id, motive: { ...motive, detail: motiveDetail }, confession, fullTimeline, secretsReveal }
    };

    verify(caseObj);
    return caseObj;
  }

  function verify(c) {
    const issues = [];
    const byPts = {};
    c.clues.forEach(cl => { if (cl.points) (byPts[cl.points] = byPts[cl.points] || []).push(cl); });
    if (!byPts[c.culpritId]) issues.push('凶手无线索');
    else {
      const cats = byPts[c.culpritId].map(x => x.cat);
      if (!cats.includes('scene')) issues.push('凶手无现场物证');
      if (!cats.includes('motive')) issues.push('凶手无动机证据');
      if (!cats.includes('break')) issues.push('凶手无打破伪证证据');
    }
    c.suspects.forEach(s => {
      if (s.id === c.culpritId) return;
      if (!byPts[s.id] || !byPts[s.id].some(x => x.cat === 'confirm')) issues.push(`${s.name} 无不在场证明`);
      if (s.secret) {
        if (s.claimedAlibi === s.trueAlibi) issues.push(`${s.name} 有秘密但声称=真实`);
        if (s.trueAlibi === c.scene.name) issues.push(`${s.name} 真实地点=现场`);
        if (!c.clues.some(cl => cl.cat === 'secret' && cl.resolvesSecret === s.id)) issues.push(`${s.name} 秘密无提示线索`);
      }
    });
    if (!c.suspects.some(s => s.id !== c.culpritId && s.secret)) issues.push('无任何无辜者秘密');
    // 至少 1 名无辜者在现场也留有物证（被冤枉者同样会留下证据；其 confirm 不在场证明负责洗清）
    const framed = c.suspects.filter(s => s.id !== c.culpritId && c.clues.some(cl => cl.cat === 'scene' && cl.points === s.id));
    if (!framed.length) issues.push('无无辜者现场物证');
    // 现场物证不得替玩家下结论（不说“与谁一致”），也不得直接点名凶手
    const culpritName = c.suspects.find(s => s.id === c.culpritId).name;
    c.clues.forEach(cl => {
      if (cl.cat !== 'scene') return;
      if (/一致|吻合|相符|相同/.test(cl.text)) issues.push(`scene 线索 ${cl.id} 含结论词`);
      if (culpritName && cl.text.includes(culpritName)) issues.push(`scene 线索 ${cl.id} 直接点名凶手`);
    });
    // 非住所地点的叙事不得出现居家专属物件（冰箱等）
    c.locations.forEach(l => {
      if (l.icon === 'home' || l.icon === 'suspect') return;
      if (/冰箱|阳台|水槽|鞋柜|宠物猫|多肉|空调/.test(l.narrative || '')) issues.push(`非住所地点 ${l.id}(${l.name}) 出现居家物件`);
    });
    // 叙事/证词不得残留占位符
    c.locations.forEach(l => { if (/\{[A-Za-z]+\}/.test(l.narrative || '')) issues.push(`地点 ${l.id} 叙事残留占位符`); });
    c.clues.forEach(cl => { if (/\{[A-Za-z]+\}/.test(cl.text || '')) issues.push(`线索 ${cl.id} 残留占位符`); });
    Object.keys(c.testimonies).forEach(k => {
      (c.testimonies[k] || []).forEach((ln, i) => { if (/\{[A-Za-z]+\}/.test(ln)) issues.push(`证词 ${k}[${i}] 残留占位符`); });
    });
    // 盘问问题不得残留占位符
    if (c.questions) {
      Object.keys(c.questions).forEach(sid => {
        (c.questions[sid] || []).forEach(q => {
          if (/\{[A-Za-z]+\}/.test(q.q || '')) issues.push(`问题 ${sid}/${q.id} 题干残留占位符`);
          if (/\{[A-Za-z]+\}/.test(q.a || '')) issues.push(`问题 ${sid}/${q.id} 回答残留占位符`);
        });
      });
    }
    // 退休人员不得出现在工作类不在场证明
    c.suspects.forEach(s => {
      if (!/退休/.test(s.job)) return;
      [s.trueAlibi, s.claimedAlibi].forEach(sp => { if (/夜班|加班|岗位/.test(sp || '')) issues.push(`${s.name}(${s.job}) 不在场含工作类：${sp}`); });
    });
    // 恋爱类关系须与死者异性
    const ROMANCE_V = ['前任', '暗恋者'];
    c.suspects.forEach(s => {
      if (ROMANCE_V.includes(s.relation) && s.gender === c.victim.gender) issues.push(`${s.name} 与死者同性却为${s.relation}`);
    });
    // 男性不得穿女款鞋；同案外套/鞋/车/头发/笔迹不重复
    const maleShoe = new Set(D.SHOE_MALE);
    ['coat', 'shoe', 'car', 'hair', 'handwriting'].forEach(k => {
      const seen = new Set();
      c.suspects.forEach(s => {
        const v = s.traits ? s.traits[k] : null;
        if (v == null) { issues.push(`${s.name} 缺特征 ${k}`); return; }
        if (k === 'shoe' && s.gender === 'M' && !maleShoe.has(v)) issues.push(`${s.name} 男性穿女款鞋：${v}`);
        if (seen.has(v)) issues.push(`特征 ${k} 重复：${v}（${s.name}）`);
        seen.add(v);
      });
    });
    // 每条线索都必须可被发现：要么嵌在某地点叙述（placeAt），要么属于某人口供旁证（viaTestimony）
    const locMap = {};
    c.locations.forEach(l => { locMap[l.id] = l.narrative || ''; });
    c.clues.forEach(cl => {
      if (!cl.placeAt && !cl.viaTestimony) issues.push(`线索 ${cl.id} 无 placeAt/viaTestimony（无法发现）`);
      if (cl.placeAt && !(locMap[cl.placeAt] || '').includes(cl.text || '')) issues.push(`线索 ${cl.id} 文本未出现在地点 ${cl.placeAt} 叙事中`);
      if (cl.viaTestimony && !(cl.text || '').trim()) issues.push(`线索 ${cl.id} viaTestimony 文本为空`);
    });
    if (issues.length) throw new Error('案件可解性自检失败: ' + issues.join('; '));
  }

  // 统计一局的组合空间（用于界面展示「不重复」）
  function estimateSpace() {
    const d = D;
    let s = d.SURNAMES.length;
    s *= (d.MALE_NAMES.length + d.FEMALE_NAMES.length);
    s *= d.OCCUPATIONS.length;
    s *= d.RELATIONS.length;
    s *= d.MOTIVES.length;
    s *= d.METHODS.length;
    s *= d.SCENE_TYPES.length;
    s *= d.TODS.length;
    s *= d.SECRETS.length;
    return s;
  }

  return { genCase, verify, estimateSpace };
})();
