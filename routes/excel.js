import express from 'express';
import { authenticateToken } from '../utils/middlewares/auth.js';
import importCustomers, { handleUpload } from '../excel/importCustomers.js';
import exportCustomers from '../excel/exportCustomers.js';

const router = express.Router();

router.use(authenticateToken);

router.post('/import', handleUpload, importCustomers);
router.get('/export', exportCustomers);

export default router;