# `research_brief.json` Schema

`.pipeline/docs/research_brief.json` 的字段约定（transport-adapt 版）。

- 5 个阶段键沿用上游，含义改为交通研究流程：`survey` 文献调研，`ideation` 问题界定与研究设计，`experiment` 数据处理与实验，`publication` 写稿，`promotion` 投稿、修回与汇报。
- 用户从模板建项目时，以 `server/taskmaster-templates/transport-*.json` 的 `pipeline` 为准；对话生成时按下面的结构写，蓝图标题和说明要贴合具体题目。
- 未知内容留空字符串或空数组，不猜测。

```json
{
  "schemaVersion": "1.1",
  "templateId": "agent-generated | transport-analytical-optimization | transport-empirical-data | transport-review",
  "meta": {
    "title": "<论文题目，只用用户给出的信息>",
    "lead_author": "<字符串或空>",
    "target_venue": "<目标期刊，如 Transportation Science、TR-B；或空>",
    "date": "<YYYY-MM-DD>"
  },
  "sections": {
    "survey": {
      "literature_scope": "<检索的期刊、年份、关键词和纳入标准>",
      "key_references": ["<作者（年份）题目，附 DOI>"],
      "synthesis_summary": "<主流做法、分歧和尚未解决的问题>",
      "open_gaps": ["<研究空白>"]
    },
    "ideation": {
      "research_goal": "<研究问题与预期贡献>",
      "problem_framing": "<与最接近文献的区别>",
      "research_questions": ["<具体研究问题>"],
      "study_area": "<研究对象或研究区域>",
      "data_sources": ["<数据或参数来源>"],
      "indicator_system": ["<评价指标>"],
      "method_family": "<解析模型 / 优化 / 仿真 / 计量 / 机器学习>",
      "evidence_plan": "<期刊做法与证据来源>",
      "success_criteria": ["<完成标准>"]
    },
    "experiment": {
      "hypothesis_or_validation_goal": "<计算或分析要说明什么>",
      "dataset_or_data_source": "<参数取值、单位和来源；锁定后修改须作者同意>",
      "method_or_protocol": "<模型、求解或估计方法、计算步骤>",
      "benchmarks_or_baselines": "<解析解、经典公式、对照方案>",
      "sensitivity_plan": "<敏感性或稳健性分析>",
      "solver_and_compute": "<求解器、许可和预计运行时长>",
      "evaluation_plan": "<图表、指标和结果核对方式>"
    },
    "publication": {
      "paper_outline": "<各章标题和核心论点>",
      "chapter_plan": ["<章节：要点，依赖的前文>"],
      "terminology_list": "<术语表路径或关键术语>",
      "figures_tables_plan": "<每张图表说明什么、数据来源>",
      "artifact_plan": "<代码、数据和运行命令位置>",
      "submission_checklist": ["<投稿检查项>"]
    },
    "promotion": {
      "cover_letter_plan": "<投稿信要点>",
      "reviewer_response_plan": "<审稿意见位置和回复原则>",
      "slide_outline": "<汇报场合、时长和每页要点>"
    }
  },
  "pipeline": {
    "version": "1.1",
    "mode": "idea",
    "startStage": "survey",
    "stages": {
      "<stage>": {
        "required_elements": ["sections.<stage>.<field>"],
        "optional_elements": ["sections.<stage>.<field>"],
        "quality_gate": ["<贴合题目的阶段验收条件>"],
        "task_blueprints": [
          {
            "id": "<稳定 id>",
            "title": "<贴合题目的任务标题>",
            "description": "<要做什么>",
            "taskType": "exploration | implementation | analysis | writing | scripting | rendering | delivery",
            "recommended_skills": ["<不超过 3 个>"],
            "acceptance": "<验收标准：交付物要满足什么，怎样核对>",
            "evidence_required": "实测 | 推断 | 未验证"
          }
        ],
        "recommended_skills": ["<不超过 3 个>"]
      }
    }
  }
}
```

## 字段规则

- `required_elements` 每阶段 1 至 2 个。每个必填项都会生成一条“明确／细化”任务，太多会挤占任务名额（上限 30 条）。
- 每个蓝图都要写 `acceptance` 和 `evidence_required`。后端把两者合并写进任务的 `testStrategy`，并放进发给代理的提示词。
- `evidence_required` 是交付时的最低证据等级：
  - `实测`：实际运行、实际回原文核对过；
  - `推断`：由已有证据推出，交付时须说明推理依据；
  - `未验证`：只用于纯构思类任务。
- 技能名使用项目 `.claude/skills/`（或 `.agents/skills/`、`.gemini/skills/`）里能找到的名字，以 `skills/stage-skill-map.json` 为准。
