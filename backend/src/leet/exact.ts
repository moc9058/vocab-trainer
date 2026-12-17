import type { Unit } from "./proof-contract.js";

export type Rational = { n: bigint; d: bigint };
export type Dimension = Record<string, number>;
export type Quantity = Rational & { dimension: Dimension };
export type Value = Quantity | string | boolean;
export const numberValue = (value: Value): value is Quantity => typeof value === "object";
const absolute = (n: bigint) => n < 0n ? -n : n;
const max = 10n ** 28n;

export function rational(n: bigint, d = 1n): Rational {
  if (!d) throw new Error("Division by zero.");
  let a = absolute(n), b = absolute(d);
  while (b) [a, b] = [b, a % b];
  const sign = d < 0n ? -1n : 1n;
  n = n / a * sign;
  d = absolute(d / a);
  if (absolute(n) > max || d > max) throw new Error("Exact arithmetic exceeds the numeric bound.");
  return { n, d };
}
const scales: Record<Unit, [string, number, number]> = {
  one: ["", 1, 1], percent: ["", 1, 100], count: ["count", 1, 1], m: ["m", 1, 1],
  cm: ["m", 1, 100], km: ["m", 1000, 1], s: ["s", 1, 1], min: ["s", 60, 1], h: ["s", 3600, 1],
  L: ["L", 1, 1], mL: ["L", 1, 1000], USD: ["USD", 1, 1], cent: ["USD", 1, 100],
  count_per_min: ["count/s", 1, 60], m_per_s: ["m/s", 1, 1], L_per_min: ["L/s", 1, 60],
};
export function quantity(value: string, unit: Unit): Quantity {
  const [n, d = "1"] = value.split("/");
  const [units, scaleN, scaleD] = scales[unit];
  const [numerator, denominator] = units.split("/");
  return { ...rational(BigInt(n) * BigInt(scaleN), BigInt(d) * BigInt(scaleD)),
    dimension: { ...(numerator ? { [numerator]: 1 } : {}), ...(denominator ? { [denominator]: -1 } : {}) } };
}
export function sameDimension(a: Dimension, b: Dimension) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
}
export function combineDimension(a: Dimension, b: Dimension, multiplier: 1 | -1) {
  const result = { ...a };
  for (const [key, exponent] of Object.entries(b)) {
    const value = (result[key] ?? 0) + exponent * multiplier;
    if (Math.abs(value) > 6) throw new Error("Unit exponent exceeds the bound.");
    if (value) result[key] = value;
    else delete result[key];
  }
  return result;
}
export const compare = (a: Rational, b: Rational) => a.n * b.d - b.n * a.d;
export function calculate(operator: string, a: Quantity, b: Quantity): Quantity {
  const dimension = operator === "multiply" || operator === "divide"
    ? combineDimension(a.dimension, b.dimension, operator === "multiply" ? 1 : -1) : a.dimension;
  switch (operator) {
    case "add": return { ...rational(a.n * b.d + b.n * a.d, a.d * b.d), dimension };
    case "subtract": return { ...rational(a.n * b.d - b.n * a.d, a.d * b.d), dimension };
    case "multiply": return { ...rational(a.n * b.n, a.d * b.d), dimension };
    case "divide": return { ...rational(a.n * b.d, a.d * b.n), dimension };
    case "min": return compare(a, b) <= 0n ? a : b;
    case "max": return compare(a, b) >= 0n ? a : b;
    case "mod":
      if (a.d !== 1n || b.d !== 1n || b.n <= 0n) throw new Error("Remainder needs integers and a positive divisor.");
      return { ...rational((a.n % b.n + b.n) % b.n), dimension };
    default: throw new Error("Unsupported arithmetic operator.");
  }
}
export function round(value: Quantity, unit: Unit, places: number, mode: "floor" | "ceil" | "half_away"): Quantity {
  const scale = quantity("1", unit);
  const base = 10n ** BigInt(places);
  const n = value.n * scale.d * base;
  const d = value.d * scale.n;
  let integer = n / d;
  const remainder = n % d;
  if (mode === "floor" && remainder < 0n) integer--;
  if (mode === "ceil" && remainder > 0n) integer++;
  if (mode === "half_away" && absolute(remainder) * 2n >= d) integer += n < 0n ? -1n : 1n;
  return { ...rational(integer * scale.n, base * scale.d), dimension: value.dimension };
}
export function show(value: Value): string | boolean {
  if (!numberValue(value)) return value;
  const unit = Object.keys(value.dimension).sort().map(k => value.dimension[k] === 1 ? k : `${k}^${value.dimension[k]}`).join("·");
  return `${value.n}${value.d === 1n ? "" : "/" + value.d}${unit ? " " + unit : ""}`;
}
