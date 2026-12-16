# 投稿模板

## Word 骨架（`word/`，主用）

| 文件 | 用途 |
|---|---|
| `TS_投稿骨架.docx` | Transportation Science 匿名正文：Letter 纸、1 英寸页边距、11 磅、1.5 倍行距、单栏；结构化摘要三段标签；不用脚注的提示 |
| `TS_标题页.docx` | TS 作者信息、致谢、资助（与匿名正文分开） |
| `TR_投稿骨架.docx` | Elsevier TR-A–E 正文：A4、单栏、12 磅、双倍行距、页码；声明各节（CRediT、利益冲突、数据可用性、致谢、生成式 AI 声明）已按顺序放好 |
| `TR_标题页.docx` | Elsevier 标题页：作者、单位、唯一通讯作者及邮箱 |
| `TR_Highlights.docx` | Highlights：3–5 条，每条不超过 85 字符（含空格） |

- 骨架里的灰色斜体【…】是写作提示（引用 `../references/section-contracts.md` 的章节合同），写正文时删掉。
- 正文章节按“引言、综述、问题与模型、求解方法、数值实验、结论”排；实证类或综述类论文按需改节名。
- 版式数值出自 `../references/journal-formats.md`（2026-12-17 查阅的官方指南）。纸张尺寸和字体指南未写，是按常规定的。
- 重新生成：`python word/make_word_templates.py`（需要 python-docx）。改版式就改这个脚本，不手改 docx。
- TS 有 INFORMS 官方 Word 模板，首投不强制、建议定稿前换用：https://pubsonline.informs.org/authorportal/manuscript-templates-and-formatting-resources 。
  Elsevier 五刊首投接受作者自己的 Word 版式（单栏），这里的骨架即可直接用。

## LaTeX（`latex/`，备用）

- `tr-elsarticle/main.tex`：Elsevier 官方 elsarticle 文档类（LPPL 1.3，TeX Live 和 MiKTeX 自带），作者-年份引用；装好 TeX 后可直接编译。
- `ts-informs/body-skeleton.tex`：只有正文结构。INFORMS 的 `informs4.cls` 与 TRSC 模板注明仅供向 INFORMS 期刊投稿使用，未见允许再分发的许可，
  所以不放进仓库，请从上面的 INFORMS 页面下载模板包，把本骨架粘进官方模板的正文位置。匿名稿用 `\documentclass[trsc,dblanonrev]{informs4}`。
- 本机未装 TeX，两份 LaTeX 文件均未实际编译过。

## 与 Dr. Claw 自带模板的区别

Dr. Claw 的 `ml-paper-writing`、`ds-write` 带的是 NeurIPS、ICML、ACL 等机器学习和系统会议的 LaTeX 模板，交通期刊用不上，没有复制过来。
