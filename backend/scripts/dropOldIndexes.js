// One-off migration: replace the old full-unique `phone_1` / `email_1` indexes on
// `users` with the partial unique indexes (deletedAt: null) declared in userModel.js.
//
// Run from backend/:   node scripts/dropOldIndexes.js
// Safe to re-run: an index is only dropped if it is NOT already partial.
import "../config/env.js";
import mongoose from "mongoose";
import User from "../model/userModel.js";

const INDEX_NAMES = ["phone_1", "email_1"];

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Connected to database: ${mongoose.connection.name}`);

  try {
    const existing = await User.collection.indexes();

    for (const name of INDEX_NAMES) {
      const index = existing.find((i) => i.name === name);
      if (!index) {
        console.log(`[skip] ${name}: does not exist`);
      } else if (index.partialFilterExpression) {
        console.log(`[skip] ${name}: already partial, leaving it alone`);
      } else {
        await User.collection.dropIndex(name);
        console.log(`[drop] ${name}: dropped old full unique index`);
      }
    }

    // Recreate indexes from the schema (adds the partial ones that are missing).
    await User.syncIndexes();
    const finalIndexes = await User.collection.indexes();
    for (const name of INDEX_NAMES) {
      const index = finalIndexes.find((i) => i.name === name);
      console.log(
        `[done] ${name}: ${
          index?.partialFilterExpression
            ? `partial ${JSON.stringify(index.partialFilterExpression)}`
            : "MISSING or not partial - check userModel.js"
        }`,
      );
    }
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error) => {
  console.error(`Failed: ${error.message}`);
  process.exit(1);
});
