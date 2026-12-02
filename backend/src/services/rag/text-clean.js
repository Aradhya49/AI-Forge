const crypto = require("crypto");

/** Cleans extracted text: control characters, line endings, hyphenated line breaks, hard-wrapped lines, blank-line runs. */
function cleanText(raw, { joinWrappedLines = false } = {}) {
  let t = String(raw || "");
  t = t.replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/ /g, " ");
  t = t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ""); // keep \t and \n
  t = t.replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2"); // "exam-\nple" -> "example"
  t = t.replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ");
  if (joinWrappedLines) {
    // PDF text often hard-wraps every line: join a line break that is clearly mid-sentence.
    t = t.replace(/([^\n.!?:;])\n(?=\p{Ll})/gu, "$1 ");
  }
  t = t.replace(/\n{3,}/g, "\n\n");
  return t.trim();
}

/** Hash used for duplicate detection: insensitive to case and whitespace differences. */
function contentHash(text) {
  return crypto.createHash("sha256").update(String(text).toLowerCase().replace(/\s+/g, " ").trim()).digest("hex");
}
const bufferHash = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

module.exports = { cleanText, contentHash, bufferHash };
