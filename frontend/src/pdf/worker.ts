import { gunzipSync } from "fflate";
import { PdfLayoutError, renderPdf } from "./layout";
import type { PdfSheet } from "./model";

self.onmessage = async ({ data }: MessageEvent<{ sheet: PdfSheet }>) => {
  self.onmessage = null;
  try {
    const bytes = await renderPdf(data.sheet, async filename => {
      // Fetch in the host document so WKWebView serves assets through its app scheme.
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        self.addEventListener("message", (event: MessageEvent<{ font?: ArrayBuffer }>) => {
          if (event.data.font) resolve(event.data.font);
          else reject(new Error());
        }, { once: true });
        self.postMessage({ filename });
      });
      const bytes = new Uint8Array(buffer);
      // Vite may serve .gz as Content-Encoding, which fetch has already decoded.
      return bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
    }, progress => self.postMessage({ progress }));
    self.postMessage({ bytes }, { transfer: [bytes.buffer] });
  } catch (error) {
    self.postMessage({ error: error instanceof PdfLayoutError ? error.message : "" });
  }
};
