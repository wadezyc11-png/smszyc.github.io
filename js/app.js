/**
 * 主应用逻辑
 * 中国大陆物理高考题库 - 单页应用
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

/** 首页题目列表每次渲染/加载的题目数量（题量较大时避免一次渲染近 2000 张卡片） */
const LIST_PAGE_SIZE = 40;

const App = {
  state: {
    view: 'home',              // home | papers | compose | notes | detail
    // 筛选条件（facet 多选）
    filters: {
      topic: [],      // 主专题
      type: [],       // 题型
      series: [],     // 卷系
      mistake: [],    // 易错题
      variant: [],    // 改编题（改编题 / 原题）
      year: [],       // 年份
      region: [],     // 地区
    },
    keyword: '',
    listLimit: LIST_PAGE_SIZE, // 首页题目列表当前显示数量（点击「加载更多」递增）
    _querySig: null,           // 上次筛选条件/关键词签名（变化时重置分页，状态刷新时保留）
    // 侧边栏 facet 折叠状态
    facetOpen: { topic: true, type: true, series: false, mistake: false, variant: false, year: false, region: false },
    questions: [],
    selected: new Set(),     // 组卷选中的题目 id
    currentPaperId: null,
    paperKey: null,          // 当前打开的试卷分组键（按试卷浏览 → 试卷页）
    detailFromPaper: null,   // 从试卷页进入答案解析时的返回目标试卷
    paperExportMode: 'both', // 按试卷浏览导出内容：questions=仅试题 / answers=仅答案 / both=试题+答案
    paperFilter: { year: '', region: '' }, // 按试卷浏览的年份 / 省份检索条件（空字符串=全部）
    composeDraft: { title: '物理测试卷', subtitle: '', mode: 'both' }, // 组卷表单草稿（重绘/再次组卷时保留）
    expandedRecords: new Set(), // 组卷记录中展开查看题目的记录 id
    seedQuestions: [],       // 内置试卷题目（来自 data/2026-manifest.js + 分卷 data/2026-banks-N.js，仅内存，不写入浏览器存储）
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
   * 载入随项目打包的内置试卷（data/2026-manifest.js 声明的分卷 data/2026-banks-N.js）。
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
    await this.repairAdaptedQuestions();
  },

  /**
   * 修复历史改编题：
   * 1) 图片不改编——旧版本保存时丢失的原题配图按 originId 从内置题库补回，并在题干补齐 [[IMG:n]] 占位符；
   * 2) 模型误写成字面量的换行符（\n、\r\n、\t）还原为真实换行（不影响 \nu、\neq 等 LaTeX 命令）。
   */
  async repairAdaptedQuestions() {
    const data = DB.load();
    const stored = data.questions || [];
    if (!stored.length) return;
    const unesc = (s) => String(s == null ? '' : s)
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n(?![A-Za-z])/g, '\n')
      .replace(/\\t(?![A-Za-z])/g, ' ');
    const seedById = new Map((this.state.seedQuestions || []).map(x => [x.id, x]));
    const userById = new Map(stored.map(x => [x.id, x]));
    let changed = false;
    stored.forEach(q => {
      if (!q || !q.adapted) return;
      let dirty = false;
      ['stem', 'answer', 'analysis'].forEach(k => {
        if (typeof q[k] === 'string') {
          const v = unesc(q[k]);
          if (v !== q[k]) { q[k] = v; dirty = true; }
        }
      });
      if (Array.isArray(q.options)) {
        const opts = q.options.map(unesc);
        if (opts.some((o, i) => o !== q.options[i])) { q.options = opts; dirty = true; }
      }
      let imgs = Array.isArray(q.images) ? q.images.filter(x => x && x.id) : [];
      if (!imgs.length && q.originId) {
        const origin = seedById.get(q.originId) || userById.get(q.originId);
        const oimgs = origin && Array.isArray(origin.images) ? origin.images.filter(x => x && x.id) : [];
        if (oimgs.length) {
          imgs = oimgs.map(x => Object.assign({}, x));
          q.images = imgs;
          dirty = true;
        }
      }
      if (imgs.length) {
        const joined = [q.stem].concat(q.options || [], [q.answer, q.analysis]).join('\n');
        const missing = imgs.filter(x => joined.indexOf('[[' + x.id + ']]') < 0);
        if (missing.length) {
          q.stem = (String(q.stem || '').replace(/\s+$/, '') + '\n' + missing.map(x => '[[' + x.id + ']]').join('\n')).replace(/^\n+/, '');
          dirty = true;
        }
      }
      if (dirty) changed = true;
    });
    if (!changed) return;
    try {
      await DB.save(data);
    } catch (err) {
      console.warn('修复历史改编题失败：', err);
    }
  },

  loadSeedBanks() {
    if (Array.isArray(window.BANK_SEEDS)) return Promise.resolve(window.BANK_SEEDS);
    const loadScript = (src) => new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('题库数据文件 ' + src + ' 加载失败'));
      document.body.appendChild(script);
    });
    return (async () => {
      // 先加载清单 data/2026-manifest.js：其中的 BANK_SEED_CHUNKS 列出按大小切好的数据分卷
      // （每卷 < 25MB，便于 GitHub 网页上传）；旧版单文件 data/2026-banks.js 作为回退。
      try { await loadScript('data/2026-manifest.js'); } catch (e) { /* 清单缺失时回退单文件 */ }
      let chunks = Array.isArray(window.BANK_SEED_CHUNKS) ? window.BANK_SEED_CHUNKS.filter(Boolean) : [];
      if (!chunks.length) chunks = ['data/2026-banks.js'];
      for (const src of chunks) await loadScript(src);
      return Array.isArray(window.BANK_SEEDS) ? window.BANK_SEEDS : [];
    })();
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
    // 公式渲染完成后：短选项自动横排；超宽公式/表格题限制在卡片内横向滚动
    this.layoutOptions(container);
    this.fixMathOverflow(container);
  },

  /**
   * 让「一行放得下」的选项横向排列（放不下则保持竖排）
   * 图片选项在 optionsHtml 中已直接排成等高一行的图片行；这里处理文字/公式选项
   */
  layoutOptions(root) {
    if (!root || !root.querySelectorAll) return;
    const containers = root.querySelectorAll ? root.querySelectorAll('.q-options:not(.q-opt-img-row)') : [];
    containers.forEach(container => {
      container.classList.remove('horizontal');
      const opts = Array.from(container.children).filter(el => el.classList && el.classList.contains('q-opt'));
      if (opts.length < 2) return;
      // 含图片、换行、独立公式（$$...$$）或空选项时保持竖排
      if (opts.some(el => el.querySelector('img') || el.querySelector('.katex-display') || el.querySelector('br'))) return;
      const avail = container.clientWidth;
      if (!avail) return;
      const first = opts[0];
      const cs = getComputedStyle(first);
      // 用离屏探针按当前真实字体/KaTeX 渲染测量每个选项的自然宽度（不折行）
      const probe = container.cloneNode(true);
      probe.classList.remove('horizontal');
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;display:flex;align-items:baseline;gap:24px;width:auto;max-width:none;margin:0;padding:0;white-space:nowrap;';
      probe.style.fontSize = cs.fontSize;
      probe.style.fontFamily = cs.fontFamily;
      probe.style.fontWeight = cs.fontWeight;
      probe.style.lineHeight = cs.lineHeight;
      document.body.appendChild(probe);
      let widths = [];
      try {
        widths = Array.from(probe.children).map(el => el.getBoundingClientRect().width);
      } finally {
        probe.remove();
      }
      if (widths.length !== opts.length) return;
      const total = widths.reduce((a, b) => a + b, 0) + 24 * (opts.length - 1);
      // 留 1.5% 余量，避免字体取整/公式边界差异造成折行
      if (total <= avail * 0.985) container.classList.add('horizontal');
    });
  },

  /** 超宽公式（把卡片撑破）限制在容器内横向滚动 */
  fixMathOverflow(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.querySelectorAll) {
      root.querySelectorAll('.katex.math-scroll').forEach(el => el.classList.remove('math-scroll'));
    }
    const hosts = root.querySelectorAll('.q-stem, .q-opt, .answer-content, .variant-stem, .variant-answer-body, .variant-analysis, .preview-stem');
    hosts.forEach(host => {
      const hr = host.getBoundingClientRect();
      if (!hr.width) return;
      host.querySelectorAll('.katex').forEach(k => {
        if (k.closest('.katex-display')) return; // 展示公式由 .katex-display 自身横向滚动
        const r = k.getBoundingClientRect();
        if (r.width > hr.width + 1 || r.right > hr.right + 1 || r.left < hr.left - 1) k.classList.add('math-scroll');
      });
    });
  },

  /** ============ 数据 ============ */
  getAll() {
    const data = DB.load();
    const flags = data.mistakeFlags || {};
    const tagMap = data.mistakeTags || {};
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
      q.mistakeTags = Array.isArray(tagMap[q.id]) ? tagMap[q.id].slice() : [];
    });
    return all;
  },

  /** 应用筛选，返回结果集 */
  applyFilters() {
    const all = this.getAll();
    const f = this.state.filters;
    // 筛选条件 / 关键词变化时重置分页；仅易错/组卷等状态刷新时保留已加载数量
    const sig = JSON.stringify([f, this.state.keyword]);
    if (this.state._querySig !== sig) {
      this.state._querySig = sig;
      this.state.listLimit = LIST_PAGE_SIZE;
    }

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
    if (f.variant && f.variant.length) {
      list = list.filter(q => {
        const isAdapted = !!q.adapted;
        // 改编题 / 原题 二选一
        if (f.variant.includes('改编题') && isAdapted) return true;
        if (f.variant.includes('原题') && !isAdapted) return true;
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
      variant: this.countFacet(all, q => [q.adapted ? '改编题' : '原题']),
      year: this.countFacet(all, q => [q.year].filter(Boolean)),
      region: this.countFacet(all, q => [q.region].filter(Boolean)),
    };

    const facets = [
      { key: 'topic', title: '主专题', options: MAIN_TOPICS },
      { key: 'type', title: '题型', options: PHYSICS_TYPES },
      // 卷系/年份/地区只显示题库中实际有题目的选项（深中本地卷始终保留），避免出现大量空目录
      { key: 'series', title: '卷系', options: this.facetOptions(SERIES_LIST, facetData.series, f.series, ['深中本地卷']) },
      { key: 'mistake', title: '易错题', options: MISTAKE_OPTIONS },
      // 改编题栏目：位于「易错题」下方，区分大模型 / 规则改编生成的变式题与题库原题
      { key: 'variant', title: '改编题', options: VARIANT_OPTIONS },
      { key: 'year', title: '年份', options: this.facetOptions(this.genYears(), facetData.year, f.year) },
      { key: 'region', title: '地区', options: this.facetOptions(REGION_LIST, facetData.region, f.region) },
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

  /**
   * 筛选目录的选项过滤：只保留题库中有题目的选项 + 指定保留项 + 当前已选项；
   * 题库中出现但不在基础列表里的新值（如新导入的卷系/地区）追加在后面。
   */
  facetOptions(baseList, counts, selected, alwaysKeep = []) {
    const cnt = counts || {};
    const sel = new Set(selected || []);
    const keep = new Set(alwaysKeep || []);
    const opts = baseList.filter(o => (cnt[o] || 0) > 0 || keep.has(o) || sel.has(o));
    Object.keys(cnt).forEach(o => {
      if ((cnt[o] || 0) > 0 && !opts.includes(o)) opts.push(o);
    });
    return opts;
  },

  /** 是否有筛选条件或搜索关键词 */
  hasActiveQuery() {
    const f = this.state.filters;
    return !!this.state.keyword || Object.values(f).some(v => v && v.length);
  },

  /** 首页「按年份浏览」模式：无任何筛选/关键词且题库含多个年份时，先展示年份卡片 */
  isYearDirectory() {
    return this.state.view === 'home' && !this.hasActiveQuery() && this.presentYears().length > 1;
  },

  /** 按年份汇总题目数与试卷数（年份倒序） */
  presentYears() {
    const map = {};
    this.getAll().forEach(q => {
      const y = String(q.year || '').trim();
      if (!y) return;
      if (!map[y]) map[y] = { year: y, count: 0, papers: new Set() };
      map[y].count++;
      map[y].papers.add(this.paperKey(q));
    });
    return Object.values(map)
      .map(x => ({ year: x.year, count: x.count, paperCount: x.papers.size }))
      .sort((a, b) => Number(b.year) - Number(a.year));
  },

  renderResultBar() {
    const bar = document.getElementById('resultBar');
    const list = this.state.questions;
    const all = this.getAll();
    const f = this.state.filters;

    if (this.state.view !== 'home') {
      bar.innerHTML = '';
      return;
    }

    if (!this.hasActiveQuery()) {
      if (this.isYearDirectory()) {
        const years = this.presentYears();
        const paperCount = new Set(all.map(q => this.paperKey(q))).size;
        bar.innerHTML = `<div class="hit-info">共 <b>${all.length}</b> 题 · <b>${paperCount}</b> 份试卷（${years.length} 个年份），请选择年份开始浏览</div>`;
      } else {
        bar.innerHTML = `<div class="hit-info">共 <b>${list.length}</b> 道题目</div>`;
      }
      return;
    }

    const back = f.year.length ? '<a class="btn-link year-back" data-action="clear-year">← 全部年份</a>' : '';
    const onlyYear = f.year.length === 1 && !this.state.keyword
      && ['topic', 'type', 'series', 'mistake', 'variant', 'region'].every(k => !f[k].length);
    if (onlyYear) {
      const paperCount = new Set(list.map(q => this.paperKey(q))).size;
      bar.innerHTML = `<div class="hit-info year-bar">${back}<span>${escapeHtml(f.year[0])} 年 · 共 <b>${list.length}</b> 道题目 · ${paperCount} 份试卷</span></div>`;
    } else {
      bar.innerHTML = `<div class="hit-info year-bar">${back}<span>当前筛选命中 <b>${list.length}</b> 题 · 涉及 ${all.length} 题</span></div>`;
    }
  },

  renderList() {
    const listEl = document.getElementById('questionList');
    const list = this.state.questions;

    if (this.state.view !== 'home') {
      listEl.innerHTML = '';
      return;
    }

    // 首页默认：先按年份选择，避免一次渲染全部题目（近 2000 题）
    if (this.isYearDirectory()) {
      this.renderYearDirectory(listEl);
      return;
    }

    if (list.length === 0) {
      listEl.innerHTML = `<div class="empty-state">
        <div class="empty-icon">📭</div>
        <p>${this.getAll().length === 0 ? '题库暂无题目' : '没有符合当前筛选条件的题目'}</p>
        <p class="empty-hint">${this.getAll().length === 0 ? '点击右上角「导入试卷」按钮：.json / .markdown 本地解析，.pdf / .docx 调用视觉大模型识别，预览确认后入库' : '可移除某个筛选条件后再试，或换个关键词'}</p>
      </div>`;
      return;
    }

    const limit = Math.max(this.state.listLimit || LIST_PAGE_SIZE, LIST_PAGE_SIZE);
    const shown = list.slice(0, limit);
    let html = shown.map((q, i) => this.questionCardHtml(q, i)).join('');
    if (list.length > shown.length) {
      const remain = list.length - shown.length;
      html += `<div class="load-more">
        <span class="load-more-info">已显示 ${shown.length} / ${list.length} 题</span>
        <button type="button" class="btn" data-action="load-more">加载更多（再显示 ${Math.min(LIST_PAGE_SIZE, remain)} 题）</button>
      </div>`;
    }
    listEl.innerHTML = html;
    this.renderMath(listEl);
  },

  /** 首页年份选择卡片 */
  renderYearDirectory(listEl) {
    const years = this.presentYears();
    const all = this.getAll();
    const paperCount = new Set(all.map(q => this.paperKey(q))).size;
    listEl.innerHTML = `<div class="year-directory">
      <div class="year-dir-head">
        <span>按年份浏览</span>
        <span>共 ${years.length} 个年份 · ${paperCount} 份试卷 · ${all.length} 题</span>
      </div>
      <div class="year-grid">
        ${years.map(y => `
          <button type="button" class="year-card" data-action="pick-year" data-year="${escapeAttr(y.year)}">
            <span class="year-num">${escapeHtml(y.year)}</span>
            <span class="year-meta">${y.paperCount} 份试卷 · ${y.count} 题</span>
            <span class="year-enter">查看该年试题 →</span>
          </button>
        `).join('')}
      </div>
      <p class="year-dir-hint">点击年份进入试题列表（每次先显示 ${LIST_PAGE_SIZE} 题，可继续「加载更多」）；也可在上方搜索框跨年份检索，或在左侧「年份」中多选筛选。</p>
    </div>`;
  },

  /** 单道题目卡片 HTML（题目检索与试卷页共用） */
  questionCardHtml(q, i) {
    const topicsHtml = (q.topics || []).map(t => `<a class="topic-tag" data-topic="${escapeAttr(t)}">${escapeHtml(t)}</a>`).join('');
    const selectedCls = this.state.selected.has(q.id) ? ' selected' : '';
    return `<div class="question-card${selectedCls}" data-id="${q.id}">
      <div class="q-head">
        <span class="q-no">第 ${i + 1} 题</span>
        <span class="q-type ${q.type}">${q.type}</span>
        ${q.series ? `<span class="tag series">${escapeHtml(q.series)}</span>` : ''}
        ${q.year ? `<span class="tag year">${q.year} 年</span>` : ''}
        ${q.region ? `<span class="tag region">${escapeHtml(q.region)}</span>` : ''}
        ${q.mistake ? '<span class="tag mistake">易错题</span>' : ''}
        ${q.adapted ? '<span class="tag adapted">改编题</span>' : ''}
      </div>
      <div class="q-stem">${this.renderStem(q)}</div>
      ${this.optionsHtml(q, q.options)}
      <div class="q-topics">${topicsHtml}</div>
      ${this.mistakeTagsHtml(q)}
      <div class="q-actions">
        <a class="btn-link" data-action="detail" data-id="${q.id}">答案解析 →</a>
        <a class="btn-link" data-action="toggle" data-id="${q.id}">${selectedCls ? '移出组卷' : '加入组卷'}</a>
        <a class="btn-link" data-action="mistake" data-id="${q.id}">${q.mistake ? '移出易错题' : '加入易错题'}</a>
        <a class="btn-link adapt-link" data-action="adapt" data-id="${q.id}">进行改编</a>
        <span class="q-id">#${q.id.replace('#', '')}</span>
      </div>
    </div>`;
  },

  /** 易错题归因标签（仅已加入易错题的题目显示，点击可多选/取消） */
  mistakeTagsHtml(q) {
    if (!q.mistake) return '';
    const selected = q.mistakeTags || [];
    return `<div class="mistake-tags">
      <span class="mistake-tags-label">易错标签：</span>
      ${MISTAKE_TAGS.map(t => {
        const on = selected.includes(t);
        return `<button type="button" class="mistake-tag${on ? ' on' : ''}" data-action="mistake-tag" data-id="${escapeAttr(q.id)}" data-tag="${escapeAttr(t)}" title="${on ? '点击取消该标签' : '点击添加该标签'}">${escapeHtml(t)}</button>`;
      }).join('')}
    </div>`;
  },

  /** 渲染题干（支持图片占位符和公式） */
  renderStem(q) {
    return this.renderRich(q.stem, q.images);
  },

  /** 图片自然宽高比（直接读 PNG/JPEG/GIF 文件头，结果缓存在图片对象上） */
  imageAspect(img) {
    if (img._ar) return img._ar;
    let ar = 1.5;
    try {
      const d = img.data || '';
      const comma = d.indexOf(',');
      if (comma > 0 && d.slice(0, comma).indexOf('base64') >= 0) {
        const bin = atob(d.slice(comma + 1));
        const u16 = i => (bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1);
        const u32 = i => ((bin.charCodeAt(i) << 24) >>> 0) + (bin.charCodeAt(i + 1) << 16) + (bin.charCodeAt(i + 2) << 8) + bin.charCodeAt(i + 3);
        let w = 0, h = 0;
        if (bin.length > 24 && bin.charCodeAt(0) === 0x89 && bin.substr(1, 3) === 'PNG') {
          w = u32(16); h = u32(20);
        } else if (bin.length > 8 && bin.charCodeAt(0) === 0xFF && bin.charCodeAt(1) === 0xD8) {
          let i = 2;
          while (i + 8 < bin.length) {
            if (bin.charCodeAt(i) !== 0xFF) { i++; continue; }
            const marker = bin.charCodeAt(i + 1);
            if (marker === 0xFF) { i++; continue; }
            if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }
            if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
              h = u16(i + 5); w = u16(i + 7); break;
            }
            i += 2 + u16(i + 2);
          }
        } else if (bin.length > 10 && bin.substr(0, 3) === 'GIF') {
          w = bin.charCodeAt(6) | (bin.charCodeAt(7) << 8);
          h = bin.charCodeAt(8) | (bin.charCodeAt(9) << 8);
        }
        if (w > 0 && h > 0) ar = w / h;
      }
    } catch (e) {}
    ar = Math.max(0.35, Math.min(4, ar));
    img._ar = ar;
    return ar;
  },

  /** 图片按原卷宽度（cm）换算的显示宽度（px，96dpi），每张至少 56px、无 w 时按 110px，避免图行被拉得比原卷大很多 */
  imgNaturalWidth(img) {
    const w = img && img.w ? img.w / 2.54 * 96 : 0;
    return Math.max(56, Math.round(w || 110));
  },

  /** 多图题中图片之间的短标签（如「（图a）」「图甲」「(b)」）；空串也算 */
  isImgLabel(s) {
    s = (s || '').replace(/\s+/g, '');
    if (!s) return true;
    if (s.length > 6) return false;
    return /^[（(]?图?[a-zA-Z0-9甲乙丙丁戊己庚辛壬癸]{1,2}[)）]?$/.test(s);
  },

  /**
   * 识别「每个选项就是一张图」的题目（如 A．[[IMG:0]] B．[[IMG:1]] C．[[IMG:2]] D．[[IMG:3]]）
   * 返回 [{ label:'A．', id:'IMG:0', img }]；不满足时返回 null
   */
  imageOptionItems(options, images) {
    const opts = Array.isArray(options) ? options : [];
    if (opts.length < 2) return null;
    const imgs = images || [];
    const re = /\[\[(IMG:\d+)\]\]/g;
    const items = [];
    for (const opt of opts) {
      const s = String(opt == null ? '' : opt);
      const found = s.match(re) || [];
      if (found.length !== 1) return null;
      const label = s.replace(re, '').replace(/\s+/g, ' ').trim();
      if (label.length > 8) return null;
      const id = found[0].replace(/^\[\[|\]\]$/g, '');
      const img = imgs.find(x => x.id === id);
      if (!img || !img.data) return null;
      items.push({ label, id, img });
    }
    return items;
  },

  /** 选项 HTML：图片选项横向等高排列；文字/公式选项交给 layoutOptions 判定是否横排 */
  optionsHtml(q, options) {
    const opts = Array.isArray(options) ? options : [];
    if (!opts.length) return '';
    const imgItems = this.imageOptionItems(opts, q.images);
    if (imgItems) {
      const ars = imgItems.map(it => this.imageAspect(it.img));
      const arSum = ars.reduce((a, b) => a + b, 0) || 1;
      // 按原卷宽度（cm→px）自适应：总和不超过原卷自然宽度，也不再超过约 340px 的行高上限
      const natSum = imgItems.reduce((s, it) => s + this.imgNaturalWidth(it.img), 0);
      const maxW = Math.min(Math.round(arSum * 340), Math.round(natSum + 12 * (imgItems.length - 1)));
      const cells = imgItems.map((it, i) =>
        `<div class="q-img-item q-opt-item" style="flex:${ars[i].toFixed(3)} 1 0">` +
        `<img class="q-img" src="${it.img.data}" alt="选项图">` +
        `${it.label ? `<div class="q-opt-label">${escapeHtml(it.label)}</div>` : ''}` +
        `</div>`
      ).join('');
      return `<div class="q-options q-opt-img-row" style="max-width:${maxW}px">${cells}</div>`;
    }
    return `<div class="q-options">${opts.map(o => `<div class="q-opt">${this.renderRich(o, q.images)}</div>`).join('')}</div>`;
  },

  /** 渲染富文本（题干/选项/答案/解析通用），支持图片占位符 */
  renderRich(text, images) {
    if (text == null) return '';
    const raw = String(text);
    const imgs = images || [];
    const richText = s => {
      // 公式内的换行先压成空格，避免被转成 <br> 把 $$...$$ / $...$ 拆断导致 KaTeX 不渲染
      const safe = s.replace(/\$\$[\s\S]*?\$\$|\$[^$\n]*\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g, m => m.replace(/\n+/g, ' '));
      return escapeHtml(safe).replace(/\n/g, '<br>');
    };
    const imgHtml = (id, inRow) => {
      const img = imgs.find(x => x.id === id);
      if (img && img.data) {
        // img.w 为原卷图片宽度（cm）：按 96dpi 换算成 CSS 像素，保证显示大小与试卷一致（横排行内改由 CSS 按宽高比分配）
        const wpx = (!inRow && img.w) ? Math.round(img.w / 2.54 * 96) : 0;
        const style = wpx ? ` style="width:${wpx}px"` : '';
        return { img: img, html: `<img class="q-img" src="${img.data}" alt="题目图"${style}>` };
      }
      return { img: null, html: '<span class="img-missing">[图]</span>' };
    };

    const phs = [];
    const phRe = /\[\[(IMG:\d+)\]\]/g;
    let mm;
    while ((mm = phRe.exec(raw))) phs.push({ start: mm.index, end: mm.index + mm[0].length, id: mm[1] });

    let out = '';
    let cursor = 0;
    let i = 0;
    while (i < phs.length) {
      // 从第 i 张图开始，找出连续的「图片 + 短标签」序列
      let j = i;
      const labels = [];
      while (j + 1 < phs.length) {
        const gap = raw.slice(phs[j].end, phs[j + 1].start);
        if (!this.isImgLabel(gap)) break;
        labels.push(gap.replace(/\s+/g, ''));
        j++;
      }
      const count = j - i + 1;
      let tailEnd = phs[j].end;
      let tailLabel = '';
      if (count >= 2) {
        // 最后一张图后的短标签（单独一行，或标签后紧跟换行）
        const rest = raw.slice(phs[j].end);
        const tm = rest.match(/^[ \t]*\n?[ \t]*([^\n]{1,8})(\n|$)/);
        if (tm && tm[1].trim() && this.isImgLabel(tm[1])) {
          tailLabel = tm[1].replace(/\s+/g, '');
          tailEnd = phs[j].end + tm[0].length;
        }
        out += richText(raw.slice(cursor, phs[i].start));
        const cells = [];
        let arSum = 0;
        let natSum = 0;
        for (let k = i; k <= j; k++) {
          const item = imgHtml(phs[k].id, true);
          const label = k < j ? labels[k - i] : tailLabel;
          // flex-grow 取宽高比：每张图宽度按比例分配后，高度恰好一致
          const ar = item.img ? this.imageAspect(item.img) : 1.5;
          arSum += ar;
          natSum += item.img ? this.imgNaturalWidth(item.img) : 80;
          cells.push(`<div class="q-img-item" style="flex:${ar.toFixed(3)} 1 0">${item.html}${label ? `<div class="q-img-label">${escapeHtml(label)}</div>` : ''}</div>`);
        }
        // 按原卷宽度（cm→px）自适应，同时限制整行高度（约 340px），不把卡片拉得过长
        const maxW = Math.min(Math.round(arSum * 340), Math.round(natSum + 12 * (count - 1)));
        out += `<div class="q-img-row" style="max-width:${maxW}px">${cells.join('')}</div>`;
        cursor = tailEnd;
        i = j + 1;
      } else {
        out += richText(raw.slice(cursor, phs[i].start));
        out += imgHtml(phs[i].id, false).html;
        cursor = phs[i].end;
        i++;
      }
    }
    out += richText(raw.slice(cursor));
    return out;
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
          year: String(q.year == null ? '' : q.year).trim(),
          region: q.region || '',
          questions: [],
        };
      }
      papers[key].questions.push(q);
    });

    const all = Object.values(papers);
    if (all.length === 0) {
      main.innerHTML = `<div class="panel-page"><a class="back-link" data-action="back">← 返回检索</a>
        <div class="empty-state"><div class="empty-icon">🗂️</div><p>暂无试卷</p><p class="empty-hint">导入试卷后，这里会按试卷分组展示</p></div></div>`;
      return;
    }

    // 按年份倒序排列（同年保持载入顺序）
    all.sort((a, b) => {
      const ya = parseInt((a.title.match(/\d{4}/) || ['0'])[0]);
      const yb = parseInt((b.title.match(/\d{4}/) || ['0'])[0]);
      return yb - ya;
    });

    // 年份 / 省份选项（基于全部试卷统计）
    const yearCount = {};
    const regionCount = {};
    all.forEach(p => {
      if (p.year) yearCount[p.year] = (yearCount[p.year] || 0) + 1;
      if (p.region) regionCount[p.region] = (regionCount[p.region] || 0) + 1;
    });
    const yearOpts = Object.keys(yearCount).sort((a, b) => Number(b) - Number(a));
    const regionOpts = REGION_LIST
      .filter(r => regionCount[r])
      .concat(Object.keys(regionCount).filter(r => !REGION_LIST.includes(r)).sort());

    // 兼容数据变化：已不存在的筛选值自动清除
    const pf = this.state.paperFilter || (this.state.paperFilter = { year: '', region: '' });
    if (pf.year && !yearCount[pf.year]) pf.year = '';
    if (pf.region && !regionCount[pf.region]) pf.region = '';
    const hasFilter = !!(pf.year || pf.region);

    const list = all.filter(p => (!pf.year || p.year === pf.year) && (!pf.region || p.region === pf.region));
    const countText = hasFilter
      ? `筛选出 ${list.length} 份试卷（全部 ${all.length} 份）· 按年份倒序 · 点击试卷查看具体试题，或直接一键导出整卷`
      : `共 ${list.length} 份试卷 · 按年份倒序 · 点击试卷查看具体试题，或直接一键导出整卷`;

    const listHtml = list.length
      ? list.map(p => `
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
        `).join('')
      : `<div class="empty-state">
          <div class="empty-icon">🔍</div>
          <p>没有符合筛选条件的试卷</p>
          <p class="empty-hint">换个年份或省份试试，或清除筛选查看全部 ${all.length} 份试卷</p>
          <p style="margin-top:12px"><button type="button" class="btn sm" data-action="reset-paper-filter">清除筛选</button></p>
        </div>`;

    const filterSummary = [pf.year ? pf.year + ' 年' : '', pf.region].filter(Boolean).join(' · ');
    main.innerHTML = `<div class="panel-page">
      <a class="back-link" data-action="back">← 返回检索</a>
      <h2>按试卷浏览</h2>
      <div class="paper-filters">
        <label class="mode-label">年份：
          <select class="mode-select" id="paperYearFilter">
            <option value="">全部年份</option>
            ${yearOpts.map(y => `<option value="${escapeAttr(y)}"${pf.year === y ? ' selected' : ''}>${escapeHtml(y)} 年（${yearCount[y]}）</option>`).join('')}
          </select>
        </label>
        <label class="mode-label">省份：
          <select class="mode-select" id="paperRegionFilter">
            <option value="">全部省份</option>
            ${regionOpts.map(r => `<option value="${escapeAttr(r)}"${pf.region === r ? ' selected' : ''}>${escapeHtml(r)}（${regionCount[r]}）</option>`).join('')}
          </select>
        </label>
        ${hasFilter ? '<button type="button" class="btn sm" data-action="reset-paper-filter">重置筛选</button>' : ''}
        <span class="paper-filter-info">${hasFilter ? `已筛选：${escapeHtml(filterSummary)}` : '可按年份、省份检索试卷'}</span>
      </div>
      <div class="paper-toolbar">
        <p class="panel-sub">${countText}</p>
        <label class="mode-label">导出内容：${this.exportModeSelectHtml('paperExportMode', this.state.paperExportMode)}</label>
      </div>
      <div class="paper-list">${listHtml}</div>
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
        <p>为中国大陆物理高考题库，面向高中物理。</p>
        <p>本项目由深圳中学物理组张老师提出创意，用于高考物理真题与深中本地题库的整理、检索、组卷与变式改编。（已加入大模型变式改编功能，后续会增加原创命题的功能）</p>

        <h3>题目检索与按年份浏览</h3>
        <p>题库覆盖 2021–2026 年各地高考物理真题。首页先按<b>年份</b>展示（每张卡片显示该年试卷数与题数），点击某年进入该年试题列表；列表每次显示 40 题，底部可点「加载更多」，避免一次渲染过多题目。列表上方「← 全部年份」可返回年份选择。</p>
        <p>也可直接在搜索框输入关键词跨年份检索（如「牛顿运动定律」「光学」），或在左侧目录按主专题 / 题型 / 卷系 / 易错题 / 改编题 / 年份 / 地区组合筛选。</p>

        <h3>知识点体系</h3>
        <p>主专题按人教版新教材（必修1/2/3 + 选择性必修1/2/3）章节目录归纳，覆盖高中物理全部知识板块。</p>

        <h3>易错题</h3>
        <p>题目卡片点「加入易错题」即可标记；易错题下方会显示「易错标签」一行，可点击手动多选归因标签：<b>审题问题 / 模型建立 / 临界信息 / 过程把握 / 计算能力 / 假设推理 / 讨论检验</b>，再点一次取消；移出易错题时同时清除该题标签。</p>

        <h3>改编题（变式改编）</h3>
        <p>每道题卡片「加入易错题」旁有「进行改编」按钮，依据《高中物理试题变式改编的逻辑与操作流程》进行变式改编：围绕原题核心知识与物理模型，从<b>条件变式 / 情境变式 / 过程变式 / 模型变式 / 设问变式 / 表征变式</b>六个维度，采用<b>单变量改变 / 多变量组合 / 条件增加 / 条件删减 / 正向与逆向转换 / 临界条件转换</b>六种策略，按「原题识别与解析 → 核心考查点确定 → 可变因素提取 → 变式方向选择 → 变式题生成 → 独立求解验证 → 关联分析与训练编排」七步流程生成变式题组，并按基础巩固型 / 方法迁移型 / 综合应用型 / 思维拓展型四层梯度编排。</p>
        <p>打开「进行改编」后，按需选择变式维度 / 改编策略 / 训练层次 / 变式数量并填写附加要求；点「<b>用大模型生成改编题</b>」时，会把原题、改编要求与《高中物理试题变式改编的逻辑与操作流程》的完整改编规则（<b>六大维度 / 六种策略 / 七步流程 / 四层训练梯度 / 质量控制与 JSON 输出格式</b>）一并发给所选大模型（内置 DeepSeek、通义千问、智谱 GLM、Kimi、豆包、SiliconFlow、OpenAI 等 OpenAI 兼容接口，也可自定义 Base URL），由模型自行理解规则并按「七步流程」返回完整变式题组（含答案与解析）。API Key 仅保存在本机浏览器，请求由浏览器直接发往所选服务商；也可点「复制改编指令」把原题、改编要求与完整规则复制到任意大模型网页端使用。</p>
        <p>确认满意的变式题点击「加入改编题库」（或「全部加入改编题库」），题目会带「改编题」标签保存在本机题库，可在左侧目录「改编题」中筛选查看（改编题 / 原题），也会归入「按试卷浏览 → 改编题」。</p>
        <p><b>图片说明：</b>改编题<b>不改编图片</b>——题目原有配图（示意图、图像、实验装置图等）保持原样，不能修改或重绘，只改编文字部分（题干、条件、选项、设问、情境、数据等）。变式题如需用图，直接沿用原题图片；若原图在新情境下不再适用，则改用文字描述。</p>

        <h3>导入试卷</h3>
        <p>「导入试卷」的 <b>.json</b>（含图片的题库文件，由本地脚本 <code>import_docx.py</code> 生成）与 <b>.markdown</b>（纯文本试卷）在浏览器本地解析入库，不需要联网。</p>
        <p>选择 <b>.pdf</b> 或 <b>.docx</b> 文件时，将调用弹窗内配置的<b>视觉理解大模型 API</b>识别试卷：内置豆包（火山方舟）Seed 1.6 Vision、通义千问 VL、智谱 GLM 视觉、Kimi 视觉、SiliconFlow 视觉、OpenAI GPT-4o 等 OpenAI 兼容接口，也可自定义 Base URL。PDF 逐页渲染为图片送模型识别（最多 40 页，按页分批），DOCX 提取文字与内嵌图片送模型识别；模型返回题干、选项、答案、解析、知识点，并按坐标裁剪 PDF 配图。API Key 仅保存在本机浏览器，识别结果先进入预览，确认后才写入题库。</p>

        <h3>组卷与导出</h3>
        <p>在题目检索中「加入组卷」，可在「组卷」页排序并导出为 Word（.docx），支持三种导出形式：<b>仅试题</b>、<b>仅答案</b>、<b>试题 + 答案</b>。</p>
        <p>每次导出后组卷题目会自动清空，同时生成一条组卷记录并保留在「组卷」页下方；可查看题目清单、再次载入组卷或删除记录。</p>
        <p>在「按试卷浏览」中，可按<b>年份</b>、<b>省份</b>筛选试卷；每份试卷除查看试题外，还可选择导出形式后一键导出整卷。</p>

        <h3>致谢</h3>
        <p>框架参考深中高考数学题库完成，特别鸣谢罗承成老师的相关技术指导。</p>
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
            <span class="q-type ${q.type}">${q.type}</span>
            ${q.series ? `<span class="tag series">${escapeHtml(q.series)}</span>` : ''}
            ${q.year ? `<span class="tag year">${q.year} 年</span>` : ''}
            ${q.region ? `<span class="tag region">${escapeHtml(q.region)}</span>` : ''}
            ${q.mistake ? '<span class="tag mistake">易错题</span>' : ''}
            ${q.adapted ? '<span class="tag adapted">改编题</span>' : ''}
            <span class="q-id">#${q.id.replace('#', '')}</span>
          </div>
          <div class="q-stem detail-stem">${this.renderStem(q)}</div>
          ${this.optionsHtml(q, q.options)}
          <div class="q-topics">${topicsHtml}</div>
          ${this.mistakeTagsHtml(q)}
          <div class="q-actions">
            <a class="btn-link adapt-link" data-action="adapt" data-id="${q.id}">进行改编</a>
          </div>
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
                <span class="q-type ${q.type}">${q.type}</span>
              </div>
              <div class="q-stem">${this.renderStem(q)}</div>
              ${this.optionsHtml(q, q.options)}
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
            ${q.type ? `<span class="q-type ${escapeAttr(q.type)}">${escapeHtml(q.type)}</span>` : ''}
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
    if (window.Importer) window.Importer.open();
  },

  closeImport() {
    if (window.Importer) window.Importer.cancel(true);
    document.getElementById('importOverlay').style.display = 'none';
  },

  async handleImport(file) {
    const statusEl = document.getElementById('importStatus');
    const ext = (file && file.name || '').split('.').pop().toLowerCase();

    // PDF / DOCX：接入视觉大模型 API 识别试卷（js/importer.js）
    if (ext === 'pdf' || ext === 'docx') {
      if (window.Importer) {
        await window.Importer.recognize(file);
      } else {
        statusEl.textContent = '大模型识别模块未加载（js/importer.js），无法识别 PDF / DOCX 试卷';
        statusEl.className = 'import-status error';
      }
      return;
    }

    statusEl.textContent = '正在解析文件...';
    statusEl.className = 'import-status';

    try {
      let paragraphs;

      // 本地解析仅支持 .json / .markdown（.md 为同格式简写）
      const supported = ['json', 'markdown', 'md'];
      if (!supported.includes(ext)) {
        statusEl.textContent = '本地解析仅支持 .json / .markdown 格式；.pdf / .docx 请使用大模型视觉识别（请确认文件扩展名为 .pdf 或 .docx）';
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

      // Markdown / 纯文本
      const text = await file.text();
      paragraphs = text.split('\n');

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
          <div class="preview-no">${i + 1}. <span class="q-type ${q.type}">${q.type}</span></div>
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
    data.mistakeTags = data.mistakeTags || {};
    if (!next) delete data.mistakeTags[id]; // 移出易错题时同时清除它的易错标签
    // 用户手动导入的题目同步更新题目字段
    const storedQ = (data.questions || []).find(x => x.id === id);
    if (storedQ) storedQ.mistake = next;
    try {
      await DB.save(data);
    } catch (err) {
      alert('保存失败：' + (err && err.message || err));
      return;
    }
    if (this.state.view === 'detail') this.showDetail(id, document.getElementById('mainContent'));
    else this.refresh();
  },

  /** 手动增加 / 取消易错题归因标签（多选，仅对已加入易错题的题目有效） */
  async toggleMistakeTag(id, tag) {
    const q = this.getAll().find(x => x.id === id);
    if (!q || !q.mistake) return;
    if (!MISTAKE_TAGS.includes(tag)) return;
    const data = DB.load();
    data.mistakeFlags = data.mistakeFlags || {};
    data.mistakeFlags[id] = true;
    data.mistakeTags = data.mistakeTags || {};
    const tags = Array.isArray(data.mistakeTags[id]) ? data.mistakeTags[id].slice() : [];
    const idx = tags.indexOf(tag);
    if (idx >= 0) tags.splice(idx, 1);
    else tags.push(tag);
    if (tags.length) data.mistakeTags[id] = tags;
    else delete data.mistakeTags[id];
    try {
      await DB.save(data);
    } catch (err) {
      alert('保存失败：' + (err && err.message || err));
      return;
    }
    if (this.state.view === 'detail') this.showDetail(id, document.getElementById('mainContent'));
    else this.refresh();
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
        this.state.filters = { topic: [], type: [], series: [], mistake: [], variant: [], year: [], region: [] };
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
        case 'reset-paper-filter':
          this.state.paperFilter = { year: '', region: '' };
          this.renderPapers(document.getElementById('mainContent'));
          break;
        case 'backPapers': this.navigate('papers'); break;
        case 'detail': this.navigate('detail', id); break;
        case 'toggle': this.toggleSelect(id); break;
        case 'mistake': this.toggleMistake(id); break;
        case 'mistake-tag': this.toggleMistakeTag(id, actionEl.dataset.tag); break;
        case 'adapt': if (window.Adapt) window.Adapt.open(id); break;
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
      if (t.id === 'paperYearFilter' || t.id === 'paperRegionFilter') {
        const yEl = document.getElementById('paperYearFilter');
        const rEl = document.getElementById('paperRegionFilter');
        this.state.paperFilter = { year: yEl ? yEl.value : '', region: rEl ? rEl.value : '' };
        if (this.state.view === 'papers') this.renderPapers(mainContent);
        return;
      }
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
        case 'pick-year':
          this.state.filters.year = [actionEl.dataset.year];
          this.refresh();
          break;
        case 'load-more':
          this.state.listLimit = Math.min((this.state.listLimit || LIST_PAGE_SIZE) + LIST_PAGE_SIZE, this.state.questions.length);
          this.renderList();
          break;
        case 'detail': this.navigate('detail', id); break;
        case 'toggle': this.toggleSelect(id); break;
        case 'mistake': this.toggleMistake(id); break;
        case 'mistake-tag': this.toggleMistakeTag(id, actionEl.dataset.tag); break;
        case 'adapt': if (window.Adapt) window.Adapt.open(id); break;
      }
    });

    // 结果栏：清除年份筛选（回到「全部年份」选择页）
    document.getElementById('resultBar').addEventListener('click', (e) => {
      if (e.target.closest('[data-action="clear-year"]')) {
        this.state.filters.year = [];
        this.refresh();
      }
    });

    // 按钮
    document.getElementById('btnImport').addEventListener('click', () => this.openImport());
    document.getElementById('btnCloseImport').addEventListener('click', () => this.closeImport());
    document.getElementById('fileInput').addEventListener('change', (e) => {
      if (e.target.files.length) {
        const f = e.target.files[0];
        e.target.value = '';
        this.handleImport(f);
      }
    });
    document.getElementById('btnCancelImport').addEventListener('click', () => {
      if (window.Importer) window.Importer.cancel();
    });
    document.getElementById('btnConfirmImport').addEventListener('click', () => this.confirmImport());

    // 组卷导出按钮
    document.getElementById('mainContent').addEventListener('click', (e) => {
      if (e.target.id === 'btnExportDocx') this.exportPaper();
      if (e.target.id === 'btnClearSelected') this.clearSelected();
    });

    // 窗口宽度变化时重新判断选项横排（窄屏放不下自动退回竖排）
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        this.layoutOptions(document);
        this.fixMathOverflow(document);
      }, 150);
    });
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
