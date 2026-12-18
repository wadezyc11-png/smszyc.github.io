/**
 * 题库数据存储层
 * 使用 IndexedDB 持久化题目数据（支持图片 base64，容量远大于 localStorage）；
 * 内存中保留一份缓存，页面渲染逻辑可同步读取。
 * 兼容旧版 localStorage 数据（首次初始化时自动迁移）。
 *
 * 题目结构：
 * {
 *   id: string,           // 唯一编号，如 #10001
 *   type: string,         // 题型：单选题/多选题/实验题/计算题
 *   topics: string[],     // 知识点标签
 *   source: string,       // 来源（如 "2026年广东高考"）
 *   stem: string,         // 题干（可含图片占位 [[IMG:n]] 与 $...$ 公式）
 *   options: string[],    // 选项（选择题用）
 *   answer: string,       // 答案
 *   analysis: string,     // 解析
 *   images: [{id,data,source,w}],
 *   series, year, region, mistake
 * }
 */
const DB = {
  KEY: 'physics_question_bank_v1',      // 旧版 localStorage 键
  DB_NAME: 'physics_question_bank',
  DB_VERSION: 1,
  STORE_NAME: 'kv',
  _data: { questions: [], seq: 0, papers: [], mistakeFlags: {}, mistakeTags: {} },
  _db: null,
  _initPromise: null,

  /** 打开 IndexedDB 并加载数据（可重复调用，只执行一次） */
  init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      let data = null;
      let fromLocal = false;
      try {
        this._db = await this._openDB();
        data = await this._idbGet('state');
      } catch (err) {
        console.warn('IndexedDB 不可用，回退到 localStorage：', err);
        this._db = null;
      }
      if (!data) {
        try {
          const raw = localStorage.getItem(this.KEY);
          if (raw) {
            data = JSON.parse(raw);
            fromLocal = true;
          }
        } catch (e) { /* 忽略损坏的旧数据 */ }
      }
      this._data = this._normalize(data);
      if (fromLocal && this._db) {
        // 迁移成功后移除旧数据，释放 localStorage 空间
        try {
          await this._idbPut('state', this._data);
          localStorage.removeItem(this.KEY);
        } catch (e) { /* 迁移失败则保留旧数据，下次再试 */ }
      }
      return this._data;
    })();
    return this._initPromise;
  },

  _normalize(data) {
    const d = (data && typeof data === 'object') ? data : {};
    const seqOk = Number.isFinite(d.seq);
    return {
      questions: Array.isArray(d.questions) ? d.questions : [],
      seq: seqOk ? d.seq : 0,
      papers: Array.isArray(d.papers) ? d.papers : [],
      mistakeFlags: (d.mistakeFlags && typeof d.mistakeFlags === 'object' && !Array.isArray(d.mistakeFlags))
        ? d.mistakeFlags : {},
      mistakeTags: (d.mistakeTags && typeof d.mistakeTags === 'object' && !Array.isArray(d.mistakeTags))
        ? d.mistakeTags : {},
    };
  },

  _openDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB 不支持'));
        return;
      }
      const req = indexedDB.open(this.DB_NAME, this.DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(this.STORE_NAME)) {
          db.createObjectStore(this.STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('打开 IndexedDB 失败'));
      req.onblocked = () => reject(new Error('IndexedDB 被占用'));
    });
  },

  _idbGet(key) {
    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(this.STORE_NAME, 'readonly');
      const req = tx.objectStore(this.STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('读取 IndexedDB 失败'));
    });
  },

  _idbPut(key, value) {
    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(this.STORE_NAME, 'readwrite');
      tx.objectStore(this.STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('写入 IndexedDB 失败'));
      tx.onabort = () => reject(tx.error || new Error('写入 IndexedDB 被中止'));
    });
  },

  /** 同步读取内存中的数据对象 */
  load() {
    return this._data;
  },

  /** 保存（写入内存 + 持久化到 IndexedDB，失败时抛异常） */
  async save(data) {
    if (data) this._data = data;
    if (this._db) {
      await this._idbPut('state', this._data);
      // 成功写入 IndexedDB 后清理旧版 localStorage 数据，释放空间
      try { localStorage.removeItem(this.KEY); } catch (e) { /* ignore */ }
      return;
    }
    // 极端情况下 IndexedDB 不可用：退回 localStorage（容量有限，可能抛配额异常）
    localStorage.setItem(this.KEY, JSON.stringify(this._data));
  },

  /** 获取所有题目 */
  getQuestions() {
    return this._data.questions;
  },

  /**
   * 新增题目（批量）
   * @param {Array} list
   */
  async addQuestions(list) {
    const data = this._data;
    const prevSeq = data.seq;
    const prevLen = data.questions.length;
    let seq = data.seq;
    const created = [];
    (list || []).forEach(q => {
      seq += 1;
      q.id = q.id || ('#' + String(10000 + seq));
      q.createdAt = q.createdAt || new Date().toISOString();
      q.topics = q.topics || [];
      q.analysis = q.analysis || '';
      data.questions.push(q);
      created.push(q);
    });
    data.seq = seq;
    try {
      await this.save(data);
    } catch (err) {
      // 持久化失败则回滚内存状态，避免界面显示“假入库”
      data.questions.length = prevLen;
      data.seq = prevSeq;
      throw err;
    }
    return created;
  },

  /** 获取试卷列表（组卷导出记录，按导出时间追加） */
  getPapers() {
    return this._data.papers;
  },

  /** 保存试卷 / 组卷导出记录 */
  async addPaper(p) {
    const data = this._data;
    p.id = p.id || ('P' + Date.now() + Math.floor(Math.random() * 1000));
    p.createdAt = new Date().toISOString();
    data.papers.push(p);
    try {
      await this.save(data);
    } catch (err) {
      // 持久化失败则回滚内存状态，避免记录“假保存”
      const i = data.papers.lastIndexOf(p);
      if (i >= 0) data.papers.splice(i, 1);
      throw err;
    }
    return p;
  },

  /** 删除试卷 / 组卷导出记录 */
  async deletePaper(id) {
    const data = this._data;
    const prev = data.papers;
    data.papers = data.papers.filter(p => p.id !== id);
    try {
      await this.save(data);
    } catch (err) {
      data.papers = prev;
      throw err;
    }
  },

  /** 清空题目 */
  async clearQuestions() {
    const data = this._data;
    data.questions = [];
    await this.save(data);
  },
};
