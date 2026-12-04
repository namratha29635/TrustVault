import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from workspace root or server folder if present
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export function getEnv() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const port = Number.parseInt(process.env.PORT || '5000', 10);
  const mongodbUri = process.env.MONGODB_URI || '';
  const sessionSecret = process.env.SESSION_SECRET || '';
  const maxFileSizeMb = Number.parseInt(process.env.MAX_FILE_SIZE_MB || '10', 10);

  if (nodeEnv !== 'test') {
    if (!mongodbUri) {
      throw new Error('MONGODB_URI environment variable is required.');
    }
    if (!sessionSecret || (nodeEnv === 'production' && sessionSecret.length < 32)) {
      throw new Error(
        'SESSION_SECRET is required (and must be at least 32 characters in production).'
      );
    }
  }

  return {
    nodeEnv,
    isProd: nodeEnv === 'production',
    isTest: nodeEnv === 'test',
    port: Number.isNaN(port) ? 5000 : port,
    mongodbUri,
    sessionSecret: sessionSecret || 'test-only-session-secret-not-for-prod',
    maxFileSizeBytes: (Number.isNaN(maxFileSizeMb) ? 10 : maxFileSizeMb) * 1024 * 1024,
    adminSignupCode: process.env.ADMIN_SIGNUP_CODE || '',
  };
}
