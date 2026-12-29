import fontkit from "@pdf-lib/fontkit";
import { PageSizes, PDFDocument, grayscale, type PDFFont, type PDFPage } from "pdf-lib";
import type { PdfSheet, Ruby } from "./model";

export const fontFiles = ["sc.ttf.gz", "tc.ttf.gz", "jp.ttf.gz", "kr.ttf.gz"];
const [width, height] = PageSizes.A4;
const margin = 16 * 72 / 25.4;
const contentWidth = width - margin * 2;
const bottom = margin + 9;
const ink = grayscale(0);
const rule = grayscale(0.76);
const closing = /^[\p{Pe}\p{Pf}，。！？、；：,.!?;:…]/u;

export class PdfLayoutError extends Error {}

export async function renderPdf(
  sheet: PdfSheet,
  loadFont: (filename: string) => Promise<ArrayBuffer | Uint8Array>,
  progress: (value: number) => void,
) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(sheet.kind === "quiz" ? sheet.title : sheet.labels.vocabulary);
  // Inspect only printable strings. Questions-only documents have no answer payload.
  const strings = JSON.stringify(sheet) + " 0123456789·";
  const needed = new Set([...strings].map(c => c.codePointAt(0)!));
  const fonts = new Map<number, PDFFont>();
  for (const file of fontFiles) {
    const font = await doc.embedFont(await loadFont(file), {
      subset: true, features: { liga: false, clig: false },
    });
    for (const code of font.getCharacterSet()) {
      if (needed.delete(code)) fonts.set(code, font);
    }
    if (!needed.size) break;
  }
  progress(0.15);

  let page!: PDFPage;
  let y = 0;
  function runs(value: string) {
    const result: { text: string; font: PDFFont }[] = [];
    for (const char of value.replace(/\t/g, "    ")) {
      const font = fonts.get(char.codePointAt(0)!);
      if (!font) throw new PdfLayoutError(`U+${char.codePointAt(0)!.toString(16).toUpperCase()}`);
      const last = result.at(-1);
      if (last?.font === font) last.text += char;
      else result.push({ text: char, font });
    }
    return result;
  }
  function measure(value: string, size: number) {
    return runs(value).reduce((sum, { text, font }) => sum + font.widthOfTextAtSize(text, size), 0);
  }
  function draw(value: string, size: number, x: number, baseline: number) {
    for (const { text, font } of runs(value)) {
      page.drawText(text, { x, y: baseline, size, font, color: ink });
      x += font.widthOfTextAtSize(text, size);
    }
  }
  function wrap(value: string, size: number, limit = contentWidth): string[] {
    const lines: string[] = [];
    for (const paragraph of value.replace(/\r\n?/g, "\n").split("\n")) {
      let line = "";
      const tokens = paragraph.match(/[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|./gu) ?? [];
      for (const token of tokens) {
        if (measure(line + token, size) <= limit) { line += token; continue; }
        if (line) { lines.push(line.trimEnd()); line = ""; }
        if (measure(token, size) <= limit) { line = token.trimStart(); continue; }
        for (const char of token) {
          if (measure(char, size) > limit) throw new PdfLayoutError(char);
          if (measure(line + char, size) > limit) { lines.push(line); line = ""; }
          line += char;
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }
  function newPage() {
    page = doc.addPage(PageSizes.A4);
    y = height - margin;
    const number = String(doc.getPageCount());
    draw(number, 10, (width - measure(number, 10)) / 2, margin / 2);
  }
  function ensure(space: number) {
    if (space > height - margin - bottom) throw new PdfLayoutError("page");
    if (y - space < bottom) newPage();
  }
  function line(text: string, size: number, leading: number, x = margin) {
    ensure(leading);
    draw(text, size, x, y - size);
    y -= leading;
  }
  function paragraph(text: string, size: number, leading: number) {
    for (const row of wrap(text, size)) line(row, size, leading);
  }
  function horizontal(x = margin, end = width - margin) {
    page.drawLine({ start: { x, y }, end: { x: end, y }, thickness: 0.5, color: rule });
  }

  if (sheet.kind === "quiz") {
    const { labels } = sheet;
    newPage();
    paragraph(sheet.title, 22, 31);
    line(labels.count, 11, 25);
    const scoreX = width - margin - 95;
    draw(labels.name, 11, margin, y - 13);
    draw(labels.date, 11, margin + 220, y - 13);
    page.drawRectangle({ x: scoreX, y: y - 24, width: 95, height: 24, borderColor: rule, borderWidth: 0.7 });
    draw(labels.score, 10, scoreX + 6, y - 15);
    y -= 19;
    horizontal(margin + 56, margin + 208);
    horizontal(margin + 275, scoreX - 12);
    y -= 28;
    for (const [index, question] of sheet.questions.entries()) {
      const prompt = wrap(question.prompt, 16);
      ensure(18 + prompt.length * 23 + 46);
      line(`${index + 1} · ${labels[question.kind]}`, 10, 18);
      for (const row of prompt) line(row, 16, 23);
      if (question.kind === "word") {
        draw(labels.pinyin, 10, margin, y - 12);
        draw(labels.meaning, 10, margin + 184, y - 12);
        y -= 17;
        horizontal(margin + Math.max(42, measure(labels.pinyin, 10) + 8), margin + 169);
        horizontal(margin + 184 + measure(labels.meaning, 10) + 8);
        y -= 29;
      } else {
        line(labels.usage, 10, 18);
        y -= 4;
        horizontal();
        y -= 16;
        horizontal();
        y -= 8;
      }
      progress(0.15 + 0.4 * (index + 1) / sheet.questions.length);
    }
    if (sheet.questions.some(question => question.answers)) {
      newPage();
      paragraph(labels.answerKey, 22, 32);
      paragraph(sheet.title, 11, 19);
      for (const [index, question] of sheet.questions.entries()) {
        const heading = wrap(`${index + 1} · ${question.prompt}`, 14);
        ensure(heading.length * 20 + 16);
        for (const row of heading) line(row, 14, 20);
        for (const answer of question.answers ?? []) paragraph(answer, 11, 16);
        y -= 10;
        progress(0.55 + 0.35 * (index + 1) / sheet.questions.length);
      }
    }
  } else {
    const { labels } = sheet;
    for (const [index, article] of sheet.articles.entries()) {
      const links: { page: PDFPage; rect: [number, number, number, number]; glossaryIndex: number }[] = [];
      const destinations: { page: PDFPage; top: number }[] = [];
      newPage();
      paragraph(`${index + 1} · ${article.title}`, 21, 30);
      y -= 12;
      // Punctuation and preceding whitespace travel with the preceding pair at wrap boundaries.
      const units: Ruby[][] = [];
      for (const piece of article.body) {
        const parts: Ruby[] = piece.reading ? [piece] : (piece.base.match(/\n|[^\S\n]+|[\p{L}\p{N}]+|./gu) ?? [])
          .map(base => ({ base, reading: undefined }));
        for (const part of parts) {
          const last = units.at(-1);
          if (last && last[0].base !== "\n" && part.base !== "\n" && (/^\s+$/u.test(part.base) || closing.test(part.base))) last.push(part);
          else units.push([part]);
        }
      }
      let x = margin;
      ensure(34);
      for (const unit of units) {
        if (unit[0].base === "\n") { ensure(34); y -= 34; x = margin; continue; }
        const pairs = unit.map(({ base, reading, glossaryIndex }) => {
          const baseWidth = measure(base, 16);
          const readingWidth = reading ? measure(reading, 9.5) : 0;
          return { base, reading, glossaryIndex, baseWidth, readingWidth, size: Math.max(baseWidth, readingWidth) + (reading ? 3 : 0) };
        });
        const span = pairs.reduce((total, pair) => total + pair.size, 0);
        if (span > contentWidth) throw new PdfLayoutError(unit[0].base.slice(0, 24));
        if (x + span > width - margin) { x = margin; y -= 34; }
        ensure(34);
        for (const pair of pairs) {
          if (pair.reading) draw(pair.reading, 9.5, x + (pair.size - pair.readingWidth) / 2, y - 10);
          draw(pair.base, 16, x + (pair.size - pair.baseWidth) / 2, y - 29);
          if (pair.glossaryIndex !== undefined) {
            const halfWidth = Math.max(pair.baseWidth, pair.readingWidth) / 2;
            const center = x + pair.size / 2;
            links.push({
              page, rect: [center - halfWidth, y - 33, center + halfWidth, y],
              glossaryIndex: pair.glossaryIndex,
            });
          }
          x += pair.size;
        }
      }
      y -= x === margin ? 5 : 46;

      const columns = [105, 115, contentWidth - 220];
      const starts = [margin, margin + columns[0], margin + columns[0] + columns[1]];
      const shortTitle = Array.from(article.title.replace(/\s+/gu, " ")).slice(0, 30).join("");
      function glossaryHeader(continued: boolean) {
        if (continued) paragraph(`${index + 1} · ${shortTitle}`, 11, 17);
        paragraph(labels.vocabulary, 16, 24);
        const headings = [labels.word, labels.pinyin, labels.meaning];
        headings.forEach((heading, column) => draw(heading, 10, starts[column], y - 10));
        y -= 17;
        horizontal();
        y -= 5;
      }
      const firstRows = article.glossary[0]?.map((cell, column) => wrap(cell, 11, columns[column] - 10).length) ?? [0];
      const firstHeight = Math.max(...firstRows) * 15 + 8;
      ensure(46 + (firstHeight < height - margin - bottom - 100 ? firstHeight : 23));
      glossaryHeader(false);
      for (const [entryIndex, entry] of article.glossary.entries()) {
        const cells = entry.map((cell, column) => wrap(cell, 11, columns[column] - 10));
        const rows = Math.max(...cells.map(cell => cell.length));
        const rowHeight = rows * 15 + 8;
        if (y - rowHeight < bottom && rowHeight < height - margin - bottom - 100) {
          newPage();
          glossaryHeader(true);
        }
        for (let row = 0; row < rows; row++) {
          if (y - 23 < bottom) { newPage(); glossaryHeader(true); }
          if (row === 0) destinations[entryIndex] = { page, top: y + 4 };
          cells.forEach((cell, column) => draw(cell[row] ?? "", 11, starts[column], y - 11));
          y -= 15;
        }
        y -= 3;
        horizontal();
        y -= 5;
      }
      // Link only after the glossary has recorded the row's actual page and position.
      for (const link of links) {
        const target = destinations[link.glossaryIndex];
        if (!target) throw new PdfLayoutError("glossary");
        const annotation = doc.context.obj({
          Type: "Annot", Subtype: "Link", Rect: link.rect, Border: [0, 0, 0],
          Dest: [target.page.ref, "XYZ", 0, target.top, null],
        });
        link.page.node.addAnnot(doc.context.register(annotation));
      }
      if (article.grammar.length) {
        y -= 12;
        const grammarBlocks = article.grammar.map(entry => {
          const detail = [entry.meaning, entry.role === entry.meaning ? "" : entry.role, ...entry.parts.map(part => {
            const label = [part.fixed ? labels.fixed : labels.slot, part.label === part.text ? "" : part.label].filter(Boolean).join(" · ");
            return [
              label, part.text, part.reading,
              part.role === part.label ? "" : part.role, part.explanation === part.role ? "" : part.explanation,
            ].filter(Boolean).join(" · ");
          })].filter(Boolean);
          const location = labels.sentence.replace("{number}", String(entry.sentence));
          return [
            ...wrap(`${entry.statement} · ${location}`, 13).map(text => ({ text, size: 13, leading: 19 })),
            ...detail.flatMap(value => wrap(value, 11).map(text => ({ text, size: 11, leading: 16 }))),
          ];
        });
        function grammarHeader(continued: boolean) {
          if (continued) paragraph(`${index + 1} · ${shortTitle}`, 11, 17);
          paragraph(labels.grammar, 16, 24);
        }
        const firstLines = grammarBlocks[0].slice(0, 2).reduce((sum, row) => sum + row.leading, 0);
        ensure(24 + firstLines);
        grammarHeader(false);
        for (const [blockIndex, block] of grammarBlocks.entries()) {
          const blockHeight = block.reduce((sum, row) => sum + row.leading, 0);
          const availableOnNewPage = height - margin - bottom - 76;
          const startHeight = block.slice(0, 2).reduce((sum, row) => sum + row.leading, 0);
          if (blockIndex > 0 && y - (blockHeight <= availableOnNewPage ? blockHeight : startHeight) < bottom) {
            newPage();
            grammarHeader(true);
          }
          for (const row of block) {
            if (y - row.leading < bottom) { newPage(); grammarHeader(true); }
            line(row.text, row.size, row.leading);
          }
          y -= 10;
        }
      }
      progress(0.15 + 0.75 * (index + 1) / sheet.articles.length);
    }
  }
  const bytes = await doc.save();
  progress(1);
  return bytes;
}
