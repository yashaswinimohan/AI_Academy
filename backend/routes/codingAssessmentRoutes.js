const router = require('express').Router();
const verifyToken = require('../middleware/authMiddleware');
const controller = require('../controllers/codingAssessmentController');

router.use(verifyToken);
router.get('/:courseId/:chapterId/submission', controller.getSubmission);
router.post('/:courseId/:chapterId/run', controller.runExamples);
router.post('/:courseId/:chapterId/submit', controller.submit);
module.exports = router;
