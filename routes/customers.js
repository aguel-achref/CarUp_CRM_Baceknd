import express from 'express';
import { authenticateToken } from '../utils/middlewares/auth.js';
import createCustomer from '../customers/createCustomer.js';
import getCustomers from '../customers/getCustomers.js';
import getOneCustomer from '../customers/getOneCustomer.js';
import editCustomer from '../customers/editCustomer.js';
import deleteCustomer from '../customers/deleteCustomer.js';
import addContactLog from '../customers/addContactLog.js';

const router = express.Router();

router.use(authenticateToken);

router.post('/', createCustomer);
router.get('/', getCustomers);
router.get('/:id', getOneCustomer);
router.put('/:id', editCustomer);
router.delete('/:id', deleteCustomer);
router.post('/:id/log', addContactLog);

export default router;