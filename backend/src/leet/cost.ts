import type { TokenCostConfig } from "../types.js";

interface Rate { input: number; cachedInput: number; output: number }
export type Rates = Record<string, Rate | null>;
export interface CostTotals { nanoUsd: number; pricedCalls: number }
interface Receipt {
  state: string;
  model: string;
  inputTokens?: number;
  cachedTokens?: number;
  outputTokens?: number;
  costNanoUsd?: number | null;
}
export const emptyCost = (): CostTotals => ({ nanoUsd: 0, pricedCalls: 0 });

// Standard, short-context API pricing in USD per million tokens.
const standard = new Map<string, Rate>([
  ["gpt-6.3-astra", { input: 8, cachedInput: 0.40, output: 40 }],
  ["gpt-6.2-sol", { input: 2, cachedInput: 0.10, output: 10 }],
]);

export function priceModels(models: string[], config: TokenCostConfig | null): Rates {
  return Object.fromEntries([...new Set(models)].map(model => {
    const override = Object.hasOwn(config?.models ?? {}, model) ? config?.models[model] : undefined;
    const rate = override && Number.isFinite(override.input) && override.input > 0 &&
      Number.isFinite(override.output) && override.output > 0
      ? { input: override.input * 1e6, output: override.output * 1e6,
          cachedInput: Number.isFinite(override.cachedInput) && override.cachedInput >= 0 ?
            override.cachedInput * 1e6 : override.input * 1e6 }
      : standard.get(model) ?? null;
    return [model, rate];
  }));
}

function tokenCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

export function receiptCost(receipt: Receipt, rates: Rates) {
  if (receipt.state === "scripted") return 0;
  if (receipt.state !== "reported") return null;
  if (receipt.costNanoUsd !== undefined) return receipt.costNanoUsd;
  const { inputTokens, outputTokens, cachedTokens } = receipt;
  const rate = Object.hasOwn(rates, receipt.model) ? rates[receipt.model] : null;
  if (!rate || !tokenCount(inputTokens) || !tokenCount(outputTokens)) return null;
  const cached = tokenCount(cachedTokens) ? Math.min(inputTokens, cachedTokens) : 0;
  // Reported completion tokens already include reasoning tokens.
  const nanos = Math.round(((inputTokens - cached) * rate.input + cached * rate.cachedInput +
    outputTokens * rate.output) * 1000);
  return tokenCount(nanos) ? nanos : null;
}

export function addCost(totals: CostTotals, nanos: number | null): CostTotals {
  return nanos === null ? totals : { nanoUsd: totals.nanoUsd + nanos, pricedCalls: totals.pricedCalls + 1 };
}

export function costView(totals: CostTotals, calls: number) {
  const complete = totals.pricedCalls === calls;
  return { usd: complete || totals.pricedCalls ? totals.nanoUsd / 1e9 : null, complete };
}
