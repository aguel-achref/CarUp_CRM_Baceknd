import express from 'express';
import { authenticateToken } from '../utils/middlewares/auth.js';
import {
  createFollowUp, getFollowUps, editFollowUp,
  completeFollowUp, deleteFollowUp, getFollowUpMessage,
} from '../followups/followupsController.js';

const router = express.Router();

router.use(authenticateToken);

router.post('/', createFollowUp);
router.get('/', getFollowUps);
router.put('/:id', editFollowUp);
router.post('/:id/complete', completeFollowUp);
router.get('/:id/message', getFollowUpMessage);
router.delete('/:id', deleteFollowUp);

export default router;