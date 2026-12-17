import JSZip from 'jszip';
import {saveOrDownloadBlob} from './nativeDownload';
import type {BuiltAgreementDoc, BuiltQuotationDoc, DocPageBlock, DocSection} from './docModel';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function makeParagraphXml(
  text: string,
  opts?: {
    bold?: boolean;
    color?: string;
    sizeHalfPt?: number;
    spaceBefore?: number;
    spaceAfter?: number;
    keepNext?: boolean;
    pageBreakBefore?: boolean;
    borderBottomColor?: string;
    isBullet?: boolean;
  },
): string {
  const lines = text.split('\n');
  return lines
    .map((line, idx) => {
      const pPrParts: string[] = [];
      if (opts?.pageBreakBefore && idx === 0) {
        pPrParts.push('<w:pageBreakBefore/>');
      }
      if (opts?.keepNext) {
        pPrParts.push('<w:keepNext/>');
      }
      if (opts?.borderBottomColor) {
        pPrParts.push(
          `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="${opts.borderBottomColor}"/></w:pBdr>`,
        );
      }
      if (opts?.isBullet && idx === 0) {
        pPrParts.push('<w:ind w:left="360" w:hanging="180"/>');
      }
      pPrParts.push(
        `<w:spacing w:before="${idx === 0 ? (opts?.spaceBefore ?? 60) : 20}" w:after="${idx === lines.length - 1 ? (opts?.spaceAfter ?? 80) : 20}" w:line="276" w:lineRule="auto"/>`,
      );

      const sz = opts?.sizeHalfPt ?? 20; // 20 = 10pt
      const color = opts?.color ?? '14202E';
      const boldTag = opts?.bold ? '<w:b/><w:bCs/>' : '';
      const rPr = `<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/>${boldTag}<w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`;
      const bulletPrefix =
        opts?.isBullet && idx === 0
          ? `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:b/><w:color w:val="F26A10"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">•  </w:t></w:r>`
          : '';
      return `<w:p><w:pPr>${pPrParts.join('')}</w:pPr>${bulletPrefix}<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`;
    })
    .join('');
}

function makeKvTableXml(rows: Array<{label: string; value: string}>, totalWidthTwips: number): string {
  const labelW = Math.round(totalWidthTwips * 0.34);
  const valW = totalWidthTwips - labelW;
  const rowsXml = rows
    .map((r, idx) => {
      const fill = idx % 2 === 0 ? 'F4F7FA' : 'FFFFFF';
      const valLines = r.value.split('\n');
      const valParas = valLines
        .map(
          (ln) =>
            `<w:p><w:pPr><w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:color w:val="14202E"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr><w:t xml:space="preserve">${escapeXml(ln)}</w:t></w:r></w:p>`,
        )
        .join('');
      return `<w:tr><w:trPr><w:cantSplit/></w:trPr>
        <w:tc><w:tcPr><w:tcW w:w="${labelW}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="70" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tcMar></w:tcPr>
          <w:p><w:pPr><w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:b/><w:bCs/><w:color w:val="0F3557"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr><w:t xml:space="preserve">${escapeXml(r.label)}</w:t></w:r></w:p>
        </w:tc>
        <w:tc><w:tcPr><w:tcW w:w="${valW}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="70" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tcMar></w:tcPr>${valParas}</w:tc>
      </w:tr>`;
    })
    .join('');

  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="${totalWidthTwips}" w:type="dxa"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="4" w:space="0" w:color="BFC8D2"/>
        <w:left w:val="single" w:sz="4" w:space="0" w:color="BFC8D2"/>
        <w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFC8D2"/>
        <w:right w:val="single" w:sz="4" w:space="0" w:color="BFC8D2"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="D5DCE5"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="D5DCE5"/>
      </w:tblBorders>
    </w:tblPr>
    <w:tblGrid><w:gridCol w:w="${labelW}"/><w:gridCol w:w="${valW}"/></w:tblGrid>
    ${rowsXml}
  </w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr></w:p>`;
}

function makeDataTableXml(
  table: NonNullable<DocSection['table']>,
  totalWidthTwips: number,
): string {
  const pcts = table.colWidthsPct || table.headers.map(() => Math.floor(100 / table.headers.length));
  const widths = pcts.map((p) => Math.round((totalWidthTwips * p) / 100));
  const diff = totalWidthTwips - widths.reduce((a, b) => a + b, 0);
  if (widths.length > 0) widths[0] += diff;

  const rightSet = new Set(table.rightAlignCols || []);

  const headerCells = table.headers
    .map((h, i) => {
      const jc = rightSet.has(i) ? '<w:jc w:val="right"/>' : '';
      return `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="0F3557"/><w:tcMar><w:top w:w="90" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tcMar></w:tcPr>
        <w:p><w:pPr>${jc}<w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:b/><w:bCs/><w:color w:val="FFFFFF"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr><w:t xml:space="preserve">${escapeXml(h)}</w:t></w:r></w:p>
      </w:tc>`;
    })
    .join('');

  const bodyRows = table.rows
    .map((row, rIdx) => {
      const fill = rIdx % 2 === 1 ? 'F4F7FA' : 'FFFFFF';
      const cells = row
        .map((cell, cIdx) => {
          const jc = rightSet.has(cIdx) ? '<w:jc w:val="right"/>' : '';
          const lines = (cell || '').split('\n');
          const paras = lines
            .map(
              (ln) =>
                `<w:p><w:pPr>${jc}<w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:color w:val="14202E"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr><w:t xml:space="preserve">${escapeXml(ln)}</w:t></w:r></w:p>`,
            )
            .join('');
          return `<w:tc><w:tcPr><w:tcW w:w="${widths[cIdx] || 1500}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="75" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="75" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tcMar></w:tcPr>${paras}</w:tc>`;
        })
        .join('');
      return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
    })
    .join('');

  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="${totalWidthTwips}" w:type="dxa"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="6" w:space="0" w:color="0F3557"/>
        <w:left w:val="single" w:sz="4" w:space="0" w:color="BFC8D2"/>
        <w:bottom w:val="single" w:sz="6" w:space="0" w:color="0F3557"/>
        <w:right w:val="single" w:sz="4" w:space="0" w:color="BFC8D2"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="D5DCE5"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="D5DCE5"/>
      </w:tblBorders>
    </w:tblPr>
    <w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>
    <w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${headerCells}</w:tr>
    ${bodyRows}
  </w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr></w:p>`;
}

function renderCoverLetterOoxml(
  cl: NonNullable<DocSection['coverLetter']>,
  breakNow: boolean,
): string {
  const chunks: string[] = [];
  chunks.push(
    makeParagraphXml(cl.quotationNoLine, {
      bold: true,
      color: '0F3557',
      sizeHalfPt: 20,
      spaceBefore: 40,
      spaceAfter: 140,
      pageBreakBefore: breakNow,
      borderBottomColor: 'D5DCE5',
    }),
  );

  if (cl.toLines.length > 0) {
    chunks.push(
      makeParagraphXml(cl.toLines.join('\n'), {
        sizeHalfPt: 20,
        color: '14202E',
        spaceBefore: 80,
        spaceAfter: 160,
      }),
    );
  }

  chunks.push(
    makeParagraphXml(cl.subjectLine, {
      bold: true,
      color: '0F3557',
      sizeHalfPt: 21,
      spaceBefore: 60,
      spaceAfter: 160,
      keepNext: true,
      borderBottomColor: 'F26A10',
    }),
  );

  chunks.push(
    makeParagraphXml(cl.salutation, {
      bold: true,
      color: '14202E',
      sizeHalfPt: 20,
      spaceBefore: 80,
      spaceAfter: 100,
      keepNext: true,
    }),
  );

  chunks.push(
    makeParagraphXml(cl.introParagraph, {
      sizeHalfPt: 20,
      color: '14202E',
      spaceBefore: 40,
      spaceAfter: 120,
    }),
  );

  chunks.push(
    makeParagraphXml(cl.summaryIntro, {
      bold: true,
      sizeHalfPt: 20,
      color: '0F3557',
      spaceBefore: 60,
      spaceAfter: 60,
      keepNext: true,
    }),
  );

  for (const b of cl.summaryBullets) {
    chunks.push(
      makeParagraphXml(b, {
        sizeHalfPt: 20,
        color: '14202E',
        spaceBefore: 20,
        spaceAfter: 40,
        isBullet: true,
      }),
    );
  }

  chunks.push(
    makeParagraphXml(cl.closingParagraph, {
      sizeHalfPt: 20,
      color: '14202E',
      spaceBefore: 120,
      spaceAfter: 200,
    }),
  );

  chunks.push(
    makeParagraphXml(cl.signOffGreeting, {
      sizeHalfPt: 20,
      color: '14202E',
      spaceBefore: 100,
      spaceAfter: 180,
      keepNext: true,
    }),
  );

  chunks.push(
    makeParagraphXml(cl.signerName, {
      bold: true,
      sizeHalfPt: 21,
      color: '0F3557',
      spaceBefore: 40,
      spaceAfter: 20,
      keepNext: true,
    }),
  );
  chunks.push(
    makeParagraphXml(`${cl.signerTitle}\n${cl.signerContact}`, {
      sizeHalfPt: 19,
      color: '14202E',
      spaceBefore: 0,
      spaceAfter: 60,
      keepNext: true,
    }),
  );
  chunks.push(
    makeParagraphXml(cl.companyIdentityLine, {
      bold: true,
      sizeHalfPt: 20,
      color: 'F26A10',
      spaceBefore: 20,
      spaceAfter: 60,
    }),
  );

  return chunks.join('');
}

function renderPagesToOoxml(pages: DocPageBlock[], tableWidthTwips: number): string {
  const chunks: string[] = [];

  pages.forEach((page, pIdx) => {
    page.sections.forEach((sec, sIdx) => {
      const breakNow = pIdx > 0 && sIdx === 0 && page.pageBreakBefore;

      if (sec.isCoverLetter && sec.coverLetter) {
        chunks.push(renderCoverLetterOoxml(sec.coverLetter, Boolean(breakNow)));
        return;
      }

      if (sec.isDraftNotice) {
        if (!sec.hideTitle && sec.title) {
          chunks.push(
            makeParagraphXml(sec.title, {
              bold: true,
              color: '4A5568',
              sizeHalfPt: 17,
              spaceBefore: 120,
              spaceAfter: 30,
              keepNext: true,
              pageBreakBefore: breakNow,
            }),
          );
        }
        if (sec.paragraphs) {
          sec.paragraphs.forEach((p, pLineIdx) => {
            chunks.push(
              makeParagraphXml(p, {
                sizeHalfPt: 17,
                color: '526071',
                spaceBefore: 10,
                spaceAfter: 100,
                pageBreakBefore: sec.hideTitle && pLineIdx === 0 ? breakNow : false,
              }),
            );
          });
        }
        return;
      }

      if (!sec.hideTitle) {
        chunks.push(
          makeParagraphXml(sec.title, {
            bold: true,
            color: '0F3557',
            sizeHalfPt: 23, // 11.5 pt
            spaceBefore: 140,
            spaceAfter: 80,
            keepNext: true,
            pageBreakBefore: breakNow,
            borderBottomColor: 'F26A10',
          }),
        );
      }

      if (sec.paragraphs) {
        sec.paragraphs.forEach((p, pLineIdx) => {
          const isFirstSig = Boolean(sec.isSignatureBlock && pLineIdx === 0);
          const keepNextSig = Boolean(sec.isSignatureBlock && pLineIdx < (sec.paragraphs?.length || 1) - 1);
          chunks.push(
            makeParagraphXml(p, {
              bold: isFirstSig,
              sizeHalfPt: 20,
              color: isFirstSig ? '0F3557' : '14202E',
              spaceBefore: 40,
              spaceAfter: 60,
              keepNext: keepNextSig,
              pageBreakBefore: sec.hideTitle && pLineIdx === 0 ? breakNow : false,
            }),
          );
        });
      }

      if (sec.bullets) {
        for (const b of sec.bullets) {
          chunks.push(
            makeParagraphXml(b, {
              sizeHalfPt: 20,
              color: '14202E',
              spaceBefore: 30,
              spaceAfter: 40,
              isBullet: true,
            }),
          );
        }
      }

      if (sec.kvRows && sec.kvRows.length > 0) {
        chunks.push(makeKvTableXml(sec.kvRows, tableWidthTwips));
      }

      if (sec.table) {
        chunks.push(makeDataTableXml(sec.table, tableWidthTwips));
      }
    });
  });

  return chunks.join('');
}

function patchHeaderXml(headerXml: string, refNumber: string, displayDate: string): string {
  let out = headerXml;
  // Replace <w:t>Ref:</w:t> and <w:t>Date:</w:t> cleanly in both DrawingML and VML fallback
  out = out.replace(
    /<w:t>Ref:<\/w:t>/g,
    `<w:t xml:space="preserve">Ref: ${escapeXml(refNumber)}</w:t>`,
  );
  out = out.replace(
    /<w:t>Date:<\/w:t>/g,
    `<w:t xml:space="preserve">Date: ${escapeXml(displayDate)}</w:t>`,
  );
  return out;
}

function patchFooterXml(footerXml: string, useBanglaFooter: boolean): string {
  if (!useBanglaFooter) return footerXml;
  return footerXml.replace(/<w:t>Page No<\/w:t>/g, '<w:t>চলমান পাতা</w:t>');
}

/**
 * Generates an editable DOCX from the authentic `1. Quotation -Blank doc.docx` template,
 * preserving official COLOUR CAT logo, watermark, header/footer artwork, margins, and styles.
 */
export async function generateQuotationDocxBlob(doc: BuiltQuotationDoc): Promise<Blob> {
  const res = await fetch('/templates/blank-quotation.docx');
  if (!res.ok) {
    throw new Error('Master blank quotation template (/templates/blank-quotation.docx) could not be loaded.');
  }
  const buffer = await res.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  // Patch header1.xml with Ref & Date (preserving image1.png!)
  const headerFile = zip.file('word/header1.xml');
  if (headerFile) {
    const hXml = await headerFile.async('string');
    zip.file('word/header1.xml', patchHeaderXml(hXml, doc.refNumber, doc.displayDate));
  }

  // Patch footer1.xml language label
  const footerFile = zip.file('word/footer1.xml');
  if (footerFile) {
    const fXml = await footerFile.async('string');
    zip.file('word/footer1.xml', patchFooterXml(fXml, doc.language === 'Bangla'));
  }

  // Inject body content into word/document.xml while keeping exact sectPr & namespaces
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid DOCX template: missing word/document.xml');
  }
  const origDocXml = await docFile.async('string');
  const bodyOpenIdx = origDocXml.indexOf('<w:body>');
  const sectStartIdx = origDocXml.indexOf('<w:sectPr');
  if (bodyOpenIdx < 0 || sectStartIdx < 0) {
    throw new Error('Invalid DOCX template structure.');
  }

  const prefix = origDocXml.slice(0, bodyOpenIdx + '<w:body>'.length);
  const suffix = origDocXml.slice(sectStartIdx);
  // Official letterhead table width = 11906 - 720 - 720 = 10466 twips
  const bodyOoxml = renderPagesToOoxml(doc.pages, 10466);
  zip.file('word/document.xml', `${prefix}${bodyOoxml}${suffix}`);

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

/**
 * Generates an editable Agreement DOCX:
 * - If pageSetup === 'letterhead_a4', preserves full official COLOUR CAT letterhead template.
 * - If pageSetup === 'stamp_paper', configures Page 1 as 210x337 mm with user-configured top margin
 *   (default 7 cm = 3969 twips for impressed stamp clearance) and Pages 2+ as A4 (210x297 mm).
 */
export async function generateAgreementDocxBlob(doc: BuiltAgreementDoc): Promise<Blob> {
  const res = await fetch('/templates/blank-quotation.docx');
  if (!res.ok) {
    throw new Error('Master DOCX template could not be loaded.');
  }
  const buffer = await res.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  if (doc.pageSetup === 'letterhead_a4') {
    const headerFile = zip.file('word/header1.xml');
    if (headerFile) {
      const hXml = await headerFile.async('string');
      zip.file('word/header1.xml', patchHeaderXml(hXml, doc.refNumber, doc.displayDate));
    }
    const footerFile = zip.file('word/footer1.xml');
    if (footerFile) {
      const fXml = await footerFile.async('string');
      zip.file('word/footer1.xml', patchFooterXml(fXml, doc.language === 'Bangla'));
    }
    const docFile = zip.file('word/document.xml');
    if (!docFile) throw new Error('Missing word/document.xml');
    const origDocXml = await docFile.async('string');
    const bodyOpenIdx = origDocXml.indexOf('<w:body>');
    const sectStartIdx = origDocXml.indexOf('<w:sectPr');
    const prefix = origDocXml.slice(0, bodyOpenIdx + '<w:body>'.length);
    const suffix = origDocXml.slice(sectStartIdx);
    const bodyOoxml = renderPagesToOoxml(doc.pages, 10466);
    zip.file('word/document.xml', `${prefix}${bodyOoxml}${suffix}`);

    return zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  }

  // Stamp Paper setup: remove letterhead background image from header1.xml so stamp paper prints clean
  const headerFile = zip.file('word/header1.xml');
  if (headerFile) {
    zip.file(
      'word/header1.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p/></w:hdr>',
    );
  }
  const footerFile = zip.file('word/footer1.xml');
  if (footerFile) {
    const label = doc.language === 'Bangla' ? 'পৃষ্ঠা ' : 'Page ';
    zip.file(
      'word/footer1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">${label}</w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> / </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>2</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
    );
  }

  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Missing word/document.xml');
  const origDocXml = await docFile.async('string');
  const bodyOpenIdx = origDocXml.indexOf('<w:body>');
  const sectStartIdx = origDocXml.indexOf('<w:sectPr');
  const prefix = origDocXml.slice(0, bodyOpenIdx + '<w:body>'.length);

  // Content width for stamp paper & A4 with left=1in (1440), right=0.75in (1080) -> 11906 - 1440 - 1080 = 9386 twips
  const topMarginTwips = Math.round((doc.stampTopMarginMm || 70) * 56.6929);
  const page1Xml = renderPagesToOoxml([doc.pages[0]], 9386);
  const page1SectBreak = `<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rId8"/><w:footerReference w:type="default" r:id="rId9"/><w:pgSz w:w="11906" w:h="19106"/><w:pgMar w:top="${topMarginTwips}" w:right="1080" w:bottom="1077" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:pPr></w:p>`;
  const restPagesXml = renderPagesToOoxml(doc.pages.slice(1).map((p) => ({...p, pageBreakBefore: false})), 9386);
  const finalSect = `<w:sectPr><w:headerReference w:type="default" r:id="rId8"/><w:footerReference w:type="default" r:id="rId9"/><w:pgSz w:w="11906" w:h="16838" w:code="9"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;

  void sectStartIdx;
  zip.file('word/document.xml', `${prefix}${page1Xml}${page1SectBreak}${restPagesXml}${finalSect}`);

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  void saveOrDownloadBlob(blob, filename).catch(() => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });
}
