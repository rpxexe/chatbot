// Dashboard > Customize > "Pick from my content": a greeting and starter questions taken from the chatbot's own
// FAQs and what visitors asked, without an LLM. Nothing is saved: the owner edits the suggestion, then saves.
import { pool } from "./db.js";

const MAX = 4;

/** Up to 4 questions: most answered first, at most one per category until every category had a turn. */
export function pickStarters(faqs: { question: string; category: string | null }[]) {
  const out: string[] = [];
  const cats = new Set<string | null>();
  for (const f of faqs) if (out.length < MAX && !cats.has(f.category)) { out.push(f.question); cats.add(f.category); }
  for (const f of faqs) if (out.length < MAX && !out.includes(f.question)) out.push(f.question);
  return out;
}

/** "I can answer questions about shipping, returns and billing." from the largest categories. */
export function greetingFor(categories: string[]) {
  if (!categories.length) return "Hi! Ask me anything in your own words. My answers come from our help articles.";
  const names = categories.map((c) => (c === c.toUpperCase() ? c : c[0].toLowerCase() + c.slice(1)));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Hi! I can answer questions about ${list}. Ask in your own words.`;
}

export async function suggestStarters(kbId: number) {
  const [{ rows: faqs }, { rows: cats }] = await Promise.all([
    // Most often the answer to a visitor's question, then the shortest (they fit a button).
    pool.query(
      `SELECT f.question, c.name AS category, count(q.id) AS asked
         FROM faqs f
         LEFT JOIN categories c ON c.id = f.category_id
         LEFT JOIN questions q ON q.kb_id = f.kb_id AND q.source_type = 'faq' AND q.source_id = f.id
        WHERE f.kb_id = $1 AND f.enabled AND length(f.question) <= 120
        GROUP BY f.id, c.name
        ORDER BY asked DESC, length(f.question), f.id
        LIMIT 200`,
      [kbId],
    ),
    pool.query(
      `SELECT c.name
         FROM categories c
        WHERE c.kb_id = $1
        ORDER BY (SELECT count(*) FROM faqs f WHERE f.category_id = c.id AND f.enabled)
               + (SELECT count(*) FROM documents d WHERE d.category_id = c.id AND d.enabled) DESC, c.name
        LIMIT 3`,
      [kbId],
    ),
  ]);
  return { greeting: greetingFor(cats.map((c) => c.name as string)), suggestions: pickStarters(faqs) };
}
