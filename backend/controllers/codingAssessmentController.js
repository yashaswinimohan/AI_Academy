const admin = require('firebase-admin');
const db = admin.firestore();
const { AssessmentError, evaluateCode, scoreResults } = require('../services/codingAssessment');

async function loadContext(req) {
    const { courseId, chapterId } = req.params;
    if (![courseId, chapterId].every(id => /^[a-zA-Z0-9_-]{1,100}$/.test(id)))
        throw new AssessmentError('Invalid course or chapter.');
    const courseRef = db.collection('courses').doc(courseId);
    const courseDoc = await courseRef.get();
    if (!courseDoc.exists) throw new AssessmentError('Course not found.', 404);
    const course = courseDoc.data();
    const instructor = req.user.role === 'admin' || course.instructorId === req.user.uid;
    const enrollment = await db.collection('enrollments').doc(`${req.user.uid}_${courseId}`).get();
    if (!instructor && (course.status !== 'published' || !enrollment.exists))
        throw new AssessmentError('Enroll in this published course before attempting the assessment.', 403);
    const chapter = (course.modules || []).flatMap(module => module.chapters || []).find(item => item.id === chapterId);
    if (!chapter?.content?.codingAssessment) throw new AssessmentError('Coding assessment not found.', 404);
    const definition = await courseRef.collection('codingAssessments').doc(chapterId).get();
    if (!definition.exists) throw new AssessmentError('Coding tests are not configured.', 503);
    const submissionRef = courseRef.collection('codingAssessments').doc(chapterId).collection('submissions').doc(req.user.uid);
    return { course, assessment: definition.data(), submissionRef };
}

async function useQuota(userId) {
    const ref = db.collection('codingExecutionQuotas').doc(userId);
    const now = Date.now();
    await db.runTransaction(async tx => {
        const doc = await tx.get(ref);
        const old = doc.data() || {};
        const minuteStart = old.minuteStart && now - old.minuteStart < 60000 ? old.minuteStart : now;
        const dayStart = old.dayStart && now - old.dayStart < 86400000 ? old.dayStart : now;
        const minuteCount = minuteStart === old.minuteStart ? old.minuteCount : 0;
        const dayCount = dayStart === old.dayStart ? old.dayCount : 0;
        if (minuteCount >= 5 || dayCount >= 50) throw new AssessmentError('Code execution limit reached. Try later (5 runs per minute, 50 per day).', 429);
        tx.set(ref, { minuteStart, dayStart, minuteCount: minuteCount + 1, dayCount: dayCount + 1 });
    });
}

exports.getSubmission = async (req, res) => {
    try {
        const { assessment, submissionRef } = await loadContext(req);
        const doc = await submissionRef.get();
        res.set('Cache-Control', 'private, no-store').json({ configured: Boolean(process.env.ONECOMPILER_API_KEY),
            submission: doc.exists && doc.data().revision === assessment.revision ? doc.data() : null });
    } catch (error) { res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to load coding assessment.' }); }
};

async function execute(req, res, submit) {
    try {
        const { assessment, submissionRef } = await loadContext(req);
        const sourceCode = req.body.sourceCode;
        if (typeof sourceCode !== 'string' || !sourceCode.trim() || sourceCode.length > 20000)
            throw new AssessmentError('Submit Python code between 1 and 20,000 characters.');
        if (submit) {
            const previous = await submissionRef.get();
            if (previous.exists && previous.data().revision === assessment.revision && previous.data().passed)
                return res.json(previous.data());
        }
        if (!process.env.ONECOMPILER_API_KEY) throw new AssessmentError('Code execution is not configured. Ask the administrator to set ONECOMPILER_API_KEY on the backend.', 503);
        await useQuota(req.user.uid);
        const tests = submit ? assessment.testCases : assessment.testCases.filter(test => !test.hidden);
        const results = await evaluateCode(sourceCode, tests);
        const result = { ...scoreResults(results, assessment), mode: submit ? 'submission' : 'practice', revision: assessment.revision };
        if (!submit) return res.json(result);
        const { courseId, chapterId } = req.params;
        const assignmentId = `coding_${courseId}_${chapterId}`;
        const record = { ...result, sourceCode, userId: req.user.uid, courseId, chapterId,
            graded: true, submittedAt: admin.firestore.FieldValue.serverTimestamp() };
        // Do not let a slower failed request overwrite a successful submission.
        const saved = await db.runTransaction(async tx => {
            const previous = await tx.get(submissionRef);
            const currentCourse = await tx.get(db.collection('courses').doc(courseId));
            const currentChapter = (currentCourse.data()?.modules || []).flatMap(module => module.chapters || []).find(item => item.id === chapterId);
            if (currentChapter?.content?.codingAssessment?.revision !== assessment.revision)
                throw new AssessmentError('The instructor updated this assessment. Reload the lesson before submitting.', 409);
            if (previous.exists && previous.data().revision === assessment.revision && previous.data().passed)
                return previous.data();
            tx.set(submissionRef, record);
            tx.set(db.collection('grades').doc(`${req.user.uid}_${assignmentId}`), {
                assignmentId, userId: req.user.uid, score: result.score, type: 'coding',
                feedback: `${result.passedCount}/${result.testCount} coding tests passed`,
                gradedAt: admin.firestore.FieldValue.serverTimestamp()
            });
            return record;
        });
        res.json(saved);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to evaluate this assessment. No new grade was saved.' });
    }
}

exports.runExamples = (req, res) => execute(req, res, false);
exports.submit = (req, res) => execute(req, res, true);
