import assert from "node:assert/strict";
import { test } from "node:test";
import { addCost, costView, emptyCost, priceModels, receiptCost } from "./leet/cost.js";

test("LEET prices uncached input, cached input, and completion once at model rates", () => {
  const model = "gpt-6.3-astra";
  const rates = priceModels([model], null);
  const cost = receiptCost({ state: "reported", model, inputTokens: 1_000, cachedTokens: 200, outputTokens: 500 }, rates);
  assert.equal(cost, 26_480_000);
  const totals = addCost(emptyCost(), cost);
  assert.deepEqual(costView(totals, 1), { usd: 0.02648, complete: true });
  assert.deepEqual(costView(totals, 2), { usd: 0.02648, complete: false });
  assert.deepEqual(costView(emptyCost(), 1), { usd: null, complete: false });
  assert.deepEqual(costView(emptyCost(), 0), { usd: 0, complete: true });
});

test("LEET uses configured rates when available and distinguishes missing receipts or rates", () => {
  const rates = priceModels(["custom", "unknown", "gpt-6.2-sol"], { updatedAt: "", models: {
    custom: { input: 0.000003, cachedInput: 0.000001, output: 0.000012, thoughtsInput: 1 },
    "gpt-6.2-sol": { input: 0, cachedInput: 0, output: 0, thoughtsInput: 0 },
  } });
  assert.equal(receiptCost({ state: "reported", model: "custom", inputTokens: 100, cachedTokens: 100, outputTokens: 20 }, rates), 340_000);
  assert.equal(receiptCost({ state: "reported", model: "gpt-6.2-sol", inputTokens: 100, outputTokens: 20 }, rates), 400_000);
  assert.equal(receiptCost({ state: "reported", model: "unknown", inputTokens: 100, outputTokens: 20 }, rates), null);
  assert.equal(receiptCost({ state: "unknown", model: "custom" }, rates), null);
  assert.equal(receiptCost({ state: "scripted", model: "scripted" }, rates), 0);
  assert.equal(receiptCost({ state: "reported", model: "unknown", costNanoUsd: 123 }, rates), 123);
});
