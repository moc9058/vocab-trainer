import PdfWorker from "./worker?worker&inline";
import { registerPlugin } from "@capacitor/core";
import { isNative } from "../platform/native";
import type { PdfSheet } from "./model";

interface NativePdfExport {
  begin(options: { filename: string }): Promise<{ id: string }>;
  append(options: { id: string; data: string }): Promise<void>;
  share(options: { id: string }): Promise<{ completed: boolean }>;
  discard(options: { id: string }): Promise<void>;
}
const nativeExport = registerPlugin<NativePdfExport>("NativePdfExport");

class PdfPrintError extends Error {
  override name = "PdfPrintError";
}

function render(sheet: PdfSheet, signal: AbortSignal, progress: (value: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  signal.throwIfAborted();
  const worker = new PdfWorker();
  return new Promise((resolve, reject) => {
    function done() {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    }
    function abort() { done(); reject(signal.reason); }
    signal.addEventListener("abort", abort, { once: true });
    const fail = () => { done(); reject(new Error()); };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    const fontRoot = new URL(`${import.meta.env.BASE_URL}pdf-fonts/`, window.location.href);
    worker.onmessage = async ({ data }) => {
      if (typeof data.filename === "string") {
        try {
          const response = await fetch(new URL(data.filename, fontRoot), { signal });
          if (!response.ok) throw new Error();
          const font = await response.arrayBuffer();
          signal.throwIfAborted();
          worker.postMessage({ font }, [font]);
        } catch { if (!signal.aborted) worker.postMessage({ font: null }); }
        return;
      }
      if (typeof data.progress === "number") { progress(data.progress); return; }
      done();
      if (data.bytes) resolve(data.bytes);
      else reject(data.error ? new PdfPrintError(data.error) : new Error());
    };
    try {
      worker.postMessage({ sheet });
    } catch (error) { done(); reject(error); }
  });
}

async function save(bytes: Uint8Array<ArrayBuffer>, filename: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!isNative()) {
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    try { anchor.click(); }
    finally {
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
    return true;
  }
  const { id } = await nativeExport.begin({ filename });
  try {
    const size = 48 * 1024;
    for (let offset = 0; offset < bytes.length; offset += size) {
      signal.throwIfAborted();
      const data = btoa(String.fromCharCode(...bytes.subarray(offset, offset + size)));
      await nativeExport.append({ id, data });
    }
    signal.throwIfAborted();
    return (await nativeExport.share({ id })).completed;
  } finally {
    await nativeExport.discard({ id }).catch(() => {});
  }
}

export async function downloadPdf(sheet: PdfSheet, signal: AbortSignal, progress: (value: number) => void) {
  const bytes = await render(sheet, signal, progress);
  const today = new Date();
  const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map(n => String(n).padStart(2, "0")).join("-");
  return save(bytes, `chinese-${sheet.kind}-${date}.pdf`, signal);
}
