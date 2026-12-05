// Imports a CSV of FAQs (question, answer, category, keywords) into one chatbot, straight into the database.
// The same parser and insert as Documents > Upload file. Questions the chatbot already has are skipped, so it can be
// re-run, and empty keywords are picked automatically.
//   npm run import-faqs -- <chatbot slug> <file.csv>
import { readFileSync } from "node:fs";
import { pool, tx, importFaqs } from "./db.js";
import { csvToContent } from "./extract.js";

const [slug, file] = process.argv.slice(2);
if (!slug || !file) {
  console.error("Usage: npm run import-faqs -- <chatbot slug> <file.csv>");
  process.exit(1);
}

const parsed = csvToContent(readFileSync(file, "utf8"), file);
if (parsed.kind !== "faqs") throw new Error(`${file} needs question and answer columns`);

const { rows: [kb] } = await pool.query("SELECT id, name FROM knowledge_bases WHERE slug = $1", [slug]);
if (!kb) throw new Error(`no chatbot with slug "${slug}"`);

const { added, skipped } = await tx((c) => importFaqs(c, kb.id, parsed.faqs));

console.log(`${kb.name} (${slug}): added ${added} FAQs, skipped ${skipped} already there.`);
await pool.end();
