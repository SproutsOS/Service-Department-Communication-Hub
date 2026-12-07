import type { IncomingMessage, ServerResponse } from 'http';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

export interface ParsedReynoldsRow {
  roNumber: string;
  cwi?: string;
  advisorCode?: string;
  dept?: string;
  make?: string;
  customerName: string;
  vin: string;
}

export interface ParsedReynoldsReportResult {
  reportDate?: string;
  storeBranch?: string;
  totalListedCount?: number;
  rows: ParsedReynoldsRow[];
}

interface ParseReynoldsBody {
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
}

interface ApiRequest extends IncomingMessage {
  method?: string;
  body?: unknown;
}

interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (body: unknown) => void;
}

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

// ~15 MB decoded binary (~20 MB base64)
const MAX_BASE64_LENGTH = 20 * 1024 * 1024;

function sendJson(res: ApiResponse, statusCode: number, payload: unknown) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(statusCode).json(payload);
    return;
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

async function parseJsonBody(req: ApiRequest): Promise<ParseReynoldsBody> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as ParseReynoldsBody;
  }
  if (typeof req.body === 'string') {
    return (req.body ? JSON.parse(req.body) : {}) as ParseReynoldsBody;
  }
  if (Buffer.isBuffer(req.body)) {
    const str = req.body.toString('utf8');
    return (str ? JSON.parse(str) : {}) as ParseReynoldsBody;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as ParseReynoldsBody;
}

function extractFriendlyError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Failed to read Reynolds report.');
  if (raw.includes('TIMEOUT_EXCEEDED') || raw.toLowerCase().includes('deadline expired')) {
    return {
      status: 504,
      message: 'Reading the Reynolds PDF took too long. Try exporting a CSV from Reynolds or uploading fewer pages at a time.',
    };
  }
  try {
    const outer = JSON.parse(raw);
    const inner = outer?.error || outer;
    const code = Number(inner?.code) || 500;
    const msg = typeof inner?.message === 'string' ? inner.message : raw;
    if (code === 503 || inner?.status === 'UNAVAILABLE') {
      return {
        status: 503,
        message: 'The document reader is temporarily busy. Please try again in a few seconds.',
      };
    }
    if (code === 429 || inner?.status === 'RESOURCE_EXHAUSTED') {
      return {
        status: 429,
        message: 'Usage limit reached temporarily. Please wait a moment and try again.',
      };
    }
    return { status: code >= 400 && code < 600 ? code : 500, message: msg };
  } catch {
    return { status: 500, message: raw };
  }
}

export async function extractReynoldsReportFromBase64(
  fileBase64Input: string,
  mimeTypeInput: string
): Promise<ParsedReynoldsReportResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Gemini API key is not configured on the server. Please add GEMINI_API_KEY in Settings > Secrets.');
  }

  const mimeType = (mimeTypeInput || '').trim().toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error('Unsupported file format. Please upload a PDF, PNG, JPG, or WEBP report (or use CSV/Excel directly).');
  }

  const cleanedBase64 = (fileBase64Input || '')
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');

  if (!cleanedBase64) {
    throw new Error('Uploaded file appears empty.');
  }
  if (cleanedBase64.length > MAX_BASE64_LENGTH) {
    throw new Error('File is too large (max ~15 MB). Please export a CSV or split large PDFs.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 55000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    setTimeout(() => reject(new Error('TIMEOUT_EXCEEDED')), 55000);
  });

  const apiPromise = ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: cleanedBase64,
          },
        },
        {
          text:
            'Extract EVERY Repair Order row across ALL pages of this Reynolds & Reynolds Open ROs report. ' +
            'Note that pages may be rotated 90 degrees clockwise or landscape. ' +
            'Read every single row accurately without skipping any pages or rows, preserving exact RO#, Customer Name, Make, CWI, Advisor ID, and 17-character VIN.',
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are a high-precision automotive DMS document parser for Reynolds & Reynolds Open RO reports. ' +
        'Extract every single Repair Order row from every page in order.\n' +
        'Rules:\n' +
        '1. Return ONLY rows that actually appear in the report table. Never invent or guess rows.\n' +
        '2. Preserve exact RO numbers (e.g., "37932"), customer names (e.g., "GARY CREEL", "WOOLWINE CDJR INC"), make codes (e.g., "RAM", "JE", "DO", "DT", "CT", "FT", "CH", "HO"), CWI flags ("CI", "CWI", "WI", "I"), advisor codes (e.g., "0826", "0523"), and full VINs.\n' +
        '3. Watch out for visually similar VIN characters (0 vs O, 1 vs I, 5 vs S, 8 vs B) — remember standard 17-char VINs never contain I, O, or Q.\n' +
        '4. Also extract the report date/timestamp, store/branch header, and total rows listed from the footer if present.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reportDate: {
            type: Type.STRING,
            description: 'Report generation date/time shown on the printout, if present.',
          },
          storeBranch: {
            type: Type.STRING,
            description: 'Store and branch header/footer text, if present.',
          },
          totalListedCount: {
            type: Type.INTEGER,
            description: 'Total rows listed count printed in footer/summary, if present.',
          },
          rows: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                roNumber: { type: Type.STRING },
                cwi: { type: Type.STRING },
                advisorCode: { type: Type.STRING },
                dept: { type: Type.STRING },
                make: { type: Type.STRING },
                customerName: { type: Type.STRING },
                vin: { type: Type.STRING },
              },
              required: ['roNumber', 'customerName', 'vin'],
            },
          },
        },
        required: ['rows'],
      },
    },
  });

  const response = await Promise.race([apiPromise, timeoutPromise]);
  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson || '{}') as Partial<ParsedReynoldsReportResult>;

  const rows: ParsedReynoldsRow[] = Array.isArray(parsed.rows)
    ? parsed.rows
        .map((r) => ({
          roNumber: String(r?.roNumber || '').trim(),
          cwi: r?.cwi ? String(r.cwi).trim() : '',
          advisorCode: r?.advisorCode ? String(r.advisorCode).trim() : '',
          dept: r?.dept ? String(r.dept).trim() : '',
          make: r?.make ? String(r.make).trim() : '',
          customerName: String(r?.customerName || '').trim(),
          vin: String(r?.vin || '').trim().toUpperCase(),
        }))
        .filter((r) => r.roNumber.length > 0)
    : [];

  return {
    reportDate: parsed.reportDate ? String(parsed.reportDate).trim() : undefined,
    storeBranch: parsed.storeBranch ? String(parsed.storeBranch).trim() : undefined,
    totalListedCount: typeof parsed.totalListedCount === 'number' ? parsed.totalListedCount : undefined,
    rows,
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }

  let body: ParseReynoldsBody = {};
  try {
    body = await parseJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body.' });
    return;
  }

  const mimeType = (body.mimeType || '').trim().toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    sendJson(res, 400, {
      error: 'Unsupported file type. Upload a PDF or image printout (or upload CSV/TSV directly).',
    });
    return;
  }

  if (!body.fileBase64 || typeof body.fileBase64 !== 'string') {
    sendJson(res, 400, { error: 'Missing file payload.' });
    return;
  }

  try {
    const result = await extractReynoldsReportFromBase64(body.fileBase64, mimeType);
    sendJson(res, 200, result);
  } catch (err: unknown) {
    const friendly = extractFriendlyError(err);
    console.error('Error parsing Reynolds report:', err);
    sendJson(res, friendly.status, { error: friendly.message });
  }
}
