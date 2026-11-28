const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { buildManifest, buildIndex, retrieve } = require('../services/courseRetrieval');
const { validateWebUrl, isPublicAddress, htmlText, fetchWebText } = require('../services/safeWebText');
const { generateAnswer } = require('../services/geminiAssistant');

const course = { title: 'Python', description: 'Course introduction', modules: [{ title: 'Basics', chapters: [
    { id: 'one', title: 'Variables', content: { editorData: { blocks: [{ type: 'paragraph', data: { text: 'Variables store values.' } }, { type: 'list', data: { items: ['Read <a href="https://docs.python.org/3/tutorial/">Python tutorial</a>'] } }] }, professorNotes: 'Use descriptive variable names.', quiz: { answer: 'SECRET_QUIZ' }, codingAssessment: { testCases: [{ expectedOutput: 'SECRET_TEST' }] } } },
    { id: 'two', title: 'Percentages', content: { editorData: { blocks: [{ type: 'paragraph', data: { text: 'Completion percentage equals completed divided by total times 100.' } }] } } }
] }] };
test('retrieval indexes every teaching chapter and notes, excluding assessment answers', async () => {
    const manifest = buildManifest(course, 'course');
    assert.equal(manifest.sources.length, 3);
    assert(!JSON.stringify(manifest).includes('SECRET'));
    assert(JSON.stringify(manifest).includes('descriptive variable names'));
    assert.equal(manifest.links.length, 1);
    const index = await buildIndex(manifest, { fetchPage: async url => ({ url, text: 'Python tutorial explains assignment statements.' }) });
    const summary = retrieve(index, '', 'summary');
    assert.equal(summary.length, 4);
    assert.equal(retrieve(index, 'completion percentage')[0].title, 'Basics: Percentages');
    assert.deepEqual(retrieve(index, 'astronauts nebulae'), []);
    assert.notEqual(buildManifest({ ...course, description: 'Updated notes' }, 'course').revision, manifest.revision);
});
test('unreadable webpages are reported while chapter text remains usable', async () => {
    const index = await buildIndex(buildManifest(course, 'course'), { fetchPage: async () => { throw new Error('Unavailable'); } });
    assert.equal(index.sources.length, 3);
    assert.equal(index.notices.length, 1);
});
test('scraper rejects internal networks, credentials and unexpected protocols/ports', () => {
    for (const url of ['http://localhost', 'http://127.1', 'http://169.254.169.254', 'https://[::1]', 'https://[::ffff:127.0.0.1]', 'file:///etc/passwd', 'http://user:pass@example.com', 'http://example.com:3000', 'http://app.internal']) assert.throws(() => validateWebUrl(url));
    for (const ip of ['10.0.0.1', '192.168.0.1', '100.64.0.1', 'fc00::1', 'fe80::1']) assert.equal(isPublicAddress(ip), false);
    assert.equal(isPublicAddress('8.8.8.8'), true);
    assert.equal(htmlText('<nav>menu</nav><main><h1>Lesson</h1><p>Useful text</p><script>secret()</script></main>'), 'Lesson\nUseful text');
});
function mockRequest(handler) {
    return (url, options, callback) => {
        const req = new EventEmitter();
        req.end = () => queueMicrotask(() => {
            const res = new EventEmitter(); res.destroy = () => {};
            const result = handler(url, options);
            res.statusCode = result.status || 200; res.headers = result.headers || { 'content-type': 'text/plain' };
            callback(res);
            if (result.body) res.emit('data', Buffer.from(result.body));
            res.emit('end');
        });
        req.destroy = error => req.emit('error', error);
        return req;
    };
}
test('scraper checks all DNS answers before requesting and pins validated DNS', async () => {
    let requested = false;
    await assert.rejects(fetchWebText('https://example.com', { lookup: async () => [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }], requestImpl: () => { requested = true; } }));
    assert.equal(requested, false);
    const result = await fetchWebText('https://example.com', { lookup: async () => [{ address: '8.8.8.8', family: 4 }], requestImpl: mockRequest((_url, options) => {
        options.lookup('example.com', {}, (error, address) => { assert.equal(error, null); assert.equal(address, '8.8.8.8'); });
        return { body: 'Teaching content' };
    }) });
    assert.equal(result.text, 'Teaching content');
});
test('redirects cannot reach private addresses and oversized bodies are rejected', async () => {
    const lookup = async () => [{ address: '8.8.8.8', family: 4 }];
    await assert.rejects(fetchWebText('https://example.com', { lookup, requestImpl: mockRequest(() => ({ status: 302, headers: { location: 'http://169.254.169.254/latest' } })) }));
    await assert.rejects(fetchWebText('https://example.com', { lookup, requestImpl: mockRequest(() => ({ body: 'x'.repeat(500001) })) }));
});
const context = [{ number: 1, id: 'one', title: 'Variables', text: 'Variables store values.', url: '/chapter', type: 'chapter' }];
const provider = result => async () => ({ ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(result) }] } }] }) });
test('provider returns only known citations and never returns source excerpts', async () => {
    const result = await generateAnswer({ message: 'Variables?', context }, { apiKey: 'test', fetchImpl: provider({ answer: 'Variables store values [1]. Fake [99].', sourceIds: [1, 99] }) });
    assert.equal(result.sources.length, 1);
    assert(!result.answer.includes('[99]'));
    assert.equal(result.sources[0].text, undefined);
});
test('missing evidence avoids the API; quota and malformed responses cannot become answers', async () => {
    let called = false;
    const result = await generateAnswer({ context: [] }, { apiKey: 'test', fetchImpl: async () => { called = true; } });
    assert.equal(called, false); assert.deepEqual(result.sources, []);
    await assert.rejects(generateAnswer({ message: 'Hi', context }, { apiKey: 'test', fetchImpl: async () => ({ ok: false, status: 429 }) }), error => error.status === 429);
    await assert.rejects(generateAnswer({ message: 'Hi', context }, { apiKey: 'test', fetchImpl: provider({ answer: '', sourceIds: [1] }) }));
    assert.deepEqual((await generateAnswer({ message: 'Hi', context }, { apiKey: 'test', fetchImpl: provider({ answer: 'Invented', sourceIds: [99] }) })).sources, []);
});
