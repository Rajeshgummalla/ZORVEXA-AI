import crypto from 'node:crypto';
import path from 'node:path';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import multer from 'multer';
import { Attachment } from './attachment.model.js';
import { AppError } from '../../utils/appError.js';

export const MAX_ATTACHMENT_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_FILES_PER_UPLOAD = 5;
export const MAX_ZIP_TOTAL_ENTRIES = 250;
export const MAX_ZIP_EXTRACTED_FILES = 25;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 1024 * 1024;
export const MAX_EXTRACTED_CHARS_PER_FILE = 120000;

export const ALLOWED_EXTENSIONS = new Set([
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.py',
  '.json',
  '.md',
  '.markdown',
  '.pdf',
  '.zip',
]);

const CODE_EXTENSIONS_INSIDE_ZIP = new Set([
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.py',
  '.json',
  '.md',
  '.markdown',
  '.txt',
  '.yml',
  '.yaml',
  '.env.example',
]);

const IGNORED_ZIP_PREFIXES = ['node_modules/', '.git/', '__pycache__/', '.venv/', 'venv/', 'dist/', 'build/'];

export function inferLanguageFromExtension(ext) {
  switch (ext.toLowerCase()) {
    case '.js':
    case '.jsx':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.ts':
    case '.tsx':
      return 'typescript';
    case '.py':
      return 'python';
    case '.json':
      return 'json';
    case '.md':
    case '.markdown':
      return 'markdown';
    case '.pdf':
      return 'pdf-text';
    default:
      return 'text';
  }
}

function sanitizeSafeEntryPath(rawPath) {
  const normalizedInput = String(rawPath || '').replace(/\\/g, '/').trim();
  if (!normalizedInput || normalizedInput.includes('\0') || /^[A-Za-z]:/.test(normalizedInput)) {
    return null;
  }
  const stripped = normalizedInput.replace(/^\/+/, '');
  const normalized = path.posix.normalize(stripped);
  if (
    !normalized ||
    normalized === '.' ||
    normalized.startsWith('..') ||
    normalized.includes('/../')
  ) {
    return null;
  }
  return normalized;
}

function isZipSymlinkEntry(entry) {
  const mode = Number(entry?.unixPermissions || 0);
  return mode > 0 && (mode & 0o170000) === 0o120000;
}

function decodePdfLiteralString(input) {
  return input
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

function extractTextFromPdfSegment(text) {
  const out = [];
  const btBlocks = text.match(/BT[\s\S]*?ET/g) || [text];
  for (const block of btBlocks) {
    const literals = block.match(/\((?:\\.|[^\\()])*\)/g) || [];
    for (const raw of literals) {
      const inner = decodePdfLiteralString(raw.slice(1, -1));
      if (inner.trim()) {
        out.push(inner);
      }
    }
  }
  return out.join(' ');
}

export function extractTextFromPdfBuffer(buffer) {
  const header = buffer.subarray(0, 8).toString('ascii');
  if (!header.startsWith('%PDF-')) {
    throw new AppError('Invalid PDF file signature', 400, 'INVALID_PDF_FILE');
  }

  const raw = buffer.toString('latin1');
  if (/\/Encrypt\b/.test(raw)) {
    throw new AppError('Encrypted PDF documents are not supported', 422, 'ENCRYPTED_PDF');
  }

  const extractedChunks = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  let match = streamRegex.exec(raw);

  while (match !== null) {
    const segment = match[1];
    const segBuf = Buffer.from(segment, 'latin1');
    let decodedText = segment;
    try {
      decodedText = zlib.inflateSync(segBuf).toString('latin1');
    } catch {
      try {
        decodedText = zlib.inflateRawSync(segBuf).toString('latin1');
      } catch {
        // Keep raw uncompressed stream if not compressed with zlib
      }
    }
    const piece = extractTextFromPdfSegment(decodedText);
    if (piece.trim()) {
      extractedChunks.push(piece);
    }
    match = streamRegex.exec(raw);
  }

  if (extractedChunks.length === 0) {
    const direct = extractTextFromPdfSegment(raw);
    if (direct.trim()) {
      extractedChunks.push(direct);
    }
  }

  const combined = extractedChunks
    .join('\n')
    .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  if (!combined) {
    throw new AppError(
      'Could not extract selectable text from PDF (scanned image PDFs are not supported without OCR)',
      422,
      'PDF_TEXT_EMPTY'
    );
  }

  return combined.slice(0, MAX_EXTRACTED_CHARS_PER_FILE);
}

async function extractZipBuffer(buffer, archiveName) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new AppError(`Invalid ZIP archive '${archiveName}'`, 400, 'INVALID_ZIP_ARCHIVE');
  }

  const extracted = [];
  let totalBytes = 0;
  let inspectedEntries = 0;

  for (const [entryName, entry] of Object.entries(zip.files)) {
    inspectedEntries += 1;
    if (inspectedEntries > MAX_ZIP_TOTAL_ENTRIES) {
      throw new AppError(
        `ZIP archive exceeds maximum entry count (${MAX_ZIP_TOTAL_ENTRIES})`,
        413,
        'ZIP_ENTRY_LIMIT_EXCEEDED'
      );
    }
    if (entry.dir || isZipSymlinkEntry(entry)) continue;
    if (extracted.length >= MAX_ZIP_EXTRACTED_FILES) break;

    const safePath = sanitizeSafeEntryPath(entryName);
    if (!safePath) continue;
    const lower = safePath.toLowerCase();
    if (IGNORED_ZIP_PREFIXES.some((prefix) => lower.startsWith(prefix) || lower.includes(`/${prefix}`))) {
      continue;
    }

    const ext = path.extname(lower);
    if (!CODE_EXTENSIONS_INSIDE_ZIP.has(ext) && !lower.endsWith('dockerfile')) {
      continue;
    }

    const contentBuf = await entry.async('nodebuffer');
    totalBytes += contentBuf.length;
    if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new AppError(
        'ZIP archive exceeds 1MB total uncompressed text limit',
        413,
        'ZIP_SIZE_LIMIT_EXCEEDED'
      );
    }

    let text = contentBuf.toString('utf8');
    let truncated = false;
    if (text.length > MAX_EXTRACTED_CHARS_PER_FILE) {
      text = text.slice(0, MAX_EXTRACTED_CHARS_PER_FILE);
      truncated = true;
    }

    extracted.push({
      path: safePath,
      language: inferLanguageFromExtension(ext),
      content: text,
      lineCount: text.split('\n').length,
      truncated,
    });
  }

  if (extracted.length === 0) {
    throw new AppError(
      `No supported source or documentation files found inside '${archiveName}'`,
      422,
      'ZIP_NO_SUPPORTED_FILES'
    );
  }

  return extracted;
}

export async function parseAndStoreAttachment(userId, file, conversationId = null) {
  const originalName = path.basename(String(file.originalname || 'upload.txt')).slice(0, 220);
  const ext = path.extname(originalName).toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new AppError(
      `Unsupported file extension '${ext || 'unknown'}'. Allowed: .js, .ts, .py, .json, .md, .pdf, .zip`,
      415,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  if (!file.buffer || file.buffer.length === 0) {
    throw new AppError(`File '${originalName}' is empty`, 400, 'EMPTY_FILE');
  }

  if (file.buffer.length > MAX_ATTACHMENT_FILE_BYTES) {
    throw new AppError(
      `File '${originalName}' exceeds the 10MB limit`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  let extractedFiles = [];

  if (ext === '.zip') {
    extractedFiles = await extractZipBuffer(file.buffer, originalName);
  } else if (ext === '.pdf') {
    const pdfText = extractTextFromPdfBuffer(file.buffer);
    extractedFiles = [
      {
        path: originalName,
        language: 'pdf-text',
        content: pdfText,
        lineCount: pdfText.split('\n').length,
        truncated: pdfText.length >= MAX_EXTRACTED_CHARS_PER_FILE,
      },
    ];
  } else {
    if (file.buffer.includes(0)) {
      throw new AppError(`File '${originalName}' appears to contain binary bytes`, 400, 'BINARY_FILE_REJECTED');
    }
    let text = file.buffer.toString('utf8');
    if (ext === '.json') {
      try {
        JSON.parse(text);
      } catch {
        // Keep invalid JSON text so debugging assistant can diagnose syntax errors!
      }
    }
    let truncated = false;
    if (text.length > MAX_EXTRACTED_CHARS_PER_FILE) {
      text = text.slice(0, MAX_EXTRACTED_CHARS_PER_FILE);
      truncated = true;
    }
    extractedFiles = [
      {
        path: originalName,
        language: inferLanguageFromExtension(ext),
        content: text,
        lineCount: text.split('\n').length,
        truncated,
      },
    ];
  }

  const charCount = extractedFiles.reduce((acc, f) => acc + f.content.length, 0);

  const doc = await Attachment.create({
    userId,
    conversationId: conversationId || null,
    filename: originalName,
    extension: ext,
    mimeType: file.mimetype || 'application/octet-stream',
    size: file.buffer.length,
    sha256,
    extractedFiles,
    charCount,
  });

  return doc.toJSON();
}

export async function getUserAttachmentsByIds(userId, attachmentIds = []) {
  if (!Array.isArray(attachmentIds) || attachmentIds.length === 0) {
    return [];
  }
  const docs = await Attachment.find({
    _id: { $in: attachmentIds },
    userId,
  });
  return docs.map((d) => d.toJSON());
}

export const attachmentUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_ATTACHMENT_FILE_BYTES,
    files: MAX_ATTACHMENT_FILES_PER_UPLOAD,
  },
}).array('files', MAX_ATTACHMENT_FILES_PER_UPLOAD);
