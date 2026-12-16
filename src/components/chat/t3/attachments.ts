import { createUuid } from './api';
import type { T3TextAttachment } from './types';

export const MAX_ATTACHMENT_BYTES = 64 * 1024; // 64 KiB

const BINARY_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'tiff', 'tif', 'avif', 'heic',
  'mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'mp4', 'mov', 'avi', 'mkv', 'webm',
  'zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar',
  'exe', 'dll', 'so', 'dylib', 'bin', 'class', 'pyc', 'wasm', 'sqlite', 'db',
  'ttf', 'otf', 'woff', 'woff2', 'eot',
]);

export const TEXT_FILE_ACCEPT = [
  'text/*',
  'application/json',
  'application/xml',
  'application/javascript',
  'application/typescript',
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl',
  '.yaml', '.yml', '.toml', '.xml', '.html', '.htm', '.css',
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs',
  '.py', '.r', '.sql', '.sh', '.bash', '.ps1',
  '.tex', '.bib', '.log', '.ini', '.cfg', '.conf',
].join(',');

export type AttachmentRejectionReason = 'binary' | 'tooLarge' | 'totalLimit' | 'readError';

export interface AttachmentRejection {
  fileName: string;
  reason: AttachmentRejectionReason;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  return `${kib >= 10 ? kib.toFixed(0) : kib.toFixed(1)} KiB`;
}

export function getTotalAttachmentBytes(attachments: T3TextAttachment[]): number {
  return attachments.reduce((sum, item) => sum + item.bytes, 0);
}

function getFileExtension(name: string): string {
  const dotIndex = name.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex === name.length - 1) return '';
  return name.slice(dotIndex + 1).toLowerCase();
}

function isBinaryMime(mime: string): boolean {
  if (!mime) return false;
  const lower = mime.toLowerCase();
  if (lower.startsWith('text/')) return false;
  if (
    lower === 'application/json' ||
    lower === 'application/xml' ||
    lower === 'application/javascript' ||
    lower === 'application/x-javascript' ||
    lower === 'application/typescript' ||
    lower === 'application/x-yaml' ||
    lower === 'application/toml' ||
    lower.endsWith('+json') ||
    lower.endsWith('+xml')
  ) {
    return false;
  }
  return (
    lower.startsWith('image/') ||
    lower.startsWith('audio/') ||
    lower.startsWith('video/') ||
    lower === 'application/pdf' ||
    lower === 'application/zip' ||
    lower === 'application/gzip' ||
    lower === 'application/octet-stream' ||
    lower.includes('officedocument') ||
    lower.includes('msword') ||
    lower.includes('ms-excel') ||
    lower.includes('ms-powerpoint')
  );
}

function isLikelyBinaryBytes(bytes: Uint8Array): boolean {
  const sampleLength = Math.min(bytes.length, 8192);
  if (sampleLength === 0) return false;

  let suspiciousCount = 0;
  for (let i = 0; i < sampleLength; i += 1) {
    const byte = bytes[i];
    if (byte === 0) return true; // NUL byte strongly indicates binary
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20 && byte !== 0x1b)) {
      suspiciousCount += 1;
    }
  }
  return suspiciousCount / sampleLength > 0.1;
}

export async function extractTextAttachments(
  files: FileList | File[],
  existing: T3TextAttachment[],
): Promise<{ added: T3TextAttachment[]; rejected: AttachmentRejection[] }> {
  const list = Array.from(files);
  const added: T3TextAttachment[] = [];
  const rejected: AttachmentRejection[] = [];
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: false });

  let runningTotal = getTotalAttachmentBytes(existing);

  for (const file of list) {
    const ext = getFileExtension(file.name);
    if (BINARY_EXTENSIONS.has(ext) || isBinaryMime(file.type)) {
      rejected.push({ fileName: file.name, reason: 'binary' });
      continue;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      rejected.push({ fileName: file.name, reason: 'tooLarge' });
      continue;
    }

    try {
      const buffer = await file.arrayBuffer();
      const uint8 = new Uint8Array(buffer);
      if (isLikelyBinaryBytes(uint8)) {
        rejected.push({ fileName: file.name, reason: 'binary' });
        continue;
      }

      const content = decoder.decode(uint8);
      const byteLength = encoder.encode(content).byteLength;

      if (byteLength > MAX_ATTACHMENT_BYTES) {
        rejected.push({ fileName: file.name, reason: 'tooLarge' });
        continue;
      }

      if (runningTotal + byteLength > MAX_ATTACHMENT_BYTES) {
        rejected.push({ fileName: file.name, reason: 'totalLimit' });
        continue;
      }

      runningTotal += byteLength;
      added.push({
        id: createUuid(),
        name: file.name,
        content,
        bytes: byteLength,
      });
    } catch {
      rejected.push({ fileName: file.name, reason: 'readError' });
    }
  }

  return { added, rejected };
}

function getSafeBacktickFence(content: string): string {
  const matches = content.match(/`{3,}/g);
  if (!matches) return '```';
  let maxLen = 3;
  for (const match of matches) {
    if (match.length >= maxLen) maxLen = match.length + 1;
  }
  return '`'.repeat(maxLen);
}

export function composeTurnText(draftText: string, attachments: T3TextAttachment[]): string {
  const trimmedDraft = draftText.trim();
  if (attachments.length === 0) return trimmedDraft;

  const formattedAttachments = attachments
    .map((attachment) => {
      const fence = getSafeBacktickFence(attachment.content);
      const body = attachment.content.replace(/\r\n/g, '\n');
      return `[Attachment: ${attachment.name}]\n${fence}\n${body}\n${fence}`;
    })
    .join('\n\n');

  if (!trimmedDraft) return formattedAttachments;
  return `${trimmedDraft}\n\n${formattedAttachments}`;
}
