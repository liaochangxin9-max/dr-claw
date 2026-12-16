# 交通期刊投稿格式（官方作者指南摘录）

> 用法：按 `research_brief.json` 的 `meta.target_venue` 找到对应期刊一节，结合“通用说明”使用。
> 每条后面的 URL 是出处。投稿前须回官方页面复核，期刊会改规则；与本文件不一致时以官方页面为准。
> 整理方式：2026-12-17 由子代理从官方页面抓取整理，主会话抽查了 Transportation Science 投稿指南原文（篇幅、摘要、盲审、引文格式一致）。
> 更新时：重新抓取官方页面，改本文件并更新查阅日期。

查阅日期：2026-12-17。除标注“推断”外，均为官方页面原文所写。ScienceDirect 页面由 Exa 抓取（WebFetch 被 403 拒绝），页面版权标注 2026。

## 通用说明（五本 Elsevier 刊共有，各节注明“Elsevier 通用”）

来源 URL 模式：`https://www.sciencedirect.com/journal/<期刊 slug>/publish/guide-for-authors`，各刊 URL 见各节开头。以下内容五刊页面文字相同：

- 文件格式：Word 用 .doc/.docx，LaTeX 用 .tex；“A PDF is not an acceptable source file”。Word 文件须单栏，“Double-column formatting is only permitted for LaTeX submissions”。删除删除线和下划线，除非有科学含义。
- 指南页没有提到 elsarticle 模板，也没有“Your Paper Your Way”之类的任意格式首投说明，均标“指南未说明”。
- LaTeX（2026-12-17 补查）：Elsevier LaTeX 说明页 https://www.elsevier.com/researcher/author/policies-and-guidelines/latex-instructions 指向 elsarticle 文档类；CTAN https://ctan.org/pkg/elsarticle 显示版本 3.5（2026-01-09），许可 LPPL 1.3，TeX Live 与 MiKTeX 均自带。本技能的骨架：`templates/latex/tr-elsarticle/main.tex`；Word 骨架 `templates/word/TR_投稿骨架.docx`、`TR_标题页.docx`、`TR_Highlights.docx`。
- 参考文献格式：“This journal does not set strict requirements on reference formatting at submission”，任何样式只要前后一致即可，期刊样式在录用后校样阶段统一。必须含作者名、刊名/书名、题名、年份、卷号、文章号、页码，有 DOI 要写。“Every reference included must correspond to a real, existing source.”网页引用至少要有完整 URL 和访问日期。数据集引用前加 [dataset]。预印本须标明 “preprint” 或服务器名并给 DOI。（D 刊例外，见其节。）
- 图表：表格用可编辑文本，不能是图片；避免竖线和底纹。图件单独成文件，命名如 Figure_1。矢量图用 EPS/PDF（嵌入字体或转曲线）；照片 TIFF/JPG/PNG，最低 300 dpi（单栏宽至少 1063 像素，整页宽 2244 像素）；位图线条图最低 1000 dpi（单栏 3543 像素，整页 7480 像素）。不得提交分辨率过低、文字过小、或多图合并为一个文件的图。彩图：录用后提供可用彩图，线上显示彩色，要考虑色觉障碍可读性。
- 公式：用可编辑文本，不用图片；公式连续编号。附录公式、表、图用 A.1、B.1 格式。
- 作者贡献：“Corresponding authors are required to acknowledge co-author contributions using CRediT”（14 个角色清单见原页）。
- 利益冲突：“The declarations tool should always be completed”，在投稿系统的 declarations tool 填写，生成的 Word 文档在 “attach/upload files” 步骤上传；无利益冲突选 “I have nothing to declare.”，不需要签名。
- 资助：必须披露资助来源及资助方在研究设计、数据收集、分析、写作、投稿决定中的作用；无资助时写原文指定句 “This research did not receive any specific grant from funding agencies in the public, commercial, or not-for-profit sectors.”
- 生成式 AI 使用声明：使用 AI 工具须在投稿时、稿末参考文献前新设一节声明，标题 “Declaration of generative AI and AI-assisted technologies in the manuscript preparation process”，句式 “During the preparation of this work the author(s) used [NAME OF TOOL/SERVICE] to [REASON]. After using this tool/service, the author(s) reviewed and edited the content as needed and take(s) full responsibility for the content of the published article.” 语法、拼写、参考文献检查类基础工具不用声明；没用则 “you do not need to add a statement”。AI 不能列为作者。AI 图件规则：可用于流程图、概念图和可复现的数据可视化；不得创建或修改代表原始观测/实验数据的图像；用 AI 生图需在每个图注和总声明中披露。
- 数据可用性：见各节“Research data”。五刊均为 “Option B”：encouraged 存入数据仓库、引用并链接数据集；做不到则 “make a statement explaining why research data cannot be shared”。属鼓励而非强制（原文用 “encouraged”）。可同时向 Data in Brief 或 MethodsX 提交配套稿。
- 致谢：A、B、C、D 要求单独的 Acknowledgements 节，位于参考文献之前，不得放在标题页或脚注。E 刊例外，见其节。
- 其他硬性项：Submission declaration（未一稿多投）；通讯作者须唯一且标题页含其邮箱；作者名单录用后不得更改，投稿前须定稿；摘要中引用须给全；地图须注明 “map lines delineate study areas and do not necessarily depict accepted national boundaries.”，且只显示研究区域；机构名用全称或标准缩写；SI 单位（A 刊明确写；其余未见该条）；用美式或英式英语，不能混用；校样须 2 天内返回；视频每文件 150 MB、总计 1 GB 以内；补充材料投稿时一并提交，录用后原样上线，不排版。

---

## 1. Transportation Science（INFORMS）

主来源：
- 期刊投稿指南：https://pubsonline.informs.org/page/trsc/submission-guidelines
- INFORMS 通则：https://pubsonline.informs.org/authorportal/submission-guidelines
- 参考文献样式：https://pubsonline.informs.org/authorportal/reference-style-and-citation-examples
- 透明度与可复现性：https://pubsonline.informs.org/authorportal/research-transparency-and-reproducibility

下列各项未注明 URL 的，均出自期刊投稿指南页。

- 稿件类型：指南页只有 “Type, Title, & Abstract” 一步选择稿件类型，并区分常规投稿与 special issue；具体类型清单“指南未说明”。投稿时须选择 area（见 Area Mission Statements），并写 “a brief explanation of the paper’s fit with the suggested area” 和 “a brief statement of the paper’s contributions”。
- 篇幅：“Papers cannot exceed 35 pages, including all references, tables, and graphs, and 15 pages for the appendices, when formatted in the journal’s style.” 页数限制涵盖所有送审材料，包括补充文件；仅供读者获取、不参与评审的数据集和扩展结果不计。“Papers that are excessively long will be returned to authors before review.”
- 版式：1.5 倍行距，字号至少 11 磅，四边 1 英寸页边距，单栏。“Please do not use footnotes”（脚注内容并入正文括号）。
- 摘要：“not more than 300 words”，纯文本、尽量不含数学符号。鼓励结构化摘要：Problem definition / Methodology/results / Implications。
- 关键词：从 ScholarOne 提供的列表中选，用于描述理论和方法取向；关键词写在摘要下方。个数“指南未说明”。
- Highlights：指南未说明。图形摘要：指南未说明。
- 参考文献：作者-年份。“References should be listed alphabetically by author name”，文内如 (Norman 1977) 或 Norman (1977)。INFORMS 样式示例页：作者姓在前、名缩写无句点，格式如 “Flynn J, Gartska S Jr (1990) A dynamic inventory model with periodic auditing. Oper. Res. 38(6):1089–1103.”（参考文献样式页）。INFORMS Style Guide（搜索结果摘要，未打开全文）写有 TRSC 特例：三位及以下作者列全部姓氏，四位及以上用 “first surname followed by et al.”（https://pubsonline.informs.org/pb-assets/INFORMS_style_guide-1.7.pdf，版本 1.7，2020 年；仅见于搜索摘要，存疑）。
- 模板与格式：“Authors can write their manuscript using their preferred software as long as they can create a PDF that meets the above guidelines.” 即首次投稿接受任意软件，只要 PDF 符合版式。模板由期刊模板文件规定（“template file for Transportation Science”）。模板页 https://pubsonline.informs.org/authorportal/manuscript-templates-and-formatting-resources（2026-12-17 打开全文，页面注明 2026-09-01 更新）列出 Transportation Science 有 LaTeX 和 Word 两种模板，“use of the templates is generally not required for initial submission”，但 “strongly encouraged”；LaTeX 模板可 “automatically generate appropriately anonymized output for double-anonymous peer review”。https://pubsonline.informs.org/authorportal/latex-style-files 是专门的 LaTeX 下载页，只列 LaTeX，与前页不矛盾。录用后终稿须提交 Word 或 LaTeX（附 .bib）加作者生成的 PDF。
- LaTeX 模板细节（出自 INFORMS 的 Style-Instructions.pdf，经 MIT Sloan 镜像 https://mitsloan.mit.edu/sites/default/files/2025-08/Style-Instructions.pdf 的搜索摘要读到，未打开全文）：文档类 `informs4.cls`，期刊选项 `trsc`；`dblanonrev` 隐藏作者、致谢等生成双盲稿，`sglanonrev` 为单盲；“do not edit the LaTeX preamble”；模板 “for the exclusive purpose of submitting to an INFORMS journal”，未见允许再分发的许可，故本技能不收录类文件。
- 本技能的骨架：`templates/word/TS_投稿骨架.docx`、`TS_标题页.docx`，`templates/latex/ts-informs/body-skeleton.tex`。
- 图表：指南页只说 “Color figures will publish online in color but be converted to black and white for the print journal unless the authors agree to pay the additional expense associated with printing color.” 分辨率、格式要求“指南未说明”（搜索摘要见 Preparing Manuscript & Figure Files 页：https://pubsonline.informs.org/authorportal/preparing-manuscript-and-figure-files，图件单独成文件，未打开全文）。
- 盲审：“soft double-anonymous reviews”，“Please be sure to remove all author names and institutions on the title page of the manuscript.” “As a soft double anonymous process, authors may still post preprints online.” 允许投稿时上 arXiv（Working Papers 一节）。是否需要单独标题页：指南页仅要求删除标题页上的作者与机构；Preparing Manuscript 页（搜索摘要）列有 “Title Page” 与 “Main Manuscript（盲稿）” 为分开的文件类型，推断投稿时需分开准备，未经原文逐字确认。
- 声明与投稿系统（ScholarOne，六步）：Step 3 提交作者须提供 ORCID iD；Step 4 填 cover letter（审稿人看不到）、资助信息，并勾选伦理声明（是否曾投本刊及原稿号；未在别处投稿/发表；已披露利益冲突和重叠发表；版权将转让 INFORMS）。重投被拒稿须附详细解释；Step 6 必须查看系统生成的 PDF 校样。
- CRediT 作者贡献：指南页未说明。（INFORMS 另有 “Authorship & Contributor Roles” 页，本次未打开。）
- 数据可用性/代码：投稿指南页未写具体要求。INFORMS 透明度页（上述 URL）只说 “Several INFORMS journals maintain additional data disclosure…policies”，“Authors are responsible for reviewing and complying with all journal-specific requirements”，没有点名 Transportation Science。Preparing Manuscript 页（搜索摘要）列有 “Code/Data Disclosure Form”“Code/Data Replication Package”“Reproducibility Report” 等文件类型，并说文件类型因期刊而异；Transportation Science 是否适用，本次未能确认。
- 生成式 AI 声明：INFORMS Publication Ethics 页（搜索摘要，未打开全文，https://pubsonline.informs.org/authorportal/publication-ethics，2025-08-01 版）写 “Any use of generative AI tools … must be disclosed in the acknowledgements section, with details of the tool used and the nature of the assistance provided.” AI 不能作为作者；参考文献须自行核对原文。该页是 INFORMS 总政策，TS 指南页本身未提及。
- 利益冲突：Step 4 的伦理声明要求 “disclosed (in my cover letter and in any related submission questions) any possible perceived conflicts of interest”。
- 资助：在 Step 4 填写。
- Electronic Companion：指南页写的是录用后可提交 “online appendix (ie, electronic companion, or e-companion), in PDF format”，“E-companions are not copyedited”。投稿时并不强制要求；附录页数计入 15 页上限（见篇幅）。
- 其他：不得使用脚注；数学公式编号用括号并靠右页边；会议论文须满足 Proceedings Policy（实质性扩展，附原会议论文和 1 页扩展说明）；录用后 14 天内上传终稿，附签署的版权转让表和 editorial checklist；开放获取费用 $3,450（US）；彩色印刷需付费。

---

## 2. Transportation Research Part A: Policy and Practice（Elsevier）

来源：https://www.sciencedirect.com/journal/transportation-research-part-a-policy-and-practice/publish/guide-for-authors
Elsevier 通用项见上方通用说明。

- 稿件类型与篇幅：“A typical paper for this journal should be no more than 12k words; this limit includes abstract; main text; tables; figures; footnotes; acknowledgments; appendices; and references. Paper with more than 12k words will be accepted on an occasional basis, if the topic demands this length of treatment.”（同上）
- 摘要：“does not exceed 250 words”（同上）。
- 关键词：“1 to 7 keywords”，英文，避免含 “and” 或 “of” 的多词关键词（同上）。
- Highlights：“required … at submission”，3 到 5 条，每条最多 85 个字符含空格，单独的可编辑文件，文件名含 “highlights”（同上）。
- 图形摘要：“encouraged”（可选）。至少 1328 像素宽，最长边水平，13 cm 宽度下可读；偏好 TIFF、EPS、PDF 或 MS Office 文件，单独文件上传（同上）。
- 参考文献：投稿时样式不限但须一致；期刊样式录用后统一（同上）。本页未列出具体样式名称和示例，具体样式“指南未说明”。
- 盲审：“single anonymized review process”，即审稿人知道作者、作者不知审稿人（同上）。标题页（含作者信息）随稿件，无需匿名稿。
- 其他：该刊额外规定使用 SI 单位，其他单位须同时给出 SI 等价（同上，Units 一节）。

---

## 3. Transportation Research Part B: Methodological（Elsevier）

来源：https://www.sciencedirect.com/journal/transportation-research-part-b-methodological/publish/guide-for-authors
Elsevier 通用项见上方通用说明。

- 稿件类型与篇幅：指南页没有 Article types 一节，也没有字数或页数限制，“指南未说明”。
- 摘要：“does not exceed 250 words”（同上）。
- 关键词：“1 to 7 keywords”（同上）。
- Highlights：“required … at submission”，3 到 5 条，每条最多 85 字符含空格，单独可编辑文件，文件名含 “highlights”（同上）。
- 图形摘要：“encouraged”（可选），规格同 A 刊（同上）。
- 参考文献：样式不限但须一致，录用后统一（同上）。具体样式名“指南未说明”。
- 盲审：“single anonymized review process”（同上）。
- 其他：无额外期刊专属格式条目。

---

## 4. Transportation Research Part C: Emerging Technologies（Elsevier）

来源：https://www.sciencedirect.com/journal/transportation-research-part-c-emerging-technologies/publish/guide-for-authors
Elsevier 通用项见上方通用说明。

- 稿件类型：Research Paper 和 Overview Article 两类（同上，Article types）。Research Paper 须以 Introduction 开头（含动机、背景、目标），以 Conclusions 结尾，概括主要发现和（如适用）后续步骤。Overview Article 评审标准：(1) 系统综合该领域知识、指出现状并尽可能总结未来研究需求；(2) 作者须有该领域 “demonstrated record of research expertise (and excellence)”。篇幅限制“指南未说明”。
- 摘要：“does not exceed 250 words”（同上）。
- 关键词：“1 to 7 keywords”（同上）。
- Highlights：“required … at submission”，3 到 5 条，每条最多 85 字符含空格，单独可编辑文件，文件名含 “highlights”（同上）。
- 图形摘要：“encouraged”（可选），规格同 A 刊（同上）。
- 参考文献：样式不限但须一致，录用后统一（同上）。具体样式名“指南未说明”。
- 盲审：“single anonymized review process”（同上）。
- 其他：Aims and scope 中写明 “Special emphasis is given in open science initiatives and promoting the opening of large-scale datasets”（同上）。这是期刊倾向，数据共享在格式上仍按 Option B 鼓励而非强制。

---

## 5. Transportation Research Part D: Transport and Environment（Elsevier）

来源：https://www.sciencedirect.com/journal/transportation-research-part-d-transport-and-environment/publish/guide-for-authors
Elsevier 通用项见上方通用说明，以下为差异项。

- 稿件类型与篇幅：没有 Article types 一节，无字数/页数限制，“指南未说明”。
- 摘要：“does not exceed 150 words”（同上）。注意与另外四刊（250 词）不同。
- 关键词：“1 to 7 keywords”（同上）。
- Highlights：“encouraged”（可选，非必需），规格仍为 3 到 5 条、每条最多 85 字符含空格（同上）。
- 图形摘要：目录和正文均无 Graphical abstract 一节，“指南未说明”。
- 期刊专属条目（Journal specific information: Writing and formatting）：“Article titles should be 12 words or fewer. Do not use all caps for your title.” “Double space your text.” “Add page numbers.” “Do not add line numbers, which will be automatically generated by the system.”（同上）
- 正文结构：该刊有详细规定。Introduction 应 “Start your paper from a disciplinary perspective rather than a specific country”，写明目标和对文献的新贡献；Literature review 须批判性评述并包含近期交通研究；Material and methods 须足以让独立研究者复现，自填问卷数据须提供抽样方案、发放方式和管理方式；Conclusion 应含关键结果、政策含义、局限和未来研究建议（同上）。
- 参考文献：该刊给出明确样式（Reference style 一节）：文内为作者姓加年份，两位作者写两人，三位及以上 “first author’s name followed by ‘et al.’ and the year”；同一作者同年用 a、b、c 区分；列表按字母序再按年份；期刊名按 LTWA 缩写。示例格式如 “Van der Geer, J., Handgraaf, T., Lupton, R.A., 2020. The art of writing a scientific article. J. Sci. Commun. 163, 51–59. https://doi.org/…”（同上）。即为作者-年份制，Elsevier Harvard 类样式；页面未用 “Harvard” 或 “APA” 这类名称，样式名“指南未说明”。
- 盲审：“single anonymized review process”（同上）。
- 彩图：印刷版的彩色费用在录用并进入制作后通知（同上）。
- 数据：本次抓取的页面在 Research data 一节处被截断，仅见到 “…explaining why research data cannot be shared” 的末句，推断为与其他四刊一致的 Option B，未见完整原文。

---

## 6. Transportation Research Part E: Logistics and Transportation Review（Elsevier）

来源：https://www.sciencedirect.com/journal/transportation-research-part-e-logistics-and-transportation-review/publish/guide-for-authors
Elsevier 通用项见上方通用说明，以下为差异项。

- 稿件类型与篇幅：没有 Article types 一节，无字数/页数限制，“指南未说明”。
- 摘要：“does not exceed 250 words”（同上）。
- 关键词：“1 to 7 keywords”（同上）。
- Highlights：“required … at submission”，3 到 5 条，每条最多 85 字符含空格，单独可编辑文件，文件名含 “highlights”（同上）。
- 图形摘要：“encouraged”（可选），规格同 A 刊（同上）。
- 盲审：“double anonymized review process, meaning author identities are concealed from reviewers and vice versa.” 要求：标题页（含作者信息）和匿名稿（不含作者信息）“need to be submitted as separate files”。标题页除通用项外还须含：Acknowledgments（该刊致谢只放标题页，“do not add them as a footnote to your title, or anywhere else in your article”）、利益冲突声明（如未单独提交声明文件）、通讯作者完整地址加邮箱。匿名稿含正文、参考文献和表格，“manuscript and any supplementary materials do not contain any identifying information such as author names or affiliations, or acknowledgments.”（同上）。
- 参考文献：样式不限但须一致，录用后统一（同上）。具体样式名“指南未说明”。
- 其他：目录中该刊无独立的 Acknowledgements 小节，原因即致谢并入标题页。Aims and scope 写明接受多种研究方法（分析模型、实证、仿真、机器学习等），无方法限制。

---

## 未能获取或存疑

1. 打不开的页面：
   - WebFetch 对 https://www.sciencedirect.com/…/guide-for-authors 和 https://pubsonline.informs.org/page/trsc/submission-guidelines 均返回 HTTP 403，改用 Exa 抓取后拿到内容。
   - 以下 URL 返回 CRAWL_NOT_FOUND：https://pubsonline.informs.org/page/trsc/author-instructions、https://pubsonline.informs.org/page/trsc/styles-and-templates、https://pubsonline.informs.org/authorportal/ai-policy、https://pubsonline.informs.org/page/trsc/reference-style。
2. 只见于搜索结果摘要、未打开全文的 INFORMS 页面：latex-style-files、preparing-manuscript-and-figure-files、publication-ethics、INFORMS_style_guide-1.7.pdf、reviewer-guidelines、Style-Instructions.pdf。manuscript-templates-and-formatting-resources 已于 2026-12-17 打开全文：TS 有 LaTeX 和 Word 两种模板；latex-style-files 是专门的 LaTeX 页，所以只列 LaTeX，两页不矛盾。
3. Transportation Science 未获取：稿件类型清单、关键词个数、Highlights 与图形摘要（指南未写）、CRediT 要求、图件分辨率与格式、Transportation Science 是否有强制的代码/数据披露表或复现包（Preparing Manuscript 页只列通用文件类型）、Electronic Companion 是否强制（指南页只描述录用后上传，未写强制）。INFORMS Authorship & Contributor Roles 页、Originality 页未打开。
4. Elsevier 五刊：
   - TRB、TRD、TRE 无 Article types 或字数上限；TRC 无篇幅上限；均“指南未说明”。TRA 的 12k 词是 “typical” 而非硬上限。
   - 五刊指南页均未给出具体参考文献样式名和 LaTeX 模板（elsarticle）信息，也无 “Your Paper Your Way” 说明；这些在 Elsevier 其他页面（如 reference style 页、LaTeX 说明页）可能有，本次未查。
   - TRD 的 Research data 一节被抓取截断，Option B 为推断。
   - A、B、C、E 的 Reference style 具体示例未见（页面只给“样式不限”），仅 D 给出了明确的作者-年份示例。
5. 页面内容来自 Exa 抓取的快照，若与 ScienceDirect 实时页面不同，以后者为准。
