/**
 * 主应用逻辑
 * 张半仙物理题库 - 单页应用
 * 结构参考 szmsmath.cn：顶部导航（题目检索/按试卷浏览/组卷/说明）+ 左侧目录面板
 */

/** HTML 转义（用于文本节点内容） */
function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 属性值转义（用于 data-* 等 HTML 属性） */
function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, '&#39;');
}

/** 主专题关键词兜底映射（用于 bank 里未归入教材目录的章/知识点名） */
const MAIN_TOPIC_KEYWORDS = [
  [/原子结构|波粒二象性|光电效应|玻尔|能级|光谱|黑体|康普顿|德布罗意/, '原子结构与波粒二象性'],
  [/原子核|放射性|衰变|半衰期|核反应|核裂变|核聚变|结合能|质能方程/, '原子核'],
  [/分子动理论|油膜|布朗运动|阿伏伽德罗/, '分子动理论'],
  [/热力学|内能/, '热力学定律'],
  [/气体|固体|液体|玻意耳|查理|理想气体|压强|温度/, '气体、固体和液体'],
  [/交变电流|交流电|变压器|远距离输电|交变/, '交变电流'],
  [/电磁波|电磁振荡|无线电/, '电磁振荡与电磁波'],
  [/电磁感应|楞次|法拉第|切割磁感线|自感|互感|涡流|磁通量/, '电磁感应'],
  [/磁场|洛伦兹|安培|质谱仪|回旋加速器|霍尔|左手定则|磁感应|复合场/, '磁场'],
  [/静电场|电场|电势|等势|电容|库仑|带电粒子/, '静电场'],
  [/恒定电流|电路|电阻|欧姆|电表|伏安|电动势|内阻|电阻率|电流强度/, '恒定电流'],
  [/万有引力|卫星|天体|开普勒|宇宙航行|行星/, '万有引力与宇宙航行'],
  [/圆周运动|向心|圆周/, '圆周运动'],
  [/抛体|平抛|斜抛|曲线运动|运动的合成/, '抛体运动'],
  [/光学|光的|折射|全反射|干涉|衍射|偏振|激光|双缝/, '光学'],
  [/机械波|波速|波长|波形|波的|波的多解/, '机械波'],
  [/机械振动|简谐|单摆|受迫振动|共振|振动图象/, '机械振动'],
  [/动量|冲量|碰撞|反冲/, '动量守恒定律'],
  [/机械能|动能|势能|功和能|功率|启动|能源/, '机械能守恒定律'],
  [/牛顿|运动和力|超重|失重|连接体|传送带|单位制/, '牛顿运动定律'],
  [/相互作用|受力|平衡|弹力|摩擦力|胡克|重力|力的合成|平行四边形/, '相互作用与力'],
  [/匀变速|直线运动|加速|减速|自由落体|运动图象|位移|速度|加速度|质点|参考系|打点计时器/, '匀变速直线运动'],
];

const App = {
  state: {
    view: 'home',              // home | papers | compose | notes | detail
    // 筛选条件（facet 多选）
    filters: {
      topic: [],      // 主专题
      type: [],       // 题型
      series: [],     // 卷系
      mistake: [],    // 易错题
      year: [],       // 年份
      region: [],     // 地区
    },
    keyword: '',
    // 侧边栏 facet 折叠状态
    facetOpen: { topic: true, type: true, series: false, mistake: false, year: false, region: false },
    questions: [],
    selected: new Set(),     // 组卷选中的题目 id
    currentPaperId: null,
    paperKey: null,          // 当前打开的试卷分组键（按试卷浏览 → 试卷页）
    detailFromPaper: null,   // 从试卷页进入答案解析时的返回目标试卷
    seedQuestions: [],       // 内置试卷题目（来自 data/2026-banks.js，仅内存，不写入浏览器存储）
    seedSources: new Set(),
  },

  async init() {
    const countEl = document.getElementById('brandCount');
    if (countEl) countEl.textContent = '正在载入题库…';
    try {
      await DB.init();
      await this.initSeedQuestions();
    } catch (err) {
      // 不使用阻塞式弹窗；错误写入控制台并在标题处提示
      console.error('题库初始化失败：', err);
      if (countEl) countEl.textContent = '题库载入失败';
    }
    this.bindEvents();
    this.renderSidebar();
    this.renderTopNav();
    this.refresh();
  },

  /**
   * 载入随项目打包的内置试卷（data/2026-banks.js）。
   * 内置题目只保存在内存中，不写入 IndexedDB / localStorage，避免浏览器存储配额不足。
   */
  async initSeedQuestions() {
    const seeds = await this.loadSeedBanks();
    const list = [];
    const usedIds = new Set();
    seeds.forEach(seed => {
      const source = seed.source || '';
      (seed.questions || []).forEach((raw, idx) => {
        const q = this.normalizeBankQuestion(raw, source);
        let id = this.makeSeedId(source, idx);
        while (usedIds.has(id)) id += 'X';
        usedIds.add(id);
        q.id = id;
        list.push(q);
      });
    });
    this.state.seedQuestions = list;
    this.state.seedSources = new Set(seeds.map(s => s.source || '').filter(Boolean));
    await this.migrateStoredSeeds(seeds);
  },

  loadSeedBanks() {
    if (Array.isArray(window.BANK_SEEDS)) return Promise.resolve(window.BANK_SEEDS);
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'data/2026-banks.js';
      script.onload = () => resolve(Array.isArray(window.BANK_SEEDS) ? window.BANK_SEEDS : []);
      script.onerror = () => reject(new Error('题库数据文件 data/2026-banks.js 加载失败'));
      document.body.appendChild(script);
    });
  },

  /** 用「来源 + 题目序号」生成稳定的题目 ID（刷新/重开后保持不变，便于保存易错题标记） */
  makeSeedId(source, idx) {
    const str = source + '|' + idx;
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return '#' + (h >>> 0).toString(36).toUpperCase();
  },

  /** 旧版本曾把内置试卷整包写入 IndexedDB：迁移易错题标记到稳定 ID 并清理掉大体积缓存 */
  async migrateStoredSeeds(seeds) {
    const data = DB.load();
    const stored = data.questions || [];
    const seedSourceSet = new Set(seeds.map(s => s.source || '').filter(Boolean));
    const stale = stored.filter(q => seedSourceSet.has(q.source));
    if (!stale.length) return;
    const bySource = {};
    seeds.forEach(s => { bySource[s.source] = s.questions || []; });
    const counters = {};
    const flags = data.mistakeFlags = data.mistakeFlags || {};
    stale.forEach(q => {
      counters[q.source] = counters[q.source] == null ? 0 : counters[q.source] + 1;
      const i = counters[q.source];
      const raw = (bySource[q.source] || [])[i];
      if (raw && q.mistake) flags[this.makeSeedId(q.source, i)] = true;
    });
    data.questions = stored.filter(q => !seedSourceSet.has(q.source));
    delete data.importedBanks; // 旧版字段
    try {
      await DB.save(data);
    } catch (err) {
      console.warn('清理旧版内置试卷缓存失败：', err);
    }
  },

  /** 把 .bank.json 里的题目规整为题库题目结构 */
  normalizeBankQuestion(q, source) {
    return {
      type: q.type || '计算题',
      stem: q.stem || '',
      options: q.options || [],
      answer: q.answer || '',
      analysis: q.analysis || '',
      topics: q.topics || [],
      images: q.images || [],
      source: q.source || source || '',
      series: q.series || '',
      year: q.year || '',
      region: q.region || '',
      mistake: q.mistake || false,
    };
  },

  /** KaTeX 公式渲染（对指定容器内的 $...$ 公式） */
  renderMath(container) {
    if (typeof renderMathInElement === 'function' && container) {
      try {
        renderMathInElement(container, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\(', right: '\\)', display: false },
            { left: '\\[', right: '\\]', display: true },
          ],
          throwOnError: false
        });
      } catch (e) { /* 忽略公式渲染错误 */ }
    }
  },

  /** ============ 数据 ============ */
  getAll() {
    const flags = DB.load().mistakeFlags || {};
    const seedSources = this.state.seedSources;
    const stored = DB.getQuestions();
    // 过滤旧版遗留在存储中的内置试卷，避免与内存种子重复
    const userQs = (seedSources && seedSources.size)
      ? stored.filter(q => !seedSources.has(q.source))
      : stored;
    const all = this.state.seedQuestions.length
      ? this.state.seedQuestions.concat(userQs)
      : userQs;
    all.forEach(q => {
      if (Object.prototype.hasOwnProperty.call(flags, q.id)) q.mistake = !!flags[q.id];
    });
    return all;
  },

  /** 应用筛选，返回结果集 */
  applyFilters() {
    const all = this.getAll();
    const f = this.state.filters;

    let list = all;

    if (f.topic.length) {
      list = list.filter(q => (q.topics || []).some(t => f.topic.includes(this.toMainTopic(t))));
    }
    if (f.type.length) {
      list = list.filter(q => f.type.includes(q.type));
    }
    if (f.series.length) {
      list = list.filter(q => q.series && f.series.includes(q.series));
    }
    if (f.mistake.length) {
      list = list.filter(q => {
        const isMistake = !!q.mistake;
        // 易错题 / 常规题 二选一
        if (f.mistake.includes('易错题') && isMistake) return true;
        if (f.mistake.includes('常规题') && !isMistake) return true;
        return false;
      });
    }
    if (f.year.length) {
      list = list.filter(q => q.year && f.year.includes(String(q.year)));
    }
    if (f.region.length) {
      list = list.filter(q => q.region && f.region.includes(q.region));
    }
    if (this.state.keyword) {
      const kw = this.state.keyword.toLowerCase();
      list = list.filter(q => {
        return (q.stem + ' ' + (q.answer || '') + ' ' + (q.analysis || '') + ' ' + (q.options || []).join(' ') + ' ' + (q.topics || []).join(' ')).toLowerCase().includes(kw);
      });
    }

    this.state.questions = list;
    return list;
  },

  /** 把知识点映射到主专题（粗粒度板块） */
  toMainTopic(topic) {
    const t = String(topic == null ? '' : topic).trim();
    if (!t) return '';
    if (MAIN_TOPICS.includes(t)) return t;
    // 先按教材知识点目录映射（知识点 -> 章节 -> 主专题）
    const item = TOPIC_LIST.find(x => x.topic === t);
    if (item) {
      const chapter = item.chapter.replace(/^第[一二三四五六七八九十]+章\s*/, '');
      const match = MAIN_TOPICS.find(mt => chapter.includes(mt) || mt.includes(chapter));
      if (match) return match;
    }
    // 归档试卷里常见但名称与主专题不一致的标签
    const exact = {
      '力': '相互作用与力',
      '质点': '运动的描述',
      '参考系': '运动的描述',
      '路程与位移': '运动的描述',
      '时间与位移': '运动的描述',
      '加速度': '运动的描述',
      '线速度角速度': '圆周运动',
      '传感器': '电磁振荡与电磁波',
    };
    if (exact[t]) return exact[t];
    // 再按关键词兜底（归档试卷里的章名/细知识点名）
    for (const [re, main] of MAIN_TOPIC_KEYWORDS) {
      if (re.test(t)) return main;
    }
    return t;
  },

  /** ============ 渲染 ============ */
  refresh() {
    this.applyFilters();
    this.renderList();
    this.renderResultBar();
    this.renderBrandCount();
    this.renderSidebar();
    // 试卷页：筛选条件或易错题/组卷状态变化后，重绘当前试卷的题目列表
    if (this.state.view === 'paper') {
      this.renderPaperPage(document.getElementById('mainContent'), this.state.paperKey);
    }
  },

  renderBrandCount() {
    const el = document.getElementById('brandCount');
    if (el) el.textContent = '高中物理 · ' + this.getAll().length + ' 题';
  },

  renderTopNav() {
    const nav = document.getElementById('topNav');
    const items = [
      { view: 'home', label: '题目检索' },
      { view: 'papers', label: '按试卷浏览' },
      { view: 'compose', label: '组卷' },
      { view: 'notes', label: '说明' },
    ];
    const activeView = this.state.view === 'paper' ? 'papers' : this.state.view;
    nav.innerHTML = items.map(it =>
      `<a href="javascript:void(0)" class="${activeView === it.view ? 'active' : ''}" data-view="${it.view}">${it.label}</a>`
    ).join('');
  },

  /** 渲染侧边栏筛选面板 */
  renderSidebar() {
    const nav = document.getElementById('sidebarNav');
    const all = this.getAll();
    const f = this.state.filters;

    // 统计每个 facet 的选项及数量
    const facetData = {
      topic: this.countFacet(all, q => (q.topics || []).map(t => this.toMainTopic(t))),
      type: this.countFacet(all, q => [q.type].filter(Boolean)),
      series: this.countFacet(all, q => [q.series].filter(Boolean)),
      mistake: this.countFacet(all, q => [q.mistake ? '易错题' : '常规题']),
      year: this.countFacet(all, q => [q.year].filter(Boolean)),
      region: this.countFacet(all, q => [q.region].filter(Boolean)),
    };

    const facets = [
      { key: 'topic', title: '主专题', options: MAIN_TOPICS },
      { key: 'type', title: '题型', options: PHYSICS_TYPES },
      { key: 'series', title: '卷系', options: SERIES_LIST },
      { key: 'mistake', title: '易错题', options: MISTAKE_OPTIONS },
      { key: 'year', title: '年份', options: this.genYears() },
      { key: 'region', title: '地区', options: REGION_LIST },
    ];

    const hasActive = Object.values(f).some(v => v && v.length);

    let html = `<div class="sidebar-head">
      <h3>目录</h3>
      ${hasActive ? `<button class="facet-clear" id="btnClearFacets">清空</button>` : ''}
    </div>`;

    facets.forEach(fc => {
      const open = this.state.facetOpen[fc.key];
      const selectedCount = f[fc.key].length;
      html += `<div class="facet-group">
        <button class="facet-title" data-facet="${fc.key}">
          <span>${fc.title}</span>
          <span class="facet-title-right">
            ${selectedCount ? `<span class="facet-badge">${selectedCount}</span>` : ''}
            <span class="caret ${open ? 'open' : ''}">▶</span>
          </span>
        </button>`;
      if (open) {
        html += `<div class="facet-list">`;
        // 只显示有数据的选项，或保留全部但标记数量
        fc.options.forEach(opt => {
          const count = facetData[fc.key][opt] || 0;
          const checked = f[fc.key].includes(opt);
          const label = fc.key === 'year' ? opt + ' 年' : opt;
          html += `<label class="facet-item ${checked ? 'on' : ''} ${count === 0 && !checked ? 'zero' : ''}">
            <input type="checkbox" ${checked ? 'checked' : ''} data-facet-key="${fc.key}" data-facet-value="${escapeAttr(opt)}">
            <span class="facet-label">${escapeHtml(label)}</span>
            <span class="facet-count">${count}</span>
          </label>`;
        });
        html += `</div>`;
      }
      html += `</div>`;
    });

    nav.innerHTML = html;
  },

  genYears() {
    const years = [];
    for (let y = YEAR_RANGE.end; y >= YEAR_RANGE.start; y--) {
      years.push(String(y));
    }
    return years;
  },

  countFacet(all, extractFn) {
    const map = {};
    all.forEach(q => {
      const vals = extractFn(q);
      (vals || []).forEach(v => {
        if (v == null || v === '') return;
        map[v] = (map[v] || 0) + 1;
      });
    });
    return map;
  },

  renderResultBar() {
    const bar = document.getElementById('resultBar');
    const list = this.state.questions;
    const all = this.getAll();
    const f = this.state.filters;
    const hasFilter = Object.values(f).some(v => v.length) || this.state.keyword;

    if (this.state.view === 'home') {
      if (hasFilter) {
        bar.innerHTML = `<div class="hit-info">当前筛选命中 <b>${list.length}</b> 题 · 涉及 ${all.length} 题</div>`;
      } else {
        bar.innerHTML = `<div class="hit-info">共 <b>${list.length}</b> 道题目</div>`;
      }
    } else {
      bar.innerHTML = '';
    }
  },

  renderList() {
    const listEl = document.getElementById('questionList');
    const list = this.state.questions;

    if (this.state.view !== 'home') {
      listEl.innerHTML = '';
      return;
    }

    if (list.length === 0) {
      listEl.innerHTML = `<div class="empty-state">
        <div class="empty-icon">📭</div>
        <p>${this.getAll().length === 0 ? '题库暂无题目' : '没有符合当前筛选条件的题目'}</p>
        <p class="empty-hint">${this.getAll().length === 0 ? '点击右上角「导入试卷」按钮，导入 Word 格式试卷，系统将自动识别题目入库' : '可移除某个筛选条件后再试，或换个关键词'}</p>
      </div>`;
      return;
    }

    listEl.innerHTML = list.map((q, i) => this.questionCardHtml(q, i)).join('');
    this.renderMath(listEl);
  },

  /** 单道题目卡片 HTML（题目检索与试卷页共用） */
  questionCardHtml(q, i) {
    const topicsHtml = (q.topics || []).map(t => `<a class="topic-tag" data-topic="${escapeAttr(t)}">${escapeHtml(t)}</a>`).join('');
    const selectedCls = this.state.selected.has(q.id) ? ' selected' : '';
    const typeBadge = this.typeBadge(q.type);
    return `<div class="question-card${selectedCls}" data-id="${q.id}">
      <div class="q-head">
        <span class="q-no">第 ${i + 1} 题</span>
        <span class="q-type ${q.type}">${typeBadge}${q.type}</span>
        ${q.series ? `<span class="tag series">${escapeHtml(q.series)}</span>` : ''}
        ${q.year ? `<span class="tag year">${q.year} 年</span>` : ''}
        ${q.region ? `<span class="tag region">${escapeHtml(q.region)}</span>` : ''}
        ${q.mistake ? '<span class="tag mistake">易错题</span>' : ''}
      </div>
      <div class="q-stem">${this.renderStem(q)}</div>
      ${q.options && q.options.length ? `<div class="q-options">${q.options.map(o => `<div class="q-opt">${this.renderRich(o, q.images)}</div>`).join('')}</div>` : ''}
      <div class="q-topics">${topicsHtml}</div>
      <div class="q-actions">
        <a class="btn-link" data-action="detail" data-id="${q.id}">答案解析 →</a>
        <a class="btn-link" data-action="toggle" data-id="${q.id}">${selectedCls ? '移出组卷' : '加入组卷'}</a>
        <a class="btn-link" data-action="mistake" data-id="${q.id}">${q.mistake ? '移出易错题' : '加入易错题'}</a>
        <span class="q-id">#${q.id.replace('#', '')}</span>
      </div>
    </div>`;
  },

  typeBadge(t) {
    const map = { '单选题': '单', '多选题': '多', '实验题': '实', '计算题': '计' };
    return map[t] || '';
  },

  /** 渲染题干（支持图片占位符和公式） */
  renderStem(q) {
    return this.renderRich(q.stem, q.images);
  },

  /** 渲染富文本（题干/选项/答案/解析通用），支持图片占位符 */
  renderRich(text, images) {
    if (text == null) return '';
    let html = escapeHtml(text);
    // 图片占位符
    html = html.replace(/\[\[(IMG:\d+)\]\]/g, (m, id) => {
      const img = (images || []).find(x => x.id === id);
      if (img && img.data) {
        // img.w 为原卷图片宽度（cm）：按 96dpi 换算成 CSS 像素，保证显示大小与试卷一致
        const wpx = img.w ? Math.round(img.w / 2.54 * 96) : 0;
        const style = wpx ? ` style="width:${wpx}px"` : '';
        return `<img class="q-img" src="${img.data}" alt="题目图"${style}>`;
      }
      return '<span class="img-missing">[图]</span>';
    });
    html = html.replace(/\n/g, '<br>');
    return html;
  },

  /** ============ 视图切换 ============ */
  navigate(view, param) {
    const prevView = this.state.view;
    if (view === 'paper') this.state.paperKey = param || null;
    if (view === 'detail') {
      this.state.detailFromPaper = prevView === 'paper' ? this.state.paperKey : null;
    }
    this.state.view = view;
    this.state.currentPaperId = param || null;
    this.renderTopNav();
    const main = document.getElementById('mainContent');
    const listEl = document.getElementById('questionList');

    switch (view) {
      case 'home':
        main.innerHTML = '';
        listEl.style.display = '';
        this.refresh();
        break;
      case 'papers':
        listEl.style.display = 'none';
        this.renderPapers(main);
        break;
      case 'paper':
        listEl.style.display = 'none';
        this.renderPaperPage(main, param);
        break;
      case 'compose':
        listEl.style.display = 'none';
        this.renderAssemble(main);
        break;
      case 'notes':
        listEl.style.display = 'none';
        this.renderNotes(main);
        break;
      case 'detail':
        listEl.style.display = 'none';
        this.showDetail(param, main);
        break;
    }
  },

  /** 试卷分组键：优先按来源 source（同一卷系可有多套，如 1 月/6 月浙江），无来源时退回 卷系·年份·地区 */
  paperKey(q) {
    if (q.source) return q.source;
    return `${q.series || '未知卷系'}${q.year ? ' · ' + q.year + '年' : ''}${q.region ? ' · ' + q.region : ''}`;
  },

  paperMeta(questions) {
    const q = questions[0] || {};
    return [q.series || '', q.year ? q.year + ' 年' : '', q.region || ''].filter(Boolean).join(' · ');
  },

  renderPapers(main) {
    const papers = {};
    this.getAll().forEach(q => {
      const key = this.paperKey(q);
      if (!papers[key]) {
        papers[key] = {
          key,
          title: q.source || key,
          meta: this.paperMeta([q]),
          questions: [],
        };
      }
      papers[key].questions.push(q);
    });

    const list = Object.values(papers);
    if (list.length === 0) {
      main.innerHTML = `<div class="panel-page"><a class="back-link" data-action="back">← 返回检索</a>
        <div class="empty-state"><div class="empty-icon">🗂️</div><p>暂无试卷</p><p class="empty-hint">导入试卷后，这里会按试卷分组展示</p></div></div>`;
      return;
    }

    // 按年份倒序排列（同年保持载入顺序）
    list.sort((a, b) => {
      const ya = parseInt((a.title.match(/\d{4}/) || ['0'])[0]);
      const yb = parseInt((b.title.match(/\d{4}/) || ['0'])[0]);
      return yb - ya;
    });

    main.innerHTML = `<div class="panel-page">
      <a class="back-link" data-action="back">← 返回检索</a>
      <h2>按试卷浏览</h2>
      <p class="panel-sub">共 ${list.length} 份试卷 · 按年份倒序 · 点击试卷查看具体试题</p>
      <div class="paper-list">
        ${list.map(p => `
          <div class="paper-item" data-action="paper" data-id="${escapeAttr(p.key)}">
            <div>
              <div class="paper-title">${escapeHtml(p.title)}</div>
              <div class="paper-meta">${escapeHtml(p.meta ? p.meta + ' · ' : '')}${p.questions.length} 题</div>
            </div>
            <span class="paper-arrow">查看试题 →</span>
          </div>
        `).join('')}
      </div>
    </div>`;
  },

  /** 单份试卷的试题页 */
  renderPaperPage(main, key) {
    const questions = this.getAll().filter(q => this.paperKey(q) === key);
    if (!questions.length) {
      main.innerHTML = `<div class="panel-page">
        <a class="back-link" data-action="backPapers">← 返回试卷列表</a>
        <div class="empty-state"><div class="empty-icon">🗂️</div><p>未找到该试卷</p></div>
      </div>`;
      return;
    }
    const first = questions[0];
    const meta = this.paperMeta(questions);
    main.innerHTML = `<div class="panel-page paper-page">
      <a class="back-link" data-action="backPapers">← 返回试卷列表</a>
      <div class="paper-head">
        <h2>${escapeHtml(first.source || key)}</h2>
        <p class="panel-sub">${meta ? escapeHtml(meta) + ' · ' : ''}共 ${questions.length} 题</p>
      </div>
      <div class="paper-questions">
        ${questions.map((q, i) => this.questionCardHtml(q, i)).join('')}
      </div>
    </div>`;
    this.renderMath(main);
  },

  renderNotes(main) {
    main.innerHTML = `<div class="panel-page notes-page">
      <a class="back-link" data-action="back">← 返回检索</a>
      <h2>说明</h2>
      <div class="notes-content">
        <h3>关于本系统</h3>
        <p>为张半仙物理题库，面向高中物理。</p>
        <p>本项目由深圳中学物理组张老师提出创意，用于高考物理真题与深中本地题库的整理、检索与组卷。（后续会增加AI改编题和原创命题的功能）</p>

        <h3>知识点体系</h3>
        <p>主专题按人教版新教材（必修1/2/3 + 选择性必修1/2/3）章节目录归纳，覆盖高中物理全部知识板块。</p>

        <h3>组卷与导出</h3>
        <p>在题目检索中「加入组卷」，可在「组卷」页排序并导出为 Word（.docx）。</p>

        <h3>致谢</h3>
        <p>框架参考深中高考数学题库（深圳中学张铎老师创意、罗承成老师搭建）完成。</p>
      </div>
    </div>`;
  },

  /** ============ 详情 ============ */
  showDetail(id, main) {
    const all = this.getAll();
    const q = all.find(x => x.id === id);
    if (!q) return;
    const topicsHtml = (q.topics || []).map(t => `<a class="topic-tag" data-topic="${escapeAttr(t)}">${escapeHtml(t)}</a>`).join('');

    main.innerHTML = `
      <div class="detail-page">
        <a class="back-link" data-action="back">← ${this.state.detailFromPaper ? '返回本卷试题' : '返回列表'}</a>
        <div class="question-card">
          <div class="q-head">
            <span class="q-type ${q.type}">${this.typeBadge(q.type)}${q.type}</span>
            ${q.series ? `<span class="tag series">${escapeHtml(q.series)}</span>` : ''}
            ${q.year ? `<span class="tag year">${q.year} 年</span>` : ''}
            ${q.region ? `<span class="tag region">${escapeHtml(q.region)}</span>` : ''}
            ${q.mistake ? '<span class="tag mistake">易错题</span>' : ''}
            <span class="q-id">#${q.id.replace('#', '')}</span>
          </div>
          <div class="q-stem detail-stem">${this.renderStem(q)}</div>
          ${q.options && q.options.length ? `<div class="q-options">${q.options.map(o => `<div class="q-opt">${this.renderRich(o, q.images)}</div>`).join('')}</div>` : ''}
          <div class="q-topics">${topicsHtml}</div>
        </div>
        <div class="answer-box">
          <div class="answer-title">答案</div>
          <div class="answer-content">${this.renderRich(q.answer || '（暂无答案）', q.images)}</div>
        </div>
        <div class="answer-box">
          <div class="answer-title">解析</div>
          <div class="answer-content">${this.renderRich(q.analysis || '（暂无解析）', q.images)}</div>
        </div>
      </div>
    `;
    this.renderMath(main);
  },

  /** ============ 组卷 ============ */
  renderAssemble(main) {
    const selectedIds = Array.from(this.state.selected);
    const all = this.getAll();
    const selQs = selectedIds.map(id => all.find(q => q.id === id)).filter(Boolean);

    if (selQs.length === 0) {
      main.innerHTML = `<div class="assemble-page"><a class="back-link" data-action="back">← 返回检索</a>
        <div class="empty-state"><div class="empty-icon">🧩</div><p>组卷清单是空的</p><p class="empty-hint">在「题目检索」中点击「加入组卷」，选中的题目会出现在这里</p></div></div>`;
      return;
    }

    main.innerHTML = `
      <div class="assemble-page">
        <a class="back-link" data-action="back">← 返回检索</a>
        <h2>组卷（共 ${selQs.length} 题）</h2>
        <div class="paper-form">
          <label>试卷标题：<input type="text" id="paperTitle" value="物理测试卷"></label>
          <label>副标题：<input type="text" id="paperSubtitle" placeholder="（可选）考试时间、分值等"></label>
          <label class="check"><input type="checkbox" id="paperIncludeAnswer" checked> 导出时包含答案与解析</label>
        </div>
        <div class="assemble-list">
          ${selQs.map((q, i) => `
            <div class="question-card">
              <div class="q-head">
                <span class="q-no">第 ${i + 1} 题</span>
                <span class="q-type ${q.type}">${this.typeBadge(q.type)}${q.type}</span>
              </div>
              <div class="q-stem">${this.renderStem(q)}</div>
              ${q.options && q.options.length ? `<div class="q-options">${q.options.map(o => `<div class="q-opt">${this.renderRich(o, q.images)}</div>`).join('')}</div>` : ''}
              <div class="q-actions">
                <a class="btn-link" data-action="untoggle" data-id="${q.id}">移除</a>
                <a class="btn-link" data-action="up" data-id="${q.id}">上移</a>
                <a class="btn-link" data-action="down" data-id="${q.id}">下移</a>
              </div>
            </div>
          `).join('')}
        </div>
        <div class="assemble-actions">
          <button class="btn primary" id="btnExportDocx">导出 Word（.docx）</button>
          <button class="btn danger" id="btnClearSelected">清空组卷</button>
        </div>
      </div>
    `;
    this.renderMath(main);
  },

  /** ============ 导入 ============ */
  openImport() {
    document.getElementById('importOverlay').style.display = 'flex';
  },

  closeImport() {
    document.getElementById('importOverlay').style.display = 'none';
  },

  async handleImport(file) {
    const statusEl = document.getElementById('importStatus');
    statusEl.textContent = '正在解析文件...';
    statusEl.className = 'import-status';

    try {
      let paragraphs;
      const ext = (file.name || '').split('.').pop().toLowerCase();

      // 不支持的文件类型
      const supported = ['json', 'markdown', 'md', 'docx', 'pdf'];
      if (!supported.includes(ext)) {
        statusEl.textContent = '不支持的文件格式，请使用 .json / .markdown / .docx / .pdf';
        statusEl.className = 'import-status error';
        return;
      }

      // bank.json（含图片的题库文件，由 import_docx.py 生成）
      if (ext === 'json') {
        const text = await file.text();
        let data;
        try {
          data = JSON.parse(text);
        } catch (e) {
          statusEl.textContent = 'JSON 解析失败，请确认是 import_docx.py 生成的题库文件';
          statusEl.className = 'import-status error';
          return;
        }
        const sourceName = data.source || '';
        const questions = (data.questions || []).map(q => this.normalizeBankQuestion(q, sourceName));
        if (questions.length === 0) {
          statusEl.textContent = '文件中没有题目';
          statusEl.className = 'import-status error';
          return;
        }
        this._pendingSource = sourceName;
        this.previewImport(questions);
        statusEl.textContent = `识别到 ${questions.length} 道题目（含图片），请确认后入库`;
        statusEl.className = 'import-status success';
        return;
      }

      // PDF：用 pdf.js 提取文本
      if (ext === 'pdf') {
        paragraphs = await readPdfText(file);
      }
      // Word：用 JSZip 提取文本
      else if (ext === 'docx') {
        paragraphs = await readDocxText(file);
      }
      // Markdown / 纯文本
      else {
        const text = await file.text();
        paragraphs = text.split('\n');
      }

      const nonEmpty = paragraphs.filter(p => p && p.trim());
      if (nonEmpty.length === 0) {
        statusEl.textContent = '未识别到有效文本，请检查文件内容';
        statusEl.className = 'import-status error';
        return;
      }

      const questions = parseQuestions(paragraphs);
      if (questions.length === 0) {
        statusEl.textContent = '未识别到题目，请确认试卷格式（题目需以数字编号开头，如 1. / 1、）';
        statusEl.className = 'import-status error';
        return;
      }

      this.previewImport(questions);
      statusEl.textContent = `识别到 ${questions.length} 道题目，请确认后入库`;
      statusEl.className = 'import-status success';
    } catch (err) {
      statusEl.textContent = '解析失败：' + (err.message || err);
      statusEl.className = 'import-status error';
    }
  },

  previewImport(questions) {
    const previewEl = document.getElementById('importPreview');
    previewEl.innerHTML = `
      <div class="preview-head">识别结果预览（共 ${questions.length} 题）</div>
      ${questions.map((q, i) => `
        <div class="preview-item">
          <div class="preview-no">${i + 1}. <span class="q-type ${q.type}">${this.typeBadge(q.type)}${q.type}</span></div>
          <div class="preview-stem">${this.renderStem(q)}</div>
          ${q.options && q.options.length ? `<div class="preview-opt">${q.options.map(o => this.renderRich(o, q.images)).join('　')}</div>` : ''}
          ${q.answer ? `<div class="preview-ans">答：${this.renderRich(q.answer, q.images)}</div>` : ''}
          ${(q.topics || []).length ? `<div class="preview-topics">${q.topics.map(t => `<span class="topic-tag">${escapeHtml(t)}</span>`).join('')}</div>` : '<div class="preview-topics muted">未匹配到知识点</div>'}
        </div>
      `).join('')}
    `;
    this._pendingImport = questions;
    document.getElementById('btnConfirmImport').style.display = 'inline-block';
    // 预览区也渲染公式（否则显示为 $...$ 源码）
    this.renderMath(previewEl);
  },

  async confirmImport() {
    if (!this._pendingImport || this._pendingImport.length === 0) return;
    // 把来源信息写入题目
    if (this._pendingSource) {
      this._pendingImport.forEach(q => { if (!q.source) q.source = this._pendingSource; });
    }
    let created;
    try {
      created = await DB.addQuestions(this._pendingImport);
    } catch (err) {
      // 写入失败时保留待导入数据，提示用户后重试
      const statusEl = document.getElementById('importStatus');
      statusEl.textContent = '入库失败：写入浏览器本地数据库失败（' + (err && err.message || err) + '）。请刷新页面后重试。';
      statusEl.className = 'import-status error';
      return;
    }
    this._pendingImport = null;
    this._pendingSource = null;
    document.getElementById('btnConfirmImport').style.display = 'none';
    document.getElementById('importPreview').innerHTML = '';
    document.getElementById('importStatus').textContent = `已成功入库 ${created.length} 道题目`;
    document.getElementById('importStatus').className = 'import-status success';
    this.refresh();
  },

  /** ============ 导出 ============ */
  async exportPaper() {
    const title = document.getElementById('paperTitle').value || '物理试卷';
    const subtitle = document.getElementById('paperSubtitle').value;
    const includeAnswer = document.getElementById('paperIncludeAnswer').checked;
    const selectedIds = Array.from(this.state.selected);
    const all = this.getAll();
    const questions = selectedIds.map(id => all.find(q => q.id === id)).filter(Boolean);

    if (questions.length === 0) {
      alert('请先选择题目');
      return;
    }

    const paper = { title, subtitle, questions, includeAnswer };
    try {
      const blob = await exportPaperDocx(paper);
      const filename = title + '.docx';
      this.downloadBlob(blob, filename);
      await DB.addPaper({ title, subtitle, questionIds: selectedIds, includeAnswer });
      alert('试卷已导出：' + filename);
    } catch (err) {
      alert('导出失败：' + (err.message || err));
    }
  },

  downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  /** ============ 组卷操作 ============ */
  toggleSelect(id) {
    if (this.state.selected.has(id)) this.state.selected.delete(id);
    else this.state.selected.add(id);
    if (this.state.view === 'paper') {
      this.renderPaperPage(document.getElementById('mainContent'), this.state.paperKey);
    } else {
      this.renderList();
    }
  },

  /** 加入 / 移出易错题（只保存轻量标记，内置题目不整包写入存储） */
  async toggleMistake(id) {
    const data = DB.load();
    const q = this.getAll().find(x => x.id === id);
    if (!q) return;
    const next = !q.mistake;
    data.mistakeFlags = data.mistakeFlags || {};
    data.mistakeFlags[id] = next;
    // 用户手动导入的题目同步更新题目字段
    const storedQ = (data.questions || []).find(x => x.id === id);
    if (storedQ) storedQ.mistake = next;
    try {
      await DB.save(data);
    } catch (err) {
      alert('保存失败：' + (err && err.message || err));
      return;
    }
    this.refresh();
  },

  removeSelect(id) {
    this.state.selected.delete(id);
    if (this.state.view === 'compose') this.navigate('compose');
    else this.renderList();
  },

  moveQuestion(id, dir) {
    const ids = Array.from(this.state.selected);
    const idx = ids.indexOf(id);
    const swap = idx + dir;
    if (swap < 0 || swap >= ids.length) return;
    [ids[idx], ids[swap]] = [ids[swap], ids[idx]];
    this.state.selected = new Set(ids);
    this.navigate('compose');
  },

  clearSelected() {
    if (!confirm('确定清空组卷吗？')) return;
    this.state.selected.clear();
    this.navigate('compose');
  },

  /** ============ 事件绑定 ============ */
  bindEvents() {
    // 顶部导航
    document.getElementById('topNav').addEventListener('click', (e) => {
      const a = e.target.closest('[data-view]');
      if (a) this.navigate(a.dataset.view);
    });

    // 侧边栏：facet 折叠 + 勾选
    document.getElementById('sidebarNav').addEventListener('click', (e) => {
      const title = e.target.closest('.facet-title');
      const checkbox = e.target.closest('input[type="checkbox"]');
      const clearBtn = e.target.closest('#btnClearFacets');

      if (clearBtn) {
        this.state.filters = { topic: [], type: [], series: [], mistake: [], year: [], region: [] };
        this.refresh();
        return;
      }

      if (title) {
        const key = title.dataset.facet;
        this.state.facetOpen[key] = !this.state.facetOpen[key];
        this.renderSidebar();
        return;
      }
    });

    document.getElementById('sidebarNav').addEventListener('change', (e) => {
      const checkbox = e.target.closest('input[type="checkbox"]');
      if (!checkbox) return;
      const key = checkbox.dataset.facetKey;
      const value = checkbox.dataset.facetValue;
      if (!this.state.filters[key]) this.state.filters[key] = [];
      const idx = this.state.filters[key].indexOf(value);
      if (idx >= 0) this.state.filters[key].splice(idx, 1);
      else this.state.filters[key].push(value);
      this.refresh();
    });

    // 搜索框
    document.getElementById('searchInput').addEventListener('input', (e) => {
      this.state.keyword = e.target.value.trim();
      this.refresh();
    });

    // 主内容区事件委托
    document.getElementById('mainContent').addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      const topicTag = e.target.closest('.topic-tag');

      if (topicTag) {
        const t = topicTag.dataset.topic;
        this.state.filters.topic = [this.toMainTopic(t)];
        this.navigate('home');
        return;
      }

      if (!actionEl) return;
      const action = actionEl.dataset.action;
      const id = actionEl.dataset.id;

      switch (action) {
        case 'paper': this.navigate('paper', id); break;
        case 'backPapers': this.navigate('papers'); break;
        case 'detail': this.navigate('detail', id); break;
        case 'toggle': this.toggleSelect(id); break;
        case 'mistake': this.toggleMistake(id); break;
        case 'untoggle': this.removeSelect(id); break;
        case 'back':
          if (this.state.detailFromPaper) {
            const paperKey = this.state.detailFromPaper;
            this.state.detailFromPaper = null;
            this.navigate('paper', paperKey);
          } else {
            this.navigate('home');
          }
          break;
        case 'up': this.moveQuestion(id, -1); break;
        case 'down': this.moveQuestion(id, 1); break;
      }
    });

    // 列表区事件委托（题目卡片操作）
    document.getElementById('questionList').addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      const topicTag = e.target.closest('.topic-tag');

      if (topicTag) {
        this.state.filters.topic = [this.toMainTopic(topicTag.dataset.topic)];
        this.navigate('home');
        return;
      }

      if (!actionEl) return;
      const action = actionEl.dataset.action;
      const id = actionEl.dataset.id;
      switch (action) {
        case 'detail': this.navigate('detail', id); break;
        case 'toggle': this.toggleSelect(id); break;
        case 'mistake': this.toggleMistake(id); break;
      }
    });

    // 按钮
    document.getElementById('btnImport').addEventListener('click', () => this.openImport());
    document.getElementById('btnCloseImport').addEventListener('click', () => this.closeImport());
    document.getElementById('fileInput').addEventListener('change', (e) => {
      if (e.target.files.length) this.handleImport(e.target.files[0]);
    });
    document.getElementById('btnConfirmImport').addEventListener('click', () => this.confirmImport());

    // 组卷导出按钮
    document.getElementById('mainContent').addEventListener('click', (e) => {
      if (e.target.id === 'btnExportDocx') this.exportPaper();
      if (e.target.id === 'btnClearSelected') this.clearSelected();
    });
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
