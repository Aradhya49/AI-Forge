const path = require("path");
const ApiError = require("../../utils/ApiError");
const rag = require("../../config/rag.config");
const { cleanText } = require("./text-clean");

const TYPES = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".txt": "txt",
  ".md": "md",
  ".markdown": "md",
};
const MIME = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown" };

const mb = (b) => `${Math.round((b / 1024 / 1024) * 10) / 10} MB`;
const fileError = (code, message) => new ApiError(422, code, message);

/** Validates name, size and real content type (magic bytes). Returns { sourceType, filename }. Throws ApiError. */
function validateFile(file) {
  if (!file || !Buffer.isBuffer(file.buffer)) throw ApiError.validation({ file: ["Choose a file to upload (field name: file)."] });
  const filename = path.basename(String(file.originalname || "").replace(/\\/g, "/")).slice(0, 300);
  const ext = path.extname(filename).toLowerCase();
  const sourceType = TYPES[ext];
  if (!sourceType) {
    throw new ApiError(415, "UNSUPPORTED_FILE_TYPE", `Unsupported file type "${ext || "none"}". Allowed: PDF, DOCX, TXT, Markdown (.md).`);
  }
  if (file.buffer.length === 0) throw fileError("EMPTY_FILE", "The file is empty.");
  if (file.buffer.length > rag.maxFileBytes) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", `The file is ${mb(file.buffer.length)}; the limit is ${mb(rag.maxFileBytes)}.`);
  }
  const head = file.buffer.subarray(0, 8);
  if (sourceType === "pdf" && !file.buffer.subarray(0, 1024).includes("%PDF-")) {
    throw fileError("INVALID_FILE_CONTENT", "This file is not a valid PDF (it does not start with a PDF header).");
  }
  if (sourceType === "docx" && !(head[0] === 0x50 && head[1] === 0x4b)) {
    throw fileError("INVALID_FILE_CONTENT", "This file is not a valid DOCX (it is not a zip/Office document). Legacy .doc files are not supported.");
  }
  return { sourceType, filename };
}

function decodeText(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.subarray(2).toString("utf16le");
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.from(buffer.subarray(2));
    swapped.swap16();
    return swapped.toString("utf16le");
  }
  if (buffer.subarray(0, 4096).includes(0)) {
    throw fileError("INVALID_FILE_CONTENT", "This looks like a binary file, not plain text.");
  }
  return buffer.toString("utf8");
}

/** pdf-parse page renderer that also records each page's text (so chunks can cite page numbers). */
function makePageRenderer(pages) {
  return async function render(pageData) {
    const content = await pageData.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false });
    let lastY;
    let text = "";
    for (const item of content.items) {
      if (lastY === item.transform[5] || lastY === undefined) text += item.str;
      else text += `\n${item.str}`;
      lastY = item.transform[5];
    }
    pages.push(text);
    return text;
  };
}

async function extractPdf(buffer) {
  const pdfParse = require("pdf-parse/lib/pdf-parse.js"); // the package root runs a debug routine on import; load the library directly
  const pages = [];
  let data;
  try {
    data = await pdfParse(buffer, { pagerender: makePageRenderer(pages) });
  } catch (error) {
    if (/password/i.test(error.message || "") || error.name === "PasswordException") {
      throw fileError("PDF_PASSWORD_PROTECTED", "This PDF is password-protected. Remove the password and upload it again.");
    }
    throw fileError("PDF_UNREADABLE", "The PDF could not be read. It may be corrupted.");
  }
  let text = "";
  // Rebuild page-aware text with exact offsets.
  const offsets = [];
  pages.forEach((raw, i) => {
    const cleaned = cleanText(raw, { joinWrappedLines: true });
    if (!cleaned) return;
    if (text) text += "\n\n";
    offsets.push({ page: i + 1, start: text.length });
    text += cleaned;
  });
  const pageCount = data.numpages || pages.length;
  if (text.replace(/\s/g, "").length < Math.max(30, pageCount * 5)) {
    throw fileError(
      "NO_EXTRACTABLE_TEXT",
      "No readable text was found in this PDF. It is probably a scanned or image-only document. OCR is not supported; upload a text-based PDF, or paste the content as manual text.",
    );
  }
  return { text, pageCount, pageOffsets: offsets };
}

async function extractDocx(buffer) {
  const mammoth = require("mammoth");
  let result;
  try {
    result = await mammoth.extractRawText({ buffer });
  } catch {
    throw fileError("DOCX_UNREADABLE", "The DOCX file could not be read. It may be corrupted or not a Word document.");
  }
  return { text: cleanText(result.value) };
}

/** Extracts and cleans text. Returns { text, pageCount?, pageOffsets? }. Throws ApiError with a user-readable message. */
async function extractText(buffer, sourceType) {
  let out;
  if (sourceType === "pdf") out = await extractPdf(buffer);
  else if (sourceType === "docx") out = await extractDocx(buffer);
  else out = { text: cleanText(decodeText(buffer)) };

  if (out.text.replace(/\s/g, "").length < rag.minTextChars) {
    throw fileError("NO_EXTRACTABLE_TEXT", "The file contains no usable text (fewer than 20 characters were found).");
  }
  if (out.text.length > rag.maxTextChars) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", `The extracted text has ${out.text.length.toLocaleString("en-US")} characters; the limit is ${rag.maxTextChars.toLocaleString("en-US")}. Split the document.`);
  }
  return out;
}

module.exports = { validateFile, extractText, MIME };
