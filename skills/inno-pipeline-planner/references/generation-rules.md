# Generation Rules

生成流水线文件的共用规则。

## 目录

```text
.pipeline/
  config.json
  AGENT_GUIDE.md        # 后端写入的流水线说明，不要手改
  docs/
    research_brief.json
  tasks/
    tasks.json
```

## `.pipeline/config.json`

缺失时创建：

```json
{
  "version": "1.0",
  "provider": "dr-claw-web",
  "initializedAt": "<ISO timestamp>"
}
```

## 简报生成规则

- 内容只来自用户对话和项目里已有的文件。项目已有规则文件（AGENTS.md、决策记录等）时，先读它们，已定的参数、口径和否决事项照抄，不重新提议。
- 简报若是从界面模板建的（`templateId` 为 `transport-analytical-optimization`、`transport-empirical-data` 或 `transport-review`），已经带有完整 pipeline，在其基础上细化即可；否则按 `brief-schema.md` 自拟，`templateId` 写 `agent-generated`。
- `pipeline.mode`：用户已有具体模型或分析方案时用 `"plan"`，否则用 `"idea"`。
- `pipeline.startStage`：
  - `"survey"`：从零开始，或主要需要文献综述（默认）；
  - `"ideation"`：文献已有基础，需要定研究问题、建模设定或研究假设；
  - `"experiment"`：设定和参数已定，要实现模型、跑数据或做分析；
  - `"publication"`：已有结果，主要写稿、改稿或处理导师批注；
  - `"promotion"`：稿件基本完成，要投稿、回复审稿意见或做学术汇报。
- `task_blueprints` 和 `quality_gate` 要贴合具体题目，不写通用套话。每个蓝图都写 `acceptance` 和 `evidence_required`。
- `startStage` 之前的阶段：`sections.*` 照样填入已有信息，但不生成任务。

## 任务生成规则

阶段顺序：`survey` < `ideation` < `experiment` < `publication` < `promotion`。

1. 只为 `startStage` 及之后的阶段生成任务。
2. 按各阶段 `task_blueprints` 生成任务，`acceptance` 和 `evidence_required` 合并写入 `testStrategy`。
3. 每个 `required_element` 生成一条任务：字段为空时标题为“明确：<字段>”，有内容时为“细化：<字段>”。
4. 有 `quality_gate` 的阶段，末尾加一条“复核「<阶段>」阶段质量门禁”任务。
5. 按执行顺序排列：exploration → implementation → analysis → writing → scripting/rendering/delivery。
6. 任务总数不超过 30 条，超出部分会被截掉。
7. 依赖关系明显时再写，例如同阶段 implementation 依赖 exploration。

## `nextActionPrompt` 模板

```text
任务：<任务标题>
阶段：<阶段显示名>
任务说明：<description>
已有输入：<从 research_brief.json 取出的相关内容>
建议技能：<逗号分隔>
验收标准：<acceptance>
最低证据等级：<evidence_required>
阶段质量门禁：<gate 各项>
阶段说明：<阶段提示>
流水线说明：.pipeline/AGENT_GUIDE.md（项目自身规则优先）。
交付时区分实测、推断、未验证、受阻和失败，写明文件、命令和证据。
请先给出具体的执行计划，再完成任务。……
```
