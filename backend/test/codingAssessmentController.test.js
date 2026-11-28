const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeAssessment, publicAssessment } = require('../services/codingAssessment');
const records = new Map();
const ref = path => ({ path, id: path.split('/').at(-1),
    collection: name => collection(`${path}/${name}`),
    get: async () => ({ exists: records.has(path), data: () => structuredClone(records.get(path)) }) });
const collection = path => ({ doc: id => ref(`${path}/${id}`) });
const db = { collection, runTransaction: async callback => {
    const writes = [];
    const result = await callback({ get: item => item.get(), set: (item, value) => writes.push([item.path, value]) });
    writes.forEach(([path, value]) => records.set(path, structuredClone(value)));
    return result;
} };
// Test doubles for storage and the remote sandbox; student code is never executed by this process.
const adminPath = require.resolve('firebase-admin');
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true,
    exports: { firestore: Object.assign(() => db, { FieldValue: { serverTimestamp: () => 1234 } }) } };
const controller = require('../controllers/codingAssessmentController');
const originalFetch = global.fetch;
const originalKey = process.env.ONECOMPILER_API_KEY;
let assessment;
const submissionPath = 'courses/course/codingAssessments/chapter/submissions/student';
const gradePath = 'grades/student_coding_course_chapter';
const request = body => ({ params: { courseId: 'course', chapterId: 'chapter' }, user: { uid: 'student', role: 'student' }, body });
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; },
    set() { return this; }, json(body) { this.body = body; return this; } });

beforeEach(() => {
    records.clear();
    assessment = normalizeAssessment({ language: 'python', instructions: 'Echo input', starterCode: '', totalScore: 20,
        testCases: [{ stdin: 'example', expectedOutput: 'example', hidden: false }, { stdin: 'private', expectedOutput: 'private', hidden: true }] });
    records.set('courses/course', { instructorId: 'teacher', status: 'published', modules: [{ chapters: [{ id: 'chapter', content: { codingAssessment: publicAssessment(assessment) } }] }] });
    records.set('courses/course/codingAssessments/chapter', assessment);
    records.set('enrollments/student_course', { userId: 'student' });
    process.env.ONECOMPILER_API_KEY = 'test-key';
    global.fetch = async (_url, options) => {
        const body = JSON.parse(options.body);
        return { ok: true, json: async () => body.stdin.map(stdin => ({ status: 'success', stdout: body.files[0].content === 'correct' ? stdin : 'wrong', stderr: null, exception: null })) };
    };
});
afterEach(() => {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.ONECOMPILER_API_KEY;
    else process.env.ONECOMPILER_API_KEY = originalKey;
});

test('run examples never records a submission or grade', async () => {
    const res = response();
    await controller.runExamples(request({ sourceCode: 'correct' }), res);
    assert.equal(res.body.testCount, 1);
    assert.equal(res.body.mode, 'practice');
    assert.equal(records.has(submissionPath), false);
    assert.equal(records.has(gradePath), false);
});

test('submit grades all server tests and ignores client scores and tests', async () => {
    const res = response();
    await controller.submit(request({ sourceCode: 'wrong', score: 20, passed: true, testCases: [] }), res);
    assert.equal(res.body.passed, false);
    assert.equal(res.body.score, 0);
    assert.equal(res.body.testCount, 2);
    assert.equal(records.get(gradePath).score, 0);
    assert(!JSON.stringify(res.body.results).includes('private"'));
});

test('failed attempts can be retried; a pass earns full points and cannot be overwritten', async () => {
    await controller.submit(request({ sourceCode: 'wrong' }), response());
    const pass = response();
    await controller.submit(request({ sourceCode: 'correct' }), pass);
    assert.equal(pass.body.passed, true);
    assert.equal(records.get(gradePath).score, 20);
    await controller.submit(request({ sourceCode: 'wrong' }), response());
    assert.equal(records.get(submissionPath).sourceCode, 'correct');
    assert.equal(records.get(gradePath).score, 20);
});

test('unenrolled learners and learners accessing drafts cannot execute', async () => {
    records.delete('enrollments/student_course');
    let res = response();
    await controller.submit(request({ sourceCode: 'correct' }), res);
    assert.equal(res.statusCode, 403);
    records.set('enrollments/student_course', {});
    records.get('courses/course').status = 'draft';
    res = response();
    await controller.runExamples(request({ sourceCode: 'correct' }), res);
    assert.equal(res.statusCode, 403);
});

test('provider failures do not replace previous grades', async () => {
    await controller.submit(request({ sourceCode: 'wrong' }), response());
    global.fetch = async () => { throw new Error('offline'); };
    const res = response();
    await controller.submit(request({ sourceCode: 'correct' }), res);
    assert.equal(res.statusCode, 503);
    assert.equal(records.get(gradePath).score, 0);
});

test('quotas block excessive execution requests before running code', async () => {
    records.set('codingExecutionQuotas/student', { minuteStart: Date.now(), minuteCount: 5, dayStart: Date.now(), dayCount: 5 });
    global.fetch = () => assert.fail('provider must not be called');
    const res = response();
    await controller.runExamples(request({ sourceCode: 'correct' }), res);
    assert.equal(res.statusCode, 429);
});

test('editing an assessment while code runs invalidates the pending grade', async () => {
    const provider = global.fetch;
    global.fetch = async (...args) => {
        records.get('courses/course').modules[0].chapters[0].content.codingAssessment.revision = 'changed';
        return provider(...args);
    };
    const res = response();
    await controller.submit(request({ sourceCode: 'correct' }), res);
    assert.equal(res.statusCode, 409);
    assert.equal(records.has(gradePath), false);
});

test('old passes do not appear as accepted after an assessment revision', async () => {
    records.set(submissionPath, { passed: true, revision: 'old', sourceCode: 'correct' });
    const res = response();
    await controller.getSubmission(request({}), res);
    assert.equal(res.body.submission, null);
});
