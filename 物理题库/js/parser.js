/**
 * 题目识别引擎
 * 从导入的 Word 试卷文本中自动识别题目结构：
 * 题型 -> 题干 -> 选项 -> 答案 -> 解析
 * 并自动匹配知识点标签
 */

/**
 * 从纯文本段落列表中识别题目
 * @param {string[]} paragraphs 段落文本数组
 * @param {object} opts 可选配置
 * @returns {object[]} 识别出的题目数组
 */
function parseQuestions(paragraphs, opts = {}) {
  opts = Object.assign({ defaultType: '计算题' }, opts);

  // 清理空段落，保留有意义文本
  const lines = paragraphs
    .map(s => (s == null ? '' : String(s).replace(/\r/g, '').trim()))
    .filter(s => s.length > 0);

  // 如果只有一段超长文本，按换行拆分
  let tokens = [];
  lines.forEach(l => {
    if (l.includes('\n')) {
      tokens.push(...l.split('\n').map(x => x.trim()).filter(Boolean));
    } else {
      tokens.push(l);
    }
  });

  const questions = [];
  let current = null;
  let mode = 'stem'; // stem | options | answer | analysis

  const finalize = () => {
    if (current && current.stem) {
      // 去除题干开头的编号
      current.stem = stripLeadingNumber(current.stem);
      if (current.stem) {
        // 自动补知识点
        current.topics = matchTopics(current.stem + ' ' + (current.options || []).join(' ') + ' ' + (current.answer || ''));
        questions.push(current);
      }
    }
    current = null;
    mode = 'stem';
  };

  tokens.forEach(raw => {
    const line = raw.trim();

    // 检测新题目：编号 + 文本（如 "1."、"1、"、"第1题"、"1．"、"（1）"）
    let m = line.match(/^(\d{1,3})[\.、．\)]\s*/);
    // 排除纯数字段落（如选项中的数值、表格数字）
    if (m && isQuestionStart(line, m[1])) {
      finalize();
      current = newQuestion(line, m[0], opts.defaultType);
      mode = 'stem';
      return;
    }

    // 检测 "第X题" 形式
    m = line.match(/^第\s*(\d{1,3})\s*题[\.、:：]?\s*/);
    if (m) {
      finalize();
      current = newQuestion(line, m[0], opts.defaultType);
      mode = 'stem';
      return;
    }

    if (!current) {
      // 还未遇到任何题目，跳过（可能是试卷标题等）
      return;
    }

    // 检测题型标记（在题干行开头，支持「（单选）」「（单选题）」「【单选】」「单选」等）
    // 仅当 stem 仍是首行（未追加过内容）时处理
    const typeMatch = line.match(/^[（(【\[]?\s*(单选|多选|不定项|填空|实验|计算|解答|简答|判断|选择)题?\s*[）)】\]]?/);
    if (typeMatch && mode === 'stem' && typeMatch[0].replace(/[（(【\[\]）)】\s]/g, '').length >= 2) {
      current.type = normalizeType(typeMatch[0]);
      current.stem = current.stem.replace(typeMatch[0], '').trim();
      if (!current.stem) { mode = 'stem'; return; }
    }

    // 选项检测：A. B. C. D.（可能在同一行或分行）
    const optLine = line.match(/^([A-H])[\.、．:：]\s*(.*)$/);
    if (optLine && mode !== 'answer' && mode !== 'analysis') {
      const optText = optLine[2];
      if (optText && optText.length > 0) {
        // 判断是否是一个独立的选项（而不是正文中的 A. 之类的）
        current.options.push(optLine[0].trim() + '. ' + optText);
        mode = 'options';
        return;
      }
    }

    // 答案检测
    const ansMatch = line.match(/^(答案|参考答案|【答案】|【参考答案】)[:：]?\s*(.*)$/);
    if (ansMatch) {
      current.answer = ansMatch[2].trim();
      mode = 'answer';
      return;
    }

    // 解析检测
    const anaMatch = line.match(/^(解析|【解析】|【分析】|详解)[:：]?\s*(.*)$/);
    if (anaMatch) {
      current.analysis = anaMatch[2].trim();
      mode = 'analysis';
      return;
    }

    // 根据当前 mode 追加内容
    if (mode === 'stem') {
      current.stem += '\n' + line;
    } else if (mode === 'options') {
      // 可能是选项的续行，追加到最后一个选项
      current.options[current.options.length - 1] += ' ' + line;
    } else if (mode === 'answer') {
      current.answer += '\n' + line;
    } else if (mode === 'analysis') {
      current.analysis += '\n' + line;
    }
  });

  finalize();
  return questions;
}

/** 创建新题目：剥离题号，并从剩余文本开头提取题型标记 */
function newQuestion(line, numberPrefix, defaultType) {
  let stem = line.replace(numberPrefix, '').trim();
  let type = defaultType;
  // 从题干开头提取题型标记（如「（单选）」「（单选题）」「【填空】」等）
  const tm = stem.match(/^[（(【\[]?\s*(单选|多选|不定项|填空|实验|计算|解答|简答|判断|选择)题?\s*[）)】\]]?/);
  if (tm && tm[0].replace(/[（(【\[\]）)】\s]/g, '').length >= 2) {
    type = normalizeType(tm[0]);
    stem = stem.replace(tm[0], '').trim();
  }
  return { stem: stem, type: type, options: [], answer: '', analysis: '' };
}

/** 判断某行是否为题目起始（排除纯数字、选项等干扰） */
function isQuestionStart(line, num) {
  const rest = line.replace(/^\d{1,3}[\.、．\)]\s*/, '');
  if (!rest) return false; // 空内容，不是题目
  // 排除纯选项行：如 "1. A" 不太可能，但 "1. 已知..." 是题目
  // 排除纯数字（如页码、表格数据）
  if (/^\d+$/.test(rest)) return false;
  // 排除答案/解析行
  if (/^(答案|解析|参考答案|【答案|【解析)/.test(rest)) return false;
  return true;
}

/** 去除题干开头的编号 */
function stripLeadingNumber(text) {
  let s = text.trim();
  s = s.replace(/^\d{1,3}[\.、．\)]\s*/, '');
  s = s.replace(/^第\s*\d{1,3}\s*题[\.、:：]?\s*/, '');
  return s.trim();
}

/** 规范化题型（归一到四类：单选/多选/实验/计算） */
function normalizeType(s) {
  s = String(s);
  if (s.includes('不定项')) return '多选题';
  if (s.includes('单选')) return '单选题';
  if (s.includes('多选')) return '多选题';
  if (s.includes('实验')) return '实验题';
  if (s.includes('计算')) return '计算题';
  if (s.includes('填空')) return '计算题';   // 填空题归入计算题
  if (s.includes('解答') || s.includes('简答')) return '计算题'; // 解答题归入计算题
  if (s.includes('判断')) return '单选题';   // 判断题归入单选题
  if (s.includes('选择')) return '单选题'; // 未指明单/多选，默认单选
  return '计算题';
}

/** 根据文本内容匹配知识点标签 */
function matchTopics(text) {
  const matched = new Set();
  // 关键词 -> 知识点映射（覆盖高频考点）
  const keywordMap = buildKeywordMap();
  keywordMap.forEach((topics, keyword) => {
    if (text.includes(keyword)) {
      topics.forEach(t => matched.add(t));
    }
  });
  return Array.from(matched);
}

/** 构建关键词映射表（关键词 -> 知识点） */
function buildKeywordMap() {
  const map = new Map();
  const add = (kw, topic) => {
    if (!map.has(kw)) map.set(kw, []);
    map.get(kw).push(topic);
  };

  // 必修1
  add('质点', '质点与参考系'); add('参考系', '质点与参考系');
  add('位移', '时间与位移'); add('路程', '时间与位移');
  add('速度', '位置变化快慢的描述——速度'); add('平均速度', '位置变化快慢的描述——速度'); add('瞬时速度', '位置变化快慢的描述——速度');
  add('加速度', '速度变化快慢的描述——加速度');
  add('匀变速', '匀变速直线运动的速度与时间的关系'); add('自由落体', '自由落体运动');
  add('重力', '重力与弹力'); add('弹力', '重力与弹力'); add('胡克定律', '重力与弹力');
  add('摩擦力', '摩擦力'); add('动摩擦因数', '摩擦力');
  add('牛顿第三定律', '牛顿第三定律'); add('作用力与反作用力', '牛顿第三定律');
  add('力的合成', '力的合成和分解'); add('力的分解', '力的合成和分解'); add('平行四边形', '力的合成和分解');
  add('共点力', '共点力的平衡'); add('平衡', '共点力的平衡');
  add('牛顿第一定律', '牛顿第一定律'); add('惯性', '牛顿第一定律');
  add('牛顿第二定律', '牛顿第二定律'); add('F=ma', '牛顿第二定律');
  add('超重', '超重和失重'); add('失重', '超重和失重');

  // 必修2
  add('曲线运动', '曲线运动'); add('抛体', '抛体运动的规律'); add('平抛', '抛体运动的规律'); add('斜抛', '抛体运动的规律');
  add('圆周运动', '圆周运动'); add('向心力', '向心力'); add('向心加速度', '向心加速度'); add('离心', '生活中的圆周运动');
  add('万有引力', '万有引力定律'); add('开普勒', '行星的运动'); add('宇宙速度', '宇宙航行'); add('人造卫星', '宇宙航行'); add('天体', '万有引力理论的成就');
  add('功', '功与功率'); add('功率', '功与功率');
  add('重力势能', '重力势能'); add('动能定理', '动能和动能定理'); add('动能', '动能和动能定理');
  add('机械能守恒', '机械能守恒定律'); add('机械能', '机械能守恒定律');

  // 必修3
  add('电荷', '电荷'); add('库仑', '库仑定律'); add('电场强度', '电场 电场强度'); add('电场线', '电场 电场强度'); add('静电', '静电的防止与利用');
  add('电势能', '电势能和电势'); add('电势', '电势能和电势'); add('电势差', '电势差'); add('等势面', '电势差');
  add('电容', '电容器的电容'); add('电容器', '电容器的电容');
  add('带电粒子', '带电粒子在电场中的运动');
  add('电源', '电源和电流'); add('电流', '电源和电流'); add('电阻', '导体的电阻'); add('电阻率', '导体的电阻');
  add('串联', '串联电路和并联电路'); add('并联', '串联电路和并联电路'); add('多用电表', '实验：练习使用多用电表');
  add('电功', '电路中的能量转化'); add('电功率', '电路中的能量转化'); add('焦耳', '电路中的能量转化');
  add('闭合电路', '闭合电路的欧姆定律'); add('欧姆定律', '闭合电路的欧姆定律'); add('电动势', '闭合电路的欧姆定律'); add('内阻', '闭合电路的欧姆定律');
  add('磁感线', '磁场 磁感线'); add('磁场', '磁场 磁感线'); add('磁感应强度', '磁感应强度 磁通量'); add('磁通量', '磁感应强度 磁通量');
  add('电磁感应', '电磁感应现象及应用'); add('电磁波', '电磁波的发现及应用'); add('量子化', '能量量子化');

  // 选必1
  add('动量', '动量'); add('冲量', '动量定理'); add('动量定理', '动量定理'); add('动量守恒', '动量守恒定律');
  add('碰撞', '弹性碰撞和非弹性碰撞'); add('弹性碰撞', '弹性碰撞和非弹性碰撞'); add('反冲', '反冲现象 火箭'); add('火箭', '反冲现象 火箭');
  add('简谐运动', '简谐运动'); add('简谐', '简谐运动'); add('振幅', '简谐运动的描述'); add('周期', '简谐运动的描述');
  add('单摆', '单摆'); add('共振', '受迫振动 共振'); add('受迫', '受迫振动 共振');
  add('波的干涉', '波的干涉'); add('波的衍射', '波的反射、折射和衍射'); add('多普勒', '多普勒效应'); add('机械波', '波的形成'); add('波长', '波的描述');
  add('折射', '光的折射'); add('折射率', '光的折射'); add('全反射', '全反射'); add('临界角', '全反射');
  add('干涉', '光的干涉'); add('双缝', '实验：用双缝干涉测量光的波长'); add('衍射', '光的衍射'); add('偏振', '光的偏振 激光'); add('激光', '光的偏振 激光');

  // 选必2
  add('安培力', '磁场对通电导线的作用力'); add('洛伦兹力', '磁场对运动电荷的作用力'); add('回旋加速器', '质谱仪与回旋加速器'); add('质谱仪', '质谱仪与回旋加速器');
  add('楞次定律', '楞次定律'); add('法拉第', '法拉第电磁感应定律'); add('感应电动势', '法拉第电磁感应定律');
  add('涡流', '涡流、电磁阻尼和电磁驱动'); add('自感', '互感和自感'); add('互感', '互感和自感');
  add('交变电流', '交变电流'); add('交流电', '交变电流'); add('正弦', '交变电流');
  add('变压器', '变压器'); add('远距离输电', '电能的输送'); add('输电', '电能的输送');
  add('振荡', '电磁振荡'); add('电磁场', '电磁场与电磁波'); add('无线电', '无线电波的发射和接收'); add('电磁波谱', '电磁波谱');
  add('传感器', '常见传感器的工作原理及应用');

  // 选必3
  add('分子动理论', '分子动理论的基本内容'); add('分子', '分子动理论的基本内容'); add('油膜', '实验：用油膜法估测油酸分子的大小'); add('布朗运动', '分子运动速率分布规律'); add('分子动能', '分子动能和分子势能'); add('分子势能', '分子动能和分子势能');
  add('温度', '温度和温标'); add('温标', '温度和温标'); add('等温', '气体的等温变化'); add('玻意耳', '气体的等温变化'); add('等压', '气体的等压变化和等容变化'); add('等容', '气体的等压变化和等容变化'); add('查理', '气体的等压变化和等容变化'); add('理想气体', '气体的等压变化和等容变化'); add('固体', '固体'); add('液体', '液体'); add('表面张力', '液体');
  add('热力学第一定律', '热力学第一定律'); add('热力学第二定律', '热力学第二定律'); add('内能', '功、热和内能的改变'); add('能量守恒', '能量守恒定律');
  add('黑体', '普朗克黑体辐射理论'); add('普朗克', '普朗克黑体辐射理论'); add('光电效应', '光电效应'); add('光电', '光电效应'); add('逸出功', '光电效应'); add('核式结构', '原子的核式结构模型'); add('玻尔', '氢原子光谱和玻尔的原子模型'); add('氢原子光谱', '氢原子光谱和玻尔的原子模型'); add('波粒二象性', '粒子的波动性和量子力学的建立'); add('德布罗意', '粒子的波动性和量子力学的建立');
  add('原子核', '原子核的组成'); add('衰变', '放射性元素的衰变'); add('半衰期', '放射性元素的衰变'); add('核力', '核力与结合能'); add('结合能', '核力与结合能'); add('裂变', '核裂变与核聚变'); add('聚变', '核裂变与核聚变');

  return map;
}
