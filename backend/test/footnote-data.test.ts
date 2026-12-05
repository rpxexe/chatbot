// The Footnote chatbot's own FAQs (footnote-data.json, loaded by `npm run seed-footnote`): visitors' wordings that must
// reach the right FAQ, so edits to the content or the engine don't quietly break the landing page demo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SearchIndex, type Entry } from "../src/engine/engine.js";
import { DEFAULT_SYNONYMS } from "../src/engine/synonyms.js";
import { MIN_SCORE } from "../src/search.js";

const data = JSON.parse(readFileSync(new URL("../src/footnote-data.json", import.meta.url), "utf8"));
const entries: Entry[] = data.faqs.map((f: any, i: number) => ({ type: "faq", id: i + 1, title: f.question, keywords: f.keywords, body: f.answer, context: "", category: f.category }));
const index = new SearchIndex(entries, DEFAULT_SYNONYMS);

const CASES: [string, string][] = [
  ["what is footnote", "What is Footnote?"],
  ["what is foot note", "What is Footnote?"],
  ["what's footnote?", "What is Footnote?"],
  ["tell me about footnote", "What is Footnote?"],
  ["why is it called footnote", "What does the name Footnote mean?"],
  ["what does footnote mean", "What does the name Footnote mean?"],
  ["meaning of the name", "What does the name Footnote mean?"],
  ["is it AI", "Does Footnote use AI or an LLM?"],
  ["do you use chatgpt", "Does Footnote use AI or an LLM?"],
  ["does it hallucinate", "Can Footnote make up answers or hallucinate?"],
  ["how does it work", "How does Footnote find the right answer?"],
  ["how to install", "How do I add Footnote to my website?"],
  ["add it to wordpress", "Does Footnote work with WordPress, Shopify, Wix or Webflow?"],
  ["can i talk to a human", "Can visitors talk to a real person?"],
  ["is my data safe", "Is my data safe with Footnote?"],
  ["import faqs from excel", "How do I add FAQs in bulk?"],
  ["change colors", "Can I customize how the widget looks?"],
  ["multiple websites", "Can I run several chatbots from one account?"],
  ["invite my team", "Can my team share one dashboard?"],
  ["see unanswered questions", "How do I see what visitors ask?"],
  ["does it understand typos", "Does Footnote understand misspellings and different wording?"],
  ["chat button not showing", "Why doesn't the chat button appear on my site?"],
  ["test my bot", "How do I test my chatbot before going live?"],
];

for (const [q, want] of CASES) {
  test(`"${q}" finds "${want}"`, () => {
    const [top] = index.search(q);
    assert.equal(top?.entry.title, want);
    assert.ok(top.score >= MIN_SCORE, `score ${top.score}`);
  });
}

test("every FAQ is found by its own question", () => {
  for (const f of data.faqs) assert.equal(index.search(f.question)[0]?.entry.title, f.question);
});
