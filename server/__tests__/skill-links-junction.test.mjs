import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { collectSkillDirs, linkDirectory, linkOrCopyFile } from '../utils/skillLinks.js';

let root;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'drclaw-skill-links-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('skill links on any platform', () => {
  it('finds skills that are linked into the user skills directory', async () => {
    const original = path.join(root, 'originals', 'my-skill');
    await fs.mkdir(original, { recursive: true });
    await fs.writeFile(path.join(original, 'SKILL.md'), '---\nname: my-skill\n---\n', 'utf-8');

    const userDir = path.join(root, 'user-skills');
    await fs.mkdir(userDir);
    await fs.mkdir(path.join(userDir, 'plain-skill'));
    await fs.writeFile(path.join(userDir, 'plain-skill', 'SKILL.md'), '---\nname: plain-skill\n---\n', 'utf-8');
    await linkDirectory(original, path.join(userDir, 'my-skill'));

    const names = (await collectSkillDirs(userDir)).map((dir) => dir.name).sort();
    expect(names).toEqual(['my-skill', 'plain-skill']);
  });

  it('links or copies a file', async () => {
    const src = path.join(root, 'map.json');
    await fs.writeFile(src, '{"a":1}', 'utf-8');
    const dest = path.join(root, 'linked.json');
    await linkOrCopyFile(src, dest);
    expect(await fs.readFile(dest, 'utf-8')).toBe('{"a":1}');
  });
});
