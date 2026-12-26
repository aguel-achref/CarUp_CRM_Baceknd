import 'dotenv/config'; // must stay first
import express from 'express';
import morgan from 'morgan';
import cors from 'cors';

import userRoutes from './routes/authentication.js';
import customerRoutes from './routes/customers.js';
import excelRoutes from './routes/excel.js';
import templateRoutes from './routes/templates.js';
import followUpRoutes from './routes/followups.js';
import notificationRoutes from './routes/notifications.js';
import dashboardRoutes from './routes/dashboard.js';
import { startAlertScheduler } from './utils/alertScheduler.js';

const app = express();

// Middleware
app.use(cors({ origin: process.env.FRONTEND_URL || '*' }));
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Base route
app.get('/', (req, res) => {
  res.send('Car Sales CRM API is running');
});

// API routes
app.use('/api/users', userRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/excel', excelRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/followups', followUpRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/dashboard', dashboardRoutes);

// Unknown routes
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
  console.log('DB target:', process.env.DB_HOST, process.env.DB_PORT, process.env.DB_SSL);
  startAlertScheduler();
});