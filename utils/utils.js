import 'dotenv/config';
import jwt from 'jsonwebtoken';

const SECRET_KEY = process.env.SECRET_KEY;
if (!SECRET_KEY) {
  throw new Error('SECRET_KEY is missing in .env');
}

const TOKEN_EXPIRY = process.env.TOKEN_EXPIRY || '12h';

// Function to generate a JWT token
export function generateToken(userId) {
  return jwt.sign({ id: userId }, SECRET_KEY, { expiresIn: TOKEN_EXPIRY });
}

// Function to verify a JWT token
export function verifyToken(token) {
  return jwt.verify(token, SECRET_KEY);
}