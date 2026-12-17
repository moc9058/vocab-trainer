import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const asset = (name: string) => readFileSync(new URL(`./assets/${name}`, import.meta.url), "utf8");
