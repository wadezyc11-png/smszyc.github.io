/**
 * 改编题（变式改编）模块
 * 依据《高中物理试题变式改编的逻辑与操作流程》：
 *  - 六大变式维度：条件变式 / 情境变式 / 过程变式 / 模型变式 / 设问变式 / 表征变式
 *  - 六种改编策略：单变量改变 / 多变量组合 / 条件增加 / 条件删减 / 正向与逆向转换 / 临界条件转换
 *  - 七步流程：原题识别与解析 → 核心考查点确定 → 可变因素提取 → 变式方向选择 → 变式题生成 → 独立求解验证 → 关联分析与训练编排
 *  - 四层训练梯度：基础巩固型 / 方法迁移型 / 综合应用型 / 思维拓展型
 *
 * 改编方式：调用 OpenAI 兼容的 /chat/completions 接口（DeepSeek、通义千问、智谱 GLM、Kimi、豆包、OpenAI、SiliconFlow 等），
 * 将《高中物理试题变式改编的逻辑与操作流程》的完整规则（六维度 / 六策略 / 七步流程 / 四层次 / 质量控制 / 输出格式）
 * 作为系统指令交给大模型自行理解并生成变式题组。
 */
(function () {
  'use strict';

  /** 大模型配置保存在本机 localStorage（Key 仅存于当前浏览器，不上传任何服务器） */
  const STORAGE_KEY = 'physics_adapt_llm_v1';

  const DEFAULT_CONFIG = {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: '',
    temperature: 0.6,
  };

  /** 主流大模型服务商（OpenAI 兼容 /chat/completions 接口）预设 */
  const LLM_PRESETS = {
    deepseek: {
      label: 'DeepSeek 深度求索',
      baseUrl: 'https://api.deepseek.com/v1',
      models: ['deepseek-chat', 'deepseek-reasoner'],
    },
    qwen: {
      label: '通义千问（阿里云百炼）',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen-long'],
    },
    zhipu: {
      label: '智谱 GLM',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      models: ['glm-4-plus', 'glm-4-air', 'glm-4-flash'],
    },
    moonshot: {
      label: 'Kimi 月之暗面',
      baseUrl: 'https://api.moonshot.cn/v1',
      models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'kimi-k2-0905-preview'],
    },
    doubao: {
      label: '豆包（火山方舟）',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      models: ['doubao-1-5-pro-32k-250115', 'doubao-1-5-lite-32k-250115'],
    },
    siliconflow: {
      label: '硅基流动 SiliconFlow',
      baseUrl: 'https://api.siliconflow.cn/v1',
      models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
    },
    openai: {
      label: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    },
    custom: {
      label: '自定义（OpenAI 兼容接口）',
      baseUrl: '',
      models: [],
    },
  };

  /** 发送给大模型的系统指令：完整承载《高中物理试题变式改编的逻辑与操作流程》的方法论与输出约束 */
  const SYSTEM_PROMPT = [
    '你是有 20 年高考物理命题与教研经验的命题专家、变式训练设计专家。你的任务是对给定的高中物理原题进行变式改编，必须严格遵循《高中物理试题变式改编的逻辑与操作流程》的方法论。',
    '',
    '【指导思想】以原题为基础，以核心知识为主线，以定向变化为手段，以物理逻辑为约束，以能力发展为目标。改编不是更换数字或背景的“伪改编”，而是有明确训练意图、物理逻辑自洽的再创造。',
    '',
    '【七步流程（必须完整执行，并在输出中完整体现）】',
    '① 原题识别与解析：识别研究对象、已知条件、问题目标、物理过程、核心物理模型、核心规律与隐含条件、解题关键。',
    '② 核心考查点确定：明确原题的核心知识、核心方法、核心能力与关键条件。',
    '③ 可变因素提取：列出可独立改变的条件（大小、方向、数量、情境）与关联改变的条件（会引起过程变化、模型转换或临界问题）。',
    '④ 变式方向选择：从六大维度中选择最契合的一至多个方向，并说明选择依据。',
    '⑤ 变式题生成：每道变式必须明确“改变了什么、保留了什么”，物理逻辑严密，情境真实合理，不得只换数字或背景，不得机械套用原题答案。',
    '⑥ 独立求解验证：对每道变式独立求解并验证——情境合理、条件充分、隐含条件明确、规律适用条件满足、计算正确、答案唯一、无多解/无解/遗漏讨论、难度符合目标层次；不满足则调整后再输出。',
    '⑦ 关联分析与训练编排：说明与原题在条件、模型、过程、规律、方法上的关联，训练目标及建议层次。',
    '',
    '【六大变式维度】',
    '- 条件变式：改变已知条件的大小、方向、数量或增减条件，包括临界条件转换；',
    '- 情境变式：更换生活、科技、实验情境或研究对象背景，保留物理模型与核心规律；',
    '- 过程变式：改变物理过程（增减阶段、改变顺序、由单向变往复、由单一过程变多过程）；',
    '- 模型变式：转换模型结构（如板块→传送带、轻绳→轻杆、单杆→双杆、水平面→斜面或圆形轨道）；',
    '- 设问变式：改变设问角度与目标（如由求速度改求时间、位移、能量或条件范围；由正向求解改为逆向推理）；',
    '- 表征变式：更换表征方式（文字↔图像↔函数↔表格/实验数据↔示意图，如用 v-t 图替代文字描述）。',
    '',
    '【六种改编策略】单变量改变、多变量组合、条件增加、条件删减、正向与逆向转换、临界条件转换。',
    '',
    '【四层训练梯度】基础巩固型（巩固核心概念与基本规律）、方法迁移型（迁移典型方法到新情境）、综合应用型（多知识点多过程综合）、思维拓展型（模型转换、开放推理与创新应用）。多道变式应按由易到难的梯度编排。',
    '',
    '【质量控制（每道变式必须全部满足）】物理合理性、条件充分性（无多余矛盾条件、无缺条件）、答案正确性、逻辑严密性、结构完整性（情境—条件—过程—设问完整）、难度适切性、各变式相互独立（不重复考同一变化点）。',
    '',
    '【输出格式要求（极其重要）】',
    '1. 只输出一个合法的 JSON 对象，不要输出任何解释性文字，不要使用 Markdown 代码围栏（不要出现 ```json）。JSON 尽量紧凑（不要缩进和多余换行），所有字符串、数组、对象必须完整闭合，不得中途截断。',
    '2. 字符串内的数学公式统一使用 $...$ 作为定界符（单个公式一对 $，不要使用 \\( \\) 或 \\[ \\]）。JSON 字符串中的 LaTeX 命令反斜杠必须按 JSON 规则写为双反斜杠（例如文本中的 \\frac 在 JSON 里写成 \\\\frac，\\mathrm 写成 \\\\mathrm，\\times 写成 \\\\times），不得只写单个反斜杠。',
    '3. 题干中不要出现“改编题”“变式题”等字样，应像正式试题一样自然表述。',
    '4. 题型 question_type 只能是「单选题」「多选题」「实验题」「计算题」之一。单选题、多选题必须给出 options 数组且恰好 4 个选项，每个选项以「A．」「B．」「C．」「D．」开头（全角句点），并给出唯一或明确的答案字母；实验题、计算题 options 置为空数组 []。',
    '5. 图片不可改编：原题配图（[[IMG:n]]）必须保持原样，不得修改、重绘、替换或自行新增图片，改编只针对文字部分（题干、条件、选项、设问、情境、数据等）。仅当该图片在新情境中物理意义同样成立时才可在 stem 中原文沿用（编号必须来自原题）；若原图不适用，则不得使用任何 [[IMG:n]] 占位符，改为用文字完整描述所需信息。',
    '6. 每道变式的 answer 必须给出最终结论（选择题给字母，计算题给关键结果或表达式），analysis 必须给出完整、分步、可核验的解析；解析要精炼扼要（保留关键方程、代入与结论即可），避免冗长铺陈导致整体输出超出长度上限被截断。',
    '7. JSON 结构必须严格如下：',
    '{',
    '  "original_analysis": {',
    '    "core_knowledge": "原题核心知识点（1-2 句）",',
    '    "core_model": "原题核心物理模型",',
    '    "core_laws": ["核心规律或公式（可含 $...$）"],',
    '    "key_conditions": ["关键条件与隐含条件"],',
    '    "key_method": "主要解题方法"',
    '  },',
    '  "direction_analysis": {',
    '    "variable_factors": ["原题中的可变因素"],',
    '    "dimensions": ["从六大维度中选出的推荐维度"],',
    '    "strategies": ["从六种策略中选出的推荐策略"],',
    '    "reason": "为什么选择这些方向（选择依据）",',
    '    "training_goal": "本组变式的整体训练目标"',
    '  },',
    '  "variants": [',
    '    {',
    '      "number": 1,',
    '      "type": "六大维度之一",',
    '      "strategy": "六种策略之一",',
    '      "level": "基础巩固型|方法迁移型|综合应用型|思维拓展型",',
    '      "question_type": "单选题|多选题|实验题|计算题",',
    '      "stem": "改编后的完整题干",',
    '      "options": ["A．...", "B．...", "C．...", "D．..."],',
    '      "answer": "参考答案",',
    '      "analysis": "详细解析",',
    '      "changed_vs_original": "与原题主要区别（改变了什么、保留了什么）",',
    '      "training_goal": "本题训练目标",',
    '      "quality_check": "质量自检结论（合理性/条件充分性/答案正确性/逻辑严密性/难度）"',
    '    }',
    '  ],',
    '  "quality_summary": "整组变式的质量检查总结",',
    '  "training_summary": "整组变式的训练价值与使用建议（建议使用顺序与层次）"',
    '}',
  ].join('\n');

  const Adapt = {
    /** 弹窗与生成状态（可序列化的界面状态，不含 DOM） */
    state: {
      active: false,
      q: null,
      opts: { dimensions: [], strategy: '自动选择', level: '自动选择', count: 2, extra: '' },
      config: Object.assign({}, DEFAULT_CONFIG),
      result: null,
      rawText: '',
      saved: new Set(),
      loading: false,
      error: '',
      errorCode: '',
      notice: '',
      modelLabel: '',
      lastMessages: null,
      _abort: null,
      _cancelled: false,
    },

    /** ============ 初始化与配置 ============ */
    init() {
      const overlay = document.getElementById('adaptOverlay');
      if (!overlay) {
        // 容错：页面未放置弹窗容器时自动创建
        const div = document.createElement('div');
        div.className = 'overlay';
        div.id = 'adaptOverlay';
        div.innerHTML = '<div class="modal adapt-modal" id="adaptModal"></div>';
        document.body.appendChild(div);
      }
      const ov = document.getElementById('adaptOverlay');
      const modal = document.getElementById('adaptModal');
      this.loadConfig();

      ov.addEventListener('click', (e) => {
        if (e.target === ov) this.close();
      });
      modal.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-adapt-action]');
        if (btn) this.handleAction(btn.dataset.adaptAction, btn);
      });
      const onField = (e) => this.onFieldChange(e);
      modal.addEventListener('change', onField);
      modal.addEventListener('input', onField);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.state.active) this.close();
      });
    },

    loadConfig() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const cfg = JSON.parse(raw);
          if (cfg && typeof cfg === 'object') {
            this.state.config = Object.assign({}, DEFAULT_CONFIG, {
              provider: LLM_PRESETS[cfg.provider] ? cfg.provider : DEFAULT_CONFIG.provider,
              baseUrl: typeof cfg.baseUrl === 'string' && cfg.baseUrl.trim() ? cfg.baseUrl.trim() : DEFAULT_CONFIG.baseUrl,
              model: typeof cfg.model === 'string' && cfg.model.trim() ? cfg.model.trim() : DEFAULT_CONFIG.model,
              apiKey: typeof cfg.apiKey === 'string' ? cfg.apiKey : '',
              temperature: Number.isFinite(Number(cfg.temperature)) ? Math.max(0, Math.min(2, Number(cfg.temperature))) : DEFAULT_CONFIG.temperature,
            });
          }
        }
      } catch (e) {
        /* 忽略损坏的本地配置 */
      }
    },

    saveConfig() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state.config));
      } catch (e) {
        /* 存储不可用时仅保留内存配置 */
      }
    },

    /** ============ 打开 / 关闭弹窗 ============ */
    open(id) {
      if (typeof App === 'undefined') return;
      const q = App.getAll().find(x => x.id === id);
      if (!q) return;
      const st = this.state;
      if (st._abort) {
        try { st._abort.abort(); } catch (e) { /* ignore */ }
      }
      st.active = true;
      st.q = q;
      st.loading = false;
      st.error = '';
      st.errorCode = '';
      st.notice = '';
      st.rawText = '';
      st.result = null;
      st.modelLabel = '';
      st.lastMessages = null;
      st._abort = null;
      st._cancelled = false;
      st.saved = new Set();
      st.opts = {
        dimensions: [],
        strategy: '自动选择',
        level: '自动选择',
        count: 2,
        extra: '',
      };
      const overlay = document.getElementById('adaptOverlay');
      if (overlay) overlay.style.display = 'flex';
      this.render();
      const modal = document.getElementById('adaptModal');
      if (modal) modal.scrollTop = 0;
    },

    close() {
      const st = this.state;
      if (st._abort) {
        st._cancelled = true;
        try { st._abort.abort(); } catch (e) { /* ignore */ }
      }
      st.active = false;
      st.loading = false;
      st.q = null;
      st.result = null;
      st.rawText = '';
      st.error = '';
      const overlay = document.getElementById('adaptOverlay');
      if (overlay) overlay.style.display = 'none';
    },

    /** ============ 渲染 ============ */
    render() {
      const modal = document.getElementById('adaptModal');
      const st = this.state;
      if (!modal) return;
      if (!st.q) {
        modal.innerHTML = '';
        return;
      }
      modal.innerHTML = this.modalHtml(st.q);
      if (typeof App !== 'undefined' && App.renderMath) App.renderMath(modal);
      this.updateApiMsg();
    },

    /** 题目头部标签（题型 + 卷系/年份/地区/易错/改编） */
    tagsHtml(q) {
      const tags = [];
      if (q.type) tags.push(`<span class="q-type ${escapeAttr(q.type)}">${escapeHtml(q.type)}</span>`);
      if (q.series) tags.push(`<span class="tag series">${escapeHtml(q.series)}</span>`);
      if (q.year) tags.push(`<span class="tag year">${escapeHtml(q.year)} 年</span>`);
      if (q.region) tags.push(`<span class="tag region">${escapeHtml(q.region)}</span>`);
      if (q.mistake) tags.push('<span class="tag mistake">易错题</span>');
      if (q.adapted) tags.push('<span class="tag adapted">改编题</span>');
      return tags.join('');
    },

    modalHtml(q) {
      const st = this.state;
      return `<div class="modal-head adapt-head">
          <div>
            <h3>试题变式改编</h3>
            <p class="adapt-sub">依据《高中物理试题变式改编的逻辑与操作流程》：六大变式维度 · 六种改编策略 · 七步流程 · 四层训练梯度</p>
          </div>
          <button type="button" class="modal-close" data-adapt-action="close" title="关闭">&times;</button>
        </div>
        <p class="adapt-img-note"><b>说明：</b>改编题不改编图片——题目原有配图（示意图、图像、实验图等）保持原样，不能修改或重绘，只改编文字部分（题干、条件、选项、设问、情境、数据等）；变式题如需用图，直接沿用原图，原图不适用时改用文字描述。</p>
        <div class="adapt-original">
          <div class="adapt-original-head">
            <span class="adapt-original-title">原题</span>
            ${this.tagsHtml(q)}
            <span class="q-id">#${escapeHtml(String(q.id || '').replace('#', ''))}</span>
          </div>
          <div class="adapt-original-stem">${App.renderRich(q.stem || '', q.images)}</div>
          ${q.options && q.options.length ? `<div class="q-options">${q.options.map(o => `<div class="q-opt">${App.renderRich(o, q.images)}</div>`).join('')}</div>` : ''}
          ${(q.topics || []).length ? `<div class="q-topics">${q.topics.map(t => `<span class="topic-tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          <details class="adapt-orig-ans">
            <summary>查看原题答案与解析</summary>
            <div class="adapt-orig-ans-body">
              <div><b>答案：</b>${App.renderRich(q.answer || '（暂无答案）', q.images)}</div>
              <div><b>解析：</b>${App.renderRich(q.analysis || '（暂无解析）', q.images)}</div>
            </div>
          </details>
        </div>
        ${this.formHtml()}
        ${this.resultHtml(q)}`;
    },

    formHtml() {
      const st = this.state;
      const o = st.opts;
      const cfg = st.config;
      const preset = LLM_PRESETS[cfg.provider] || LLM_PRESETS.custom;
      const providerOpts = Object.keys(LLM_PRESETS).map(key =>
        `<option value="${escapeAttr(key)}"${cfg.provider === key ? ' selected' : ''}>${escapeHtml(LLM_PRESETS[key].label)}</option>`
      ).join('');
      const modelOpts = (preset.models || []).map(m => `<option value="${escapeAttr(m)}"></option>`).join('');
      const dimChips = VARIANT_DIMENSIONS.map(d =>
        `<label class="adapt-chip${o.dimensions.includes(d) ? ' on' : ''}">
          <input type="checkbox" name="adaptDim" value="${escapeAttr(d)}"${o.dimensions.includes(d) ? ' checked' : ''}>
          <span>${escapeHtml(d)}</span>
        </label>`
      ).join('');
      const btnText = st.loading ? '生成中…' : '用大模型生成改编题';
      const disabled = st.loading ? ' disabled' : '';
      return `<div class="adapt-form">
        <div class="adapt-section-title">改编设置</div>
        <p class="adapt-hint">将把原题、改编要求与《高中物理试题变式改编的逻辑与操作流程》的完整改编规则（<b>六大维度 · 六种策略 · 七步流程 · 四层训练梯度 · 质量控制与 JSON 输出格式</b>）发送给所选大模型，由模型自行理解规则后生成完整变式题组（含答案与解析）；API Key 仅保存在本机浏览器。</p>

        <div class="adapt-field">
          <span class="adapt-field-label">变式维度（可多选，不选则自动匹配）</span>
          <div class="adapt-chips" id="adaptDims">${dimChips}</div>
        </div>

        <div class="adapt-grid3">
          <label class="adapt-field"><span class="adapt-field-label">改编策略</span>
            <select id="adaptStrategy" class="mode-select">${['自动选择'].concat(VARIANT_STRATEGIES).map(s => `<option value="${escapeAttr(s)}"${o.strategy === s ? ' selected' : ''}>${escapeHtml(s)}</option>`).join('')}</select>
          </label>
          <label class="adapt-field"><span class="adapt-field-label">训练层次</span>
            <select id="adaptLevel" class="mode-select">${['自动选择'].concat(VARIANT_LEVELS).map(s => `<option value="${escapeAttr(s)}"${o.level === s ? ' selected' : ''}>${escapeHtml(s)}</option>`).join('')}</select>
          </label>
          <label class="adapt-field"><span class="adapt-field-label">变式题数量</span>
            <select id="adaptCount" class="mode-select">${[1, 2, 3, 4].map(n => `<option value="${n}"${Number(o.count) === n ? ' selected' : ''}>${n} 道</option>`).join('')}</select>
          </label>
        </div>

        <label class="adapt-field">
          <span class="adapt-field-label">附加要求（可选）</span>
          <textarea id="adaptExtra" rows="2" placeholder="如：侧重临界条件讨论；情境贴近生活或科技前沿；难度略高于原题；选择题设为多选题">${escapeHtml(o.extra || '')}</textarea>
        </label>

        <div class="adapt-api" id="adaptApiBox">
          <div class="adapt-api-head">
            <span>大模型接口设置</span>
            <span class="adapt-api-msg" id="adaptApiMsg"></span>
          </div>
          <div class="adapt-api-grid">
            <label class="adapt-field"><span class="adapt-field-label">服务商</span>
              <select id="adaptProvider" class="mode-select">${providerOpts}</select>
            </label>
            <label class="adapt-field"><span class="adapt-field-label">模型</span>
              <input type="text" id="adaptModel" list="adaptModelList" value="${escapeAttr(cfg.model || '')}" placeholder="如 deepseek-chat" autocomplete="off">
              <datalist id="adaptModelList">${modelOpts}</datalist>
            </label>
            <label class="adapt-field adapt-span2"><span class="adapt-field-label">接口地址（Base URL，OpenAI 兼容）</span>
              <input type="text" id="adaptBaseUrl" value="${escapeAttr(cfg.baseUrl || '')}" placeholder="https://api.deepseek.com/v1" autocomplete="off">
            </label>
            <label class="adapt-field adapt-span2"><span class="adapt-field-label">API Key</span>
              <div class="adapt-key-row">
                <input type="password" id="adaptApiKey" value="${escapeAttr(cfg.apiKey || '')}" placeholder="粘贴你的 API Key（仅保存在本机浏览器）" autocomplete="off">
                <button type="button" class="btn sm" data-adapt-action="clear-key">清除 Key</button>
              </div>
            </label>
            <label class="adapt-field adapt-temp-field"><span class="adapt-field-label">Temperature（${Number(cfg.temperature).toFixed(1)}）</span>
              <input type="range" id="adaptTemperature" min="0" max="1.5" step="0.1" value="${escapeAttr(String(cfg.temperature))}">
            </label>
            <div class="adapt-api-note adapt-span2">已内置 DeepSeek / 通义千问 / 智谱 GLM / Kimi / 豆包 / SiliconFlow / OpenAI 等 OpenAI 兼容接口，也可选「自定义」填写任意兼容地址。请求由你的浏览器直接发往所选服务商；若服务商未开放浏览器跨域（CORS）或页面为 https 而接口为 http，可能请求失败，此时可改用「复制改编指令」到对应大模型网页端使用。</div>
          </div>
        </div>

        <div class="adapt-actions">
          <button type="button" class="btn primary" id="btnAdaptGenerate" data-adapt-action="generate"${disabled}>${btnText}</button>
          <button type="button" class="btn" data-adapt-action="copy-prompt"${st.loading ? ' disabled' : ''}>复制改编指令（去任意大模型）</button>
          ${st.loading ? '<button type="button" class="btn danger" data-adapt-action="cancel">取消</button>' : ''}
          <span class="adapt-actions-tip">生成后逐题核对，确认无误再加入题库</span>
        </div>
      </div>`;
    },

    /** 键值信息块 */
    kvBlock(items, extraClass) {
      const rows = (items || []).filter(it => it && it[1] != null && !(Array.isArray(it[1]) && !it[1].length) && String(it[1]).trim() !== '');
      if (!rows.length) return '';
      const html = rows.map(([k, v]) => {
        let val;
        if (Array.isArray(v)) {
          val = `<ul class="adapt-list">${v.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`;
        } else {
          val = escapeHtml(v);
        }
        return `<div class="adapt-kv-item"><div class="adapt-kv-key">${escapeHtml(k)}</div><div class="adapt-kv-val">${val}</div></div>`;
      }).join('');
      return `<div class="adapt-kv-grid${extraClass ? ' ' + extraClass : ''}">${html}</div>`;
    },

    pills(list, cls) {
      return (list || []).map(t => `<span class="adapt-pill${cls ? ' ' + cls : ''}">${escapeHtml(t)}</span>`).join('');
    },

    resultHtml(q) {
      const st = this.state;
      let html = '';
      if (st.loading) {
        return `<div class="adapt-loading">
          <div class="adapt-spinner"></div>
          <div>
            <strong>正在生成变式题组…</strong>
            <p>正在调用 ${escapeHtml(st.modelLabel || st.config.model || '大模型')}，按「原题解析 → 方向选择 → 生成变式 → 独立验证 → 质量检查」流程生成，通常需要 20–90 秒。</p>
          </div>
        </div>`;
      }
      if (st.error) {
        html += `        <div class="adapt-error">
          <div class="adapt-error-title">生成失败</div>
          <div class="adapt-error-msg">${escapeHtml(st.error)}</div>
        </div>`;
      }
      if (st.rawText) {
        html += `<details class="adapt-raw"><summary>查看大模型原始返回（用于排查解析问题）</summary><pre>${escapeHtml(st.rawText)}</pre></details>`;
      }
      const res = st.result;
      if (!res) {
        if (!st.error) {
          html += `<div class="adapt-flow"><strong>改编流程</strong>原题识别与解析 → 核心考查点确定 → 可变因素提取 → 变式方向选择 → 变式题生成 → 独立求解验证 → 关联分析与训练编排</div>`;
        }
        return html;
      }

      const variants = res.variants || [];
      const total = variants.length;
      const savedCount = st.saved ? st.saved.size : 0;
      const headActions = [];
      if (total) {
        headActions.push(`<button type="button" class="btn sm" data-adapt-action="save-all"${savedCount >= total ? ' disabled' : ''}>${savedCount >= total ? '已全部加入改编题库 ✓' : (savedCount ? `全部加入改编题库（余 ${total - savedCount} 道）` : '全部加入改编题库')}</button>`);
      }
      headActions.push('<button type="button" class="btn sm" data-adapt-action="copy-result">复制结果</button>');

      html += `<div class="adapt-result">
        <div class="adapt-result-head">
          <div class="adapt-result-title">
            <strong>变式题组</strong>
            <span class="adapt-model-tag">${escapeHtml(res.model || st.modelLabel || '大模型')}</span>
          </div>
          <div class="adapt-result-actions">${headActions.join('')}</div>
        </div>
        <div class="adapt-saved-msg" id="adaptSavedMsg"></div>
        ${st.notice ? `<div class="adapt-notice">${escapeHtml(st.notice)}</div>` : ''}`;

      // 一、原题分析
      const oa = res.original_analysis || {};
      html += `<div class="adapt-section-title">一、原题分析</div>
        ${this.kvBlock([
          ['核心知识点', oa.core_knowledge],
          ['核心物理模型', oa.core_model],
          ['核心规律', oa.core_laws],
          ['关键条件与隐含条件', oa.key_conditions],
          ['主要解题方法', oa.key_method],
        ])}`;

      // 二、变式方向分析
      const da = res.direction_analysis || {};
      let dirHtml = '';
      if (da.variable_factors && da.variable_factors.length) {
        dirHtml += `<div class="adapt-kv-item"><div class="adapt-kv-key">可变因素</div><div class="adapt-kv-val"><div class="adapt-pill-row">${this.pills(da.variable_factors)}</div></div></div>`;
      }
      if (da.dimensions && da.dimensions.length) {
        dirHtml += `<div class="adapt-kv-item"><div class="adapt-kv-key">推荐变式维度</div><div class="adapt-kv-val"><div class="adapt-pill-row">${this.pills(da.dimensions, 'dim')}</div></div></div>`;
      }
      if (da.strategies && da.strategies.length) {
        dirHtml += `<div class="adapt-kv-item"><div class="adapt-kv-key">推荐改编策略</div><div class="adapt-kv-val"><div class="adapt-pill-row">${this.pills(da.strategies, 'strategy')}</div></div></div>`;
      }
      if (da.reason) {
        dirHtml += `<div class="adapt-kv-item full"><div class="adapt-kv-key">选择依据</div><div class="adapt-kv-val">${escapeHtml(da.reason)}</div></div>`;
      }
      if (da.training_goal) {
        dirHtml += `<div class="adapt-kv-item full"><div class="adapt-kv-key">训练目标</div><div class="adapt-kv-val">${escapeHtml(da.training_goal)}</div></div>`;
      }
      html += `<div class="adapt-section-title">二、变式方向分析</div>
        <div class="adapt-kv-grid">${dirHtml}</div>`;

      // 三、变式题组
      html += `<div class="adapt-section-title">三、变式题组（共 ${total} 题）</div>`;
      html += variants.map((v, i) => this.variantHtml(v, i, q)).join('');

      // 四、质量检查与训练价值
      const qaItems = [];
      if (res.quality_summary) qaItems.push(['质量检查', res.quality_summary]);
      if (res.training_summary) qaItems.push(['训练价值与使用建议', res.training_summary]);
      html += `<div class="adapt-section-title">四、质量检查与训练价值</div>
        ${this.kvBlock(qaItems)}`;
      html += `</div>`;
      return html;
    },

    /** 大模型返回的单道变式题卡片 */
    variantHtml(v, idx) {
      const st = this.state;
      const q = st.q;
      const saved = st.saved && st.saved.has(idx);
      const qtype = v.question_type || (q && q.type) || '计算题';
      const optionsHtml = (v.options && v.options.length)
        ? `<div class="q-options">${v.options.map(o => `<div class="q-opt">${App.renderRich(o, q.images)}</div>`).join('')}</div>`
        : '';
      const metaItems = [];
      if (v.changed_vs_original) metaItems.push(['与原题主要区别', v.changed_vs_original]);
      if (v.training_goal) metaItems.push(['训练目标', v.training_goal]);
      if (v.quality_check) metaItems.push(['质量检查', v.quality_check]);
      const metaHtml = metaItems.length
        ? `<div class="adapt-kv-grid variant-meta">${metaItems.map(([k, val]) => `<div class="adapt-kv-item"><div class="adapt-kv-key">${escapeHtml(k)}</div><div class="adapt-kv-val">${escapeHtml(val)}</div></div>`).join('')}</div>`
        : '';
      return `<div class="variant-card" data-variant-idx="${idx}">
        <div class="variant-head">
          <span class="variant-title">变式 ${escapeHtml(String(v.number || idx + 1))}</span>
          <span class="adapt-badge type">${escapeHtml(v.type || '条件变式')}</span>
          <span class="adapt-badge strategy">${escapeHtml(v.strategy || '单变量改变')}</span>
          <span class="adapt-badge level">${escapeHtml(v.level || '基础巩固型')}</span>
          <span class="q-type ${escapeAttr(qtype)}">${escapeHtml(qtype)}</span>
          <button type="button" class="btn sm variant-save${saved ? ' saved' : ''}" data-adapt-action="save" data-idx="${idx}"${saved ? ' disabled' : ''}>${saved ? '已加入改编题库 ✓' : '加入改编题库'}</button>
        </div>
        <div class="variant-label">改编后的题目</div>
        <div class="variant-stem">${App.renderRich(v.stem || '', q.images)}</div>
        ${optionsHtml}
        <div class="variant-answer"><span class="variant-label">参考答案</span><div class="variant-answer-body">${App.renderRich(v.answer || '（未提供）', q.images)}</div></div>
        <div class="variant-label">详细解析</div>
        <div class="variant-analysis">${App.renderRich(v.analysis || '（未提供）', q.images)}</div>
        ${metaHtml}
      </div>`;
    },

    /** ============ 表单同步 ============ */
    onFieldChange(e) {
      const t = e.target;
      const st = this.state;
      if (!st.q || !t) return;
      const o = st.opts;
      if (t.name === 'adaptDim') {
        const dims = [];
        document.querySelectorAll('#adaptModal input[name="adaptDim"]:checked').forEach(cb => dims.push(cb.value));
        o.dimensions = dims;
        const chip = t.closest ? t.closest('.adapt-chip') : null;
        if (chip) chip.classList.toggle('on', !!t.checked);
        return;
      }
      if (t.id === 'adaptStrategy') { o.strategy = t.value; return; }
      if (t.id === 'adaptLevel') { o.level = t.value; return; }
      if (t.id === 'adaptCount') { o.count = Number(t.value) || 2; return; }
      if (t.id === 'adaptExtra') { o.extra = t.value; return; }
      if (t.id === 'adaptProvider') {
        st.config.provider = LLM_PRESETS[t.value] ? t.value : 'custom';
        const preset = LLM_PRESETS[st.config.provider];
        if (preset && st.config.provider !== 'custom') {
          st.config.baseUrl = preset.baseUrl;
          st.config.model = preset.models[0] || '';
          const bu = document.getElementById('adaptBaseUrl');
          const md = document.getElementById('adaptModel');
          if (bu) bu.value = st.config.baseUrl;
          if (md) md.value = st.config.model;
          this.refreshModelList();
        }
        this.saveConfig();
        this.updateApiMsg();
        return;
      }
      if (t.id === 'adaptBaseUrl') { st.config.baseUrl = t.value.trim(); this.saveConfig(); return; }
      if (t.id === 'adaptModel') { st.config.model = t.value.trim(); this.saveConfig(); return; }
      if (t.id === 'adaptApiKey') {
        st.config.apiKey = t.value.trim();
        this.saveConfig();
        this.updateApiMsg();
        return;
      }
      if (t.id === 'adaptTemperature') {
        let v = Number(t.value);
        if (!isFinite(v)) v = DEFAULT_CONFIG.temperature;
        v = Math.max(0, Math.min(2, v));
        st.config.temperature = Math.round(v * 10) / 10;
        this.saveConfig();
        const lbl = t.closest('.adapt-field') && t.closest('.adapt-field').querySelector('.adapt-field-label');
        if (lbl) lbl.textContent = `Temperature（${st.config.temperature.toFixed(1)}）`;
        return;
      }
    },

    refreshModelList() {
      const st = this.state;
      const preset = LLM_PRESETS[st.config.provider] || LLM_PRESETS.custom;
      const dl = document.getElementById('adaptModelList');
      if (dl) dl.innerHTML = (preset.models || []).map(m => `<option value="${escapeAttr(m)}"></option>`).join('');
    },

    updateApiMsg() {
      const el = document.getElementById('adaptApiMsg');
      if (!el) return;
      const key = (this.state.config.apiKey || '').trim();
      if (key) {
        el.textContent = `Key 已保存：${key.slice(0, 3)}…${key.slice(-4)}（仅本机浏览器）`;
        el.classList.add('has-key');
      } else {
        el.textContent = '尚未填写 API Key';
        el.classList.remove('has-key');
      }
    },

    /** 读取表单为选项对象（同时回写 state.opts） */
    collectOpts() {
      const st = this.state;
      const o = st.opts;
      const dims = [];
      document.querySelectorAll('#adaptModal input[name="adaptDim"]:checked').forEach(cb => dims.push(cb.value));
      o.dimensions = dims;
      const strategyEl = document.getElementById('adaptStrategy');
      if (strategyEl) o.strategy = strategyEl.value || '自动选择';
      const levelEl = document.getElementById('adaptLevel');
      if (levelEl) o.level = levelEl.value || '自动选择';
      const countEl = document.getElementById('adaptCount');
      if (countEl) o.count = Number(countEl.value) || 2;
      const extraEl = document.getElementById('adaptExtra');
      if (extraEl) o.extra = extraEl.value;
      return {
        dimensions: o.dimensions.slice(),
        strategy: o.strategy,
        level: o.level,
        count: Math.max(1, Math.min(4, Number(o.count) || 2)),
        extra: (o.extra || '').trim(),
      };
    },

    /** ============ 动作分发 ============ */
    async handleAction(action, btn) {
      switch (action) {
        case 'close': this.close(); break;
        case 'generate': await this.generate(); break;
        case 'cancel': this.cancel(); break;
        case 'copy-prompt': await this.copyPrompt(btn); break;
        case 'copy-result': await this.copyResult(btn); break;
        case 'save': await this.saveVariant(Number(btn.dataset.idx)); break;
        case 'save-all': await this.saveAll(); break;
        case 'clear-key': {
          this.state.config.apiKey = '';
          this.saveConfig();
          const inp = document.getElementById('adaptApiKey');
          if (inp) inp.value = '';
          this.updateApiMsg();
          break;
        }
        default: break;
      }
    },

    cancel() {
      const st = this.state;
      st._cancelled = true;
      if (st._abort) {
        try { st._abort.abort(); } catch (e) { /* ignore */ }
      }
    },

    /** ============ 生成 ============ */
    async generate() {
      const st = this.state;
      if (!st.q || st.loading) return;
      const q = st.q;
      const opts = this.collectOpts();
      st.error = '';
      st.errorCode = '';
      st.notice = '';
      st.rawText = '';
      st.result = null;
      st.saved = new Set();

      const cfg = st.config;
      if (!cfg.apiKey) {
        st.error = '尚未填写 API Key。请先在下方「大模型接口设置」中粘贴对应的 API Key（仅保存在本机浏览器）；也可点「复制改编指令」把原题与完整改编规则复制到任意大模型网页端使用。';
        st.errorCode = 'NO_KEY';
        this.render();
        const keyInput = document.getElementById('adaptApiKey');
        if (keyInput) keyInput.focus();
        return;
      }
      if (!normalizeBaseUrl(cfg.baseUrl)) {
        st.error = '请填写大模型接口地址（Base URL，例如 https://api.deepseek.com/v1）。';
        this.render();
        return;
      }
      if (!cfg.model) {
        st.error = '请填写模型名称（例如 deepseek-chat）。';
        this.render();
        return;
      }

      st.loading = true;
      st.modelLabel = cfg.model;
      st._cancelled = false;
      const controller = new AbortController();
      st._abort = controller;
      this.render();

      try {
        const baseCount = Math.max(1, Math.min(4, Number(opts.count) || 2));
        let count = baseCount;
        let finalError = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          const attemptOpts = Object.assign({}, opts, { count: count });
          try {
            const messages = this.buildMessages(q, attemptOpts);
            st.lastMessages = messages;
            const text = await this.callLLM(messages, controller.signal);
            st.rawText = text || '';
            this._parseTruncated = false;
            const parsed = this.parseResponse(text);
            const cutOff = !!this._parseTruncated || this._lastFinishReason === 'length';
            const res = this.normalizeResult(parsed, q, attemptOpts);
            const got = (res.variants || []).length;
            if (cutOff && attempt === 0 && baseCount > 1) {
              // 单次输出不完整（被长度截断或未给全）：自动把变式数量减半重试一次
              count = Math.max(1, Math.floor(baseCount / 2));
              finalError = null;
              continue;
            }
            st.result = res;
            if (attempt > 0) {
              st.notice = `大模型单次输出长度有限，原定 ${baseCount} 道变式未能完整返回，已自动改为 ${count} 道重新生成（成功 ${got} 道）。如需更多变式，可分批生成或换用输出上限更大的模型。`;
            } else if (cutOff || got < baseCount) {
              st.notice = `大模型输出可能不完整（返回 ${got}/${baseCount} 道），结果仅供参考；建议减少变式数量后重试。`;
            }
            finalError = null;
            break;
          } catch (err) {
            if (st._cancelled || (err && err.name === 'AbortError')) throw err;
            if (err && err.code === 'TIMEOUT') throw err;
            finalError = err;
            const parseErr = err && (err.code === 'PARSE' || err.code === 'TRUNCATED' || /没有可用的变式题/.test(String(err.message || '')));
            if (parseErr && attempt === 0 && baseCount > 1) {
              count = Math.max(1, Math.floor(baseCount / 2));
              finalError = null;
              continue;
            }
            throw err;
          }
        }
        if (finalError) throw finalError;
      } catch (err) {
        if (st._cancelled) {
          st.error = '已取消本次生成。';
        } else if (err && err.code === 'TIMEOUT') {
          st.error = '请求超时（180 秒）。可适当减少变式题数量，或检查网络 / 接口地址后重试。';
        } else {
          st.error = (err && err.message) ? err.message : String(err);
        }
      } finally {
        st.loading = false;
        st._abort = null;
        st._cancelled = false;
        if (st.active) this.render();
      }
    },

    /** ============ 大模型接口（OpenAI 兼容 /chat/completions） ============ */
    async callLLM(messages, signal) {
      const cfg = this.state.config;
      const url = normalizeBaseUrl(cfg.baseUrl) + '/chat/completions';
      this._lastFinishReason = '';

      const post = async (maxTokens) => {
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          try { if (this.state._abort) this.state._abort.abort(); } catch (e) { /* ignore */ }
        }, 180000);
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + cfg.apiKey,
            },
            body: JSON.stringify({
              model: cfg.model,
              messages: messages,
              temperature: Number.isFinite(Number(cfg.temperature)) ? Number(cfg.temperature) : 0.6,
              max_tokens: maxTokens,
              stream: false,
            }),
            signal: signal,
          });
          const raw = await res.text();
          clearTimeout(timer);
          return { res, raw };
        } catch (err) {
          clearTimeout(timer);
          if (timedOut) {
            const e = new Error('请求超时');
            e.code = 'TIMEOUT';
            throw e;
          }
          if (err && err.name === 'AbortError') {
            const e = new Error('已取消');
            e.name = 'AbortError';
            throw e;
          }
          throw new Error('网络请求失败：' + ((err && err.message) || err) + '。请检查网络连接与接口地址是否正确；若服务商未开放浏览器跨域（CORS）或页面为 https 而接口为 http，请求会被浏览器拦截，可改用「复制改编指令」到对应大模型网页端使用。');
        }
      };

      // 优先请求较大的输出上限（8192 tokens），避免长题组被截断；若服务商不支持返回 400 则自动降为 4096 重试
      let { res, raw } = await post(8192);
      if (!res.ok && res.status === 400 && /max_tokens|max_output|maximum|too large|exceed|超出|上限/i.test(String(raw || ''))) {
        ({ res, raw } = await post(4096));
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
          403: '（无权限访问该模型，请确认已在服务商控制台开通）',
          404: '（接口地址或模型名称有误，请检查 Base URL 与模型名）',
          429: '（请求过于频繁或额度超限，请稍后重试）',
        };
        const hint = hints[res.status] || (res.status >= 500 ? '（服务商服务异常，请稍后重试）' : '');
        throw new Error(`接口返回 HTTP ${res.status}${hint}${detail ? '：' + detail : ''}`);
      }

      let data;
      try {
        data = JSON.parse(raw);
      } catch (e) {
        throw new Error('接口返回的内容不是 JSON（可能接口地址不是 OpenAI 兼容格式）：' + String(raw || '').slice(0, 120));
      }
      if (data && data.error) {
        const msg = (data.error && (data.error.message || data.error.code)) || JSON.stringify(data.error).slice(0, 200);
        throw new Error('接口返回错误：' + msg);
      }
      const choice = data && data.choices && data.choices[0];
      const msg = choice && choice.message;
      this._lastFinishReason = (choice && choice.finish_reason) || '';
      let content = msg && msg.content;
      if (Array.isArray(content)) {
        content = content.map(x => (x && (x.text || x.content)) || '').join('');
      }
      if (!content || !String(content).trim()) {
        if (msg && (msg.reasoning_content || msg.reasoning)) {
          throw new Error('模型只返回了思考过程（reasoning_content）而未给出最终 JSON 答案，通常是思考内容占满了输出长度。请换用非推理对话模型（如 deepseek-chat、qwen-plus 等），或减少变式题数量后重试。');
        }
        throw new Error('接口未返回有效内容（choices[0].message.content 为空），请检查模型名称或稍后重试。');
      }
      return String(content);
    },

    /** 组装对话消息：系统提示承载完整改编规则，用户消息给出原题与本次改编要求 */
    buildMessages(q, opts) {
      const images = (q.images || []).map(img => img.id).filter(Boolean);
      const payload = {
        type: q.type || '',
        stem: q.stem || '',
        options: q.options || [],
        answer: q.answer || '',
        analysis: q.analysis || '',
        topics: q.topics || [],
        series: q.series || '',
        year: q.year || '',
        region: q.region || '',
        images: images,
      };
      const dimsText = opts.dimensions.length ? opts.dimensions.join('、') : '自动匹配（请根据原题特点从六大维度中选择最契合的）';
      const strategyText = opts.strategy && opts.strategy !== '自动选择' ? opts.strategy : '自动选择（请从六种策略中选择最契合的）';
      const levelText = opts.level && opts.level !== '自动选择' ? opts.level : '自动选择（按由易到难的四层梯度编排）';
      const lines = [];
      lines.push('请对下面这道高中物理原题进行变式改编，并严格按照系统指令中的 JSON 结构输出。');
      lines.push('系统指令已给出完整改编规则（指导思想、七步流程、六大变式维度、六种改编策略、四层训练梯度、质量控制与输出格式），请自行理解并严格遵守，按规则完成原题解析、变式方向选择与变式题组设计；本次改编要求的维度 / 策略 / 层次 / 数量为硬性约束。');
      lines.push('');
      lines.push('【原题信息（JSON）】');
      lines.push(JSON.stringify(payload, null, 1));
      lines.push('');
      lines.push('【本次改编要求】');
      lines.push(`- 变式题数量：${opts.count} 道（variants 数组长度必须为 ${opts.count}）`);
      lines.push(`- 变式维度：${dimsText}`);
      lines.push(`- 改编策略：${strategyText}`);
      lines.push(`- 训练层次：${levelText}`);
      lines.push(`- 附加要求：${opts.extra || '无'}`);
      if (images.length) {
        lines.push(`- 题目图片不可改编：原题图片占位符编号 ${images.join('、')}，配图只能原样沿用、不得修改或重绘；仅当图片在新情境下物理意义仍然成立时才可在 stem 中沿用 [[IMG:n]]，否则请勿使用任何图片占位符，改用文字说明。`);
      }
      lines.push('');
      lines.push(`请再次确认：只输出一个合法 JSON 对象，不要任何解释文字或 Markdown 代码块；共 ${opts.count} 道变式，每道均包含 type / strategy / level / question_type / stem / options / answer / analysis / changed_vs_original / training_goal / quality_check。`);
      return [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: lines.join('\n') },
      ];
    },

    /** 解析大模型返回文本为 JSON 对象（容错：围栏 / 前后解释文字 / LaTeX 单反斜杠 / 控制字符 / 尾逗号 / 中文引号 / 输出截断补齐） */
    parseResponse(text) {
      this._parseTruncated = false;
      const clean = String(text == null ? '' : text).replace(/^\uFEFF/, '').replace(/[\u200B-\u200D\uFEFF]/g, '');
      const s0 = clean.trim();
      if (!s0) throw new Error('大模型返回内容为空。');
      // 去掉 Markdown 代码围栏
      const s = s0.replace(/```[a-zA-Z]*\s*/g, '').replace(/```/g, '').trim();

      /** 常见 LaTeX 命令名（用于识别 JSON 字符串里未转义的 LaTeX 反斜杠） */
      const LATEX_CMDS = new Set((
        'frac dfrac tfrac sqrt root mathrm mathbf mathit mathsf mathtt mathcal mathbb mathscr mathfrak operatorname text textbf textit textrm texttt textnormal textcolor color boxed overline underline overbrace underbrace vec hat bar tilde widehat widetilde dot ddot acute grave breve check overrightarrow overleftarrow left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr displaystyle textstyle scriptstyle limits nolimits ' +
        'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi omicron pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega ' +
        'times cdot cdots ldots dots vdots ddots div pm mp ast star circ degree prime because therefore le leq ge geq ne neq ll gg approx equiv sim simeq cong propto parallel perp in notin ni subset subseteq supset supseteq cup cap setminus emptyset varnothing forall exists nexists neg ' +
        'to rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow longrightarrow longleftarrow longleftrightarrow Longrightarrow Leftarrow Longleftrightarrow mapsto uparrow downarrow updownarrow nearrow searrow swarrow nwarrow rightleftharpoons ' +
        'infty partial nabla sum prod int iint iiint oint lim log ln lg exp sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth max min sup inf det dim ker gcd hom arg Pr mod bmod pmod ' +
        'quad qquad space hspace vspace overset underset stackrel binom choose over atop not nless ngtr nleq ngeq nsim ncong nmid nparallel nsubseteq nsupseteq nrightarrow nleftarrow natural neg flat sharp ' +
        'begin end rm bf it sc sf tt boldsymbol bm bullet lfloor rfloor lceil rceil langle rangle lvert rvert lVert rVert vert Vert backslash leftrightarrow neg nogg ' +
        'frown flat fbox footnotesize raisebox ref rule roman normalsize notag tag top tiny tabular mathring ldotp cdotp varnothing to from ni aleph hbar ell wp Re Im degree '
      ).split(/\s+/).filter(Boolean));

      /** 字符串内未转义的 LaTeX 反斜杠翻倍为 \\，其余合法 JSON 转义保持不变 */
      const fixBackslashes = (src) => {
        let out = '';
        let inStr = false;
        for (let i = 0; i < src.length; i++) {
          const ch = src[i];
          if (!inStr) {
            if (ch === '"') inStr = true;
            out += ch;
            continue;
          }
          if (ch === '"') { inStr = false; out += ch; continue; }
          if (ch !== '\\') { out += ch; continue; }
          const next = src[i + 1];
          if (next === undefined) { out += '\\\\'; continue; }
          if (next === '\\' || next === '"' || next === '/') { out += '\\' + next; i++; continue; }
          if (next === 'u') {
            if (/^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) { out += '\\u'; i++; continue; }
            out += '\\\\';
            continue;
          }
          if (/[A-Za-z]/.test(next)) {
            let j = i + 1;
            while (j < src.length && /[A-Za-z]/.test(src[j])) j++;
            const word = src.slice(i + 1, j);
            if (LATEX_CMDS.has(word)) { out += '\\\\' + word; i = j - 1; continue; }
            if (word.length > 1 && 'bfnrt'.indexOf(word[0]) >= 0) {
              // 如 \n 后紧跟英文单词：保留 JSON 换行转义，只消费反斜杠与首字母
              out += '\\' + word[0];
              i = i + 1;
              continue;
            }
            out += '\\\\' + word;
            i = j - 1;
            continue;
          }
          out += '\\\\';
        }
        return out;
      };

      /** 转义字符串内的裸控制字符（换行 / 制表符等） */
      const escapeCtrl = (src) => {
        let out = '';
        let inStr = false, esc = false;
        for (let i = 0; i < src.length; i++) {
          const ch = src[i];
          if (inStr) {
            if (esc) { out += ch; esc = false; continue; }
            if (ch === '\\') { out += ch; esc = true; continue; }
            if (ch === '"') { out += ch; inStr = false; continue; }
            if (ch === '\n') { out += '\\n'; continue; }
            if (ch === '\r') { out += '\\r'; continue; }
            if (ch === '\t') { out += '\\t'; continue; }
            const code = ch.charCodeAt(0);
            if (code < 0x20) { out += '\\u' + code.toString(16).padStart(4, '0'); continue; }
            out += ch;
          } else {
            if (ch === '"') inStr = true;
            out += ch;
          }
        }
        return out;
      };
      const stripTrailing = (src) => src.replace(/,\s*([}\]])/g, '$1');

      /** 尝试多种常见修复方式解析候选文本 */
      const parseCandidate = (txt) => {
        const bs = fixBackslashes(txt);
        const esc = escapeCtrl(bs);
        const cq = esc.replace(/[“”]/g, '"');
        const cands = [bs, stripTrailing(bs), esc, stripTrailing(esc), cq, stripTrailing(cq)];
        for (let i = 0; i < cands.length; i++) {
          try {
            const v = JSON.parse(cands[i]);
            if (v && typeof v === 'object') return v;
          } catch (e) { /* 下一个候选 */ }
        }
        return null;
      };

      // 1) 整段直接尝试
      let parsed = parseCandidate(s);
      if (parsed) return parsed;

      // 2) 从第一个 '{' 开始找配对的 '}'（字符串感知）
      const open = s.indexOf('{');
      if (open < 0) {
        const err = new Error('大模型返回的内容不是合法 JSON（未找到 JSON 对象，可能夹带解释文字或格式有误）。可在弹窗中展开「查看大模型原始返回」排查。');
        err.code = 'PARSE';
        throw err;
      }
      let depth = 0, inStr = false, esc = false, closeIdx = -1;
      for (let i = open; i < s.length; i++) {
        const ch = s[i];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) { closeIdx = i; break; }
        }
      }
      if (closeIdx > open) {
        parsed = parseCandidate(s.slice(open, closeIdx + 1));
        if (parsed) return parsed;
      }

      // 3) 截断修复：从末尾逐步裁剪不完整的尾部并补齐未闭合的字符串与括号
      const closeTruncated = (prefix) => {
        let str = false, e = false;
        const stack = [];
        for (let i = 0; i < prefix.length; i++) {
          const ch = prefix[i];
          if (str) {
            if (e) e = false;
            else if (ch === '\\') e = true;
            else if (ch === '"') str = false;
            continue;
          }
          if (ch === '"') str = true;
          else if (ch === '{') stack.push('}');
          else if (ch === '[') stack.push(']');
          else if (ch === '}' || ch === ']') stack.pop();
        }
        let body = prefix;
        if (str) {
          if (e) body = body.slice(0, -1);
          body += '"';
        }
        body = body.replace(/[\s,]+$/, '');
        body = body.replace(/,?\s*"(?:[^"\\]|\\.)*"\s*:\s*$/, '');
        return body + stack.reverse().join('');
      };
      const lastComma = (src, from, end) => {
        let str = false, e = false, d = 0, last = -1;
        for (let i = from; i < end; i++) {
          const ch = src[i];
          if (str) {
            if (e) e = false;
            else if (ch === '\\') e = true;
            else if (ch === '"') str = false;
            continue;
          }
          if (ch === '"') str = true;
          else if (ch === '{' || ch === '[') d++;
          else if (ch === '}' || ch === ']') d--;
          else if (ch === ',' && d >= 1) last = i;
        }
        return last;
      };
      let end = closeIdx > open ? closeIdx + 1 : s.length;
      for (let round = 0; round < 80; round++) {
        parsed = parseCandidate(closeTruncated(s.slice(open, end)));
        if (parsed) {
          this._parseTruncated = true;
          return parsed;
        }
        const cut = lastComma(s, open, end);
        if (cut <= open) break;
        end = cut;
      }

      const trunc = closeIdx < 0;
      const err = new Error(trunc
        ? '大模型返回的 JSON 不完整（输出被截断，常见于变式题较多或解析过长）。可在弹窗中展开「查看大模型原始返回」排查；建议把变式题数量减少（如 1–2 道）后重试，或换用输出上限更大的模型。'
        : '大模型返回的内容不是合法 JSON（可能夹带解释文字或格式有误）。可在弹窗中展开「查看大模型原始返回」排查，也可减少变式题数量后重试。');
      err.code = trunc ? 'TRUNCATED' : 'PARSE';
      throw err;
    },

    /** 统一字段名（兼容 snake_case / camelCase / 中文键） */
    normalizeResult(raw, q, opts) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('大模型返回的 JSON 结构异常（顶层应为对象）。');
      }
      const oa = pickObj(raw, ['original_analysis', 'originalAnalysis', '原题分析']);
      const da = pickObj(raw, ['direction_analysis', 'directionAnalysis', '变式方向分析']);
      const rawVariants = pick(raw, ['variants', 'variant_group', 'variantGroup', '变式题组', 'questions']);
      const dimsList = toList(pick(da, ['dimensions', '变式维度', '推荐变式维度']));
      const variantListRaw = Array.isArray(rawVariants) ? rawVariants : [];

      const variants = [];
      variantListRaw.forEach((v, i) => {
        if (!v || typeof v !== 'object') return;
        let qtype = str(pick(v, ['question_type', 'questionType', '题型', 'qtype']));
        let vtype = str(pick(v, ['variant_type', 'variantType', '变式类型', 'dimension', 'type']));
        if (!qtype && vtype && PHYSICS_TYPES.includes(vtype)) {
          qtype = vtype;
          vtype = str(pick(v, ['variant_type', 'variantType', '变式类型', 'dimension'])) || dimsList[0] || '条件变式';
        }
        if (qtype && !PHYSICS_TYPES.includes(qtype)) qtype = '';
        if (!vtype) vtype = dimsList[i % Math.max(1, dimsList.length)] || '条件变式';
        const stem = str(pick(v, ['stem', 'question', 'question_stem', 'questionStem', 'content', '题干', '改编后的题目']));
        if (!stem) return;
        let optionsRaw = pick(v, ['options', 'choices', '选项']);
        let options = [];
        if (Array.isArray(optionsRaw)) {
          options = optionsRaw.map(x => (typeof x === 'string' ? x : (x && (x.text || x.content)) || '')).map(x => unescapeLiteralNewlines(String(x)).trim()).filter(Boolean);
        } else if (typeof optionsRaw === 'string' && optionsRaw.trim()) {
          options = unescapeLiteralNewlines(optionsRaw).split(/\n+/).map(x => x.trim()).filter(Boolean);
        }
        const answer = str(pick(v, ['answer', 'answers', '参考答案', '答案']));
        const analysis = str(pick(v, ['analysis', 'solution', 'explanation', '解析', '详解', '解答']));
        const item = {
          number: Number(pick(v, ['number', 'no', 'index', '题号'])) || i + 1,
          type: vtype,
          strategy: str(pick(v, ['strategy', 'strategy_type', 'strategyType', '改编策略', 'method'])) || str(pick(da, ['strategies', '推荐改编策略'])) || '单变量改变',
          level: str(pick(v, ['level', 'training_level', 'trainingLevel', '训练层次', '层次'])) || '基础巩固型',
          question_type: qtype || (q && q.type) || '计算题',
          stem: stem,
          options: options,
          answer: answer,
          analysis: analysis,
          changed_vs_original: str(pick(v, ['changed_vs_original', 'changedVsOriginal', 'difference', 'diff', '与原题主要区别', '与原题的区别', 'changed'])),
          training_goal: str(pick(v, ['training_goal', 'trainingGoal', '训练目标', 'goal'])),
          quality_check: str(pick(v, ['quality_check', 'qualityCheck', '质量检查', 'qualityCheckSummary', 'self_check', 'check'])),
        };
        // 图片不改编：原题配图随变式题一并保留并在题干中补齐占位符
        this.attachOriginalImages(item, q && q.images);
        variants.push(item);
      });

      if (!variants.length) {
        throw new Error('大模型返回结果中没有可用的变式题（variants 为空或缺少题干）。请重试，或在附加要求中强调「必须输出 variants 数组且每道题含完整 stem」。');
      }

      let strategies = toList(pick(da, ['strategies', '推荐改编策略', '改编策略']));
      if (!strategies.length) strategies = unique(variants.map(v => v.strategy));
      let dimensions = dimsList.length ? dimsList : unique(variants.map(v => v.type));

      return {
        local: false,
        model: this.state.modelLabel || this.state.config.model || '',
        original_analysis: {
          core_knowledge: str(pick(oa, ['core_knowledge', 'coreKnowledge', '核心知识', '核心知识点'])),
          core_model: str(pick(oa, ['core_model', 'coreModel', '物理模型', '核心模型'])),
          core_laws: toList(pick(oa, ['core_laws', 'coreLaws', '核心规律', '规律'])),
          key_conditions: toList(pick(oa, ['key_conditions', 'keyConditions', '关键条件', '隐含条件', '条件'])),
          key_method: str(pick(oa, ['key_method', 'keyMethod', '解题关键', '主要方法', '方法'])),
          research_object: str(pick(oa, ['research_object', 'researchObject', '研究对象'])),
          goal: str(pick(oa, ['goal', '问题目标', '目标'])),
          process: str(pick(oa, ['process', '物理过程', '过程'])),
        },
        direction_analysis: {
          variable_factors: toList(pick(da, ['variable_factors', 'variableFactors', '可变因素'])),
          dimensions: dimensions,
          strategies: strategies,
          reason: str(pick(da, ['reason', '选择依据', '依据'])),
          training_goal: str(pick(da, ['training_goal', 'trainingGoal', '训练目标'])),
        },
        variants: variants,
        quality_summary: str(pick(raw, ['quality_summary', 'qualitySummary', '质量检查', '质量检查总结', 'quality_check'])),
        training_summary: str(pick(raw, ['training_summary', 'trainingSummary', '训练价值', '训练价值总结', 'training_value'])),
      };
    },

    /** ============ 复制 ============ */
    async copyPrompt(btn) {
      const st = this.state;
      if (!st.q) return;
      const opts = this.collectOpts();
      const messages = this.buildMessages(st.q, opts);
      st.lastMessages = messages;
      const text = messages.map(m => (m.role === 'system' ? '【系统指令】\n' : '【用户请求】\n') + m.content).join('\n\n');
      const ok = await this.copyText(text);
      this.flashBtn(btn, ok ? '已复制 ✓' : '复制失败');
    },

    async copyResult(btn) {
      const st = this.state;
      if (!st.result) return;
      const ok = await this.copyText(this.resultToText(st.result));
      this.flashBtn(btn, ok ? '已复制 ✓' : '复制失败');
    },

    async copyText(text) {
      let ok = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch (e) { ok = false; }
      if (!ok) {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', 'readonly');
          ta.style.position = 'fixed';
          ta.style.left = '-9999px';
          ta.style.top = '0';
          document.body.appendChild(ta);
          ta.select();
          ok = document.execCommand('copy');
          ta.remove();
        } catch (e) { ok = false; }
      }
      return ok;
    },

    flashBtn(btn, text) {
      if (!btn) return;
      const old = btn.dataset.origText || btn.textContent;
      btn.dataset.origText = old;
      btn.textContent = text;
      clearTimeout(btn._adaptTimer);
      btn._adaptTimer = setTimeout(() => {
        if (btn.isConnected) btn.textContent = old;
      }, 1600);
    },

    /** 结果转纯文本（便于复制到 Word / 微信 / 教研群） */
    resultToText(res) {
      const lines = [];
      const oa = res.original_analysis || {};
      lines.push('【一、原题分析】');
      if (oa.core_knowledge) lines.push('核心知识点：' + oa.core_knowledge);
      if (oa.core_model) lines.push('核心物理模型：' + oa.core_model);
      if (oa.core_laws && oa.core_laws.length) lines.push('核心规律：' + oa.core_laws.join('；'));
      if (oa.key_conditions && oa.key_conditions.length) lines.push('关键条件：' + oa.key_conditions.join('；'));
      if (oa.key_method) lines.push('主要解题方法：' + oa.key_method);
      lines.push('');
      const da = res.direction_analysis || {};
      lines.push('【二、变式方向分析】');
      if (da.variable_factors && da.variable_factors.length) lines.push('可变因素：' + da.variable_factors.join('；'));
      if (da.dimensions && da.dimensions.length) lines.push('推荐变式维度：' + da.dimensions.join('、'));
      if (da.strategies && da.strategies.length) lines.push('推荐改编策略：' + da.strategies.join('、'));
      if (da.reason) lines.push('选择依据：' + da.reason);
      if (da.training_goal) lines.push('训练目标：' + da.training_goal);
      lines.push('');
      lines.push(`【三、变式题组（共 ${(res.variants || []).length} 题）】`);
      (res.variants || []).forEach((v, i) => {
        lines.push('');
        lines.push(`变式 ${v.number || i + 1}｜${v.type}｜${v.strategy}｜${v.level}｜${v.question_type}`);
        lines.push(v.stem || '');
        if (v.options && v.options.length) lines.push(v.options.join('\n'));
        lines.push('【答案】' + (v.answer || ''));
        lines.push('【解析】' + (v.analysis || ''));
        if (v.changed_vs_original) lines.push('【与原题主要区别】' + v.changed_vs_original);
        if (v.training_goal) lines.push('【训练目标】' + v.training_goal);
        if (v.quality_check) lines.push('【质量检查】' + v.quality_check);
      });
      lines.push('');
      lines.push('【四、质量检查与训练价值】');
      if (res.quality_summary) lines.push('质量检查：' + res.quality_summary);
      if (res.training_summary) lines.push('训练价值与使用建议：' + res.training_summary);
      return lines.join('\n');
    },

    /** ============ 保存到题库（改编题） ============ */
    /** 图片不改编：保留原题全部配图，清理无效占位符，并为文本中缺失的原图补齐 [[IMG:n]]（追加到题干末尾） */
    attachOriginalImages(fields, origImages) {
      const imgs = (Array.isArray(origImages) ? origImages : []).filter(img => img && img.id);
      if (!imgs.length) return fields;
      const valid = new Set(imgs.map(img => img.id));
      const clean = (t) => String(t == null ? '' : t).replace(/\[\[(IMG:\d+)\]\]/g, (m, id) => (valid.has(id) ? m : ''));
      fields.stem = clean(fields.stem).replace(/\s+$/, '');
      if (Array.isArray(fields.options)) fields.options = fields.options.map(clean);
      fields.answer = clean(fields.answer);
      fields.analysis = clean(fields.analysis);
      const joined = [fields.stem].concat(fields.options || [], [fields.answer, fields.analysis]).join('\n');
      const missing = imgs.filter(img => joined.indexOf('[[' + img.id + ']]') < 0);
      if (missing.length) {
        const add = missing.map(img => '[[' + img.id + ']]').join('\n');
        fields.stem = fields.stem ? fields.stem + '\n' + add : add;
      }
      return fields;
    },

    variantToQuestion(v, orig) {
      const st = this.state;
      const qtype = PHYSICS_TYPES.includes(v.question_type) ? v.question_type : (orig.type || '计算题');
      const origImages = Array.isArray(orig.images) ? orig.images : [];
      let stem = unescapeLiteralNewlines(String(v.stem || '').trim());
      let options = Array.isArray(v.options) ? v.options.map(o => unescapeLiteralNewlines(String(o == null ? '' : o).trim())).filter(Boolean) : [];
      if (qtype === '单选题' || qtype === '多选题') {
        options = options.slice(0, 4).map((o, i) => {
          const letter = 'ABCD'[i];
          const body = o.replace(/^\s*[A-Da-d]\s*[.．、:：)）]\s*/, '').trim();
          return `${letter}．${body}`;
        });
      } else {
        options = [];
      }
      const fields = {
        stem: stem,
        options: options,
        answer: unescapeLiteralNewlines(String(v.answer || '').trim()),
        analysis: unescapeLiteralNewlines(String(v.analysis || '').trim()),
      };
      // 图片不改编：原题全部配图随改编题一并导入，并补齐题干中的图片占位符
      this.attachOriginalImages(fields, origImages);
      return {
        type: qtype,
        stem: fields.stem,
        options: fields.options,
        answer: fields.answer,
        analysis: fields.analysis,
        topics: (orig.topics || []).slice(),
        images: origImages.map(img => Object.assign({}, img)),
        source: '改编题',
        series: orig.series || '',
        year: orig.year || '',
        region: orig.region || '',
        mistake: false,
        adapted: true,
        adaptedType: v.type || '',
        adaptedStrategy: v.strategy || '',
        adaptedLevel: v.level || '',
        adaptedModel: st.modelLabel || st.config.model || '',
        originId: orig.id || '',
        originSource: orig.source || '',
        adaptedAt: new Date().toISOString(),
      };
    },

    async saveVariant(idx) {
      const st = this.state;
      if (!st.q || !st.result || st.result.local) return;
      const v = st.result.variants && st.result.variants[idx];
      if (!v || st.saved.has(idx)) return;
      const qNew = this.variantToQuestion(v, st.q);
      try {
        await DB.addQuestions([qNew]);
      } catch (err) {
        this.render();
        this.setSavedMsg('保存失败：' + ((err && err.message) || err), true);
        return;
      }
      st.saved.add(idx);
      if (typeof App !== 'undefined' && App.refresh) App.refresh();
      this.render();
      this.setSavedMsg(`已加入改编题库（题号 ${qNew.id}）：${v.type || '变式'} · ${v.level || ''}，可在左侧目录「改编题」或「按试卷浏览 → 改编题」中查看。`);
    },

    async saveAll() {
      const st = this.state;
      if (!st.q || !st.result || st.result.local) return;
      const list = [];
      const idxs = [];
      (st.result.variants || []).forEach((v, i) => {
        if (!st.saved.has(i) && v.stem) {
          idxs.push(i);
          list.push(this.variantToQuestion(v, st.q));
        }
      });
      if (!list.length) {
        this.setSavedMsg('所有变式题都已加入改编题库。');
        return;
      }
      try {
        await DB.addQuestions(list);
      } catch (err) {
        this.render();
        this.setSavedMsg('保存失败：' + ((err && err.message) || err), true);
        return;
      }
      idxs.forEach(i => st.saved.add(i));
      if (typeof App !== 'undefined' && App.refresh) App.refresh();
      this.render();
      this.setSavedMsg(`已加入改编题库 ${list.length} 道题（${list.map(x => x.id).join('、')}），可在左侧目录「改编题」或「按试卷浏览 → 改编题」中查看。`);
    },

    setSavedMsg(text, isError) {
      const el = document.getElementById('adaptSavedMsg');
      if (!el) return;
      el.textContent = text || '';
      el.classList.toggle('error', !!isError);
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

  function pick(obj, keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
      const v = obj[k];
      if (v == null) continue;
      if (typeof v === 'string' && !v.trim()) continue;
      if (Array.isArray(v) && !v.length) continue;
      return v;
    }
    return undefined;
  }

  function pickObj(obj, keys) {
    const v = pick(obj, keys);
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  }

  function str(v) {
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(str).filter(Boolean).join('；');
    if (typeof v === 'object') {
      if (typeof v.text === 'string') return unescapeLiteralNewlines(v.text).trim();
      if (typeof v.content === 'string') return unescapeLiteralNewlines(v.content).trim();
      return '';
    }
    return unescapeLiteralNewlines(String(v)).trim();
  }

  /** 把模型误写成字面量的换行符（\n）还原为真实换行；不误伤 LaTeX 命令（如 \nu、\neq、\nabla） */
  function unescapeLiteralNewlines(s) {
    return String(s == null ? '' : s)
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n(?![A-Za-z])/g, '\n')
      .replace(/\\t(?![A-Za-z])/g, ' ');
  }

  function toList(v) {
    if (v == null) return [];
    if (Array.isArray(v)) {
      return v.map(x => {
        if (typeof x === 'string') return x.trim();
        if (x && typeof x === 'object') return str(x.text || x.content || x.name || x.value || '');
        return String(x == null ? '' : x).trim();
      }).filter(Boolean);
    }
    const s = String(v).trim();
    if (!s) return [];
    return s.split(/[；;\n]+/).map(x => x.replace(/^[-•·\d.、)\s]+/, '').trim()).filter(Boolean);
  }

  function unique(list) {
    const out = [];
    (list || []).forEach(x => {
      if (x && !out.includes(x)) out.push(x);
    });
    return out;
  }

  window.Adapt = Adapt;
})();
