export const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']);
export const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus']);
export const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv', 'flv', 'avi']);
export const MARKDOWN_EXTENSIONS = new Set(['md', 'mdx']);
export const HTML_EXTENSIONS = new Set(['html', 'htm']);
export const OFFICE_PREVIEW_EXTENSIONS = new Set(['docx', 'pptx', 'xlsx']);
export const TABLE_EXTENSIONS = new Set(['csv', 'tsv']);
export const BINARY_NON_EDITABLE_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'zip', 'tar', 'gz', 'rar', '7z',
  ...IMAGE_EXTENSIONS,
  ...AUDIO_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
]);
export const CODE_EXTENSIONS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h',
  'cs', 'swift', 'kt', 'scala', 'sh', 'bash', 'zsh', 'css', 'scss', 'less',
  'sql', 'yaml', 'yml', 'toml', 'xml',
]);

export function getFileExtension(nameOrPath: string): string {
  return nameOrPath.includes('.') ? (nameOrPath.split('.').pop()?.toLowerCase() || '') : '';
}
