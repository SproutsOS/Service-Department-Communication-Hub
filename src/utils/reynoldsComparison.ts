import { ManagerSpreadsheetRow } from '../types/managerSpreadsheet';
import { RepairOrder } from '../types';

export interface ReynoldsReportRow {
  roNumber: string;
  cwi?: string;
  advisorCode?: string;
  dept?: string;
  make?: string;
  customerName: string;
  vin: string;
}

export interface ReynoldsReportSnapshot {
  fileName: string;
  uploadedAt: string;
  reportDate?: string;
  storeBranch?: string;
  totalListedCount?: number;
  rows: ReynoldsReportRow[];
}

export interface MatchedROItem {
  reynolds: ReynoldsReportRow;
  hubRow: ManagerSpreadsheetRow;
  vinMismatch: boolean;
  nameDiffers: boolean;
}

export interface ReynoldsOnlyItem {
  reynolds: ReynoldsReportRow;
  isDealerInternal: boolean;
  sameVinHubRows: ManagerSpreadsheetRow[];
  matchingShopTicket?: RepairOrder;
}

export interface HubOnlyItem {
  hubRow: ManagerSpreadsheetRow;
  sameVinReynoldsRows: ReynoldsReportRow[];
  isFiveDigitCounterTicket: boolean;
}

export interface VinCrossMatchGroup {
  vin: string;
  reynoldsRows: ReynoldsReportRow[];
  hubRows: ManagerSpreadsheetRow[];
}

export interface ReynoldsComparisonResult {
  totalReynolds: number;
  totalHubLog: number;
  matched: MatchedROItem[];
  inReynoldsOnly: ReynoldsOnlyItem[];
  inReynoldsOnlyCustomerCount: number;
  inReynoldsOnlyInternalCount: number;
  inHubOnly: HubOnlyItem[];
  vinCrossMatches: VinCrossMatchGroup[];
}

const normalizeRo = (ro: string | undefined): string =>
  (ro || '').trim().replace(/^#/, '').toUpperCase();

const normalizeVin = (vin: string | undefined): string =>
  (vin || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

const normalizeNameForCompare = (name: string | undefined): string =>
  (name || '')
    .toUpperCase()
    .replace(/\b(INC|LLC|CO|CORP|TRUST|CONSULTING|SERVICES?|AUTO)\b/g, '')
    .replace(/[^A-Z0-9]/g, '');

export function isDealerInternalCustomer(customerName: string): boolean {
  const upper = (customerName || '').toUpperCase();
  return upper.includes('WOOLWINE');
}

/**
 * Splits a single CSV/TSV line respecting double-quoted values.
 */
function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parses CSV, TSV, or pasted Reynolds Open RO table text on the client without needing AI.
 */
export function parseReynoldsTextOrCsv(rawText: string): {
  rows: ReynoldsReportRow[];
  reportDate?: string;
} {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { rows: [] };
  }

  // Detect delimiter from first 10 lines
  const sample = lines.slice(0, 10).join('\n');
  const tabCount = (sample.match(/\t/g) || []).length;
  const commaCount = (sample.match(/,/g) || []).length;
  const pipeCount = (sample.match(/\|/g) || []).length;

  let delimiter = ',';
  if (tabCount >= commaCount && tabCount >= pipeCount && tabCount > 0) {
    delimiter = '\t';
  } else if (pipeCount > commaCount && pipeCount > 0) {
    delimiter = '|';
  }

  // Locate header row if present
  let headerIdx = -1;
  let colMap = {
    ro: -1,
    cwi: -1,
    adv: -1,
    dept: -1,
    make: -1,
    customer: -1,
    vin: -1,
  };

  for (let i = 0; i < Math.min(lines.length, 20); i += 1) {
    const cols = splitDelimitedLine(lines[i], delimiter).map((c) => c.toLowerCase());
    const roCol = cols.findIndex((c) => /^(ro\s*#?|repair\s*order|ro\s*num(ber)?)$/.test(c));
    const custCol = cols.findIndex((c) => c.includes('customer') || c === 'name');
    const vinCol = cols.findIndex((c) => c === 'vin' || c.includes('vin'));

    if (roCol !== -1 && (custCol !== -1 || vinCol !== -1)) {
      headerIdx = i;
      colMap = {
        ro: roCol,
        cwi: cols.findIndex((c) => c === 'cwi' || c.includes('pay')),
        adv: cols.findIndex((c) => c.startsWith('adv')),
        dept: cols.findIndex((c) => c.startsWith('dept')),
        make: cols.findIndex((c) => c === 'make'),
        customer: custCol,
        vin: vinCol,
      };
      break;
    }
  }

  const parsedRows: ReynoldsReportRow[] = [];
  const startIdx = headerIdx !== -1 ? headerIdx + 1 : 0;

  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = splitDelimitedLine(lines[i], delimiter);
    if (cols.length < 2) continue;

    if (headerIdx !== -1) {
      const roRaw = cols[colMap.ro] || '';
      const roNum = normalizeRo(roRaw);
      if (!roNum || !/^\d{3,8}[A-Z0-9-]*$/.test(roNum)) continue;

      const customer = (colMap.customer !== -1 ? cols[colMap.customer] : '') || '';
      const vin = (colMap.vin !== -1 ? cols[colMap.vin] : '') || '';

      parsedRows.push({
        roNumber: roNum,
        cwi: colMap.cwi !== -1 ? cols[colMap.cwi] : '',
        advisorCode: colMap.adv !== -1 ? cols[colMap.adv] : '',
        dept: colMap.dept !== -1 ? cols[colMap.dept] : '',
        make: colMap.make !== -1 ? cols[colMap.make] : '',
        customerName: customer.trim(),
        vin: normalizeVin(vin),
      });
    } else {
      // Headerless heuristic fallback: find RO number & 17-char VIN in row
      const roCandidate = cols.find((c) => /^\d{4,7}$/.test(c.trim()));
      const vinCandidate = cols.find((c) => /^[A-HJ-NPR-Z0-9]{17}$/i.test(c.trim()));
      if (!roCandidate) continue;

      const remainingTextCols = cols.filter(
        (c) =>
          c !== roCandidate &&
          c !== vinCandidate &&
          c.trim().length > 2 &&
          !/^(CI|CWI|WI|C|W|I|Service|\d{4}|RAM|JE|DO|DT|CT|FT|CH|HO|FD|GM)$/i.test(c.trim())
      );

      parsedRows.push({
        roNumber: normalizeRo(roCandidate),
        customerName: (remainingTextCols[0] || '').trim(),
        vin: normalizeVin(vinCandidate || ''),
      });
    }
  }

  return { rows: parsedRows };
}

export function compareReynoldsToMasterLog(
  reynoldsRows: ReynoldsReportRow[],
  masterLogRows: ManagerSpreadsheetRow[],
  repairOrders: RepairOrder[] = []
): ReynoldsComparisonResult {
  // Deduplicate exact RO# rows in Reynolds input if a printout repeats headers/rows
  const reynoldsByRo = new Map<string, ReynoldsReportRow>();
  reynoldsRows.forEach((r) => {
    const key = normalizeRo(r.roNumber);
    if (!key) return;
    if (!reynoldsByRo.has(key)) {
      reynoldsByRo.set(key, {
        ...r,
        roNumber: r.roNumber.trim(),
        vin: normalizeVin(r.vin),
      });
    }
  });

  const hubByRo = new Map<string, ManagerSpreadsheetRow>();
  masterLogRows.forEach((row) => {
    const key = normalizeRo(row.roNumber);
    if (!key) return;
    if (!hubByRo.has(key)) {
      hubByRo.set(key, row);
    }
  });

  const shopRoById = new Map<string, RepairOrder>();
  repairOrders.forEach((ro) => {
    const key = normalizeRo(ro.id);
    if (key) shopRoById.set(key, ro);
  });

  // Index by VIN for cross-matching typos and duplicate tickets
  const hubByVin = new Map<string, ManagerSpreadsheetRow[]>();
  masterLogRows.forEach((row) => {
    const v = normalizeVin(row.vin);
    if (v.length >= 6) {
      const list = hubByVin.get(v) || [];
      list.push(row);
      hubByVin.set(v, list);
    }
  });

  const reynoldsByVin = new Map<string, ReynoldsReportRow[]>();
  Array.from(reynoldsByRo.values()).forEach((row) => {
    const v = normalizeVin(row.vin);
    if (v.length >= 6) {
      const list = reynoldsByVin.get(v) || [];
      list.push(row);
      reynoldsByVin.set(v, list);
    }
  });

  const matched: MatchedROItem[] = [];
  const inReynoldsOnly: ReynoldsOnlyItem[] = [];
  const inHubOnly: HubOnlyItem[] = [];

  Array.from(reynoldsByRo.entries()).forEach(([roKey, rRow]) => {
    const hubRow = hubByRo.get(roKey);
    if (hubRow) {
      const rVin = normalizeVin(rRow.vin);
      const hVin = normalizeVin(hubRow.vin);
      const vinMismatch = Boolean(rVin && hVin && rVin !== hVin);
      const nameDiffers =
        normalizeNameForCompare(rRow.customerName) !==
        normalizeNameForCompare(hubRow.customerName);
      matched.push({
        reynolds: rRow,
        hubRow,
        vinMismatch,
        nameDiffers,
      });
    } else {
      const rVin = normalizeVin(rRow.vin);
      const sameVinHubRows = (rVin ? hubByVin.get(rVin) || [] : []).filter(
        (h) => normalizeRo(h.roNumber) !== roKey
      );
      inReynoldsOnly.push({
        reynolds: rRow,
        isDealerInternal: isDealerInternalCustomer(rRow.customerName),
        sameVinHubRows,
        matchingShopTicket: shopRoById.get(roKey),
      });
    }
  });

  masterLogRows.forEach((hubRow) => {
    const roKey = normalizeRo(hubRow.roNumber);
    if (!roKey) return;
    if (!reynoldsByRo.has(roKey)) {
      const hVin = normalizeVin(hubRow.vin);
      const sameVinReynoldsRows = (hVin ? reynoldsByVin.get(hVin) || [] : []).filter(
        (r) => normalizeRo(r.roNumber) !== roKey
      );
      const isFiveDigitCounterTicket = /^1\d{4}$/.test(roKey);
      inHubOnly.push({
        hubRow,
        sameVinReynoldsRows,
        isFiveDigitCounterTicket,
      });
    }
  });

  // Collect VIN groups where multiple RO numbers share the same VIN
  const allVins = new Set<string>([...reynoldsByVin.keys(), ...hubByVin.keys()]);
  const vinCrossMatches: VinCrossMatchGroup[] = [];
  allVins.forEach((vin) => {
    const rList = reynoldsByVin.get(vin) || [];
    const hList = hubByVin.get(vin) || [];
    const distinctRos = new Set<string>([
      ...rList.map((r) => normalizeRo(r.roNumber)),
      ...hList.map((h) => normalizeRo(h.roNumber)),
    ]);
    if (distinctRos.size > 1) {
      vinCrossMatches.push({
        vin,
        reynoldsRows: rList,
        hubRows: hList,
      });
    }
  });

  return {
    totalReynolds: reynoldsByRo.size,
    totalHubLog: masterLogRows.length,
    matched,
    inReynoldsOnly,
    inReynoldsOnlyCustomerCount: inReynoldsOnly.filter((x) => !x.isDealerInternal).length,
    inReynoldsOnlyInternalCount: inReynoldsOnly.filter((x) => x.isDealerInternal).length,
    inHubOnly,
    vinCrossMatches,
  };
}
