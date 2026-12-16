import fsPromises from 'fs/promises';
import path from 'path';
import AdmZip from 'adm-zip';

const MAX_OFFICE_FILE_BYTES = 30 * 1024 * 1024; // 30 MiB
const MAX_OUTPUT_CHARS = 150_000;
const MAX_XLSX_ROWS = 120;
const MAX_XLSX_COLS = 20;

export const OFFICE_PREVIEW_EXTENSIONS = new Set(['.docx', '.pptx', '.xlsx']);

export function isOfficePreviewExtension(filePath) {
  if (typeof filePath !== 'string') return false;
  return OFFICE_PREVIEW_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function decodeXmlEntities(text) {
  if (!text) return '';
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function escapeTableCell(value) {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function formatMarkdownTable(rows) {
  const nonEmpty = rows.filter((r) => r.some((cell) => String(cell || '').trim() !== ''));
  if (nonEmpty.length === 0) return '';
  const colCount = Math.max(...nonEmpty.map((r) => r.length));
  if (colCount === 0) return '';
  const padRow = (row) => Array.from({ length: colCount }, (_, idx) => escapeTableCell(row[idx] ?? ''));
  const header = padRow(nonEmpty[0]);
  const sep = Array.from({ length: colCount }, () => '---');
  const body = nonEmpty.slice(1).map(padRow);
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ];
  return lines.join('\n');
}

function extractXmlTextNodes(xml, tagPattern) {
  const parts = [];
  let match;
  tagPattern.lastIndex = 0;
  while ((match = tagPattern.exec(xml)) !== null) {
    parts.push(decodeXmlEntities(match[1]));
  }
  return parts.join('');
}

function extractWordParagraphText(pXml) {
  let hasTrackChanges = false;
  // Normalize deletions and insertions into readable markers before extracting text runs
  let normalized = pXml.replace(/<w:del\b[^>]*>([\s\S]*?)<\/w:del>/g, (_, inner) => {
    const delText = extractXmlTextNodes(inner, /<w:delText\b[^>]*>([\s\S]*?)<\/w:delText>/g).trim();
    if (!delText) return '';
    hasTrackChanges = true;
    return `<w:t>[-${delText}]</w:t>`;
  });
  normalized = normalized.replace(/<w:ins\b[^>]*>([\s\S]*?)<\/w:ins>/g, (_, inner) => {
    const insText = extractXmlTextNodes(inner, /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g).trim();
    if (!insText) return '';
    hasTrackChanges = true;
    return `<w:t>[+${insText}]</w:t>`;
  });
  // Convert tabs/line breaks
  normalized = normalized
    .replace(/<w:tab\b[^>]*\/>/g, ' ')
    .replace(/<w:br\b[^>]*\/>/g, '\n');

  const text = extractXmlTextNodes(normalized, /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Detect heading style
  const styleMatch = pXml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/);
  const styleVal = styleMatch ? styleMatch[1] : '';
  let headingLevel = 0;
  const headingMatch = styleVal.match(/^(?:Heading|标题|Title)(\d)?$/i);
  if (headingMatch) {
    if (/^title$/i.test(styleVal)) headingLevel = 1;
    else headingLevel = Math.min(6, Math.max(1, Number(headingMatch[1] || 2)));
  } else if (/^[1-6]$/.test(styleVal)) {
    headingLevel = Number(styleVal);
  }

  return { text, headingLevel, hasTrackChanges };
}

function extractDocx(zip) {
  const docEntry = zip.getEntry('word/document.xml');
  if (!docEntry) {
    throw new Error('Invalid DOCX archive: missing word/document.xml');
  }
  const xml = docEntry.getData().toString('utf8');
  const bodyMatch = xml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/);
  const bodyXml = bodyMatch ? bodyMatch[1] : xml;

  const blocks = [];
  let paragraphCount = 0;
  let tableCount = 0;
  let hasTrackChanges = false;

  // Iterate top-level <w:p> and <w:tbl> in order
  const tokenRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  let match;
  while ((match = tokenRe.exec(bodyXml)) !== null) {
    const chunk = match[0];
    if (chunk.startsWith('<w:tbl')) {
      const rows = [];
      const rowRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
      let rowMatch;
      while ((rowMatch = rowRe.exec(chunk)) !== null) {
        const cells = [];
        const cellRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
        let cellMatch;
        while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
          const cellParagraphs = [];
          const pRe = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
          let pMatch;
          while ((pMatch = pRe.exec(cellMatch[1])) !== null) {
            const parsed = extractWordParagraphText(pMatch[0]);
            if (parsed.hasTrackChanges) hasTrackChanges = true;
            if (parsed.text) cellParagraphs.push(parsed.text);
          }
          cells.push(cellParagraphs.join(' '));
        }
        if (cells.length > 0) rows.push(cells);
      }
      const mdTable = formatMarkdownTable(rows);
      if (mdTable) {
        tableCount += 1;
        blocks.push(mdTable);
      }
    } else {
      const parsed = extractWordParagraphText(chunk);
      if (parsed.hasTrackChanges) hasTrackChanges = true;
      if (parsed.text) {
        paragraphCount += 1;
        if (parsed.headingLevel > 0) {
          blocks.push(`${'#'.repeat(parsed.headingLevel)} ${parsed.text}`);
        } else {
          blocks.push(parsed.text);
        }
      }
    }
  }

  // Extract Word comments if present (super useful for advisor-annotated manuscripts!)
  let commentCount = 0;
  const commentsEntry = zip.getEntry('word/comments.xml');
  if (commentsEntry) {
    const commentsXml = commentsEntry.getData().toString('utf8');
    const commentRe = /<w:comment\b([^>]*)>([\s\S]*?)<\/w:comment>/g;
    const commentLines = [];
    let cMatch;
    while ((cMatch = commentRe.exec(commentsXml)) !== null) {
      const attrs = cMatch[1] || '';
      const inner = cMatch[2] || '';
      const author = decodeXmlEntities((attrs.match(/w:author="([^"]*)"/) || [])[1] || 'Reviewer');
      const rawDate = (attrs.match(/w:date="([^"]*)"/) || [])[1] || '';
      const dateStr = rawDate ? rawDate.slice(0, 10) : '';
      const commentText = extractXmlTextNodes(inner, /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g).trim();
      if (commentText) {
        commentCount += 1;
        const meta = dateStr ? `${author} (${dateStr})` : author;
        commentLines.push(`- **${meta}**: ${commentText}`);
      }
    }
    if (commentLines.length > 0) {
      blocks.push(`---\n\n## Word 批注 (${commentLines.length})\n\n${commentLines.join('\n')}`);
    }
  }

  let content = blocks.join('\n\n').trim();
  let truncated = false;
  if (content.length > MAX_OUTPUT_CHARS) {
    content = `${content.slice(0, MAX_OUTPUT_CHARS)}\n\n…（文档较长，预览已截断，请下载原文件查看完整内容）`;
    truncated = true;
  }

  return {
    kind: 'docx',
    format: 'markdown',
    content: content || '（文档正文为空）',
    metadata: {
      paragraphs: paragraphCount,
      tables: tableCount,
      comments: commentCount,
      hasTrackChanges,
      truncated,
    },
  };
}

function extractDrawingParagraphs(xml) {
  const lines = [];
  const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pMatch;
  while ((pMatch = pRe.exec(xml)) !== null) {
    const text = extractXmlTextNodes(pMatch[1], /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g).trim();
    if (text) lines.push(text);
  }
  return lines;
}

function extractPptx(zip) {
  const slideEntries = zip
    .getEntries()
    .map((entry) => {
      const m = entry.entryName.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? { num: Number(m[1]), entry } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.num - b.num);

  if (slideEntries.length === 0) {
    throw new Error('Invalid PPTX archive: no slides found');
  }

  const sections = [];
  for (const { num, entry } of slideEntries) {
    const xml = entry.getData().toString('utf8');
    const lines = extractDrawingParagraphs(xml);
    const title = lines[0] ? `Slide ${num}: ${lines[0]}` : `Slide ${num}`;
    const bodyLines = lines.slice(1).map((line) => `- ${line}`);

    const notesEntry = zip.getEntry(`ppt/notesSlides/notesSlide${num}.xml`);
    let notesBlock = '';
    if (notesEntry) {
      const notesLines = extractDrawingParagraphs(notesEntry.getData().toString('utf8'))
        .filter((line) => !/^\d+$/.test(line));
      if (notesLines.length > 0) {
        notesBlock = `\n\n> 讲注：${notesLines.join(' ')}`;
      }
    }

    const section = [`## ${title}`, bodyLines.join('\n')].filter(Boolean).join('\n\n') + notesBlock;
    sections.push(section);
  }

  let content = sections.join('\n\n---\n\n').trim();
  let truncated = false;
  if (content.length > MAX_OUTPUT_CHARS) {
    content = `${content.slice(0, MAX_OUTPUT_CHARS)}\n\n…（幻灯片内容较长，预览已截断）`;
    truncated = true;
  }

  return {
    kind: 'pptx',
    format: 'markdown',
    content,
    metadata: {
      slides: slideEntries.length,
      truncated,
    },
  };
}

function columnLettersToIndex(letters) {
  let index = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    index = index * 26 + (upper.charCodeAt(i) - 64);
  }
  return Math.max(0, index - 1);
}

function extractXlsx(zip) {
  const sharedStrings = [];
  const ssEntry = zip.getEntry('xl/sharedStrings.xml');
  if (ssEntry) {
    const ssXml = ssEntry.getData().toString('utf8');
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let siMatch;
    while ((siMatch = siRe.exec(ssXml)) !== null) {
      sharedStrings.push(extractXmlTextNodes(siMatch[1], /<t\b[^>]*>([\s\S]*?)<\/t>/g));
    }
  }

  const sheetNames = [];
  const wbEntry = zip.getEntry('xl/workbook.xml');
  if (wbEntry) {
    const wbXml = wbEntry.getData().toString('utf8');
    const sheetRe = /<sheet\b[^>]*name="([^"]+)"[^>]*>/g;
    let sMatch;
    while ((sMatch = sheetRe.exec(wbXml)) !== null) {
      sheetNames.push(decodeXmlEntities(sMatch[1]));
    }
  }

  const sheetEntries = zip
    .getEntries()
    .map((entry) => {
      const m = entry.entryName.match(/^xl\/worksheets\/sheet(\d+)\.xml$/i);
      return m ? { num: Number(m[1]), entry } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.num - b.num);

  if (sheetEntries.length === 0) {
    throw new Error('Invalid XLSX archive: no worksheets found');
  }

  const sections = [];
  let truncated = false;

  for (let i = 0; i < sheetEntries.length; i += 1) {
    const { num, entry } = sheetEntries[i];
    const sheetName = sheetNames[i] || `Sheet ${num}`;
    const sheetXml = entry.getData().toString('utf8');
    const rows = [];
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rowMatch;
    let totalRowCount = 0;

    while ((rowMatch = rowRe.exec(sheetXml)) !== null) {
      totalRowCount += 1;
      if (rows.length >= MAX_XLSX_ROWS) {
        truncated = true;
        continue;
      }
      const rowCells = [];
      const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
      let cellMatch;
      while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
        const attrs = cellMatch[1] || '';
        const inner = cellMatch[2] || '';
        const refMatch = attrs.match(/r="([A-Z]+)\d+"/i);
        const colIdx = refMatch ? columnLettersToIndex(refMatch[1]) : rowCells.length;
        if (colIdx >= MAX_XLSX_COLS) {
          truncated = true;
          continue;
        }
        const typeMatch = attrs.match(/t="([^"]+)"/);
        const cellType = typeMatch ? typeMatch[1] : '';
        let val = '';
        if (cellType === 's') {
          const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          const idx = vMatch ? Number(vMatch[1]) : -1;
          val = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
        } else if (cellType === 'inlineStr') {
          val = extractXmlTextNodes(inner, /<t\b[^>]*>([\s\S]*?)<\/t>/g);
        } else if (cellType === 'b') {
          const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          val = vMatch && vMatch[1].trim() === '1' ? 'TRUE' : 'FALSE';
        } else {
          const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          val = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        }
        rowCells[colIdx] = val;
      }
      if (rowCells.some((c) => String(c || '').trim() !== '')) {
        rows.push(rowCells);
      }
    }

    const mdTable = formatMarkdownTable(rows);
    const note = totalRowCount > MAX_XLSX_ROWS ? `\n\n*（仅展示前 ${MAX_XLSX_ROWS} 行，共 ${totalRowCount} 行）*` : '';
    sections.push(`## ${sheetName}\n\n${mdTable || '（空工作表）'}${note}`);
  }

  let content = sections.join('\n\n').trim();
  if (content.length > MAX_OUTPUT_CHARS) {
    content = `${content.slice(0, MAX_OUTPUT_CHARS)}\n\n…（表格较长，预览已截断）`;
    truncated = true;
  }

  return {
    kind: 'xlsx',
    format: 'markdown',
    content,
    metadata: {
      sheets: sheetEntries.length,
      truncated,
    },
  };
}

export async function extractOfficePreview(resolvedPath) {
  const ext = path.extname(resolvedPath).toLowerCase();
  if (!OFFICE_PREVIEW_EXTENSIONS.has(ext)) {
    const err = new Error(`Unsupported office preview format: ${ext || 'unknown'}`);
    err.code = 'UNSUPPORTED_FORMAT';
    throw err;
  }
  const stat = await fsPromises.stat(resolvedPath);
  if (stat.size > MAX_OFFICE_FILE_BYTES) {
    const err = new Error('File exceeds 30 MiB preview limit');
    err.code = 'FILE_TOO_LARGE';
    throw err;
  }
  const buffer = await fsPromises.readFile(resolvedPath);
  const zip = new AdmZip(buffer);

  if (ext === '.docx') return extractDocx(zip);
  if (ext === '.pptx') return extractPptx(zip);
  return extractXlsx(zip);
}
