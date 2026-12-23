import express from 'express';
import morgan from 'morgan';
import dotenv from 'dotenv';
import mysql from 'mysql2';
import cors from 'cors';
import userRoutes from './routes/authentication.js';
import customerRoutes from './routes/customers.js';
import excelRoutes from './routes/excel.js';
import templateRoutes from './routes/templates.js';
import followUpRoutes from './routes/followups.js';
import notificationRoutes from './routes/notifications.js';
import dashboardRoutes from './routes/dashboard.js';
import { startAlertScheduler } from './utils/alertScheduler.js';

dotenv.config();

const app = express();

app.use(cors());

// Middleware
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// API routes
app.use('/api/users', userRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/excel', excelRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/followups', followUpRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/dashboard', dashboardRoutes);

// Create MySQL connection (used by the authentication files)
export const db = mysql.createConnection({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// Connect to MySQL
db.connect((err) => {
  if (err) {
    console.error('Error connecting to MySQL:', err.message);
  } else {
    console.log('Connected to MySQL database');
  }
});

// Define the base route
app.get('/', (req, res) => {
  res.send('Welcome to the Node.js App with MySQL!');
});

// TEMPORARY: shows which app.js is really answering and which customer routes it has.
// Delete this block once everything works.
const startedAt = new Date().toISOString();
app.get('/api/ping', (req, res) => {
  res.json({
    file: import.meta.url,
    startedAt,
    customerRoutes: customerRoutes.stack
      .filter((layer) => layer.route)
      .map((layer) => `${Object.keys(layer.route.methods)[0].toUpperCase()} ${layer.route.path}`),
  });
});

// Catch-all route for undefined routes
app.use((req, res) => {
  console.log('[404 catch-all]', req.method, req.originalUrl);
  res.status(404).json({ error: 'Route not found', method: req.method, url: req.originalUrl });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});

// Set the port
const PORT = process.env.PORT || 3000;

// Start the server
app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
  startAlertScheduler();
});