const { createHash } = require('node:crypto');

const MAX_TESTS = 10;
class AssessmentError extends Error {
    constructor(message, status = 400) { super(message); this.status = status; }
}

function normalizeAssessment(value) {
    if (!value || value.language !== 'python') throw new AssessmentError('Coding assessments currently support Python only.');
    const { instructions, starterCode, testCases, totalScore } = value;
    if (typeof instructions !== 'string' || !instructions.trim() || instructions.length > 12000)
        throw new AssessmentError('Add coding instructions (up to 12,000 characters).');
    if (typeof starterCode !== 'string' || starterCode.length > 20000)
        throw new AssessmentError('Starter code must be at most 20,000 characters.');
    if (!Number.isInteger(totalScore) || totalScore < 1 || totalScore > 1000)
        throw new AssessmentError('Set total points from 1 to 1,000.');
    if (!Array.isArray(testCases) || !testCases.length || testCases.length > MAX_TESTS)
        throw new AssessmentError(`Add between 1 and ${MAX_TESTS} coding tests.`);
    const tests = testCases.map((test, index) => {
        if (!test || typeof test.stdin !== 'string' || typeof test.expectedOutput !== 'string' ||
            test.stdin.length > 4000 || test.expectedOutput.length > 4000)
            throw new AssessmentError('Each test input and expected output must be at most 4,000 characters.');
        return { id: `test-${index + 1}`, name: `Test ${index + 1}`, stdin: test.stdin,
            expectedOutput: test.expectedOutput, hidden: test.hidden === true };
    });
    if (!tests.some(test => !test.hidden)) throw new AssessmentError('Include at least one example test.');
    const assessment = { language: 'python', instructions, starterCode, totalScore, passingScore: 100, testCases: tests };
    return { ...assessment, revision: createHash('sha256').update(JSON.stringify(assessment)).digest('hex') };
}

function publicAssessment(assessment) {
    const { language, instructions, starterCode, totalScore, passingScore, revision } = assessment;
    return { language, instructions, starterCode, totalScore, passingScore, revision,
        testCount: assessment.testCases.length,
        testCases: assessment.testCases.filter(test => !test.hidden) };
}

function prepareModules(modules) {
    if (!Array.isArray(modules)) throw new AssessmentError('Course modules must be an array.');
    const privateAssessments = [];
    const ids = new Set();
    const publicModules = modules.map(module => ({ ...module, chapters: (module.chapters || []).map(chapter => {
        if (typeof chapter.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(chapter.id) || ids.has(chapter.id))
            throw new AssessmentError('Chapter IDs must be unique letters, numbers, hyphens, or underscores.');
        ids.add(chapter.id);
        if (!chapter.content?.codingAssessment) return chapter;
        const definition = normalizeAssessment(chapter.content.codingAssessment);
        privateAssessments.push({ chapterId: chapter.id, definition });
        return { ...chapter, content: { ...chapter.content, codingAssessment: publicAssessment(definition) } };
    }) }));
    if (ids.size > 100) throw new AssessmentError('A course can contain at most 100 chapters.');
    return { modules: publicModules, privateAssessments };
}

const normalizeOutput = value => value.replace(/\r\n?/g, '\n').trimEnd();

async function evaluateCode(sourceCode, tests, { apiKey = process.env.ONECOMPILER_API_KEY, fetchImpl = fetch } = {}) {
    if (!apiKey) throw new AssessmentError('Code execution is not configured. Ask the administrator to set ONECOMPILER_API_KEY on the backend.', 503);
    if (typeof sourceCode !== 'string' || !sourceCode.trim() || sourceCode.length > 20000)
        throw new AssessmentError('Submit Python code between 1 and 20,000 characters.');
    let response;
    try {
        response = await fetchImpl('https://api.onecompiler.com/v1/run', {
            method: 'POST', signal: AbortSignal.timeout(25000),
            headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
            body: JSON.stringify({ language: 'python', stdin: tests.map(test => test.stdin),
                files: [{ name: 'main.py', content: sourceCode }] })
        });
    } catch { throw new AssessmentError('The code runner is unavailable or timed out. Try again; no grade was saved.', 503); }
    if (!response.ok) throw new AssessmentError('The code runner rejected the request. Try again later; no grade was saved.', 503);
    let payload;
    try { payload = await response.json(); }
    catch { throw new AssessmentError('The code runner returned an invalid response. No grade was saved.', 503); }
    const outputs = Array.isArray(payload) ? payload : [payload];
    if (outputs.length !== tests.length || outputs.some(item => !item || item.status !== 'success' || item.error ||
        (!item.stderr && !item.exception && item.stdout !== null && typeof item.stdout !== 'string')))
        throw new AssessmentError('The code runner could not complete these tests. No grade was saved.', 503);
    return tests.map((test, index) => {
        const output = outputs[index];
        const passed = !output.stderr && !output.exception && normalizeOutput(output.stdout || '') === normalizeOutput(test.expectedOutput);
        // Never return input, output, errors, or timing for private tests: a program can echo its input.
        if (test.hidden) return { id: test.id, hidden: true, passed };
        return { id: test.id, hidden: false, passed, stdin: test.stdin, expectedOutput: test.expectedOutput,
            stdout: String(output.stdout || '').slice(0, 8000),
            error: String(output.stderr || output.exception || '').slice(0, 4000) };
    });
}

function scoreResults(results, assessment) {
    const passedCount = results.filter(test => test.passed).length;
    const passed = results.length > 0 && passedCount === results.length;
    return { passedCount, testCount: results.length, score: passed ? assessment.totalScore : 0,
        totalScore: assessment.totalScore, passed, results };
}

module.exports = { AssessmentError, normalizeAssessment, publicAssessment, prepareModules, evaluateCode, scoreResults };
