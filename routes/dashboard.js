import express from 'express';
import { authenticateToken } from '../utils/middlewares/auth.js';
import getDashboard from '../dashboard/getStats.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/', getDashboard);

export default router;