---
description: Dr. Claw Research Lab project — transport research pipeline instructions
alwaysApply: true
---

# Research Lab Project

<!-- dr-claw:template -->

本文件由 Dr. Claw 在新建项目时写入。本代理的技能目录是 `.cursor/skills/`。

## 会话路由

如果用户第一条消息含 `[Context: session-mode=workspace_qa]`，这是轻量的工作区问答会话：
- 不走新项目访谈，不主动引导研究流水线；
- 只回答关于工作区文件、代码和实现的问题，答案以仓库内容为依据；
- 除非用户明确要求，不改 `.pipeline/docs/research_brief.json`、`.pipeline/tasks/tasks.json` 等流水线状态。

消息含 `[Context: session-mode=research]` 或没有会话标记时，按下面的研究流程工作。

{{RESEARCH-WORKFLOW}}
