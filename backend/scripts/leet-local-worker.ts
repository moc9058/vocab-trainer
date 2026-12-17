import { scriptedModel } from "./fixtures/leet-model.js";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("LEET local worker requires FIRESTORE_EMULATOR_HOST");
process.env.FIRESTORE_PROJECT ||= "vocab-trainer-490014";
const { reconcile } = await import("../src/leet/store.js");
const { reconcileMocks } = await import("../src/leet/mock-store.js");
console.log("LEET worker connected to emulator with scripted models.");
while (true) {
  await reconcile(scriptedModel);
  await reconcileMocks(scriptedModel);
  await new Promise(resolve => setTimeout(resolve, 1000));
}
