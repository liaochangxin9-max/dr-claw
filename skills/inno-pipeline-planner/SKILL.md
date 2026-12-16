---
name: inno-pipeline-planner
description: Guides the user through an interactive conversation to define their research project, then generates research_brief.json and tasks.json. Use when starting a new project, when no research_brief.json exists, when the user wants to start from a specific pipeline stage, or when the user wants to redefine their research pipeline.
---

# Inno Pipeline Planner

Run an interactive planning flow that turns user conversation into:
- `.pipeline/docs/research_brief.json`
- `.pipeline/tasks/tasks.json`

Keep this file short. Load full schemas and field-level rules from:
- `references/pipeline-contract.md` (index)

Read only what you need:
- `references/generation-rules.md`: generation logic, ordering, dependencies, `nextActionPrompt`
- `references/brief-schema.md`: `.pipeline/docs/research_brief.json` contract
- `references/tasks-schema.md`: `.pipeline/tasks/tasks.json` contract

## Non-negotiables

- Write only inside the current project directory. Reading the user's writing knowledge base and global skills listed in `.pipeline/AGENT_GUIDE.md` is allowed.
- If the project already has its own rules (`AGENTS.md`, `CLAUDE.md`, decision logs), read them first. Settled parameters, terminology and rejected options are copied into the brief as-is and never re-proposed.
- Do not fabricate papers, datasets, metrics, or results.
- Ask follow-up questions when information is vague; do not guess.
- Ask in small batches (2-3 questions), not a long static form. Talk to the user in Chinese.

## Stage meaning (transport-adapt)

The five stage keys are unchanged, but mean: `survey` 文献调研, `ideation` 问题界定与研究设计, `experiment` 数据处理与实验, `publication` 写稿, `promotion` 投稿、修回与汇报.

## Workflow

## 1) Inspect existing pipeline state

Check:
- `.pipeline/docs/research_brief.json`
- `.pipeline/tasks/tasks.json`
- `instance.json` (legacy source)
- Content in `Survey/`, `Ideation/`, `Experiment/`, `Publication/`, and `Promotion/` directories, or the project's own folders and rule files (`AGENTS.md`, decision logs, manuscripts), to detect pre-existing artifacts

If brief exists, summarize title, goal, current `startStage`, and completion status, then ask:
- Refine existing brief/tasks
- Regenerate from scratch
- Change the starting stage

## 2) Collect project context via conversation

Capture at least:
- Topic/problem and research type (analytical/optimization model, empirical data analysis, or review)
- Target journal (e.g. Transportation Science, TR-B, TR-C)
- Study object or study area, and data or parameter sources
- Method family and evaluation indicators
- Current survey depth or known reference set

**Determine the starting stage** early in the conversation:
- Ask what the user already has: "Do you already have a research idea, experimental results, or are you starting from scratch?"
- If the user mainly needs literature review, gap analysis, or reference collection -> `startStage = "survey"`
- If the literature base exists and the model setting, hypotheses or parameters still need to be fixed -> `startStage = "ideation"`
- If the setting and parameters are fixed and the model or analysis needs to be implemented and run -> `startStage = "experiment"`
- If results exist and the user is drafting, revising, or handling advisor comments -> `startStage = "publication"`
- If the manuscript is essentially done and the user needs submission materials, reviewer responses, or a talk -> `startStage = "promotion"`
- If the user is starting from scratch or only has a vague direction -> `startStage = "survey"` (default)
- Detect automatically from conversation context and existing project files (e.g. a Word manuscript with advisor comments implies publication; reviewer reports imply promotion).

Typical question buckets:
- Project identity: topic, research type, target journal
- Scope and method: research questions, study object, model setting or hypotheses, method family
- Evidence: data and parameter sources, indicators, benchmarks (analytical solutions, classic formulas, prior results)

Adapt to context:
- Skip already-provided details.
- **Skip questions for stages before `startStage`**: If starting from experiment, do not ask survey or ideation questions in detail — just capture a brief summary of the existing context in those sections.
- If exploratory, keep experiment/publication/promotion sections lightweight.
- If user provides concrete plan, prepare for `pipeline.mode = "plan"`; otherwise use `"idea"`.
- If the brief was created from a transport template in the UI, it already contains the pipeline: refine it instead of rebuilding. Otherwise build the pipeline from `references/brief-schema.md`.

## 3) Write pipeline files

Create if missing:
- `.pipeline/config.json`
- `.pipeline/docs/research_brief.json`
- `.pipeline/tasks/tasks.json`

Use the exact JSON contracts and generation rules in:
- `references/pipeline-contract.md` and linked reference files

Rules:
- Set `pipeline.startStage` to the determined starting stage (default: `"survey"`).
- **Generate tasks only for stages >= `startStage`** in the stage order (survey < ideation < experiment < publication < promotion).
- For skipped stages: still populate their `sections.*` fields in the brief with whatever context the user provided, but do not create task blueprints or tasks for them.
- Tailor blueprint titles/descriptions to the user topic (never generic filler).
- Every blueprint has `acceptance` and `evidence_required` (see `references/brief-schema.md`).
- Keep quality gates domain-appropriate; at most 2 `required_elements` per stage and at most 30 tasks in total.
- Resolve recommended skills from `stage-skill-map.json` and the project's linked skills (`.claude/skills/`, `.agents/skills/`); at most 3 per blueprint.

## 4) Summarize and confirm next action

After writing files, present:
- Brief summary (title, goal, starting stage, filled vs missing sections)
- Task overview (count by stage + first 2-3 task titles per stage) — only for active stages
- Recommended first task and why

## 5) Handle iteration requests

If user asks for updates:
- Update brief content directly when only text/content changes.
- Regenerate `tasks.json` when pipeline structure/blueprints/stages change.
- **If user asks to change the starting stage**: update `pipeline.startStage` in the brief, then regenerate `tasks.json` to include only the active stages.
- If asked to add one task only, append a single task with next numeric `id` instead of full regeneration.
