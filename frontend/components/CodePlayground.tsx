import { ExternalLink } from "lucide-react";

export default function CodePlayground() {
    return (
        <section aria-labelledby="playground-title" className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h1 id="playground-title" className="text-2xl font-bold text-slate-900">
                        Code Playground
                    </h1>
                    <p className="mt-2 text-sm text-slate-600">
                        Write and run code as you learn. Start with Python or choose another language in the editor.
                    </p>
                </div>
                <a
                    href="https://onecompiler.com/python"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
                >
                    Open OneCompiler
                    <ExternalLink aria-hidden="true" className="size-4" />
                    <span className="sr-only"> (opens in a new tab)</span>
                </a>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <iframe
                    src="https://onecompiler.com/embed/python"
                    title="OneCompiler code editor and output"
                    className="h-[75vh] min-h-[560px] w-full border-0"
                    referrerPolicy="no-referrer"
                />
            </div>
            <p className="text-sm text-slate-500">
                Powered by OneCompiler. Code runs on their service. Save your work before leaving this page.
                If the editor does not load, use Open OneCompiler above. Practice runs do not submit assessments or change course progress.
            </p>
        </section>
    );
}
