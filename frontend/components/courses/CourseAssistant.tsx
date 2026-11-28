"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ExternalLink, Loader2, MessageCircle, RotateCcw, Send, Sparkles, X } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { api } from "@/lib/api";

interface Source { number: number; id: string; title: string; type: "chapter" | "web"; url: string }
interface Message { role: "user" | "assistant"; content: string; sources?: Source[] }
interface Context { title: string; configured: boolean; sourceCount: number; revision: string; notices: string[] }
interface Answer { answer: string; sources: Source[]; notices: string[]; revision: string }
const errorMessage = (error: unknown, fallback: string) => (error as { response?: { data?: { message?: string } } }).response?.data?.message || fallback;

function Assistant({ courseId }: { courseId: string }) {
    const [open, setOpen] = useState(false);
    const [context, setContext] = useState<Context | null>(null);
    const [loading, setLoading] = useState(true);
    const [refresh, setRefresh] = useState(0);
    const [messages, setMessages] = useState<Message[]>([]);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const logRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open || context) return;
        const abort = new AbortController();
        api.get<Context>(`/course-assistant/${courseId}/context`, { signal: abort.signal }).then(({ data }) => {
            setContext(data);
            setError(null);
        }).catch(err => {
            if (!abort.signal.aborted) setError(errorMessage(err, "Could not load the course materials. Please try again."));
        }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
        return () => abort.abort();
    }, [open, context, courseId, refresh]);

    useEffect(() => { if (open && !loading) inputRef.current?.focus(); }, [open, loading]);
    useEffect(() => { if (open && logRef.current) logRef.current.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" }); }, [messages.length, busy, open]);

    const close = () => { setOpen(false); buttonRef.current?.focus(); };
    const send = async (mode: "question" | "summary" = "question") => {
        const message = mode === "summary" ? "Summarize this course" : draft.trim();
        if (!message || busy || !context?.configured || loading) return;
        const history = messages.slice(-6).map(item => ({ role: item.role, content: item.content.slice(0, 2000) }));
        setMessages(previous => [...previous, { role: "user", content: message }]);
        setDraft("");
        setError(null);
        setBusy(true);
        try {
            const { data } = await api.post<Answer>(`/course-assistant/${courseId}/chat`, { message, mode, history });
            setMessages(previous => [...previous, { role: "assistant", content: data.answer, sources: data.sources }]);
            setContext(previous => previous ? { ...previous, revision: data.revision, notices: data.notices } : previous);
        } catch (err) {
            setError(errorMessage(err, "The assistant could not respond. Please try again."));
            if (mode === "question") setDraft(message);
        } finally { setBusy(false); inputRef.current?.focus(); }
    };

    return <>
        <button ref={buttonRef} type="button" aria-label={open ? "Close course AI assistant" : "Open course AI assistant"}
            aria-expanded={open} aria-controls="course-assistant-panel" onClick={() => open ? close() : setOpen(true)}
            className="fixed bottom-5 right-5 z-50 flex size-14 items-center justify-center rounded-full bg-teal-700 text-white shadow-lg transition hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700">
            {open ? <X aria-hidden="true" className="size-6" /> : <MessageCircle aria-hidden="true" className="size-6" />}
        </button>
        {open && <section id="course-assistant-panel" role="dialog" aria-labelledby="course-assistant-title" onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}
            className="fixed bottom-24 right-4 z-50 flex h-[min(680px,75dvh)] w-[calc(100vw-2rem)] max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl">
            <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div className="min-w-0">
                    <h2 id="course-assistant-title" className="flex items-center gap-2 text-base font-semibold"><Sparkles aria-hidden="true" className="size-4 text-teal-700" />Course AI assistant</h2>
                    <p className="mt-1 truncate text-xs text-slate-500">{context?.title || "Your course materials"}</p>
                </div>
                <div className="flex items-center gap-1">
                    <button type="button" title="Start a new chat" aria-label="Start a new chat" disabled={busy} onClick={() => { setMessages([]); setError(null); setDraft(""); }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><RotateCcw aria-hidden="true" className="size-4" /></button>
                    <button type="button" aria-label="Close assistant" onClick={close} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X aria-hidden="true" className="size-4" /></button>
                </div>
            </header>
            <div ref={logRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                {loading && <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><Loader2 aria-hidden="true" className="size-4 animate-spin" />Preparing chapter text and linked webpages…</p>}
                {!loading && context && <>
                    <p className="text-xs text-slate-500">Uses text from this course&apos;s chapters, notes, and readable linked webpages. Answers include source references.</p>
                    {!context.configured && <p role="status" className="text-sm text-amber-800">The administrator still needs to configure the AI service before you can chat.</p>}
                    {context.notices.length > 0 && <details className="text-xs text-slate-600"><summary className="cursor-pointer">Some materials could not be fully included</summary><ul className="mt-2 list-disc space-y-1 pl-4">{context.notices.map((notice, index) => <li key={index}>{notice}</li>)}</ul></details>}
                    {!messages.length && <div className="space-y-3 py-4"><p className="text-sm">Ask a question about the material, or get an overview of the course.</p><button type="button" disabled={!context.configured || busy} onClick={() => send("summary")} className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-medium text-teal-800 disabled:opacity-50">Summarize this course</button></div>}
                </>}
                <div role="log" aria-label="Course assistant conversation" aria-live="polite" className="space-y-4">
                    {messages.map((message, index) => <article key={index} className={message.role === "user" ? "ml-7 rounded-xl bg-teal-50 p-3" : "mr-2 space-y-3"}>
                        <p className="mb-1 text-xs font-semibold text-slate-500">{message.role === "user" ? "You" : "Course assistant"}</p>
                        <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.content}</p>
                        {!!message.sources?.length && <div className="border-t border-slate-100 pt-2"><p className="mb-2 text-xs font-semibold text-slate-600">Sources</p><ul className="space-y-2">{message.sources.map(source => <li key={source.number}><a href={source.url} target={source.type === "web" ? "_blank" : undefined} rel={source.type === "web" ? "noopener noreferrer" : undefined} className="inline-flex items-start gap-1 text-xs text-teal-800 underline underline-offset-2">[{source.number}] {source.title}{source.type === "web" && <><ExternalLink aria-hidden="true" className="mt-0.5 size-3 shrink-0" /><span className="sr-only"> (opens in a new tab)</span></>}</a></li>)}</ul></div>}
                    </article>)}
                </div>
                {busy && <p role="status" className="flex items-center gap-2 text-sm text-slate-500"><Loader2 aria-hidden="true" className="size-4 animate-spin" />Reading the relevant materials…</p>}
                {error && <div role="alert" className="space-y-2 text-sm text-red-700"><p>{error}</p>{!context && !loading && <button type="button" onClick={() => { setLoading(true); setError(null); setRefresh(value => value + 1); }} className="underline">Try loading materials again</button>}</div>}
            </div>
            <form className="shrink-0 border-t border-slate-200 p-4" onSubmit={event => { event.preventDefault(); void send(); }}>
                <label htmlFor="course-assistant-question" className="sr-only">Ask about this course</label>
                <div className="flex items-end gap-2">
                    <textarea id="course-assistant-question" ref={inputRef} rows={2} maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} disabled={loading || !context?.configured || busy}
                        onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} placeholder="Ask about this course…"
                        className="min-w-0 flex-1 resize-none rounded-lg border border-slate-300 p-3 text-sm focus:outline-2 focus:outline-teal-600 disabled:bg-slate-50" />
                    <button type="submit" aria-label="Send question" disabled={loading || !context?.configured || busy || !draft.trim()} className="rounded-lg bg-teal-700 p-3 text-white hover:bg-teal-800 disabled:opacity-50"><Send aria-hidden="true" className="size-4" /></button>
                </div>
                <p className="mt-2 text-[11px] text-slate-500">Check cited sources for accuracy. Chat history lasts for this course session and is cleared on reload.</p>
            </form>
        </section>}
    </>;
}

export default function CourseAssistant() {
    const pathname = usePathname();
    const { user } = useAuth();
    const match = pathname.match(/^\/dashboard\/courses\/([a-zA-Z0-9_-]+)(?:\/learn)?\/?$/);
    if (!user || !match) return null;
    return <Assistant key={`${user.uid}:${match[1]}`} courseId={match[1]} />;
}
