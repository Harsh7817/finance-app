/**
 * Bank CSV Normalizer & Parser Engine
 * 
 * Handles diverse bank formats from Indian and global banking/fintech platforms:
 * - PNB, SBI, HDFC, ICICI, Axis, Kotak, Bank of Baroda, Canara, IndusInd, Yes Bank,
 * - Paytm Payments Bank, Jupiter, Fi Money, Slice, Cred, Niyo,
 * - Standard CSVs, Chase, Wells Fargo, Revolut, Monzo, PayPal, Stripe, etc.
 * 
 * Features:
 * 1. Automatic delimiter detection (comma, semicolon, tab, pipe).
 * 2. Multi-line preamble & header detection (skipping bank logos, account metadata, customer addresses).
 * 3. Footer disclaimer / notes detection and cleanup.
 * 4. Zero-dependency robust CSV tokenizer (supports quoted fields, commas inside quotes, escaped quotes, multiline cells).
 * 5. Fuzzy & synonym column matching across:
 *    - Date (Txn Date, Value Date, Posting Date, Booking Date, Date, Processed On)
 *    - Description / Narration (Particulars, Narration, Description, Remarks, Transaction Details, Payee, Counterparty, Memo)
 *    - Debit / Withdrawal (Debit, Dr, Dr Amount, Withdrawal, Outflow, Debit Amount, Payment)
 *    - Credit / Deposit (Credit, Cr, Cr Amount, Deposit, Inflow, Credit Amount, Received)
 *    - Amount + Direction/Type (Amount, Net Amount, Value, with DR/CR, Debit/Credit, In/Out flags)
 *    - Single signed amount column (+ / -)
 *    - Reference / Cheque / UTR / Txn ID
 *    - Balance (optional: for sanity checks and balance verification)
 * 6. Flexible date parsing (DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, MM/DD/YYYY, DD-MMM-YYYY e.g. 03-Oct-2026, timestamps).
 * 7. Currency & formatted number cleaning (removes ₹, $, €, £, commas, spaces, Dr/Cr suffixes, accounting parentheses `(1,200.00)`).
 */

// Regex patterns for bank column variations
const DATE_PATTERNS = [
  /^tran(saction)?\.?\s*(posted\s*)?date$/i,
  /^txn\.?\s*date$/i,
  /^value\s*(date|dt)\.?$/i,
  /^posting\s*date$/i,
  /^booking\s*date$/i,
  /^post\s*date$/i,
  /^activity\s*date$/i,
  /^date$/i,
  /^dated$/i,
  /^time$/i,
  /^timestamp$/i,
  /^processed\s*(date|on)$/i,
];

const DESC_PATTERNS = [
  /^narration(\s*\/\s*description)?$/i,
  /^description$/i,
  /^particulars$/i,
  /^remarks$/i,
  /^trans(action)?\.?\s*(details|description|particulars|narration|remarks)$/i,
  /^txn\.?\s*(details|description|particulars|narration|remarks)$/i,
  /^details$/i,
  /^memo$/i,
  /^notes$/i,
  /^payee(\s*name)?$/i,
  /^counterparty$/i,
  /^party\s*name$/i,
  /^merchant(\s*name)?$/i,
  /^beneficiary$/i,
];

const DEBIT_PATTERNS = [
  /^dr(\s*(amount|amt))?\.?$/i,
  /^debit(\s*(amount|amt))?\.?$/i,
  /^withdrawal(\s*(amount|amt))?\.?$/i,
  /^withdrawals?$/i,
  /^spent$/i,
  /^paid\s*out$/i,
  /^outflow$/i,
  /^expenses?$/i,
  /^money\s*out$/i,
];

const CREDIT_PATTERNS = [
  /^cr(\s*(amount|amt))?\.?$/i,
  /^credit(\s*(amount|amt))?\.?$/i,
  /^deposit(\s*(amount|amt))?\.?$/i,
  /^deposits?$/i,
  /^received$/i,
  /^paid\s*in$/i,
  /^inflow$/i,
  /^income$/i,
  /^money\s*in$/i,
];

const AMOUNT_PATTERNS = [
  /^amount$/i,
  /^txn\.?\s*amount$/i,
  /^trans(action)?\.?\s*amount$/i,
  /^net\s*amount$/i,
  /^value$/i,
  /^sum$/i,
];

const TYPE_PATTERNS = [
  /^type$/i,
  /^txn\s*type$/i,
  /^transaction\s*type$/i,
  /^cr\s*\/\s*dr$/i,
  /^dr\s*\/\s*cr$/i,
  /^cr\s*dr$/i,
  /^dr\s*cr$/i,
  /^d\s*\/\s*c$/i,
  /^c\s*\/\s*d$/i,
  /^debit\s*\/\s*credit$/i,
  /^entry\s*type$/i,
  /^direction$/i,
];

const REF_PATTERNS = [
  /^txn\.?\s*(no|id|num|ref)\.?$/i,
  /^trans(action)?\.?\s*(id|no|reference|ref)\.?$/i,
  /^ref(\s*no|\s*id|\s*reference)?\.?$/i,
  /^ref\.?\s*no\.?\s*\/\s*cheque\s*no\.?$/i,
  /^reference(\s*(no|id|number))?\.?$/i,
  /^chq(\/|\s*)ref(\s*no)?\.?$/i,
  /^cheque(\s*(no|number))?\.?$/i,
  /^utr(\s*no|\s*number)?$/i,
  /^external\s*(id|ref)$/i,
  /^journal\s*no$/i,
];

const BALANCE_PATTERNS = [
  /^bal(ance)?(\s*(amount|amt))?\.?$/i,
  /^running\s*bal(ance)?\.?$/i,
  /^available\s*bal(ance)?\.?$/i,
  /^closing\s*bal(ance)?\.?$/i,
];

/**
 * Month name lookup table
 */
const MONTH_NAMES = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

/**
 * Quote-aware CSV Record Parser that handles delimiters and newlines inside quoted cells
 * (e.g., YONO SBI Excel/CSV exports with multi-line addresses, headers, and transaction details).
 */
function parseCsvRecords(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let current = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        current += '"';
        i += 2;
        continue;
      } else {
        inQuotes = !inQuotes;
        i++;
        continue;
      }
    }

    if (char === delimiter && !inQuotes) {
      row.push(current.trim());
      current = '';
      i++;
      continue;
    }

    if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      row.push(current.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      current = '';
      i++;
      continue;
    }

    current += char;
    i++;
  }

  // Flush final cell/row
  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

/**
 * Robust CSV Line Tokenizer (kept for single-line callers)
 */
function tokenizeCsvLine(line, delimiter = ',') {
  const parsed = parseCsvRecords(line, delimiter);
  return parsed.length > 0 ? parsed[0] : [];
}

/**
 * Strip currency tags like (INR), (Rs.), (USD), in INR from header names
 */
function stripHeaderCurrencyTags(header) {
  return String(header || '')
    .replace(/\((inr|rs\.?|usd|eur|gbp|₹|\$|€|£)\)/gi, ' ')
    .replace(/\b(in\s+)?(inr|rs\.?|usd|eur|gbp)\s*$/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Match a header name against a list of RegExp patterns
 */
function matchColumnHeader(header, patterns) {
  if (!header) return false;
  const clean = String(header).replace(/\s+/g, ' ').trim();
  if (patterns.some((pattern) => pattern.test(clean))) return true;
  const withoutCurrency = stripHeaderCurrencyTags(clean);
  if (withoutCurrency !== clean && patterns.some((pattern) => pattern.test(withoutCurrency))) {
    return true;
  }
  return false;
}

/**
 * Locate best matching column in headers
 */
function findColumn(headers, patterns) {
  // 1. Strict regex match (including currency-tag-stripped match)
  for (const h of headers) {
    if (matchColumnHeader(h, patterns)) {
      return h;
    }
  }

  // 2. Relaxed match: normalize header to alphanumeric words only
  // (e.g. "dr_amount" or "dr. amount" or "debit(rs.)")
  for (const h of headers) {
    const simplified = stripHeaderCurrencyTags(h)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (matchColumnHeader(simplified, patterns)) {
      return h;
    }
  }

  return null;
}

/**
 * Clean and parse numeric amount strings.
 */
function parseCleanAmount(rawVal) {
  if (rawVal === undefined || rawVal === null) return { amount: 0, flag: null };
  let str = String(rawVal).trim();
  if (!str || str === '-' || str === '--') return { amount: 0, flag: null };

  let flag = null;
  const lower = str.toLowerCase();

  if (lower.includes('cr') || lower.includes('credit')) {
    flag = 'CREDIT';
  } else if (lower.includes('dr') || lower.includes('debit')) {
    flag = 'DEBIT';
  }

  // Accounting parenthesis e.g. (1,250.00) => negative / debit
  let isNegative = false;
  if (/^\((.*)\)$/.test(str)) {
    isNegative = true;
    str = str.replace(/^\((.*)\)$/, '$1');
  } else if (str.startsWith('-')) {
    isNegative = true;
  }

  // Handle European comma/dot decimals e.g. "1.250,50"
  if (/^\d{1,3}(\.\d{3})*,\d{2}$/.test(str.replace(/[^0-9.,]/g, ''))) {
    str = str.replace(/\./g, '').replace(',', '.');
  }

  // Strip all currencies, non-digits, keep standard decimal point
  const cleanNumeric = str.replace(/[^0-9.]/g, '');
  const parsed = parseFloat(cleanNumeric);
  const finalVal = isNaN(parsed) ? 0 : parsed;

  return {
    amount: finalVal,
    isNegative,
    flag,
  };
}

/**
 * Parse varied date formats from Indian & Global bank statements
 */
function parseDateFlexible(dateStr) {
  if (!dateStr) return null;
  const str = String(dateStr).trim();
  if (!str) return null;

  // 1. ISO format: YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(str)) {
    const parts = str.split('T')[0].split('-');
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const date = new Date(Date.UTC(y, m, d));
    return isNaN(date.getTime()) ? null : date;
  }

  // 2. DD-MMM-YYYY or DD/MMM/YYYY or DD MMM YYYY (e.g. 03-Oct-2026, 15 Nov 2026)
  const dMmmY = str.match(/^(\d{1,2})[\/\-\s]+([a-zA-Z]{3,9})[\/\-\s]+(\d{2,4})/);
  if (dMmmY) {
    const day = parseInt(dMmmY[1], 10);
    const monthKey = dMmmY[2].toLowerCase().substring(0, 3);
    const month = MONTH_NAMES[monthKey];
    let year = parseInt(dMmmY[3], 10);
    if (year < 100) year += 2000;
    if (month !== undefined) {
      const date = new Date(Date.UTC(year, month, day));
      return isNaN(date.getTime()) ? null : date;
    }
  }

  // 3. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (Default standard for India/UK/Commonwealth)
  const dmyMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
  if (dmyMatch) {
    let day = parseInt(dmyMatch[1], 10);
    let month = parseInt(dmyMatch[2], 10) - 1;
    let year = parseInt(dmyMatch[3], 10);
    if (year < 100) year += 2000;

    // Detect if month > 12 (must be inverted or invalid)
    if (day > 12 && month >= 0 && month <= 11) {
      const date = new Date(Date.UTC(year, month, day));
      if (!isNaN(date.getTime())) return date;
    } else if (month > 11 && day <= 12) {
      const temp = day;
      day = month + 1;
      month = temp - 1;
      const date = new Date(Date.UTC(year, month, day));
      if (!isNaN(date.getTime())) return date;
    } else {
      const date = new Date(Date.UTC(year, month, day));
      if (!isNaN(date.getTime())) return date;
    }
  }

  // 4. Native JS date fallback
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Detect Delimiter (, ; \t |) outside quotes
 */
function detectDelimiter(sampleInput) {
  const text = Array.isArray(sampleInput) ? sampleInput.join('\n') : String(sampleInput || '');
  const delimiters = [',', ';', '\t', '|'];
  const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };

  let inQuotes = false;
  const limit = Math.min(text.length, 8192);
  for (let i = 0; i < limit; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && counts[ch] !== undefined) {
      counts[ch]++;
    }
  }

  let best = ',';
  let maxCount = 0;
  for (const [delim, count] of Object.entries(counts)) {
    if (count > maxCount) {
      maxCount = count;
      best = delim;
    }
  }
  return best;
}

/**
 * Normalize a header cell (collapse internal newlines/whitespace)
 */
function cleanHeaderCell(cell) {
  return String(cell || '').replace(/\s+/g, ' ').trim();
}

/**
 * Detect the actual transaction table header row from parsed CSV rows
 */
function findHeaderRowIndex(rows) {
  let bestIndex = 0;
  let highestScore = 0;

  for (let i = 0; i < Math.min(rows.length, 80); i++) {
    const cells = rows[i].map(cleanHeaderCell).filter(Boolean);
    if (cells.length < 2) continue;

    let hasDate = false;
    let hasMoney = false;
    let score = 0;

    for (const cell of cells) {
      if (matchColumnHeader(cell, DATE_PATTERNS)) {
        hasDate = true;
        score += 2;
      } else if (
        matchColumnHeader(cell, DEBIT_PATTERNS) ||
        matchColumnHeader(cell, CREDIT_PATTERNS) ||
        matchColumnHeader(cell, AMOUNT_PATTERNS)
      ) {
        hasMoney = true;
        score += 2;
      } else if (
        matchColumnHeader(cell, DESC_PATTERNS) ||
        matchColumnHeader(cell, BALANCE_PATTERNS) ||
        matchColumnHeader(cell, REF_PATTERNS) ||
        matchColumnHeader(cell, TYPE_PATTERNS)
      ) {
        score += 1;
      }
    }

    if (hasDate && hasMoney && score > highestScore) {
      highestScore = score;
      bestIndex = i;
    }
  }

  return highestScore >= 4 ? bestIndex : 0;
}

/**
 * Legacy helper kept for compatibility
 */
function findHeaderLineIndex(lines) {
  const rows = lines.map((l) => tokenizeCsvLine(l, detectDelimiter(lines)));
  return findHeaderRowIndex(rows);
}

/**
 * Filter out footer disclaimer rows
 */
function isFooterRow(rowValues) {
  const joined = rowValues.map((v) => String(v || '').trim()).join(' ').toLowerCase();
  if (!joined) return true;

  const footerPatterns = [
    '***generated through',
    'unless constituent notifies',
    'computer generated entries',
    'in your own interest',
    'please maintain minimum',
    'penal interest may be charged',
    'abbreviations are as under',
    'page count',
    'end of statement',
    'this is a system generated statement',
    'thank you for banking with us',
    'disclaimer:',
  ];

  return footerPatterns.some((pattern) => joined.includes(pattern));
}

/**
 * Universal Bank CSV Normalizer
 */
function normalizeCsvStatement(csvBufferOrString) {
  const content = Buffer.isBuffer(csvBufferOrString)
    ? csvBufferOrString.toString('utf8')
    : String(csvBufferOrString);

  // Clean BOM if present
  const cleanContent = content.charCodeAt(0) === 0xFEFF ? content.slice(1) : content;
  if (!cleanContent.trim()) {
    throw new Error('CSV content is empty.');
  }

  // 1. Detect Delimiter outside quotes and parse quote-aware CSV records
  const delimiter = detectDelimiter(cleanContent);
  const allRows = parseCsvRecords(cleanContent, delimiter);

  if (allRows.length === 0) {
    throw new Error('CSV content is empty.');
  }

  // 2. Locate Header row (skipping multi-line bank/customer preambles)
  const headerIdx = findHeaderRowIndex(allRows);
  const tableRows = allRows.slice(headerIdx);

  // 3. Normalize Header Row (collapse internal newlines in header cells like "Ref No/Cheque\nNo")
  const rawHeaders = tableRows[0];
  const headers = rawHeaders.map((h, i) => cleanHeaderCell(h) || `Column_${i + 1}`);

  if (headers.length === 0) {
    throw new Error('Could not parse any columns from the header line.');
  }

  // 4. Match Column Headers dynamically
  const dateHeader = findColumn(headers, DATE_PATTERNS);
  const descHeader = findColumn(headers, DESC_PATTERNS);
  const debitHeader = findColumn(headers, DEBIT_PATTERNS);
  const creditHeader = findColumn(headers, CREDIT_PATTERNS);
  const amountHeader = findColumn(headers, AMOUNT_PATTERNS);
  const typeHeader = findColumn(headers, TYPE_PATTERNS);
  const refHeader = findColumn(headers, REF_PATTERNS);
  const balanceHeader = findColumn(headers, BALANCE_PATTERNS);

  if (!dateHeader) {
    throw new Error(
      `Could not detect a Date column. Found headers: [${headers.join(', ')}]`
    );
  }

  const hasDebitCredit = Boolean(debitHeader || creditHeader);
  const hasAmount = Boolean(amountHeader);

  if (!hasDebitCredit && !hasAmount) {
    throw new Error(
      `Could not detect an Amount or Debit/Credit column. Found headers: [${headers.join(', ')}]`
    );
  }

  // Pre-check if single Amount column uses signed values (+ for credit, - for debit)
  let columnHasExplicitNegatives = false;
  if (amountHeader && !typeHeader) {
    const colIdx = headers.indexOf(amountHeader);
    for (let r = 1; r < tableRows.length; r++) {
      const rowVals = tableRows[r];
      if (colIdx !== -1 && rowVals[colIdx]) {
        const v = String(rowVals[colIdx]).trim();
        if (v.startsWith('-') || /^\(.*\)$/.test(v)) {
          columnHasExplicitNegatives = true;
          break;
        }
      }
    }
  }

  // 5. Parse Data Rows
  const normalizedRows = [];
  const errors = [];
  let totalDataLines = 0;

  for (let i = 1; i < tableRows.length; i++) {
    const values = tableRows[i];
    if (!values || values.every((v) => !String(v || '').trim())) continue;

    totalDataLines++;

    // Check footer / disclaimer
    if (isFooterRow(values)) {
      continue;
    }

    // Map into row object
    const rawRow = {};
    for (let hIdx = 0; hIdx < headers.length; hIdx++) {
      rawRow[headers[hIdx]] = values[hIdx] !== undefined ? values[hIdx] : '';
    }

    const rowNum = headerIdx + i + 1;
    const rawDate = rawRow[dateHeader];
    if (!rawDate || String(rawDate).trim() === '') {
      continue;
    }

    const parsedDate = parseDateFlexible(rawDate);
    if (!parsedDate) {
      // Check if this row was just metadata
      const hasAnyAmount =
        (debitHeader && parseCleanAmount(rawRow[debitHeader]).amount > 0) ||
        (creditHeader && parseCleanAmount(rawRow[creditHeader]).amount > 0) ||
        (amountHeader && parseCleanAmount(rawRow[amountHeader]).amount > 0);
      if (!hasAnyAmount) {
        continue;
      }
      errors.push({ row: rowNum, error: `Invalid date format: "${rawDate}"` });
      continue;
    }

    // Narration / Description (collapse embedded newlines from wrapped Excel/CSV cells)
    let rawDesc = descHeader ? rawRow[descHeader] : '';
    if (!rawDesc || !String(rawDesc).trim()) {
      // Fallback: search for any non-empty column that isn't date or number
      for (const h of headers) {
        if (h !== dateHeader && h !== debitHeader && h !== creditHeader && h !== amountHeader && h !== balanceHeader) {
          if (rawRow[h] && String(rawRow[h]).length > 2 && isNaN(Number(rawRow[h]))) {
            rawDesc = rawRow[h];
            break;
          }
        }
      }
    }

    if (!rawDesc || !String(rawDesc).trim()) {
      rawDesc = 'Imported Bank Transaction';
    }
    rawDesc = String(rawDesc).replace(/\s*\r?\n\s*/g, ' ').trim();

    // Determine Amount and Type (DEBIT vs CREDIT)
    let type = 'DEBIT';
    let finalAmount = 0;

    if (debitHeader && creditHeader) {
      const debitParsed = parseCleanAmount(rawRow[debitHeader]);
      const creditParsed = parseCleanAmount(rawRow[creditHeader]);

      if (debitParsed.amount > 0) {
        type = 'DEBIT';
        finalAmount = debitParsed.amount;
      } else if (creditParsed.amount > 0) {
        type = 'CREDIT';
        finalAmount = creditParsed.amount;
      } else {
        continue; // Skip zero line
      }
    } else if (debitHeader && !creditHeader) {
      const parsed = parseCleanAmount(rawRow[debitHeader]);
      finalAmount = parsed.amount;
      type = 'DEBIT';
    } else if (creditHeader && !debitHeader) {
      const parsed = parseCleanAmount(rawRow[creditHeader]);
      finalAmount = parsed.amount;
      type = 'CREDIT';
    } else if (amountHeader) {
      const parsed = parseCleanAmount(rawRow[amountHeader]);
      finalAmount = parsed.amount;

      if (finalAmount === 0) {
        continue;
      }

      if (typeHeader && rawRow[typeHeader]) {
        const tVal = String(rawRow[typeHeader]).toLowerCase().trim();
        if (tVal.includes('cr') || tVal.includes('credit') || tVal.includes('deposit') || tVal === 'c' || tVal.includes('in')) {
          type = 'CREDIT';
        } else {
          type = 'DEBIT';
        }
      } else if (parsed.flag) {
        type = parsed.flag;
      } else if (columnHasExplicitNegatives) {
        // If the column has explicit negative numbers, negative = DEBIT, positive = CREDIT
        type = parsed.isNegative ? 'DEBIT' : 'CREDIT';
      } else if (parsed.isNegative) {
        type = 'DEBIT';
      } else {
        const combined = `${rawDesc} ${rawRow[amountHeader]}`.toLowerCase();
        if (combined.includes(' cr') || combined.includes('credit') || combined.includes('deposit') || combined.includes('salary') || combined.includes('refund')) {
          type = 'CREDIT';
        } else {
          type = 'DEBIT';
        }
      }
    }

    // Reference ID
    let reference = refHeader && rawRow[refHeader] ? String(rawRow[refHeader]).trim() : null;
    if (reference === '-' || reference === '--') reference = null;

    // Balance
    let balance = null;
    if (balanceHeader && rawRow[balanceHeader]) {
      const bParsed = parseCleanAmount(rawRow[balanceHeader]);
      balance = bParsed.amount;
    }

    normalizedRows.push({
      rowNumber: rowNum,
      date: parsedDate,
      rawDate: String(rawDate).trim(),
      description: rawDesc,
      amount: finalAmount,
      type,
      reference,
      balance,
      rawRow,
    });
  }

  return {
    headers,
    detectedColumns: {
      date: dateHeader,
      description: descHeader,
      debit: debitHeader,
      credit: creditHeader,
      amount: amountHeader,
      type: typeHeader,
      reference: refHeader,
      balance: balanceHeader,
    },
    totalDetectedRows: totalDataLines,
    normalizedCount: normalizedRows.length,
    rows: normalizedRows,
    errors,
  };
}

module.exports = {
  normalizeCsvStatement,
  parseDateFlexible,
  parseCleanAmount,
  findHeaderLineIndex,
  detectDelimiter,
  tokenizeCsvLine,
};
