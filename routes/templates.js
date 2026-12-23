import express from 'express';
import { authenticateToken } from '../utils/middlewares/auth.js';
import {
  getTemplates, createTemplate, editTemplate, deleteTemplate,
  addDefaultTemplates, renderTemplateForCustomer,
} from '../templates/templatesController.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/', getTemplates);
router.post('/', createTemplate);
router.post('/defaults', addDefaultTemplates);
router.get('/:id/render', renderTemplateForCustomer);
router.put('/:id', editTemplate);
router.delete('/:id', deleteTemplate);

export default router;