// Creates (or refreshes) Footnote's own chatbot: the one on the landing page's demo card and floating widget.
// Its FAQs and Customize settings come from footnote-data.json. Re-running replaces its FAQs and keeps everything else
// (documents, handoff settings, analytics).
//   npm run seed-footnote -- [slug] [owner]
// slug: default "footnote" (the landing page reads NEXT_PUBLIC_DEMO_KB, else "footnote").
// owner: the account or organization id that sees it in the dashboard. Default: the owner of the newest chatbot,
// preferring a real account over "admin".
import { readFile } from "node:fs/promises";
import { pool, migrate, tx, insertFaq, insertDefaultIntents } from "./db.js";
import { parseAppearance } from "./appearance.js";

type Data = { appearance: unknown; faqs: { question: string; answer: string; category: string; keywords: string[] }[] };
const data: Data = JSON.parse(await readFile(new URL("./footnote-data.json", import.meta.url), "utf8"));
const [slug = "footnote", ownerArg] = process.argv.slice(2);

await migrate();
try {
  const result = await tx(async (c) => {
    const { rows: [existing] } = await c.query("SELECT id, owner_id FROM knowledge_bases WHERE slug = $1", [slug]);
    let kbId: number, owner: string;
    if (existing) {
      ({ id: kbId, owner_id: owner } = existing);
    } else {
      // Real accounts before "admin" (the operator token, which the test suite also uses).
      const { rows: [newest] } = await c.query("SELECT owner_id FROM knowledge_bases ORDER BY owner_id = 'admin', id DESC LIMIT 1");
      owner = ownerArg ?? newest?.owner_id ?? "admin";
      const { rows } = await c.query("INSERT INTO knowledge_bases (name, slug, owner_id) VALUES ('Footnote', $1, $2) RETURNING id", [slug, owner]);
      kbId = rows[0].id;
      await insertDefaultIntents(c, kbId);
    }
    await c.query("UPDATE knowledge_bases SET appearance = $2 WHERE id = $1", [kbId, parseAppearance(data.appearance)]);
    await c.query("DELETE FROM faqs WHERE kb_id = $1", [kbId]);
    for (const f of data.faqs) await insertFaq(c, { kbId, ...f });
    return { created: !existing, owner };
  });
  console.log(`${result.created ? "Created" : "Refreshed"} chatbot "${slug}" (owner ${result.owner}) with ${data.faqs.length} FAQs.`);
} finally {
  await pool.end();
}
