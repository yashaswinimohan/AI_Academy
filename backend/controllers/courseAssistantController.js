const admin = require('firebase-admin');
const { gzipSync, gunzipSync } = require('node:zlib');
const { buildManifest, buildIndex, retrieve } = require('../services/courseRetrieval');
const { AssistantError, generateAnswer } = require('../services/geminiAssistant');
const db = admin.firestore();
const inFlight = new Map();

async function loadCourse(req) {
    const { courseId } = req.params;
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(courseId)) throw new AssistantError('Invalid course.', 400);
    const doc = await db.collection('courses').doc(courseId).get();
    if (!doc.exists) throw new AssistantError('Course not found.', 404);
    const course = doc.data();
    if (req.user.role !== 'admin' && course.instructorId !== req.user.uid) {
        const enrollment = await db.collection('enrollments').doc(`${req.user.uid}_${courseId}`).get();
        if (course.status !== 'published' || !enrollment.exists)
            throw new AssistantError('Enroll in this course to use its AI assistant.', 403);
    }
    return course;
}

async function useQuota(userId) {
    const ref = db.collection('courseAssistantUsage').doc(userId);
    const now = Date.now();
    await db.runTransaction(async tx => {
        const old = (await tx.get(ref)).data() || {};
        const minuteStart = now - (old.minuteStart || 0) < 60000 ? old.minuteStart : now;
        const dayStart = now - (old.dayStart || 0) < 86400000 ? old.dayStart : now;
        const minuteCount = minuteStart === old.minuteStart ? old.minuteCount : 0;
        const dayCount = dayStart === old.dayStart ? old.dayCount : 0;
        if (minuteCount >= 10 || dayCount >= 100) throw new AssistantError('Assistant usage limit reached. Please try again later (10 requests per minute, 100 per day).', 429);
        tx.set(ref, { minuteStart, dayStart, minuteCount: minuteCount + 1, dayCount: dayCount + 1 });
    });
}

async function courseIndex(course, courseId) {
    const manifest = buildManifest(course, courseId);
    const ref = db.collection('courseAssistantIndexes').doc(courseId);
    const cached = (await ref.get()).data();
    if (cached?.revision === manifest.revision && Date.now() - cached.cachedAt < 6 * 60 * 60 * 1000) {
        try { return JSON.parse(gunzipSync(cached.payload, { maxOutputLength: 3000000 }).toString('utf8')); }
        catch { /* Rebuild an old or invalid cache record. */ }
    }
    const key = `${courseId}:${manifest.revision}`;
    if (!inFlight.has(key)) inFlight.set(key, (async () => {
        const index = await buildIndex(manifest);
        const payload = gzipSync(Buffer.from(JSON.stringify(index)));
        if (payload.length > 800000) throw new AssistantError('These course materials exceed the assistant index limit. Ask the instructor to shorten very large resources.');
        await ref.set({ revision: index.revision, cachedAt: index.cachedAt, payload });
        return index;
    })().finally(() => inFlight.delete(key)));
    return inFlight.get(key);
}

function handleError(res, error) {
    return res.status(error.status || 503).json({ message: error.status ? error.message : 'The course assistant could not prepare these materials. Please try again.' });
}

exports.getContext = async (req, res) => {
    try {
        const course = await loadCourse(req);
        await useQuota(req.user.uid);
        const index = await courseIndex(course, req.params.courseId);
        res.set('Cache-Control', 'private, no-store').json({ title: course.title,
            configured: Boolean(process.env.GEMINI_API_KEY), revision: index.revision,
            sourceCount: index.sources.length, notices: index.notices });
    } catch (error) { handleError(res, error); }
};

exports.chat = async (req, res) => {
    try {
        const { message, mode = 'question', history = [] } = req.body;
        if (!['question', 'summary'].includes(mode) || typeof message !== 'string' || !message.trim() || message.length > 2000 ||
            !Array.isArray(history) || history.length > 6 || history.some(item => !item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string' || item.content.length > 2000))
            throw new AssistantError('Send a question up to 2,000 characters and a short conversation history.', 400);
        const course = await loadCourse(req);
        if (!process.env.GEMINI_API_KEY) throw new AssistantError('The course assistant is not configured yet. Ask the administrator to add GEMINI_API_KEY.');
        await useQuota(req.user.uid);
        const index = await courseIndex(course, req.params.courseId);
        const query = [message, ...history.filter(item => item.role === 'user').slice(-2).map(item => item.content.slice(0, 500))].join(' ');
        const context = retrieve(index, query, mode);
        const answer = await generateAnswer({ message, mode, history, context });
        res.set('Cache-Control', 'private, no-store').json({ ...answer, revision: index.revision, notices: index.notices });
    } catch (error) { handleError(res, error); }
};
