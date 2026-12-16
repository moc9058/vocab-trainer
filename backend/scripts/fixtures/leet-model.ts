// Scripted provider for emulator and offline checks. No network or answer inference.
import type { Model } from "../../src/leet/controller.js";
import type { Result } from "../../src/leet/contracts.js";

export const evidence = "The courier placed the archive receipt on the desk at noon.";
export const source: Result<"author"> = {
  directions: "Select the best response.",
  passages: [{ label: "", blocks: [{ kind: "text", id: "s1", label: "", text: evidence }] }],
  anchors: [{ ref: "s1", quote: evidence, role: "Reported action", speaker: "Narrator", limits: "The receipt" }],
};

export function engineer(itemIds: string[]): Result<"engineer"> {
  return {
    keys: itemIds.map(itemId => ({ itemId, index: 2, support: "DIRECT", expected: "At noon",
      evidence: [{ ref: "s1", quote: evidence }], reason: "The courier placed it there at noon.",
      closest: 1, verdicts: Array.from({ length: 5 }, (_, i) => ({
        index: i + 1, matches: i === 1, reason: i === 1 ? "The source states noon." : "The source gives a different time.",
        refs: ["s1"],
      })), judgments: [], finite: null })),
    items: itemIds.map(id => ({ id, stem: "When did the courier place it on the desk?", display: [], statements: [],
      choices: ["At dawn", "At noon", "At dusk", "At midnight", "At sunrise"].map(text => ({ text, subset: [] })) })),
  };
}
export const scriptedModel: Model = async (role, input) => {
  switch (role) {
    case "architect": return { structure: "A reported action", constraints: "The source specifies a time.", tasks:
      (input as { tasks: { itemId: string }[] }).tasks.map(({ itemId }) => ({
        itemId, design: "Find the time.", proof: "Locate the report.", competing: "Noon or dawn",
        distinction: "The reported time", needsBoth: false, finite: false,
      })) };
    case "author": return structuredClone(source);
    case "engineer": {
      const tasks = (input as { tasks: { itemId: string; mode: string }[] }).tasks;
      const block = engineer(tasks.map(t => t.itemId));
      for (const [i, task] of tasks.entries()) {
        if (task.mode !== "combination") continue;
        const item = block.items[i];
        item.stem = "Which statements are supported by the passage?";
        item.statements = [
          { label: "ㄱ", text: "The receipt was placed at noon." },
          { label: "ㄴ", text: "The receipt was placed at dawn." },
          { label: "ㄷ", text: "The receipt was placed at dusk." },
        ];
        item.choices = [[], ["ㄱ"], ["ㄴ"], ["ㄷ"], ["ㄱ", "ㄴ"]]
          .map(subset => ({ text: "", subset })) as typeof item.choices;
        block.keys[i].judgments = item.statements.map(({ label }, index) => ({
          label, matches: index === 0,
          reason: index === 0 ? "The source gives noon." : "The source gives a different time.", refs: ["s1"],
        }));
      }
      return block;
    }
    case "solver": return { index: 2, confidence: 1, refs: ["s1"], reason: "The source states noon." };
    case "adversary": return { best: [2], defect: "none", reason: "Only noon matches.",
      verdicts: Array.from({ length: 5 }, (_, i) => ({ index: i + 1, defensible: i === 1, refs: ["s1"],
        reason: i === 1 ? "The stated time." : "A different time." })) };
    case "polisher": return structuredClone(input);
    case "keycheck":
    case "editor": return { defect: "none", reason: "The time, question, and alternatives are preserved." };
  }
};
