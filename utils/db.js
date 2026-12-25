import 'dotenv/config';
import mysql from 'mysql2/promise';

export const pool = mysql.createPool({
 ssl: process.env.DB_SSL === 'true'
  ? { minVersion: 'TLSv1.2', rejectUnauthorized: true }
  : undefined,
});