import { test } from "node:test";
import assert from "node:assert/strict";
import { autoKeywords, docFreq } from "../src/engine/text.js";
import { rowsToFaqs, textToFaqs } from "../src/extract.js";

const FAQS = [
  ["How do I get a refund for my Northwind order?", "Refunds are issued to the original card within 14 days of the return arriving at Northwind."],
  ["How long does Northwind shipping take?", "Standard shipping takes 3 to 5 working days."],
  ["Can I change my Northwind password?", "Yes, open Account settings and choose Password."],
];
const texts = FAQS.map(([q, a]) => `${q} ${a}`);
const df = docFreq(texts);

test("autoKeywords picks topic words and skips filler", () => {
  const k = autoKeywords(FAQS[0][0], FAQS[0][1], df, texts.length);
  assert.equal(k[0], "refund");
  assert.ok(!k.includes("how") && !k.includes("get") && !k.includes("14"));
  assert.ok(k.length <= 5);
});

test("autoKeywords ranks a word every FAQ shares below distinctive ones", () => {
  const k = autoKeywords(FAQS[1][0], FAQS[1][1], df, texts.length);
  assert.equal(k[0], "shipping");
  assert.ok(!k.includes("northwind") || k.indexOf("northwind") > k.indexOf("shipping"));
});

test("autoKeywords keeps one word per stem", () => {
  const k = autoKeywords("Refund refunds refunded?", "Refunding is quick.", df, texts.length);
  assert.equal(k.filter((w) => w.startsWith("refund")).length, 1);
});

test("textToFaqs reads Q:/A: markers, multi-line answers and numbering", () => {
  const faqs = textToFaqs("Intro text\n\nQ1. How do refunds work?\nA: Within 14 days.\nTo the original card.\n\nQ: Where are you?\nA: London.\n\nQ: No answer here");
  assert.deepEqual(faqs.map((f) => f.question), ["How do refunds work?", "Where are you?"]);
  assert.equal(faqs[0].answer, "Within 14 days.\nTo the original card.");
});

test("textToFaqs reads question lines, headings as categories, and drops the preamble", () => {
  const md = "# Help centre\nWelcome to our FAQ.\n\n## Shipping\n\n1. **How long does delivery take?**\n3 to 5 days.\n\n## Returns\n### Can I return a sale item?\nYes, within 30 days.\n\nKeep the receipt.\n\nWhat if it is broken?\n";
  const faqs = textToFaqs(md);
  assert.deepEqual(faqs, [
    { question: "How long does delivery take?", answer: "3 to 5 days.", category: "Shipping", keywords: [] },
    { question: "Can I return a sale item?", answer: "Yes, within 30 days.\n\nKeep the receipt.", category: "Returns", keywords: [] },
  ]);
});

test("textToFaqs reads plain title lines before questions as categories (PDF, text)", () => {
  const text = "Shipping\nHow long does delivery take?\n3 to 5 days.\nOur hours are\nMonday to Friday\nCan I track it?\nYes.\nReturns & refunds\nCan I return a sale item?\nOpening hours\nYes, within 30 days.\n";
  assert.deepEqual(textToFaqs(text).map((f) => [f.question, f.answer, f.category]), [
    ["How long does delivery take?", "3 to 5 days.\nOur hours are\nMonday to Friday", "Shipping"],
    ["Can I track it?", "Yes.", "Shipping"],
    ["Can I return a sale item?", "Opening hours\nYes, within 30 days.", "Returns & refunds"],
  ]);
});

test("textToFaqs ignores a lone plain title line, and all headings when switched off", () => {
  const lone = "How long does delivery take?\n3 to 5 days.\nSee you soon\nCan I track it?\nYes.\n";
  assert.deepEqual(textToFaqs(lone).map((f) => [f.answer, f.category]), [["3 to 5 days.\nSee you soon", null], ["Yes.", null]]);
  const md = "## Shipping\nHow long does delivery take?\n3 to 5 days.\n## Returns\nCan I return it?\nYes.\n";
  assert.deepEqual(textToFaqs(md, false).map((f) => [f.answer, f.category]), [["3 to 5 days.", null], ["Yes.", null]]);
});

test("rowsToFaqs maps columns in any case and splits keywords", () => {
  assert.equal(rowsToFaqs([{ Title: "x", Body: "y" }]), null);
  assert.deepEqual(rowsToFaqs([{ Question: " Hi? ", ANSWER: "Hello", Keywords: "a; b,c" }, { Question: "Empty?", ANSWER: "" }]), [
    { question: "Hi?", answer: "Hello", category: null, keywords: ["a", "b", "c"] },
  ]);
});

import { greetingFor, pickStarters } from "../src/starters.js";

test("pickStarters spreads across categories, then fills by rank", () => {
  const faqs = [
    { question: "Where is my order?", category: "Shipping" },
    { question: "How long is delivery?", category: "Shipping" },
    { question: "How do refunds work?", category: "Returns" },
    { question: "Can I pay by invoice?", category: null },
  ];
  assert.deepEqual(pickStarters(faqs), ["Where is my order?", "How do refunds work?", "Can I pay by invoice?", "How long is delivery?"]);
  assert.deepEqual(pickStarters([]), []);
});

test("greetingFor lists the main categories", () => {
  assert.equal(greetingFor(["Shipping", "Returns", "FAQ"]), "Hi! I can answer questions about shipping, returns and FAQ. Ask in your own words.");
  assert.match(greetingFor([]), /own words/);
});
