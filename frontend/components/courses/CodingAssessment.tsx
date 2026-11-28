"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { CodingAssessment as Definition, CodingResult } from "@/types/coding-assessment";

interface Props { courseId: string; chapterId: string; assessment: Definition; onPassed: (chapterId: string) => void }

export default function CodingAssessment({ courseId, chapterId, assessment, onPassed }: Props) {
    const [sourceCode, setSourceCode] = useState(assessment.starterCode);
    const [result, setResult] = useState<CodingResult | null>(null);
    const [accepted, setAccepted] = useState(false);
    const [loading, setLoading] = useState(true);
    const [configured, setConfigured] = useState(false);
    const [busy, setBusy] = useState<"run" | "submit" | null>(null);
    const [error, setError] = useState<string | null>(null);
    const endpoint = `/coding-assessments/${courseId}/${chapterId}`;

    useEffect(() => {
        let cancelled = false;
        api.get(`${endpoint}/submission`).then(({ data }) => {
            if (cancelled) return;
            setConfigured(data.configured);
            if (data.submission) {
                setSourceCode(data.submission.sourceCode);
                setResult(data.submission);
                setAccepted(data.submission.passed);
                if (data.submission.passed) onPassed(chapterId);
            }
        }).catch(() => {
            if (!cancelled) setError("Unable to load coding assessment. Reload the lesson and check that the updated backend is running.");
        }).finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [endpoint, chapterId, assessment.revision, onPassed]);

    const execute = async (action: "run" | "submit") => {
        setBusy(action);
        setError(null);
        setResult(null);
        try {
            const { data } = await api.post<CodingResult>(`${endpoint}/${action}`, { sourceCode });
            setResult(data);
            if (action === "submit" && data.passed) {
                setAccepted(true);
                onPassed(chapterId);
            }
        } catch (err: unknown) {
            const response = err as { response?: { data?: { message?: string } } };
            setError(response.response?.data?.message || "Unable to run this code. Please try again.");
        } finally { setBusy(null); }
    };

    return (
        <section aria-labelledby="coding-assessment-title" className="mt-12 space-y-6 border-t border-slate-200 pt-8 text-slate-900">
            <div>
                <h3 id="coding-assessment-title" className="text-2xl font-bold">Coding Assessment</h3>
                <p className="mt-2 text-sm text-slate-600">Python · Pass all {assessment.testCount ?? assessment.testCases.length} tests to earn {assessment.totalScore} points.</p>
            </div>
            <p className="whitespace-pre-wrap">{assessment.instructions}</p>
            <div className="space-y-3">
                <h4 className="font-semibold">Example tests</h4>
                {assessment.testCases.map((test, index) => <div key={test.id} className="rounded-lg border border-slate-200 p-4">
                    <p className="mb-3 text-sm font-medium">Example {index + 1}</p>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div><p className="text-xs text-slate-500">Input</p><pre className="mt-1 overflow-x-auto whitespace-pre-wrap font-mono text-sm">{test.stdin || "(empty input)"}</pre></div>
                        <div><p className="text-xs text-slate-500">Expected output</p><pre className="mt-1 overflow-x-auto whitespace-pre-wrap font-mono text-sm">{test.expectedOutput || "(empty output)"}</pre></div>
                    </div>
                </div>)}
            </div>
            <label className="block font-semibold" htmlFor="coding-source">Your Python code</label>
            <textarea id="coding-source" value={sourceCode} onChange={e => { setSourceCode(e.target.value); setResult(null); }} maxLength={20000} rows={16}
                spellCheck={false} autoCapitalize="off" autoCorrect="off" readOnly={accepted || loading || Boolean(busy)}
                className="w-full rounded-lg border border-slate-300 bg-slate-950 p-4 font-mono text-sm leading-6 text-slate-100 focus:outline-2 focus:outline-blue-600" />
            <p className="text-sm text-slate-600">Read from standard input with input() and print only the requested output. Run examples does not save a grade. Submit runs the complete test suite, including private tests.</p>
            {loading ? <p role="status">Loading assessment…</p> : !configured && !error && <p role="status" className="text-sm text-amber-800">Code execution has not been configured by the administrator yet. You can review the problem and starter code.</p>}
            <div className="flex flex-wrap gap-3">
                <button type="button" disabled={loading || !configured || Boolean(busy) || !sourceCode.trim() || accepted} onClick={() => execute("run")} className="rounded-lg border border-slate-300 px-5 py-2 font-medium disabled:opacity-50">{busy === "run" ? "Running examples…" : "Run examples"}</button>
                <button type="button" disabled={loading || !configured || Boolean(busy) || !sourceCode.trim() || accepted} onClick={() => execute("submit")} className="rounded-lg bg-blue-600 px-5 py-2 font-medium text-white disabled:opacity-50">{busy === "submit" ? "Checking all tests…" : accepted ? "Assessment passed" : "Submit assessment"}</button>
            </div>
            <div aria-live="polite" aria-atomic="true">
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                {result && <div className="space-y-3">
                    <p className="font-semibold">{result.mode === "practice" ? "Practice result" : result.passed ? "Pass" : "Fail"} · {result.passedCount}/{result.testCount} tests passed{result.mode === "submission" && ` · ${result.score}/${result.totalScore} points`}</p>
                    {result.mode === "submission" && !result.passed && <p className="text-sm text-slate-600">Update your solution and submit again. All tests must pass.</p>}
                    {result.results.map((test, index) => <details key={test.id} className="rounded-lg border border-slate-200 p-3">
                        <summary className={`cursor-pointer text-sm font-medium ${test.passed ? "text-emerald-700" : "text-red-700"}`}>{test.hidden ? "Private test" : "Example test"} {index + 1}: {test.passed ? "Pass" : "Fail"}</summary>
                        {test.hidden ? <p className="mt-2 text-sm text-slate-600">The input and output for this test are private.</p> : <div className="mt-3 space-y-2 text-sm">
                            <p>Expected output</p><pre className="overflow-x-auto whitespace-pre-wrap">{test.expectedOutput || "(empty)"}</pre>
                            <p>Your output</p><pre className="overflow-x-auto whitespace-pre-wrap">{test.stdout || "(empty)"}</pre>
                            {test.error && <pre className="overflow-x-auto whitespace-pre-wrap text-red-700">{test.error}</pre>}
                        </div>}
                    </details>)}
                </div>}
            </div>
        </section>
    );
}
