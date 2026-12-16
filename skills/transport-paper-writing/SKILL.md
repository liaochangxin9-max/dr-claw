---
name: transport-paper-writing
description: 交通期刊论文写稿总控：一句话贡献、论断—证据台账与实验矩阵、逐章按章节合同起草、审稿人视角自审与五遍修订、期刊多轮修回、Word/LaTeX 投稿骨架和格式定稿，面向 Transportation Science 与 Transportation Research Part A–E。在 Dr. Claw 写稿、投稿阶段的任务中使用；英文措辞交给 transport-academic-english，论证结构交给 nature-writing。
---

# 交通期刊写稿总控

本技能负责“怎么组织写稿、每节交付什么、按什么期刊格式交付”，具体的写作能力调用其他技能。

## 先读什么

1. 项目自己的规则（`AGENTS.md`、写作分册、术语表、决策记录）。已定的写法、术语和否决事项照用，与本技能冲突时以项目规则为准。
2. `.pipeline/docs/research_brief.json`：目标期刊（`meta.target_venue`）、章节计划（`sections.publication.chapter_plan`）、术语表位置。
3. 用户的写作指南 `~/.agents/guides/writing.md`，按其中的表格去写作知识库找与本章相关的材料。
4. 按任务读本技能的参考文件：

| 任务 | 读 |
|---|---|
| 开始写稿、补实验、结果变了 | `references/claim-evidence-matrix.md` |
| 起草或修改某一节 | `references/section-contracts.md` 中该节 |
| 投稿前自审、改稿、修回 | `references/review-and-revision.md` |
| 定格式、选模板 | `references/journal-formats.md` 目标期刊一节；`templates/README.md` |
| 投稿前最后核对 | `references/submission-checklist.md` |

## 写稿流程

0. **一句话贡献**：和作者确认新结论、凭什么成立、对谁有用（`section-contracts.md` 开头）。说不清就回到研究设计，不进入写稿。
1. **建台账**：建论断—证据台账和实验矩阵（`claim-evidence-matrix.md`）。实验节定稿前，正文必需的实验行都要收尾；之后每出一个结果先更新台账。
2. **选模板**：用 Word 写时从 `templates/word/` 复制对应期刊的骨架到项目的稿件位置（项目没规定时用 `Publication/paper/`）；用 LaTeX 时看 `templates/README.md`。
3. **逐章写作**（作者验收一章再写下一章，不并行起草多章）：
   - 定本章任务：本章要立的论点（对应台账中的论断编号）、依赖的前文结论、要用的图表和数据文件；
   - 备材料：前文摘要（已验收章节的论点，每章两三句）、术语表、本章合同（`section-contracts.md`）、写作知识库对应节；
   - 起草：结构和论证用 `nature-writing`；英文措辞、交通术语和期刊搭配用 `transport-academic-english`；
     写法要参照期刊时，查近年（约 2022 年起）TS、TR-B 等期刊的同类章节，注明“期刊做法：论文、年份、章节”；
   - 自查：本章合同的交付项都有；术语与术语表一致；数字与台账登记的结果文件一致；每条引用能回到原文；没有改动作者已定的内容；
   - 交付：本章全文、改动说明、自查结果，等作者验收。
4. **全文自审**：五分钟预读、反向大纲、交通审稿人常问清单、最多两轮自审循环（`review-and-revision.md`）。
5. **五遍修订**：准确、结构、论证、表达、终验（`review-and-revision.md`）。
6. **格式定稿与投稿**：按 `journal-formats.md` 目标期刊一节和 `submission-checklist.md` 逐项核对，结果写成清单：已满足、未满足、指南未说明。

## 引用

- 不凭记忆写引用，不手写参考文献条目。新引用先检索，再用 DOI 或至少两个来源确认存在，并回原文确认它说了被引的内容。
- 核对交给 `nature-ref-verifier`（逐条多源比对）或 `nature-academic-search`；查不到的留 `[待核实引用]` 标记并告诉作者，不用相似文献顶替。
- 投稿前全文做一次引用审计：文内引用与文末列表一一对应，无残留标记。

## 导师或合作者批注

- 逐条列出：批注原文、位置、拟修改、拟回复。
- 作者确认后再改正式稿。Word 稿保留批注和修订痕迹，不替作者接受修订。
- 每条处理结果都能在稿件中找到对应位置。

## 投稿与修回

- 投稿材料按 `submission-checklist.md` 准备；Elsevier 期刊的 Highlights 用 `templates/word/TR_Highlights.docx`。
- 审稿回复用 `nature-response`，按 `review-and-revision.md` 第六节建三栏对照表；回复中的每处修改都注明稿件位置。

## 不做的事

- 不凭记忆写期刊格式要求。`journal-formats.md` 没有的项，回官方作者指南查，并注明出处和查阅日期。
- 不编造引用、实验数字或结果；缺证据时降级论断或补实验，不靠措辞撑。
- 不在作者确认前改正式稿。
