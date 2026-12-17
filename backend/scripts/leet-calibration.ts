import { readFileSync, realpathSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const repo = realpathSync(fileURLToPath(new URL("../..", import.meta.url)));
const file = process.argv[2] && realpathSync(process.argv[2]);
if (!file || !relative(repo, file).startsWith("..")) throw new Error("Supply the private learner file outside the checkout.");
const opaque = z.string().regex(/^[a-zA-Z0-9_-]{12,64}$/);
const answer = z.number().int().min(1).max(5);
const time = z.number().int().nonnegative();
const rows = z.array(z.strictObject({ participant: opaque, itemVersion: opaque, form: opaque,
  language: z.enum(["ko", "en"]), position: z.number().int().min(1).max(40), first: answer.nullable(), final: answer.nullable(),
  correct: answer, visibleMs: time.max(125 * 60_000), firstAt: time.nullable(), finalAt: time.nullable(), interrupts: time, changes: time,
  diagnostic: z.array(z.strictObject({ claim: z.string().max(2), correct: z.boolean() })).max(4),
})).max(40_000).parse(JSON.parse(readFileSync(file, "utf8")));
const personKey = (row: typeof rows[number]) => JSON.stringify([row.participant, row.form]);
const identities = rows.map(row => JSON.stringify([personKey(row), row.position]));
if (new Set(identities).size !== rows.length || rows.some(r => r.firstAt !== null && r.finalAt !== null && r.firstAt > r.finalAt)) {
  throw new Error("Duplicate positions or invalid response times.");
}
const mean = (xs: number[]) => xs.reduce((sum, n) => sum + n, 0) / xs.length;
function correlation(a: number[], b: number[]) {
  const ma = mean(a), mb = mean(b);
  const covariance = a.reduce((sum, x, i) => sum + (x - ma) * (b[i] - mb), 0);
  const denom = Math.sqrt(a.reduce((sum, x) => sum + (x - ma) ** 2, 0) * b.reduce((sum, x) => sum + (x - mb) ** 2, 0));
  return denom ? covariance / denom : null;
}
const byPerson = Map.groupBy(rows, personKey);
const groups = Map.groupBy(rows, row => JSON.stringify([row.itemVersion, row.language, row.position]));
const result = Array.from(groups.values(), group => {
  const [sample] = group;
  const correct = group.map(row => Number(row.final === row.correct));
  const times = group.map(row => row.visibleMs).sort((a, b) => a - b);
  const comparable = group.filter(row => byPerson.get(personKey(row))?.length === 40);
  const component = Map.groupBy(group.flatMap(row => row.diagnostic), row => row.claim);
  const rest = comparable.map(row => ({ right: Number(row.final === row.correct),
    score: byPerson.get(personKey(row))!.filter(other => other.position !== row.position)
      .reduce((total, other) => total + Number(other.final === other.correct), 0) }));
  const boundary = [...rest].sort((a, b) => b.score - a.score)[Math.max(0, Math.ceil(rest.length / 4) - 1)]?.score;
  const stronger = rest.filter(row => row.score >= (boundary ?? Infinity));
  return { itemVersion: sample.itemVersion, language: sample.language, position: sample.position, n: group.length,
    proportionCorrect: mean(correct), medianVisibleMs: (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2,
    omissionRate: mean(group.map(row => Number(row.final === null))),
    choiceCounts: [1, 2, 3, 4, 5].map(choice => group.filter(row => row.final === choice).length),
    itemRestCorrelation: comparable.length < 30 ? null : correlation(rest.map(row => row.right), rest.map(row => row.score)),
    strongerReaders: comparable.length < 30 ? null : { n: stronger.length, missRate: 1 - mean(stronger.map(row => row.right)) },
    components: Object.fromEntries([...component].map(([claim, data]) => [claim, { n: data.length, errors: data.filter(row => !row.correct).length }])),
  };
});
console.log(JSON.stringify({ participantCount: new Set(rows.map(row => row.participant)).size, provisional: true, result }, null, 2));
