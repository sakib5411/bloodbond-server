import { MongoClient, type Db } from "mongodb";
import { env } from "./env.js";

let client: MongoClient | null = null;
let database: Db | null = null;

/** Opens one shared MongoClient for the whole process. */
export async function connectToDatabase(): Promise<Db> {
  if (database) return database;
  if (!env.mongoUri) {
    throw new Error(
      "MONGODB_URI is not configured. Copy .env.example to .env and add your Atlas connection string."
    );
  }

  client = new MongoClient(env.mongoUri, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10_000,
  });
  await client.connect();
  database = client.db(env.dbName);
  console.log(`✅ Connected to MongoDB database "${env.dbName}"`);
  return database;
}

export function getDb(): Db {
  if (!database) {
    throw new Error("Database is not ready. connectToDatabase() must run first.");
  }
  return database;
}

export async function closeDatabase(): Promise<void> {
  await client?.close();
  client = null;
  database = null;
}
