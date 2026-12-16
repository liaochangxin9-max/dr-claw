import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import { extractOfficePreview, isOfficePreviewExtension } from '../utils/officePreview.js';

const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drclaw-office-preview-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

describe('officePreview', () => {
  it('recognizes supported office extensions', () => {
    expect(isOfficePreviewExtension('paper.docx')).toBe(true);
    expect(isOfficePreviewExtension('slides.PPTX')).toBe(true);
    expect(isOfficePreviewExtension('results.xlsx')).toBe(true);
    expect(isOfficePreviewExtension('notes.md')).toBe(false);
    expect(isOfficePreviewExtension('paper.pdf')).toBe(false);
  });

  it('extracts DOCX headings, paragraphs, track changes, tables, and advisor comments', async () => {
    const dir = makeTempDir();
    const docxPath = path.join(dir, 'manuscript.docx');
    const zip = new AdmZip();

    zip.addFile(
      'word/document.xml',
      Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p>
              <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
              <w:r><w:t>1. Introduction</w:t></w:r>
            </w:p>
            <w:p>
              <w:r><w:t>Joint </w:t></w:r>
              <w:del><w:r><w:delText>old</w:delText></w:r></w:del>
              <w:ins><w:r><w:t>optimal</w:t></w:r></w:ins>
              <w:r><w:t> stop spacing &amp; alignment.</w:t></w:r>
            </w:p>
            <w:tbl>
              <w:tr>
                <w:tc><w:p><w:r><w:t>Mode</w:t></w:r></w:p></w:tc>
                <w:tc><w:p><w:r><w:t>Spacing</w:t></w:r></w:p></w:tc>
              </w:tr>
              <w:tr>
                <w:tc><w:p><w:r><w:t>Bus</w:t></w:r></w:p></w:tc>
                <w:tc><w:p><w:r><w:t>0.5 km</w:t></w:r></w:p></w:tc>
              </w:tr>
            </w:tbl>
          </w:body>
        </w:document>`,
        'utf8',
      ),
    );
    zip.addFile(
      'word/comments.xml',
      Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?>
        <w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:comment w:id="1" w:author="Jia Yao" w:date="2026-11-30T10:00:00Z">
            <w:p><w:r><w:t>Clarify transfer penalty notation.</w:t></w:r></w:p>
          </w:comment>
        </w:comments>`,
        'utf8',
      ),
    );
    zip.writeZip(docxPath);

    const preview = await extractOfficePreview(docxPath);
    expect(preview.kind).toBe('docx');
    expect(preview.format).toBe('markdown');
    expect(preview.metadata.comments).toBe(1);
    expect(preview.metadata.tables).toBe(1);
    expect(preview.metadata.hasTrackChanges).toBe(true);
    expect(preview.content).toContain('# 1. Introduction');
    expect(preview.content).toContain('[-old]');
    expect(preview.content).toContain('[+optimal]');
    expect(preview.content).toContain('stop spacing & alignment.');
    expect(preview.content).toContain('| Mode | Spacing |');
    expect(preview.content).toContain('| Bus | 0.5 km |');
    expect(preview.content).toContain('Jia Yao (2026-11-30)');
    expect(preview.content).toContain('Clarify transfer penalty notation.');
  });

  it('extracts PPTX slides in numeric order with speaker notes', async () => {
    const dir = makeTempDir();
    const pptxPath = path.join(dir, 'talk.pptx');
    const zip = new AdmZip();

    zip.addFile(
      'ppt/slides/slide1.xml',
      Buffer.from('<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:t>Bus-Subway Design</a:t></a:p><a:p><a:t>Motivation</a:t></a:p></p:sld>'),
    );
    zip.addFile(
      'ppt/slides/slide2.xml',
      Buffer.from('<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:t>Results</a:t></a:p><a:p><a:t>Misalignment gains</a:t></a:p></p:sld>'),
    );
    zip.addFile(
      'ppt/notesSlides/notesSlide2.xml',
      Buffer.from('<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:t>Emphasize Figure 10 here.</a:t></a:p></p:notes>'),
    );
    zip.writeZip(pptxPath);

    const preview = await extractOfficePreview(pptxPath);
    expect(preview.kind).toBe('pptx');
    expect(preview.metadata.slides).toBe(2);
    expect(preview.content).toContain('## Slide 1: Bus-Subway Design');
    expect(preview.content).toContain('## Slide 2: Results');
    expect(preview.content).toContain('讲注：Emphasize Figure 10 here.');
  });

  it('extracts XLSX sheets with shared strings and sparse column alignment', async () => {
    const dir = makeTempDir();
    const xlsxPath = path.join(dir, 'table.xlsx');
    const zip = new AdmZip();

    zip.addFile(
      'xl/workbook.xml',
      Buffer.from('<workbook><sheets><sheet name="Sensitivity" sheetId="1"/></sheets></workbook>'),
    );
    zip.addFile(
      'xl/sharedStrings.xml',
      Buffer.from('<sst><si><t>Case</t></si><si><t>Distance</t></si><si><t>Base</t></si></sst>'),
    );
    zip.addFile(
      'xl/worksheets/sheet1.xml',
      Buffer.from(
        `<worksheet><sheetData>
          <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
          <row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>12.5</v></c></row>
        </sheetData></worksheet>`,
      ),
    );
    zip.writeZip(xlsxPath);

    const preview = await extractOfficePreview(xlsxPath);
    expect(preview.kind).toBe('xlsx');
    expect(preview.metadata.sheets).toBe(1);
    expect(preview.content).toContain('## Sensitivity');
    expect(preview.content).toContain('| Case |  | Distance |');
    expect(preview.content).toContain('| Base |  | 12.5 |');
  });

  it('extracts real pilot DOCX manuscript cleanly without binary garbage', async () => {
    const pilotDocx = 'D:\\workspace\\dr-claw-pilot\\香港会议论文代码\\03_论文版本\\当前稿\\考虑组合出行的公交—地铁站点联合布局及出行距离影响.docx';
    if (!fs.existsSync(pilotDocx)) return;
    const preview = await extractOfficePreview(pilotDocx);
    expect(preview.kind).toBe('docx');
    expect(preview.metadata.paragraphs).toBeGreaterThan(5);
    expect(preview.content).not.toContain('PK\x03\x04');
  });
});
