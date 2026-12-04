import mongoose from "mongoose";
import { setServers } from "node:dns";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

import Branch from "../model/branchModel.js";
import Review from "../model/reviewModel.js";

setServers(["8.8.8.8", "1.1.1.1"]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({
  path: path.resolve(__dirname, "../../.env"),
});

const recalculateBranchRatings = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from .env");
    }

    await mongoose.connect(process.env.MONGO_URI);

    console.log("MongoDB Connected");

    const branchRatings = await Review.aggregate([
      {
        $match: {
          deletedAt: null,
        },
      },
      {
        $group: {
          _id: "$branchId",
          avgRating: { $avg: "$rating" },
          ratingCount: { $sum: 1 },
        },
      },
    ]);

    await Branch.updateMany(
      { deletedAt: null },
      {
        $set: {
          avgRating: 0,
          ratingCount: 0,
        },
      },
    );

    if (branchRatings.length > 0) {
      const operations = branchRatings.map((item) => ({
        updateOne: {
          filter: {
            _id: item._id,
            deletedAt: null,
          },
          update: {
            $set: {
              avgRating: Number(item.avgRating.toFixed(1)),
              ratingCount: item.ratingCount,
            },
          },
        },
      }));

      await Branch.bulkWrite(operations);
    }

    console.log("================================");
    console.log("Branch rating synchronization completed");
    console.log(`Branches with reviews: ${branchRatings.length}`);
    console.log("================================");

    branchRatings.forEach((branch) => {
      console.log({
        branchId: branch._id.toString(),
        avgRating: Number(branch.avgRating.toFixed(1)),
        ratingCount: branch.ratingCount,
      });
    });
  } catch (error) {
    console.error("Rating synchronization failed:", error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

recalculateBranchRatings();