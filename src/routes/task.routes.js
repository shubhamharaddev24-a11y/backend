const express = require('express');
const taskController = require('../controllers/task.controller');
const { protect, restrictTo } = require('../middlewares/auth.middleware');
const { uploadMultiple } = require('../services/upload.service');
const { uploadLimiter } = require('../middlewares/rateLimit.middleware');

const router = express.Router();

const handleMultiUpload = (req, res, next) => {
  uploadMultiple('attachments', 10)(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Attachment upload failed'
      });
    }
    next();
  });
};

// All task routes are protected for admin
router.use(protect);
router.use(restrictTo('admin'));

router.post('/', uploadLimiter, handleMultiUpload, taskController.createTask);
router.get('/', taskController.getAllTasks);
router.get('/:id', taskController.getTaskById);
router.put('/:id', uploadLimiter, handleMultiUpload, taskController.updateTask);
router.delete('/:id', taskController.deleteTask);

module.exports = router;
