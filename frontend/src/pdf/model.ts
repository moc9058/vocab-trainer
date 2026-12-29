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
  glossaryIndex?: number;
}

export interface ArticleGrammar {
  sentence: number;
  statement: string;
  meaning: string;
  role: string;
  parts: { text: string; reading: string; label: string; fixed: boolean; role: string; explanation: string }[];
}

export interface ArticleSheet {
  kind: "articles";
  labels: PdfLabels & { sentence: string; fixed: string; slot: string };
  articles: { title: string; body: Ruby[]; glossary: [string, string, string][]; grammar: ArticleGrammar[] }[];
}

export type PdfSheet = QuizSheet | ArticleSheet;
