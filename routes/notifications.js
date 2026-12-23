import express from 'express';
import { authenticateToken } from '../utils/middlewares/auth.js';
import { getNotifications, markRead, markAllRead } from '../notifications/notificationsController.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/', getNotifications);
router.put('/read-all', markAllRead);
router.put('/:id/read', markRead);

export default router;