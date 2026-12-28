import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);
});

// The real .env (loaded when the app modules are imported) may switch the M7
// features on or hold a real API key. Tests start from "everything off" and set
// what they need themselves, so they never call n8n or DeepInfra by accident.
beforeEach(() => {
  for (const key of Object.keys(process.env)) {
    if (/^(M7_|N8N_|DEEPINFRA_)/.test(key)) delete process.env[key];
  }
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});