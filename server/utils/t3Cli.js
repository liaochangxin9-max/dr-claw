import path from 'path';
import { fileURLToPath } from 'url';
import crossSpawn from 'cross-spawn';

const T3_COMMAND = 't3';
const DEFAULT_TIMEOUT_MS = 30_000;
const PROBE_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024; // 1 MiB
const SHOW_MAX_OUTPUT_BYTES = 8 * 1024 * 1024; // 8 MiB
const MAX_STDERR_BYTES = 64 * 1024; // 64 KiB
const SHOW_MESSAGE_LIMIT = 200;
const MAX_ERROR_SNIPPET_CHARS = 240;
const MAX_PROJECT_PATH_LENGTH = 1024;

// Fixed trusted directory so cmd.exe / cross-spawn never execute untrusted binaries from a request projectPath.
const SAFE_CWD = path.dirname(fileURLToPath(import.meta.url));

const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SAFE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
const SAFE_OPTION_PART_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// Reject ASCII control chars and Windows cmd.exe / shell metacharacters.
const UNSAFE_PATH_CHARS_RE = /[\x00-\x1f\x7f&|<>^%!"`;*?()]/;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const WINDOWS_UNC_RE = /^\\\\[^\\/]+\\[^\\/]+/;
const POSIX_ABS_RE = /^\//;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function summarizeText(value, maxChars = MAX_ERROR_SNIPPET_CHARS) {
  if (typeof value !== 'string') return '';
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  if (collapsed.length <= maxChars) return collapsed;
  return `${collapsed.slice(0, maxChars - 3)}...`;
}

function createCliError(message, code, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function validateProjectPath(projectPath) {
  if (typeof projectPath !== 'string' || projectPath.length === 0) {
    throw createCliError('Invalid projectPath: must be a non-empty string', 'T3_CLI_INVALID_INPUT');
  }
  if (projectPath.length > MAX_PROJECT_PATH_LENGTH) {
    throw createCliError('Invalid projectPath: exceeds maximum length', 'T3_CLI_INVALID_INPUT');
  }
  if (projectPath.trim() !== projectPath) {
    throw createCliError('Invalid projectPath: leading or trailing whitespace is not allowed', 'T3_CLI_INVALID_INPUT');
  }
  if (projectPath.startsWith('-')) {
    throw createCliError('Invalid projectPath: cannot start with "-"', 'T3_CLI_INVALID_INPUT');
  }
  if (UNSAFE_PATH_CHARS_RE.test(projectPath)) {
    throw createCliError('Invalid projectPath: contains disallowed control or shell characters', 'T3_CLI_INVALID_INPUT');
  }

  const isWinDrive = WINDOWS_DRIVE_RE.test(projectPath);
  const isWinUnc = WINDOWS_UNC_RE.test(projectPath);
  const isPosixAbs = POSIX_ABS_RE.test(projectPath);
  if (!isWinDrive && !isWinUnc && !isPosixAbs) {
    throw createCliError('Invalid projectPath: must be an absolute path', 'T3_CLI_INVALID_INPUT');
  }

  const colonTail = isWinDrive ? projectPath.slice(2) : projectPath;
  if (colonTail.includes(':')) {
    throw createCliError('Invalid projectPath: unexpected ":" character', 'T3_CLI_INVALID_INPUT');
  }

  return projectPath;
}

function validateThreadId(threadId) {
  if (typeof threadId !== 'string' || !SAFE_ID_RE.test(threadId)) {
    throw createCliError('Invalid threadId: must be a safe non-empty identifier', 'T3_CLI_INVALID_INPUT');
  }
  return threadId;
}

function validateText(text) {
  if (typeof text !== 'string') {
    throw createCliError('Invalid text: must be a string', 'T3_CLI_INVALID_INPUT');
  }
  if (text.includes('\0')) {
    throw createCliError('Invalid text: NUL byte is not allowed', 'T3_CLI_INVALID_INPUT');
  }
  if (text.trim().length === 0) {
    throw createCliError('Invalid text: message cannot be empty', 'T3_CLI_INVALID_INPUT');
  }
  return text;
}

function validateSelection(selection) {
  if (!isPlainObject(selection)) {
    throw createCliError('Invalid selection: must be an object with provider and model', 'T3_CLI_INVALID_INPUT');
  }

  const { provider, model, optionKey, effort } = selection;

  if (typeof provider !== 'string' || !SAFE_ID_RE.test(provider)) {
    throw createCliError('Invalid selection.provider: must be a safe non-empty identifier', 'T3_CLI_INVALID_INPUT');
  }
  if (typeof model !== 'string' || !SAFE_MODEL_RE.test(model)) {
    throw createCliError('Invalid selection.model: must be a safe non-empty model slug', 'T3_CLI_INVALID_INPUT');
  }

  if (effort === undefined || effort === null) {
    return { provider, model, optionKey: null, effort: null };
  }
  if (typeof effort !== 'string') {
    throw createCliError('Invalid selection.effort: must be a string when provided', 'T3_CLI_INVALID_INPUT');
  }
  if (effort.trim() === '') {
    return { provider, model, optionKey: null, effort: null };
  }

  if (!SAFE_OPTION_PART_RE.test(effort)) {
    throw createCliError('Invalid selection.effort: contains disallowed characters', 'T3_CLI_INVALID_INPUT');
  }
  if (typeof optionKey !== 'string' || !SAFE_OPTION_PART_RE.test(optionKey)) {
    throw createCliError('Invalid selection.optionKey: required safe key when effort is set', 'T3_CLI_INVALID_INPUT');
  }

  return { provider, model, optionKey, effort };
}

function buildSelectionArgs(selection) {
  const args = ['--provider', selection.provider, '--model', selection.model];
  if (selection.effort && selection.optionKey) {
    args.push('--option', `${selection.optionKey}=${selection.effort}`);
  }
  return args;
}

function buildSafeEnv(baseEnv = process.env) {
  const env = { ...baseEnv };
  // Prevent Windows cmd.exe from resolving bare "t3" in the current working directory before PATH.
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === 'nodefaultcurrentdirectoryinexepath') {
      delete env[key];
    }
  }
  env.NoDefaultCurrentDirectoryInExePath = '1';

  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path');
  if (pathKey && typeof env[pathKey] === 'string') {
    env[pathKey] = env[pathKey]
      .split(path.delimiter)
      .filter((entry) => {
        const trimmed = entry.trim();
        return trimmed !== '' && trimmed !== '.' && trimmed !== './' && trimmed !== '.\\';
      })
      .join(path.delimiter);
  }

  return env;
}

function parseJsonArray(rawStdout, label) {
  const cleaned = rawStdout.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw createCliError(`${label} returned invalid JSON`, 'T3_CLI_INVALID_RESULT');
  }
  if (!Array.isArray(parsed)) {
    throw createCliError(`${label} returned non-array JSON result`, 'T3_CLI_INVALID_RESULT');
  }
  return parsed;
}

function parseJsonObject(rawStdout, label) {
  const cleaned = rawStdout.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw createCliError(`${label} returned empty output`, 'T3_CLI_INVALID_RESULT');
  }

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw createCliError(`${label} returned invalid JSON`, 'T3_CLI_INVALID_RESULT');
  }

  if (!isPlainObject(parsed)) {
    throw createCliError(`${label} returned non-object JSON result`, 'T3_CLI_INVALID_RESULT');
  }

  return parsed;
}

function collectNonEmptyStrings(values) {
  const found = [];
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      found.push(value.trim());
    }
  }
  return found;
}

function resolveConsistentThreadId(values, label) {
  const candidates = collectNonEmptyStrings(values);
  if (candidates.length === 0) return null;
  const unique = new Set(candidates);
  if (unique.size > 1) {
    throw createCliError(`${label} returned conflicting threadId values`, 'T3_CLI_INVALID_RESULT');
  }
  return candidates[0];
}

function extractDispatchResult(payload, label, expectedThreadId = null) {
  const threadId = resolveConsistentThreadId(
    [payload.threadId, payload.thread?.threadId, payload.thread?.id],
    label,
  );
  if (!threadId) {
    throw createCliError(`${label} returned invalid result: missing threadId`, 'T3_CLI_INVALID_RESULT');
  }
  if (expectedThreadId && threadId !== expectedThreadId) {
    throw createCliError(
      `${label} returned mismatched threadId: expected "${expectedThreadId}", got "${threadId}"`,
      'T3_CLI_INVALID_RESULT',
    );
  }

  const runIdCandidates = collectNonEmptyStrings([
    payload.runId,
    payload.run?.runId,
    payload.run?.id,
  ]);
  const runId = runIdCandidates[0] || null;
  if (!runId) {
    throw createCliError(`${label} returned invalid result: missing runId`, 'T3_CLI_INVALID_RESULT');
  }

  const linkCandidates = collectNonEmptyStrings([payload.link, payload.thread?.link]);
  const link = linkCandidates[0] || null;

  return link ? { threadId, runId, link } : { threadId, runId };
}

function validateShowResult(payload, expectedThreadId) {
  const label = 't3 thread show';
  if (!isPlainObject(payload.thread)) {
    throw createCliError(`${label} returned invalid result: missing thread object`, 'T3_CLI_INVALID_RESULT');
  }
  const threadId = resolveConsistentThreadId(
    [payload.thread.threadId, payload.thread.id, payload.threadId],
    label,
  );
  if (!threadId) {
    throw createCliError(`${label} returned invalid result: missing thread id`, 'T3_CLI_INVALID_RESULT');
  }
  if (threadId !== expectedThreadId) {
    throw createCliError(
      `${label} returned mismatched threadId: expected "${expectedThreadId}", got "${threadId}"`,
      'T3_CLI_INVALID_RESULT',
    );
  }
  if (!Array.isArray(payload.messages)) {
    throw createCliError(`${label} returned invalid result: messages must be an array`, 'T3_CLI_INVALID_RESULT');
  }

  return 'error' in payload ? payload : { ...payload, error: null };
}

function validateConfigureResult(payload, expectedThreadId, selection) {
  const label = 't3 thread configure';
  const returnedThreadId = resolveConsistentThreadId(
    [payload.threadId, payload.thread?.threadId, payload.thread?.id],
    label,
  );
  if (returnedThreadId && returnedThreadId !== expectedThreadId) {
    throw createCliError(
      `${label} returned mismatched threadId: expected "${expectedThreadId}", got "${returnedThreadId}"`,
      'T3_CLI_INVALID_RESULT',
    );
  }

  if (typeof payload.instanceId !== 'string' || !payload.instanceId.trim()) {
    throw createCliError(`${label} returned invalid result: missing instanceId`, 'T3_CLI_INVALID_RESULT');
  }
  if (payload.instanceId !== selection.provider) {
    throw createCliError(
      `${label} mismatch: expected provider "${selection.provider}", got "${payload.instanceId}"`,
      'T3_CLI_CONFIG_MISMATCH',
    );
  }

  if (typeof payload.model !== 'string' || !payload.model.trim()) {
    throw createCliError(`${label} returned invalid result: missing model`, 'T3_CLI_INVALID_RESULT');
  }
  if (payload.model !== selection.model) {
    throw createCliError(
      `${label} mismatch: expected model "${selection.model}", got "${payload.model}"`,
      'T3_CLI_CONFIG_MISMATCH',
    );
  }

  let optionMap = null;
  if (Array.isArray(payload.options)) {
    optionMap = {};
    for (const item of payload.options) {
      if (!isPlainObject(item) || typeof item.id !== 'string' || !item.id.trim()) {
        throw createCliError(`${label} returned invalid result: option entry must have an id`, 'T3_CLI_INVALID_RESULT');
      }
      optionMap[item.id] = item.value;
    }
  } else if (isPlainObject(payload.options)) {
    optionMap = payload.options;
  } else if (payload.options !== undefined && payload.options !== null) {
    throw createCliError(`${label} returned invalid result: options must be an object or array`, 'T3_CLI_INVALID_RESULT');
  }

  // Some T3 CLI versions/providers omit `options` in `thread configure --json` output even when
  // `--option` is accepted with exit code 0. Only reject when `options` is returned with a conflicting value.
  if (selection.effort && selection.optionKey && optionMap && selection.optionKey in optionMap) {
    const actualValue = optionMap[selection.optionKey];
    const isScalar =
      typeof actualValue === 'string' ||
      typeof actualValue === 'number' ||
      typeof actualValue === 'boolean';
    if (!isScalar || String(actualValue) !== selection.effort) {
      throw createCliError(
        `${label} mismatch: expected option ${selection.optionKey}="${selection.effort}", got "${actualValue ?? 'none'}"`,
        'T3_CLI_CONFIG_MISMATCH',
      );
    }
  }

  return payload;
}

function runT3Command({
  args,
  label,
  stdinText = undefined,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES,
  spawnFn = crossSpawn,
  baseEnv = process.env,
}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(createCliError('Invalid timeoutMs: must be a positive number', 'T3_CLI_INVALID_INPUT'));
  }
  if (!Number.isFinite(maxOutputBytes) || maxOutputBytes <= 0) {
    return Promise.reject(createCliError('Invalid maxOutputBytes: must be a positive number', 'T3_CLI_INVALID_INPUT'));
  }

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnFn(T3_COMMAND, args, {
        cwd: SAFE_CWD,
        env: buildSafeEnv(baseEnv),
        shell: false,
        windowsHide: true,
        stdio: [stdinText !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      reject(createCliError(`${label} failed to spawn: ${summarizeText(err?.message || String(err))}`, 'T3_CLI_SPAWN_ERROR', { cause: err }));
      return;
    }

    let settled = false;
    const stdoutChunks = [];
    let stdoutBytes = 0;
    const stderrChunks = [];
    let stderrBytes = 0;

    const killChild = () => {
      try {
        child.kill?.('SIGTERM');
      } catch {
        // Ignore kill failures on already-exited processes.
      }
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };

    const finishSuccess = (stdout) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(stdout);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      killChild();
      finishError(createCliError(`${label} timed out after ${timeoutMs}ms`, 'T3_CLI_TIMEOUT'));
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      stdoutBytes += buf.length;
      if (stdoutBytes > maxOutputBytes) {
        killChild();
        finishError(
          createCliError(
            `${label} output exceeded limit of ${maxOutputBytes} bytes`,
            'T3_CLI_OUTPUT_LIMIT',
          ),
        );
        return;
      }
      stdoutChunks.push(buf);
    });

    child.stderr?.on('data', (chunk) => {
      if (settled || stderrBytes >= MAX_STDERR_BYTES) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      const remaining = MAX_STDERR_BYTES - stderrBytes;
      const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
      stderrChunks.push(slice);
      stderrBytes += slice.length;
    });

    child.on('error', (err) => {
      if (err?.code === 'ENOENT') {
        finishError(
          createCliError('T3 CLI ("t3") is not installed or not found on PATH', 'T3_CLI_NOT_FOUND', { cause: err }),
        );
        return;
      }
      finishError(
        createCliError(
          `${label} failed to start: ${summarizeText(err?.message || String(err))}`,
          'T3_CLI_SPAWN_ERROR',
          { cause: err },
        ),
      );
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');

      if (code === 0) {
        finishSuccess(stdout);
        return;
      }

      if (code === 127 || code === 9009) {
        finishError(
          createCliError('T3 CLI ("t3") is not installed or not found on PATH', 'T3_CLI_NOT_FOUND', {
            exitCode: code,
            stderr: summarizeText(stderr),
          }),
        );
        return;
      }

      const detail = summarizeText(stderr) || summarizeText(stdout);
      const reason = signal ? `terminated by ${signal}` : `exited with code ${code ?? 'unknown'}`;
      const message = detail ? `${label} ${reason}: ${detail}` : `${label} ${reason}`;
      finishError(
        createCliError(message, 'T3_CLI_EXIT_ERROR', {
          exitCode: code,
          signal: signal ?? null,
          stderr: summarizeText(stderr),
        }),
      );
    });

    if (stdinText !== undefined) {
      if (!child.stdin) {
        killChild();
        finishError(createCliError(`${label} failed: stdin pipe is unavailable`, 'T3_CLI_STDIN_ERROR'));
        return;
      }
      child.stdin.on('error', () => {
        // Ignore EPIPE when child exits before consuming stdin; close/error handler reports the real failure.
      });
      child.stdin.end(stdinText, 'utf8');
    }
  });
}

export function createT3Cli(defaults = {}) {
  const defaultTimeoutMs = defaults.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const defaultProbeTimeoutMs = defaults.probeTimeoutMs ?? PROBE_TIMEOUT_MS;
  const defaultMaxOutputBytes = defaults.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const defaultShowMaxOutputBytes = defaults.showMaxOutputBytes ?? SHOW_MAX_OUTPUT_BYTES;
  const getSpawn = () => defaults.spawn ?? crossSpawn;

  return {
    async start(projectPath, text, selection, options = {}) {
      const safePath = validateProjectPath(projectPath);
      const safeText = validateText(text);
      const safeSelection = validateSelection(selection);
      const args = [
        'thread',
        'start',
        safePath,
        '-',
        ...buildSelectionArgs(safeSelection),
        '--json',
      ];
      const stdout = await runT3Command({
        args,
        label: 't3 thread start',
        stdinText: safeText,
        timeoutMs: options.timeoutMs ?? defaultTimeoutMs,
        maxOutputBytes: options.maxOutputBytes ?? defaultMaxOutputBytes,
        spawnFn: getSpawn(),
        baseEnv: options.env ?? defaults.env ?? process.env,
      });
      const parsed = parseJsonObject(stdout, 't3 thread start');
      return extractDispatchResult(parsed, 't3 thread start');
    },

    async send(threadId, text, options = {}) {
      const safeThreadId = validateThreadId(threadId);
      const safeText = validateText(text);
      const args = ['thread', 'send', safeThreadId, '-', '--json'];
      const stdout = await runT3Command({
        args,
        label: 't3 thread send',
        stdinText: safeText,
        timeoutMs: options.timeoutMs ?? defaultTimeoutMs,
        maxOutputBytes: options.maxOutputBytes ?? defaultMaxOutputBytes,
        spawnFn: getSpawn(),
        baseEnv: options.env ?? defaults.env ?? process.env,
      });
      const parsed = parseJsonObject(stdout, 't3 thread send');
      return extractDispatchResult(parsed, 't3 thread send', safeThreadId);
    },

    async configure(threadId, selection, options = {}) {
      const safeThreadId = validateThreadId(threadId);
      const safeSelection = validateSelection(selection);
      const args = [
        'thread',
        'configure',
        safeThreadId,
        ...buildSelectionArgs(safeSelection),
        '--json',
      ];
      const stdout = await runT3Command({
        args,
        label: 't3 thread configure',
        timeoutMs: options.timeoutMs ?? defaultTimeoutMs,
        maxOutputBytes: options.maxOutputBytes ?? defaultMaxOutputBytes,
        spawnFn: getSpawn(),
        baseEnv: options.env ?? defaults.env ?? process.env,
      });
      const parsed = parseJsonObject(stdout, 't3 thread configure');
      return validateConfigureResult(parsed, safeThreadId, safeSelection);
    },

    async show(threadId, options = {}) {
      const safeThreadId = validateThreadId(threadId);
      const args = ['thread', 'show', safeThreadId, '--messages', String(SHOW_MESSAGE_LIMIT), '--json'];
      const stdout = await runT3Command({
        args,
        label: 't3 thread show',
        timeoutMs: options.timeoutMs ?? defaultTimeoutMs,
        maxOutputBytes: options.maxOutputBytes ?? defaultShowMaxOutputBytes,
        spawnFn: getSpawn(),
        baseEnv: options.env ?? defaults.env ?? process.env,
      });
      const parsed = parseJsonObject(stdout, 't3 thread show');
      return validateShowResult(parsed, safeThreadId);
    },

    async list(projectPath, options = {}) {
      const safePath = validateProjectPath(projectPath);
      const args = ['thread', 'list', '--project', safePath, '--json'];
      const stdout = await runT3Command({
        args,
        label: 't3 thread list',
        timeoutMs: options.timeoutMs ?? defaultTimeoutMs,
        maxOutputBytes: options.maxOutputBytes ?? defaultShowMaxOutputBytes,
        spawnFn: getSpawn(),
        baseEnv: options.env ?? defaults.env ?? process.env,
      });
      const rawItems = parseJsonArray(stdout, 't3 thread list');
      return rawItems
        .filter((item) => isPlainObject(item) && typeof (item.threadId || item.id) === 'string')
        .map((item) => ({
          threadId: String(item.threadId || item.id).trim(),
          title: typeof item.title === 'string' ? item.title.trim() : '',
          model: typeof item.model === 'string' ? item.model.trim() : '',
          providerInstanceId: typeof item.providerInstanceId === 'string' ? item.providerInstanceId.trim() : '',
          status: typeof item.status === 'string' ? item.status.trim() : 'unknown',
          latestRunId: typeof item.latestRunId === 'string' ? item.latestRunId : null,
          link: typeof item.link === 'string' ? item.link : null,
          archived: Boolean(item.archived),
          parentThreadId: typeof item.parentThreadId === 'string' && item.parentThreadId.trim() ? item.parentThreadId.trim() : null,
          updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : (typeof item.createdAt === 'string' ? item.createdAt : ''),
        }))
        .filter((item) => SAFE_ID_RE.test(item.threadId));
    },

    async probe(options = {}) {
      const stdout = await runT3Command({
        args: ['--version'],
        label: 't3 --version',
        timeoutMs: options.timeoutMs ?? defaultProbeTimeoutMs,
        maxOutputBytes: options.maxOutputBytes ?? defaultMaxOutputBytes,
        spawnFn: getSpawn(),
        baseEnv: options.env ?? defaults.env ?? process.env,
      });
      const version = stdout
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);
      if (!version) {
        throw createCliError('t3 --version returned empty version output', 'T3_CLI_INVALID_RESULT');
      }
      return version;
    },
  };
}

export const t3Cli = createT3Cli();
