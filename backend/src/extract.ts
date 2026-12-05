// Turns uploaded files / web pages into searchable sections.
// Every format is reduced to markdown-ish text, then split on headings and chunked by size.
import { parse as parseCsv } from "csv-parse/sync";
import { parse as parseHtml, HTMLElement, TextNode, type Node } from "node-html-parser";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { readSheet } from "read-excel-file/node";
import type { SectionInput } from "./db.js";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export type FaqRow = { question: string; answer: string; category: string | null; keywords: string[] };
export type Extracted =
  | { kind: "document"; title: string; sections: SectionInput[] }
  | { kind: "faqs"; faqs: FaqRow[] };

export const SUPPORTED = ["pdf", "docx", "txt", "md", "markdown", "csv"] as const;
const MAX_SECTION = 2000;

// ---------- text -> sections ----------

const ABSOLUTE = /^(?:https?:\/\/|mailto:)/i;

function stripMarkdown(s: string) {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    // Links to a full web or mailto address stay as [text](url): the chat shows them as links. Relative ones can't work there.
    .replace(/\[([^\]]+)\]\(([^)\s]*)[^)]*\)/g, (m, text, url) => (ABSOLUTE.test(url) ? `[${text}](${url})` : text))
    .replace(/(\*\*|__|`)/g, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ");
}

function normalize(s: string) {
  return s
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Split long text into <= MAX_SECTION chunks on paragraph, then sentence, boundaries. */
export function chunk(text: string, max = MAX_SECTION): string[] {
  const out: string[] = [];
  let cur = "";
  const pieces = text.split(/\n{2,}/).flatMap((p) => (p.length > max ? p.match(new RegExp(`[^]{1,${max}}(?=\\s|$)|[^]{1,${max}}`, "g"))! : [p]));
  for (const p of pieces) {
    if (cur && cur.length + p.length + 2 > max) { out.push(cur); cur = ""; }
    cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur.trim()) out.push(cur);
  return out.map((c) => c.trim()).filter(Boolean);
}

/** Markdown (or plain text) -> sections split on #-headings. Returns the first H1 as a title candidate. */
export function markdownToSections(md: string): { title: string | null; sections: SectionInput[] } {
  let title: string | null = null;
  const raw: { heading: string; lines: string[] }[] = [{ heading: "", lines: [] }];
  let inFence = false;
  for (const line of normalize(md).split("\n")) {
    if (/^\s*```/.test(line)) { inFence = !inFence; continue; }
    const h = !inFence && /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (h) {
      const text = stripMarkdown(h[2]).trim();
      if (h[1].length === 1 && !title) title = text;
      raw.push({ heading: text, lines: [] });
    } else {
      raw[raw.length - 1].lines.push(line);
    }
  }
  const sections: SectionInput[] = [];
  for (const r of raw) {
    const body = normalize(stripMarkdown(r.lines.join("\n")));
    for (const part of chunk(body)) sections.push({ heading: r.heading, body: part });
  }
  return { title, sections };
}

// ---------- HTML ----------

const SKIP = new Set(["script", "style", "noscript", "template", "svg", "iframe", "nav", "footer", "header", "aside", "form", "button", "select"]);
const BLOCK = new Set(["p", "div", "section", "article", "main", "li", "ul", "ol", "table", "tr", "br", "pre", "blockquote", "dd", "dt", "figcaption"]);

/** HTML -> markdown-ish text: headings become #-lines, block elements become paragraphs. */
export function htmlToMarkdown(html: string): { title: string | null; text: string } {
  const root = parseHtml(html, { comment: false });
  const title = root.querySelector("title")?.text.trim() || null;
  const body = root.querySelector("main") ?? root.querySelector("article") ?? root.querySelector("body") ?? root;
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n instanceof TextNode) { out.push(n.text.replace(/\s+/g, " ")); return; }
    if (!(n instanceof HTMLElement)) return;
    const tag = n.rawTagName?.toLowerCase() ?? "";
    if (SKIP.has(tag)) return;
    const h = /^h([1-6])$/.exec(tag);
    if (h) { out.push(`\n\n${"#".repeat(+h[1])} ${n.text.replace(/\s+/g, " ").trim()}\n\n`); return; }
    if (tag === "td" || tag === "th") { n.childNodes.forEach(walk); out.push(" | "); return; }
    if (tag === "a") {
      const href = n.getAttribute("href")?.trim() ?? "";
      const text = n.text.replace(/\s+/g, " ").trim();
      if (text && ABSOLUTE.test(href)) { out.push(text === href ? href : `[${text}](${href})`); return; }
    }
    const block = BLOCK.has(tag);
    if (block) out.push(tag === "li" ? "\n- " : "\n\n");
    n.childNodes.forEach(walk);
    if (block) out.push("\n\n");
  };
  walk(body);
  return { title, text: out.join("") };
}

// ---------- CSV ----------

/** CSV with question+answer columns becomes FAQs; any other CSV becomes one section per row. */
export function csvToContent(text: string, name: string): Extracted {
  let rows: Record<string, string>[];
  try {
    rows = parseCsv(text.replace(/^﻿/, ""), { columns: true, skip_empty_lines: true, trim: true, relax_column_count: true });
  } catch (e) {
    throw new HttpError(422, `Invalid CSV: ${(e as Error).message}`);
  }
  if (rows.length === 0) throw new HttpError(422, "CSV has no data rows");
  const cols = Object.keys(rows[0]);
  const faqs = rowsToFaqs(rows);
  if (faqs) {
    if (faqs.length === 0) throw new HttpError(422, "CSV has question/answer columns but no complete rows");
    return { kind: "faqs", faqs };
  }
  const sections = rows.map((r) => ({
    heading: r[cols[0]] ?? "",
    body: cols.slice(1).filter((h) => r[h]).map((h) => `${h}: ${r[h]}`).join("\n") || (r[cols[0]] ?? ""),
  })).filter((s) => s.body);
  return { kind: "document", title: name, sections };
}

/** Rows with question and answer columns (any case) as FAQs; null when those columns are missing. */
export function rowsToFaqs(rows: Record<string, string>[]): FaqRow[] | null {
  const cols = Object.keys(rows[0] ?? {});
  const col = (n: string) => cols.find((c) => c.trim().toLowerCase() === n);
  const q = col("question"), a = col("answer"), c = col("category"), k = col("keywords");
  if (!q || !a) return null;
  return rows
    .filter((r) => r[q]?.trim() && r[a]?.trim())
    .map((r) => ({
      question: r[q].trim(),
      answer: r[a].trim(),
      category: (c && r[c]?.trim()) || null,
      keywords: k && r[k] ? r[k].split(/[;,|]/).map((s) => s.trim()).filter(Boolean) : [],
    }));
}

// ---------- free text -> FAQs ----------

const Q_MARK = /^(?:q(?:uestion)?\s*\d*\s*[:.)-])\s*/i;
const A_MARK = /^(?:a(?:nswer)?\s*\d*\s*[:.)-])\s*/i;
const TITLE = /^\p{Lu}[\p{L}&/'’ -]{0,59}$/u;
// Heading hashes, bullets, numbering ("1.", "3)") and bold, around a line's text.
const clean = (line: string) => line.replace(/^#{1,6}\s+/, "").replace(/^(?:[-*+•]|\d{1,3}[.)])\s+/, "").replace(/\*\*|__/g, "").trim();

/**
 * FAQs found in plain text: lines starting "Q:" / "A:" when there are any, otherwise each line ending in "?" starts a
 * question and the lines after it are its answer. A heading that isn't a question names the category of the FAQs
 * below it. Text before the first question, and questions with no answer, are dropped. `headings: false` ignores
 * headings, so no category comes from the text.
 */
export function textToFaqs(text: string, headings = true): FaqRow[] {
  const lines = normalize(text).split("\n");
  const marked = lines.some((l) => Q_MARK.test(clean(l)));
  if (!headings) return parseFaqs(lines, marked, false, false).out;
  // Plain title lines count as headings only when the file has 2 or more: a lone one is likelier the end of an answer.
  const guessed = parseFaqs(lines, marked, true, true);
  return guessed.plain >= 2 ? guessed.out : parseFaqs(lines, marked, true, false).out;
}

/** One pass of `textToFaqs`. `headings` names categories after headings; `guess` also treats plain title lines as headings. */
function parseFaqs(lines: string[], marked: boolean, headings: boolean, guess: boolean) {
  const out: FaqRow[] = [];
  let plain = 0;
  let cur: { question: string; answer: string[]; inAnswer: boolean; category: string | null } | null = null;
  let category: string | null = null;
  const flush = () => {
    if (cur && cur.question && cur.answer.join("").trim()) {
      out.push({ question: cur.question, answer: stripMarkdown(cur.answer.join("\n")).replace(/\n{3,}/g, "\n\n").trim(), category: cur.category, keywords: [] });
    }
    cur = null;
  };
  const isQuestion = (line: string) => (marked ? Q_MARK.test(line) : line.endsWith("?") && line.length <= 300);
  // A short title-like line ("Shipping & returns") right before a question, once the current answer has text and its
  // last line ended a sentence: the heading of a PDF, plain text, or Word file without heading styles.
  const plainHeading = (i: number, line: string) => {
    if (!TITLE.test(line) || line.split(/\s+/).length > 5) return false;
    if (cur && !cur.answer.join("").trim()) return false;
    const next = lines.slice(i + 1).map(clean).find(Boolean);
    if (!next || !isQuestion(next)) return false;
    const prev = lines[i - 1]?.trim();
    return !prev || /[.!?:)"”]$/.test(prev);
  };
  for (const [i, raw] of lines.entries()) {
    const line = clean(raw);
    const isPlain = guess && !/^#{1,6}\s/.test(raw) && plainHeading(i, line);
    const heading = /^#{1,6}\s/.test(raw) || isPlain;
    const named = headings ? line.slice(0, 100) || null : null;
    if (isPlain) plain++;
    if (marked) {
      if (Q_MARK.test(line)) { flush(); cur = { question: line.replace(Q_MARK, ""), answer: [], inAnswer: false, category }; continue; }
      if (cur && A_MARK.test(line)) { cur.inAnswer = true; cur.answer.push(line.replace(A_MARK, "")); continue; }
      if (heading && !line.endsWith("?")) { flush(); category = named; continue; }
      if (!cur) continue;
      if (cur.inAnswer) cur.answer.push(raw);
      else if (line) cur.question += ` ${line}`;
      continue;
    }
    if (line.endsWith("?") && line.length <= 300) { flush(); cur = { question: line, answer: [], inAnswer: true, category }; continue; }
    if (heading) { flush(); category = named; continue; }
    if (cur) cur.answer.push(raw);
  }
  flush();
  return { out, plain };
}

/** FAQs from an uploaded file, for FAQs > Import: spreadsheets by column, everything else by `textToFaqs`. */
export async function extractFaqs(buf: Buffer, filename: string, headings = true): Promise<FaqRow[]> {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  let faqs: FaqRow[] | null;
  try {
    switch (ext) {
      case "csv": {
        const r = csvToContent(buf.toString("utf8"), filename);
        if (r.kind !== "faqs") throw new HttpError(422, "The CSV needs a question column and an answer column");
        faqs = r.faqs;
        break;
      }
      case "xlsx": {
        const [head, ...body] = await readSheet(buf);
        const names = (head ?? []).map((v) => String(v ?? ""));
        faqs = rowsToFaqs(body.map((row) => Object.fromEntries(names.map((n, i) => [n, row[i] == null ? "" : String(row[i])]))));
        if (!faqs) throw new HttpError(422, "The first sheet needs a question column and an answer column in its first row");
        break;
      }
      case "docx": {
        const { value } = await mammoth.convertToHtml({ buffer: buf });
        faqs = textToFaqs(htmlToMarkdown(value).text, headings);
        break;
      }
      case "pdf": {
        const { text } = await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true });
        faqs = textToFaqs(text, headings);
        break;
      }
      case "txt": case "md": case "markdown":
        faqs = textToFaqs(buf.toString("utf8"), headings);
        break;
      default:
        throw new HttpError(415, `Unsupported file type ".${ext}". Supported: csv, xlsx, docx, pdf, txt, md`);
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(422, `Could not read ${filename}: ${(e as Error).message}`);
  }
  if (faqs.length === 0) throw new HttpError(422, NO_FAQS);
  return faqs;
}

export const NO_FAQS = "No questions found. Put each question on its own line ending with ?, or start lines with Q: and A:";

// ---------- dispatch ----------

const stem = (name: string) => name.replace(/\.[^.]+$/, "");

export async function extract(buf: Buffer, filename: string): Promise<Extracted> {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const name = stem(filename);
  let result: Extracted;
  try {
    switch (ext) {
      case "pdf": {
        const pdf = await getDocumentProxy(new Uint8Array(buf));
        const { text } = await extractText(pdf, { mergePages: false });
        const sections = text.flatMap((page, i) => chunk(normalize(page)).map((body) => ({ heading: `Page ${i + 1}`, body })));
        result = { kind: "document", title: name, sections };
        break;
      }
      case "docx": {
        const { value } = await mammoth.convertToHtml({ buffer: buf });
        const md = markdownToSections(htmlToMarkdown(value).text);
        result = { kind: "document", title: md.title ?? name, sections: md.sections };
        break;
      }
      case "md":
      case "markdown":
      case "txt": {
        const md = markdownToSections(buf.toString("utf8"));
        result = { kind: "document", title: (ext !== "txt" && md.title) || name, sections: md.sections };
        break;
      }
      case "csv":
        result = csvToContent(buf.toString("utf8"), name);
        break;
      default:
        throw new HttpError(415, `Unsupported file type ".${ext}". Supported: ${SUPPORTED.join(", ")}`);
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(422, `Could not read ${filename}: ${(e as Error).message}`);
  }
  if (result.kind === "document" && result.sections.length === 0) {
    throw new HttpError(422, `No text found in ${filename}${ext === "pdf" ? " (scanned PDFs need OCR, which is not supported)" : ""}`);
  }
  return result;
}

/** Content fetched from a URL, dispatched by content-type. */
export async function extractFetched(buf: Buffer, contentType: string, url: URL): Promise<Extracted> {
  const type = contentType.split(";")[0].trim().toLowerCase();
  const fallbackTitle = url.hostname + url.pathname.replace(/\/$/, "");
  if (type === "text/html" || type === "application/xhtml+xml") {
    const { title, text } = htmlToMarkdown(buf.toString("utf8"));
    const md = markdownToSections(text);
    if (md.sections.length === 0) throw new HttpError(422, "No readable text on that page (it may need JavaScript to render)");
    return { kind: "document", title: title ?? md.title ?? fallbackTitle, sections: md.sections };
  }
  const ext = type === "application/pdf" ? "pdf" : type === "text/csv" ? "csv" : type === "text/markdown" ? "md" : type.startsWith("text/") ? "txt" : null;
  if (!ext) throw new HttpError(415, `Unsupported content type "${type}" at that URL`);
  const r = await extract(buf, `${fallbackTitle.split("/").pop() || url.hostname}.${ext}`);
  return r.kind === "document" ? { ...r, title: fallbackTitle } : r;
}
