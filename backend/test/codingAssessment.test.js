const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeAssessment, prepareModules, evaluateCode, scoreResults } = require('../services/codingAssessment');

const definition = () => ({ language: 'python', instructions: 'Print the input.', starterCode: 'print(input())', totalScore: 100,
    passingScore: 1, testCases: [
        { stdin: 'sample', expectedOutput: 'sample', hidden: false },
        { stdin: 'secret', expectedOutput: 'secret', hidden: true }
    ] });
const response = outputs => async () => ({ ok: true, json: async () => outputs });
const output = stdout => ({ status: 'success', stdout, stderr: null, exception: null });

test('private input, expected output, and extra solution fields do not enter public modules', () => {
    const assessment = { ...definition(), referenceSolution: 'never public' };
    const prepared = prepareModules([{ id: 'module', chapters: [{ id: 'chapter', content: { codingAssessment: assessment } }] }]);
    assert.equal(prepared.privateAssessments[0].definition.testCases.length, 2);
    const json = JSON.stringify(prepared.modules);
    assert(!json.includes('secret'));
    assert(!json.includes('never public'));
    assert.equal(prepared.modules[0].chapters[0].content.codingAssessment.testCount, 2);
});

test('passing thresholds supplied by clients cannot allow partial credit', () => {
    const assessment = normalizeAssessment(definition());
    assert.equal(assessment.passingScore, 100);
    const result = scoreResults([{ passed: true }, { passed: false }], assessment);
    assert.equal(result.score, 0);
    assert.equal(result.passed, false);
    assert.equal(scoreResults([{ passed: true }, { passed: true }], assessment).score, 100);
});

test('changing tests invalidates previous assessment revisions', () => {
    const old = normalizeAssessment(definition());
    const next = definition();
    next.testCases[1].expectedOutput = 'different';
    assert.notEqual(normalizeAssessment(next).revision, old.revision);
    assert.equal(normalizeAssessment(definition()).revision, old.revision);
});

test('reject unsupported languages, no examples, too many tests, and invalid points', () => {
    assert.throws(() => normalizeAssessment({ ...definition(), language: 'bash' }));
    assert.throws(() => normalizeAssessment({ ...definition(), testCases: [{ stdin: '', expectedOutput: '', hidden: true }] }));
    assert.throws(() => normalizeAssessment({ ...definition(), testCases: Array(11).fill(definition().testCases[0]) }));
    assert.throws(() => normalizeAssessment({ ...definition(), totalScore: 0 }));
});

test('reject duplicate and unsafe chapter IDs', () => {
    assert.throws(() => prepareModules([{ chapters: [{ id: 'same' }, { id: 'same' }] }]));
    assert.throws(() => prepareModules([{ chapters: [{ id: '../private' }] }]));
});

test('runner uses server-defined tests and a backend API key', async () => {
    const assessment = normalizeAssessment(definition());
    let request;
    const fetchImpl = async (url, options) => { request = { url, ...options }; return { ok: true, json: async () => [output('sample\r\n'), output('secret\n')] }; };
    const results = await evaluateCode('print(input())', assessment.testCases, { apiKey: 'test-key', fetchImpl });
    assert.equal(request.url, 'https://api.onecompiler.com/v1/run');
    assert.equal(request.headers['X-API-Key'], 'test-key');
    assert.deepEqual(JSON.parse(request.body).stdin, ['sample', 'secret']);
    assert(results.every(item => item.passed));
    assert.deepEqual(results[1], { id: 'test-2', hidden: true, passed: true });
});

test('private runtime errors never reveal test inputs or traceback data', async () => {
    const assessment = normalizeAssessment(definition());
    const results = await evaluateCode('bad code', assessment.testCases, { apiKey: 'key', fetchImpl: response([
        { ...output(''), stderr: 'SyntaxError' }, { ...output('secret'), stderr: 'traceback contains secret' }
    ]) });
    assert.equal(results[0].error, 'SyntaxError');
    assert.deepEqual(results[1], { id: 'test-2', hidden: true, passed: false });
});

test('leading spaces matter; trailing whitespace and CRLF do not', async () => {
    const tests = [{ id: 'a', stdin: '', expectedOutput: 'answer', hidden: false }];
    const run = stdout => evaluateCode('pass', tests, { apiKey: 'key', fetchImpl: response(output(stdout)) });
    assert.equal((await run('answer\r\n'))[0].passed, true);
    assert.equal((await run(' answer'))[0].passed, false);
});

test('empty output is supported', async () => {
    const results = await evaluateCode('pass', [{ id: 'a', stdin: '', expectedOutput: '', hidden: false }], { apiKey: 'key', fetchImpl: response(output(null)) });
    assert.equal(results[0].passed, true);
});

test('missing credentials and provider failures cannot produce a passing grade', async () => {
    const tests = normalizeAssessment(definition()).testCases;
    await assert.rejects(evaluateCode('pass', tests, { apiKey: '' }), error => error.status === 503);
    for (const fetchImpl of [response({ status: 'failed', error: 'quota' }), response([output('sample')]),
        response([{ ...output('sample'), error: 'timeout' }, output('secret')]),
        async () => { throw new Error('network'); }]) {
        await assert.rejects(evaluateCode('pass', tests, { apiKey: 'key', fetchImpl }), error => error.status === 503);
    }
});

test('oversized source is rejected before calling the execution provider', async () => {
    await assert.rejects(evaluateCode('x'.repeat(20001), [], { apiKey: 'key', fetchImpl: () => assert.fail('must not execute') }), error => error.status === 400);
});
