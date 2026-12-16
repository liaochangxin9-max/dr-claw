"""生成交通期刊投稿用的 Word 骨架（.docx）。

用法：python make_word_templates.py [输出目录]   （默认输出到本脚本所在目录）
依赖：python-docx

版式数值出自 ../../references/journal-formats.md（2026-12-17 查阅的官方作者指南）：
- TS：单栏、1.5 倍行距、正文不小于 11 磅、四边 1 英寸、不用脚注、摘要不超过 300 词、
  鼓励结构化摘要（Problem definition / Methodology/results / Implications）、软双盲。
- Elsevier TR-A~E：Word 稿必须单栏；TR-E 明确要求双倍行距和页码、不加行号；
  Highlights 3-5 条、每条不超过 85 字符；生成式 AI 声明放在参考文献前单独一节。
标“推断”的是指南未写、本脚本按常规做法定的值（如纸张尺寸、字体）。
这些只是骨架，投稿前仍按官方模板和 submission-checklist.md 核对。
"""
from __future__ import annotations

import sys
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

HINT_COLOR = RGBColor(0x80, 0x80, 0x80)


def add_page_number_footer(section) -> None:
    p = section.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run()
    for tag, text in (("begin", None), (None, "PAGE"), ("end", None)):
        if tag:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), tag)
        else:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = text
        run._r.append(el)


def base_document(font_size: int, line_spacing: float, paper: str) -> Document:
    doc = Document()
    sec = doc.sections[0]
    if paper == "letter":  # 推断：INFORMS 为美国学会，按 Letter 纸
        sec.page_width, sec.page_height = Inches(8.5), Inches(11)
    else:  # A4
        sec.page_width, sec.page_height = Inches(8.27), Inches(11.69)
    for side in ("left_margin", "right_margin", "top_margin", "bottom_margin"):
        setattr(sec, side, Inches(1))
    normal = doc.styles["Normal"]
    normal.font.name = "Times New Roman"  # 推断：指南未规定字体
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")
    normal.font.size = Pt(font_size)
    normal.paragraph_format.line_spacing = line_spacing
    normal.paragraph_format.space_after = Pt(0)
    for name, size in (("Title", 16), ("Heading 1", 13), ("Heading 2", 12), ("Heading 3", font_size)):
        st = doc.styles[name]
        st.font.name = "Times New Roman"
        st.font.size = Pt(size)
        st.font.color.rgb = RGBColor(0, 0, 0)
    add_page_number_footer(sec)
    return doc


def hint(doc: Document, text: str) -> None:
    """灰色提示行：写作时删除。"""
    p = doc.add_paragraph()
    r = p.add_run(f"【{text}】")
    r.font.color.rgb = HINT_COLOR
    r.italic = True


def body_sections(doc: Document, sections: list[tuple[str, list[str], str]]) -> None:
    for heading, subs, contract in sections:
        doc.add_heading(heading, level=1)
        hint(doc, contract)
        for sub in subs:
            doc.add_heading(sub, level=2)
            doc.add_paragraph("")


CORE_SECTIONS = [
    ("1 Introduction",
     ["1.1 Background and motivation", "1.2 Research gap", "1.3 Contributions and paper organization"],
     "引言合同：现实问题与规模→既有做法及其后果→缺口（落在具体假设或后果上）→本文做法→2–4 条贡献→结构段。"
     "见 section-contracts.md「引言」与写作知识库 写作惯例.md「选题与问题」「引言与文献综述」"),
    ("2 Literature Review",
     ["2.1 Stream one", "2.2 Stream two", "2.3 Summary and positioning"],
     "综述合同：按研究脉络分节，每节末点出不足并回扣本文；可用多维对比表把本文放末行；单独点名最相近前作并写明差别"),
    ("3 Problem Description and Model",
     ["3.1 System description", "3.2 Assumptions", "3.3 Formulation", "3.4 Model properties"],
     "模型合同：先用概念图讲清系统；假设逐条带依据并写明在哪里放松或检验；符号表；命题直觉留正文、长证明进附录"),
    ("4 Solution Method",
     ["4.1 Overview", "4.2 Algorithm", "4.3 Complexity and convergence"],
     "方法合同：先论证为何不直接用求解器；算法步骤可复现；给出复杂度或收敛性；无需专门算法时可并入第 3 节"),
    ("5 Numerical Experiments",
     ["5.1 Experimental setup and data", "5.2 Benchmark comparison", "5.3 Case study",
      "5.4 Sensitivity analysis", "5.5 Managerial insights"],
     "实验合同：每个小节对应论断-证据矩阵（claim-evidence-matrix.md）中的一行；写明参数来源、基准方案、算例规模、"
     "求解器与时限、重复次数；先写发现再引图表"),
    ("6 Conclusions",
     ["6.1 Main findings", "6.2 Limitations and future research"],
     "结论合同：回答引言提出的研究问题，不引入新结果；局限对应具体假设；未来研究具体可做"),
]


def ts_manuscript(out: Path) -> None:
    doc = base_document(font_size=11, line_spacing=1.5, paper="letter")
    hint(doc, "Transportation Science 匿名正文骨架。TS 为软双盲：本文件不写作者姓名、单位、致谢；"
              "作者信息放在 TS_标题页.docx。版式：单栏、1.5 倍行距、≥11 磅、四边 1 英寸、不用脚注（内容并入正文括号）。"
              "篇幅：按期刊样式正文≤35 页（含参考文献、表、图），附录≤15 页。INFORMS 官方 Word/LaTeX 模板见 "
              "https://pubsonline.informs.org/authorportal/manuscript-templates-and-formatting-resources ，"
              "首投不强制，建议定稿前换用。灰色提示写作时删除。")
    doc.add_paragraph("Manuscript Title", style="Title")
    doc.add_heading("Abstract", level=1)
    hint(doc, "≤300 词，纯文本，尽量不含数学符号。TS 鼓励结构化摘要，三段标签如下")
    for label in ("Problem definition:", "Methodology/results:", "Implications:"):
        p = doc.add_paragraph()
        p.add_run(label + " ").bold = True
    p = doc.add_paragraph()
    p.add_run("Keywords: ").bold = True
    hint(doc, "关键词从 ScholarOne 提供的列表中选，写在摘要下方")
    body_sections(doc, CORE_SECTIONS)
    doc.add_heading("Acknowledgments", level=1)
    hint(doc, "匿名稿中删去或留空；INFORMS 要求生成式 AI 使用情况写在致谢中（以投稿时官方政策为准）")
    doc.add_heading("References", level=1)
    hint(doc, "作者-年份，按作者姓氏字母排序，文内 (Norman 1977) 或 Norman (1977)。INFORMS 样式例："
              "Flynn J, Gartska S Jr (1990) A dynamic inventory model with periodic auditing. Oper. Res. 38(6):1089–1103.")
    doc.add_section(WD_SECTION.NEW_PAGE)
    doc.add_heading("Appendix A. Proofs", level=1)
    hint(doc, "附录公式、表、图编号用 A.1 格式；附录计入 15 页上限；录用后可另交 e-companion（PDF，不编辑）")
    doc.save(out / "TS_投稿骨架.docx")


def ts_title_page(out: Path) -> None:
    doc = base_document(font_size=11, line_spacing=1.5, paper="letter")
    hint(doc, "TS 标题页（与匿名正文分开提交；指南要求删除正文标题页上的作者和单位，分文件提交为推断，投稿时以 ScholarOne 文件类型为准）")
    doc.add_paragraph("Manuscript Title", style="Title")
    for line in ("Author One, Affiliation, City, Country, email",
                 "Author Two, Affiliation, City, Country, email",
                 "Corresponding author: name, email",
                 "ORCID of submitting author:"):
        doc.add_paragraph(line)
    doc.add_heading("Acknowledgments", level=1)
    doc.add_heading("Funding", level=1)
    doc.save(out / "TS_标题页.docx")


def tr_manuscript(out: Path) -> None:
    doc = base_document(font_size=12, line_spacing=2.0, paper="a4")
    hint(doc, "Elsevier Transportation Research Part A–E 正文骨架。Word 稿必须单栏。"
              "双倍行距、页码、不加行号为 TR-E 明确要求，其他四刊未规定，沿用即可。"
              "盲审：TR-E 双盲（本文件不写作者信息，用 TR_标题页.docx）；TR-A/B/C/D 单盲，可把标题页内容并回首页。"
              "篇幅与摘要：TR-A/B/C/E 摘要≤250 词，TR-D≤150 词；TR-B/C 等刊有字数上限，见 journal-formats.md。灰色提示写作时删除。")
    doc.add_paragraph("Manuscript Title", style="Title")
    hint(doc, "TR-E 要求标题≤12 词、不全大写")
    doc.add_heading("Abstract", level=1)
    hint(doc, "一段式；摘要中引用须写全；字数见上")
    p = doc.add_paragraph()
    p.add_run("Keywords: ").bold = True
    hint(doc, "1–7 个英文关键词，避免含 and、of 的多词关键词")
    body_sections(doc, CORE_SECTIONS)
    tail = [
        ("CRediT authorship contribution statement", "通讯作者用 CRediT 角色列出各作者贡献；双盲时放标题页"),
        ("Declaration of competing interest", "在投稿系统 declarations tool 生成；无利益冲突选 I have nothing to declare."),
        ("Data availability", "鼓励存入数据仓库并引用；不能共享时说明原因"),
        ("Acknowledgements", "A/B/C/D 要求单独一节、位于参考文献前，不放标题页或脚注；E 刊例外见 journal-formats.md；"
                             "资助须写明；无资助用指定句：This research did not receive any specific grant from funding agencies "
                             "in the public, commercial, or not-for-profit sectors."),
        ("Declaration of generative AI and AI-assisted technologies in the manuscript preparation process",
         "用过生成式 AI 时在参考文献前单设本节，句式：During the preparation of this work the author(s) used [NAME OF TOOL/SERVICE] "
         "to [REASON]. After using this tool/service, the author(s) reviewed and edited the content as needed and take(s) "
         "full responsibility for the content of the published article. 只用语法拼写检查则不需要，删去本节"),
        ("References", "投稿时不强制样式，前后一致即可；须含作者、题名、刊名、年份、卷、文章号或页码，有 DOI 写 DOI；"
                       "每条必须真实存在；数据集引用前加 [dataset]"),
    ]
    for heading, note in tail:
        doc.add_heading(heading, level=1)
        hint(doc, note)
    doc.add_section(WD_SECTION.NEW_PAGE)
    doc.add_heading("Appendix A.", level=1)
    hint(doc, "附录公式、表、图编号用 A.1、B.1 格式")
    doc.save(out / "TR_投稿骨架.docx")


def tr_title_page(out: Path) -> None:
    doc = base_document(font_size=12, line_spacing=2.0, paper="a4")
    hint(doc, "Elsevier 标题页：通讯作者唯一，须含其邮箱；作者名单录用后不能改，投稿前定稿；机构用全称")
    doc.add_paragraph("Manuscript Title", style="Title")
    for line in ("Author One a,*, Author Two b",
                 "a Department, University, City, Postcode, Country",
                 "b Department, University, City, Postcode, Country",
                 "* Corresponding author. E-mail address:"):
        doc.add_paragraph(line)
    doc.save(out / "TR_标题页.docx")


def tr_highlights(out: Path) -> None:
    doc = base_document(font_size=12, line_spacing=1.5, paper="a4")
    hint(doc, "Highlights：TR-A/B/C/E 必需、TR-D 鼓励；3–5 条，每条≤85 字符（含空格），单独文件提交。"
              "写结果和贡献，不写背景；字符数用 Word 字数统计中的“字符数（计空格）”核对")
    doc.add_heading("Highlights", level=1)
    for _ in range(5):
        doc.add_paragraph("", style="List Bullet")
    doc.save(out / "TR_Highlights.docx")


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent
    out.mkdir(parents=True, exist_ok=True)
    for build in (ts_manuscript, ts_title_page, tr_manuscript, tr_title_page, tr_highlights):
        build(out)
    print("written:", ", ".join(sorted(p.name for p in out.glob("*.docx"))))


if __name__ == "__main__":
    main()
