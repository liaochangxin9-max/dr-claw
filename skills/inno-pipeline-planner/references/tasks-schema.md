# `tasks.json` Schema

`.pipeline/tasks/tasks.json` 的字段约定。

```json
{
  "master": {
    "tasks": [
      {
        "id": 1,
        "title": "<string>",
        "description": "<string>",
        "status": "pending",
        "stage": "survey|ideation|experiment|publication|promotion",
        "priority": "high|medium|low",
        "dependencies": [],
        "taskType": "exploration|implementation|analysis|writing|scripting|rendering|delivery",
        "inputsNeeded": ["sections.ideation.research_goal"],
        "suggestedSkills": ["academic-research-suite"],
        "testStrategy": "验收标准：<...>\n最低证据等级：实测",
        "sourceBlueprintId": "<string>",
        "nextActionPrompt": "<string>",
        "createdAt": "<ISO timestamp>",
        "updatedAt": "<ISO timestamp>"
      }
    ]
  }
}
```

- `testStrategy` 存验收标准和最低证据等级，来自蓝图的 `acceptance` 与 `evidence_required`。界面的任务详情里可以查看和修改。
- 完成任务时，先按 `testStrategy` 自查，再把 `status` 改为 `done`；未达标就改为 `review`，并写明差在哪里。
