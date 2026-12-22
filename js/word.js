/**
 * Word 读写模块
 * 导入：解析 .docx（使用 JSZip 提取 document.xml 文本，无需后端）
 * 导出：生成 .docx 试卷（使用 docx 库，或降级为 HTML 的 .doc）
 */

/**
 * 导入 .docx 文件，提取段落文本
 * @param {File|ArrayBuffer} file
 * @returns {Promise<string[]>} 段落文本数组
 */
async function readDocxText(file) {
  let arrayBuffer;
  if (file instanceof ArrayBuffer) {
    arrayBuffer = file;
  } else if (file && file.arrayBuffer) {
    arrayBuffer = await file.arrayBuffer();
  } else if (file && file.buffer) {
    arrayBuffer = file.buffer;
  } else {
    throw new Error('无法读取文件');
  }

  // 使用 JSZip 解析 docx（本质是 zip）
  if (typeof JSZip === 'undefined') {
    throw new Error('JSZip 未加载');
  }

  const zip = await JSZip.loadAsync(arrayBuffer);
  const docXml = await zip.file('word/document.xml').async('string');

  // 解析 XML，提取段落文本
  const paragraphs = [];
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(docXml, 'application/xml');
  const paras = xmlDoc.getElementsByTagName('w:p');
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    let text = '';
    const texts = p.getElementsByTagName('w:t');
    for (let j = 0; j < texts.length; j++) {
      text += texts[j].textContent;
    }
    // 处理表格单元格（w:tc 里的段落）
    paragraphs.push(text);
  }

  // 也提取表格中的文本
  const cells = xmlDoc.getElementsByTagName('w:tc');
  if (cells.length > 0) {
    // 表格内容单独处理——如果段落为空但表格有内容
  }

  return paragraphs;
}

/**
 * 读取旧版 .doc 文本（降级方案：提示用户转为 .docx）
 */
function readDocText(file) {
  return Promise.reject(new Error('.doc 格式暂不支持，请另存为 .docx 后导入'));
}

/**
 * 导入 PDF 文件，提取每页文本
 * 使用 pdf.js（本地化到 lib/pdf.min.js），返回段落文本数组
 * @param {File} file
 * @returns {Promise<string[]>}
 */
async function readPdfText(file) {
  const pdfjsLib = window.pdfjsLib || (typeof pdfjsLib !== 'undefined' ? pdfjsLib : null);
  if (!pdfjsLib) {
    throw new Error('pdf.js 未加载');
  }

  let arrayBuffer;
  if (file instanceof ArrayBuffer) {
    arrayBuffer = file;
  } else if (file && file.arrayBuffer) {
    arrayBuffer = await file.arrayBuffer();
  } else {
    throw new Error('无法读取 PDF 文件');
  }

  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const paragraphs = [];
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    // 每页文本项按行拼接
    let lastY = null;
    let line = '';
    content.items.forEach(item => {
      if (item.str == null) return;
      const y = item.transform ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
        // 换行
        paragraphs.push(line);
        line = '';
      }
      line += item.str;
      lastY = y;
    });
    if (line.trim()) paragraphs.push(line);
  }
  return paragraphs;
}

/**
 * 把 data URI（base64）转成 ArrayBuffer
 */
function dataUriToArrayBuffer(dataUri) {
  const b64 = dataUri.split(',')[1];
  if (!b64) return null;
  const bin = atob(b64);
  const len = bin.length;
  const buf = new ArrayBuffer(len);
  const view = new Uint8Array(buf);
  for (let i = 0; i < len; i++) {
    view[i] = bin.charCodeAt(i);
  }
  return buf;
}

/**
 * 从 data URI 解码图片实际宽高（像素）
 */
function getImageSize(dataUri) {
  try {
    const mime = dataUri.slice(5, dataUri.indexOf(';'));
    const b64 = dataUri.split(',')[1];
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    // PNG: 宽在 16-19 字节（大端），高在 20-23
    if (mime.includes('png')) {
      const w = (bytes[16] << 24 | bytes[17] << 16 | bytes[18] << 8 | bytes[19]) >>> 0;
      const h = (bytes[20] << 24 | bytes[21] << 16 | bytes[22] << 8 | bytes[23]) >>> 0;
      return { w, h };
    }
    // JPEG: 解析 SOF 段
    if (mime.includes('jpeg') || mime.includes('jpg')) {
      let i = 2;
      while (i < len) {
        if (bytes[i] !== 0xFF) { i++; continue; }
        const marker = bytes[i + 1];
        if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
          const h = (bytes[i + 5] << 8) | bytes[i + 6];
          const w = (bytes[i + 7] << 8) | bytes[i + 8];
          return { w, h };
        }
        i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
      }
    }
  } catch (e) { /* 忽略 */ }
  return { w: 300, h: 100 };
}

/**
 * 把含 $...$ / $$...$$ 的文本切成「文字 / 公式」片段（用于 Word 原生公式导出）
 * @param {string} text
 * @returns {Array<{type:'text'|'inline'|'display', value:string}>}
 */
function splitLatexMath(text) {
  const parts = [];
  const s = String(text == null ? '' : text);
  let buf = '';
  let i = 0;
  const flush = () => {
    if (buf) { parts.push({ type: 'text', value: buf }); buf = ''; }
  };
  while (i < s.length) {
    const ch = s[i];
    // 转义的 \$ 视为普通美元符号
    if (ch === '\\' && s[i + 1] === '$') { buf += '$'; i += 2; continue; }
    if (ch === '$') {
      const delim = s[i + 1] === '$' ? '$$' : '$';
      const start = i + delim.length;
      let j = start;
      let end = -1;
      while (j < s.length) {
        if (s[j] === '\\') { j += 2; continue; }
        if (s.startsWith(delim, j)) { end = j; break; }
        j++;
      }
      if (end > start) {
        flush();
        parts.push({ type: delim === '$$' ? 'display' : 'inline', value: s.slice(start, end) });
        i = end + delim.length;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return parts;
}

let _ommlWarned = false;

/**
 * LaTeX 公式 -> Word 原生公式（OMML）
 * 管线：KaTeX 输出 MathML -> mathml2omml 转 OMML（m:oMath）-> docx ImportedXmlComponent
 * 失败时返回 null，调用方保留原始 $...$ 文本，不影响导出。
 * @param {string} tex 公式的 LaTeX 源码（不含 $ 定界符）
 * @param {object} docxNs docx 命名空间
 */
function latexToOmmlComponent(tex, docxNs) {
  try {
    const katexLib = (typeof katex !== 'undefined' && katex) ||
      (typeof window !== 'undefined' && window.katex) || null;
    const toOmml = (typeof mml2omml === 'function' && mml2omml) ||
      (typeof window !== 'undefined' && typeof window.mml2omml === 'function' && window.mml2omml) || null;
    if (!katexLib || !toOmml || !docxNs.ImportedXmlComponent) return null;

    const html = katexLib.renderToString(tex, { output: 'mathml', throwOnError: true, strict: 'ignore' });
    const mm = html.match(/<math[\s\S]*<\/math>/);
    if (!mm) return null;
    // KaTeX 的 MathML 带 <annotation>（TeX 源码），mathml2omml 不识别，先去掉
    const mathml = mm[0].replace(/<annotation[\s\S]*?<\/annotation>/g, '');
    let omml = toOmml(mathml);
    if (!omml || omml.indexOf('<m:oMath') < 0) return null;

    // 1) mathml2omml 对 \mathrm{...} 会写出不合法的 m:val="undefined"，改为正体 p
    omml = omml.replace(/<m:sty m:val="undefined"\s*\/>/g, '<m:sty m:val="p"/>');
    // 2) <m:t> 文本节点按 XML 转义（如 0<k、a&b 会带出裸 <、&）
    omml = omml.replace(/(<m:t(?:\s[^>]*)?>)([\s\S]*?)(<\/m:t>)/g, (all, open, body, close) => {
      const safe = body
        .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return open + safe + close;
    });

    const wrap = docxNs.ImportedXmlComponent.fromXmlString(omml);
    // fromXmlString 返回的是包装节点，取出真正的 m:oMath 组件再插入段落
    const comp = (wrap.root || []).find(x => x && x.rootKey === 'm:oMath');
    return comp || wrap;
  } catch (e) {
    if (!_ommlWarned && typeof console !== 'undefined') {
      _ommlWarned = true;
      console.warn('公式转换为 Word 公式失败，已保留 LaTeX 原文：', tex, e);
    }
    return null;
  }
}

/**
 * 把含 [[IMG:n]] 占位符的文本拆成 docx 的 runs（文字 + 图片 + Word 原生公式）
 * @param {string} text 文本（含 [[IMG:n]] 占位符与 $...$ 公式）
 * @param {Array} images 图片数组 [{id, data}]
 * @param {object} docxNs docx 命名空间
 * @param {object} textOpts 文字 run 的额外选项
 */
function buildRuns(text, images, docxNs, textOpts) {
  const { TextRun, ImageRun } = docxNs;
  const runs = [];
  if (!text) return runs;

  const MAX_W = 480;  // 图片最大显示宽度（px）
  const parts = String(text).split(/(\[\[IMG:\d+\]\])/);
  parts.forEach(part => {
    if (!part) return;
    const m = part.match(/^\[\[(IMG:\d+)\]\]$/);
    if (m) {
      const img = (images || []).find(x => x.id === m[1]);
      if (img && img.data) {
        const buf = dataUriToArrayBuffer(img.data);
        if (buf) {
          const mime = img.data.slice(5, img.data.indexOf(';'));
          const type = mime.includes('png') ? 'png' : mime.includes('jpeg') ? 'jpg' : 'png';
          const { w, h } = getImageSize(img.data);
          // 限制宽度，等比缩放；img.w（cm）存在时按原卷物理宽度换算（1px = 1/96 in）
          let dispW = w, dispH = h;
          if (img.w) {
            dispW = Math.round(img.w / 2.54 * 96);
            dispH = Math.max(1, Math.round(dispW * h / Math.max(w, 1)));
          }
          if (dispW > MAX_W) {
            dispH = Math.round(dispH * MAX_W / dispW);
            dispW = MAX_W;
          }
          // docx transformation 单位是 px（1 px ≈ 9525 EMU，ImageRun 用 px）
          runs.push(new ImageRun({
            data: buf,
            transformation: { width: dispW, height: dispH },
            type: type,
          }));
        }
      }
    } else {
      // 文字片段：先按 $...$ / $$...$$ 拆出公式，公式转 Word 原生 OMML，其余按换行符切成 TextRun
      const pushText = (str) => {
        const lines = str.split('\n');
        lines.forEach((line, li) => {
          if (li > 0) runs.push(new TextRun({ text: '', break: 1 }));
          if (line) runs.push(new TextRun({ text: line, ...(textOpts || {}) }));
        });
      };
      splitLatexMath(part).forEach(seg => {
        if (seg.type === 'text') { pushText(seg.value); return; }
        const mathComp = latexToOmmlComponent(seg.value, docxNs);
        if (mathComp) runs.push(mathComp);
        else pushText(seg.type === 'display' ? '$$' + seg.value + '$$' : '$' + seg.value + '$');
      });
    }
  });
  return runs;
}

/** ============ 多图题横向排版（Word 单行无边框表格）============ */

/** 多图题中图片之间的短标签，如「（图a）」「图甲」「(b)」；空串也算（与网页端 App.isImgLabel 规则一致） */
function isImageRowLabel(s) {
  const t = String(s || '').replace(/\s+/g, '');
  if (!t) return true;
  if (t.length > 6) return false;
  return /^[（(]?图?[a-zA-Z0-9甲乙丙丁戊己庚辛壬癸]{1,2}[)）]?$/.test(t);
}

/**
 * 把题干拆成「文字块 / 横向图片行」：连续 ≥2 张图、相邻图片之间只有短标签（或空）时合并为一行
 * @param {string} text 题干
 * @returns {Array<{type:'text',text:string}|{type:'row',items:Array<{id:string,label:string}>}>}
 */
function splitImageRowBlocks(text) {
  const raw = String(text == null ? '' : text);
  const re = /\[\[(IMG:\d+)\]\]/g;
  const phs = [];
  let m;
  while ((m = re.exec(raw))) phs.push({ start: m.index, end: m.index + m[0].length, id: m[1] });
  if (phs.length < 2) return [{ type: 'text', text: raw }];

  const blocks = [];
  let cursor = 0;
  let i = 0;
  let found = false;
  while (i < phs.length) {
    let j = i;
    const gapLabels = [];
    while (j + 1 < phs.length) {
      const gap = raw.slice(phs[j].end, phs[j + 1].start);
      if (!isImageRowLabel(gap)) break;
      gapLabels.push(gap.replace(/\s+/g, ''));
      j++;
    }
    const count = j - i + 1;
    if (count >= 2) {
      const rest = raw.slice(phs[j].end);
      const tm = rest.match(/^[ \t]*\n?[ \t]*([^\n]{1,8})(\n|$)/);
      let tailLabel = '';
      let tailEnd = phs[j].end;
      if (tm && tm[1].trim() && isImageRowLabel(tm[1])) {
        tailLabel = tm[1].replace(/\s+/g, '');
        tailEnd = phs[j].end + tm[0].length;
      }
      if (phs[i].start > cursor) blocks.push({ type: 'text', text: raw.slice(cursor, phs[i].start) });
      const items = [];
      for (let k = i; k <= j; k++) items.push({ id: phs[k].id, label: k < j ? gapLabels[k - i] : tailLabel });
      blocks.push({ type: 'row', items });
      cursor = tailEnd;
      i = j + 1;
      found = true;
    } else {
      i++;
    }
  }
  if (!found) return [{ type: 'text', text: raw }];
  if (cursor < raw.length) blocks.push({ type: 'text', text: raw.slice(cursor) });
  return blocks;
}

/**
 * 把一组图片（含图下标签）排成 Word 单行无边框表格：各行图片等高、列宽按图片宽高比分配
 * @param {Array<{id:string,label:string}>} items
 * @param {Array} images 题目图片 [{id,data,w}]
 * @param {object} docxNs docx 命名空间
 * @param {object} labelTextOpts 标签文字样式
 */
function buildImageRowTable(items, images, docxNs, labelTextOpts) {
  const { Table, TableRow, TableCell, Paragraph, TextRun, ImageRun, WidthType, BorderStyle, VerticalAlign, AlignmentType, TableLayoutType } = docxNs;
  if (!Table || !TableRow || !TableCell || !ImageRun || !items || items.length < 2) return null;
  const infos = items.map(it => {
    const img = (images || []).find(x => x.id === it.id);
    if (!img || !img.data) return null;
    const buf = dataUriToArrayBuffer(img.data);
    if (!buf) return null;
    const mime = img.data.slice(5, img.data.indexOf(';'));
    const type = mime.includes('png') ? 'png' : mime.includes('jpeg') ? 'jpg' : 'png';
    const size = getImageSize(img.data);
    const ar = Math.max(0.35, Math.min(4, size.w / Math.max(size.h, 1)));
    // 原卷显示宽度（cm→px，96dpi），与网页端 imgNaturalWidth 一致：至少 56px，无 w 按 110px
    const natW = img.w ? Math.max(56, Math.round(img.w / 2.54 * 96)) : 110;
    return { buf, type, ar, natW, label: it.label || '' };
  });
  if (infos.some(x => !x)) return null;

  // A4 + 默认页边距（1440 twips）时正文宽 9026 twips（≈601.7px）
  const TABLE_W = 9026;
  const CELL_MARGIN = 57;      // 单元格左右边距（twips，0.1cm），用做图与图之间的间隙
  const MAX_H_PX = 112;        // 图片统一最大高度（px，约 2.96cm）
  const arSum = infos.reduce((a, x) => a + x.ar, 0);
  // 每列宽度按宽高比分配，减去单元格边距后所有图片可得同一高度
  const fitH = Math.floor((TABLE_W - CELL_MARGIN * 2 * infos.length) / 15 / arSum);
  // 自适应：按原卷图片宽度总和换算等高高度，避免原卷小图被拉伸得过大
  const natSum = infos.reduce((a, x) => a + x.natW, 0);
  const naturalH = Math.floor(natSum / Math.max(arSum, 0.001));
  const hpx = Math.max(24, Math.min(MAX_H_PX, fitH, naturalH));

  const colWidths = [];
  let sumW = 0;
  infos.forEach((x, idx) => {
    let cw;
    if (idx === infos.length - 1) cw = TABLE_W - sumW;
    else { cw = Math.round(TABLE_W * x.ar / arSum); sumW += cw; }
    colWidths.push(cw);
  });

  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const noBorders = { top: none, bottom: none, left: none, right: none };

  const cells = infos.map((x, idx) => {
    const imgParas = [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240 },
      children: [new ImageRun({
        data: x.buf,
        transformation: { width: Math.max(1, Math.round(hpx * x.ar)), height: hpx },
        type: x.type,
      })],
    })];
    const labelParas = x.label ? [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 0, line: 240 },
      children: [new TextRun({ text: x.label, ...(labelTextOpts || {}) })],
    })] : [];
    const children = imgParas.concat(labelParas);
    return new TableCell({
      width: { size: colWidths[idx], type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 0, bottom: 0, left: CELL_MARGIN, right: CELL_MARGIN, marginUnitType: WidthType.DXA },
      borders: noBorders,
      children,
    });
  });

  return new Table({
    rows: [new TableRow({ cantSplit: true, children: cells })],
    width: { size: TABLE_W, type: WidthType.DXA },
    columnWidths: colWidths,
    layout: TableLayoutType.FIXED,
    alignment: AlignmentType.CENTER,
    borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
  });
}

/** ============ 选项横排判定（一行放得下则横排，否则竖排）============ */

const WORD_CONTENT_PX = 601;   // A4 默认页边距下的正文宽度（px，96dpi）
const OPTION_INDENT_PX = 15;   // 选项前 4 个半角空格（11pt）
const OPTION_GAP_PX = 30;      // 选项间分隔的两个全角空格（11pt 下约 29.3px）
const OPTION_SAFE_PX = 556;    // 允许占用的最大宽度：留约 45px 余量，避免 Word 中西文间距/公式宽度差异导致折行

/** 纯文本宽度粗估（无 DOM 时的降级方案）：全角按 1em、半角按约 0.48em（11pt） */
function estimateTextPx(s) {
  let px = 0;
  for (const ch of String(s)) {
    if (ch === '\n') return Infinity;
    const c = ch.codePointAt(0);
    px += c >= 0x2E80 ? 14.67 : 7.1;
  }
  return px;
}

/** 单个选项宽度粗估（无 DOM 时的降级方案） */
function estimateOptionWidthPx(opt) {
  let px = 0;
  const segs = splitLatexMath(opt);
  for (const seg of segs) {
    if (seg.type === 'text') { px += estimateTextPx(seg.value); continue; }
    if (seg.type === 'display') return Infinity;
    const plain = String(seg.value)
      .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
      .replace(/\\sqrt\{([^{}]*)\}/g, '√$1')
      .replace(/\\[a-zA-Z]+/g, ' ')
      .replace(/[{}\\^_&]/g, '')
      .replace(/\s+/g, '');
    px += estimateTextPx(plain) + 4;
  }
  return px;
}

/**
 * 用浏览器实际字体 + KaTeX 测量各选项渲染宽度（px）
 * 与 Word 的 11pt 宋体/Times New Roman 度量基本一致；公式用 KaTeX 渲染（1.21em）偏保守
 */
function measureOptionWidthsPx(options, images) {
  const canDom = typeof document !== 'undefined' && typeof App !== 'undefined' &&
    App && typeof App.renderRich === 'function' && typeof App.renderMath === 'function';
  if (!canDom) return options.map(estimateOptionWidthPx);
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;white-space:nowrap;font-size:11pt;font-family:"Times New Roman","SimSun",serif;line-height:1;';
  document.body.appendChild(host);
  try {
    const spans = options.map(opt => {
      const span = document.createElement('span');
      span.style.cssText = 'display:inline-block;white-space:nowrap;font-size:11pt;';
      span.innerHTML = App.renderRich(opt, images);
      host.appendChild(span);
      return span;
    });
    App.renderMath(host);
    void host.offsetWidth; // 强制布局
    return spans.map(sp => sp.getBoundingClientRect().width);
  } finally {
    host.remove();
  }
}

/**
 * 识别「每个选项就是一张图」的题目（A．[[IMG:0]] …），返回 [{id,label}]
 * 规则与网页端 App.imageOptionItems 一致；不满足时返回 null
 */
function imageOnlyOptionItems(options, images) {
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
    items.push({ id, label });
  }
  return items;
}

/**
 * 逐题判断选项能否一行横排（返回与 questions 等长的布尔数组）
 * 条件：2 个及以上选项；无图片/换行/独立公式；按 11pt 渲染后总宽（含缩进与选项间隔）不超过安全宽度
 */
async function planOptionsLayout(questions) {
  const plan = new Array(questions.length).fill(false);
  try {
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const opts = q.options || [];
      if (opts.length < 2) continue;
      if (opts.some(o => /\[\[IMG:\d+\]\]/.test(o) || /[\n\r]/.test(o) || /\$\$/.test(o))) continue;
      const widths = measureOptionWidthsPx(opts, q.images);
      if (widths.some(w => !isFinite(w) || w <= 0 || w > WORD_CONTENT_PX * 0.72)) continue;
      const total = OPTION_INDENT_PX + widths.reduce((a, b) => a + b, 0) + OPTION_GAP_PX * (opts.length - 1);
      if (total <= OPTION_SAFE_PX) plan[i] = true;
    }
  } catch (e) {
    // 测量失败时全部退回竖排
  }
  return plan;
}

/**
 * 导出试卷为 .docx
 * @param {object} paper 试卷对象 { title, subtitle, questions, mode }
 *   mode: 'questions' = 仅试题；'answers' = 仅答案（含解析）；'both' = 试题 + 答案（每题后附答案与解析）
 *   兼容旧字段 includeAnswer：false 等价于 'questions'，true 等价于 'both'
 * @returns {Promise<Blob>}
 */
async function exportPaperDocx(paper) {
  if (typeof docx === 'undefined') {
    throw new Error('docx 库未加载');
  }

  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = docx;

  const children = [];
  const mode = (paper.mode === 'questions' || paper.mode === 'answers' || paper.mode === 'both')
    ? paper.mode
    : (paper.includeAnswer === false ? 'questions' : 'both');
  const questions = paper.questions || [];
  // 选项横排预判（仅导出试题时用到；需要测宽，先算好）
  const optionsLayout = await planOptionsLayout(questions);

  // 统一版式：正文一律「左对齐」+ 固定 1.5 倍行距 + 统一段间距 + 中文宋体/西文 Times New Roman。
  // 关键：中文 Word 默认「两端对齐」，行内若含 OMML 公式对象，Word 会把剩余宽度摊到各汉字之间，
  // 出现字间距忽大忽小（甚至每字间多个空格）；显式左对齐后间距恢复均匀。
  const FONT_BODY = { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: '宋体', cs: 'Times New Roman' };
  const TEXT_BODY = { font: FONT_BODY, size: 22 };            // 11pt，正文统一字号
  const TEXT_BOLD = { ...TEXT_BODY, bold: true };
  const LINE = 360;                                           // 行距 360 twips = 1.5 倍行距

  // 标题
  children.push(new Paragraph({
    text: paper.title || '物理试卷',
    heading: HeadingLevel.TITLE,
    alignment: AlignmentType.CENTER,
    spacing: { after: 200 }
  }));

  // 副标题信息
  if (paper.subtitle) {
    children.push(new Paragraph({
      text: paper.subtitle,
      alignment: AlignmentType.CENTER,
      spacing: { after: 300 }
    }));
  }

  /** 题目段落：题号 + 题型 + 题干（多图题横向排版为无边框表格）+ 选项（能横排则横排，否则竖排） */
  const stemParagraphs = (q, idx, optionsHorizontal) => {
    const out = [];
    const headRuns = [];
    headRuns.push(new TextRun({ text: `${idx + 1}. `, ...TEXT_BOLD }));
    if (q.type && q.type !== '解答题' && q.type !== '计算题') {
      headRuns.push(new TextRun({ text: `（${q.type}）`, ...TEXT_BOLD }));
    }

    const blocks = splitImageRowBlocks(q.stem);
    const hasRow = blocks.some(b => b.type === 'row');
    let headUsed = false;
    blocks.forEach((b, bi) => {
      if (b.type === 'text') {
        let t = b.text || '';
        if (hasRow) {
          // 横向图片行前后的换行去掉，避免表格上下多出空行
          if (bi > 0) t = t.replace(/^[ \t]*\n+/, '');
          if (blocks[bi + 1] && blocks[bi + 1].type === 'row') t = t.replace(/\n+[ \t]*$/, '');
        }
        if (!t) return;
        const children = [];
        if (!headUsed) { children.push(...headRuns); headUsed = true; }
        children.push(...buildRuns(t, q.images, docx, TEXT_BODY));
        out.push(new Paragraph({
          children,
          alignment: AlignmentType.LEFT,
          spacing: out.length === 0
            ? { before: 240, after: 80, line: LINE }
            : { before: 60, after: 80, line: LINE }
        }));
      } else {
        if (!headUsed) {
          out.push(new Paragraph({
            children: headRuns,
            alignment: AlignmentType.LEFT,
            spacing: { before: 240, after: 80, line: LINE }
          }));
          headUsed = true;
        }
        const table = buildImageRowTable(b.items, q.images, docx, { font: FONT_BODY, size: 18 });
        if (table) {
          out.push(table);
        } else {
          // 降级：按原样竖排（图 + 标签）
          const fallback = b.items.map(it => `[[${it.id}]]${it.label ? '\n' + it.label : ''}`).join('\n');
          out.push(new Paragraph({
            children: buildRuns(fallback, q.images, docx, TEXT_BODY),
            alignment: AlignmentType.LEFT,
            spacing: { before: 60, after: 80, line: LINE }
          }));
        }
      }
    });
    if (!headUsed) {
      out.push(new Paragraph({
        children: headRuns,
        alignment: AlignmentType.LEFT,
        spacing: out.length === 0
          ? { before: 240, after: 80, line: LINE }
          : { before: 60, after: 80, line: LINE }
      }));
    }

    // 选项（含图片）：图片选项排成等高一行的无边框表格；文字/公式短选项一行横排，过长则竖排
    const options = q.options || [];
    if (options.length) {
      const imgItems = imageOnlyOptionItems(options, q.images);
      const imgTable = imgItems
        ? buildImageRowTable(imgItems, q.images, docx, { font: FONT_BODY, size: 22 })
        : null;
      if (imgTable) {
        out.push(imgTable);
      } else if (optionsHorizontal) {
        const runs = [new TextRun({ text: '    ', ...TEXT_BODY })];
        options.forEach((opt, oi) => {
          if (oi > 0) runs.push(new TextRun({ text: '　　', ...TEXT_BODY }));
          runs.push(...buildRuns(opt, q.images, docx, TEXT_BODY));
        });
        out.push(new Paragraph({
          children: runs,
          alignment: AlignmentType.LEFT,
          spacing: { after: 40, line: LINE }
        }));
      } else {
        options.forEach(opt => {
          out.push(new Paragraph({
            children: [
              new TextRun({ text: '    ', ...TEXT_BODY }),
              ...buildRuns(opt, q.images, docx, TEXT_BODY),
            ],
            alignment: AlignmentType.LEFT,
            spacing: { after: 40, line: LINE }
          }));
        });
      }
    }
    return out;
  };

  /** 答案 / 解析段落；numbered=true 用于「仅答案」卷（带题号），false 用于试题+答案（紧跟题目） */
  const answerParagraphs = (q, idx, numbered) => {
    const out = [];
    const ansRuns = [];
    if (numbered) ansRuns.push(new TextRun({ text: `${idx + 1}. `, ...TEXT_BOLD }));
    ansRuns.push(new TextRun({ text: '答案：', ...TEXT_BOLD }));
    ansRuns.push(...buildRuns(q.answer || '（略）', q.images, docx, TEXT_BODY));
    out.push(new Paragraph({
      children: ansRuns,
      alignment: AlignmentType.LEFT,
      spacing: numbered ? { before: 240, after: 60, line: LINE } : { before: 120, after: 60, line: LINE }
    }));
    if (q.analysis) {
      out.push(new Paragraph({
        children: [
          ...(numbered ? [new TextRun({ text: '    ', ...TEXT_BODY })] : []),
          new TextRun({ text: '解析：', ...TEXT_BOLD }),
          ...buildRuns(q.analysis, q.images, docx, TEXT_BODY),
        ],
        alignment: AlignmentType.LEFT,
        spacing: { after: numbered ? 120 : 160, line: LINE }
      }));
    }
    return out;
  };

  if (mode === 'answers') {
    // 仅答案（含解析）：不输出题干与选项
    questions.forEach((q, idx) => {
      children.push(...answerParagraphs(q, idx, true));
    });
  } else {
    questions.forEach((q, idx) => {
      children.push(...stemParagraphs(q, idx, optionsLayout[idx]));
      if (mode === 'both') children.push(...answerParagraphs(q, idx, false));
    });
  }

  const doc = new Document({
    sections: [{
      children: children
    }]
  });

  return await Packer.toBlob(doc);
}
