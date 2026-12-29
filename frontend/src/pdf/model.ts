export interface PdfLabels {
  word: string;
  grammar: string;
  pinyin: string;
  meaning: string;
  usage: string;
  vocabulary: string;
  answerKey: string;
  name: string;
  date: string;
  score: string;
  count: string;
}

export interface QuizSheet {
  kind: "quiz";
  title: string;
  labels: PdfLabels;
  questions: { kind: "word" | "grammar"; prompt: string; answers?: string[] }[];
}

export interface Ruby {
  base: string;
  reading?: string;
}

export interface ArticleSheet {
  kind: "articles";
  labels: PdfLabels;
  articles: { title: string; body: Ruby[]; glossary: [string, string, string][] }[];
}

export type PdfSheet = QuizSheet | ArticleSheet;
