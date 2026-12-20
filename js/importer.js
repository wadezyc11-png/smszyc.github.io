/**
 * 试卷导入模块（大模型视觉识别）
 *
 * 导入策略：
 *  - .json / .markdown：由 js/app.js 本地解析（不联网、不需要 Key）
 *  - .pdf / .docx：调用 OpenAI 兼容的视觉理解大模型接口（/chat/completions）识别试卷
 *      · PDF：用 pdf.js 逐页渲染为图片（附文本层提示），按批送入视觉模型（豆包 Seed 1.6 Vision 等）
 *      · DOCX：用 JSZip 提取文档段落（含 OMML 公式文本）与内嵌图片，送入视觉模型识别
 *      · 模型返回结构化题目 JSON（题型/题干/选项/答案/解析/知识点/配图）
 *      · PDF 配图：模型给出归一化 bbox，前端在页图 canvas 上裁剪为题目图片（[[IMG:n]]）；
 *        DOCX 配图：模型给出内嵌图片编号 image_index，直接引用该图片
 *  - 识别结果进入「识别结果预览」，用户确认后才写入题库
 *
 * 配置保存在本机 localStorage（Key 仅存于浏览器，请求从浏览器直发所选服务商）
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'physics_import_llm_v1';
  const MAX_PDF_PAGES = 40;
  const PDF_BATCH_PAGES = 3;
  const DOCX_MAX_CHARS = 4500;
  const DOCX_MAX_IMAGES = 10;
  const REQUEST_TIMEOUT = 240000;

  const DEFAULT_CONFIG = {
    provider: 'doubao',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: 'doubao-seed-1-6-vision-250815',
    apiKey: '',
  };

  /** 支持图片/视觉理解的主流大模型（OpenAI 兼容接口） */
  const VISION_PRESETS = {
    doubao: {
      label: '豆包 · 火山方舟（视觉理解）',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      models: [
        'doubao-seed-1-6-vision-250815',
        'doubao-seed-1-6-250615',
        'doubao-seed-1-6-flash-250828',
        'doubao-1-5-vision-pro-32k-250115',
      ],
    },
    qwen: {
      label: '通义千问 VL（阿里云百炼）',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen-vl-max', 'qwen-vl-max-latest', 'qwen-vl-plus'],
    },
    zhipu: {
      label: '智谱 GLM 视觉',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      models: ['glm-4v-plus', 'glm-4v-flash'],
    },
    moonshot: {
      label: 'Kimi 视觉',
      baseUrl: 'https://api.moonshot.cn/v1',
      models: ['moonshot-v1-8k-vision-preview', 'moonshot-v1-32k-vision-preview'],
    },
    siliconflow: {
      label: '硅基流动 SiliconFlow（视觉）',
      baseUrl: 'https://api.siliconflow.cn/v1',
      models: ['Qwen/Qwen2.5-VL-72B-Instruct', 'deepseek-ai/deepseek-vl2'],
    },
    openai: {
      label: 'OpenAI（视觉）',
      baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1-mini'],
    },
    custom: {
      label: '自定义（OpenAI 兼容视觉接口）',
      baseUrl: '',
      models: [],
    },
  };

  /** 视觉识别系统指令 */
  const SYSTEM_PROMPT = [
    '你是高中物理试卷结构化识别专家。你会收到试卷页面图片（PDF 逐页渲染）或 Word 文档的文字与内嵌图片。请准确识别其中全部题目并只输出一个合法 JSON 对象。',
    '',
    '【识别要求】',
    '1. 逐题完整识别，忠实于原卷文字、符号、数据和图意，不编造题目、答案或解析；试卷未提供答案或解析时，answer / analysis 留空字符串。',
    '2. 物理量、单位、数学与物理公式一律使用 LaTeX 并以 $...$ 包裹（如 $v=\\frac{2\\pi r}{T}$、$\\mu mg$），不要写成图片、纯文本或 Markdown 公式块；化学反应式、单位符号可正常文本。',
    '3. 题型 type 只能是「单选题」「多选题」「实验题」「计算题」之一。单选题、多选题必须输出 options 数组且恰好 4 项，依次以「A．」「B．」「C．」「D．」开头（全角句点）；实验题、计算题 options 为 []。',
    '4. stem 为去除题号后的完整题干（含分问（1）（2）等）；跨页、跨栏的题目请合并完整；实验题保留必要的实验步骤与数据表格（用文字/表格描述或 LaTeX 表达）。',
    '5. topics 给出 1～4 个高中物理知识点短语（如「牛顿第二定律」「电磁感应」「光的折射」）。',
    '6. 配图 figures：仅当题目必须有图形、照片或表格才能作答时才输出，并尽量紧贴该题配图（可含图注，不要包含题干文字）。',
    '   · PDF 页面图片：格式 {"page": 本批图片序号(从1开始), "bbox": [x_min, y_min, x_max, y_max]}，bbox 为相对该张图片的归一化坐标（0～1，左上角为原点，x 向右、y 向下）。',
    '   · Word 文档：格式 {"image_index": 图片编号}，对应该片段内【图片N】。',
    '   · 无法确定配图位置时宁可不输出 figures；纯文字题目不要配图。',
    '7. 如果某些页面没有题目（如封面、答题卡、空白页），跳过即可；如果可见答案/解析，也一并识别到对应题目。',
    '',
    '【输出 JSON 结构（严格遵循）】',
    '{"source":"试卷名称（如 2025年广东高考物理；无法判断时为空字符串）","questions":[{"number":1,"type":"单选题","stem":"...","options":["A．...","B．...","C．...","D．..."],"answer":"...","analysis":"...","topics":["..."],"figures":[{"page":1,"bbox":[0.1,0.3,0.9,0.6]}]}]}',
    '',
    '只输出一个合法 JSON 对象；不要输出任何解释文字、Markdown 代码块或思考过程。',
  ].join('\n');

  const Importer = {
    state: {
      config: Object.assign({}, DEFAULT_CONFIG),
      busy: false,
      cancelled: false,
      runId: 0,
      abort: null,
      docxCache: {},
      pageCache: new Map(),
    },

    /** ============ 初始化与配置面板 ============ */
    init() {
      this.loadConfig();
      this.renderPanel();
      const box = document.getElementById('importLlmBox');
      if (box) {
        box.addEventListener('change', (e) => this.onField(e));
        box.addEventListener('input', (e) => this.onField(e));
        box.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-import-action]');
          if (btn) this.handleAction(btn.dataset.importAction, btn);
        });
      }
    },

    loadConfig() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const cfg = JSON.parse(raw);
          if (cfg && typeof cfg === 'object') {
            this.state.config = Object.assign({}, DEFAULT_CONFIG, {
              provider: VISION_PRESETS[cfg.provider] ? cfg.provider : DEFAULT_CONFIG.provider,
              baseUrl: typeof cfg.baseUrl === 'string' && cfg.baseUrl.trim() ? cfg.baseUrl.trim() : DEFAULT_CONFIG.baseUrl,
              model: typeof cfg.model === 'string' && cfg.model.trim() ? cfg.model.trim() : DEFAULT_CONFIG.model,
              apiKey: typeof cfg.apiKey === 'string' ? cfg.apiKey : '',
            });
          }
        }
      } catch (e) { /* 忽略损坏配置 */ }
    },

    saveConfig() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state.config));
      } catch (e) { /* 存储不可用时仅保留内存配置 */ }
    },

    renderPanel() {
      const box = document.getElementById('importLlmBox');
      if (!box) return;
      const cfg = this.state.config;
      const preset = VISION_PRESETS[cfg.provider] || VISION_PRESETS.custom;
      const providerOpts = Object.keys(VISION_PRESETS).map(key =>
        `<option value="${escapeAttr(key)}"${cfg.provider === key ? ' selected' : ''}>${escapeHtml(VISION_PRESETS[key].label)}</option>`
      ).join('');
      const modelOpts = (preset.models || []).map(m => `<option value="${escapeAttr(m)}"></option>`).join('');
      const arkNote = cfg.provider === 'doubao'
        ? '火山方舟可直接填模型 ID（如 doubao-seed-1-6-vision-250815），也可填控制台创建的推理接入点 ID（ep-xxxxxxxx）。'
        : '';
      box.innerHTML = `<details class="import-llm" id="importLlmDetails" open>
        <summary>PDF / DOCX 大模型视觉识别设置 <span class="import-llm-summary-note">Key 仅保存在本机浏览器</span></summary>
        <div class="import-llm-body">
          <div class="import-llm-grid">
            <label class="import-field"><span>服务商</span>
              <select id="importProvider">${providerOpts}</select>
            </label>
            <label class="import-field"><span>视觉模型</span>
              <input type="text" id="importModel" list="importModelList" value="${escapeAttr(cfg.model || '')}" placeholder="如 doubao-seed-1-6-vision-250815" autocomplete="off">
              <datalist id="importModelList">${modelOpts}</datalist>
            </label>
            <label class="import-field import-span2"><span>接口地址（Base URL，OpenAI 兼容）</span>
              <input type="text" id="importBaseUrl" value="${escapeAttr(cfg.baseUrl || '')}" placeholder="https://ark.cn-beijing.volces.com/api/v3" autocomplete="off">
            </label>
            <label class="import-field import-span2"><span>API Key</span>
              <div class="import-key-row">
                <input type="password" id="importApiKey" value="${escapeAttr(cfg.apiKey || '')}" placeholder="粘贴视觉模型 API Key（如火山方舟 Ark API Key）" autocomplete="off">
                <button type="button" class="btn sm" data-import-action="clear-key">清除 Key</button>
              </div>
            </label>
          </div>
          <div class="import-llm-foot">
            <button type="button" class="btn sm" data-import-action="test">测试接口连接</button>
            <span class="import-llm-tip" id="importLlmMsg"></span>
          </div>
          <p class="import-llm-note">PDF 将逐页渲染成图片送入视觉模型（最多 ${MAX_PDF_PAGES} 页，按页分批识别）；DOCX 将提取文字与内嵌图片送入模型识别。${arkNote}请求由浏览器直接发往所选服务商，若服务商未开放浏览器跨域（CORS）或页面为 https 而接口为 http，可能请求失败。</p>
        </div>
      </details>`;
      this.updateMsg();
    },

    updateMsg() {
      const el = document.getElementById('importLlmMsg');
      if (!el) return;
      const cfg = this.state.config;
      const key = (cfg.apiKey || '').trim();
      if (key) {
        el.textContent = `Key 已保存：${key.slice(0, 3)}…${key.slice(-4)}（仅本机浏览器）；.pdf / .docx 将调用 ${cfg.model || '视觉模型'} 识别。`;
        el.className = 'import-llm-tip has-key';
      } else {
        el.textContent = '尚未填写 API Key：.json / .markdown 本地解析不需要 Key；.pdf / .docx 需填写支持图片理解的视觉模型 Key（推荐豆包 Seed 1.6 Vision 等）。';
        el.className = 'import-llm-tip';
      }
    },

    setMsg(text, cls) {
      const el = document.getElementById('importLlmMsg');
      if (!el) return;
      el.textContent = text;
      el.className = 'import-llm-tip' + (cls ? ' ' + cls : '');
    },

    refreshModelList() {
      const preset = VISION_PRESETS[this.state.config.provider] || VISION_PRESETS.custom;
      const dl = document.getElementById('importModelList');
      if (dl) dl.innerHTML = (preset.models || []).map(m => `<option value="${escapeAttr(m)}"></option>`).join('');
    },

    readConfigFromDom() {
      const cfg = this.state.config;
      const pEl = document.getElementById('importProvider');
      if (pEl) cfg.provider = VISION_PRESETS[pEl.value] ? pEl.value : 'custom';
      const mEl = document.getElementById('importModel');
      if (mEl) cfg.model = mEl.value.trim();
      const bEl = document.getElementById('importBaseUrl');
      if (bEl) cfg.baseUrl = bEl.value.trim();
      const kEl = document.getElementById('importApiKey');
      if (kEl) cfg.apiKey = kEl.value.trim();
      this.saveConfig();
      return { provider: cfg.provider, model: cfg.model, baseUrl: cfg.baseUrl, apiKey: cfg.apiKey };
    },

    onField(e) {
      const t = e.target;
      if (!t) return;
      const cfg = this.state.config;
      if (t.id === 'importProvider') {
        const key = VISION_PRESETS[t.value] ? t.value : 'custom';
        cfg.provider = key;
        const preset = VISION_PRESETS[key];
        if (preset && key !== 'custom') {
          cfg.baseUrl = preset.baseUrl;
          cfg.model = preset.models[0] || '';
          const bEl = document.getElementById('importBaseUrl');
          const mEl = document.getElementById('importModel');
          if (bEl) bEl.value = cfg.baseUrl;
          if (mEl) mEl.value = cfg.model;
          this.refreshModelList();
        }
        this.saveConfig();
        this.updateMsg();
        return;
      }
      if (t.id === 'importModel' || t.id === 'importBaseUrl' || t.id === 'importApiKey') {
        this.readConfigFromDom();
        this.updateMsg();
      }
    },

    async handleAction(action, btn) {
      if (action === 'clear-key') {
        this.state.config.apiKey = '';
        this.saveConfig();
        const kEl = document.getElementById('importApiKey');
        if (kEl) kEl.value = '';
        this.updateMsg();
      } else if (action === 'test') {
        await this.testConnection(btn);
      }
    },

    async testConnection(btn) {
      const cfg = this.readConfigFromDom();
      if (!cfg.apiKey) {
        this.setMsg('请先填写 API Key 再测试连接。', 'error');
        const kEl = document.getElementById('importApiKey');
        if (kEl) kEl.focus();
        return;
      }
      if (!normalizeBaseUrl(cfg.baseUrl)) {
        this.setMsg('请填写接口地址（Base URL）。', 'error');
        return;
      }
      if (!cfg.model) {
        this.setMsg('请填写视觉模型名称。', 'error');
        return;
      }
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = '测试中…';
      this.setMsg('正在测试接口连接…', '');
      try {
        const reply = await this.callVision([{ role: 'user', content: '请只回复：ok' }], null, { maxTokens: 16, temperature: 0, timeout: 30000 });
        this.setMsg('连接成功 ✓ 模型返回：' + String(reply || '').trim().slice(0, 30), 'success');
      } catch (err) {
        this.setMsg('连接失败：' + ((err && err.message) || err), 'error');
      } finally {
        if (btn && btn.isConnected) {
          btn.disabled = false;
          btn.textContent = old;
        }
      }
    },

    /** ============ 弹窗状态 ============ */
    open() {
      const st = this.state;
      if (st.busy || st.abort) this.cancel(true);
      st.runId++;
      st.busy = false;
      st.cancelled = false;
      st.abort = null;
      st.docxCache = {};
      st.pageCache = new Map();
      if (typeof App !== 'undefined') {
        App._pendingImport = null;
        App._pendingSource = null;
      }
      const statusEl = document.getElementById('importStatus');
      if (statusEl) {
        statusEl.textContent = '';
        statusEl.className = 'import-status';
      }
      const previewEl = document.getElementById('importPreview');
      if (previewEl) previewEl.innerHTML = '';
      const confirmBtn = document.getElementById('btnConfirmImport');
      if (confirmBtn) confirmBtn.style.display = 'none';
      const fileInput = document.getElementById('fileInput');
      if (fileInput) fileInput.value = '';
      this.showCancel(false);
      this.renderPanel();
    },

    cancel(silent) {
      const st = this.state;
      const wasBusy = st.busy;
      if (wasBusy || st.abort) {
        st.cancelled = true;
        st.busy = false;
        try { if (st.abort) st.abort.abort(); } catch (e) { /* ignore */ }
        st.abort = null;
        this.showCancel(false);
        if (!silent && wasBusy) this.setStatus('已取消识别', '');
      }
    },

    setStatus(text, cls) {
      const el = document.getElementById('importStatus');
      if (!el) return;
      el.textContent = text;
      el.className = 'import-status' + (cls ? ' ' + cls : '');
    },

    showCancel(show) {
      const btn = document.getElementById('btnCancelImport');
      if (btn) btn.style.display = show ? 'inline-block' : 'none';
    },

    /** ============ 识别主流程 ============ */
    async recognize(file) {
      const st = this.state;
      if (st.busy) this.cancel(true);
      const ext = (file && file.name || '').split('.').pop().toLowerCase();
      if (ext !== 'pdf' && ext !== 'docx') {
        this.setStatus('大模型识别仅支持 .pdf / .docx 文件', 'error');
        return;
      }

      // 清理上次预览（无论本次校验/识别是否成功，都避免旧预览残留）
      if (typeof App !== 'undefined') {
        App._pendingImport = null;
        App._pendingSource = null;
      }
      const previewEl = document.getElementById('importPreview');
      if (previewEl) previewEl.innerHTML = '';
      const confirmBtn = document.getElementById('btnConfirmImport');
      if (confirmBtn) confirmBtn.style.display = 'none';

      const details = document.getElementById('importLlmDetails');
      if (details) details.open = true;
      const cfg = this.readConfigFromDom();
      if (!cfg.apiKey) {
        this.setStatus('请先在下方「PDF / DOCX 大模型视觉识别设置」中填写 API Key（如豆包火山方舟 Key），再选择 .pdf / .docx 文件。', 'error');
        const kEl = document.getElementById('importApiKey');
        if (kEl) kEl.focus();
        return;
      }
      if (!normalizeBaseUrl(cfg.baseUrl)) {
        this.setStatus('请填写大模型接口地址（Base URL）。', 'error');
        return;
      }
      if (!cfg.model) {
        this.setStatus('请填写视觉模型名称（如 doubao-seed-1-6-vision-250815）。', 'error');
        return;
      }

      const runId = ++st.runId;
      st.busy = true;
      st.cancelled = false;
      st.docxCache = {};
      st.pageCache = new Map();
      const abort = new AbortController();
      st.abort = abort;
      const ctx = {
        runId: runId,
        signal: abort.signal,
        fallbackName: (file.name || '导入试卷').replace(/\.[^.]+$/, ''),
        source: '',
        seen: new Set(),
        pageCache: st.pageCache,
        questions: [],
        progress: (text) => {
          if (st.runId === runId && !st.cancelled) this.setStatus(text, '');
        },
      };

      this.showCancel(true);
      this.setStatus('正在准备识别…', '');
      try {
        if (ext === 'pdf') {
          await this.recognizePdf(file, ctx);
        } else {
          await this.recognizeDocx(file, ctx);
        }
        if (ctx.runId !== st.runId) return;
        if (st.cancelled) {
          this.setStatus('已取消识别', '');
          return;
        }
        if (!ctx.questions.length) {
          throw new Error('大模型未识别出有效题目。请确认文件页面清晰完整，或改用 .json / .markdown 导入。');
        }
        const sourceName = ctx.source || ctx.fallbackName;
        ctx.questions.forEach(q => { if (!q.source) q.source = sourceName; });
        App._pendingSource = sourceName;
        App.previewImport(ctx.questions);
        this.setStatus(`识别完成：共 ${ctx.questions.length} 道题目，来源「${sourceName}」，请核对预览后点击「确认入库」`, 'success');
      } catch (err) {
        if (ctx.runId !== st.runId) return;
        if (st.cancelled || (err && err.name === 'AbortError')) {
          this.setStatus('已取消识别', '');
          return;
        }
        this.setStatus('识别失败：' + ((err && err.message) || err), 'error');
      } finally {
        if (ctx.runId === st.runId) {
          st.busy = false;
          st.abort = null;
          this.showCancel(false);
        }
      }
    },

    /** ============ PDF：逐页渲染 + 分批识别 ============ */
    async recognizePdf(file, ctx) {
      const pdfjsLib = window.pdfjsLib;
      if (!pdfjsLib) throw new Error('PDF 渲染库未加载（lib/pdf.min.js），无法读取 PDF 页面。');
      ctx.progress('正在读取 PDF 文件…');
      const buf = await file.arrayBuffer();
      let pdf;
      try {
        pdf = await pdfjsLib.getDocument({ data: buf }).promise;
      } catch (e) {
        throw new Error('PDF 解析失败（文件可能损坏或已加密）：' + ((e && e.message) || e));
      }
      const total = pdf.numPages;
      if (!total) throw new Error('PDF 没有可识别的页面。');
      if (total > MAX_PDF_PAGES) {
        throw new Error(`PDF 共 ${total} 页，超过单次识别上限 ${MAX_PDF_PAGES} 页，请拆分文件后重试（也可用本地脚本转为 .json 题库导入）。`);
      }
      const pages = [];
      for (let p = 1; p <= total; p++) {
        checkAbort(ctx);
        ctx.progress(`正在渲染 PDF 页面 ${p}/${total}…`);
        const page = await pdf.getPage(p);
        const baseVp = page.getViewport({ scale: 1 });
        const scale = Math.max(1.2, Math.min(2.4, 1500 / Math.max(1, baseVp.width)));
        const viewport = page.getViewport({ scale: scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const g = canvas.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: g, viewport: viewport }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        // 文本层提示（原生 PDF 有帮助；扫描件为空）
        let pageText = '';
        try {
          const tc = await page.getTextContent();
          pageText = (tc.items || []).map(it => (it && it.str) || '').join(' ').replace(/\s+/g, ' ').trim();
        } catch (e) { pageText = ''; }
        pages.push({ pageNo: p, dataUrl: dataUrl, text: pageText, widthCm: baseVp.width / 72 * 2.54 });
      }
      const batches = [];
      for (let i = 0; i < pages.length; i += PDF_BATCH_PAGES) {
        batches.push(pages.slice(i, i + PDF_BATCH_PAGES));
      }
      for (let bi = 0; bi < batches.length; bi++) {
        checkAbort(ctx);
        const group = batches[bi];
        const range = group.length > 1 ? `${group[0].pageNo}–${group[group.length - 1].pageNo}` : String(group[0].pageNo);
        ctx.progress(`正在调用 ${this.state.config.model} 识别 PDF 第 ${range} 页（第 ${bi + 1}/${batches.length} 批）…`);
        await this.runPdfGroup(group, ctx);
      }
    },

    async runPdfGroup(group, ctx) {
      try {
        await this.requestPdfGroup(group, ctx);
      } catch (err) {
        // 输出被截断或 JSON 不完整时，拆分页码重试（单页仍失败则抛出）
        if ((err && (err.code === 'PARSE' || err.code === 'TRUNCATED')) && group.length > 1) {
          checkAbort(ctx);
          const mid = Math.ceil(group.length / 2);
          await this.runPdfGroup(group.slice(0, mid), ctx);
          await this.runPdfGroup(group.slice(mid), ctx);
          return;
        }
        throw err;
      }
    },

    async requestPdfGroup(group, ctx) {
      const parts = [];
      const desc = group.map((p, i) => `第 ${i + 1} 张 = PDF 第 ${p.pageNo} 页`).join('；');
      parts.push({
        type: 'text',
        text: `请识别以下 ${group.length} 张试卷页面图片（${desc}）。\n本批图片序号从 1 开始；figures 中的 page 填本批图片序号，bbox 坐标相对该张图片（归一化 0～1，左上角为原点）。`,
      });
      group.forEach((pg, i) => {
        parts.push({ type: 'text', text: `【本批第 ${i + 1} 张图片 · PDF 第 ${pg.pageNo} 页】` });
        parts.push({ type: 'image_url', image_url: { url: pg.dataUrl } });
        if (pg.text && pg.text.length > 15) {
          parts.push({ type: 'text', text: `（该页文本层提取，仅供校对符号与公式，最终以图片为准：${pg.text.slice(0, 1200)}）` });
        }
      });
      const raw = await this.callVision(
        [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: parts }],
        ctx.signal
      );
      const parsed = this.parseJson(raw);
      await this.collectParsed(parsed, { kind: 'pdf', pages: group, images: [], cache: ctx.pageCache }, ctx);
    },

    /** ============ DOCX：提取文字与图片 + 分段识别 ============ */
    async recognizeDocx(file, ctx) {
      ctx.progress('正在提取 Word 文档文字与内嵌图片…');
      if (typeof JSZip === 'undefined') throw new Error('JSZip 未加载，无法读取 .docx 文件。');
      const buf = await file.arrayBuffer();
      let zip;
      try {
        zip = await JSZip.loadAsync(buf);
      } catch (e) {
        throw new Error('无法解压 .docx 文件（可能已损坏或实为 .doc 格式），请另存为 .docx 或导出 PDF 后重试。');
      }
      const docFile = zip.file('word/document.xml');
      if (!docFile) throw new Error('不是有效的 .docx 文件（缺少 word/document.xml）。');
      const xml = await docFile.async('string');
      let dom;
      try {
        dom = new DOMParser().parseFromString(xml, 'application/xml');
      } catch (e) {
        throw new Error('DOCX 文档 XML 解析失败。');
      }
      const rels = await readDocxRels(zip);
      const paras = extractDocxParas(dom);
      if (!paras.length) throw new Error('Word 文档中未提取到文字或图片，无法识别。');
      const chunks = buildDocxChunks(paras, DOCX_MAX_CHARS);
      const total = chunks.length;
      for (let i = 0; i < total; i++) {
        checkAbort(ctx);
        ctx.progress(`正在调用 ${this.state.config.model} 识别 Word 文档第 ${i + 1}/${total} 段…`);
        await this.runDocxParas(chunks[i], zip, rels, ctx, { index: i + 1, total: total, sub: 0 });
      }
    },

    async runDocxParas(paras, zip, rels, ctx, meta) {
      try {
        await this.requestDocxParas(paras, zip, rels, ctx, meta);
      } catch (err) {
        if ((err && (err.code === 'PARSE' || err.code === 'TRUNCATED')) && paras.length > 1) {
          checkAbort(ctx);
          const parts = splitDocxParas(paras);
          const nextSub = (meta.sub || 0) + 1;
          await this.runDocxParas(parts[0], zip, rels, ctx, Object.assign({}, meta, { sub: nextSub }));
          await this.runDocxParas(parts[1], zip, rels, ctx, Object.assign({}, meta, { sub: nextSub }));
          return;
        }
        throw err;
      }
    },

    async requestDocxParas(paras, zip, rels, ctx, meta) {
      const content = await buildDocxContent(paras, zip, rels, ctx);
      if (!content.text && !content.images.length) return;
      const label = meta.sub
        ? `第 ${meta.index} 段（拆分第 ${meta.sub} 部分）`
        : `第 ${meta.index} 段（共 ${meta.total} 段）`;
      const lines = [];
      lines.push(`以下是 Word 文档《${ctx.fallbackName}》的${label}。请只识别本段中出现的题目，不要重复其他部分。`);
      lines.push('【文档文字（公式已转为 $...$ 线性文本，可能有转换误差，请结合随附图片校正）】');
      lines.push(content.text || '（本段没有可提取文字）');
      if (content.images.length) {
        lines.push(`【本段内嵌图片】按出现顺序编号：${content.images.map(im => '图片' + im.localIndex).join('、')}。若题目需要其中某图，请在 figures 中写 {"image_index": 编号}。`);
      } else {
        lines.push('【本段无内嵌图片】');
      }
      const parts = [{ type: 'text', text: lines.join('\n') }];
      content.images.forEach(im => {
        parts.push({ type: 'text', text: `【图片${im.localIndex}】` });
        parts.push({ type: 'image_url', image_url: { url: im.dataUrl } });
      });
      const raw = await this.callVision(
        [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: parts }],
        ctx.signal
      );
      const parsed = this.parseJson(raw);
      await this.collectParsed(parsed, { kind: 'docx', pages: [], images: content.images, cache: ctx.pageCache }, ctx);
    },

    /** ============ 解析模型返回并组装题目 ============ */
    async collectParsed(parsed, subCtx, ctx) {
      let src = '';
      if (parsed && typeof parsed === 'object') {
        src = toText(parsed.source != null ? parsed.source : (parsed.paper != null ? parsed.paper : parsed.title));
      }
      if (src && !ctx.source) ctx.source = src;
      let rawList = null;
      if (parsed && typeof parsed === 'object') {
        rawList = parsed.questions || parsed['题目'] || parsed.items || parsed.data;
      }
      if (!Array.isArray(rawList)) rawList = [];
      for (let i = 0; i < rawList.length; i++) {
        checkAbort(ctx);
        const q = await this.buildQuestion(rawList[i], subCtx);
        if (!q) continue;
        const key = q._key;
        delete q._key;
        if (!key || ctx.seen.has(key)) continue;
        ctx.seen.add(key);
        q.source = src || ctx.source || ctx.fallbackName;
        ctx.questions.push(q);
      }
    },

    async buildQuestion(item, subCtx) {
      if (!item || typeof item !== 'object') return null;
      let stem = toText(item.stem != null ? item.stem : (item.question != null ? item.question : (item.content != null ? item.content : item['题干'])));
      if (!stem) return null;

      // 1. 题型
      const qtypeRaw = toText(item.type != null ? item.type : (item.question_type != null ? item.question_type : item['题型']));
      let qtype = PHYSICS_TYPES.includes(qtypeRaw) ? qtypeRaw : normalizeType(qtypeRaw || '计算题');
      if (!PHYSICS_TYPES.includes(qtype)) qtype = '计算题';

      // 2. 选项
      let rawOpts = item.options != null ? item.options : (item.choices != null ? item.choices : item['选项']);
      let options = [];
      if (Array.isArray(rawOpts)) {
        options = rawOpts.map(x => {
          if (typeof x === 'string') return x.trim();
          if (x && typeof x === 'object') return String(x.text != null ? x.text : (x.content != null ? x.content : '')).trim();
          return '';
        }).filter(Boolean);
      } else if (typeof rawOpts === 'string' && rawOpts.trim()) {
        options = rawOpts.split(/\n+/).map(s => s.trim()).filter(Boolean);
      }
      if (qtype === '单选题' || qtype === '多选题') {
        if (!options.length) {
          qtype = '计算题';
        } else {
          options = options.slice(0, 4).map((o, i) => {
            const body = String(o).replace(/^\s*[A-Da-d]\s*[.．、:：)）]\s*/, '').trim();
            return 'ABCD'[i] + '．' + body;
          });
        }
      } else {
        options = [];
      }

      // 3. 答案 / 解析 / 知识点
      const answer = toText(item.answer != null ? item.answer : (item['答案'] != null ? item['答案'] : item.ans));
      const analysis = toText(item.analysis != null ? item.analysis : (item.explanation != null ? item.explanation : (item.solution != null ? item.solution : item['解析'])));
      let topics = toList(item.topics != null ? item.topics : (item.knowledge != null ? item.knowledge : item['知识点']));
      if (!topics.length) {
        try {
          topics = matchTopics(stem + ' ' + options.join(' ') + ' ' + answer);
        } catch (e) { topics = []; }
      }
      topics = unique(topics.map(s => String(s).trim()).filter(Boolean)).slice(0, 4);

      // 4. 配图（PDF bbox 裁剪 / DOCX 内嵌图片引用）
      const images = [];
      const placeholders = [];
      let figs = item.figures != null ? item.figures : (item.fig != null ? item.fig : item['配图']);
      if (!Array.isArray(figs)) figs = figs ? [figs] : [];
      for (const f of figs) {
        if (images.length >= 4) break;
        let imgData = null;
        if (subCtx.kind === 'pdf' && f && typeof f === 'object') {
          const box = normalizeBox(f.bbox != null ? f.bbox : (f.box != null ? f.box : (f.rect != null ? f.rect : f.coords)));
          if (box) {
            let pageIdx = Number(f.page != null ? f.page : (f.page_index != null ? f.page_index : f.pageIndex));
            if (!isFinite(pageIdx) || pageIdx < 1) pageIdx = 1;
            pageIdx = Math.min(subCtx.pages.length, Math.max(1, Math.round(pageIdx)));
            const page = subCtx.pages[pageIdx - 1];
            if (page && page.dataUrl) {
              try {
                const imgEl = await loadImageCached(page.dataUrl, subCtx.cache);
                imgData = cropImage(imgEl, box, page.widthCm);
              } catch (e) { imgData = null; }
            }
          }
        } else if (subCtx.kind === 'docx' && f && typeof f === 'object') {
          let idx = Number(f.image_index != null ? f.image_index : (f.imageIndex != null ? f.imageIndex : (f.index != null ? f.index : f.image)));
          if (isFinite(idx)) {
            const im = (subCtx.images || []).find(x => x.localIndex === idx);
            if (im && im.dataUrl) {
              let w = 8;
              try {
                const imgEl = await loadImageCached(im.dataUrl, subCtx.cache);
                const nw = imgEl.naturalWidth || imgEl.width || 600;
                w = Math.min(16, Math.max(4, Math.round(nw / 96 * 2.54 * 10) / 10));
              } catch (e) { /* 用默认宽度 */ }
              imgData = { data: im.dataUrl, w: w };
            }
          }
        }
        if (imgData && imgData.data) {
          const id = 'IMG:' + images.length;
          images.push({ id: id, data: imgData.data, source: '大模型视觉识别', w: imgData.w || 8 });
          placeholders.push('[[' + id + ']]');
        }
      }

      // 清理模型输出的占位标记，并把裁剪出的图片附在题干末尾
      stem = stem.replace(/\[\[(?:IMG|FIG|图片)(?::\d+)?\]\]/gi, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      if (placeholders.length) stem += (stem ? '\n' : '') + placeholders.join('\n');
      if (!stem) return null;

      return {
        type: qtype,
        stem: stem,
        options: options,
        answer: answer,
        analysis: analysis,
        topics: topics,
        images: images,
        source: '',
        series: '',
        year: '',
        region: '',
        mistake: false,
        _key: stem.replace(/\s+/g, '').slice(0, 80) + '|' + qtype,
      };
    },

    /** ============ 模型调用 ============ */
    async callVision(messages, externalSignal, opts) {
      opts = opts || {};
      const cfg = this.state.config;
      const url = normalizeBaseUrl(cfg.baseUrl) + '/chat/completions';
      const timeoutMs = opts.timeout || REQUEST_TIMEOUT;
      const ctrl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        try { ctrl.abort(); } catch (e) { /* ignore */ }
      }, timeoutMs);
      const onExternalAbort = () => { try { ctrl.abort(); } catch (e) { /* ignore */ } };
      if (externalSignal) {
        if (externalSignal.aborted) {
          clearTimeout(timer);
          const e = new Error('已取消');
          e.name = 'AbortError';
          throw e;
        }
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
      let res, raw;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + cfg.apiKey,
          },
          body: JSON.stringify({
            model: cfg.model,
            messages: messages,
            temperature: opts.temperature != null ? opts.temperature : 0.1,
            max_tokens: opts.maxTokens || 8192,
            stream: false,
          }),
          signal: ctrl.signal,
        });
        raw = await res.text();
      } catch (err) {
        if (timedOut) {
          const e = new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒），请检查网络或稍后重试。`);
          e.code = 'TIMEOUT';
          throw e;
        }
        if (this.state.cancelled || (err && err.name === 'AbortError') || (externalSignal && externalSignal.aborted)) {
          const e = new Error('已取消');
          e.name = 'AbortError';
          throw e;
        }
        throw new Error('网络请求失败：' + ((err && err.message) || err) + '。请检查网络连接与接口地址；若服务商未开放浏览器跨域（CORS），或页面为 https 而接口为 http，请求会被拦截。');
      } finally {
        clearTimeout(timer);
        if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
      }

      if (!res.ok) {
        let detail = '';
        try {
          const j = JSON.parse(raw);
          detail = (j && j.error && (j.error.message || j.error.code)) || (j && j.message) || '';
        } catch (e) {
          detail = String(raw || '').slice(0, 200);
        }
        const hints = {
          400: '（请求参数有误，请检查模型名称与接口地址）',
          401: '（API Key 无效或已过期，请检查 Key 是否填写正确）',
          402: '（账户余额不足或未开通该模型）',
          403: '（无权限访问该模型，请确认已在服务商控制台开通视觉模型）',
          404: '（接口地址或模型名称有误，请检查 Base URL 与模型名/接入点 ID）',
          429: '（请求过于频繁或额度超限，请稍后重试）',
        };
        const hint = hints[res.status] || (res.status >= 500 ? '（服务商服务异常，请稍后重试）' : '');
        throw new Error(`接口返回 HTTP ${res.status}${hint}${detail ? '：' + detail : ''}`);
      }

      let data;
      try {
        data = JSON.parse(raw);
      } catch (e) {
        throw new Error('接口返回的内容不是 JSON：' + String(raw || '').slice(0, 120));
      }
      if (data && data.error) {
        const msg = (data.error && (data.error.message || data.error.code)) || JSON.stringify(data.error).slice(0, 200);
        throw new Error('接口返回错误：' + msg);
      }
      const choice = data && data.choices && data.choices[0];
      let content = choice && choice.message && choice.message.content;
      if (Array.isArray(content)) {
        content = content.map(x => (x && (x.text || x.content)) || '').join('');
      }
      if (!content || !String(content).trim()) {
        throw new Error('接口未返回有效内容（choices[0].message.content 为空），请检查模型名称或稍后重试。');
      }
      content = String(content);
      if (choice && choice.finish_reason === 'length') {
        // 若内容恰好完整可解析则放行，否则标记截断由上层拆分重试
        try {
          this.parseJson(content);
        } catch (e) {
          const err = new Error('模型输出达到长度上限被截断，正在尝试缩小范围重试…');
          err.code = 'TRUNCATED';
          throw err;
        }
      }
      return content;
    },

    parseJson(text) {
      let s = String(text == null ? '' : text).trim();
      if (!s) {
        const e = new Error('模型返回为空');
        e.code = 'PARSE';
        throw e;
      }
      s = s.replace(/^```(?:json|JSON)?\s*/m, '').replace(/```\s*$/m, '').trim();
      const tryParse = (t) => {
        try { return JSON.parse(t); } catch (e) { return undefined; }
      };
      let parsed = tryParse(s);
      if (parsed === undefined) {
        const start = s.indexOf('{');
        const end = s.lastIndexOf('}');
        if (start >= 0 && end > start) {
          const body = s.slice(start, end + 1);
          parsed = tryParse(body);
          if (parsed === undefined) parsed = tryParse(body.replace(/,\s*([}\]])/g, '$1'));
        }
      }
      if (parsed === undefined) {
        // 兼容顶层直接返回题目数组
        const s2 = s.indexOf('[');
        const e2 = s.lastIndexOf(']');
        if (s2 >= 0 && e2 > s2) {
          const arr = tryParse(s.slice(s2, e2 + 1));
          if (Array.isArray(arr)) parsed = { questions: arr };
        }
      }
      if (parsed === undefined) {
        const e = new Error('模型返回内容不是合法 JSON（可能夹带解释文字或输出被截断）');
        e.code = 'PARSE';
        throw e;
      }
      // 兼容顶层直接返回题目数组
      if (Array.isArray(parsed)) parsed = { questions: parsed };
      return parsed;
    },
  };

  /** ============ 工具函数 ============ */

  function normalizeBaseUrl(url) {
    let s = String(url == null ? '' : url).trim();
    if (!s) return '';
    s = s.replace(/\/+$/, '');
    s = s.replace(/\/chat\/completions$/i, '');
    return s;
  }

  function checkAbort(ctx) {
    if (ctx.signal && ctx.signal.aborted) {
      const e = new Error('已取消');
      e.name = 'AbortError';
      throw e;
    }
    if (Importer.state.cancelled) {
      const e = new Error('已取消');
      e.name = 'AbortError';
      throw e;
    }
  }

  function toText(v) {
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(toText).filter(Boolean).join('\n');
    if (typeof v === 'object') {
      if (typeof v.text === 'string') return v.text.trim();
      if (typeof v.content === 'string') return v.content.trim();
      return '';
    }
    return String(v).trim();
  }

  function toList(v) {
    if (v == null) return [];
    if (Array.isArray(v)) {
      return v.map(x => {
        if (typeof x === 'string') return x.trim();
        if (x && typeof x === 'object') return toText(x.text != null ? x.text : (x.name != null ? x.name : x.value));
        return String(x == null ? '' : x).trim();
      }).filter(Boolean);
    }
    const s = String(v).trim();
    if (!s) return [];
    return s.split(/[;；、,\n]+/).map(x => x.trim()).filter(Boolean);
  }

  function unique(list) {
    const out = [];
    (list || []).forEach(x => { if (x && !out.includes(x)) out.push(x); });
    return out;
  }

  function clamp01(n) {
    return Math.max(0, Math.min(1, n));
  }

  /** 归一化 bbox：兼容 [x0,y0,x1,y1] / {x,y,w,h} / 0~100 或 0~1000 坐标 */
  function normalizeBox(box) {
    if (!box) return null;
    if (Array.isArray(box) && box.length >= 4) {
      let nums = box.slice(0, 4).map(Number);
      if (!nums.every(isFinite)) return null;
      let [x0, y0, x1, y1] = nums;
      const mx = Math.max(Math.abs(x0), Math.abs(y0), Math.abs(x1), Math.abs(y1));
      if (mx > 1.5) {
        const div = mx <= 100 ? 100 : 1000;
        x0 /= div; y0 /= div; x1 /= div; y1 /= div;
      }
      if (x1 < x0) { const t = x0; x0 = x1; x1 = t; }
      if (y1 < y0) { const t = y0; y0 = y1; y1 = t; }
      x0 = clamp01(x0); y0 = clamp01(y0); x1 = clamp01(x1); y1 = clamp01(y1);
      if (x1 - x0 < 0.015 || y1 - y0 < 0.015) return null;
      return [x0, y0, x1, y1];
    }
    if (box && typeof box === 'object') {
      if (Array.isArray(box.bbox)) return normalizeBox(box.bbox);
      const x = Number(box.x != null ? box.x : (box.x_min != null ? box.x_min : box.xmin));
      const y = Number(box.y != null ? box.y : (box.y_min != null ? box.y_min : box.ymin));
      if (isFinite(x) && isFinite(y)) {
        const w = Number(box.w != null ? box.w : (box.width != null ? box.width : NaN));
        const h = Number(box.h != null ? box.h : (box.height != null ? box.height : NaN));
        const x2 = box.x_max != null ? Number(box.x_max) : (box.xmax != null ? Number(box.xmax) : x + w);
        const y2 = box.y_max != null ? Number(box.y_max) : (box.ymax != null ? Number(box.ymax) : y + h);
        if (isFinite(x2) && isFinite(y2)) return normalizeBox([x, y, x2, y2]);
      }
    }
    return null;
  }

  function loadImageCached(dataUrl, cache) {
    if (cache && cache.has(dataUrl)) return Promise.resolve(cache.get(dataUrl));
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (cache) cache.set(dataUrl, img);
        resolve(img);
      };
      img.onerror = () => reject(new Error('图片加载失败'));
      img.src = dataUrl;
    });
  }

  /** 在页图上按归一化 bbox 裁剪配图 */
  function cropImage(imgEl, box, pageWidthCm) {
    const W = imgEl.naturalWidth || imgEl.width;
    const H = imgEl.naturalHeight || imgEl.height;
    if (!W || !H) return null;
    const pad = 0.012;
    const sx = Math.max(0, Math.floor((box[0] - pad) * W));
    const sy = Math.max(0, Math.floor((box[1] - pad) * H));
    const ex = Math.min(W, Math.ceil((box[2] + pad) * W));
    const ey = Math.min(H, Math.ceil((box[3] + pad) * H));
    const sw = ex - sx;
    const sh = ey - sy;
    if (sw < 30 || sh < 30) return null;
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const g = canvas.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, sw, sh);
    g.drawImage(imgEl, sx, sy, sw, sh, 0, 0, sw, sh);
    return {
      data: canvas.toDataURL('image/jpeg', 0.9),
      w: Math.round(sw / W * (pageWidthCm || 21) * 10) / 10,
    };
  }

  /** ============ DOCX 解析工具 ============ */

  function localNameOf(el) {
    if (!el) return '';
    if (el.localName) return el.localName;
    const n = el.nodeName || '';
    const i = n.indexOf(':');
    return i >= 0 ? n.slice(i + 1) : n;
  }

  function collectMathText(el, out) {
    if (!el) return;
    const ln = localNameOf(el);
    if (ln === 't') {
      out.push(el.textContent || '');
      return;
    }
    for (let i = 0; i < el.childNodes.length; i++) collectMathText(el.childNodes[i], out);
  }

  function getEmbedId(el) {
    if (!el || !el.attributes) return '';
    for (let i = 0; i < el.attributes.length; i++) {
      const a = el.attributes[i];
      const name = (a.name || '').toLowerCase();
      const ln = (a.localName || name.split(':').pop() || '').toLowerCase();
      if (ln === 'embed' || ln === 'id') return a.value || '';
    }
    return '';
  }

  /** 递归收集段落内文字（含 m:t 公式）与图片 rId */
  function walkDocxPara(node, parts, rIds, isRoot) {
    if (!node) return;
    if (node.nodeType === 1) {
      const ln = localNameOf(node);
      if (!isRoot && ln === 'p') return; // 嵌套段落由外层遍历单独处理
      if (ln === 't') {
        parts.push(node.textContent || '');
        return;
      }
      if (ln === 'tab') { parts.push('  '); return; }
      if (ln === 'br' || ln === 'cr') { parts.push('\n'); return; }
      if (ln === 'delText' || ln === 'instrText') return;
      if (ln === 'oMath' || ln === 'oMathPara') {
        const mt = [];
        collectMathText(node, mt);
        const s = mt.join('').replace(/\s+/g, ' ').trim();
        if (s) parts.push(' $' + s + '$ ');
        return;
      }
      if (ln === 'blip') {
        const id = getEmbedId(node);
        if (id) rIds.push(id);
        return;
      }
      if (ln === 'imagedata') {
        const id = getEmbedId(node);
        if (id) rIds.push(id);
        return;
      }
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      walkDocxPara(node.childNodes[i], parts, rIds, false);
    }
  }

  function extractDocxParas(dom) {
    const paras = [];
    if (!dom) return paras;
    const all = dom.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) {
      const p = all[i];
      if (localNameOf(p) !== 'p') continue;
      const parts = [];
      const rIds = [];
      walkDocxPara(p, parts, rIds, true);
      const text = parts.join('').replace(/\u00a0/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();
      if (!text && !rIds.length) continue;
      paras.push({ text: text, rIds: rIds });
    }
    return paras;
  }

  async function readDocxRels(zip) {
    const map = {};
    const f = zip.file('word/_rels/document.xml.rels');
    if (!f) return map;
    let dom;
    try {
      dom = new DOMParser().parseFromString(await f.async('string'), 'application/xml');
    } catch (e) {
      return map;
    }
    const all = dom.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (localNameOf(el) !== 'Relationship') continue;
      const id = el.getAttribute('Id') || el.getAttribute('id');
      const target = el.getAttribute('Target') || el.getAttribute('target');
      if (!id || !target) continue;
      const type = el.getAttribute('Type') || '';
      if (type && type.indexOf('/image') < 0) continue;
      map[id] = target;
    }
    return map;
  }

  async function resolveDocxImage(zip, rels, rId) {
    const cache = Importer.state.docxCache || (Importer.state.docxCache = {});
    if (Object.prototype.hasOwnProperty.call(cache, rId)) return cache[rId];
    let dataUrl = null;
    try {
      const target = rels[rId];
      if (target && !/^https?:/i.test(target)) {
        let t = String(target).replace(/\\/g, '/').replace(/^\/+/, '');
        const rawPath = t.startsWith('word/') ? t : 'word/' + t;
        const segs = [];
        rawPath.split('/').forEach(s => {
          if (!s || s === '.') return;
          if (s === '..') { if (segs.length) segs.pop(); return; }
          segs.push(s);
        });
        const path = segs.join('/');
        const ext = (path.split('.').pop() || '').toLowerCase();
        const mimes = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' };
        if (Object.prototype.hasOwnProperty.call(mimes, ext)) {
          let f = zip.file(path);
          if (!f) {
            const lower = path.toLowerCase();
            const names = Object.keys(zip.files || {});
            const hit = names.find(n => n.toLowerCase() === lower);
            if (hit) f = zip.file(hit);
          }
          if (f) {
            const b64 = await f.async('base64');
            dataUrl = 'data:' + mimes[ext] + ';base64,' + b64;
          }
        }
      }
    } catch (e) {
      dataUrl = null;
    }
    cache[rId] = dataUrl;
    return dataUrl;
  }

  function isQuestionStart(text) {
    return /^\s*(?:\d{1,3}\s*[\.、．\)]|第\s*\d{1,3}\s*题)/.test(text || '');
  }

  /** 把 DOCX 段落按长度切分为多个识别段，优先在题目起点处断开 */
  function buildDocxChunks(paras, maxChars) {
    const chunks = [];
    let cur = [];
    let len = 0;
    for (let i = 0; i < paras.length; i++) {
      const p = paras[i];
      const plen = (p.text || '').length + 1;
      if (cur.length && len + plen > maxChars) {
        let cut = cur.length;
        for (let j = cur.length - 1; j >= 1; j--) {
          if (isQuestionStart(cur[j].text)) { cut = j; break; }
        }
        if (cut < cur.length) {
          chunks.push(cur.slice(0, cut));
          cur = cur.slice(cut);
          len = cur.reduce((s, x) => s + (x.text || '').length + 1, 0);
        } else {
          chunks.push(cur);
          cur = [];
          len = 0;
        }
      }
      cur.push(p);
      len += plen;
    }
    if (cur.length) chunks.push(cur);
    return chunks;
  }

  function splitDocxParas(paras) {
    const mid = Math.ceil(paras.length / 2);
    let cut = mid;
    for (let i = mid; i < paras.length; i++) {
      if (isQuestionStart(paras[i].text)) { cut = i; break; }
    }
    if (cut <= 0 || cut >= paras.length) cut = mid;
    return [paras.slice(0, cut), paras.slice(cut)];
  }

  async function buildDocxContent(paras, zip, rels, ctx) {
    const text = paras.map(p => p.text).filter(t => t && t.trim()).join('\n');
    const rIds = [];
    paras.forEach(p => {
      (p.rIds || []).forEach(id => { if (!rIds.includes(id)) rIds.push(id); });
    });
    const images = [];
    for (let i = 0; i < rIds.length; i++) {
      if (images.length >= DOCX_MAX_IMAGES) break;
      const dataUrl = await resolveDocxImage(zip, rels, rIds[i]);
      if (dataUrl) images.push({ localIndex: images.length + 1, rId: rIds[i], dataUrl: dataUrl });
    }
    return { text: text, images: images };
  }

  window.Importer = Importer;
})();
