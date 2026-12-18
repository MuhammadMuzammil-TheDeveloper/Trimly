import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "path";
import { fileURLToPath } from "url";
import { setServers } from "dns";
import Branch from "../model/branchModel.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// .env location: Trimly/.env
dotenv.config({
  path: path.resolve(__dirname, "../../.env"),
});

setServers(["8.8.8.8", "1.1.1.1"]);

const OWNER_IDS = [
  "6b161ceeea91e814fa889d88",
  "6b161e4805018ba34c3c1f39",
  "6b161e6105018ba34c3c1f3a",
  "6b161e7405018ba34c3c1f3b",
];

const DEFAULT_HOURS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
].map((dayOfWeek) => ({
  dayOfWeek,
  openTime: "10:00",
  closeTime: "21:00",
  isClosed: false,
}));

// Coordinates format: [longitude, latitude]
const SALONS = [
  {
    name: "TONI&GUY Flagship Branch",
    address: "C-14, Block 2, Clifton, Karachi, Sindh, Pakistan",
    area: "Clifton",
  },
  {
    name: "TONI&GUY Dolmen Mall Branch",
    address: "Shop F56, First Floor, Dolmen Mall, Block 4, Clifton, Karachi, Pakistan",
    area: "Clifton",
  },
  {
    name: "Sana Sarah's Salon & Studio - North Branch",
    address: "Shop #1, Plot B-75, Block L, North Nazimabad Food Street, Karachi, Pakistan",
    area: "North Nazimabad",
  },
  {
    name: "Sana Sarah's Salon & Studio - Johar Branch",
    address: "C-104, Block 15, Gulistan-e-Johar, Karachi, Pakistan",
    area: "Gulistan-e-Johar",
  },
  {
    name: "Najla's Beauty Salon & Spa - Tariq Road Branch",
    address: "Shop 3, Dilkusha and Gohar Residency, Plot 6, Tariq Road, PECHS Block 3, Karachi, Pakistan",
    area: "PECHS",
  },
  {
    name: "Trends By Rukhsar Virani",
    address: "FL-17 TH 17, KDA Market, Block 3, Gulshan-e-Iqbal, Karachi, Pakistan",
    area: "Gulshan-e-Iqbal",
  },
  {
    name: "Joie Salon & Spa",
    address: "Shop 1, Plot 39C, Street 13, Bukhari Commercial, DHA Phase 6, Karachi, Pakistan",
    area: "DHA",
  },
  {
    name: "Lavish Women Salon - DHA Branch",
    address: "Building 21C, Shop 1, Rahat Lane 3, Khayaban-e-Rahat, DHA Phase 6, Karachi, Pakistan",
    area: "DHA",
  },
  {
    name: "Lavish Women Salon - Johar Branch",
    address: "Bungalow A-5, Near Kamran Chowrangi, Block 4, Gulistan-e-Johar, Karachi, Pakistan",
    area: "Gulistan-e-Johar",
  },
  {
    name: "The Barber Salon by Younus",
    address: "Shop G-2A, Glamour IT Mall, New Road Service Lane, Block 1, Gulistan-e-Johar, Karachi, Pakistan",
    area: "Gulistan-e-Johar",
  },
];

const run = async () => {
  try {
    const mongoUri =
      process.env.MONGODB_URI ||
      process.env.MONGO_URI ||
      process.env.DATABASE_URL;

    if (!mongoUri) {
      throw new Error(
        "MongoDB URI not found. Check the variable name in Trimly/.env"
      );
    }

    if (SALONS.length === 0) {
      throw new Error("SALONS array is empty. Add salon records first.");
    }

    await mongoose.connect(mongoUri);

    console.log("MongoDB Connected:", mongoose.connection.name);

    let created = 0;
    let updated = 0;

    for (let i = 0; i < SALONS.length; i++) {
      const salon = SALONS[i];

      if (
        !salon.name ||
        !salon.address ||
        !salon.area ||
        !Array.isArray(salon.coordinates) ||
        salon.coordinates.length !== 2 ||
        !salon.coordinates.every(Number.isFinite) ||
        salon.coordinates[0] < -180 ||
        salon.coordinates[0] > 180 ||
        salon.coordinates[1] < -90 ||
        salon.coordinates[1] > 90
      ) {
        throw new Error(`Invalid salon data at index ${i}`);
      }

      const doc = {
        ownerId: new mongoose.Types.ObjectId(
          OWNER_IDS[i % OWNER_IDS.length]
        ),
        name: salon.name,
        address: salon.address,
        area: salon.area,
        city: "Karachi",
        openingHours: salon.openingHours ?? DEFAULT_HOURS,
        location: {
          type: "Point",
          coordinates: salon.coordinates,
        },
        isOpen: true,
        // Demo salons are live: they skip the application review.
        approvalStatus: "APPROVED",
      };

      const result = await Branch.updateOne(
        {
          name: salon.name,
          area: salon.area,
          deletedAt: null,
        },
        { $set: doc },
        {
          upsert: true,
          runValidators: true,
        }
      );

      if (result.upsertedCount) {
        created++;
      } else if (result.matchedCount) {
        updated++;
      }

      console.log(`Processed: ${salon.name}`);
    }

    console.log("\n========== SEEDING SUMMARY ==========");
    console.log(`Total: ${SALONS.length}`);
    console.log(`Created: ${created}`);
    console.log(`Updated: ${updated}`);
    console.log("=====================================");
  } catch (error) {
    console.error("Branch Seeder Failed:", error);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

run();