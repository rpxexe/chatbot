"use client";
import { toast } from "sonner";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CodeBlock, EmbedGuide } from "@/components/embed-guide";
import { scriptTag } from "@/lib/embed";
import { api, type Kb, type Token } from "./api";
import { Hint } from "./ui";

type Props = { token: Token; kb: Kb; onChange: () => void; onError: (e: unknown) => void };

/** The embed snippet for this chatbot, how to add it on common platforms, and the websites allowed to embed it. */
export function InstallPanel({ token, kb, onChange, onError }: Props) {
  const [origin, setOrigin] = useState("");
  const [sites, setSites] = useState(kb.websites.join("\n"));
  const [busy, setBusy] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(token, `/kbs/${kb.id}`, "PATCH", { websites: sites.split(/[\s,]+/).filter(Boolean) });
      toast.success("Websites saved");
      onChange();
    } catch (err) { onError(err); } finally { setBusy(false); }
  }

  // The chat on a page of its own: share it so customers can try the chatbot before it is on their website.
  const testUrl = `${origin}/demo/${encodeURIComponent(kb.slug)}`;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = () => navigator.clipboard.writeText(testUrl).then(() => { setCopied(true); toast.success("Test link copied"); }, () => onError(new Error("Couldn’t copy. Select the link and copy it instead.")));

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="flex flex-col gap-3">
          <div>
            <h2 className="font-medium">Share a test link</h2>
            <p className="text-sm text-muted-foreground">
              Send this link to customers or teammates so they can try the chatbot in their browser, before it is on any website.
              Their questions show up in Analytics.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Label htmlFor="test-link" className="sr-only">Test link</Label>
            <Input id="test-link" readOnly value={origin ? testUrl : ""} className="bg-card font-mono text-xs" onFocus={(e) => e.target.select()} />
            <div className="flex gap-2">
              <Button type="button" onClick={copy} disabled={!origin}>
                {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" strokeWidth={1.75} aria-hidden="true" />}{copied ? "Copied" : "Copy link"}
              </Button>
              <Button type="button" variant="outline" className="bg-card" asChild>
                <a href={testUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-4" strokeWidth={1.75} aria-hidden="true" />Open</a>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-3">
          <div>
            <h2 className="font-medium">Add the chatbot to your website</h2>
            <p className="text-sm text-muted-foreground">One line, before <code>&lt;/body&gt;</code>, on every page that should show the chat button.</p>
          </div>
          <CodeBlock file="Embed code" text={scriptTag(origin, kb.slug)} />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-3">
          <div>
            <h2 className="font-medium">Step by step for your platform</h2>
            <p className="text-sm text-muted-foreground">The code below already has this chatbot’s address and id filled in.</p>
          </div>
          {origin && <EmbedGuide host={origin} slug={kb.slug} />}
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <form className="flex flex-col gap-3" onSubmit={save}>
            <div>
              <h2 className="font-medium">Websites</h2>
              <p className="text-sm text-muted-foreground">
                Only these sites can show this chatbot. Leave empty to allow any site.
                List <code>www.</code> and bare domains separately if you use both.
              </p>
            </div>
            <Label htmlFor="websites">One per line <Hint>(e.g. shop.example.com)</Hint></Label>
            <Textarea id="websites" rows={4} value={sites} onChange={(e) => setSites(e.target.value)} placeholder={"example.com\nwww.example.com"} />
            <div className="flex items-center gap-3">
              <Button disabled={busy}>Save</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
