import { useEffect, useState } from "react";
import { englishAvailability } from "../api/english-vocabulary";

export function isEnglishStudyLanguage(language: string): boolean {
  return ["en", "english"].includes(language.toLowerCase().replace(/\.json$/, ""));
}

export function useEnglishVocabularyAvailability() {
  const [ready, setReady] = useState<boolean>();
  useEffect(() => {
    const controller = new AbortController();
    englishAvailability(controller.signal).then(result => setReady(result.ready)).catch(() => {
      if (!controller.signal.aborted) setReady(false);
    });
    return () => controller.abort();
  }, []);
  return ready;
}
