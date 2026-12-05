import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Bot, BookOpen, CircleHelp, Headphones, MessageCircle, MessageSquare, MessagesSquare, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import { Chat } from "@/components/chat";
import { Logo } from "@/components/logo";
import { cleanAppearance, themeVars, type Appearance } from "@/lib/appearance";
import { RootTheme } from "../../widget/close";

type Params = { params: Promise<{ slug: string }> };

// Same icons as the widget's launcher (Customize > Icon).
const ICONS: Record<NonNullable<Appearance["icon"]>, LucideIcon> = {
  chat: MessageSquare, bubble: MessageCircle, chats: MessagesSquare, help: CircleHelp, headset: Headphones, bot: Bot,
};

/** The chatbot's saved Customize settings, or null when no chatbot has this id. */
async function load(slug: string): Promise<Appearance | null> {
  try {
    const res = await fetch(`${process.env.API_URL ?? "http://localhost:4000"}/api/widget/${encodeURIComponent(slug)}`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (res.status === 404) return null;
    if (!res.ok) return {};
    return cleanAppearance((await res.json()).appearance);
  } catch {
    return {}; // backend slow or down: the page still renders with defaults, and the chat reports its own errors
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const a = await load((await params).slug);
  return { title: `${a?.title || "Chatbot"} · Preview`, robots: { index: false } };
}

const TIPS: [LucideIcon, string, string][] = [
  [Sparkles, "Ask in your own words", "Typos, short questions and follow-ups like “what about weekends?” are fine."],
  [BookOpen, "Answers come from real articles", "Each answer names the FAQ or document it was taken from."],
  [UserRound, "Ask for a person anytime", "When it can’t help, it offers the ways to reach the team."],
];

/**
 * The page a test link opens (Install > Share a test link): a chatbot's own landing page, in its name, colors and theme,
 * with the live chat beside a short guide to trying it. Questions asked here count in Analytics like the website's.
 */
export default async function DemoPage({ params }: Params) {
  const { slug } = await params;
  const a = await load(slug);
  if (!a) notFound();
  const name = a.title?.trim() || "our assistant";
  const theme = a.theme === "light" || a.theme === "dark" ? a.theme : undefined;
  const vars = themeVars(a);
  const Icon = ICONS[a.icon ?? "chat"] ?? MessageSquare;

  return (
    <div data-theme={theme} style={vars} className="relative flex min-h-dvh flex-col overflow-hidden bg-background text-foreground lg:h-dvh">
      <RootTheme theme={theme} vars={vars as Record<string, string> | undefined} />
      {/* A soft wash of the brand color behind the chat, so the page reads as this chatbot's, not a blank test screen. */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-40 right-[-10%] size-[44rem] rounded-full bg-brand opacity-[0.07] blur-3xl" />

      <header className="relative flex items-center gap-3 border-b px-5 py-3 sm:px-8">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="truncate font-medium">{a.title?.trim() || "Chatbot"}</span>
        <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">Preview</span>
        <a href="/" target="_blank" rel="noreferrer" className="group/logo ml-auto flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          Powered by <Logo className="h-3.5" /> <span className="font-medium">Footnote</span>
        </a>
      </header>

      <main className="relative mx-auto grid w-full max-w-6xl min-h-0 flex-1 gap-10 px-5 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:items-center lg:gap-16 lg:py-10">
        <section className="flex flex-col gap-8">
          <div>
            <p className="text-sm font-medium text-brand">Try the chatbot</p>
            <h1 className="mt-3 text-4xl font-medium tracking-tight text-balance sm:text-5xl">Ask {name} anything</h1>
            <p className="mt-4 max-w-lg text-lg text-pretty text-subtle">
              {a.greeting?.trim() || "Ask a question the way your customers would. Every answer comes from our help articles."}
            </p>
          </div>
          <ul className="flex max-w-lg flex-col gap-5">
            {TIPS.map(([TipIcon, title, text]) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-card">
                  <TipIcon className="size-4 text-brand" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span>
                  <span className="block font-medium">{title}</span>
                  <span className="block text-sm text-subtle">{text}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="hidden text-xs text-muted-foreground lg:block">This is a preview page. The same chat appears as a button on the website.</p>
        </section>

        <section aria-label={`Chat with ${name}`} className="flex h-[78dvh] min-h-[520px] flex-col overflow-hidden rounded-2xl border bg-card shadow-[0_24px_60px_-24px_rgb(0_0_0/0.25)] lg:h-[min(720px,100%)]">
          <div className="flex items-center gap-3 border-b px-5 py-3.5">
            <span className="relative flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
              <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-card bg-emerald-500" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-medium">{a.title?.trim() || "Chatbot"}</p>
              <p className="text-xs text-muted-foreground">Answers instantly from our help articles</p>
            </div>
          </div>
          <Chat
            className="min-h-0 flex-1"
            chatbot={slug}
            storageKey={`chatbot-demo:${slug}`}
            greeting={a.greeting || "Ask a question in your own words. My answers come from our help articles."}
            suggestions={a.suggestions}
            sources={a.sources !== false}
          />
        </section>
      </main>
    </div>
  );
}
