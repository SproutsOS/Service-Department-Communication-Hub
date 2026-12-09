import { RepairOrder, ROStatus } from '../types';
import { ManagerLogStatus, ManagerSpreadsheetRow, ManagerSubPartItem } from '../types/managerSpreadsheet';

export function normalizeRoKey(roNumber: string | undefined | null): string {
  return String(roNumber || '').trim().toLowerCase();
}

export function stripRoPrefix(roNumber: string | undefined | null): string {
  return String(roNumber || '')
    .trim()
    .toLowerCase()
    .replace(/^ro[-\s#]*/i, '')
    .replace(/^#/, '')
    .trim();
}

export function doRoNumbersMatch(a: string | undefined | null, b: string | undefined | null): boolean {
  const normA = normalizeRoKey(a);
  const normB = normalizeRoKey(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const strippedA = stripRoPrefix(normA);
  const strippedB = stripRoPrefix(normB);
  return Boolean(strippedA && strippedB && strippedA === strippedB);
}

/**
 * Maps a Master Dashboard / RO workflow status to a Service Manager Master Log status,
 * preserving specialized Master Log sub-statuses (like Vehicle Not Here, Pending Warranty Approval,
 * At Body Shop, Waiting on Payment) when they already belong to the same workflow stage.
 */
export function mapROStatusToMasterLogStatus(
  roStatus: ROStatus,
  existingLogStatus?: ManagerLogStatus | string
): ManagerLogStatus {
  switch (roStatus) {
    case 'WAITING_DIAGNOSTICS':
    case 'WAITING_DIAGNOSIS':
    case 'CREATED':
    case 'DISPATCHED':
      if (existingLogStatus === 'Vehicle Not Here') return 'Vehicle Not Here';
      return 'Dispatched';

    case 'IN_DIAG':
    case 'BEING_DIAGNOSED':
    case 'IN_BAY':
    case 'DIAG_PAUSED':
      return 'In Diag';

    case 'ESTIMATE_DONE':
    case 'GETTING_ESTIMATE':
    case 'WAITING_FOR_APPROVAL':
    case 'WAITING_APPROVAL':
      if (existingLogStatus === 'Pending Warranty Approval') return 'Pending Warranty Approval';
      return 'Pending Customer Approval';

    case 'PARTS_ORDERED':
    case 'WAITING_PARTS':
      return 'Waiting on Parts';

    case 'PARTS_IN_TO_TECH':
      return 'Parts In – Awaiting Tech';

    case 'APPROVED':
    case 'REPAIR_IN_PROGRESS':
    case 'IN_REPAIR':
      if (existingLogStatus === 'At Body Shop') return 'At Body Shop';
      return 'In Repair';

    case 'REPAIR_COMPLETE':
    case 'QC_TEST':
      return 'Finished';

    case 'READY_FOR_PICKUP':
      if (existingLogStatus === 'Waiting on Payment' || existingLogStatus === 'Waiting for Payment') {
        return existingLogStatus;
      }
      return 'Finished';

    case 'CLOSED':
    case 'COMPLETED':
      return 'Waiting on Payment';

    case 'DENIED':
      return 'Dispatched';

    default:
      return 'Dispatched';
  }
}

/**
 * Maps a Service Manager Master Log status back to the corresponding Master Dashboard RO status.
 */
export function mapMasterLogStatusToROStatus(logStatus: ManagerLogStatus | string): ROStatus {
  switch (logStatus) {
    case 'Dispatched':
    case 'Vehicle Not Here':
      return 'WAITING_DIAGNOSTICS';
    case 'In Diag':
      return 'IN_DIAG';
    case 'Pending Customer Approval':
    case 'Pending Warranty Approval':
      return 'WAITING_FOR_APPROVAL';
    case 'Waiting on Parts':
      return 'PARTS_ORDERED';
    case 'Parts In – Awaiting Tech':
      return 'PARTS_IN_TO_TECH';
    case 'At Body Shop':
    case 'In Repair':
      return 'REPAIR_IN_PROGRESS';
    case 'Finished':
    case 'Waiting on Payment':
    case 'Waiting for Payment':
      return 'READY_FOR_PICKUP';
    default:
      return 'WAITING_DIAGNOSTICS';
  }
}

function getLocalIsoDateString(isoTimestamp?: string): string {
  const d = isoTimestamp ? new Date(isoTimestamp) : new Date();
  if (isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatMasterLogEtaDate(raw?: string): string {
  if (!raw || raw === 'Pending' || raw === 'N/A') return raw || 'Pending';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-');
    return `${m}/${d}/${y}`;
  }
  if (trimmed.includes('T')) {
    const dateOnly = trimmed.split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) {
      const [y, m, d] = dateOnly.split('-');
      return `${m}/${d}/${y}`;
    }
  }
  return trimmed;
}

/**
 * Builds a complete Service Manager Master RO & Parts Log row from a Repair Order.
 */
export function buildMasterLogRowFromRO(ro: RepairOrder): ManagerSpreadsheetRow {
  const now = ro.createdAt || new Date().toISOString();
  const roDateStr = getLocalIsoDateString(now);

  const extractedParts: ManagerSubPartItem[] = [];
  if (Array.isArray(ro.parts) && ro.parts.length > 0) {
    ro.parts.forEach((p, idx) => {
      const etaStr = p.estimatedArrival ? formatMasterLogEtaDate(p.estimatedArrival) : 'Pending';
      const isRec = p.status === 'RECEIVED' || p.status === 'ISSUED_TO_TECH' || p.status === 'IN_STOCK';
      const orderDt = p.orderedAt ? getLocalIsoDateString(p.orderedAt) : roDateStr;
      extractedParts.push({
        id: p.id || `subpart_${ro.id}_${idx}`,
        partNumber: p.partNumber || `Part #${idx + 1}`,
        partDescription: p.description || p.name || '',
        quantity: p.quantity || 1,
        orderDate: orderDt,
        originalEta: etaStr,
        currentEta: etaStr,
        etaHistory: [
          {
            id: `eta_sub_${Date.now()}_${idx}`,
            etaDate: etaStr,
            updatedAt: now,
            updatedBy: 'System Auto-Import',
          },
        ],
        isPartsIn: isRec,
        partsInAt: isRec ? now : undefined,
        isAdvisorNotified: false,
      });
    });
  } else if (ro.quote?.partsItems && ro.quote.partsItems.length > 0) {
    ro.quote.partsItems.forEach((qp, idx) => {
      const etaRaw = (qp as unknown as { estimatedArrival?: string }).estimatedArrival;
      const etaStr = etaRaw ? formatMasterLogEtaDate(etaRaw) : 'Pending';
      extractedParts.push({
        id: qp.id || `subpart_quote_${ro.id}_${idx}`,
        partNumber: qp.partNumber || `Part #${idx + 1}`,
        partDescription: qp.description || '',
        quantity: qp.quantity || 1,
        orderDate: roDateStr,
        originalEta: etaStr,
        currentEta: etaStr,
        etaHistory: [
          {
            id: `eta_sub_q_${Date.now()}_${idx}`,
            etaDate: etaStr,
            updatedAt: now,
            updatedBy: 'System Auto-Import',
          },
        ],
        isPartsIn: false,
        isAdvisorNotified: false,
      });
    });
  }

  const firstPart = extractedParts[0];
  const concernsList =
    Array.isArray(ro.concerns) && ro.concerns.length > 0
      ? ro.concerns.map(c => c.trim()).filter(Boolean)
      : ro.primaryConcern?.trim()
      ? [ro.primaryConcern.trim()]
      : [];

  const initialLogStatus: ManagerLogStatus =
    (ro.status === 'WAITING_DIAGNOSTICS' || ro.status === 'WAITING_DIAGNOSIS' || ro.status === 'CREATED' || ro.status === 'DISPATCHED') && ro.techId
      ? 'In Diag'
      : mapROStatusToMasterLogStatus(ro.status);

  return {
    id: `mgr_log_${ro.id}_${Date.now()}`,
    roNumber: String(ro.id),
    roDate: roDateStr,
    customerName: ro.customerName || 'Customer',
    vin:
      (ro.vehicle?.vin || '').trim() ||
      `${ro.vehicle?.year || ''} ${ro.vehicle?.make || ''} ${ro.vehicle?.model || ''}`.trim(),
    assignedTechId: ro.techId || '',
    assignedTechName: ro.techName || 'Unassigned',
    status: initialLogStatus,
    partNumber: firstPart ? firstPart.partNumber : '',
    partDescription: firstPart ? firstPart.partDescription || '' : '',
    orderDate: firstPart?.orderDate || roDateStr,
    originalEta: firstPart ? firstPart.originalEta : '',
    currentEta: firstPart ? firstPart.currentEta : '',
    etaHistory: firstPart ? firstPart.etaHistory : [],
    isPartsIn: extractedParts.length > 0 && extractedParts.every(p => p.isPartsIn),
    partsInAt: extractedParts.length > 0 && extractedParts.every(p => p.isPartsIn) ? now : undefined,
    isAdvisorNotified: false,
    parts: extractedParts,
    notes:
      concernsList.length > 1
        ? concernsList.map((c, idx) => `${idx + 1}. ${c}`).join(' | ')
        : concernsList[0] || '',
    createdAt: now,
    updatedAt: now,
  };
}

