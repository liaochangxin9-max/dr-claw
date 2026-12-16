import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    checkCommandAvailable,
    isCommandAvailable,
    resolveAvailableCliCommand
} from '../server/utils/cliResolution.js';

const windowsOnly = { skip: process.platform !== 'win32' };

async function makeWindowsFixture(t) {
    const directory = await mkdtemp(join(tmpdir(), 'cli resolution '));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const originalPath = process.env.Path;
    process.env.Path = directory;
    t.after(() => {
        if (originalPath === undefined) delete process.env.Path;
        else process.env.Path = originalPath;
    });
    return directory;
}

test('Windows probes and resolver reject missing Gemini commands', windowsOnly, async (t) => {
    await makeWindowsFixture(t);
    assert.equal(isCommandAvailable('gemini'), false);
    assert.equal(await checkCommandAvailable('gemini'), false);
    assert.equal(await resolveAvailableCliCommand({
        envVarName: 'GEMINI_CLI_PATH',
        defaultCommands: ['gemini'],
        env: { ...process.env, GEMINI_CLI_PATH: 'missing-gemini-override' },
        appendWindowsSuffixes: true
    }), null);
});

test('Windows probes accept a shim that exits 1 and resolve an override with spaces', windowsOnly, async (t) => {
    const directory = await makeWindowsFixture(t);
    const shim = join(directory, 'Gemini override.cmd');
    const shimContents = '@echo off\r\nif "%~1"=="--help" exit /b 1\r\nexit /b 9009\r\n';
    await writeFile(shim, shimContents);
    await writeFile(join(directory, 'gemini.cmd'), shimContents);

    for (const command of ['gemini', 'gemini.cmd', shim, `"${shim}"`]) {
        assert.equal(isCommandAvailable(command), true, command);
        assert.equal(await checkCommandAvailable(command), true, command);
    }

    assert.equal(await resolveAvailableCliCommand({
        envVarName: 'GEMINI_CLI_PATH',
        defaultCommands: ['gemini'],
        env: { ...process.env, GEMINI_CLI_PATH: shim },
        appendWindowsSuffixes: true
    }), shim);
});

test('Windows resolver searches the supplied Path for a bare override', windowsOnly, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'cli override '));
    t.after(() => rm(directory, { recursive: true, force: true }));
    await writeFile(join(directory, 'gemini-env-override.cmd'), '@exit /b 1\r\n');

    assert.equal(await resolveAvailableCliCommand({
        envVarName: 'GEMINI_CLI_PATH',
        defaultCommands: ['gemini'],
        env: {
            Path: directory,
            SystemRoot: process.env.SystemRoot,
            GEMINI_CLI_PATH: 'gemini-env-override'
        },
        appendWindowsSuffixes: true
    }), 'gemini-env-override');
});

test('Windows async probe keeps a slow shim available when help times out', windowsOnly, async (t) => {
    const directory = await makeWindowsFixture(t);
    const shim = join(directory, 'slow gemini.cmd');
    await writeFile(shim, '@echo off\r\ntype nul > "%~dp0started"\r\n:wait\r\ngoto wait\r\n');

    assert.equal(await checkCommandAvailable(shim, ['--help'], { timeoutMs: 500 }), true);
    await access(join(directory, 'started'));
});

test('Non-Windows probe branch handles a native executable and ENOENT', async () => {
    const args = ['-e', 'process.exit(1)'];
    const missing = join(tmpdir(), 'dr-claw-cli-probe-does-not-exist', 'gemini');

    assert.equal(isCommandAvailable(process.execPath, args, 'linux'), true);
    assert.equal(await checkCommandAvailable(process.execPath, args, { platform: 'linux' }), true);
    assert.equal(isCommandAvailable(missing, args, 'linux'), false);
    assert.equal(await checkCommandAvailable(missing, args, { platform: 'linux' }), false);
});
