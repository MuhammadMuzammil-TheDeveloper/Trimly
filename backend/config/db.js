import mongoose from "mongoose";
import { setServers } from "node:dns";
import Status from "../model/statusModel.js";
import dotenv from "dotenv";

setServers(["8.8.8.8", "1.1.1.1"]);

dotenv.config({ path: "../../.env" });

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI);
    console.log(`✅ MongoDB Atlas Connected: ${conn.connection.host}`);
  } catch (error) {
    console.error(`❌ MongoDB Connection Error: ${error.message}`);
    process.exit(1);
  }
};

export default connectDB;