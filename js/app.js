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
    paperExportMode: 'both', // 按试卷浏览导出内容：questions=仅试题 / answers=仅答案 / both=试题+答案
    composeDraft: { title: '物理测试卷', subtitle: '', mode: 'both' }, // 组卷表单草稿（重绘/再次组卷时保留）
    expandedRecords: new Set(), // 组卷记录中展开查看题目的记录 id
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

  /** 导出内容形式的中文名 */
  exportModeLabel(mode) {
    return { questions: '仅试题', answers: '仅答案', both: '试题+答案' }[mode] || '试题+答案';
  },

  /** 导出文件名后缀：试题卷不加后缀，答案/结合卷加后缀避免覆盖 */
  exportFileSuffix(mode) {
    return { questions: '', answers: '_答案', both: '_试题+答案' }[mode] || '';
  },

  /** 生成安全的导出文件名（去掉 Windows 文件名非法字符） */
  exportFilename(title, mode) {
    const base = String(title || '物理试卷')
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .trim() || '物理试卷';
    return base + this.exportFileSuffix(mode) + '.docx';
  },

  /** 导出内容下拉框（按试卷浏览 / 组卷页共用） */
  exportModeSelectHtml(id, current) {
    const opts = [['both', '试题 + 答案'], ['questions', '仅试题'], ['answers', '仅答案']];
    return `<select id="${id}" class="mode-select" title="选择导出的内容">${opts.map(([v, label]) =>
      `<option value="${v}"${current === v ? ' selected' : ''}>${label}</option>`).join('')}</select>`;
  },

  /** 题干纯文本摘要（用于组卷记录，不含图片数据、去掉公式定界符避免被再次渲染） */
  plainPreview(text, max) {
    let t = String(text == null ? '' : text)
      .replace(/\[\[IMG:\d+\]\]/g, '[图]')
      .replace(/\$\$/g, '')
      .replace(/\$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const n = max || 60;
    return t.length > n ? t.slice(0, n) + '…' : t;
  },

  /** 时间格式化：2026-12-18 11:05 */
  formatTime(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  /** 组卷记录的导出形式（兼容旧记录的 includeAnswer 字段） */
  recordMode(rec) {
    if (rec.mode === 'questions' || rec.mode === 'answers' || rec.mode === 'both') return rec.mode;
    return rec.includeAnswer === false ? 'questions' : 'both';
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
      <div class="paper-toolbar">
        <p class="panel-sub">共 ${list.length} 份试卷 · 按年份倒序 · 点击试卷查看具体试题，或直接一键导出整卷</p>
        <label class="mode-label">导出内容：${this.exportModeSelectHtml('paperExportMode', this.state.paperExportMode)}</label>
      </div>
      <div class="paper-list">
        ${list.map(p => `
          <div class="paper-item" data-action="paper" data-id="${escapeAttr(p.key)}">
            <div>
              <div class="paper-title">${escapeHtml(p.title)}</div>
              <div class="paper-meta">${escapeHtml(p.meta ? p.meta + ' · ' : '')}${p.questions.length} 题</div>
            </div>
            <div class="paper-item-actions">
              <span class="paper-arrow">查看试题 →</span>
              <button type="button" class="btn sm" data-action="paper-export" data-id="${escapeAttr(p.key)}">导出试卷</button>
            </div>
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
        <div>
          <h2>${escapeHtml(first.source || key)}</h2>
          <p class="panel-sub">${meta ? escapeHtml(meta) + ' · ' : ''}共 ${questions.length} 题</p>
        </div>
        <div class="paper-head-actions">
          <label class="mode-label">导出内容：${this.exportModeSelectHtml('paperExportMode', this.state.paperExportMode)}</label>
          <button type="button" class="btn primary" data-action="paper-export" data-id="${escapeAttr(key)}">一键导出本卷（.docx）</button>
        </div>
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
        <p>在题目检索中「加入组卷」，可在「组卷」页排序并导出为 Word（.docx），支持三种导出形式：<b>仅试题</b>、<b>仅答案</b>、<b>试题 + 答案</b>。</p>
        <p>每次导出后组卷题目会自动清空，同时生成一条组卷记录并保留在「组卷」页下方；可查看题目清单、再次载入组卷或删除记录。</p>
        <p>在「按试卷浏览」中，每份试卷除查看试题外，还可选择导出形式后一键导出整卷。</p>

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
    const draft = this.state.composeDraft || (this.state.composeDraft = { title: '物理测试卷', subtitle: '', mode: 'both' });

    const listHtml = selQs.length === 0
      ? `<div class="empty-state compose-empty"><div class="empty-icon">🧩</div><p>组卷清单是空的</p><p class="empty-hint">在「题目检索」中点击「加入组卷」，选中的题目会出现在这里；也可以从下方组卷记录里「再次组卷」</p></div>`
      : `<div class="paper-form">
          <label>试卷标题：<input type="text" id="paperTitle" value="${escapeAttr(draft.title || '')}" placeholder="物理测试卷"></label>
          <label>副标题：<input type="text" id="paperSubtitle" value="${escapeAttr(draft.subtitle || '')}" placeholder="（可选）考试时间、分值等"></label>
          <label class="mode-label">导出内容：${this.exportModeSelectHtml('composeExportMode', draft.mode || 'both')}</label>
          <div class="assemble-actions">
            <button class="btn primary" id="btnExportDocx">导出 Word（.docx）</button>
            <button class="btn danger" id="btnClearSelected">清空组卷</button>
          </div>
          <p class="assemble-note">导出后会自动清空组卷题目，并生成一条组卷记录（可在下方「组卷记录」中查询）。</p>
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
        </div>`;

    main.innerHTML = `
      <div class="assemble-page">
        <a class="back-link" data-action="back">← 返回检索</a>
        <h2>组卷${selQs.length ? `（共 ${selQs.length} 题）` : ''}</h2>
        ${listHtml}
        ${this.renderRecordsHtml()}
      </div>
    `;
    this.renderMath(main);
  },

  /** 组卷导出记录（保存在 DB.papers；只存文字摘要与题目 ID，不存图片数据） */
  renderRecordsHtml() {
    const records = (DB.getPapers() || []).slice().sort((a, b) => {
      const ta = Date.parse(a.createdAt) || 0;
      const tb = Date.parse(b.createdAt) || 0;
      if (tb !== ta) return tb - ta;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
    if (!records.length) {
      return `<div class="records-section">
        <h3 class="records-title">组卷记录</h3>
        <p class="records-empty">暂无组卷记录。每次在组卷页导出 Word 后，这里会保留标题、时间、题量与导出形式。</p>
      </div>`;
    }
    const all = this.getAll();
    const items = records.map(rec => {
      const mode = this.recordMode(rec);
      const expanded = this.state.expandedRecords && this.state.expandedRecords.has(rec.id);
      // 题目摘要：优先用记录里保存的快照；旧版记录用当前题库回查
      const qs = Array.isArray(rec.questions) && rec.questions.length
        ? rec.questions
        : (rec.questionIds || []).map(qid => {
            const q = all.find(x => x.id === qid);
            return q
              ? { id: q.id, type: q.type, source: q.source || '', stem: q.stem }
              : { id: qid, type: '', source: '', stem: '（题目已不在题库中）' };
          });
      const count = rec.questionCount || qs.length;
      const detail = expanded ? `<div class="record-detail">
          ${qs.map((q, i) => `<div class="record-q">
            <span class="record-q-no">${i + 1}.</span>
            ${q.type ? `<span class="q-type ${escapeAttr(q.type)}">${this.typeBadge(q.type)}${escapeHtml(q.type)}</span>` : ''}
            ${q.source ? `<span class="record-q-src">${escapeHtml(q.source)}</span>` : ''}
            <span class="record-q-stem">${escapeHtml(this.plainPreview(q.stem, 80))}</span>
          </div>`).join('')}
        </div>` : '';
      return `<div class="record-item" data-record-id="${escapeAttr(rec.id)}">
        <div class="record-head">
          <div class="record-main">
            <div class="record-title">${escapeHtml(rec.title || '未命名试卷')}
              <span class="tag mode">${this.exportModeLabel(mode)}</span>
              <span class="tag">共 ${count} 题</span>
            </div>
            <div class="record-meta">${escapeHtml(this.formatTime(rec.createdAt))}${rec.subtitle ? ' · ' + escapeHtml(rec.subtitle) : ''}</div>
          </div>
          <div class="record-actions">
            <a class="btn-link" data-action="record-toggle" data-id="${escapeAttr(rec.id)}">${expanded ? '收起题目' : '查看题目'}</a>
            <a class="btn-link" data-action="record-reload" data-id="${escapeAttr(rec.id)}">再次组卷</a>
            <a class="btn-link danger" data-action="record-delete" data-id="${escapeAttr(rec.id)}">删除</a>
          </div>
        </div>
        ${detail}
      </div>`;
    }).join('');
    return `<div class="records-section">
      <h3 class="records-title">组卷记录（${records.length}）</h3>
      <p class="records-hint">保留每次组卷导出的标题、时间、题量与导出形式；「查看题目」可查询题目清单，「再次组卷」可把这份清单重新载入组卷。</p>
      <div class="record-list">${items}</div>
    </div>`;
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
  /** 组卷导出：支持 仅试题 / 仅答案 / 试题+答案；导出后自动清空组卷并生成组卷记录 */
  async exportPaper() {
    const titleEl = document.getElementById('paperTitle');
    const subtitleEl = document.getElementById('paperSubtitle');
    const modeEl = document.getElementById('composeExportMode');
    const draft = this.state.composeDraft || {};
    const title = (titleEl ? titleEl.value : draft.title || '').trim() || '物理试卷';
    const subtitle = (subtitleEl ? subtitleEl.value : draft.subtitle || '').trim();
    const mode = modeEl ? modeEl.value : (draft.mode || 'both');
    const selectedIds = Array.from(this.state.selected);
    const all = this.getAll();
    const questions = selectedIds.map(id => all.find(q => q.id === id)).filter(Boolean);

    if (questions.length === 0) {
      alert('请先选择题目');
      return;
    }

    const filename = this.exportFilename(title, mode);
    let blob;
    try {
      blob = await exportPaperDocx({ title, subtitle, questions, mode });
    } catch (err) {
      alert('导出失败：' + (err.message || err));
      return;
    }
    this.downloadBlob(blob, filename);

    // 生成组卷记录（只保存文字摘要与题目 ID，不保存图片 base64，避免占用存储配额）
    const record = {
      kind: 'compose',
      title,
      subtitle,
      mode,
      questionIds: questions.map(q => q.id),
      questionCount: questions.length,
      questions: questions.map(q => ({
        id: q.id,
        type: q.type || '',
        source: q.source || '',
        stem: this.plainPreview(q.stem, 120),
      })),
    };
    let recordErr = null;
    try {
      await DB.addPaper(record);
    } catch (err) {
      recordErr = err;
    }

    // 导出后自动清空组卷题目，并重置组卷表单
    this.state.selected.clear();
    this.state.composeDraft = { title: '物理测试卷', subtitle: '', mode: 'both' };
    this.navigate('compose');

    let msg = '试卷已导出：' + filename + '\n组卷题目已自动清空';
    if (recordErr) msg += '\n但组卷记录保存失败：' + (recordErr.message || recordErr);
    else msg += '，并已生成组卷记录。';
    alert(msg);
  },

  /** 按试卷浏览 → 一键导出整卷（按当前选择的导出内容形式） */
  async exportPaperGroup(key) {
    const questions = this.getAll().filter(q => this.paperKey(q) === key);
    if (!questions.length) {
      alert('未找到该试卷的题目');
      return;
    }
    const title = questions[0].source || key || '物理试卷';
    const subtitle = this.paperMeta(questions);
    const mode = this.state.paperExportMode || 'both';
    const filename = this.exportFilename(title, mode);
    try {
      const blob = await exportPaperDocx({ title, subtitle, questions, mode });
      this.downloadBlob(blob, filename);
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

  /** ============ 组卷记录操作 ============ */
  toggleRecord(id) {
    if (!this.state.expandedRecords) this.state.expandedRecords = new Set();
    if (this.state.expandedRecords.has(id)) this.state.expandedRecords.delete(id);
    else this.state.expandedRecords.add(id);
    this.renderAssemble(document.getElementById('mainContent'));
  },

  /** 把某条组卷记录中的题目重新载入组卷，并恢复标题/副标题/导出形式 */
  reloadRecord(id) {
    const rec = (DB.getPapers() || []).find(p => p.id === id);
    if (!rec) return;
    const ids = Array.isArray(rec.questionIds) ? rec.questionIds : [];
    const all = this.getAll();
    const exist = ids.filter(qid => all.some(q => q.id === qid));
    this.state.selected = new Set(exist);
    this.state.composeDraft = {
      title: rec.title || '物理测试卷',
      subtitle: rec.subtitle || '',
      mode: this.recordMode(rec),
    };
    this.navigate('compose');
    if (ids.length && exist.length < ids.length) {
      alert(`已载入 ${exist.length} 题（有 ${ids.length - exist.length} 题已不在题库中）`);
    }
  },

  async deleteRecord(id) {
    if (!confirm('确定删除这条组卷记录吗？')) return;
    try {
      await DB.deletePaper(id);
    } catch (err) {
      alert('删除失败：' + (err && err.message || err));
      return;
    }
    if (this.state.expandedRecords) this.state.expandedRecords.delete(id);
    this.renderAssemble(document.getElementById('mainContent'));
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
        case 'paper-export': this.exportPaperGroup(id); break;
        case 'backPapers': this.navigate('papers'); break;
        case 'detail': this.navigate('detail', id); break;
        case 'toggle': this.toggleSelect(id); break;
        case 'mistake': this.toggleMistake(id); break;
        case 'untoggle': this.removeSelect(id); break;
        case 'record-toggle': this.toggleRecord(id); break;
        case 'record-reload': this.reloadRecord(id); break;
        case 'record-delete': this.deleteRecord(id); break;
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

    // 主内容区：导出形式下拉 / 组卷表单草稿（重绘后保持输入内容）
    const mainContent = document.getElementById('mainContent');
    mainContent.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'paperExportMode') {
        this.state.paperExportMode = t.value;
      } else if (t.id === 'composeExportMode') {
        if (!this.state.composeDraft) this.state.composeDraft = { title: '物理测试卷', subtitle: '', mode: 'both' };
        this.state.composeDraft.mode = t.value;
      } else if (t.id === 'paperTitle' || t.id === 'paperSubtitle') {
        if (!this.state.composeDraft) this.state.composeDraft = { title: '物理测试卷', subtitle: '', mode: 'both' };
        if (t.id === 'paperTitle') this.state.composeDraft.title = t.value;
        else this.state.composeDraft.subtitle = t.value;
      }
    });
    mainContent.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'paperTitle' || t.id === 'paperSubtitle') {
        if (!this.state.composeDraft) this.state.composeDraft = { title: '物理测试卷', subtitle: '', mode: 'both' };
        if (t.id === 'paperTitle') this.state.composeDraft.title = t.value;
        else this.state.composeDraft.subtitle = t.value;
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
