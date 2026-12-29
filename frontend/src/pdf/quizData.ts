import type { Grammar, GrammarQuizQuestion, QuizQuestion, WordMeaning } from "../types";
import type { QuizSheet } from "./model";

type Question = QuizQuestion | GrammarQuizQuestion;
export interface QuizSlot {
  kind: "word" | "grammar";
  id: string;
  prompt: string;
  answered: boolean;
}

export function freezeQuiz(language: string, questions: readonly Question[], remaining: boolean): QuizSlot[] {
  if (language !== "chinese") throw new Error("Unsupported study language");
  return questions.filter(q => !remaining || q.userCorrect === undefined).map(q =>
    "wordId" in q
      ? { kind: "word", id: q.wordId, prompt: q.term, answered: q.userCorrect !== undefined }
      : { kind: "grammar", id: q.grammarId, prompt: q.statement, answered: q.userCorrect !== undefined });
}

function answer(sense: WordMeaning, preferred: string, readings: string[]) {
  const fallback = Object.entries(sense.text ?? {}).find(([, value]) => value?.trim());
  const meaning = sense.text?.[preferred]?.trim() || (fallback && `[${fallback[0]}] ${fallback[1].trim()}`);
  return meaning ? [...readings.filter(value => value.trim()), meaning].join(" · ") : undefined;
}

export function buildQuizQuestions(
  slots: QuizSlot[], includeKey: boolean, preferred: string,
  words: ReadonlyMap<string, QuizQuestion>, grammar: ReadonlyMap<string, Grammar>,
) {
  const unavailable: number[] = [];
  const questions: QuizSheet["questions"] = slots.map(({ kind, id, prompt }, index) => {
    const question: QuizSheet["questions"][number] = { kind, prompt };
    if (!includeKey) return question;
    const word = kind === "word" ? words.get(id) : undefined;
    const pattern = kind === "grammar" ? grammar.get(id) : undefined;
    const answers = word?.term === prompt
      ? word.definitions?.map((sense, n) => answer(sense, preferred, sense.pinyins?.length ? sense.pinyins : n === 0 && word.transliteration ? [word.transliteration] : []))
      : pattern?.statement === prompt
        ? pattern.descriptions?.map((sense, n) => answer(sense, preferred, n === 0 && pattern.transliteration ? [pattern.transliteration] : []))
        : undefined;
    if (answers?.length && answers.every((value): value is string => !!value)) question.answers = answers;
    else unavailable.push(index + 1);
    return question;
  });
  return { questions, unavailable };
}
