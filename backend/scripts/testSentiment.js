// Quick check that DeepInfra answers: sends a few sample reviews to the model
// and prints what came back. No database is used and nothing is saved.
// Run from backend/:  node scripts/testSentiment.js
import "../config/env.js";
import { sentimentSettings } from "../config/sentiment.js";
import {
  classifyComment,
  combineWithRating,
  redactForModel,
} from "../services/sentiment/sentimentService.js";

const samples = [
  [5, "Bohat acha kaam kiya, haircut ekdum perfect. Zaroor dobara aunga."],
  [5, "Excellent service, very professional barber and clean salon."],
  [4, "Theek tha, wait thora zyada tha lekin kaam acha tha."],
  [3, "Normal service, kuch khaas nahi."],
  [2, "Barber ne time par shuru nahi kiya aur kaam bhi jaldi mein kiya."],
  [1, "Bohat bura experience. Paisay zaya, barber ka behavior ghatiya tha."],
  [1, "Worst haircut ever, never coming back!"],
  [4, "Great work. Call me on 0300-1234567 for the offer."],
  [1, "Mazedar service thi, bilkul mazay nahi aaye."],
];

const settings = sentimentSettings();
if (!settings.apiKey) {
  console.error("DEEPINFRA_API_KEY is empty. Put it in the repo-root .env and run again.");
  process.exit(1);
}

console.log(`Model: ${settings.model}\n`);
let failed = 0;
for (const [rating, comment] of samples) {
  const started = Date.now();
  try {
    const sent = redactForModel(comment);
    const answer = await classifyComment(sent, rating, settings);
    const final = combineWithRating({ ...answer, rating });
    console.log(
      `${rating} star | model: ${answer.sentiment.padEnd(8)} conf ${answer.confidence ?? "-"} | final: ${final.sentiment.padEnd(8)} (${final.source}) | ${Date.now() - started} ms\n  sent: ${sent}`,
    );
  } catch (error) {
    failed += 1;
    console.log(`${rating} star | FAILED: ${error.message}\n  text: ${comment}`);
  }
}
console.log(failed ? `\n${failed} of ${samples.length} calls failed.` : "\nAll calls answered.");
process.exit(failed ? 1 : 0);
