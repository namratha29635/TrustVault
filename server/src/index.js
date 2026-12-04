import { getEnv } from './config/env.js';
import { connectDatabase } from './config/db.js';
import { createApp } from './app.js';

async function start() {
  const env = getEnv();
  await connectDatabase(env.mongodbUri);
  const app = createApp();

  app.listen(env.port, () => {
    console.log(`TrustVault server listening on port ${env.port} (${env.nodeEnv})`);
  });
}

start().catch((err) => {
  console.error('Failed to start TrustVault server:', err);
  process.exit(1);
});
