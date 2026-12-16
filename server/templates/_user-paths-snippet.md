## 可读取的项目外路径（只读）

下面这些路径可以读，但不能写。不在列表里的项目外路径一律不读。

- `~/.agents/common-rules.md`、`~/.agents/guides/`：用户的通用规则和写作、研究指南。
- `~/.agents/skills/`、`~/.claude/skills/`：用户的全局技能原件。
- `D:/workspace/每日论文/写作知识库/`：写作知识库（写作惯例、句式库、索引）。
- `D:/workspace/每日论文/项目关联/`：与各项目相关的文献条目。

要修改这份白名单，改 Dr. Claw 仓库里的 `server/templates/_user-paths-snippet.md`。
