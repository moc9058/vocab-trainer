import { useEffect, useRef, useState } from "react";
import { mockReadItem, type MockAttempt } from "../api/leet-mocks";

type Observed = { visibleMs: number; interrupts: number; changes: number;
  first: number | null; firstAt: number | null; finalAt: number | null; previous: number | null };
const blank = (): Observed => ({ visibleMs: 0, interrupts: 0, changes: 0, first: null, firstAt: null, finalAt: null, previous: null });
const code = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))
  .slice(0, 16).map(value => value.toString(16).padStart(2, "0")).join("");

export function useMockPilot(id: string, attempt: MockAttempt | undefined, slot: string | undefined) {
  const [enabled, setEnabled] = useState(false);
  const participant = useRef<string | null>(null);
  const readings = useRef(new Map<string, Observed>());
  function entry(key: string) {
    let row = readings.current.get(key);
    if (!row) { row = blank(); readings.current.set(key, row); }
    return row;
  }
  function optIn() {
    participant.current = crypto.randomUUID();
    setEnabled(true);
  }
  function discard() {
    participant.current = null;
    readings.current.clear();
    setEnabled(false);
  }
  useEffect(() => {
    if (!enabled || !slot || attempt?.attempt !== "open") return;
    const row = entry(slot);
    let since = document.hidden ? null : performance.now();
    function stop() {
      if (since === null) return;
      row.visibleMs += performance.now() - since;
      since = null;
    }
    function visibility() {
      if (document.hidden) { stop(); row.interrupts++; }
      else since = performance.now();
    }
    document.addEventListener("visibilitychange", visibility);
    return () => { stop(); document.removeEventListener("visibilitychange", visibility); };
  }, [enabled, slot, attempt?.attempt]);
  function selected(index: number | null) {
    if (!enabled || !slot || attempt?.startedAt == null || attempt.attempt !== "open") return;
    const row = entry(slot);
    const when = Math.max(0, Date.now() - attempt.startedAt);
    if (row.firstAt === null && index !== null) { row.first = index; row.firstAt = when; }
    if (row.previous !== index && row.finalAt !== null) row.changes++;
    row.previous = index;
    row.finalAt = when;
  }
  async function download() {
    if (!participant.current || attempt?.attempt !== "locked") return;
    const alias = participant.current, form = await code(id);
    const rows = [];
    for (let offset = 0; offset < attempt.slots.length; offset += 4) {
      const batch = attempt.slots.slice(offset, offset + 4);
      const items = await Promise.all(batch.map(key => mockReadItem(id, key)));
      for (const [i, key] of batch.entries()) {
        const result = items[i];
        if (!result.explanation) throw new Error("Missing locked explanation");
        const { visibleMs, interrupts, changes, first, firstAt, finalAt } = readings.current.get(key) ?? blank();
        rows.push({ participant: alias, form, itemVersion: await code(JSON.stringify(result.copy)), language: attempt.language,
          position: offset + i + 1, first, final: attempt.answers[key] ?? null, correct: result.explanation.index,
          visibleMs: Math.min(Math.floor(visibleMs), 125 * 60_000), firstAt, finalAt, interrupts, changes, diagnostic: [] });
      }
    }
    const file = URL.createObjectURL(new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = file; anchor.download = "leet-learner-pilot.json"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(file), 0);
  }
  return { enabled, optIn, discard, selected, download };
}
