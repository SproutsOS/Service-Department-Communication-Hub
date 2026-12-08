import { ROStatus } from '../types';
import { ManagerLogStatus } from '../types/managerSpreadsheet';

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
