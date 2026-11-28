const router = require('express').Router();
const verifyToken = require('../middleware/authMiddleware');
const controller = require('../controllers/courseAssistantController');
router.use(verifyToken);
router.get('/:courseId/context', controller.getContext);
router.post('/:courseId/chat', controller.chat);
module.exports = router;
