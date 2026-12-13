import zlib from 'node:zlib';

function decodePdfLiteralString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') {
        out += '\n';
        i += 1;
      } else if (next === 'r') {
        out += '\r';
        i += 1;
      } else if (next === 't') {
        out += '\t';
        i += 1;
      } else if (next === '(' || next === ')' || next === '\\') {
        out += next;
        i += 1;
      } else if (/[0-7]/.test(next)) {
        const octMatch = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/);
        if (octMatch) {
          out += String.fromCharCode(parseInt(octMatch[0], 8));
          i += octMatch[0].length;
        }
      } else {
        out += next;
        i += 1;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodePdfHexString(hex) {
  const cleaned = hex.replace(/[^0-9a-fA-F]/g, '');
  const padded = cleaned.length % 2 === 1 ? `${cleaned}0` : cleaned;
  let out = '';
  for (let i = 0; i < padded.length; i += 2) {
    const code = parseInt(padded.slice(i, i + 2), 16);
    if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    } else if (code === 10 || code === 13) {
      out += '\n';
    }
  }
  return out;
}

function extractTextFromContentStream(streamText) {
  const lines = [];
  // Match both TJ arrays and Tj/'/" string operators in document order
  const opRegex =
    /\[([\s\S]*?)\]\s*TJ|\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")|<([0-9a-fA-F\s]+)>\s*(?:Tj|'|")/g;
  let m;
  while ((m = opRegex.exec(streamText)) !== null) {
    if (m[1] !== undefined) {
      const arrBody = m[1];
      let combined = '';
      const partRegex = /\((?:\\.|[^\\()])*\)|<([0-9a-fA-F\s]+)>/g;
      let p;
      while ((p = partRegex.exec(arrBody)) !== null) {
        if (p[0].startsWith('(')) {
          combined += decodePdfLiteralString(p[0].slice(1, -1));
        } else if (p[1]) {
          combined += decodePdfHexString(p[1]);
        }
      }
      if (combined.trim()) lines.push(combined.trim());
    } else if (m[2] !== undefined) {
      const decoded = decodePdfLiteralString(m[2]);
      if (decoded.trim()) lines.push(decoded.trim());
    } else if (m[3] !== undefined) {
      const decoded = decodePdfHexString(m[3]);
      if (decoded.trim()) lines.push(decoded.trim());
    }
  }

  return lines.join('\n').trim();
}

/**
 * Extract readable text from a PDF buffer (supports uncompressed & FlateDecode streams)
 * without external binary dependencies.
 */
export function extractTextFromPdfBuffer(buffer) {
  if (!buffer || buffer.length === 0) return '';
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const latin1 = buf.toString('latin1');

  // If caller uploaded plain text with a .pdf extension or fallback text, detect PDF header first
  if (!latin1.includes('%PDF-')) {
    return buf.toString('utf8').trim();
  }

  const extractedSegments = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;

  while ((match = streamRegex.exec(latin1)) !== null) {
    const startIdx = match.index;
    const dictWindow = latin1.slice(Math.max(0, startIdx - 320), startIdx);
    const rawStreamBytes = Buffer.from(match[1], 'latin1');

    let streamText = '';
    if (/\/FlateDecode\b/.test(dictWindow)) {
      try {
        streamText = zlib.inflateSync(rawStreamBytes).toString('latin1');
      } catch {
        try {
          streamText = zlib.inflateRawSync(rawStreamBytes).toString('latin1');
        } catch {
          streamText = '';
        }
      }
    } else {
      streamText = rawStreamBytes.toString('latin1');
    }

    if (streamText) {
      const text = extractTextFromContentStream(streamText);
      if (text) extractedSegments.push(text);
    }
  }

  // Fallback: scan directly for BT...ET outside stream blocks
  if (extractedSegments.length === 0) {
    const direct = extractTextFromContentStream(latin1);
    if (direct) extractedSegments.push(direct);
  }

  return extractedSegments
    .join('\n')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Build a minimal standards-compliant PDF 1.4 buffer containing the given text lines.
 * Used for realistic PDF demo packets and deterministic unit/API tests.
 */
export function createSimplePdfBuffer(text) {
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const escapedLines = lines.map((line) =>
    line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  );

  const ops = ['BT', '/F1 11 Tf', '50 740 Td', '15 TL'];
  for (let i = 0; i < escapedLines.length; i += 1) {
    if (i === 0) {
      ops.push(`(${escapedLines[i]}) Tj`);
    } else {
      ops.push(`T* (${escapedLines[i]}) Tj`);
    }
  }
  ops.push('ET');
  const streamBody = ops.join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}
