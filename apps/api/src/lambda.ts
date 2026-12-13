import serverless from 'serverless-http';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { connectToDatabase } from './db/connection.js';

const config = loadConfig();
const app = createApp({ config });
const serverlessHandler = serverless(app);

export const handler = async (
  event: unknown,
  context: { callbackWaitsForEmptyEventLoop?: boolean },
) => {
  context.callbackWaitsForEmptyEventLoop = false;
  await connectToDatabase(config.MONGODB_URI);
  return serverlessHandler(
    event as Parameters<typeof serverlessHandler>[0],
    context as Parameters<typeof serverlessHandler>[1],
  );
};
