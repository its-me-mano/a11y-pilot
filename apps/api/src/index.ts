import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { connectToDatabase, disconnectFromDatabase } from './db/connection.js';

async function start(): Promise<void> {
  const config = loadConfig();
  await connectToDatabase(config.MONGODB_URI);

  const app = createApp({ config });
  const server = app.listen(config.PORT, () => {
    console.log(`A11y Pilot API listening on http://127.0.0.1:${config.PORT}`);
  });

  const shutdown = async (): Promise<void> => {
    server.close(async () => {
      await disconnectFromDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

start().catch((err) => {
  console.error('Failed to start A11y Pilot API:', err instanceof Error ? err.message : err);
  process.exit(1);
});
