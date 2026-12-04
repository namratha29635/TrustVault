import mongoose from 'mongoose';

let gridFsBucket = null;

export async function connectDatabase(mongodbUri) {
  if (!mongodbUri) {
    throw new Error('Cannot connect to MongoDB without a URI.');
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(mongodbUri);

  const db = mongoose.connection.db;
  gridFsBucket = new mongoose.mongo.GridFSBucket(db, {
    bucketName: 'documents',
  });

  return mongoose.connection;
}

export function getGridFsBucket() {
  if (!gridFsBucket) {
    if (!mongoose.connection?.db) {
      throw new Error('Database is not connected; GridFS bucket unavailable.');
    }
    gridFsBucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
      bucketName: 'documents',
    });
  }
  return gridFsBucket;
}

export async function disconnectDatabase() {
  gridFsBucket = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
