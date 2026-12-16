"""Generate the three transport research templates for Dr. Claw.

Usage: python gen_templates.py <output_dir>
"""
import io
import json
import os
import sys

OUT = sys.argv[1]


def f(key, label, stage, placeholder, array=False):
    item = {"key": key, "label": label, "path": f"sections.{stage}.{key}", "placeholder": placeholder}
    if array:
        item["type"] = "array"
    return item


def bp(id_, title, desc, task_type, skills, acceptance, evidence="实测"):
    return {
        "id": id_,
        "title": title,
        "description": desc,
        "taskType": task_type,
        "recommended_skills": skills,
        "acceptance": acceptance,
        "evidence_required": evidence,
    }


META = [
    {"key": "title", "label": "论文题目", "path": "meta.title", "placeholder": "可先写暂定题目"},
    {"key": "lead_author", "label": "第一作者", "path": "meta.lead_author", "placeholder": "可不填"},
    {"key": "target_venue", "label": "目标期刊", "path": "meta.target_venue", "placeholder": "如 Transportation Science、TR-B、TR-C"},
]


def common_sections(ph):
    """ph: dict of placeholder overrides keyed by field key."""
    p = lambda k, d: ph.get(k, d)
    return {
        "survey": [
            f("literature_scope", "检索范围", "survey", p("literature_scope", "检索的期刊、年份、关键词和纳入标准")),
            f("key_references", "核心文献", "survey", p("key_references", "每行一篇：作者（年份）题目，最好附 DOI"), True),
            f("synthesis_summary", "文献综述要点", "survey", p("synthesis_summary", "主流做法、分歧和尚未解决的问题")),
            f("open_gaps", "研究空白", "survey", p("open_gaps", "每行一条"), True),
        ],
        "ideation": [
            f("research_goal", "研究问题与预期贡献", "ideation", p("research_goal", "本文要回答什么问题，预期贡献是什么")),
            f("problem_framing", "与已有研究的区别", "ideation", p("problem_framing", "和最接近的几篇文献相比，本文新在哪里")),
            f("research_questions", "具体研究问题", "ideation", p("research_questions", "每行一个"), True),
            f("study_area", "研究对象或研究区域", "ideation", p("study_area", "如理想一维走廊、某城市公交网络")),
            f("data_sources", "数据与参数来源", "ideation", p("data_sources", "每行一个来源，如 Vuchic (2007) 表 3.1、某市智能卡数据"), True),
            f("indicator_system", "评价指标", "ideation", p("indicator_system", "每行一个，如广义出行时间、运营成本"), True),
            f("method_family", "方法类型", "ideation", p("method_family", "解析模型 / 优化 / 仿真 / 计量 / 机器学习")),
            f("success_criteria", "完成标准", "ideation", p("success_criteria", "每行一条，怎样算这项研究做成了"), True),
        ],
        "experiment": [
            f("hypothesis_or_validation_goal", "要验证的结论", "experiment", p("hypothesis_or_validation_goal", "计算或分析要说明什么")),
            f("dataset_or_data_source", "数据与参数口径", "experiment", p("dataset_or_data_source", "参数取值、单位、来源；锁定后修改须作者同意")),
            f("method_or_protocol", "模型与计算流程", "experiment", p("method_or_protocol", "模型、求解或估计方法、计算步骤")),
            f("benchmarks_or_baselines", "基准与对照", "experiment", p("benchmarks_or_baselines", "解析解、经典公式、已有研究结果或对照方案")),
            f("sensitivity_plan", "敏感性分析", "experiment", p("sensitivity_plan", "改变哪些参数，范围多大")),
            f("solver_and_compute", "求解器与计算资源", "experiment", p("solver_and_compute", "Python 包、Gurobi/CPLEX 许可、预计运行时长")),
            f("evaluation_plan", "结果核对方式", "experiment", p("evaluation_plan", "图表、指标，以及怎样核对结果正确")),
        ],
        "publication": [
            f("paper_outline", "论文提纲", "publication", p("paper_outline", "各章标题和每章的核心论点")),
            f("chapter_plan", "逐章写作计划", "publication", p("chapter_plan", "每行一章：章节、要点、依赖的前文"), True),
            f("terminology_list", "术语表位置", "publication", p("terminology_list", "术语表文件路径，或直接列出关键术语的中英文")),
            f("figures_tables_plan", "图表计划", "publication", p("figures_tables_plan", "每张图表要说明什么，数据来自哪里")),
            f("artifact_plan", "代码与复算材料", "publication", p("artifact_plan", "代码、数据和运行命令放在哪里")),
            f("submission_checklist", "投稿检查项", "publication", p("submission_checklist", "每行一项"), True),
        ],
        "promotion": [
            f("cover_letter_plan", "投稿信要点", "promotion", p("cover_letter_plan", "向编辑说明的贡献和适配理由")),
            f("reviewer_response_plan", "审稿回复计划", "promotion", p("reviewer_response_plan", "审稿意见文件位置和回复原则")),
            f("slide_outline", "学术汇报提纲", "promotion", p("slide_outline", "汇报场合、时长和每页要点")),
        ],
    }


PROMOTION_STAGE = {
    "required_elements": [],
    "optional_elements": [
        "sections.promotion.cover_letter_plan",
        "sections.promotion.reviewer_response_plan",
        "sections.promotion.slide_outline",
    ],
    "quality_gate": [
        "投稿材料齐全，逐项符合目标期刊作者指南",
        "每条审稿意见都有回复，回复中的修改都能在稿件里找到",
    ],
    "task_blueprints": [
        bp("promotion_submission_package", "准备投稿材料",
           "按目标期刊作者指南准备 cover letter、声明（利益冲突、数据可用性、生成式 AI 使用等）和投稿系统所需信息。",
           "delivery", ["transport-paper-writing", "nature-paper2word"],
           "对照 transport-paper-writing 的期刊格式与投稿清单逐项核对，列出未完成项"),
        bp("promotion_reviewer_response", "逐条回复审稿意见并修回",
           "整理审稿意见，逐条拟回复和修改方案，作者确认后再改稿；回复中注明修改位置。",
           "writing", ["nature-response", "academic-research-suite"],
           "每条意见都有回复和稿件中的修改位置；不同意的意见给出有文献或结果支撑的理由"),
        bp("promotion_talk_slides", "制作学术汇报 PPT",
           "按汇报场合和时长，把论文的问题、方法、核心图和结论改成汇报页面与讲稿。",
           "scripting", ["nature-paper2ppt"],
           "每页图表来自论文正式图源，页数与时长匹配"),
    ],
    "recommended_skills": ["nature-response", "academic-research-suite"],
}


def publication_stage(extra_gate):
    return {
        "required_elements": ["sections.publication.paper_outline"],
        "optional_elements": [
            "sections.publication.chapter_plan",
            "sections.publication.terminology_list",
            "sections.publication.figures_tables_plan",
            "sections.publication.artifact_plan",
            "sections.publication.submission_checklist",
        ],
        "quality_gate": [
            "逐章验收：章节之间论点衔接，术语与术语表一致",
            "每条引用回原文核对，正文数字与结果文件一致",
            "论断台账中写进摘要和贡献的论断均有证据位置，正文必需的实验行已收尾",
            extra_gate,
        ],
        "task_blueprints": [
            bp("publication_claim_ledger", "确认一句话贡献，建论断—证据台账",
               "和作者确认新结论、凭什么成立、对谁有用；按 transport-paper-writing 的 claim-evidence-matrix 建论断台账和实验矩阵，"
               "从 templates/word 复制目标期刊的投稿骨架到稿件位置。",
               "writing", ["transport-paper-writing"],
               "一句话贡献经作者确认；每条拟写进摘要和贡献的论断都有证据位置或标明待补实验；正文必需的实验行状态明确"),
            bp("publication_chapter_drafting", "逐章起草或修改论文",
               "按逐章写作计划和章节合同（section-contracts）写稿：每章附前文摘要和术语表，一章经作者验收后再写下一章。动笔前查写作知识库和近年同类期刊的写法。",
               "writing", ["transport-paper-writing", "nature-writing"],
               "每章交付时附：本章论点、与前文的衔接、使用的术语；作者验收后才进入下一章"),
            bp("publication_language_terms", "英文表达与术语核对",
               "按目标期刊风格润色英文，核对交通术语和搭配，去掉模板化表达。",
               "writing", ["transport-academic-english", "nature-polishing", "humanizer"],
               "术语与术语表一致；改动不改变事实、数字和确定程度"),
            bp("publication_verification", "引用、数字与图表核对",
               "逐条核对参考文献信息与原文，核对正文数字与结果文件一致，核对图表编号和引用。",
               "analysis", ["nature-ref-verifier", "nature-citation"],
               "给出核对清单：已核对、有出入、无法核对三类，各附证据"),
            bp("publication_internal_review", "导师或合作者审阅与模拟审稿",
               "整理导师或合作者批注，逐条拟修改与回复，作者确认后再改正式稿；按 review-and-revision 做五分钟预读、反向大纲和最多两轮模拟审稿。",
               "analysis", ["nature-reviewer", "academic-research-suite"],
               "每条批注有处理结果；模拟审稿意见区分采纳、不采纳及理由"),
            bp("publication_journal_format", "按目标期刊格式定稿",
               "按目标期刊作者指南调整结构、篇幅、图表、参考文献格式和必需的附加材料。",
               "writing", ["transport-paper-writing"],
               "对照期刊格式要求逐项核对，注明依据的作者指南版本或查阅日期"),
        ],
        "recommended_skills": ["transport-paper-writing", "nature-writing", "transport-academic-english"],
    }


def survey_stage(gates, blueprints):
    return {
        "required_elements": ["sections.survey.literature_scope"],
        "optional_elements": [
            "sections.survey.key_references",
            "sections.survey.synthesis_summary",
            "sections.survey.open_gaps",
        ],
        "quality_gate": gates,
        "task_blueprints": blueprints,
        "recommended_skills": ["academic-research-suite", "nature-academic-search", "nature-literature-pipeline"],
    }


IDEATION_OPTIONAL = [
    "sections.ideation.research_questions",
    "sections.ideation.study_area",
    "sections.ideation.data_sources",
    "sections.ideation.indicator_system",
    "sections.ideation.method_family",
    "sections.ideation.success_criteria",
]

EXPERIMENT_OPTIONAL = [
    "sections.experiment.hypothesis_or_validation_goal",
    "sections.experiment.dataset_or_data_source",
    "sections.experiment.benchmarks_or_baselines",
    "sections.experiment.sensitivity_plan",
    "sections.experiment.solver_and_compute",
]


def template(id_, name, desc, sections, stages):
    return {
        "id": id_,
        "name": name,
        "description": desc,
        "domain": "transport-research",
        "category": "transport-research",
        "format": "research-brief-json",
        "fileName": "research_brief.json",
        "metaFields": META,
        "sectionFields": sections,
        "pipeline": {"version": "1.1", "mode": "idea", "stages": stages},
    }


# ---------------------------------------------------------------- analytical / optimization
analytical = template(
    "transport-analytical-optimization",
    "交通研究 · 解析与优化模型",
    "连续近似、网络设计、运营优化、均衡模型等以建模和数值分析为主的研究",
    common_sections({
        "literature_scope": "如：TS、TR-B 近十年关于公交站距、走廊设计的连续近似与优化研究",
        "method_family": "如：连续近似解析模型 + 数值搜索",
        "benchmarks_or_baselines": "如：经典平方根站距公式、单一方式最优解、Daganzo 解析基准",
    }),
    {
        "survey": survey_stage(
            ["文献按建模路线（连续近似、离散优化、仿真、均衡）归类，每篇可回查原文",
             "研究空白有文献证据，并说明本文模型如何切入"],
            [
                bp("analytical_literature_map", "按建模路线梳理核心文献",
                   "检索近年 TS、TR-B 等期刊的相关研究，按建模路线和研究对象归类，整理成文献对照表（作者、年份、模型、目标函数、主要结论）。",
                   "exploration", ["nature-academic-search", "nature-literature-pipeline"],
                   "每篇文献有 DOI 或可回查链接；对照表列出模型设定和结论出处，不编造文献"),
                bp("analytical_gap_synthesis", "提炼研究空白与本文切入点",
                   "比较已有模型的设定差异，找出没有被处理的问题，写出本文的切入点。",
                   "analysis", ["academic-research-suite", "nature-paper-card"],
                   "每个空白至少两篇文献支撑；切入点与最接近的 3 至 5 篇文献逐一对比"),
            ]),
        "ideation": {
            "required_elements": ["sections.ideation.research_goal", "sections.ideation.problem_framing"],
            "optional_elements": IDEATION_OPTIONAL,
            "quality_gate": [
                "决策变量、目标函数和约束写清楚，每条关键假设有理由和期刊先例",
                "参数表含取值、单位和来源，锁定后修改须作者同意",
            ],
            "task_blueprints": [
                bp("analytical_model_setting", "确定建模设定与关键假设",
                   "明确研究对象（走廊或网络）、出行需求设定、决策变量、目标函数（如广义出行时间）和约束；每条假设对照近年顶刊同类设定。",
                   "analysis", ["academic-research-suite", "grilling"],
                   "每条假设写出理由和期刊先例（论文、年份、章节）"),
                bp("analytical_parameters", "锁定参数与数据来源",
                   "整理参数表：取值、单位、来源；说明为什么选这套参数而不是其他方案。",
                   "exploration", ["academic-research-suite"],
                   "每个参数有来源出处；作者确认后记入决策记录"),
                bp("analytical_novelty", "核对创新性与贡献表述",
                   "和最接近的已有研究逐项对比，写出不超过 3 条贡献。",
                   "analysis", ["aris-novelty-check"],
                   "每条贡献都能指出与哪篇文献的具体区别"),
            ],
            "recommended_skills": ["inno-pipeline-planner", "academic-research-suite"],
        },
        "experiment": {
            "required_elements": ["sections.experiment.method_or_protocol", "sections.experiment.evaluation_plan"],
            "optional_elements": EXPERIMENT_OPTIONAL,
            "quality_gate": [
                "模型实现通过解析基准或极端情形核对",
                "正式图源来自正式批次，探索结果不作论文图源",
                "每条结论对应图号和结果文件，异常点有解释或标为待查",
            ],
            "task_blueprints": [
                bp("analytical_implementation", "实现模型与求解程序",
                   "实现模型和求解或搜索程序，写单元测试；用解析解、经典公式或极端情形核对实现正确。",
                   "implementation", ["inno-experiment-dev", "inno-code-survey"],
                   "至少一项基准核对通过；记录运行命令和测试结果"),
                bp("analytical_formal_runs", "正式批次计算与出图",
                   "固定样本规模和参数，按批次目录输出结果和图件；记录运行命令、参数和输出位置。",
                   "implementation", ["inno-experiment-dev", "nature-figure", "nature-experiment-log"],
                   "图件可由记录的命令复现；批次目录与决策记录对应"),
                bp("analytical_result_analysis", "结果分析与机理解释",
                   "先看图再描述；新结果先与旧结果对比；解释趋势背后的机理，结论只写趋势。",
                   "analysis", ["inno-experiment-analysis", "aris-result-to-claim"],
                   "每条结论对应图号和数据文件；异常点有解释或标为待查"),
                bp("analytical_sensitivity", "敏感性分析",
                   "按敏感性计划改变关键参数，检查结论是否稳定，说明适用范围。",
                   "analysis", ["nature-statistics", "inno-experiment-analysis"],
                   "列出参数范围和结论是否改变；不稳定的结论标出边界"),
            ],
            "recommended_skills": ["inno-experiment-dev", "nature-experiment-log"],
        },
        "publication": publication_stage("模型、公式编号和参数表与代码一致"),
        "promotion": PROMOTION_STAGE,
    },
)

# ---------------------------------------------------------------- empirical data
empirical = template(
    "transport-empirical-data",
    "交通研究 · 实证数据分析",
    "基于智能卡、AVL/GPS、OD、调查等数据，用计量或机器学习方法做实证分析的研究",
    common_sections({
        "literature_scope": "如：TR-A、TR-C、TR-D 近十年关于公交客流与建成环境的实证研究",
        "study_area": "如：某市地铁网络，研究时段",
        "data_sources": "每行一个：数据名称、时段、样本量、获取方式",
        "method_family": "如：面板回归、空间计量、可解释机器学习",
        "method_or_protocol": "数据清洗规则、变量构造、模型设定和估计方法",
        "benchmarks_or_baselines": "对照模型或已有研究的估计结果",
        "sensitivity_plan": "稳健性检验：替换变量、子样本、不同模型设定",
    }),
    {
        "survey": survey_stage(
            ["文献按研究问题、数据类型和方法归类，每篇可回查原文",
             "研究空白有文献证据，并说明本文数据或方法的增量"],
            [
                bp("empirical_literature_map", "按研究问题与数据类型梳理文献",
                   "检索近年交通期刊的相关实证研究，按研究问题、数据类型、方法和主要发现归类，整理成文献对照表。",
                   "exploration", ["nature-academic-search", "nature-literature-pipeline"],
                   "每篇文献有 DOI 或可回查链接；主要发现注明出处位置"),
                bp("empirical_gap_synthesis", "提炼研究空白与本文增量",
                   "比较已有研究的数据、方法和结论差异，写出本文的切入点和增量。",
                   "analysis", ["academic-research-suite", "nature-paper-card"],
                   "每个空白至少两篇文献支撑"),
            ]),
        "ideation": {
            "required_elements": ["sections.ideation.research_goal", "sections.ideation.data_sources"],
            "optional_elements": [x for x in IDEATION_OPTIONAL if x != "sections.ideation.data_sources"] + ["sections.ideation.problem_framing"],
            "quality_gate": [
                "研究问题、假设和变量定义一一对应",
                "数据来源、时段、样本量和使用限制写清楚",
            ],
            "task_blueprints": [
                bp("empirical_hypotheses", "确定研究假设与变量体系",
                   "写出研究假设，定义因变量、自变量和控制变量，说明每个变量的理论依据和文献来源。",
                   "analysis", ["academic-research-suite", "grilling"],
                   "每个假设对应可检验的变量；变量定义有文献依据"),
                bp("empirical_data_plan", "确认数据可得性与使用限制",
                   "核对数据字段、时段、样本量、缺失情况和使用许可，写出数据说明。",
                   "exploration", ["nature-data"],
                   "数据说明列出来源、时段、样本量和限制；不虚构数据统计量"),
            ],
            "recommended_skills": ["inno-pipeline-planner", "academic-research-suite"],
        },
        "experiment": {
            "required_elements": ["sections.experiment.method_or_protocol", "sections.experiment.evaluation_plan"],
            "optional_elements": EXPERIMENT_OPTIONAL,
            "quality_gate": [
                "数据清洗规则可复现，清洗前后样本量有记录",
                "模型设定、估计结果和稳健性检验都可由记录的脚本复现",
                "每条结论对应表图编号和结果文件",
            ],
            "task_blueprints": [
                bp("empirical_cleaning", "数据清洗与变量构造",
                   "按清洗规则处理数据，构造变量，记录每一步的样本量变化。",
                   "implementation", ["inno-experiment-dev", "nature-experiment-log"],
                   "清洗脚本可复现；样本量变化表完整"),
                bp("empirical_descriptive", "描述统计与初步分析",
                   "输出描述统计表和关键变量分布图，检查异常值和共线性。",
                   "analysis", ["nature-statistics", "nature-figure"],
                   "统计量全部由脚本从数据算出，不手填"),
                bp("empirical_estimation", "模型估计与稳健性检验",
                   "估计主模型，再按稳健性计划做替换变量、子样本或不同设定的检验。",
                   "implementation", ["inno-experiment-dev", "nature-statistics"],
                   "报告系数、标准误和样本量；稳健性结果与主结果对照"),
                bp("empirical_interpretation", "结果解释与政策含义",
                   "解释估计结果的方向、大小和机制，区分相关与因果，写出政策含义的适用边界。",
                   "analysis", ["inno-experiment-analysis", "aris-result-to-claim"],
                   "每条结论对应表图编号；因果表述有识别策略支撑"),
            ],
            "recommended_skills": ["inno-experiment-dev", "nature-statistics"],
        },
        "publication": publication_stage("数据可用性声明与实际数据使用限制一致"),
        "promotion": PROMOTION_STAGE,
    },
)

# ---------------------------------------------------------------- review
review = template(
    "transport-review",
    "交通研究 · 综述",
    "系统综述、范围综述或研究议程类论文",
    common_sections({
        "literature_scope": "数据库、检索式、年份范围、纳入与排除标准",
        "key_references": "种子文献，每行一篇",
        "research_goal": "综述要回答的问题和面向的读者",
        "problem_framing": "与已有综述的区别",
        "method_family": "系统综述 / 范围综述 / 文献计量",
        "dataset_or_data_source": "纳入文献清单和编码表的位置",
        "method_or_protocol": "筛选流程、编码维度和综合方法",
        "evaluation_plan": "编码一致性检查方式、PRISMA 流程图",
    }),
    {
        "survey": survey_stage(
            ["检索式、数据库和纳入排除标准写清楚，可由他人复现",
             "筛选过程有记录，排除理由可查"],
            [
                bp("review_search_protocol", "制定检索与筛选方案",
                   "确定数据库、检索式、年份范围和纳入排除标准，写成可复现的检索方案。",
                   "exploration", ["academic-research-suite", "nature-academic-search"],
                   "检索方案可由他人复现；记录检索日期和命中数"),
                bp("review_screening", "文献筛选",
                   "按纳入排除标准做题目摘要筛选和全文筛选，记录每篇的排除理由。",
                   "analysis", ["academic-research-suite"],
                   "筛选记录完整，可生成 PRISMA 流程图的各项计数"),
            ]),
        "ideation": {
            "required_elements": ["sections.ideation.research_goal", "sections.ideation.problem_framing"],
            "optional_elements": IDEATION_OPTIONAL,
            "quality_gate": [
                "综述问题和分类框架明确，与已有综述的区别写清楚",
                "编码维度能回答综述问题",
            ],
            "task_blueprints": [
                bp("review_framework", "确定综述问题与分类框架",
                   "写出综述要回答的问题，设计分类框架和编码维度，对比已有综述。",
                   "analysis", ["academic-research-suite", "grilling"],
                   "列出与已有综述的逐项区别；每个编码维度对应一个综述问题"),
            ],
            "recommended_skills": ["inno-pipeline-planner", "academic-research-suite"],
        },
        "experiment": {
            "required_elements": ["sections.experiment.method_or_protocol"],
            "optional_elements": EXPERIMENT_OPTIONAL + ["sections.experiment.evaluation_plan"],
            "quality_gate": [
                "编码表完整，抽样复核一致",
                "综合结论都能追溯到编码表中的具体文献",
            ],
            "task_blueprints": [
                bp("review_coding", "文献编码",
                   "按编码维度逐篇提取信息，填入编码表，注明每项信息在原文中的位置。",
                   "implementation", ["nature-paper-card", "nature-experiment-log"],
                   "每条编码注明原文位置；抽样复核一致"),
                bp("review_synthesis", "综合分析与研究议程",
                   "按分类框架综合编码结果，总结共识、分歧和研究空白，提出研究议程。",
                   "analysis", ["academic-research-suite", "nature-figure"],
                   "每条综合结论列出支撑文献；研究议程与空白对应"),
            ],
            "recommended_skills": ["academic-research-suite", "nature-experiment-log"],
        },
        "publication": publication_stage("PRISMA 流程图计数与筛选记录一致"),
        "promotion": PROMOTION_STAGE,
    },
)


def count_tasks(t):
    n = 0
    for st in t["pipeline"]["stages"].values():
        n += len(st["task_blueprints"]) + len(st["required_elements"]) + (1 if st.get("quality_gate") else 0)
    return n


for t in (analytical, empirical, review):
    # every referenced path must be a defined field
    defined = {fld["path"] for fld in t["metaFields"]} | {fld["path"] for fs in t["sectionFields"].values() for fld in fs}
    for st in t["pipeline"]["stages"].values():
        for path in st["required_elements"] + st["optional_elements"]:
            assert path in defined, (t["id"], path)
        for b in st["task_blueprints"]:
            assert len(b["recommended_skills"]) <= 3, b["id"]
    n = count_tasks(t)
    assert n <= 30, (t["id"], n)
    out = os.path.join(OUT, f"{t['id']}.json")
    with io.open(out, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(t, ensure_ascii=False, indent=2) + "\n")
    print(t["id"], "tasks:", n)
