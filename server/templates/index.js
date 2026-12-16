import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Marker written into every file Dr. Claw generates, so user-written rule files can be told apart. */
export const TEMPLATE_MARKER = '<!-- dr-claw:template -->';

/**
 * Agent rule files written into the project root of new Research Lab projects.
 * Templates with `insertSnippets` have {{SNIPPET_NAME}} placeholders replaced at write time.
 */
const ROOT_TEMPLATES = [
  { src: 'CLAUDE.md', dest: 'CLAUDE.md', insertSnippets: true },
  { src: 'cursor-project.md', dest: path.join('.cursor', 'rules', 'project.md'), insertSnippets: true },
  { src: 'AGENTS.md', dest: 'AGENTS.md', insertSnippets: true },
  { src: 'GEMINI.md', dest: 'GEMINI.md', insertSnippets: true },
];

/** Pipeline guide, always kept up to date inside .pipeline/. Task prompts point agents here. */
const GUIDE_TEMPLATE = { src: 'AGENT_GUIDE.md', dest: path.join('.pipeline', 'AGENT_GUIDE.md'), insertSnippets: true };

/** Root files that, when written by the user, mean the project already has its own agent rules. */
const USER_RULE_FILES = ['AGENTS.md', 'CLAUDE.md'];

const MAX_SNIPPET_DEPTH = 5;
const snippetCache = new Map();

async function loadSnippet(name) {
  if (snippetCache.has(name)) return snippetCache.get(name);
  const content = await fs.readFile(path.join(__dirname, `_${name}-snippet.md`), 'utf-8');
  snippetCache.set(name, content.trim());
  return content.trim();
}

/** Replace {{NAME}} placeholders with _name-snippet.md, including placeholders inside snippets. */
export async function resolveSnippets(templateContent) {
  const pattern = /\{\{([A-Z_]+(?:-[A-Z_]+)*)\}\}/g;
  let result = templateContent;
  const missing = new Set();
  for (let depth = 0; depth < MAX_SNIPPET_DEPTH; depth += 1) {
    const matches = [...result.matchAll(pattern)].filter((match) => !missing.has(match[1]));
    if (matches.length === 0) break;
    for (const match of matches) {
      try {
        const snippet = await loadSnippet(match[1].toLowerCase());
        result = result.replace(match[0], () => snippet);
      } catch {
        missing.add(match[1]);
        console.warn(`[templates] Snippet {{${match[1]}}} not found, leaving placeholder`);
      }
    }
  }
  return result;
}

async function renderTemplate({ src, insertSnippets }) {
  const raw = await fs.readFile(path.join(__dirname, src), 'utf-8');
  return insertSnippets ? resolveSnippets(raw) : raw;
}

async function readIfExists(filePath) {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch {
    return null;
  }
}

/**
 * True when the project root holds an AGENTS.md or CLAUDE.md that Dr. Claw did not write.
 * Such projects keep their own rules; Dr. Claw only writes .pipeline/AGENT_GUIDE.md.
 */
export async function hasUserRuleFiles(projectPath) {
  for (const name of USER_RULE_FILES) {
    const content = await readIfExists(path.join(projectPath, name));
    if (content !== null && !content.includes(TEMPLATE_MARKER)) return true;
  }
  return false;
}

/**
 * Write or refresh .pipeline/AGENT_GUIDE.md when .pipeline/ exists. Creating the folder here would
 * make the project look pipeline-initialized and block migration of a legacy .taskmaster folder.
 * @param {string} projectPath - Absolute path to the project directory.
 */
export async function writePipelineGuide(projectPath) {
  try {
    const guidePath = path.join(projectPath, GUIDE_TEMPLATE.dest);
    const pipelineExists = await fs.stat(path.dirname(guidePath)).then((s) => s.isDirectory()).catch(() => false);
    if (!pipelineExists) return;
    const rendered = await renderTemplate(GUIDE_TEMPLATE);
    if ((await readIfExists(guidePath)) !== rendered) {
      await fs.writeFile(guidePath, rendered, 'utf-8');
    }
  } catch (err) {
    console.error(`[templates] Failed to write ${GUIDE_TEMPLATE.dest}:`, err.message);
  }
}

/**
 * Write agent instruction files into a project directory.
 *
 * - `.pipeline/AGENT_GUIDE.md` is written once `.pipeline/` exists, and refreshed when the template changes.
 * - Root rule files (CLAUDE.md, AGENTS.md, GEMINI.md, .cursor/rules/project.md) are written only
 *   when missing, and not at all when the project already has user-written AGENTS.md or CLAUDE.md,
 *   so an existing project's own rules are never shadowed.
 * @param {string} projectPath - Absolute path to the project directory.
 */
export async function writeProjectTemplates(projectPath) {
  await writePipelineGuide(projectPath);

  if (await hasUserRuleFiles(projectPath)) return;

  for (const template of ROOT_TEMPLATES) {
    const destPath = path.join(projectPath, template.dest);
    try {
      const exists = await fs.access(destPath).then(() => true).catch(() => false);
      if (exists) continue;

      await fs.mkdir(path.dirname(destPath), { recursive: true });
      await fs.writeFile(destPath, await renderTemplate(template), 'utf-8');
    } catch (err) {
      console.error(`[templates] Failed to write ${template.dest}:`, err.message);
    }
  }
}
