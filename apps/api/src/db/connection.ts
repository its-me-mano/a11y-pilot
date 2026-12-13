import mongoose from 'mongoose';

let pendingConnection: Promise<typeof mongoose> | null = null;

export async function connectToDatabase(mongoUri: string): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (!pendingConnection) {
    pendingConnection = mongoose
      .connect(mongoUri, {
        serverSelectionTimeoutMS: 5_000,
      })
      .finally(() => {
        pendingConnection = null;
      });
  }

  return pendingConnection;
}

export async function disconnectFromDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
