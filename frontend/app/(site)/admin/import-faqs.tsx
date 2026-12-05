"use client";
import { toast } from "sonner";

import { useState, type FormEvent } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { api, type Category, type Token } from "./api";
import { EnabledSwitch, Hint, Meta, RowAction } from "./ui";

type Found = { question: string; answer: string; category: string | null; keywords: string[]; duplicate: boolean };

const TEMPLATE = `data:text/csv;charset=utf-8,${encodeURIComponent(
  "question,answer,category,keywords\n" +
  "How do I get a refund?,Refunds go back to the original card within 14 days.,Returns,\n" +
  "How long does delivery take?,3 to 5 working days.,Shipping,\"delivery, shipping\"\n",
)}`;

/**
 * FAQs > Import: a file (CSV, Excel, Word, PDF, text) or pasted text becomes a list of FAQs to review, with keywords
 * picked by the server. Questions the chatbot already has are listed but not imported.
 */
export function ImportFaqs({ token, kbId, categories, open, onOpenChange, onDone, onError }: {
  token: Token; kbId: number; categories: Category[]; open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void; onError: (e: unknown) => void;
}) {
  const [mode, setMode] = useState<"file" | "text">("file");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [category, setCategory] = useState("");
  const [headings, setHeadings] = useState(true);
  const [found, setFound] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => { setFound(null); setFile(null); setText(""); setCategory(""); };
  const close = (v: boolean) => { onOpenChange(v); if (!v) reset(); };
  const toImport = found?.filter((f) => !f.duplicate) ?? [];

  async function parse(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      let body: FormData | { text: string; headings: boolean };
      if (mode === "file") { body = new FormData(); body.append("file", file!); body.append("headings", String(headings)); } else body = { text, headings };
      setFound(await api<Found[]>(token, `/kbs/${kbId}/faqs/parse`, "POST", body));
    } catch (err) { onError(err); } finally { setBusy(false); }
  }

  async function save() {
    setBusy(true);
    try {
      const faqs = toImport.map(({ duplicate: _, ...f }) => f);
      const r = await api<{ added: number; skipped: number }>(token, `/kbs/${kbId}/faqs/bulk`, "POST", { faqs, category: category.trim() || null });
      toast.success(`Imported ${r.added} FAQ${r.added === 1 ? "" : "s"}`, r.skipped ? { description: `${r.skipped} already in this chatbot` } : undefined);
      close(false);
      onDone();
    } catch (err) { onError(err); } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[90svh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import FAQs</DialogTitle>
          <DialogDescription>
            {found
              ? `Found ${found.length} question${found.length === 1 ? "" : "s"}${found.length > toImport.length ? ` · ${found.length - toImport.length} already in this chatbot` : ""}. Remove any that came out wrong.`
              : "Add many FAQs at once. Keywords are picked from each question and answer automatically."}
          </DialogDescription>
        </DialogHeader>

        {!found ? (
          <form id="faq-import" onSubmit={parse} className="flex flex-col gap-2">
            <ToggleGroup type="single" variant="outline" spacing={0} value={mode} onValueChange={(v) => v && setMode(v as "file" | "text")} aria-label="Import from" className="mb-1">
              <ToggleGroupItem value="file">Upload file</ToggleGroupItem>
              <ToggleGroupItem value="text">Paste text</ToggleGroupItem>
            </ToggleGroup>
            {mode === "file" ? (
              <>
                <Label htmlFor="faq-file" className="block leading-normal">
                  File <Hint>CSV or Excel with question and answer columns, or a Word, PDF or text file of questions and answers. Up to 20 MB.</Hint>
                </Label>
                <Input id="faq-file" type="file" accept=".csv,.xlsx,.docx,.pdf,.txt,.md" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
                <a href={TEMPLATE} download="faqs-template.csv" className="self-start text-sm text-subtle underline underline-offset-4 hover:text-foreground">Download a CSV template</a>
              </>
            ) : (
              <>
                <Label htmlFor="faq-text" className="block leading-normal">
                  Text <Hint>Each question on its own line ending with ?, its answer below. Or start lines with Q: and A:.</Hint>
                </Label>
                <Textarea id="faq-text" value={text} onChange={(e) => setText(e.target.value)} rows={10} className="max-h-[50svh] overflow-y-auto" placeholder={"How do I get a refund?\nRefunds go back to the original card within 14 days.\n\nHow long does delivery take?\n3 to 5 working days."} required />
              </>
            )}
            <EnabledSwitch checked={headings} onChange={setHeadings} label="Use headings as categories: a heading above questions, or a short title line when the file has several" />
          </form>
        ) : (
          <>
            <ul className="-mx-1 min-h-0 flex-1 divide-y overflow-y-auto rounded-lg border">
              {found.map((f, i) => (
                <li key={i} className={cn("flex items-start gap-3 px-4 py-3", f.duplicate && "opacity-50")}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{f.question}</p>
                    <p className="mt-0.5 line-clamp-2 text-sm text-subtle">{f.answer}</p>
                    <Meta className="mt-1 block">
                      {f.duplicate ? "Already in this chatbot, won’t be imported" : [f.category, f.keywords.join(" · ")].filter(Boolean).join(" — ")}
                    </Meta>
                  </div>
                  <RowAction icon={X} label="Remove" onClick={() => setFound(found.filter((_, j) => j !== i))} />
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2">
              <Label htmlFor="faq-import-cat">Category <Hint>(optional, for FAQs without one)</Hint></Label>
              <Input id="faq-import-cat" list="faq-import-cats" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={100} />
              <datalist id="faq-import-cats">{categories.map((c) => <option key={c.id} value={c.name} />)}</datalist>
            </div>
          </>
        )}

        <DialogFooter>
          {found
            ? <Button type="button" variant="outline" onClick={() => setFound(null)}>Back</Button>
            : <Button type="button" variant="outline" onClick={() => close(false)}>Cancel</Button>}
          {found ? (
            <Button type="button" onClick={save} disabled={busy || toImport.length === 0}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}Import {toImport.length} FAQ{toImport.length === 1 ? "" : "s"}
            </Button>
          ) : (
            <Button form="faq-import" disabled={busy || (mode === "file" ? !file : !text.trim())}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}Find FAQs
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
