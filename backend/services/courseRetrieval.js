const { createHash } = require('node:crypto');
const cheerio = require('cheerio');
const { fetchWebText, validateWebUrl } = require('./safeWebText');

const plain = value => typeof value === 'string' ? cheerio.load(value, null, false).text().replace(/\s+/g, ' ').trim() : '';

function editorText(editor) {
    const items = value => (Array.isArray(value) ? value : []).flatMap(item => typeof item === 'string' ? [plain(item)] :
        item && typeof item === 'object' ? [plain(item.content || item.text), ...items(item.items)] : []);
    return (Array.isArray(editor?.blocks) ? editor.blocks : []).flatMap(block => {
        const data = block.data || {};
        if (['paragraph', 'header', 'quote'].includes(block.type)) return [plain(data.text)];
        if (['list', 'checklist'].includes(block.type)) return items(data.items);
        if (block.type === 'table') return (Array.isArray(data.content) ? data.content : []).map(row => Array.isArray(row) ? row.map(plain).join(' | ') : '');
        if (block.type === 'code') return typeof data.code === 'string' ? [data.code] : [];
        return [];
    }).filter(Boolean).join('\n\n');
}

function buildManifest(course, courseId) {
    const sources = [];
    const links = new Map();
    const addLink = (url, title) => {
        try {
            const valid = validateWebUrl(url).href;
            if (!links.has(valid)) links.set(valid, { url: valid, title: plain(title).slice(0, 200) || new URL(valid).hostname });
        } catch { /* Unsupported files, private hosts and malformed links are never fetched. */ }
    };
    const addText = (title, text, chapterId) => {
        if (!text.trim()) return;
        sources.push({ id: `source-${sources.length + 1}`, type: 'chapter', title: plain(title).slice(0, 200), text,
            url: `/dashboard/courses/${courseId}/learn${chapterId ? `?chapterId=${encodeURIComponent(chapterId)}` : ''}` });
    };
    addText(`${course.title} - Course overview`, [plain(course.description), plain(course.professorNotes)].filter(Boolean).join('\n\n'));
    for (const attachment of course.attachments || []) if (attachment.type === 'url') addLink(attachment.url, attachment.name);
    for (const module of course.modules || []) {
        for (const chapter of module.chapters || []) {
            const content = chapter.content || {};
            // Allowlist teaching text only. Never traverse quizzes, answer keys, coding tests or student submissions.
            addText(`${module.title}: ${chapter.title}`, [editorText(content.editorData), plain(content.professorNotes)].filter(Boolean).join('\n\n'), chapter.id);
            for (const resource of content.resources || []) if (resource.type === 'url') addLink(resource.url, resource.title);
            const listHtml = items => (Array.isArray(items) ? items : []).map(item => typeof item === 'string' ? item : item && typeof item === 'object' ? `${item.content || item.text || ''} ${listHtml(item.items)}` : '').join(' ');
            const html = (content.editorData?.blocks || []).map(block => {
                if (['paragraph', 'header', 'quote'].includes(block.type)) return block.data?.text || '';
                if (['list', 'checklist'].includes(block.type)) return listHtml(block.data?.items);
                if (block.type === 'table') return (block.data?.content || []).flat().filter(item => typeof item === 'string').join(' ');
                return '';
            }).join(' ');
            const $ = cheerio.load(html, null, false);
            $('a[href]').each((_i, anchor) => addLink($(anchor).attr('href'), $(anchor).text()));
        }
    }
    const manifest = { sources, links: [...links.values()] };
    return { ...manifest, revision: createHash('sha256').update(JSON.stringify(manifest)).digest('hex') };
}

function chunkText(text, size = 1100, overlap = 150) {
    const chunks = [];
    for (let start = 0; start < text.length; start += size - overlap) {
        const part = text.slice(start, start + size).trim();
        if (part) chunks.push(part);
        if (start + size >= text.length) break;
    }
    return chunks;
}

async function buildIndex(manifest, { fetchPage = fetchWebText } = {}) {
    const sources = [...manifest.sources];
    const notices = [];
    const links = manifest.links.slice(0, 12);
    if (manifest.links.length > links.length) notices.push('Only the first 12 linked webpages were included.');
    const results = new Array(links.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, links.length) }, async () => {
        while (next < links.length) {
            const index = next++;
            try { results[index] = { ...links[index], ...(await fetchPage(links[index].url)) }; }
            catch { notices.push(`Could not read linked webpage: ${links[index].title}.`); }
        }
    }));
    for (const page of results.filter(Boolean)) sources.push({ id: `source-${sources.length + 1}`, type: 'web', title: page.title, url: page.url, text: page.text });
    const totalLength = sources.reduce((sum, source) => sum + source.text.length, 0);
    const limit = totalLength > 350000 ? Math.floor(350000 / Math.max(1, sources.length)) : Infinity;
    if (limit !== Infinity) notices.push('Some long materials were shortened to fit the course index.');
    const chunks = sources.flatMap(source => chunkText(source.text.slice(0, limit)).map(text => ({ sourceId: source.id, text })));
    return { revision: manifest.revision, cachedAt: Date.now(), notices,
        sources: sources.map(({ text, ...source }) => source), chunks };
}

const stopwords = new Set('a an the this that these those is are was were be been of to in on for from with and or as it its can could would should how what why when where explain please me my about tell give'.split(' '));
const tokens = text => (text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) || []).filter(word => word.length > 1 && !stopwords.has(word));

function retrieve(index, question, mode = 'question', maxChars = 26000) {
    const selected = [];
    if (mode === 'summary') {
        const share = Math.max(1, Math.floor(maxChars / Math.max(index.sources.length, 1)));
        for (const source of index.sources) {
            const text = index.chunks.filter(chunk => chunk.sourceId === source.id).map(chunk => chunk.text).join('\n');
            if (!text) continue;
            // Cover every chapter/source, sampling across long materials rather than only their opening.
            const part = Math.floor(share / 3);
            const excerpt = text.length <= share ? text : [text.slice(0, part), text.slice(Math.max(0, Math.floor(text.length / 2) - part / 2), Math.floor(text.length / 2) + part / 2), text.slice(-part)].join('\n[excerpt]\n');
            selected.push({ ...source, text: excerpt });
        }
    } else {
        const query = [...new Set(tokens(question))].slice(0, 60);
        if (!query.length) return [];
        const documents = index.chunks.map(chunk => {
            const source = index.sources.find(item => item.id === chunk.sourceId);
            const words = tokens(`${source.title} ${source.title} ${chunk.text}`);
            const frequency = new Map();
            words.forEach(word => frequency.set(word, (frequency.get(word) || 0) + 1));
            return { ...chunk, source, frequency, length: words.length };
        });
        const avgLength = documents.reduce((sum, doc) => sum + doc.length, 0) / Math.max(1, documents.length) || 1;
        const ranked = documents.map(doc => ({ ...doc, score: query.reduce((score, word) => {
            const tf = doc.frequency.get(word) || 0;
            const count = documents.filter(item => item.frequency.has(word)).length;
            const idf = Math.log(1 + (documents.length - count + 0.5) / (count + 0.5));
            return score + idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * doc.length / avgLength));
        }, 0) })).filter(doc => doc.score > 0).sort((a, b) => b.score - a.score).slice(0, 12);
        for (const chunk of ranked) {
            const existing = selected.find(source => source.id === chunk.sourceId);
            if (existing) existing.text += '\n\n' + chunk.text;
            else selected.push({ ...chunk.source, text: chunk.text });
        }
    }
    return selected.map((source, i) => ({ ...source, number: i + 1 }));
}

module.exports = { plain, editorText, buildManifest, chunkText, buildIndex, retrieve };
