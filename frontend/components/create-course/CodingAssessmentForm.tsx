"use client";

import type { CodingAssessment } from "@/types/coding-assessment";
import { exampleCodingAssessment } from "@/types/coding-assessment";

interface Props { value?: CodingAssessment; onChange: (value: CodingAssessment | undefined) => void }
const inputClass = "mt-2 w-full rounded-lg border border-slate-300 bg-white p-3 text-slate-900 focus:border-blue-600 focus:outline-none";

export function codingValidationError(value?: CodingAssessment) {
    if (!value) return null;
    if (!value.instructions.trim() || value.instructions.length > 12000) return "Add coding instructions (up to 12,000 characters).";
    if (value.starterCode.length > 20000) return "Starter code must be at most 20,000 characters.";
    if (!Number.isInteger(value.totalScore) || value.totalScore < 1 || value.totalScore > 1000) return "Total points must be from 1 to 1,000.";
    if (!value.testCases.length || value.testCases.length > 10) return "Add 1 to 10 tests.";
    if (!value.testCases.some(test => !test.hidden)) return "Make at least one test an example visible to students.";
    if (value.testCases.some(test => test.stdin.length > 4000 || test.expectedOutput.length > 4000)) return "Each input and output must be at most 4,000 characters.";
    return null;
}

export default function CodingAssessmentForm({ value, onChange }: Props) {
    const update = (patch: Partial<CodingAssessment>) => value && onChange({ ...value, ...patch });
    return (
        <div className="space-y-6 text-slate-900">
            <label className="flex items-center gap-3 font-semibold">
                <input type="checkbox" checked={Boolean(value)} onChange={e => onChange(e.target.checked ? structuredClone(exampleCodingAssessment) : undefined)} />
                Enable coding assessment
            </label>
            <p className="text-sm text-slate-600">Students complete Python code and submit it for automatic testing. Each test uses standard input and expected output.</p>
            {value && <>
                <p className="text-sm text-slate-600">Language: Python. All tests must pass to earn the assessment points; otherwise the result is Fail with zero points. Private tests are only visible to the course instructor and administrators.</p>
                <label className="block text-sm font-medium">Problem and input/output instructions
                    <textarea value={value.instructions} maxLength={12000} rows={5} onChange={e => update({ instructions: e.target.value })} className={inputClass} />
                </label>
                <label className="block text-sm font-medium">Starter code for students
                    <textarea value={value.starterCode} maxLength={20000} rows={12} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={e => update({ starterCode: e.target.value })} className={`${inputClass} font-mono text-sm`} />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-sm font-medium">Total points
                        <input type="number" min={1} max={1000} value={value.totalScore} onChange={e => update({ totalScore: Number(e.target.value) })} className={inputClass} />
                    </label>
                </div>
                <div className="space-y-4">
                    <h3 className="font-semibold">Test cases ({value.testCases.length}/10)</h3>
                    <p className="text-sm text-slate-600">Output comparison preserves spaces at the start and ignores trailing whitespace and differences in line endings.</p>
                    {value.testCases.map((test, index) => (
                        <fieldset key={test.id} className="rounded-lg border border-slate-200 bg-white p-4">
                            <legend className="px-2 text-sm font-semibold">Test {index + 1}</legend>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label className="block text-sm font-medium">Standard input
                                    <textarea value={test.stdin} rows={3} maxLength={4000} spellCheck={false} onChange={e => update({ testCases: value.testCases.map((item, i) => i === index ? { ...item, stdin: e.target.value } : item) })} className={`${inputClass} font-mono`} />
                                </label>
                                <label className="block text-sm font-medium">Expected output
                                    <textarea value={test.expectedOutput} rows={3} maxLength={4000} spellCheck={false} onChange={e => update({ testCases: value.testCases.map((item, i) => i === index ? { ...item, expectedOutput: e.target.value } : item) })} className={`${inputClass} font-mono`} />
                                </label>
                            </div>
                            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={test.hidden} onChange={e => update({ testCases: value.testCases.map((item, i) => i === index ? { ...item, hidden: e.target.checked } : item) })} />Private test</label>
                                <button type="button" onClick={() => update({ testCases: value.testCases.filter((_, i) => i !== index) })} className="text-sm text-red-700">Remove test {index + 1}</button>
                            </div>
                        </fieldset>
                    ))}
                    <button type="button" disabled={value.testCases.length >= 10} onClick={() => update({ testCases: [...value.testCases, { id: crypto.randomUUID(), name: "Test", stdin: "", expectedOutput: "", hidden: true }] })} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium disabled:opacity-50">Add test case</button>
                </div>
                {codingValidationError(value) && <p role="status" className="text-sm text-red-700">{codingValidationError(value)}</p>}
            </>}
        </div>
    );
}
