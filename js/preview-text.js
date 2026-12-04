import { LOCAL_PREVIEW_MAX_BYTES } from "./companion-config.js";

/* START: Bounded, inert local preview format */
export function parseLocalPreview(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > LOCAL_PREVIEW_MAX_BYTES) {
    throw new Error("The local file exceeds the 16 KiB preview limit.");
  }
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new Error("Only small UTF-8 text and JSON files can be previewed."); }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(text) || /^(?:\s*<|#!)/u.test(text)) {
    throw new Error("This file format cannot be previewed here. Only plain text and JSON are supported.");
  }
  if (/^\s*[{\[]/u.test(text)) {
    try {
      // Keep the original text when indentation would expand a small but deeply nested input.
      JSON.parse(text);
      return { type: "JSON", text };
    } catch { /* Ordinary text can also start with a bracket. */ }
  }
  return { type: "Plain text", text };
}
/* END: Bounded, inert local preview format */
