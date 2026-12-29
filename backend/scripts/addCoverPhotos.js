// Gives each approved salon a cover photo from a local folder.
//
//   node scripts/addCoverPhotos.js            shows which file each salon needs (changes nothing)
//   node scripts/addCoverPhotos.js --apply    uploads the matching files and saves them
//
//   node scripts/addCoverPhotos.js --stock    salons without their own file get a stock picture from
//                                             cover-photos/stock/ (men-*.jpg or other-*.jpg), in turn
//
// Put the pictures in backend/cover-photos/, named as the first command prints them.
// Use only pictures you are allowed to use (your own, or sent by the salon).
// A salon that already has a cover photo is left alone.
import { setServers } from "node:dns";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";

import Branch from "../model/branchModel.js";
import { detectImageType, uploadImage, isMediaConfigured } from "../services/media/mediaStorage.js";

// Some networks cannot look up the database address; the other scripts do the same.
setServers(["8.8.8.8", "1.1.1.1"]);

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../../.env") });

const FOLDER = path.resolve(here, "../cover-photos");
const MAX_BYTES = 5 * 1024 * 1024;
const apply = process.argv.includes("--apply");
const useStock = process.argv.includes("--stock");
const MENS = /\b(men|men'?s|barba|barber'?s?|gentlemen'?s?)\b|gents/i;

const slug = (text) =>
  String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

async function main() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing in the root .env");
  if (apply && !isMediaConfigured()) throw new Error("Cloudinary keys are missing in the root .env");
  await mongoose.connect(process.env.MONGO_URI);

  const files = await fs.readdir(FOLDER).catch(() => []);
  const salons = await Branch.find({ approvalStatus: "APPROVED", deletedAt: null }).select("name area photos").sort({ name: 1 });
  const stock = useStock ? (await fs.readdir(path.join(FOLDER, "stock")).catch(() => [])).sort() : [];
  const pool = {
    men: stock.filter((name) => name.startsWith("men-")),
    other: stock.filter((name) => name.startsWith("other-")),
  };
  const turn = { men: 0, other: 0 };
  // Two salons with one name need the area in the file name too.
  const count = new Map();
  salons.forEach((salon) => count.set(slug(salon.name), (count.get(slug(salon.name)) || 0) + 1));

  const summary = { alreadyHaveCover: 0, waitingForPhoto: 0, ready: 0, uploaded: 0, failed: 0 };
  for (const salon of salons) {
    if (salon.photos?.some((photo) => photo.purpose === "COVER")) {
      summary.alreadyHaveCover++;
      continue;
    }
    const wanted = count.get(slug(salon.name)) > 1 ? `${slug(salon.name)}--${slug(salon.area)}` : slug(salon.name);
    let file = files.find((name) => path.parse(name).name.toLowerCase() === wanted);
    const group = MENS.test(salon.name) ? "men" : "other";
    if (!file && pool[group].length) file = path.join("stock", pool[group][turn[group]++ % pool[group].length]);
    if (!file) {
      summary.waitingForPhoto++;
      console.log(`NEEDS  ${wanted}.jpg   (${salon.name}, ${salon.area})`);
      continue;
    }
    summary.ready++;
    console.log(`FOUND  ${file}   (${salon.name}, ${salon.area})`);
    if (!apply) continue;

    try {
      const buffer = await fs.readFile(path.join(FOLDER, file));
      if (!detectImageType(buffer)) throw new Error("not a JPG, PNG or WebP picture");
      if (buffer.length > MAX_BYTES) throw new Error("larger than 5 MB");
      const saved = await uploadImage(buffer, { applicationId: String(salon._id), purpose: "COVER", isPrivate: false });
      // Only added if no cover appeared meanwhile; other fields are not touched.
      await Branch.updateOne(
        { _id: salon._id, "photos.purpose": { $ne: "COVER" } },
        { $push: { photos: { purpose: "COVER", isPrivate: false, ...saved } } },
      );
      summary.uploaded++;
    } catch (error) {
      summary.failed++;
      console.error(`FAILED ${file}: ${error.message}`);
    }
  }
  console.log(summary);
  if (!apply) console.log("Nothing was changed. Add --apply to upload.");
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
