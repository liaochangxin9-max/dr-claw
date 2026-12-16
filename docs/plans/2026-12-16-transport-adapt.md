# Dr. Claw 交通科研适配改造方案（transport-adapt）

- 分支：`transport-adapt`（基于 `main` @ `f15a3cf`）
- 状态：**已实施（2026-12-17），未提交**。用户 2026-12-16 同意按推荐方案开工，6 个待定问题均按推荐做法处理；试点项目为 `D:\workspace\香港会议论文代码`（只在克隆 `D:\workspace\dr-claw-pilot\` 上试跑）。
- 范围：交接文件列出的 5 处，外加读代码时发现必须连带改的几处小地方（第 3 节单列）。

## 1. 读代码后确认的事实

| # | 事实 | 证据 | 对方案的影响 |
|---|---|---|---|
| F1 | 5 个阶段键 `survey / ideation / experiment / publication / promotion` 写死在后端、前端、i18n 和测试里 | `server/routes/taskmaster.js:26`（`STAGE_ORDER`）、`src/components/ResearchLab.jsx:218`、`src/i18n/locales/*/common.json` | 改成 6 个阶段要动多个文件里的执行逻辑；只改各阶段的**含义和显示名**则基本不用改代码 |
| F2 | 每个任务的“建议技能” = 阶段级 + 阶段 base + 按任务类型 + 蓝图级，几层合并后去重 | `taskmaster.js` `resolveTaskSkills()` | 现在 publication 阶段每个任务都会挂 17 个以上技能，必须把 base 列表压短 |
| F3 | 技能名只以文本形式写进任务提示词（`Suggested skills: ...`），后端不校验技能是否存在 | `taskmaster.js` `buildTaskNextActionPrompt()` | 可以直接写你自己的技能名；但代理要能在 `.claude/skills`、`.agents/skills`、`.gemini/skills` 里找到它们 |
| F4 | 技能来源只有两处：内置的 `skills/`，以及用户目录 `~/.dr-claw/skills`。新项目会把启用的技能软链接进项目的 `.claude/ .agents/ .gemini/ .cursor` | `server/utils/skillRoots.js`、`skillLinks.js` `syncProjectSkillLinks()` | 把你的技能做成链接放进 `~/.dr-claw/skills`，三家 CLI 都能看到，界面里也会列出来，不用改代码 |
| F5 | 默认启用哪些技能由 `skills/skill-tag-mapping.json` 的 `recommendedSkills` 决定；用户目录里的技能默认启用 | `server/utils/skillDefaults.js` | 这是第 6 个改动点：从默认清单里去掉和你的技能重叠的那些，避免抢着触发 |
| F6 | 蓝图里没有“验收标准”字段，`normalizeTask()` 会丢掉未知字段；但任务本身有 `testStrategy` 字段，界面 `TaskDetail.jsx` 能显示和编辑 | `taskmaster.js:432` | 验收标准放进 `testStrategy`，只需要几行代码把它从蓝图带进任务和提示词 |
| F7 | 质量门禁（quality_gate）只在 `taskType === 'analysis'` 时写进提示词 | `buildTaskNextActionPrompt()` | 要改成每个任务都带上，否则写稿、实验任务看不到验收要求 |
| F8 | 每个任务提示词都附带一句阶段说明 `STAGE_PROMPT_HINTS`，promotion 的说明是“主页、幻灯片、TTS 配音、演示视频” | `taskmaster.js:35-41` | 阶段换了含义，这几句英文提示必须同步改 |
| F9 | 项目规则模板里的 SANDBOX 规定代理**不得读项目目录以外的任何文件** | `server/templates/CLAUDE.md` Rules 节 | 和你的规则冲突：写作知识库（`D:/workspace/每日论文/写作知识库/`）、`~/.agents/guides/` 和全局技能都在项目外，必须放开为只读白名单 |
| F10 | 算力守卫片段 `_compute-guard-snippet.md` 只检查 GPU（`nvidia-smi`、MPS） | 该文件 | 交通优化和仿真更常见的瓶颈是求解器许可、数据是否齐全和运行时长，片段要改写 |
| F11 | 模板注入共 4 个文件：`CLAUDE.md`、`AGENTS.md`、`GEMINI.md`、`cursor-project.md`，只在文件不存在时写入 | `server/templates/index.js` | 4 个文件要一起改；已有项目不会被覆盖 |
| F12 | Windows 下用 `fs.symlink(..., 'dir')` 建链接，没有处理 junction 或 EPERM；本机没查到开发者模式 | `skillLinks.js:225` | 技能链接在本机可能失败，需要实测。失败就补一处小改：win32 下改用 `'junction'` |
| F13 | 你的 ARS 在 `~/.agents/skills/academic-research-suite/` 有一份三家 CLI 通用的单目录版 | 该目录 `SKILL.md` | 映射里用 `academic-research-suite` 这个名字，Gemini 和 Codex 也能用 |
| F14 | `transport-academic-english` 管的是术语、语料和行文，**不含**期刊排版规范（模板类、引文格式、Highlights 等） | 该技能 references 目录 | 期刊格式要新写，而且内容必须来自期刊官方作者指南，不能凭记忆写 |

## 2. 核心设计决定（每条给出建议，等你拍板）

### D1 阶段：保留 5 个键，重新定义含义（推荐）

| 内部键（不变） | 新含义（显示名） | 覆盖原先建议的 6 阶段 |
|---|---|---|
| `survey` | 文献调研 | 文献 |
| `ideation` | 问题界定与研究设计 | 问题界定 + 数据与方法（研究问题、假设、研究区域、数据来源、指标体系、方法路线） |
| `experiment` | 数据处理与实验 | 实验（数据清洗、模型实现、算例、敏感性分析、结果到结论） |
| `publication` | 写稿 | 写稿（逐章串联、引用核对、期刊格式） |
| `promotion` | 投稿、修回与汇报 | 投稿与回复审稿，外加组会、答辩 PPT |

- 好处：后端、前端、测试的结构不动，以后合并上游更新时冲突少。
- 代价：“问题界定”排在“文献”之后。不过实际流程里通常也是先读文献再定问题，`startStage` 允许直接从任意阶段开始。
- 另一种做法是真改成 6 个阶段：要改 `STAGE_ORDER`、`normalizeStageName`、`ResearchLab.jsx` 的阶段表和产出物映射、3 种语言的 i18n 和相关测试，工作量大约是推荐方案的 3 倍，合并上游时也更容易冲突。**除非你明确要 6 栏看板，否则不建议。**

### D2 项目模板：新增 3 个交通模板，原来 3 个 AI 模板移出

新建 `server/taskmaster-templates/` 下的：

1. `transport-analytical-optimization.json`：**解析/优化模型类**（连续近似、网络设计、运营优化、均衡模型）
2. `transport-empirical-data.json`：**实证数据分析类**（智能卡、AVL/GPS、OD 数据，计量或机器学习方法）
3. `transport-review.json`：**综述类**

原来的 3 个 `ai-research-*.json` 移到 `server/taskmaster-templates/_archive/`。后端只读该目录顶层，所以移走后界面不再显示，需要时可以搬回来。

### D3 简报新增字段（写进模板和 `brief-schema.md`）

| 位置 | 新字段 | 说明 |
|---|---|---|
| `meta` | `target_journal` | 取代 `target_venue`，例如 TR-B / TR-C / TS / TR-E |
| `meta` | `research_type` | 解析优化 / 实证 / 综述，和模板对应 |
| `sections.ideation` | `research_questions`（数组）、`hypotheses_or_propositions`（数组） | |
| `sections.ideation` | `study_area`、`data_sources`（数组）、`indicator_system`（数组） | 研究区域、数据来源、指标体系 |
| `sections.ideation` | `method_family` | 解析模型 / 优化 / 仿真 / 计量 / 机器学习 |
| `sections.experiment` | `benchmarks_or_baselines`、`sensitivity_plan`、`solver_and_compute` | 求解器、许可和计算资源 |
| `sections.publication` | `chapter_plan`（数组）、`terminology_list` | 对应你的“逐章串联、术语表”规则 |
| `sections.promotion` | `cover_letter_plan`、`reviewer_response_plan`、`talk_outline` | 取代原来的主页、TTS、视频字段 |

每个任务蓝图另加两项：
- `acceptance`：验收标准。生成任务时写进任务的 `testStrategy` 字段（见 F6）。
- `evidence_required`：交付时最低要达到的证据等级，取值沿用你的分级：实测 / 推断 / 未验证 / 受阻 / 失败。例如实验结果必须是“实测”。

### D4 你的技能怎么接进来

1. 建 `~/.dr-claw/skills/`，里面放指向 `~/.agents/skills/<名字>` 的目录链接（Windows 用 junction），**只读链接，不复制**。你改原件后，Dr. Claw 里自动同步。
2. 首批链接：`academic-research-suite`、`transport-academic-english`、`nature-academic-search`、`nature-literature-pipeline`、`nature-paper-card`、`nature-downloader`、`nature-writing`、`nature-polishing`、`nature-figure`、`nature-statistics`、`nature-experiment-log`、`nature-ref-verifier`、`nature-citation`、`nature-reviewer`、`nature-response`、`nature-paper2ppt`、`nature-paper2word`、`nature-shared`（被其他 nature-* 引用）、`humanizer`、`grilling`。
3. 不链接 `jiayao-perspective`：它的说明写明只在明确点名时用，不能被流水线自动推荐。
4. **不**把 `DR_CLAW_USER_SKILLS_DIR` 直接指向 `~/.agents/skills`：那是可写目录，Dr. Claw 导入或上传技能时会写进你的技能原件目录。

这一步改的是本机配置，不进仓库。我会写一个 `scripts/link-user-skills.ps1` 放进分支，方便重建链接。

### D5 期刊格式：新写一个技能，不改 `ml-paper-writing`

- 新建内置技能 `skills/transport-paper-writing/`：
  - `SKILL.md`：写作流程总控，按你的规则逐章串联（附前文摘要和术语表，验收后再写下一章）。动笔前先查 `~/.agents/guides/writing.md` 指向的写作知识库。语言交给 `transport-academic-english` 和 `nature-polishing`，论证结构交给 `nature-writing`，引用核对交给 `nature-ref-verifier` 或 ARS 的 citation-check。
  - `references/journal-formats.md`：按你给的期刊清单写，例如 Elsevier 交通系列 TR-A/B/C/D/E 和 INFORMS 的 Transportation Science。内容包括模板类、引文格式、字数和图表要求、Highlights、图形摘要、CRediT、数据可用性声明、生成式 AI 使用声明。**每条注明出处 URL 和查阅日期**，动手时联网从官方作者指南取，不凭记忆写。
  - `references/submission-checklist.md`：投稿前检查表。
- `ml-paper-writing` 原样保留，只是从阶段映射和默认启用清单里去掉。这样以后合并上游不会冲突。`aris-paper-*`、`scientific-writing` 里提到 IEEE/ACM 的地方同样不动，只是不再被推荐。

## 3. 逐处改动清单

### 3.1 `server/taskmaster-templates/`（第 1 处）
- 新增 D2 的 3 个模板。每个模板 5 个阶段都填写 `quality_gate`、`task_blueprints`（含 `acceptance` 和 `evidence_required`），以及精简后的 `recommended_skills`（每阶段不超过 3 个）。
- 旧模板移到 `_archive/`。
- 同步更新 `README.md` 和 `README.zh-CN.md` 中的阶段-技能表和字段说明。

### 3.2 `skills/stage-skill-map.json`（第 2 处）
每阶段 `base` 不超过 3 个，其余按任务类型补充（草案）：

| 阶段 | base | 按任务类型补充 |
|---|---|---|
| survey 文献调研 | `academic-research-suite`、`nature-academic-search`、`nature-literature-pipeline` | exploration：`nature-downloader`；analysis：`nature-paper-card` |
| ideation 问题界定与研究设计 | `inno-pipeline-planner`、`academic-research-suite`、`grilling` | analysis：`aris-novelty-check`（创新性查重，你现有技能里没有对应的，保留） |
| experiment 数据处理与实验 | `inno-experiment-dev`、`nature-statistics`、`nature-experiment-log` | implementation：`inno-code-survey`；analysis：`inno-experiment-analysis`、`aris-result-to-claim`、`nature-figure` |
| publication 写稿 | `transport-paper-writing`、`nature-writing`、`transport-academic-english` | writing：`nature-polishing`、`humanizer`、`nature-figure`；analysis：`nature-ref-verifier`、`nature-citation`、`nature-reviewer` |
| promotion 投稿、修回与汇报 | `nature-response`、`academic-research-suite` | scripting / rendering：`nature-paper2ppt`；delivery：`nature-paper2word` |

- 去掉 `narration`（TTS）任务类型。
- `taskmaster.js` 里的 `DEFAULT_STAGE_SKILL_MAP` 是读不到 JSON 时的兜底，同步改成同一套。

### 3.3 `skills/inno-pipeline-planner/`（第 3 处）
- `references/brief-schema.md`：按 D3 改字段，示例内容换成交通题目。
- `references/tasks-schema.md`：`taskType` 去掉 `narration`，补充 `testStrategy`（验收标准）的说明。
- `references/generation-rules.md`：
  - `startStage` 判定条件改成交通研究的说法，例如“已有模型和算例结果”对应 publication，“收到审稿意见”对应 promotion。
  - 规定每个蓝图必须写 `acceptance` 和 `evidence_required`。
  - `nextActionPrompt` 模板加入“验收标准”和“证据等级”两行。
- `references/pipeline-contract.md`：基本不动，只更新索引说明。
- `SKILL.md`：访谈问题改成交通版（目标期刊、研究区域与数据、方法类型、指标体系），目录名说明和阶段含义同步 D1。技能名和目录名不改，因为后端在 `ALWAYS_CORE_SKILLS` 里写死了 `inno-pipeline-planner`。

### 3.4 `server/templates/`（第 4 处）
`CLAUDE.md`、`AGENTS.md`、`GEMINI.md`、`cursor-project.md` 四个文件同步改，只保留各自的技能路径差异：
- **角色与阶段**：改为交通科研助理，阶段含义按 D1。
- **SANDBOX**：写入仍只限项目目录；读取放开到只读白名单：写作知识库、`~/.agents/guides/`、全局技能目录。白名单放进新片段 `_user-paths-snippet.md`，用 `{{USER-PATHS}}` 注入，个人路径集中在这一个文件里。
- **新项目访谈**：问题改成目标期刊、研究问题、研究区域与数据、方法类型。
- **证据与汇报**：交付时区分实测、推断、未验证、受阻和失败；结论回到原始数据或原文核对。
- **写稿**：逐章串联，验收一章再写下一章。引用核对改为推荐 `nature-ref-verifier` 或 ARS citation-check，取代 `inno-reference-audit`。
- **语言**：和用户交流用中文，论文正文按目标期刊用英文。
- **`_compute-guard-snippet.md`**：改写为“计算与求解器守卫”，检查求解器许可（Gurobi / CPLEX 等）、数据文件是否齐全、预估运行时长，GPU 检查作为可选项。“没跑过就没有结果、不得编造”这条原样保留。
- 原有的会话路由（workspace_qa）、状态更新约定和原子写入规则保留不动。

### 3.5 期刊格式（第 5 处）
按 D5 新建 `skills/transport-paper-writing/`，并加进 `skills/bundled-skills.json`。

### 3.6 5 处之外必须连带改的（都是小改）

| 文件 | 改动 | 原因 |
|---|---|---|
| `skills/skill-tag-mapping.json` | `recommendedSkills` 去掉 `ml-paper-writing`、`inno-humanizer`、`inno-paper-reviewer`、`inno-rebuttal`、`inno-grant-proposal`、`inno-reference-audit`、`making-academic-presentations`、`ds-figure-polish`、`academic-researcher`、`inno-deep-research`、`dataset-discovery`、`inno-idea-generation`；加入 `transport-paper-writing` | F5：避免和你的技能抢触发 |
| `server/routes/taskmaster.js` | ① `STAGE_LABELS` 和 `STAGE_PROMPT_HINTS` 改成新含义；② 蓝图的 `acceptance` 写进任务的 `testStrategy`，并写进提示词；③ 每个任务的提示词都带上质量门禁，不再只限 analysis；④ 同步 `DEFAULT_STAGE_SKILL_MAP` | F6、F7、F8 |
| `src/components/ResearchLab.jsx` 的 `TASK_STAGE_META`，以及 `src/i18n/locales/{zh-CN,en,ko}/common.json` 的 `stages` | 显示名改成 D1 的新名称 | 看板上显示的阶段名 |
| `server/utils/skillLinks.js` | 实测失败时才改：win32 下目录链接用 `'junction'` | F12 |

## 4. 不在本次范围内
- 不改 Auto Research 的执行逻辑、邮件通知和界面布局。
- 不删除任何上游技能目录，只调整推荐和默认启用。
- 不把 T3 的 `delegate_task` 接进 Dr. Claw。跨模型委派仍在 T3 里做，Dr. Claw 只负责流水线状态。如果以后要做，需要单独立项。

## 5. 验证计划
1. `npm install` 后运行现有测试：`npx vitest run server/__tests__`，重点看 `skill-defaults`、`user-skills-dir` 和模板相关的测试。改了默认清单后，`skill-defaults.test.mjs` 里断言具体技能名的用例可能要跟着改，会如实报告。
2. 用脚本校验 3 个新模板和 `stage-skill-map.json` 都是合法 JSON，模板里引用的所有 `path` 都在 `brief-schema.md` 中定义过，所有技能名都能在内置目录或 `~/.dr-claw/skills` 里找到。
3. 启动开发服务器，新建测试项目并套用交通模板，检查 4 件事：
   - 生成的 `tasks.json` 里每个任务的建议技能不超过 6 个；
   - `testStrategy` 有内容；
   - 提示词里有验收标准和质量门禁；
   - 项目 `.claude/skills/` 下能看到你的技能链接（Windows 链接实测）。
4. 用你指定的真实项目试跑一遍：简报 → 任务列表 → 执行一个文献任务和一个写稿任务。

## 6. 风险
- **技能重名**：对 Claude 来说，`~/.claude/skills/nature-writing` 和项目里链接进来的 `nature-writing` 是同一份内容出现两次。预计无害，但要在试跑时确认不会重复触发。
- **许可证**：上游是 AGPL-3.0 / GPL-3.0。自己用没问题；改动版如果对外分发或部署成服务，必须开源。
- **期刊格式会过时**：所以注明出处和查阅日期，便于以后复核。
- **合并上游**：改动集中在数据文件和少量函数。`taskmaster.js` 的 4 处小改是最可能和上游冲突的地方。

## 7. 需要你确认的问题
1. **阶段**：接受 D1（保留 5 个键，promotion 改为“投稿、修回与汇报”），还是一定要真改成 6 栏？
2. **模板**：D2 的三类（解析/优化、实证数据、综述）合适吗？旧 AI 模板归档还是保留在界面上？
3. **目标期刊清单**：期刊格式写哪几本？（默认 TR-A/B/C/D/E 和 Transportation Science）
4. **技能链接**：D4 的首批清单要增删吗？可以在本机建 `~/.dr-claw/skills` 链接吗？
5. **连带改动**：同意 3.6 里对 `taskmaster.js`、前端显示名、默认启用清单的小改吗？
6. **试点项目**：用哪个交通研究项目的目录做第 5 节第 4 步的试跑？

## 8. 实施记录（2026-12-17）

### 与方案不同的地方
- **目标期刊字段**沿用上游的 `meta.target_venue`，不新建 `target_journal`：前端 `ResearchLab.jsx` 直接读 `target_venue` 显示，改名要动前端。
- **韩语界面文字**没改，只改了中文和英文的阶段显示名。
- **新增方案外的改动**（试跑中发现，不改就不能用）：
  1. `server/templates/index.js`：项目已有用户自己的 `AGENTS.md` / `CLAUDE.md`（没有 `dr-claw:template` 标记）时，不往项目根目录写规则文件；流水线说明统一写到 `.pipeline/AGENT_GUIDE.md`，且只在 `.pipeline/` 已存在时写，避免把项目误判为已初始化，或挡住旧 `.taskmaster` 的迁移。
  2. `server/projects.js`：上述项目也不再创建 `Survey/` 等 5 个阶段目录和 `instance.json`（这段代码在每轮对话前都会运行）。
  3. `server/utils/skillLinks.js`：Windows 下目录链接改用 junction，文件链接失败时改为复制；扫描技能目录时跟随指向目录的链接。改之前，本机上项目里一个技能也链接不进去。
  4. `server/utils/skillDefaults.js`：全局技能默认值一律从“推荐集”开始。上游在“数据库里已有项目”时用“全部启用”，而首次添加项目时正好触发这一条，导致新装用户也是全部启用，重叠技能又回来了。相应改了 `skill-defaults.test.mjs` 的两处断言。
  5. `skills/bundled-skills.json`：手动加入 `transport-paper-writing`。导出脚本只认已被 git 跟踪的技能，提交后重新运行 `npm run skills:manifest` 结果一致；不在清单里的技能在打包版里会被移出 `skills/`。
- 期刊格式由 Sonnet 子代理从官方作者指南抓取整理，主会话抽查了 Transportation Science 投稿指南原文。

### 验证
- 全量测试：本分支 77 失败 / 540 通过；同机原版 `main` 81 失败 / 529 通过。**本分支没有新增失败**。剩余失败都是本机环境问题：测试代码自己创建符号链接被拒（EPERM）、测试数据库清理时文件被占用（EBUSY）、POSIX 权限位等。新增测试 `project-templates.test.mjs`（5 项）和 `skill-links-junction.test.mjs`（2 项）全部通过。
- 前端 `vite build` 通过；`npm run dev` 实测前后端都能响应（5173 / 3001）。
- 隔离环境端到端试跑（独立端口、独立数据库、临时 HOME）：在试点克隆上套用“解析与优化模型”模板 → 生成 28 条任务（5 个阶段各有任务）；有蓝图的 17 条任务都带验收标准和最低证据等级；每条任务建议技能不超过 6 个；项目 `.claude/skills/` 下链接 30 个技能，包括用户的 nature-* 和 transport-*，不含被移出默认集的重叠技能；项目根目录没有新增 `CLAUDE.md`、阶段目录和 `instance.json`。
- **未验证**：真实 Claude 会话里代理是否按 `.pipeline/AGENT_GUIDE.md` 和任务提示执行（试跑没有登录 Claude 账号），以及看板界面的实际显示效果。

### 还没解决
- 用户项目里会多出 `.cursor/`、`.gemini/` 两个技能链接目录，以及 `.pipeline/`；试点项目的 `.gitignore` 只忽略了 `.claude/*` 和 `.agents/`。要不要忽略由用户决定。
- 技能名在阶段显示名后面仍是英文字段名，如“明确：文献调研 · Literature Scope”。
- `server/utils/codexWorkingDir.js` 等处仍直接用符号链接；用 Codex 打开中文路径的项目时可能在本机失败，未测。
- `node scripts/export-bundled-skills-manifest.mjs --check` 在提交前会报“过期”，属预期。

### 8.x 写稿能力补强（2026-12-17）

- 来源：两个 Sonnet 子代理只读梳理 Dr. Claw 自带 ml-paper-writing、scientific-writing、writing-style、ds-write、aris-paper-* 与 aris-auto-paper-improvement-loop；只借做法、不复制原文（上游均标 MIT，新文件注明参考来源）。会议 LaTeX 模板（NeurIPS 等）对交通期刊无用，未复制。
- `skills/transport-paper-writing/` 新增：
  - `references/section-contracts.md`：交通论文各节交付项与审稿人常问，指向写作知识库与 transport-academic-english，不重复其招式和句式；
  - `references/claim-evidence-matrix.md`：论断—证据台账、交通版实验矩阵（基准、求解质量、模型组件、敏感性、稳健性、标定、真实案例、适用边界）与定稿门禁；
  - `references/review-and-revision.md`：五分钟预读、反向大纲、交通审稿人常问清单、最多两轮自审（致命问题清零才停）、五遍修订、期刊多轮修回三栏表；
  - `templates/word/`：TS 匿名正文与标题页、TR 正文、标题页与 Highlights 五个 docx，由 `make_word_templates.py` 生成，版式取自 journal-formats.md；
  - `templates/latex/`：elsarticle（LPPL）TR 骨架；TS 只放正文骨架，informs4.cls 因未见再分发许可不收录，指向 INFORMS 官方下载页。
- `SKILL.md` 改为“一句话贡献→台账→选模板→逐章（按章节合同）→自审→五遍修订→定稿”流程；`journal-formats.md` 补 TS Word/LaTeX 模板页全文核对结果与 elsarticle 许可。
- 三个交通模板写稿阶段新增任务“确认一句话贡献，建论断—证据台账”，质量门禁加一条台账检查；任务数 29/28/24。
- 验证：docx 用 python-docx 回读页面尺寸、字号、行距和章节；模板生成脚本自检通过；project-templates 测试通过。LaTeX 未编译（本机无 TeX）。
