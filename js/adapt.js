/**
 * 改编题（变式改编）模块
 * 依据《高中物理试题变式改编的逻辑与操作流程》：
 *  - 六大变式维度：条件变式 / 情境变式 / 过程变式 / 模型变式 / 设问变式 / 表征变式
 *  - 六种改编策略：单变量改变 / 多变量组合 / 条件增加 / 条件删减 / 正向与逆向转换 / 临界条件转换
 *  - 七步流程：原题识别与解析 → 核心考查点确定 → 可变因素提取 → 变式方向选择 → 变式题生成 → 独立求解验证 → 关联分析与训练编排
 *  - 四层训练梯度：基础巩固型 / 方法迁移型 / 综合应用型 / 思维拓展型
 *
 * 两种改编方式：
 *  1) 大模型改编：调用 OpenAI 兼容的 /chat/completions 接口（DeepSeek、通义千问、智谱 GLM、Kimi、豆包、OpenAI、SiliconFlow 等）
 *  2) 本地规则方案：不联网，基于关键词规则生成原题分析、变式方向与变式题组设计提纲，并可复制完整指令到任意大模型使用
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

  /** 本地规则知识库：按题干关键词 + 知识点匹配物理模型，生成原题分析、可变因素与变式提纲 */
  const INFER_RULES = [
    {
      id: 'kinematics',
      re: /匀变速|直线运动|加速度|位移|速度|追及|相遇|刹车|自由落体|竖直上抛|运动图象|x-t|v-t|打点计时器/,
      model: '匀变速直线运动模型（运动学公式 + 运动图像）',
      knowledge: ['匀变速直线运动规律', '自由落体与竖直上抛', '追及相遇问题', '运动图像（x-t、v-t）'],
      laws: ['v = v0 + at', 'x = v0t + ½at²', 'v² − v0² = 2ax', 'Δx = aT²'],
      methods: ['基本公式法', '逆向思维法', '图像法（v-t 图线下面积表示位移）', '平均速度法'],
      factors: ['初速度 v0 的大小与方向', '加速度 a 的大小与方向（是否分段变化）', '运动时间 t 与位移 x', '运动性质（匀加速 / 匀减速 / 先减后加）', '是否存在多个运动阶段或追及对象'],
      dims: ['条件变式', '过程变式', '表征变式'],
      strategies: ['单变量改变', '正向与逆向转换', '多变量组合'],
      contexts: ['汽车礼让行人刹车', '高铁进站匀减速', '无人机竖直升降', '田径百米起跑'],
      pitfalls: ['刹车类问题需先判断停止时间', '追及相遇的临界条件（速度相等时距离取极值）', '位移与路程的区别', '多过程分段与正方向规定'],
    },
    {
      id: 'force',
      re: /受力|平衡|弹力|摩擦|胡克|弹簧|重力|合成|分解|平行四边形|动态平衡|绳|杆|斜面|悬挂/,
      model: '共点力平衡模型（受力分析 + 合成与分解）',
      knowledge: ['受力分析与共点力平衡', '弹力与摩擦力', '力的合成与分解', '动态平衡'],
      laws: ['平行四边形定则', '正交分解：Fx合 = 0、Fy合 = 0', '胡克定律 F = kx', '滑动摩擦力 f = μN'],
      methods: ['整体法与隔离法', '正交分解法', '图解法（矢量三角形）', '相似三角形法', '假设法判断弹力 / 摩擦力'],
      factors: ['接触面粗糙程度（动摩擦因数 μ）', '外力方向（水平 / 斜向 / 竖直）', '物体个数与连接方式（绳、杆、弹簧）', '几何角度（斜面倾角、绳与竖直方向夹角）', '弹簧伸长或压缩状态'],
      dims: ['条件变式', '情境变式', '模型变式'],
      strategies: ['条件增加', '临界条件转换', '多变量组合'],
      contexts: ['晾衣绳挂衣物', '斜面上叠放的课本', '塔吊钢索吊装', '自锁式夹具'],
      pitfalls: ['静摩擦力的方向与大小范围', '绳、杆弹力方向的区别', '动态平衡中矢量三角形的变化趋势', '整体法使用条件（加速度相同）'],
    },
    {
      id: 'newton',
      re: /牛顿|板块|传送带|连接体|超重|失重|质量|惯性|单位制|F=ma/,
      model: '牛顿运动定律模型（受力分析 + 加速度纽带）',
      knowledge: ['牛顿第二定律', '牛顿第三定律', '超重与失重', '连接体、板块与传送带模型'],
      laws: ['F合 = ma', '整体法 F合 = (mA + mB)a', '滑动摩擦力 f = μN', '运动学公式与牛顿第二定律联立'],
      methods: ['整体法与隔离法', '正交分解法', '图像法（a-F、a-1/m 图像）', '临界条件分析法'],
      factors: ['动摩擦因数 μ', '外力大小与方向（水平 / 沿斜面 / 斜向上）', '质量 m 及连接方式（绳连、接触、板块叠放）', '斜面倾角 θ 或传送带速度', '初始运动状态（静止 / 具有初速度）'],
      dims: ['条件变式', '过程变式', '模型变式'],
      strategies: ['单变量改变', '临界条件转换', '多变量组合'],
      contexts: ['电梯升降时的体重变化', '传送带分拣快递', '冰壶比赛中的滑行', '木块在木板上滑动'],
      pitfalls: ['“恰好相对滑动”的临界条件', '摩擦力方向随相对运动改变的判断', '整体法只适用于加速度相同的物体', '区分系统内力与外力'],
    },
    {
      id: 'projectile',
      re: /平抛|斜抛|抛体|曲线运动|运动的合成|斜面.*平抛|速度偏向角|渡河|关联速度/,
      model: '抛体运动模型（水平匀速 + 竖直自由落体）',
      knowledge: ['平抛运动规律', '运动的合成与分解', '斜面平抛问题', '小船渡河与关联速度'],
      laws: ['x = v0t', 'y = ½gt²', 'vy = gt', 'tanθ = vy/v0 = gt/v0', 'tanα = y/x'],
      methods: ['分解法（水平 + 竖直）', '斜面分解法', '轨迹方程法', '逆向思维（斜抛 → 平抛）'],
      factors: ['初速度 v0', '抛出点高度 h', '斜面倾角 θ 或落点位置', '重力加速度 g（是否星球表面）', '抛出方向（水平 / 斜向上 / 斜向下）'],
      dims: ['条件变式', '情境变式', '设问变式'],
      strategies: ['单变量改变', '正向与逆向转换', '条件删减'],
      contexts: ['投掷飞镖', '无人机空投物资', '滑雪运动员跃出斜面', '排球平击发球'],
      pitfalls: ['速度偏向角与位移偏向角关系 tanθ = 2tanα', '落点在斜面上时时间由斜面倾角决定', '两分运动独立且等时', '合速度与分速度的矢量关系'],
    },
    {
      id: 'circular',
      re: /圆周|向心|圆锥摆|转弯|轨道|离心|脱水|拱桥/,
      model: '圆周运动模型（向心力来源分析 + 临界条件）',
      knowledge: ['匀速圆周运动', '向心力与向心加速度', '竖直平面内圆周运动', '圆锥摆与转弯问题'],
      laws: ['v = ωr', 'an = v²/r = ω²r = (4π²/T²)r', 'F向 = mv²/r', '轻绳最高点临界速度 v = √(gR)'],
      methods: ['向心力来源分析法', '临界条件分析法', '与机械能守恒联立'],
      factors: ['轨道半径 r', '角速度 ω / 线速度 v', '绳或杆的约束（轻绳 / 轻杆）', '重力与支持力的方向', '摩擦因数（水平转盘）'],
      dims: ['条件变式', '过程变式', '模型变式'],
      strategies: ['临界条件转换', '单变量改变', '条件增加'],
      contexts: ['汽车过凸形拱桥', '过山车竖直圆轨道', '旋转餐桌上的餐盘', '洗衣机脱水筒'],
      pitfalls: ['轻绳最高点 v ≥ √(gR)，轻杆最高点 v ≥ 0', '向心力是效果力，不是独立性质的力', '变速圆周运动合外力不指向圆心', '静摩擦力提供向心力的临界'],
    },
    {
      id: 'gravity',
      re: /万有引力|卫星|天体|开普勒|宇宙速度|变轨|双星|黑洞|空间站|引力/,
      model: '万有引力与天体运动模型（万有引力提供向心力）',
      knowledge: ['开普勒行星运动定律', '万有引力定律', '天体质量与密度估算', '卫星运行与变轨', '双星与多星问题'],
      laws: ['F = GMm/r²', 'GMm/r² = mv²/r = mω²r = m(4π²/T²)r', 'GM = gR²', 'ρ = 3π/(GT²)（近地环绕）'],
      methods: ['万有引力提供向心力列方程', '黄金代换 GM = gR²', '比值法', '变轨模型（高轨低速大周期）'],
      factors: ['轨道半径 r（或运行高度 h）', '中心天体质量 M 与半径 R', '环绕天体质量 m（常约去）', '轨道类型（圆 / 椭圆、赤道 / 极地）', '变轨点（点火加速 / 减速）'],
      dims: ['条件变式', '情境变式', '设问变式'],
      strategies: ['单变量改变', '正向与逆向转换', '多变量组合'],
      contexts: ['空间站组合体对接', '嫦娥探月变轨', '北斗卫星导航', '火星探测器着陆'],
      pitfalls: ['“高轨低速大周期”的适用条件', '中心天体质量与环绕天体质量混淆', '变轨时速度突变但机械能变化', '近地卫星与同步卫星参量比较'],
    },
    {
      id: 'energy',
      re: /动能|势能|机械能|功率|机车启动|能量守恒|功能关系|做功|克服摩擦/,
      model: '功能关系模型（动能定理 + 机械能守恒 + 能量守恒）',
      knowledge: ['功与功率', '动能定理', '机械能守恒定律', '功能关系与能量守恒'],
      laws: ['W合 = ΔEk = ½mv² − ½mv0²', 'W = Fx cosα', 'P = W/t = Fv', 'E1 = E2（机械能守恒）', 'Q = f·Δs相对'],
      methods: ['动能定理（不涉及时间时优先）', '机械能守恒条件判断', '功能关系 / 能量守恒多角度求解', '图像法（F-x 面积、P-t 面积）'],
      factors: ['力的大小与方向（是否为变力）', '位移与高度差', '动摩擦因数与相对位移', '初末速度（初始状态）', '功率恒定还是牵引力恒定'],
      dims: ['过程变式', '条件变式', '模型变式'],
      strategies: ['单变量改变', '条件删减', '多变量组合'],
      contexts: ['新能源汽车加速测试', '蹦极与弹性绳', '滑雪道下滑', '风力发电机组'],
      pitfalls: ['变力做功不能直接用 W = Fx', '摩擦生热用相对位移 Q = f·d相对', '机械能守恒条件（只有重力 / 弹力做功）', '机车启动两种方式的区别'],
    },
    {
      id: 'momentum',
      re: /动量|冲量|碰撞|反冲|人船|爆炸|火箭/,
      model: '动量守恒模型（系统受力分析与过程分析）',
      knowledge: ['动量与冲量', '动量定理', '动量守恒定律', '碰撞与反冲'],
      laws: ['I = FΔt = Δp', 'p = mv', 'm1v1 + m2v2 = m1v1′ + m2v2′', 'Ek = p²/(2m)'],
      methods: ['动量定理全过程法', '动量守恒列式（规定正方向）', '弹性碰撞 / 非弹性碰撞分类讨论', '临界条件（共速）'],
      factors: ['物体质量比 m1 : m2', '初速度大小与方向', '碰撞类型（弹性 / 非弹性 / 完全非弹性）', '是否受外力（地面光滑 / 有摩擦）', '作用时间 Δt'],
      dims: ['条件变式', '过程变式', '模型变式'],
      strategies: ['正向与逆向转换', '临界条件转换', '条件增加'],
      contexts: ['冰球撞墙反弹', '空间站对接', '杂技演员摆锤接人', '反冲式喷水装置'],
      pitfalls: ['动量是矢量，列式前必须规定正方向', '碰撞过程动能不增、动量守恒', '系统动量守恒条件（合外力为零或近似为零）', '弹性碰撞速度交换的条件'],
    },
    {
      id: 'efield',
      re: /电场|电势|电势能|电势差|电容|库仑|点电荷|带电粒子|等势|电场强度|偏转/,
      model: '静电场模型（力的性质 + 能的性质两条线索）',
      knowledge: ['库仑定律', '电场强度与电场线', '电势、电势差与电势能', '电容器', '带电粒子在电场中的加速与偏转'],
      laws: ['F = kq1q2/r²', 'E = F/q = kQ/r²', 'UAB = WAB/q = φA − φB', 'C = Q/U', 'E = U/d'],
      methods: ['电场力做功与电势能变化关系', '动能定理处理带电粒子运动', '类平抛分解法', '图像法（φ-x、E-x 图像）'],
      factors: ['电荷量 q 的正负与大小', '电场方向与强弱（匀强 / 点电荷）', '板间电压 U 与板间距 d', '粒子的初速度与入射方向', '是否考虑重力'],
      dims: ['条件变式', '情境变式', '过程变式'],
      strategies: ['条件增加', '临界条件转换', '单变量改变'],
      contexts: ['静电除尘', '示波管偏转', '密立根油滴实验', '电容式触摸屏'],
      pitfalls: ['E 与 φ 无必然联系（场强为零电势不一定为零）', '电场力做正负功与电势能增减的对应', '带电粒子在偏转电场中的类平抛推理', '是否计重力的判断'],
    },
    {
      id: 'circuit',
      re: /恒定电流|闭合电路|欧姆|电阻|电表|伏安|电动势|内阻|电阻率|电路|小灯泡|滑动变阻器|串并联/,
      model: '闭合电路欧姆定律模型（电路结构分析 + 电表判断）',
      knowledge: ['电阻定律', '闭合电路欧姆定律', '电表改装与读数', '伏安特性曲线', '电路动态分析'],
      laws: ['I = E/(R + r)', 'U = E − Ir', 'R = ρL/S', 'P = UI = I²R', 'E = U + Ir'],
      methods: ['电路结构简化（串并联判断）', '动态分析“局部 → 整体 → 局部”法', '等效电源法', '图像法（U-I 图线斜率与截距）'],
      factors: ['电源电动势 E 与内阻 r', '外电阻 R 的大小与变化方式（滑片移动）', '电表内阻与接法（内接 / 外接）', '元件连接方式（串联 / 并联 / 混联）', '是否考虑电表内阻影响'],
      dims: ['条件变式', '过程变式', '表征变式'],
      strategies: ['单变量改变', '多变量组合', '正向与逆向转换'],
      contexts: ['楼道声光控灯', '电动汽车充电桩', '电饭煲加热档位', '多用电表测电阻'],
      pitfalls: ['动态电路中“串反并同”的适用条件', 'U-I 图像中电源图线与电阻图线交点的含义', '电表改装的量程与内阻计算', '非纯电阻电路不能用欧姆定律'],
    },
    {
      id: 'bfield',
      re: /磁场|洛伦兹|安培|磁感应强度|质谱仪|回旋加速器|霍尔|左手定则|复合场/,
      model: '磁场中的力与运动模型（安培力 / 洛伦兹力 + 圆周运动几何关系）',
      knowledge: ['磁感应强度与磁感线', '安培力', '洛伦兹力', '带电粒子在匀强磁场中的圆周运动', '复合场与科技应用'],
      laws: ['F = BIL sinθ', 'f = qvB', 'qvB = mv²/r → r = mv/(qB)', 'T = 2πm/(qB)', 't = (θ/2π)T'],
      methods: ['左手定则判断方向', '找圆心、定半径、求圆心角（几何法）', '临界轨迹与边界分析', '速度选择器 / 质谱仪模型'],
      factors: ['磁感应强度 B（大小 / 方向）', '粒子电荷量 q、质量 m 与速度 v', '磁场边界形状（直线 / 圆形 / 三角形边界）', '入射方向与入射点位置', '是否叠加电场或重力'],
      dims: ['情境变式', '条件变式', '过程变式'],
      strategies: ['临界条件转换', '多变量组合', '条件增加'],
      contexts: ['质谱仪分离同位素', '回旋加速器加速质子', '磁流体发电机', '电磁流量计'],
      pitfalls: ['圆心位置的几何确定（速度垂线与弦中垂线交点）', '圆周运动多解问题（周期性、对称性）', '安培力方向与左手定则手势', '洛伦兹力永不做功'],
    },
    {
      id: 'induction',
      re: /电磁感应|楞次|法拉第|磁通量|切割磁感线|自感|涡流|导体棒|线框|双杆/,
      model: '电磁感应综合模型（电磁感应定律 + 安培力 + 能量）',
      knowledge: ['电磁感应现象与楞次定律', '法拉第电磁感应定律', '导体棒切割磁感线', '电磁感应中的电路与图像', '电磁感应中的动力学与能量'],
      laws: ['E = nΔΦ/Δt', 'E = BLv', 'q = ΔΦ/R总', 'F安 = B²L²v/R总', 'Q = ΔE机'],
      methods: ['楞次定律“增反减同”判断感应电流方向', '等效电源法（切割导体为电源）', '图像法（Φ-t、E-t、I-t 图像）', '动量定理与微元法'],
      factors: ['磁感应强度 B 及磁场变化方式（变化 / 恒定）', '导体棒或线框的运动状态（匀速 / 加速 / 自由下落）', '回路总电阻 R', '磁场边界与线框几何尺寸', '电路连接方式（单杆 / 双杆、串并联）'],
      dims: ['过程变式', '模型变式', '条件变式'],
      strategies: ['正向与逆向转换', '多变量组合', '条件增加'],
      contexts: ['磁悬浮列车制动', '无线充电线圈', '金属探测器', '电磁阻尼摆'],
      pitfalls: ['感应电流方向与电势高低的判断', '动生电动势与感生电动势的成因区分', '电磁感应中电荷量只与 ΔΦ/R 有关', '安培力做功与焦耳热的关系'],
    },
    {
      id: 'ac',
      re: /交变电流|交流电|变压器|远距离输电|有效值|正弦交流|电感|电容.*交流|输电/,
      model: '交变电流与变压器模型（有效值 + 理想变压器规律 + 输电损耗）',
      knowledge: ['交变电流的产生与描述', '有效值', '电感、电容对交变电流的作用', '理想变压器', '远距离输电'],
      laws: ['e = Em sinωt，Em = nBSω', 'U1/U2 = n1/n2，I1/I2 = n2/n1', 'P入 = P出', 'ΔP = I线²R线，ΔU = I线R线'],
      methods: ['有效值的“热效应”等效法', '变压器原副线圈关联量分析', '输电线路等效电路图', '图像法（e-t 图像的峰值与周期）'],
      factors: ['线圈匝数比 n1 : n2', '负载电阻 R（及变化）', '输电电压与输电线电阻 r', '交变电流的频率与峰值', '滑片位置 / 开关通断引起的负载变化'],
      dims: ['条件变式', '情境变式', '设问变式'],
      strategies: ['单变量改变', '多变量组合', '正向与逆向转换'],
      contexts: ['水电站远距离输电', '手机充电器变压器', '小区变电站调压', '理想变压器动态调光'],
      pitfalls: ['有效值不是平均值，正弦交流 U = Um/√2', '变压器不能改变恒定直流电压', '远距离输电升压降损的因果链', '原副线圈功率与电流的制约关系'],
    },
    {
      id: 'wave',
      re: /机械振动|简谐|单摆|受迫振动|共振|机械波|波速|波长|波形|波的|干涉|衍射|多普勒/,
      model: '机械振动与机械波模型（振动图像与波动图像综合）',
      knowledge: ['简谐运动的特征与图像', '单摆周期公式', '机械波的形成与传播', '波的图像与振动图像', '波的多解与干涉'],
      laws: ['T = 2π√(L/g)', 'v = λf = λ/T', 'Δx = vΔt', 'x = A sin(ωt + φ)'],
      methods: ['波形平移法', '“上下坡法”判断振动方向', '振动图像与波动图像对应', '多解问题（周期性、双向性）'],
      factors: ['振幅 A', '波长 λ 与波速 v（介质决定）', '波的传播方向', '两质点距离（与 λ 的关系）', '起振方向与初始相位'],
      dims: ['条件变式', '表征变式', '过程变式'],
      strategies: ['正向与逆向转换', '多变量组合', '临界条件转换'],
      contexts: ['地震波监测', '超声波彩超', '乐器发声的泛音', '水波槽实验'],
      pitfalls: ['误把波动图像当作振动图像', '波的传播方向与质点振动方向混淆', '波的多解问题漏解', '发生明显衍射的条件'],
    },
    {
      id: 'optics',
      re: /光学|光的|折射|全反射|干涉|衍射|偏振|激光|双缝|薄膜|棱镜|折射率|临界角/,
      model: '光学模型（几何光学光路 + 物理光学干涉衍射规律）',
      knowledge: ['折射定律与折射率', '全反射', '光的干涉（双缝、薄膜）', '光的衍射与偏振', '光学综合'],
      laws: ['n = sinθ1/sinθ2', 'n = c/v', 'sinC = 1/n', 'Δx = Lλ/d', 'c = λf'],
      methods: ['光路图法（法线、入射角、折射角）', '全反射临界条件分析', '双缝干涉条纹间距公式法', '光路可逆与对称性'],
      factors: ['介质折射率 n', '入射角 θ1（及入射点位置）', '介质界面形状（平行玻璃砖 / 三棱镜 / 半圆柱 / 球形）', '光的频率（颜色）与波长', '缝宽 d、双缝到屏距 L'],
      dims: ['条件变式', '情境变式', '设问变式'],
      strategies: ['单变量改变', '临界条件转换', '多变量组合'],
      contexts: ['光导纤维通信', '雨后彩虹与海市蜃楼', '增透膜镜片', '水面油膜与肥皂泡色彩'],
      pitfalls: ['光从光密介质到光疏介质才可能发生全反射', '折射角与入射角的对应关系', '条纹间距公式中各量单位', '频率由光源决定，进入介质后传播速度与波长变化'],
    },
    {
      id: 'thermal',
      re: /分子动理论|内能|热力学|理想气体|气体|固体|液体|压强|温度|油膜|布朗|阿伏伽德罗|热机|气缸/,
      model: '热学模型（理想气体状态方程 + 热力学第一定律 + 分子动理论）',
      knowledge: ['分子动理论与阿伏伽德罗常数', '固体、液体与气体', '理想气体状态方程', '热力学定律'],
      laws: ['pV/T = C', 'pV = nRT', 'ΔU = W + Q', 'N = (m/M)N_A', 'd = V/S（油膜法）'],
      methods: ['气体实验定律“三状态量”分析法', '活塞 / 液柱受力平衡求压强', '热力学第一定律符号法则', '微观量估算'],
      factors: ['气体温度 T', '气体体积 V（活塞位移 / 液柱高度）', '压强 p（大气压、悬挂物块等）', '气缸放置方式（水平 / 竖直 / 倾斜）', '吸放热与做功情况'],
      dims: ['条件变式', '过程变式', '模型变式'],
      strategies: ['单变量改变', '多变量组合', '正向与逆向转换'],
      contexts: ['打气筒充气', '压紧的矿泉水瓶', '中药蒸煮锅', '热机循环'],
      pitfalls: ['气体压强与活塞受力平衡的确定', '热力学第一定律中各量正负号', '气缸倒置或倾斜时压强的求法', '气体分子模型与固液分子模型的区别'],
    },
    {
      id: 'atomic',
      re: /原子|光电效应|能级|跃迁|光谱|波粒二象性|康普顿|德布罗意|核反应|衰变|半衰期|核裂变|核聚变|放射性|结合能/,
      model: '原子物理模型（量子化能级 + 光电效应 + 核反应与质能方程）',
      knowledge: ['能量量子化与光电效应', '原子结构与能级跃迁', '原子核的衰变与半衰期', '核反应与核能'],
      laws: ['E = hν', 'Ek = hν − W0', 'En = E1/n²', 'ΔE = Δmc²', 'N = N0(1/2)^(t/T)'],
      methods: ['光电效应方程与图像法（Ek-ν 图像）', '能级跃迁光子能量与光谱线条数计算', '核反应方程守恒（质量数、电荷数）', '半衰期统计规律'],
      factors: ['入射光频率 ν 与光强', '金属逸出功 W0（材料）', '能级序数 n', '衰变时间 t 与半衰期 T', '核反应类型（α / β 衰变、裂变、聚变）'],
      dims: ['条件变式', '情境变式', '设问变式'],
      strategies: ['单变量改变', '正向与逆向转换', '多变量组合'],
      contexts: ['光电管与光电计数器', '氢原子光谱', '碳-14 考古测年', '核电站与“人造太阳”'],
      pitfalls: ['光强影响饱和电流、频率影响最大初动能', '能级跃迁吸收 / 辐射光子能量等于两能级差', 'β 衰变的实质是中子转化为质子和电子', '核反应方程的质量数与电荷数守恒'],
    },
  ];

  const DEFAULT_RULE = {
    id: 'generic',
    re: null,
    model: '原题物理模型（按题干情境抽象研究对象与物理过程）',
    knowledge: ['题目涉及的核心物理概念与规律'],
    laws: ['根据题设条件选择对应物理规律列式'],
    methods: ['受力 / 过程分析', '守恒思想', '图像法', '等效法'],
    factors: ['已知物理量的大小', '物理量的方向或正负号', '情境条件与几何关系', '研究对象的质量 / 电荷量等属性', '过程分界点与临界状态'],
    dims: ['条件变式', '情境变式', '设问变式', '表征变式'],
    strategies: ['单变量改变', '多变量组合', '条件增加'],
    contexts: ['体育运动', '现代科技', '日常生活', '航天航海'],
    pitfalls: ['隐含条件与临界条件', '正方向与矢量符号', '多过程的分段处理'],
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
      opts: { mode: 'ai', dimensions: [], strategy: '自动选择', level: '自动选择', count: 2, extra: '' },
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
        mode: st.config.apiKey ? 'ai' : 'local',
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
      const modeHint = o.mode === 'ai'
        ? '将把原题与改编要求发送给你选择的大模型服务商，由模型按「七步流程」返回完整变式题组（含答案与解析），可直接加入题库。API Key 仅保存在本机浏览器。'
        : '不联网、不消耗 API 额度：依据内置物理模型规则生成原题分析、变式方向与每道变式的设计提纲；可复制完整指令到任意大模型，或按提纲自行命题。';
      const btnText = st.loading ? '生成中…' : (o.mode === 'ai' ? '调用大模型生成变式题组' : '生成变式改编方案');
      const disabled = st.loading ? ' disabled' : '';
      return `<div class="adapt-form">
        <div class="adapt-section-title">改编设置</div>
        <div class="adapt-mode-row">
          <label class="adapt-radio"><input type="radio" name="adaptMode" value="ai"${o.mode === 'ai' ? ' checked' : ''}><span>大模型改编（OpenAI 兼容 API）</span></label>
          <label class="adapt-radio"><input type="radio" name="adaptMode" value="local"${o.mode === 'local' ? ' checked' : ''}><span>本地规则方案（不联网）</span></label>
        </div>
        <p class="adapt-hint" id="adaptModeHint">${escapeHtml(modeHint)}</p>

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

        <div class="adapt-api${o.mode === 'ai' ? '' : ' hidden'}" id="adaptApiBox">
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
        html += `<div class="adapt-error">
          <div class="adapt-error-title">生成失败</div>
          <div class="adapt-error-msg">${escapeHtml(st.error)}</div>
          ${st.errorCode === 'NO_KEY' ? '<div class="adapt-error-actions"><button type="button" class="btn sm" data-adapt-action="use-local">没有 API Key？改用本地规则生成改编方案</button></div>' : ''}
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

      const isLocal = !!res.local;
      const variants = res.variants || [];
      const total = variants.length;
      const savedCount = st.saved ? st.saved.size : 0;
      const headActions = [];
      if (!isLocal && total) {
        headActions.push(`<button type="button" class="btn sm" data-adapt-action="save-all"${savedCount >= total ? ' disabled' : ''}>${savedCount >= total ? '已全部加入改编题库 ✓' : (savedCount ? `全部加入改编题库（余 ${total - savedCount} 道）` : '全部加入改编题库')}</button>`);
      }
      headActions.push('<button type="button" class="btn sm" data-adapt-action="copy-result">复制结果</button>');

      html += `<div class="adapt-result">
        <div class="adapt-result-head">
          <div class="adapt-result-title">
            <strong>${isLocal ? '本地规则改编方案' : '变式题组'}</strong>
            <span class="adapt-model-tag">${escapeHtml(isLocal ? '本地规则（未调用大模型）' : (res.model || st.modelLabel || '大模型'))}</span>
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
        dirHtml += `<div class="adapt-kv-item"><div class="adapt-kv-key">${
          isLocal ? '可变因素（自动提取）' : '可变因素'
        }</div><div class="adapt-kv-val"><div class="adapt-pill-row">${this.pills(da.variable_factors)}</div></div></div>`;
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
      html += `<div class="adapt-section-title">三、${isLocal ? '变式题组设计提纲' : `变式题组（共 ${total} 题）`}</div>`;
      if (isLocal) {
        html += `<div class="adapt-local-note">本地规则方案不生成完整题干与答案，而是按《高中物理试题变式改编的逻辑与操作流程》给出每道变式的改编方向、操作步骤与质量检查要点。可点击下方「复制改编指令」发送给任意大模型生成完整题目，或由教师按提纲直接命题。</div>`;
        html += (res.outlines || []).map(o => this.outlineHtml(o)).join('');
      } else {
        html += variants.map((v, i) => this.variantHtml(v, i, q)).join('');
      }

      // 四、质量检查与训练价值
      const qaItems = [];
      if (res.quality_summary) qaItems.push(['质量检查', res.quality_summary]);
      if (res.training_summary) qaItems.push(['训练价值与使用建议', res.training_summary]);
      html += `<div class="adapt-section-title">四、质量检查与训练价值</div>
        ${this.kvBlock(qaItems)}`;
      html += `</div>`;
      return html;
    },

    /** 本地规则方案的单条变式提纲 */
    outlineHtml(o) {
      const sugg = (o.suggestions || []).map(s => `<li>${escapeHtml(s)}</li>`).join('');
      return `<div class="adapt-outline-card">
        <div class="adapt-outline-head">
          <span class="variant-title">变式 ${escapeHtml(String(o.number))}</span>
          <span class="adapt-badge type">${escapeHtml(o.type)}</span>
          <span class="adapt-badge strategy">${escapeHtml(o.strategy)}</span>
          <span class="adapt-badge level">${escapeHtml(o.level)}</span>
          <span class="q-type ${escapeAttr(o.suggestedType)}">${escapeHtml(o.suggestedType)}</span>
        </div>
        <p class="adapt-outline-focus">${escapeHtml(o.focus)}</p>
        <ul class="adapt-outline-list">${sugg}</ul>
      </div>`;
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
      if (t.name === 'adaptMode') {
        o.mode = t.value === 'local' ? 'local' : 'ai';
        this.updateModeUI();
        return;
      }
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

    updateModeUI() {
      const st = this.state;
      const o = st.opts;
      const box = document.getElementById('adaptApiBox');
      if (box) box.classList.toggle('hidden', o.mode !== 'ai');
      const hint = document.getElementById('adaptModeHint');
      if (hint) {
        hint.textContent = o.mode === 'ai'
          ? '将把原题与改编要求发送给你选择的大模型服务商，由模型按「七步流程」返回完整变式题组（含答案与解析），可直接加入题库。API Key 仅保存在本机浏览器。'
          : '不联网、不消耗 API 额度：依据内置物理模型规则生成原题分析、变式方向与每道变式的设计提纲；可复制完整指令到任意大模型，或按提纲自行命题。';
      }
      const btn = document.getElementById('btnAdaptGenerate');
      if (btn && !st.loading) btn.textContent = o.mode === 'ai' ? '调用大模型生成变式题组' : '生成变式改编方案';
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
      const modeEl = document.querySelector('#adaptModal input[name="adaptMode"]:checked');
      if (modeEl) o.mode = modeEl.value === 'local' ? 'local' : 'ai';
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
        mode: o.mode,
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
        case 'use-local':
          this.state.opts.mode = 'local';
          this.state.error = '';
          this.state.errorCode = '';
          this.render();
          break;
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

      if (opts.mode === 'local') {
        st.modelLabel = '本地规则';
        st.result = this.localPlan(q, opts);
        this.render();
        return;
      }

      const cfg = st.config;
      if (!cfg.apiKey) {
        st.error = '尚未填写 API Key。请在下方「大模型接口设置」中选择服务商并粘贴对应的 API Key（仅保存在本机浏览器），或切换到「本地规则方案」不联网生成改编方案。';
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

    /** 组装对话消息：系统提示承载完整改编方法论，用户消息给出原题与本次改编要求 */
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

    /** ============ 本地规则方案（不联网） ============ */
    matchRule(q) {
      const text = [(q.stem || ''), (q.options || []).join(' '), (q.topics || []).join(' ')].join(' ');
      let best = DEFAULT_RULE;
      let bestScore = 0;
      INFER_RULES.forEach(rule => {
        const m = text.match(new RegExp(rule.re.source, 'g'));
        const score = m ? m.length : 0;
        if (score > bestScore) {
          bestScore = score;
          best = rule;
        }
      });
      return best;
    },

    levelFor(dim, idx) {
      const map = {
        '条件变式': '基础巩固型',
        '情境变式': '方法迁移型',
        '表征变式': '方法迁移型',
        '过程变式': '综合应用型',
        '设问变式': '综合应用型',
        '模型变式': '思维拓展型',
      };
      return map[dim] || VARIANT_LEVELS[Math.min(idx, VARIANT_LEVELS.length - 1)];
    },

    trainingGoalFor(level, rule) {
      switch (level) {
        case '基础巩固型': return `巩固「${rule.knowledge[0]}」的基本规律与公式应用`;
        case '方法迁移型': return `将「${rule.methods[0]}」迁移到新情境中解决问题`;
        case '综合应用型': return `综合运用${rule.knowledge.slice(0, 2).join('与')}分析多过程问题`;
        default: return `在「${rule.model.split('（')[0]}」基础上进行模型转换与拓展推理`;
      }
    },

    localPlan(q, opts) {
      const rule = this.matchRule(q);
      const count = Math.max(1, Math.min(4, Number(opts.count) || 2));
      const dimsSel = opts.dimensions && opts.dimensions.length ? opts.dimensions.slice() : rule.dims.slice();
      const strategyFixed = opts.strategy && opts.strategy !== '自动选择' ? opts.strategy : '';
      const levelFixed = opts.level && opts.level !== '自动选择' ? opts.level : '';

      const outlines = [];
      for (let i = 0; i < count; i++) {
        const dim = dimsSel[i % dimsSel.length];
        const strategy = strategyFixed || rule.strategies[i % rule.strategies.length];
        const level = levelFixed || this.levelFor(dim, i);
        const factor = rule.factors[i % rule.factors.length];
        const context = rule.contexts[i % rule.contexts.length];
        const pitfall = rule.pitfalls[i % rule.pitfalls.length];
        const knowledge = rule.knowledge[i % rule.knowledge.length];
        const suggestedType = dim === '模型变式' && (q.type === '单选题' || q.type === '多选题')
          ? '计算题'
          : (q.type || '计算题');
        const dimAction = dim === '设问变式'
          ? '改变设问目标与角度（如由求速度改为求时间、位移、能量或条件范围，或由正向求解改为逆向推理）'
          : dim === '表征变式'
            ? '更换表征方式（将文字条件改写为图像 / 表格 / 函数关系，或反过来用文字表达图像信息）'
            : dim === '模型变式'
              ? `将原模型转换为相近模型（如 ${rule.model.split('（')[0]} 的变式结构）`
              : dim === '过程变式'
                ? '增加或删减运动阶段、改变过程顺序，或由单程改为往复 / 循环过程'
                : dim === '情境变式'
                  ? `更换为「${context}」等真实情境，保持物理模型与核心规律不变`
                  : '调整已知量的大小、方向或增减条件，必要时转化为临界条件';
        const focus = `围绕「${knowledge}」，${dimAction}；具体可改变「${factor}」，保留原题「${rule.model.split('（')[0]}」的核心结构，并针对易错点「${pitfall}」设置辨析或讨论。`;
        const suggestions = [
          `可改变的因素：${factor}（保留其余条件与原题模型，明确写出“改变了什么、保留了什么”）`,
          `情境 / 设问建议：${context}；${dimAction}`,
          `设问与题型建议：保持或调整为「${suggestedType}」；选择题需设置 4 个有区分度的选项，计算题需给出完整分步解析`,
          `质量检查重点：${pitfall}；逐一核查物理合理性、条件充分性、答案唯一性、是否需要分类讨论`,
          `训练目标：${this.trainingGoalFor(level, rule)}`,
        ];
        outlines.push({
          number: i + 1,
          type: dim,
          strategy: strategy,
          level: level,
          suggestedType: suggestedType,
          focus: focus,
          suggestions: suggestions,
        });
      }

      const usedStrategies = unique(outlines.map(o => o.strategy));
      const coreTopics = (q.topics && q.topics.length) ? q.topics.join('、') : rule.knowledge[0];

      return {
        local: true,
        model: '本地规则',
        original_analysis: {
          core_knowledge: coreTopics,
          core_model: rule.model,
          core_laws: rule.laws.slice(),
          key_conditions: [
            '题干已知量及几何关系（需在原题中逐项标出）',
            '隐含 / 临界条件：' + rule.pitfalls[0],
          ],
          key_method: rule.methods.join('、'),
        },
        direction_analysis: {
          variable_factors: rule.factors.slice(),
          dimensions: unique(outlines.map(o => o.type)),
          strategies: usedStrategies,
          reason: `将原题归入「${rule.model}」，围绕${rule.knowledge.slice(0, 2).join('、')}提取可变因素；优先选择最易引起过程变化、最能暴露易错点（${rule.pitfalls[0]}）的方向进行改编，遵循“以原题为基础、以核心知识为主线、以定向变化为手段、以物理逻辑为约束、以能力发展为目标”的原则。`,
          training_goal: `通过${unique(outlines.map(o => o.type)).join('、')}等变式，促进${rule.knowledge.slice(0, 2).join('、')}的理解与迁移，训练${rule.methods.slice(0, 2).join('、')}等方法，提升模型建构与推理论证能力。`,
        },
        outlines: outlines,
        variants: [],
        quality_summary: `本方案为本地规则生成的改编设计提纲，尚未生成完整题干、答案与解析，使用前需补全并逐项核查：物理情境是否真实合理、条件是否充分且无矛盾、隐含条件是否明确、规律适用条件是否满足、计算是否正确、答案是否唯一、是否遗漏分类讨论。本组建议重点检查：${rule.pitfalls.slice(0, 3).join('；')}。`,
        training_summary: `建议按「基础巩固型 → 方法迁移型 → 综合应用型 → 思维拓展型」的梯度使用：先以原题作对照，再用条件变式巩固规律、用情境 / 表征变式促进迁移、用过程 / 模型变式提升综合应用能力，最后用设问变式进行逆向推理与拓展。可复制下方「改编指令」发送给大模型生成完整题目，或按提纲自行命题。`,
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
      if (res.local) {
        lines.push('【三、变式题组设计提纲】');
        (res.outlines || []).forEach(o => {
          lines.push('');
          lines.push(`变式 ${o.number}｜${o.type}｜${o.strategy}｜${o.level}｜建议题型：${o.suggestedType}`);
          lines.push('改编思路：' + o.focus);
          (o.suggestions || []).forEach(s => lines.push('- ' + s));
        });
      } else {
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
      }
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
