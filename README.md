# 张半仙物理题库 · 使用说明与 GitHub Pages 发布指南

一个仿照 `szmsmath.cn`（高考数学题库）框架、面向**高中物理**的**纯静态**题库网站：无需后端、无需构建、所有依赖（JSZip / docx / pdf.js / KaTeX / mhchem）均已本地化，可直接双击 `index.html` 离线使用，也可以原样发布到 GitHub Pages。

---

## 一、发布到 GitHub Pages

### 目录约定（先看这里）

```
E:/物理高考题库＆深中本地题库/
├── 物理题库/              ← 【发布目录】只含网页运行期文件，约 15MB，整个文件夹内容就是要上传的网站
│   ├── index.html
│   ├── css/  js/  lib/  data/
│   ├── .nojekyll          ← 告诉 GitHub Pages 不要用 Jekyll 处理（原样发布）
│   ├── .gitignore
│   └── README.md
└── 物理题库-源文件/       ← 【源文件】脚本、原始 .bank.json、示例文档，约 28MB，不上传
    ├── build_seed.py  import_tex.py  import_docx.py
    ├── 2026年*.bank.json（24 份）+ 示例试卷A卷.bank.json
    ├── .svg_cache/
    └── 示例/
```

发布适配已完成的点：
- `index.html` 内所有资源均为**相对路径**（`css/…`、`lib/…`、`js/…`、动态 `data/2026-banks.js`），放在 `https://<用户名>.github.io/<仓库名>/` 这样的**子路径**下也能正常加载；
- 无任何外部 CDN / 在线字体依赖，不依赖 `file://`；
- 根目录放置 `.nojekyll`，避免 Jekyll 构建忽略文件或拖慢发布；
- 已加 favicon（内联 SVG）、页面描述 `meta`，直接打开标签页不再报 `favicon.ico` 404。

### 方式一：GitHub 网页上传（最简单，不用装工具）

1. 登录 GitHub → 右上角 **+** → **New repository**，仓库名填例如 `physics-bank`，选 **Public**（GitHub Pages 免费版要求公开仓库），**不要**勾选 Add a README，点 **Create repository**。
2. 在空仓库页面点 **uploading an existing file**（或 **Add file → Upload files**）。
3. 打开本机的 `物理题库` 文件夹，**全选里面的内容**（`index.html`、`css`、`js`、`lib`、`data`、`README.md`、`.gitignore`、`.nojekyll`）一起拖进上传区域。
   - 注意：拖的是 `物理题库` **文件夹里面的内容**，不要拖外层的 `物理题库` 文件夹本身，更不要把 `物理题库-源文件` 拖进去。
   - 网页上传可能忽略以 `.` 开头的隐藏文件：如果上传后仓库根目录没有 `.nojekyll`，点 **Add file → Create new file**，文件名填 `.nojekyll`，内容留空，Commit 即可（`.gitignore` 同理，可选）。
4. 页面底部点 **Commit changes**，等待文件上传完成（约 15MB，视网速几十秒到几分钟）。
5. 进入仓库 **Settings → Pages**：**Source** 选 `Deploy from a branch`，**Branch** 选 `main` + `/ (root)`，点 **Save**。
6. 等待 1–2 分钟刷新 Pages 设置页，出现 `Your site is live at https://<用户名>.github.io/<仓库名>/` 即发布成功。
7. 打开网址：首次加载需下载约 11MB 题库数据（GitHub Pages 会自动压缩传输），顶部显示「高中物理 · 364 题」即成功。

### 方式二：Git 命令行（后续更新更方便）

在**发布目录** `物理题库/` 内初始化仓库（只提交该目录内容）：

```bash
cd "E:/物理高考题库＆深中本地题库/物理题库"
git init -b main
git config user.name "你的名字"
git config user.email "你的邮箱"
git add -A
git commit -m "发布张半仙物理题库"
git remote add origin https://github.com/<用户名>/physics-bank.git
git push -u origin main
```

推送后在 GitHub 仓库 **Settings → Pages** 里按方式一第 5 步选择 `main` / `(root)` 即可。以后更新：改完 `物理题库/` 内的文件后 `git add -A && git commit -m "说明" && git push`，1–2 分钟后线上生效。

### 哪些东西不要上传

- `物理题库-源文件/`（原始 `.bank.json`、示例 `.docx`、转换脚本、`.svg_cache` 缓存，约 28MB）
- 工作区里的 `.pydeps/`、`.workbuddy/`、`gaokao-physics-archive-main/` 及其 376MB 压缩包、教材 PDF、`试题评价系统/` 等
- 只有 `物理题库/` 内的运行期文件属于网站；该目录已附 `.gitignore` 兜底，防止误提交。

> 想绑定自定义域名：在仓库 **Settings → Pages → Custom domain** 填域名并按提示配置 DNS，GitHub 会自动生成 `CNAME` 文件（不影响本页面）。
> 注意 GitHub Pages 免费版要求仓库 Public，站点内容公开可见。

### 常见 404 排查

| 现象 | 原因 | 解决 |
|---|---|---|
| 打开 `https://<某名字>.github.io/` 显示 "There isn't a GitHub Pages site here" | 只有**仓库名与用户名完全一致**（如账号 `wadezyc11-png` → 仓库 `wadezyc11-png.github.io`）才是该域名的「用户站点」；仓库叫别的名字（如 `smszyc.github.io`）只是普通项目站点 | 项目站点地址是 `https://<用户名>.github.io/<仓库名>/`（例如 `https://wadezyc11-png.github.io/smszyc.github.io/`）；想要短地址就把仓库改名 / 新建为 `<用户名>.github.io` |
| 打开项目站点根地址显示 "Page not found" | 上传时把外层 `物理题库` 文件夹一起传了，仓库根目录只有 `物理题库/` 子目录、没有 `index.html` | 把 `物理题库` **文件夹里的内容**直接传到仓库根目录（删掉多余的 `物理题库/` 目录后重传） |
| 能打开但页面空白/无题目 | 缺少 `data/2026-banks.js` 或 `js/`、`lib/` 未上传完整 | 确认仓库根目录同时存在 `index.html`、`css/`、`js/`、`lib/`、`data/` |

---

## 二、功能总览

**整体结构完全参考 szmsmath.cn（高考数学题库）**：顶部导航 + 左侧目录面板 + 主内容区。

### 顶部导航（4 个栏目）
`∑ 张半仙物理题库 · 高中物理 · N 题` → **题目检索 | 按试卷浏览 | 组卷 | 说明**

### 左侧侧边栏（目录面板，标题「目录」）
与参考网站一致的可折叠多选筛选维度：
1. **主专题**：23 个物理知识板块（由六册教材章节目录归纳）
2. **题型**：单选/多选/实验/计算（四类）
3. **卷系**：深中本地卷、全国甲卷/乙卷、新课标卷、新高考Ⅰ/Ⅱ卷、北京卷等
4. **易错题**：易错题 / 常规题
5. **年份**：2007—2026
6. **地区**：全国、北京、天津、上海等

每个维度都是「勾选框 + 题目数量」，支持折叠展开、多选叠加筛选、一键「清空」。

### 主内容区
1. **题目检索**：按主专题/题型/卷系/年份/地区/关键词组合筛选；题目卡片展示题型徽章、题干、选项、知识点标签、卷系/年份/地区标签。
2. **答案解析**：题目卡片点「答案解析 →」查看单题的答案与解析。
3. **按试卷浏览**：把题目按「试卷来源」分组（当前 24 份试卷；同卷系多套如 1 月/6 月浙江分别列出），点击某份试卷进入该卷试题页，展示这份卷的全部题目、选项与配图，并可单题查看答案解析、加入组卷、加入易错题。
4. **加入易错题**：题目卡片「加入组卷」后可点「加入易错题」标记（再点「移出易错题」取消），侧栏「易错题」筛选与卡片徽章同步更新。
5. **组卷 + 导出 Word**：加入组卷、上下排序，一键导出 `.docx`（真 Word 格式，含答案/解析可选，公式为 Word 原生可编辑公式，正文左对齐避免行内公式拉大字间距）。
6. **导入试卷 + 自动识别**：拖拽/点击上传 `.json` / `.markdown` / `.docx` / `.pdf`，自动识别题型、题干、选项、答案、解析，自动匹配知识点，入库前预览确认。
7. **内置 2026 年各地真题**：启动时从 `data/2026-banks.js` 载入 24 份 2026 年各省市试卷（364 题 / 556 张图），题目只存放在内存中，不占用浏览器存储配额。

---

## 三、目录结构

```
物理题库/                     ← 发布目录（GitHub Pages 站点根）
├── index.html                主页面
├── css/style.css             样式
├── js/
│   ├── knowledge.js          知识点目录数据（六册章节目录）
│   ├── store.js              数据存储层（IndexedDB，旧 localStorage 自动迁移）
│   ├── parser.js             题目识别引擎（导入核心）
│   ├── word.js               Word 读写（docx 解析 / 导出）
│   └── app.js                主应用逻辑
├── lib/                      本地化依赖（JSZip / docx / pdf.js / KaTeX / mhchem / mathml2omml）
├── data/
│   ├── 2026-manifest.js      2026 年各地试卷清单（自动生成）
│   └── 2026-banks.js         2026 年各地试卷题目数据（自动生成，约 11MB）
├── .nojekyll                 GitHub Pages：关闭 Jekyll
├── .gitignore                防止把源文件/临时文件提交进仓库
└── README.md

物理题库-源文件/               ← 源文件（不发布）
├── build_seed.py             把 2026年*.bank.json 打包为 ../物理题库/data/ 种子数据
├── import_tex.py             LaTeX 归档试卷 → .bank.json
├── import_docx.py            Word 试卷 → .bank.json
├── 2026年*.bank.json         24 份 2026 年各地真题原始数据
├── 示例试卷A卷.bank.json      小体积测试题库
├── .svg_cache/               import_tex.py 的 SVG 预渲染缓存（加速再次转换）
└── 示例/                     示例 Word / 文本试卷
```

> 日常维护只需记住：**改页面 = 改 `物理题库/`；改题库数据 = 改 `物理题库-源文件/*.bank.json` 后运行 `build_seed.py`。**

---

## 四、本地运行

方式一：直接双击 `物理题库/index.html`（无需服务器、可离线，全部依赖已本地化）。
方式二：在 `物理题库` 目录下运行 `python -m http.server 8765`，访问 `http://127.0.0.1:8765/`。
方式三：发布到 GitHub Pages 后直接访问线上地址（见第一节）。

---

## 五、导入试卷的两种方式

### 方式 A（推荐）：带图试卷 → 用本地脚本生成 bank.json

对于含图片、公式的 Word 试卷（物理题常见），浏览器端无法解析 WMF 公式图，需要用本地 Python 脚本预处理（脚本位于 `物理题库-源文件/`）：

```bash
# 安装依赖（仅一次）
python -m pip install pillow

# 解析试卷，生成含图片的题库文件（输出到源文件目录）
python "物理题库-源文件/import_docx.py" "物理题库-源文件/示例/示例答案 A卷-高一上物理期中考试.docx" \
  -o "物理题库-源文件/示例输出.bank.json"
```

然后在网页点「导入试卷」，选择生成的 `.bank.json` 文件即可。

脚本会自动完成：
- **题目切分**：按题号（`1．` `1、` 等）识别 15 道题，并从大题标题推断题型（单选/多选/实验/计算）
- **图片提取与定位**：把每题的图片按原文位置提取，WMF 公式图自动转高清 PNG
- **图片压缩**：大图自动压缩，公式图放大到清晰尺寸
- **知识点匹配**：根据关键词自动打知识点标签

### 方式 A2：LaTeX 归档试卷（`gaokao-physics-archive` 仓库）→ `import_tex.py`

若试卷来自 LaTeX 真题归档仓库（`试卷/<年>/<地区>/<地区>.tex` + `figs/` 配图），用 `import_tex.py` 一键转换：

```bash
# 安装依赖（仅一次，约 25MB；装到工作区 .pydeps 不占 C 盘）
python -m pip install --target "../.pydeps" pypdfium2 pillow

# 例：2026 年广东卷
python "物理题库-源文件/import_tex.py" "../gaokao-physics-archive-main/.../试卷/2026/广东/广东.tex" \
  -o "物理题库-源文件/2026年广东高考.bank.json" --series 广东卷 --year 2026 --region 广东
```

脚本自动完成：
- 解析 `%% number/type/chapter/point` 元数据、`\fourchoices` 选项、`%% answer` / `\jdanswer` 答案、`\memoanswer` 解析
- `\tkanswer{}` 转成填空横线、`\xzanswer{}` 转成括号，**题干不泄露答案**
- `\onepicture` / `\twopicture` / `\threepicture` 转成 `[[IMG:n]]` 占位符；`.pdf` 矢量配图渲染为 PNG、`.png` 自动压缩；图注「（图a）」与正文 `\ref` 对应
- 每张图片记录原卷宽度 `w`（cm），网页与 Word 导出均按原卷物理尺寸显示
- 单位宏转 `\mathrm{...}`，公式以 `$...$` 交给 KaTeX 渲染
- `chapter/point` 映射到侧栏「主专题」，并保留细知识点标签

### 方式 B：纯文本试卷 → 直接上传

无图片的 `.markdown` / `.docx` / `.pdf` 试卷可直接拖入导入框，浏览器端自动识别（PDF 用 pdf.js 提取文本）：

```
1. （单选）题干文字……（）
A. 选项
...
答案：A
解析：……
```

支持规则：
- 题号形式：`1.` `1、` `1．` `1)` `第1题` 等
- 题型标记：`（单选）` `（多选）` `（实验）` `（计算）` 等（填空/解答归入计算，判断归入单选）
- 答案行：`答案：` `参考答案：` `【答案】`
- 解析行：`解析：` `【解析】` `详解`

> 支持的导入格式：`.json`（含图片题库）、`.markdown` / `.md`（纯文本）、`.docx`（Word）、`.pdf`（PDF）。

---

## 六、公式与图片处理

- **公式**：Word 里的 MathType 公式（WMF 矢量图）由 `import_docx.py` 转成高清 PNG 嵌入题目；文本公式（如 `x-t`、`m/s²`）直接显示，复杂 `$...$` 公式由 KaTeX 渲染。
- **导出 Word 原生公式**：`.docx` 导出时，题干/选项/答案/解析里的 `$...$`（及 `$$...$$`）公式会经 KaTeX → MathML → OMML（`lib/mathml2omml.js`）转成 **Word 原生可编辑公式（OMML `m:oMath`）**，在 Word 里双击即可编辑，不再是 `$...$` 源码；极端情况下某条公式转换失败会自动保留原文，不影响导出。
- **图片定位**：题目里的图片以 `[[IMG:n]]` 占位符标记，在题干/选项中的原始位置，显示和导出时都精确还原。

---

## 七、数据存储与更新题库数据

- **内置试卷（只读）**：24 套 2026 年试卷（364 题、556 张图）保存在 `data/2026-banks.js`，页面启动时动态载入内存，**不写入浏览器存储**，因此不受存储配额限制，也不会出现 `Storage quota exceeded`。题目 ID 由「来源 + 序号」哈希稳定生成，刷新/重开后保持不变。
- **用户数据（轻量持久化）**：手动导入的题目、导出的试卷记录、易错题标记（`mistakeFlags`，按题目 ID 只保存 true/false）存入浏览器 **IndexedDB** 数据库 `physics_question_bank`（对象仓库 `kv`，键 `state`）；旧版 `localStorage`（键 `physics_question_bank_v1`）数据首次启动自动迁移并清理；IndexedDB 不可用时自动回退到 localStorage。旧版本曾把内置题目整包写入 IDB，启动时会自动把易错题标记迁移到新 ID 并删除这份大缓存。

> **2026 年各地试卷数据更新流程**：把新的 `2026年xxx.bank.json` 放到 `物理题库-源文件/`，执行
> `python "物理题库-源文件/build_seed.py"`（在任意目录运行均可），脚本会重新生成 `物理题库/data/2026-banks.js` 与 `2026-manifest.js`；刷新网页即可生效（内置数据每次都从 JS 文件载入，不存在缓存问题）。更新后记得重新上传/提交 `物理题库/`。

---

## 八、后续可扩展方向

- 接入后端数据库（云存储、多设备同步），图片存对象存储
- 答案文件自动合并（目前脚本支持传入第二个 docx 作为答案，可进一步完善）
- 按教材章节生成整卷、难度分级
- 试卷管理（历史组卷保存、一键复用）
