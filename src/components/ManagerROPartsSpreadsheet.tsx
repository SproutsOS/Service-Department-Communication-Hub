import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  FileSpreadsheet, 
  Plus, 
  Search, 
  RefreshCw, 
  Clock, 
  CheckCircle2, 
  Bell, 
  History, 
  Trash2, 
  Download, 
  Printer, 
  X, 
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Wrench,
  AlertTriangle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Calendar,
  User,
  Package,
  Layers,
  Check,
  CheckSquare,
  Flag,
  MessageSquareText,
  Sparkles,
  FileWarning,
  GitCompare
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ManagerSpreadsheetRow, ManagerLogStatus, EtaHistoryEntry, ManagerSubPartItem } from '../types/managerSpreadsheet';
import { ManagerNotepadModal } from './ManagerNotepadModal';
import { CauseCorrectionStoryBox } from './CauseCorrectionStoryBox';
import { MissingOpenROsPrintModal } from './MissingOpenROsPrintModal';
import { ReynoldsComparisonModal } from './ReynoldsComparisonModal';
import { MasterLogBoardSyncModal } from './MasterLogBoardSyncModal';
import { ReynoldsReportRow } from '../utils/reynoldsComparison';
import { MissingOpenROAuditItem, MISSING_OPEN_ROS_DEC07 } from '../data/openRosAuditDec07';
import { printIsolatedDocument } from '../utils/printUtils';
import { 
  syncShopSettings, 
  subscribeToShopSettings,
  updateManagerSpreadsheetRowInCloud
} from '../lib/firestoreSync';
import { doRoNumbersMatch, mapROStatusToMasterLogStatus } from '../utils/statusSyncMapping';

const STORAGE_KEY_MANAGER_SPREADSHEET = 'dealership_service_manager_ro_parts_spreadsheet_v2';

const STATUS_OPTIONS: ManagerLogStatus[] = [
  'Dispatched',
  'In Diag',
  'Pending Customer Approval',
  'Pending Warranty Approval',
  'Waiting on Parts',
  'Parts In – Awaiting Tech',
  'Vehicle Not Here',
  'At Body Shop',
  'In Repair',
  'Finished',
  'Waiting on Payment'
];

export const getStatusBadgeStyle = (status: ManagerLogStatus | string): string => {
  switch (status) {
    case 'Dispatched':
      return 'bg-purple-100 text-purple-950 border-purple-400 font-extrabold';
    case 'In Diag': // Light Green
      return 'bg-green-100 text-green-950 border-green-300 font-extrabold';
    case 'Pending Customer Approval': // Blue
      return 'bg-blue-100 text-blue-950 border-blue-400 font-extrabold';
    case 'Pending Warranty Approval': // Medium Green
      return 'bg-emerald-600 text-white border-emerald-700 font-extrabold';
    case 'Waiting on Parts': // Light Red
      return 'bg-red-100 text-red-950 border-red-300 font-extrabold';
    case 'Parts In – Awaiting Tech': // Teal
      return 'bg-teal-100 text-teal-950 border-teal-400 font-extrabold';
    case 'Vehicle Not Here': // Cool Slate Gray
      return 'bg-slate-200 text-slate-900 border-slate-400 font-extrabold';
    case 'At Body Shop': // Bright Yellow
      return 'bg-yellow-100 text-yellow-950 border-yellow-400 font-extrabold';
    case 'In Repair': // Dark Blue
      return 'bg-blue-900 text-white border-blue-950 font-extrabold';
    case 'Finished': // Dark Green
      return 'bg-emerald-950 text-white border-emerald-900 font-extrabold';
    case 'Waiting on Payment': // Black
    case 'Waiting for Payment':
      return 'bg-black text-white border-slate-900 font-extrabold';
    default:
      return 'bg-slate-100 text-slate-800 border-slate-300 font-extrabold';
  }
};

export const formatEtaDisplayDate = (dateStr: string | undefined): string => {
  if (!dateStr || dateStr === 'Pending' || dateStr === 'N/A') return dateStr || 'Pending';
  const trimmed = dateStr.trim();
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
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    const y = parsed.getFullYear();
    return `${m}/${d}/${y}`;
  }
  return trimmed;
};

interface ManagerROPartsSpreadsheetProps {
  onBackToDashboard?: () => void;
}

export const ManagerROPartsSpreadsheet: React.FC<ManagerROPartsSpreadsheetProps> = ({ 
  onBackToDashboard 
}) => {
  const { repairOrders, users, setSelectedRO, currentUser, syncROStatusFromMasterLog } = useApp();

  const [isNotepadOpen, setIsNotepadOpen] = useState(false);
  const [isMissingAuditOpen, setIsMissingAuditOpen] = useState(false);
  const [isReynoldsCompareOpen, setIsReynoldsCompareOpen] = useState(false);
  const [storyModalRowId, setStoryModalRowId] = useState<string | null>(null);
  const [isSelectivePushOpen, setIsSelectivePushOpen] = useState(false);

  const technicians = useMemo(() => {
    return users.filter(u => u.role === 'TECHNICIAN' && !u.isDeactivated);
  }, [users]);

  // Main spreadsheet rows state
  const [rows, setRows] = useState<ManagerSpreadsheetRow[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_MANAGER_SPREADSHEET);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      const oldSaved = localStorage.getItem('dealership_service_manager_ro_parts_spreadsheet_v1');
      if (oldSaved) {
        const parsedOld = JSON.parse(oldSaved);
        if (Array.isArray(parsedOld)) return parsedOld;
      }
    } catch {
      // ignore
    }
    return [];
  });

  // Track expanded row IDs for multi-part sub-rows
  const [expandedRowIds, setExpandedRowIds] = useState<Set<string>>(new Set());

  const toggleRowExpand = (rowId: string) => {
    setExpandedRowIds(prev => {
      const next = new Set(prev);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  };

  const expandAllRows = () => {
    setExpandedRowIds(new Set(rows.map(r => r.id)));
  };

  const collapseAllRows = () => {
    setExpandedRowIds(new Set());
  };

  // Filter & Search states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ManagerLogStatus | 'ALL'>('ALL');
  const [partsInFilter, setPartsInFilter] = useState<'ALL' | 'PARTS_IN' | 'PARTS_WAITING'>('ALL');
  const [onlyTechFlagged, setOnlyTechFlagged] = useState(false);

  // Column Sorting state
  type SortField = 'roNumber' | 'roDate' | 'customerName' | 'assignedTechName' | 'status';
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [sortRefreshTick, setSortRefreshTick] = useState(0);
  const lastSortedRowOrderRef = useRef<string[]>([]);

  const handleToggleSort = (field: SortField) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDirection('asc');
    } else if (sortDirection === 'asc') {
      setSortDirection('desc');
    } else {
      setSortField(null);
      setSortDirection('asc');
    }
  };

  // ETA History Modal State
  const [etaModalTarget, setEtaModalTarget] = useState<{ rowId: string; subPartId?: string } | null>(null);
  const [newEtaInput, setNewEtaInput] = useState('');
  const [newEtaNote, setNewEtaNote] = useState('');

  // Toast alert
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [roUsedAlert, setRoUsedAlert] = useState<{
    rowId: string;
    roNumber: string;
    message: string;
    type: 'DUPLICATE_IN_LOG' | 'USED_IN_SYSTEM';
  } | null>(null);

  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Track active focused inputs, pending debounced patches, and in-flight saves so cloud snapshots never overwrite typing
  const activeFieldKeysRef = useRef<Set<string>>(new Set());
  const pendingRowPatchesRef = useRef<Map<string, Partial<ManagerSpreadsheetRow>>>(new Map());
  const rowFlushTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const inFlightRowSavesRef = useRef<Map<string, number>>(new Map());
  const dirtyFieldNamesRef = useRef<Map<string, Set<string>>>(new Map());
  const lastLocalEditAtRef = useRef<Map<string, number>>(new Map());
  const recentlyAddedRowsRef = useRef<Map<string, { row: ManagerSpreadsheetRow; addedAt: number }>>(new Map());
  const recentlyDeletedRowIdsRef = useRef<Map<string, number>>(new Map());
  const inFlightBulkSaveRef = useRef<number>(0);
  const lastBulkSaveAtRef = useRef<number>(0);
  const latestRowsRef = useRef<ManagerSpreadsheetRow[]>(rows);

  useEffect(() => {
    latestRowsRef.current = rows;
  }, [rows]);

  // Persist rows locally and sync to cloud
  const saveRows = useCallback((updatedRows: ManagerSpreadsheetRow[]) => {
    setRows(updatedRows);
    latestRowsRef.current = updatedRows;
    try {
      localStorage.setItem(STORAGE_KEY_MANAGER_SPREADSHEET, JSON.stringify(updatedRows));
    } catch {
      // ignore
    }
    inFlightBulkSaveRef.current += 1;
    lastBulkSaveAtRef.current = Date.now();
    Promise.resolve(syncShopSettings({ managerROPartsSpreadsheet: updatedRows })).finally(() => {
      inFlightBulkSaveRef.current = Math.max(0, inFlightBulkSaveRef.current - 1);
      lastBulkSaveAtRef.current = Date.now();
    });
  }, []);

  // Sync with Firestore cloud changes without clobbering locally edited or focused fields
  useEffect(() => {
    const unsubscribe = subscribeToShopSettings((settings) => {
      if (settings?.managerROPartsSpreadsheet && Array.isArray(settings.managerROPartsSpreadsheet)) {
        const incomingRows = settings.managerROPartsSpreadsheet as ManagerSpreadsheetRow[];
        const now = Date.now();
        if (inFlightBulkSaveRef.current > 0 || now - lastBulkSaveAtRef.current < 1200) {
          // Still merge carefully below so focused/pending fields win, and skip clobbering during active bulk save
        }

        setRows(prevRows => {
          const prevMap = new Map(prevRows.map(r => [r.id, r]));
          const seenIds = new Set<string>();
          const seenRoNumbers: string[] = [];

          const mergedRows: ManagerSpreadsheetRow[] = [];

          incomingRows.forEach(cloudRow => {
            const deletedAt = recentlyDeletedRowIdsRef.current.get(cloudRow.id);
            if (deletedAt && now - deletedAt < 5000) {
              return;
            }
            if (deletedAt && now - deletedAt >= 5000) {
              recentlyDeletedRowIdsRef.current.delete(cloudRow.id);
            }

            seenIds.add(cloudRow.id);
            if (cloudRow.roNumber) {
              seenRoNumbers.push(cloudRow.roNumber);
            }
            if (recentlyAddedRowsRef.current.has(cloudRow.id)) {
              recentlyAddedRowsRef.current.delete(cloudRow.id);
            }

            const localRow = prevMap.get(cloudRow.id);
            if (!localRow) {
              mergedRows.push(cloudRow);
              return;
            }

            const pendingPatch = pendingRowPatchesRef.current.get(cloudRow.id);
            const hasFlushTimer = rowFlushTimersRef.current.has(cloudRow.id);
            const isInFlight =
              (inFlightRowSavesRef.current.get(cloudRow.id) || 0) > 0 ||
              inFlightBulkSaveRef.current > 0;
            const lastEditAt = lastLocalEditAtRef.current.get(cloudRow.id) || 0;
            const hasRecentEdit = now - lastEditAt < 2500 || now - lastBulkSaveAtRef.current < 1500;

            const focusedFields: string[] = [];
            activeFieldKeysRef.current.forEach(key => {
              if (key.startsWith(`${cloudRow.id}:`)) {
                focusedFields.push(key.slice(cloudRow.id.length + 1));
              }
            });

            if (!pendingPatch && !hasFlushTimer && !isInFlight && focusedFields.length === 0 && !hasRecentEdit) {
              mergedRows.push(cloudRow);
              return;
            }

            const mergedRow: ManagerSpreadsheetRow = { ...cloudRow };
            if (pendingPatch) {
              Object.assign(mergedRow, pendingPatch);
            }
            const copyFieldFromLocal = (field: string) => {
              const key = field as keyof ManagerSpreadsheetRow;
              (mergedRow as unknown as Record<string, unknown>)[key] =
                (localRow as unknown as Record<string, unknown>)[key];
            };
            focusedFields.forEach(copyFieldFromLocal);
            if (isInFlight || hasRecentEdit) {
              const dirtyFields = dirtyFieldNamesRef.current.get(cloudRow.id);
              dirtyFields?.forEach(copyFieldFromLocal);
            }

            mergedRows.push(mergedRow);
          });

          // Preserve locally added rows (including newly created ROs) until Firestore echoes them back
          const prepended: ManagerSpreadsheetRow[] = [];
          const prependedIds = new Set<string>();
          recentlyAddedRowsRef.current.forEach((entry, addedId) => {
            const matchesCloudRo = entry.row.roNumber
              ? seenRoNumbers.some(roNum => doRoNumbersMatch(roNum, entry.row.roNumber))
              : false;
            if (seenIds.has(addedId) || matchesCloudRo || now - entry.addedAt >= 15000) {
              recentlyAddedRowsRef.current.delete(addedId);
            } else if (!recentlyDeletedRowIdsRef.current.has(addedId)) {
              prepended.push(prevMap.get(addedId) || entry.row);
              prependedIds.add(addedId);
            }
          });

          // Also preserve any auto-created RO row created in the last 30s not yet in Firestore snapshot
          prevRows.forEach(localRow => {
            if (seenIds.has(localRow.id) || prependedIds.has(localRow.id)) return;
            if (recentlyDeletedRowIdsRef.current.has(localRow.id)) return;
            const isAutoCreatedRoRow =
              String(localRow.id || '').startsWith('mgr_log_') &&
              !String(localRow.id || '').startsWith('mgr_log_manual_') &&
              !String(localRow.id || '').startsWith('mgr_log_reynolds_');
            if (!isAutoCreatedRoRow) return;
            const createdMs = new Date(localRow.createdAt || 0).getTime();
            const matchesCloudRo = localRow.roNumber
              ? seenRoNumbers.some(roNum => doRoNumbersMatch(roNum, localRow.roNumber))
              : false;
            if (!matchesCloudRo && !isNaN(createdMs) && now - createdMs < 30000) {
              prepended.push(localRow);
              prependedIds.add(localRow.id);
            }
          });

          const finalRows = prepended.length > 0 ? [...prepended, ...mergedRows] : mergedRows;
          latestRowsRef.current = finalRows;
          try {
            localStorage.setItem(STORAGE_KEY_MANAGER_SPREADSHEET, JSON.stringify(finalRows));
          } catch {
            // ignore
          }
          return finalRows;
        });
      }
    });
    return () => unsubscribe();
  }, []);

  // Immediately reflect newly created Repair Orders while Master Log is open
  useEffect(() => {
    const handleNewROAddedToMasterLog = (event: Event) => {
      const customEvt = event as CustomEvent<ManagerSpreadsheetRow>;
      const newRow = customEvt.detail;
      if (!newRow || !newRow.id) return;

      recentlyAddedRowsRef.current.set(newRow.id, { row: newRow, addedAt: Date.now() });
      setRows(prev => {
        if (
          prev.some(
            r => r.id === newRow.id || (newRow.roNumber && doRoNumbersMatch(r.roNumber, newRow.roNumber))
          )
        ) {
          return prev;
        }
        const next = [newRow, ...prev];
        latestRowsRef.current = next;
        try {
          localStorage.setItem(STORAGE_KEY_MANAGER_SPREADSHEET, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    };

    window.addEventListener('dealership-master-log-row-added', handleNewROAddedToMasterLog);
    return () => {
      window.removeEventListener('dealership-master-log-row-added', handleNewROAddedToMasterLog);
    };
  }, []);

  // Helper to construct normalized sub-parts list from an RO
  const extractSubPartsFromRO = (ro: typeof repairOrders[0]): ManagerSubPartItem[] => {
    const roPartsList: ManagerSubPartItem[] = [];

    if (Array.isArray(ro.parts) && ro.parts.length > 0) {
      ro.parts.forEach((p, idx) => {
        const etaStr = p.estimatedArrival ? formatEtaDisplayDate(p.estimatedArrival) : 'Pending';
        const isRec = p.status === 'RECEIVED' || p.status === 'ISSUED_TO_TECH' || p.status === 'IN_STOCK';
        const orderDt = p.orderedAt ? p.orderedAt.split('T')[0] : (ro.createdAt ? ro.createdAt.split('T')[0] : new Date().toISOString().split('T')[0]);
        roPartsList.push({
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
              updatedAt: new Date().toISOString(),
              updatedBy: 'System Auto-Import'
            }
          ],
          isPartsIn: isRec,
          partsInAt: isRec ? new Date().toISOString() : undefined,
          isAdvisorNotified: false
        });
      });
    }

    if (roPartsList.length === 0 && ro.quote?.partsItems && ro.quote.partsItems.length > 0) {
      ro.quote.partsItems.forEach((qp, idx) => {
        const etaStr = (qp as any).estimatedArrival ? formatEtaDisplayDate((qp as any).estimatedArrival) : 'Pending';
        const orderDt = ro.createdAt ? ro.createdAt.split('T')[0] : new Date().toISOString().split('T')[0];
        roPartsList.push({
          id: qp.id || `subpart_quote_${ro.id}_${idx}`,
          partNumber: qp.partNumber || `Part #${idx + 1}`,
          partDescription: qp.description || '',
          quantity: qp.quantity || 1,
          orderDate: orderDt,
          originalEta: etaStr,
          currentEta: etaStr,
          etaHistory: [
            {
              id: `eta_sub_q_${Date.now()}_${idx}`,
              etaDate: etaStr,
              updatedAt: new Date().toISOString(),
              updatedBy: 'System Auto-Import'
            }
          ],
          isPartsIn: false,
          isAdvisorNotified: false
        });
      });
    }

    return roPartsList;
  };

  // Auto-sync rows from active Repair Orders
  const handleSyncFromActiveROs = useCallback(() => {
    const activeROs = repairOrders.filter(r => r.status !== 'CLOSED' && r.status !== 'COMPLETED' && !r.isArchived);

    const newOrUpdatedRows: ManagerSpreadsheetRow[] = [...rows];

    activeROs.forEach(ro => {
      const existing = newOrUpdatedRows.find(r => doRoNumbersMatch(r.roNumber, ro.id));

      const mappedStatus: ManagerLogStatus =
        (ro.status === 'WAITING_DIAGNOSTICS' || ro.status === 'IN_DIAG') && ro.techId
          ? 'In Diag'
          : mapROStatusToMasterLogStatus(ro.status, existing?.status);

      const extractedParts = extractSubPartsFromRO(ro);
      const firstPart = extractedParts[0];

      if (!existing) {
        const roOpenedDate = ro.createdAt ? ro.createdAt.split('T')[0] : ((ro as any).dateOpened ? String((ro as any).dateOpened).split('T')[0] : new Date().toISOString().split('T')[0]);

        newOrUpdatedRows.unshift({
          id: `mgr_log_${ro.id}_${Date.now()}`,
          roNumber: String(ro.id),
          roDate: roOpenedDate,
          customerName: ro.customerName || 'Customer',
          vin: ro.vehicle?.vin || `${ro.vehicle?.year || ''} ${ro.vehicle?.make || ''} ${ro.vehicle?.model || ''}`.trim(),
          assignedTechId: ro.techId,
          assignedTechName: ro.techName || 'Unassigned',
          status: mappedStatus,
          partNumber: firstPart ? firstPart.partNumber : 'N/A',
          partDescription: firstPart ? firstPart.partDescription : '',
          orderDate: firstPart ? firstPart.orderDate : (ro.createdAt ? ro.createdAt.split('T')[0] : new Date().toISOString().split('T')[0]),
          originalEta: firstPart ? firstPart.originalEta : 'N/A',
          currentEta: firstPart ? firstPart.currentEta : 'N/A',
          etaHistory: firstPart ? firstPart.etaHistory : [],
          isPartsIn: extractedParts.length > 0 && extractedParts.every(p => p.isPartsIn),
          partsInAt: extractedParts.some(p => p.partsInAt) ? new Date().toISOString() : undefined,
          isAdvisorNotified: false,
          parts: extractedParts,
          notes: ro.primaryConcern || '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      }
    });

    saveRows(newOrUpdatedRows);
    triggerToast(`✓ Synchronized with active Repair Orders (${activeROs.length} open tickets)`);
  }, [repairOrders, rows, saveRows]);

  // Initial population if empty
  useEffect(() => {
    if (rows.length === 0 && repairOrders.length > 0) {
      handleSyncFromActiveROs();
    }
  }, [rows.length, repairOrders.length, handleSyncFromActiveROs]);

  // Add manual new RO row
  const handleAddManualRow = () => {
    const todayDt = new Date().toISOString().split('T')[0];
    const newSubPart: ManagerSubPartItem = {
      id: `subpart_init_${Date.now()}`,
      partNumber: '',
      partDescription: '',
      quantity: undefined,
      orderDate: todayDt,
      originalEta: '',
      currentEta: '',
      etaHistory: [],
      isPartsIn: false,
      isAdvisorNotified: false
    };

    const newRow: ManagerSpreadsheetRow = {
      id: `mgr_log_manual_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      roNumber: '',
      roDate: todayDt,
      customerName: '',
      vin: '',
      assignedTechId: '',
      assignedTechName: 'Unassigned',
      status: 'Dispatched',
      partNumber: '',
      partDescription: '',
      orderDate: todayDt,
      originalEta: '',
      currentEta: '',
      etaHistory: [],
      isPartsIn: false,
      isAdvisorNotified: false,
      parts: [newSubPart],
      notes: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    recentlyAddedRowsRef.current.set(newRow.id, { row: newRow, addedAt: Date.now() });
    saveRows([newRow, ...rows]);
    setExpandedRowIds(prev => new Set([...prev, newRow.id]));
    triggerToast('Added new custom RO log entry');
  };

  const stillMissingAuditCount = useMemo(() => {
    const existingSet = new Set(rows.map(r => (r.roNumber || '').trim().toLowerCase()).filter(Boolean));
    return MISSING_OPEN_ROS_DEC07.filter(item => !existingSet.has(item.roNumber.trim().toLowerCase())).length;
  }, [rows]);

  const handleAddFromMissingAudit = (item: MissingOpenROAuditItem) => {
    const normRo = item.roNumber.trim().toLowerCase();
    if (rows.some(r => (r.roNumber || '').trim().toLowerCase() === normRo)) {
      triggerToast(`RO #${item.roNumber} is already in the Master Log`);
      return;
    }

    const todayDt = new Date().toISOString().split('T')[0];
    const newRow: ManagerSpreadsheetRow = {
      id: `mgr_log_manual_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      roNumber: item.roNumber,
      roDate: todayDt,
      customerName: item.customerName,
      vin: item.vin,
      assignedTechId: '',
      assignedTechName: 'Unassigned',
      status: 'Dispatched',
      partNumber: '',
      partDescription: '',
      orderDate: todayDt,
      originalEta: '',
      currentEta: '',
      etaHistory: [],
      isPartsIn: false,
      isAdvisorNotified: false,
      parts: [],
      notes: item.auditNote ? `${item.make} (${item.cwi}) — ${item.auditNote}` : `${item.make} (${item.cwi})`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    recentlyAddedRowsRef.current.set(newRow.id, { row: newRow, addedAt: Date.now() });
    saveRows([newRow, ...rows]);
    triggerToast(`✓ Added RO #${item.roNumber} (${item.customerName}) to Master Log`);
  };

  const handleAddBulkFromReynolds = (items: ReynoldsReportRow[]) => {
    const existingSet = new Set(
      rows.map((r) => (r.roNumber || '').trim().toLowerCase()).filter(Boolean)
    );
    const todayDt = new Date().toISOString().split('T')[0];
    const nowIso = new Date().toISOString();

    const newRows: ManagerSpreadsheetRow[] = [];
    items.forEach((item, idx) => {
      const norm = item.roNumber.trim().toLowerCase();
      if (!norm || existingSet.has(norm)) return;
      existingSet.add(norm);

      const newRow: ManagerSpreadsheetRow = {
        id: `mgr_log_reynolds_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
        roNumber: item.roNumber.trim(),
        roDate: todayDt,
        customerName: item.customerName || '',
        vin: item.vin || '',
        assignedTechId: '',
        assignedTechName: 'Unassigned',
        status: 'Dispatched',
        partNumber: '',
        partDescription: '',
        orderDate: todayDt,
        originalEta: '',
        currentEta: '',
        etaHistory: [],
        isPartsIn: false,
        isAdvisorNotified: false,
        parts: [],
        notes: [item.make, item.cwi ? `(${item.cwi})` : '', item.advisorCode ? `Adv ${item.advisorCode}` : '']
          .filter(Boolean)
          .join(' '),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      recentlyAddedRowsRef.current.set(newRow.id, { row: newRow, addedAt: Date.now() });
      newRows.push(newRow);
    });

    if (newRows.length === 0) {
      triggerToast('All selected Reynolds ROs are already in the Master Log');
      return;
    }

    saveRows([...newRows, ...rows]);
    triggerToast(`✓ Added ${newRows.length} RO${newRows.length === 1 ? '' : 's'} from Reynolds to Master Log`);
  };

  const handleRemoveRowDirect = (rowId: string, roNum: string) => {
    recentlyDeletedRowIdsRef.current.set(rowId, Date.now());
    recentlyAddedRowsRef.current.delete(rowId);
    pendingRowPatchesRef.current.delete(rowId);
    const timer = rowFlushTimersRef.current.get(rowId);
    if (timer) {
      clearTimeout(timer);
      rowFlushTimersRef.current.delete(rowId);
    }
    saveRows(rows.filter((r) => r.id !== rowId));
    triggerToast(`Removed RO #${roNum} from Master Log`);
  };

  // Add a sub-part line item to a row
  const handleAddSubPart = (rowId: string) => {
    const todayDt = new Date().toISOString().split('T')[0];
    const updated = rows.map(r => {
      if (r.id !== rowId) return r;
      const currentParts = r.parts || [];

      const newSubPart: ManagerSubPartItem = {
        id: `subpart_add_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        partNumber: '',
        partDescription: '',
        quantity: undefined,
        orderDate: todayDt,
        originalEta: '',
        currentEta: '',
        etaHistory: [],
        isPartsIn: false,
        isAdvisorNotified: false
      };

      return {
        ...r,
        parts: [...currentParts, newSubPart],
        updatedAt: new Date().toISOString()
      };
    });

    const dirtySet = dirtyFieldNamesRef.current.get(rowId) || new Set<string>();
    dirtySet.add('parts');
    dirtyFieldNamesRef.current.set(rowId, dirtySet);
    lastLocalEditAtRef.current.set(rowId, Date.now());
    saveRows(updated);
    setExpandedRowIds(prev => new Set([...prev, rowId]));
    triggerToast('Added part line item');
  };

  // Check if an RO# has already been used in another log row or existing shop ticket
  const checkRoNumberUsage = useCallback((rowId: string, rawRoNumber: string) => {
    const trimmed = rawRoNumber.trim();
    const norm = trimmed.toLowerCase();
    if (!norm) {
      setRoUsedAlert(prev => (prev?.rowId === rowId ? null : prev));
      return;
    }

    const otherRowMatch = rows.find(
      r => r.id !== rowId && r.roNumber.trim().toLowerCase() === norm
    );
    if (otherRowMatch) {
      setRoUsedAlert({
        rowId,
        roNumber: trimmed,
        message: `RO# ${trimmed} is already used in this log${otherRowMatch.customerName ? ` for ${otherRowMatch.customerName}` : ''}.`,
        type: 'DUPLICATE_IN_LOG',
      });
      return;
    }

    const systemRO = repairOrders.find(
      ro => String(ro.id).trim().toLowerCase() === norm
    );
    const isSyncedSelf = systemRO && rowId.startsWith(`mgr_log_${systemRO.id}_`);
    if (systemRO && !isSyncedSelf) {
      setRoUsedAlert({
        rowId,
        roNumber: trimmed,
        message: `RO# ${trimmed} was already used on a shop Repair Order (${systemRO.customerName || 'Customer'} — ${systemRO.status}).`,
        type: 'USED_IN_SYSTEM',
      });
      return;
    }

    setRoUsedAlert(prev => (prev?.rowId === rowId ? null : prev));
  }, [rows, repairOrders]);

  // Flush queued debounced patches for a single row to Firestore
  const flushRowPatchesToCloud = useCallback(async (rowId: string): Promise<void> => {
    const existingTimer = rowFlushTimersRef.current.get(rowId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      rowFlushTimersRef.current.delete(rowId);
    }

    const patch = pendingRowPatchesRef.current.get(rowId);
    if (!patch || Object.keys(patch).length === 0) return;
    pendingRowPatchesRef.current.delete(rowId);

    const nowIso = new Date().toISOString();
    const prevInFlight = inFlightRowSavesRef.current.get(rowId) || 0;
    inFlightRowSavesRef.current.set(rowId, prevInFlight + 1);
    lastLocalEditAtRef.current.set(rowId, Date.now());

    try {
      const ok = await updateManagerSpreadsheetRowInCloud(rowId, { ...patch, updatedAt: nowIso });
      if (!ok) {
        await syncShopSettings({ managerROPartsSpreadsheet: latestRowsRef.current });
      }
    } finally {
      const currInFlight = inFlightRowSavesRef.current.get(rowId) || 1;
      const nextInFlight = Math.max(0, currInFlight - 1);
      if (nextInFlight === 0) {
        inFlightRowSavesRef.current.delete(rowId);
      } else {
        inFlightRowSavesRef.current.set(rowId, nextInFlight);
      }
      lastLocalEditAtRef.current.set(rowId, Date.now());
    }
  }, []);

  // Flush all pending row edits if component unmounts
  useEffect(() => {
    return () => {
      rowFlushTimersRef.current.forEach((timer) => clearTimeout(timer));
      rowFlushTimersRef.current.clear();
      Array.from(pendingRowPatchesRef.current.keys()).forEach((rowId) => {
        flushRowPatchesToCloud(rowId);
      });
    };
  }, [flushRowPatchesToCloud]);

  const markFieldFocus = (rowId: string, fieldKey: string) => {
    activeFieldKeysRef.current.add(`${rowId}:${fieldKey}`);
  };

  const markFieldBlur = (rowId: string, fieldKey: string) => {
    activeFieldKeysRef.current.delete(`${rowId}:${fieldKey}`);
    flushRowPatchesToCloud(rowId);
    if (sortField && fieldKey === sortField) {
      setSortRefreshTick(t => t + 1);
    }
  };

  // Immediate top-level field update (dropdowns, toggles, StoryBox commits)
  const handleUpdateField = (rowId: string, updates: Partial<ManagerSpreadsheetRow>): Promise<void> => {
    if (updates.roNumber !== undefined) {
      checkRoNumberUsage(rowId, updates.roNumber);
    }

    const previousRow = latestRowsRef.current.find(r => r.id === rowId);
    const effectiveRoNumber = updates.roNumber !== undefined ? updates.roNumber : previousRow?.roNumber;

    const now = new Date().toISOString();
    const updated = latestRowsRef.current.map(r => {
      if (r.id !== rowId) return r;
      return {
        ...r,
        ...updates,
        updatedAt: now,
      };
    });

    setRows(updated);
    latestRowsRef.current = updated;
    try {
      localStorage.setItem(STORAGE_KEY_MANAGER_SPREADSHEET, JSON.stringify(updated));
    } catch {
      // ignore
    }

    if (updates.status !== undefined && effectiveRoNumber && previousRow?.status !== updates.status) {
      syncROStatusFromMasterLog(effectiveRoNumber, updates.status);
    }

    const existingPending = pendingRowPatchesRef.current.get(rowId) || {};
    pendingRowPatchesRef.current.set(rowId, { ...existingPending, ...updates });
    const dirtySet = dirtyFieldNamesRef.current.get(rowId) || new Set<string>();
    Object.keys(updates).forEach(k => dirtySet.add(k));
    dirtyFieldNamesRef.current.set(rowId, dirtySet);
    lastLocalEditAtRef.current.set(rowId, Date.now());
    return flushRowPatchesToCloud(rowId);
  };

  // Smooth debounced typing update for text/date inputs (updates UI instantly, saves to cloud on pause/blur)
  const handleTypingField = (rowId: string, fieldKey: string, updates: Partial<ManagerSpreadsheetRow>) => {
    if (updates.roNumber !== undefined) {
      checkRoNumberUsage(rowId, updates.roNumber);
    }

    const nowIso = new Date().toISOString();
    const updated = latestRowsRef.current.map(r => {
      if (r.id !== rowId) return r;
      return {
        ...r,
        ...updates,
        updatedAt: nowIso,
      };
    });

    setRows(updated);
    latestRowsRef.current = updated;
    try {
      localStorage.setItem(STORAGE_KEY_MANAGER_SPREADSHEET, JSON.stringify(updated));
    } catch {
      // ignore
    }

    const existingPending = pendingRowPatchesRef.current.get(rowId) || {};
    pendingRowPatchesRef.current.set(rowId, { ...existingPending, ...updates });

    const dirtySet = dirtyFieldNamesRef.current.get(rowId) || new Set<string>();
    dirtySet.add(fieldKey);
    dirtyFieldNamesRef.current.set(rowId, dirtySet);
    lastLocalEditAtRef.current.set(rowId, Date.now());

    const existingTimer = rowFlushTimersRef.current.get(rowId);
    if (existingTimer) clearTimeout(existingTimer);
    rowFlushTimersRef.current.set(
      rowId,
      setTimeout(() => {
        flushRowPatchesToCloud(rowId);
      }, 500)
    );
  };

  // Update a specific sub-part item with smooth debounced cloud sync
  const handleUpdateSubPart = (rowId: string, partId: string, updates: Partial<ManagerSubPartItem>) => {
    let nextPartsList: ManagerSubPartItem[] = [];
    let nextAllPartsIn = false;
    let nextAllNotified = false;
    const nowIso = new Date().toISOString();

    const updated = latestRowsRef.current.map(r => {
      if (r.id !== rowId) return r;
      const partsList = (r.parts || []).map(p => {
        if (p.id !== partId) return p;
        return { ...p, ...updates };
      });

      const allPartsIn = partsList.length > 0 && partsList.every(p => p.isPartsIn);
      const allNotified = partsList.length > 0 && partsList.every(p => p.isAdvisorNotified);
      nextPartsList = partsList;
      nextAllPartsIn = allPartsIn;
      nextAllNotified = allNotified;

      return {
        ...r,
        parts: partsList,
        isPartsIn: allPartsIn,
        isAdvisorNotified: allNotified,
        updatedAt: nowIso
      };
    });

    setRows(updated);
    latestRowsRef.current = updated;
    try {
      localStorage.setItem(STORAGE_KEY_MANAGER_SPREADSHEET, JSON.stringify(updated));
    } catch {
      // ignore
    }

    const existingPending = pendingRowPatchesRef.current.get(rowId) || {};
    pendingRowPatchesRef.current.set(rowId, {
      ...existingPending,
      parts: nextPartsList,
      isPartsIn: nextAllPartsIn,
      isAdvisorNotified: nextAllNotified
    });

    const dirtySet = dirtyFieldNamesRef.current.get(rowId) || new Set<string>();
    dirtySet.add('parts');
    dirtySet.add('isPartsIn');
    dirtySet.add('isAdvisorNotified');
    dirtyFieldNamesRef.current.set(rowId, dirtySet);
    lastLocalEditAtRef.current.set(rowId, Date.now());

    const existingTimer = rowFlushTimersRef.current.get(rowId);
    if (existingTimer) clearTimeout(existingTimer);
    rowFlushTimersRef.current.set(
      rowId,
      setTimeout(() => {
        flushRowPatchesToCloud(rowId);
      }, 500)
    );
  };

  // Toggle Parts In on parent (toggles all sub-parts)
  const handleTogglePartsInParent = (rowId: string) => {
    const updated = rows.map(r => {
      if (r.id !== rowId) return r;
      const nextState = !r.isPartsIn;
      const now = new Date().toISOString();
      const updatedParts = (r.parts || []).map(p => ({
        ...p,
        isPartsIn: nextState,
        partsInAt: nextState ? now : undefined
      }));

      return {
        ...r,
        isPartsIn: nextState,
        partsInAt: nextState ? now : undefined,
        parts: updatedParts,
        updatedAt: now,
      };
    });
    saveRows(updated);
  };

  // Toggle Parts In on individual sub-part
  const handleToggleSubPartPartsIn = (rowId: string, partId: string) => {
    const updated = rows.map(r => {
      if (r.id !== rowId) return r;
      const now = new Date().toISOString();
      const partsList = (r.parts || []).map(p => {
        if (p.id !== partId) return p;
        const nextState = !p.isPartsIn;
        return {
          ...p,
          isPartsIn: nextState,
          partsInAt: nextState ? now : undefined
        };
      });

      const allPartsIn = partsList.length > 0 && partsList.every(p => p.isPartsIn);

      return {
        ...r,
        parts: partsList,
        isPartsIn: allPartsIn,
        partsInAt: allPartsIn ? now : (r.partsInAt || undefined),
        updatedAt: now
      };
    });
    saveRows(updated);
  };

  // Toggle Advisor Notified on parent (toggles all sub-parts)
  const handleToggleAdvisorNotifiedParent = (rowId: string) => {
    const updated = rows.map(r => {
      if (r.id !== rowId) return r;
      const nextState = !r.isAdvisorNotified;
      const now = new Date().toISOString();
      const updatedParts = (r.parts || []).map(p => ({
        ...p,
        isAdvisorNotified: nextState,
        advisorNotifiedAt: nextState ? now : undefined
      }));

      return {
        ...r,
        isAdvisorNotified: nextState,
        advisorNotifiedAt: nextState ? now : undefined,
        parts: updatedParts,
        updatedAt: now,
      };
    });
    saveRows(updated);
  };

  // Toggle Advisor Notified on individual sub-part
  const handleToggleSubPartAdvisorNotified = (rowId: string, partId: string) => {
    const updated = rows.map(r => {
      if (r.id !== rowId) return r;
      const now = new Date().toISOString();
      const partsList = (r.parts || []).map(p => {
        if (p.id !== partId) return p;
        const nextState = !p.isAdvisorNotified;
        return {
          ...p,
          isAdvisorNotified: nextState,
          advisorNotifiedAt: nextState ? now : undefined
        };
      });

      const allNotified = partsList.length > 0 && partsList.every(p => p.isAdvisorNotified);

      return {
        ...r,
        parts: partsList,
        isAdvisorNotified: allNotified,
        advisorNotifiedAt: allNotified ? now : (r.advisorNotifiedAt || undefined),
        updatedAt: now
      };
    });
    saveRows(updated);
  };

  // Delete sub-part
  const handleDeleteSubPart = (rowId: string, partId: string) => {
    const updated = rows.map(r => {
      if (r.id !== rowId) return r;
      const partsList = (r.parts || []).filter(p => p.id !== partId);
      return {
        ...r,
        parts: partsList,
        updatedAt: new Date().toISOString()
      };
    });
    saveRows(updated);
    triggerToast('Removed part line item');
  };

  // Delete whole row
  const handleDeleteRow = (rowId: string, roNum: string) => {
    if (confirm(`Remove entry for ${roNum} from Manager Spreadsheet?`)) {
      recentlyDeletedRowIdsRef.current.set(rowId, Date.now());
      recentlyAddedRowsRef.current.delete(rowId);
      pendingRowPatchesRef.current.delete(rowId);
      const timer = rowFlushTimersRef.current.get(rowId);
      if (timer) {
        clearTimeout(timer);
        rowFlushTimersRef.current.delete(rowId);
      }
      saveRows(rows.filter(r => r.id !== rowId));
      setRoUsedAlert(prev =>
        prev && (prev.rowId === rowId || prev.roNumber.trim().toLowerCase() === roNum.trim().toLowerCase())
          ? null
          : prev
      );
      triggerToast(`Removed entry ${roNum}`);
    }
  };

  // Add revised ETA entry in history trail
  const handleAddEtaRevision = () => {
    if (!etaModalTarget) return;
    const rawVal = newEtaInput.trim();
    if (!rawVal) return;
    const dateVal = formatEtaDisplayDate(rawVal);

    const { rowId, subPartId } = etaModalTarget;

    const updated = rows.map(r => {
      if (r.id !== rowId) return r;

      if (subPartId && r.parts && r.parts.length > 0) {
        const partsList = r.parts.map(p => {
          if (p.id !== subPartId) return p;
          const newEntry: EtaHistoryEntry = {
            id: `eta_rev_${Date.now()}`,
            etaDate: dateVal,
            updatedAt: new Date().toISOString(),
            updatedBy: 'Service Manager',
            note: newEtaNote.trim() || undefined
          };
          const history = [...(p.etaHistory || []), newEntry];
          const origEta = p.originalEta && p.originalEta !== 'Pending' ? p.originalEta : dateVal;
          return {
            ...p,
            originalEta: origEta,
            currentEta: dateVal,
            etaHistory: history
          };
        });
        return {
          ...r,
          parts: partsList,
          updatedAt: new Date().toISOString()
        };
      }

      const newEntry: EtaHistoryEntry = {
        id: `eta_rev_${Date.now()}`,
        etaDate: dateVal,
        updatedAt: new Date().toISOString(),
        updatedBy: 'Service Manager',
        note: newEtaNote.trim() || undefined
      };
      const history = [...(r.etaHistory || []), newEntry];
      const origEta = r.originalEta && r.originalEta !== 'Pending' ? r.originalEta : dateVal;

      return {
        ...r,
        originalEta: origEta,
        currentEta: dateVal,
        etaHistory: history,
        updatedAt: new Date().toISOString(),
      };
    });

    saveRows(updated);
    setNewEtaInput('');
    setNewEtaNote('');
    triggerToast(`✓ Updated ETA to ${dateVal} (recorded in history trail)`);
  };

  // Detect duplicate RO#s across log rows and manually entered RO#s that already exist in shop tickets
  const roUsageMap = useMemo(() => {
    const counts = new Map<string, ManagerSpreadsheetRow[]>();
    rows.forEach(r => {
      const key = r.roNumber.trim().toLowerCase();
      if (!key) return;
      const list = counts.get(key) || [];
      list.push(r);
      counts.set(key, list);
    });

    const warnings = new Map<string, { type: 'DUPLICATE_IN_LOG' | 'USED_IN_SYSTEM'; message: string }>();
    rows.forEach(r => {
      const trimmed = r.roNumber.trim();
      const key = trimmed.toLowerCase();
      if (!key) return;

      const matchesInLog = counts.get(key) || [];
      if (matchesInLog.length > 1) {
        const others = matchesInLog
          .filter(o => o.id !== r.id)
          .map(o => o.customerName || 'Another entry')
          .join(', ');
        warnings.set(r.id, {
          type: 'DUPLICATE_IN_LOG',
          message: `Duplicate RO# ${trimmed} — already used in this log (${others})`,
        });
        return;
      }

      const systemRO = repairOrders.find(ro => String(ro.id).trim().toLowerCase() === key);
      const isSyncedSelf = systemRO && r.id.startsWith(`mgr_log_${systemRO.id}_`);
      if (systemRO && !isSyncedSelf) {
        warnings.set(r.id, {
          type: 'USED_IN_SYSTEM',
          message: `RO# ${trimmed} already used in shop ticket (${systemRO.customerName || 'Customer'} — ${systemRO.status})`,
        });
      }
    });

    return warnings;
  }, [rows, repairOrders]);

  const techFlaggedCount = useMemo(
    () => rows.filter(r => Boolean(r.techNeedsAttention)).length,
    [rows]
  );

  // Filtered & sorted rows
  const filteredRows = useMemo(() => {
    const filtered = rows.filter(r => {
      if (onlyTechFlagged && !r.techNeedsAttention) {
        return false;
      }
      if (statusFilter !== 'ALL') {
        const matches = r.status === statusFilter || 
          (statusFilter === 'Waiting on Payment' && (r.status as string) === 'Waiting for Payment');
        if (!matches) return false;
      }
      const validParts = r.parts || [];
      const hasPartsIn = validParts.some(p => p.isPartsIn);

      if (partsInFilter === 'PARTS_IN' && !hasPartsIn) return false;
      if (partsInFilter === 'PARTS_WAITING' && hasPartsIn) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();

      const partsMatch = validParts.some(p => 
        p.partNumber.toLowerCase().includes(q) ||
        (p.partDescription && p.partDescription.toLowerCase().includes(q))
      );

      return (
        r.roNumber.toLowerCase().includes(q) ||
        (r.roDate && r.roDate.toLowerCase().includes(q)) ||
        r.customerName.toLowerCase().includes(q) ||
        r.vin.toLowerCase().includes(q) ||
        (r.assignedTechName && r.assignedTechName.toLowerCase().includes(q)) ||
        (r.partNumber && r.partNumber !== 'N/A' && r.partNumber.toLowerCase().includes(q)) ||
        (r.partDescription && r.partDescription.toLowerCase().includes(q)) ||
        partsMatch ||
        (r.techNotes && r.techNotes.toLowerCase().includes(q)) ||
        (r.techCause && r.techCause.toLowerCase().includes(q)) ||
        (r.techCorrection && r.techCorrection.toLowerCase().includes(q)) ||
        (r.notes && r.notes.toLowerCase().includes(q))
      );
    });

    if (!sortField) {
      lastSortedRowOrderRef.current = filtered.map(r => r.id);
      return filtered;
    }

    const isEditingSortedCol = Array.from(activeFieldKeysRef.current).some((k) =>
      k.endsWith(`:${sortField}`)
    );
    if (isEditingSortedCol && lastSortedRowOrderRef.current.length > 0) {
      const orderMap = new Map(lastSortedRowOrderRef.current.map((id, idx) => [id, idx]));
      return [...filtered].sort((a, b) => {
        const aIdx = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const bIdx = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        return aIdx - bIdx;
      });
    }

    const dir = sortDirection === 'asc' ? 1 : -1;

    const sorted = [...filtered].sort((a, b) => {
      if (sortField === 'roNumber') {
        const aVal = (a.roNumber || '').trim();
        const bVal = (b.roNumber || '').trim();
        if (!aVal && !bVal) return 0;
        if (!aVal) return 1;
        if (!bVal) return -1;
        return aVal.localeCompare(bVal, undefined, { numeric: true, sensitivity: 'base' }) * dir;
      }

      if (sortField === 'roDate') {
        const aDate = a.roDate || (a.createdAt ? a.createdAt.split('T')[0] : '');
        const bDate = b.roDate || (b.createdAt ? b.createdAt.split('T')[0] : '');
        if (!aDate && !bDate) return 0;
        if (!aDate) return 1;
        if (!bDate) return -1;
        return aDate.localeCompare(bDate) * dir;
      }

      if (sortField === 'customerName') {
        const aVal = (a.customerName || '').trim();
        const bVal = (b.customerName || '').trim();
        if (!aVal && !bVal) return 0;
        if (!aVal) return 1;
        if (!bVal) return -1;
        return aVal.localeCompare(bVal, undefined, { sensitivity: 'base' }) * dir;
      }

      if (sortField === 'assignedTechName') {
        const aTech = (a.assignedTechName || '').trim();
        const bTech = (b.assignedTechName || '').trim();
        const aUnassigned = !aTech || aTech.toLowerCase() === 'unassigned';
        const bUnassigned = !bTech || bTech.toLowerCase() === 'unassigned';
        if (aUnassigned && bUnassigned) return 0;
        if (aUnassigned) return 1;
        if (bUnassigned) return -1;
        return aTech.localeCompare(bTech, undefined, { sensitivity: 'base' }) * dir;
      }

      if (sortField === 'status') {
        const normStatus = (st: string) => (st === 'Waiting for Payment' ? 'Waiting on Payment' : st);
        const aIdx = STATUS_OPTIONS.indexOf(normStatus(a.status) as ManagerLogStatus);
        const bIdx = STATUS_OPTIONS.indexOf(normStatus(b.status) as ManagerLogStatus);
        const safeA = aIdx === -1 ? 999 : aIdx;
        const safeB = bIdx === -1 ? 999 : bIdx;
        return (safeA - safeB) * dir;
      }

      return 0;
    });
    lastSortedRowOrderRef.current = sorted.map(r => r.id);
    return sorted;
  }, [rows, searchQuery, statusFilter, partsInFilter, onlyTechFlagged, sortField, sortDirection, sortRefreshTick]);

  // Active ETA modal target object
  const etaModalTargetObj = useMemo(() => {
    if (!etaModalTarget) return null;
    const targetRow = rows.find(r => r.id === etaModalTarget.rowId);
    if (!targetRow) return null;

    if (etaModalTarget.subPartId && targetRow.parts) {
      const sub = targetRow.parts.find(p => p.id === etaModalTarget.subPartId);
      if (sub) {
        return {
          title: `ETA Audit Trail — ${targetRow.roNumber} (${sub.partNumber})`,
          originalEta: sub.originalEta,
          currentEta: sub.currentEta,
          etaHistory: sub.etaHistory || [],
        };
      }
    }

    return {
      title: `ETA Audit Trail — ${targetRow.roNumber}`,
      originalEta: targetRow.originalEta,
      currentEta: targetRow.currentEta,
      etaHistory: targetRow.etaHistory || [],
    };
  }, [rows, etaModalTarget]);

  // CSV Export
  const handleExportCSV = () => {
    const headers = [
      'RO #',
      'RO Date',
      'Customer Name',
      'VIN',
      'Assigned Tech',
      'Status',
      'Tech Update / Notes',
      'Cause',
      'Correction',
      'Part Number',
      'Part Description',
      'Order Date',
      'Original ETA',
      'Current ETA',
      'Parts In',
      'Advisor Notified',
      'Notes'
    ];

    const lines: string[] = [];
    lines.push('"Service Manager Master RO & Parts Log (Multi-Part Sub-Rows)"');
    lines.push(`"Exported: ${new Date().toLocaleString()}"`);
    lines.push('');
    lines.push(headers.map(h => `"${h}"`).join(','));

    filteredRows.forEach(r => {
      const partsList = r.parts || [];

      if (partsList.length === 0) {
        const line = [
          r.roNumber,
          r.roDate || (r.createdAt ? r.createdAt.split('T')[0] : ''),
          r.customerName,
          r.vin,
          r.assignedTechName || '',
          r.status,
          r.techNotes || '',
          r.techCause || '',
          r.techCorrection || '',
          'No Parts Ordered',
          '',
          '',
          '',
          '',
          'NO',
          'NO',
          r.notes || ''
        ];
        lines.push(line.map(v => `"${v.replace(/"/g, '""')}"`).join(','));
      } else {
        partsList.forEach((p, idx) => {
          const line = [
            idx === 0 ? r.roNumber : `${r.roNumber} (Part ${idx + 1})`,
            r.roDate || (r.createdAt ? r.createdAt.split('T')[0] : ''),
            r.customerName,
            r.vin,
            r.assignedTechName || '',
            r.status,
            r.techNotes || '',
            r.techCause || '',
            r.techCorrection || '',
            p.partNumber,
            p.partDescription || '',
            p.orderDate || '',
            p.originalEta,
            p.currentEta,
            p.isPartsIn ? 'YES' : 'NO',
            p.isAdvisorNotified ? 'YES' : 'NO',
            r.notes || ''
          ];
          lines.push(line.map(v => `"${v.replace(/"/g, '""')}"`).join(','));
        });
      }
    });

    const csvContent = lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Manager_RO_Parts_Spreadsheet_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Print
  const handlePrint = () => {
    printIsolatedDocument('manager-spreadsheet-printable', 'Service Manager RO & Parts Log');
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-100 overflow-hidden text-slate-900">
      
      {/* Top Header & Navigation Bar */}
      <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 border-b border-slate-800 shrink-0 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-purple-600 text-white shadow-xs shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-black tracking-tight text-white">
                  Service Manager Master RO & Parts Log
                </h1>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-700/60 uppercase tracking-widest flex items-center gap-1">
                  <Layers className="w-3 h-3 text-purple-400" />
                  <span>Option 2: Multi-Part Sub-Rows Enabled</span>
                </span>
                {toastMessage && (
                  <span className="text-xs text-emerald-300 font-bold bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-600/50 animate-in fade-in">
                    {toastMessage}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Spreadsheet log with expandable multi-part sub-rows, independent Parts In & Advisor Notified toggles per part item, and full ETA audit history.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setIsNotepadOpen(true)}
              className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white border border-amber-500 shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
              title="Open Service Manager Notepad & Scratchpad"
            >
              <CheckSquare className="w-4 h-4 text-amber-100" />
              <span>Manager Notepad</span>
            </button>

            {onBackToDashboard && (
              <button
                type="button"
                onClick={onBackToDashboard}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors cursor-pointer"
              >
                ← Back to Dashboard
              </button>
            )}
          </div>

        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
        
        {/* Control Bar: Search, Status Filters, Actions */}
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs space-y-2">
          
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
            {/* Search Input */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search RO#, Customer, VIN, Tech, Part#, Status..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-purple-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Actions: Expand/Collapse All, Sync ROs, Add Row, Export, Print */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={expandAllRows}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-colors cursor-pointer border border-slate-300"
                title="Expand all multi-part sub-rows"
              >
                Expand All Parts
              </button>

              <button
                type="button"
                onClick={collapseAllRows}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-colors cursor-pointer border border-slate-300"
                title="Collapse all multi-part sub-rows"
              >
                Collapse All
              </button>

              <button
                type="button"
                onClick={handleSyncFromActiveROs}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg text-xs font-bold transition-colors shadow-xs cursor-pointer border border-slate-700"
                title="Sync and import active open Repair Orders into spreadsheet"
              >
                <RefreshCw className="w-3.5 h-3.5 text-purple-400" />
                <span>Sync Active ROs</span>
              </button>

              {rows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsSelectivePushOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs cursor-pointer"
                  title="Pick specific Master Log ROs to copy onto the Shop Board"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Push Selected to Shop Board</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleAddManualRow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>+ Add RO Row</span>
              </button>

              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
                title="Export as Microsoft Excel / CSV"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
                title="Print clean spreadsheet report"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>

              <button
                type="button"
                onClick={() => setIsMissingAuditOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
                title="View & print the 66 Open ROs from the 12/07/26 DMS report that were missing from the Master Log"
              >
                <FileWarning className="w-3.5 h-3.5" />
                <span>Print Missing Open ROs ({stillMissingAuditCount})</span>
              </button>

              <button
                type="button"
                onClick={() => setIsReynoldsCompareOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
                title="Upload a Reynolds & Reynolds Open ROs PDF or CSV and compare live against the Hub"
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>Compare Reynolds</span>
              </button>
            </div>
          </div>

          {/* Status Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 text-xs">
            <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider shrink-0 mr-1">Status Filter:</span>
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-1 rounded-lg font-bold text-xs transition-colors cursor-pointer shrink-0 ${
                statusFilter === 'ALL'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              All Stages ({rows.length})
            </button>
            {STATUS_OPTIONS.map(st => {
              const count = rows.filter(r => r.status === st || (st === 'Waiting on Payment' && (r.status as string) === 'Waiting for Payment')).length;
              const isSelected = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(isSelected ? 'ALL' : st)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-xs transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-purple-600 text-white shadow-2xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  <span>{st}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    isSelected ? 'bg-purple-800 text-purple-100' : 'bg-slate-200 text-slate-800'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}

            {(techFlaggedCount > 0 || onlyTechFlagged) && (
              <button
                type="button"
                onClick={() => setOnlyTechFlagged(v => !v)}
                className={`px-2.5 py-1 rounded-lg font-black text-xs transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 border ${
                  onlyTechFlagged
                    ? 'bg-amber-600 text-white border-amber-700 shadow-2xs'
                    : 'bg-amber-100 hover:bg-amber-200 text-amber-950 border-amber-400'
                }`}
                title="Filter to vehicles where a technician flagged the Service Manager"
              >
                <Flag className="w-3 h-3" />
                <span>Tech Flagged</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                  onlyTechFlagged ? 'bg-amber-800 text-amber-100' : 'bg-amber-300 text-amber-950'
                }`}>
                  {techFlaggedCount}
                </span>
              </button>
            )}
          </div>

        </div>

        {/* Duplicate / Used RO# Alert Banner */}
        {(roUsedAlert || Array.from(roUsageMap.values()).some(w => w.type === 'DUPLICATE_IN_LOG')) && (
          <div
            role="alert"
            className={`p-3.5 rounded-xl border-2 shadow-sm flex items-start justify-between gap-3 animate-in fade-in ${
              roUsedAlert?.type === 'USED_IN_SYSTEM' && !Array.from(roUsageMap.values()).some(w => w.type === 'DUPLICATE_IN_LOG')
                ? 'bg-amber-50 border-amber-400 text-amber-950'
                : 'bg-red-50 border-red-500 text-red-950'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  roUsedAlert?.type === 'USED_IN_SYSTEM' && !Array.from(roUsageMap.values()).some(w => w.type === 'DUPLICATE_IN_LOG')
                    ? 'text-amber-600'
                    : 'text-red-600'
                }`}
              />
              <div className="text-xs space-y-0.5">
                <div className="font-black uppercase tracking-wide">
                  {roUsedAlert?.type === 'USED_IN_SYSTEM' && !Array.from(roUsageMap.values()).some(w => w.type === 'DUPLICATE_IN_LOG')
                    ? 'Notice: RO Number Previously Used in Shop'
                    : 'Alert: Duplicate RO Number Detected'}
                </div>
                <p className="font-semibold">
                  {roUsedAlert
                    ? roUsedAlert.message
                    : 'One or more rows share the same RO#. Duplicate RO numbers are highlighted in red below.'}
                </p>
              </div>
            </div>
            {roUsedAlert && (
              <button
                type="button"
                onClick={() => setRoUsedAlert(null)}
                className="p-1 rounded hover:bg-black/5 text-current opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                title="Dismiss alert"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Interactive Spreadsheet Table Container */}
        <div className="bg-white rounded-xl border border-slate-300 shadow-xs overflow-hidden flex flex-col">
          
          <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2 text-xs text-slate-600 font-semibold">
            <div className="flex items-center gap-2 flex-wrap">
              <span>Showing {filteredRows.length} of {rows.length} Repair Order log entries</span>
              {sortField && (
                <button
                  type="button"
                  onClick={() => setSortField(null)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-100 hover:bg-purple-200 text-purple-900 text-[11px] font-bold border border-purple-300 cursor-pointer transition-colors"
                  title="Reset sort back to default order"
                >
                  <span>
                    Sorted by{' '}
                    {sortField === 'roNumber'
                      ? 'RO #'
                      : sortField === 'roDate'
                      ? 'RO Date'
                      : sortField === 'customerName'
                      ? 'Customer Name'
                      : sortField === 'assignedTechName'
                      ? 'Assigned Tech'
                      : 'Status'}{' '}
                    ({sortDirection === 'asc' ? 'Asc' : 'Desc'})
                  </span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <span className="text-[11px] text-purple-700 font-bold hidden sm:inline flex items-center gap-1">
              <Package className="w-3.5 h-3.5" />
              <span>Click RO#, RO Date, Tech, or Status headings to sort • Click "📦 X Parts" to expand parts</span>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white uppercase text-[10px] font-extrabold tracking-wider border-b border-slate-800 whitespace-nowrap select-none">
                  <th className="py-2 px-1.5 text-center w-8">Exp</th>
                  <th className="py-2 px-1.5 min-w-[62px]">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('roNumber')}
                      className="inline-flex items-center gap-1 hover:text-purple-300 transition-colors cursor-pointer uppercase font-extrabold tracking-wider"
                      title="Click to sort by RO #"
                    >
                      <span>RO #</span>
                      {sortField === 'roNumber' ? (
                        sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-purple-300" /> : <ArrowDown className="w-3.5 h-3.5 text-purple-300" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="py-2 px-1.5 min-w-[112px]">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('roDate')}
                      className="inline-flex items-center gap-1 hover:text-purple-300 transition-colors cursor-pointer uppercase font-extrabold tracking-wider"
                      title="Click to sort by RO Date"
                    >
                      <span>RO Date</span>
                      {sortField === 'roDate' ? (
                        sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-purple-300" /> : <ArrowDown className="w-3.5 h-3.5 text-purple-300" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="py-2 px-1.5 min-w-[125px]">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('customerName')}
                      className="inline-flex items-center gap-1 hover:text-purple-300 transition-colors cursor-pointer uppercase font-extrabold tracking-wider"
                      title="Click to sort by Customer Name"
                    >
                      <span>Customer Name</span>
                      {sortField === 'customerName' ? (
                        sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-purple-300" /> : <ArrowDown className="w-3.5 h-3.5 text-purple-300" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="py-2 px-1.5 min-w-[116px]">VIN / Vehicle</th>
                  <th className="py-2 px-1.5 min-w-[98px]">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('assignedTechName')}
                      className="inline-flex items-center gap-1 hover:text-purple-300 transition-colors cursor-pointer uppercase font-extrabold tracking-wider"
                      title="Click to sort by Assigned Tech"
                    >
                      <span>Assigned Tech</span>
                      {sortField === 'assignedTechName' ? (
                        sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-purple-300" /> : <ArrowDown className="w-3.5 h-3.5 text-purple-300" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="py-2 px-1.5 min-w-[145px]">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('status')}
                      className="inline-flex items-center gap-1 hover:text-purple-300 transition-colors cursor-pointer uppercase font-extrabold tracking-wider"
                      title="Click to sort by Status stage order"
                    >
                      <span>Status (Stage)</span>
                      {sortField === 'status' ? (
                        sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-purple-300" /> : <ArrowDown className="w-3.5 h-3.5 text-purple-300" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="py-2 px-1.5 min-w-[180px]">Tech Update / Notes</th>
                  <th className="py-2 px-1.5 min-w-[125px]">Parts Breakdown</th>
                  <th className="py-2 px-1.5 min-w-[130px]">Overall ETA</th>
                  <th className="py-2 px-1.5 text-center min-w-[96px]">Parts In?</th>
                  <th className="py-2 px-1.5 text-center min-w-[104px]">Advisor Notified?</th>
                  <th className="py-2 px-1.5 text-center w-10">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="py-12 text-center text-slate-500">
                      <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      <p className="font-bold text-slate-700 text-sm">No spreadsheet log entries found</p>
                      <p className="text-xs text-slate-400 mt-0.5">Click "+ Add RO Row" or "Sync Active ROs" above to populate rows.</p>
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((r, idx) => {
                    const linkedRO = repairOrders.find(ro => String(ro.id).toLowerCase() === r.roNumber.trim().toLowerCase());
                    const partsList = r.parts || [];
                    const hasParts = partsList.length > 0;

                    const isExpanded = expandedRowIds.has(r.id);
                    const partsInCount = partsList.filter(p => p.isPartsIn).length;
                    const partsNotifiedCount = partsList.filter(p => p.isAdvisorNotified).length;
                    const roWarning = roUsageMap.get(r.id);

                    return (
                      <React.Fragment key={r.id}>
                        <tr className={`transition-colors whitespace-nowrap group ${
                          roWarning?.type === 'DUPLICATE_IN_LOG'
                            ? 'bg-red-50/70 hover:bg-red-100/60'
                            : r.techNeedsAttention
                            ? 'bg-amber-50/80 hover:bg-amber-100/60'
                            : isExpanded
                            ? 'bg-purple-50/60 font-semibold hover:bg-purple-50/80'
                            : 'hover:bg-purple-50/40'
                        }`}>
                          
                          {/* Expand Toggle Button */}
                          <td className="py-1 px-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => toggleRowExpand(r.id)}
                              className="p-0.5 rounded hover:bg-purple-200 text-purple-700 transition-colors cursor-pointer"
                              title={isExpanded ? "Collapse parts list" : "Expand parts list"}
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-purple-900" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-purple-600" />
                              )}
                            </button>
                          </td>

                          {/* RO Number (Compact 5 digits) */}
                          <td className="py-1 px-1 font-mono font-bold text-slate-900 min-w-[62px]">
                            <div className="flex items-center gap-0.5">
                              <input
                                type="text"
                                value={r.roNumber}
                                maxLength={6}
                                onFocus={() => markFieldFocus(r.id, 'roNumber')}
                                onChange={(e) => handleTypingField(r.id, 'roNumber', { roNumber: e.target.value })}
                                onBlur={(e) => {
                                  checkRoNumberUsage(r.id, e.target.value);
                                  markFieldBlur(r.id, 'roNumber');
                                }}
                                title={roWarning ? roWarning.message : 'Enter RO Number'}
                                className={`w-14 px-1 py-1 rounded font-mono font-black focus:outline-none text-xs border ${
                                  roWarning?.type === 'DUPLICATE_IN_LOG'
                                    ? 'bg-red-100 border-red-500 text-red-900 ring-1 ring-red-400'
                                    : roWarning?.type === 'USED_IN_SYSTEM'
                                    ? 'bg-amber-100 border-amber-500 text-amber-950'
                                    : 'bg-transparent hover:bg-white focus:bg-white border-transparent hover:border-slate-300 focus:border-purple-500 text-purple-900'
                                }`}
                              />
                              {roWarning && (
                                <span
                                  title={roWarning.message}
                                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-tight shrink-0 ${
                                    roWarning.type === 'DUPLICATE_IN_LOG'
                                      ? 'bg-red-600 text-white'
                                      : 'bg-amber-500 text-white'
                                  }`}
                                >
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  <span>{roWarning.type === 'DUPLICATE_IN_LOG' ? 'Used' : 'In Shop'}</span>
                                </span>
                              )}
                              {linkedRO && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedRO(linkedRO)}
                                  className="p-1 text-purple-600 hover:text-purple-800 transition-colors cursor-pointer"
                                  title="Open full Repair Order ticket details"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>

                          {/* RO Date */}
                          <td className="py-1 px-1 font-mono text-xs min-w-[112px]">
                            <input
                              type="date"
                              value={r.roDate || (r.createdAt ? r.createdAt.split('T')[0] : '')}
                              onFocus={() => markFieldFocus(r.id, 'roDate')}
                              onChange={(e) => handleTypingField(r.id, 'roDate', { roDate: e.target.value })}
                              onBlur={() => markFieldBlur(r.id, 'roDate')}
                              className="w-full px-1.5 py-1 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-purple-500 rounded font-mono font-bold text-slate-800 focus:outline-none text-xs"
                            />
                          </td>

                          {/* Customer Name */}
                          <td className="py-1 px-1 font-bold text-slate-900 min-w-[125px]">
                            <input
                              type="text"
                              value={r.customerName}
                              onFocus={() => markFieldFocus(r.id, 'customerName')}
                              onChange={(e) => handleTypingField(r.id, 'customerName', { customerName: e.target.value })}
                              onBlur={() => markFieldBlur(r.id, 'customerName')}
                              className="w-full px-1.5 py-1 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-purple-500 rounded font-bold text-slate-900 focus:outline-none"
                            />
                          </td>

                          {/* VIN / Vehicle (Compact 17 digits) */}
                          <td className="py-1 px-1 font-mono text-xs text-slate-700 min-w-[116px]">
                            <input
                              type="text"
                              value={r.vin}
                              maxLength={17}
                              onFocus={() => markFieldFocus(r.id, 'vin')}
                              onChange={(e) => handleTypingField(r.id, 'vin', { vin: e.target.value })}
                              onBlur={() => markFieldBlur(r.id, 'vin')}
                              className="w-28 px-1 py-1 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-purple-500 rounded font-mono text-slate-800 focus:outline-none text-xs tracking-tighter"
                            />
                          </td>

                          {/* Assigned Tech (Compact dropdown) */}
                          <td className="py-1 px-1 min-w-[98px]">
                            <select
                              value={r.assignedTechId || ''}
                              onChange={(e) => {
                                const techId = e.target.value;
                                const selectedTech = technicians.find(t => t.id === techId);
                                handleUpdateField(r.id, {
                                  assignedTechId: techId,
                                  assignedTechName: selectedTech ? selectedTech.name : 'Unassigned'
                                });
                              }}
                              className="w-[96px] px-1 py-1 bg-white border border-slate-300 rounded text-xs font-bold text-slate-900 focus:ring-1 focus:ring-purple-500 focus:outline-none cursor-pointer"
                            >
                              <option value="">Unassigned</option>
                              {technicians.map(t => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Status Dropdown Menu */}
                          <td className="py-1 px-1 min-w-[170px]">
                            <select
                              value={r.status === 'Waiting for Payment' ? 'Waiting on Payment' : r.status}
                              onChange={(e) => handleUpdateField(r.id, { status: e.target.value as ManagerLogStatus })}
                              className={`w-full px-1.5 py-1 text-xs font-black rounded border cursor-pointer focus:outline-none focus:ring-2 focus:ring-purple-500 ${getStatusBadgeStyle(r.status)}`}
                            >
                              <option value="Dispatched" className="bg-white text-slate-900 font-medium">Dispatched</option>
                              <option value="In Diag" className="bg-white text-slate-900 font-medium">In Diag</option>
                              <option value="Pending Customer Approval" className="bg-white text-slate-900 font-medium">Pending Customer Approval</option>
                              <option value="Pending Warranty Approval" className="bg-white text-slate-900 font-medium">Pending Warranty Approval</option>
                              <option value="Waiting on Parts" className="bg-white text-slate-900 font-medium">Waiting on Parts</option>
                              <option value="Parts In – Awaiting Tech" className="bg-white text-slate-900 font-medium">Parts In – Awaiting Tech</option>
                              <option value="Vehicle Not Here" className="bg-white text-slate-900 font-medium">Vehicle Not Here</option>
                              <option value="At Body Shop" className="bg-white text-slate-900 font-medium">At Body Shop</option>
                              <option value="In Repair" className="bg-white text-slate-900 font-medium">In Repair</option>
                              <option value="Finished" className="bg-white text-slate-900 font-medium">Finished</option>
                              <option value="Waiting on Payment" className="bg-white text-slate-900 font-medium">Waiting on Payment</option>
                            </select>
                            {r.techStatusUpdatedAt && (
                              <div className="text-[10px] text-slate-500 font-mono mt-0.5 flex items-center gap-1">
                                <Clock className="w-2.5 h-2.5 text-purple-600" />
                                <span>Tech {new Date(r.techStatusUpdatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                              </div>
                            )}
                          </td>

                          {/* Tech Update / Notes & Flag Column */}
                          <td className="py-1 px-1 min-w-[180px] max-w-[240px] whitespace-normal">
                            <div className="space-y-0.5">
                              {r.techNeedsAttention && (
                                <div className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] font-black uppercase tracking-wide shadow-2xs">
                                  <span className="flex items-center gap-1">
                                    <Flag className="w-3 h-3" />
                                    <span>Tech Needs Manager</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateField(r.id, { techNeedsAttention: false })}
                                    className="px-1.5 py-0.2 bg-amber-800 hover:bg-amber-900 text-white rounded text-[9px] font-bold cursor-pointer"
                                    title="Acknowledge and clear tech flag"
                                  >
                                    Clear
                                  </button>
                                </div>
                              )}
                              <div className="flex items-center gap-1">
                                <MessageSquareText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <input
                                  type="text"
                                  value={r.techNotes || ''}
                                  onFocus={() => markFieldFocus(r.id, 'techNotes')}
                                  onChange={(e) => handleTypingField(r.id, 'techNotes', { techNotes: e.target.value })}
                                  onBlur={() => markFieldBlur(r.id, 'techNotes')}
                                  placeholder="No tech update yet"
                                  className="w-full px-1.5 py-1 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-purple-500 rounded text-xs font-semibold text-slate-800 focus:outline-none"
                                />
                              </div>
                              {r.techNotesUpdatedAt && (
                                <div className="text-[10px] text-slate-400 font-mono pl-4">
                                  {r.techNotesUpdatedBy ? `${r.techNotesUpdatedBy} • ` : ''}
                                  {new Date(r.techNotesUpdatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => setStoryModalRowId(r.id)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black border transition-colors cursor-pointer ${
                                  r.techCause?.trim() || r.techCorrection?.trim()
                                    ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border-emerald-300'
                                    : 'bg-purple-50 hover:bg-purple-100 text-purple-800 border-purple-200'
                                }`}
                                title="View, edit, AI-generate, or copy Cause & Correction story for DMS"
                              >
                                <Sparkles className="w-2.5 h-2.5" />
                                <span>
                                  {r.techCause?.trim() || r.techCorrection?.trim()
                                    ? '✓ Cause & Correction Ready'
                                    : 'Cause & Correction (AI)'}
                                </span>
                              </button>
                            </div>
                          </td>

                          {/* Parts Breakdown Summary Badge */}
                          <td className="py-1 px-1 min-w-[125px]">
                            <button
                              type="button"
                              onClick={() => toggleRowExpand(r.id)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border transition-colors cursor-pointer font-bold text-xs ${
                                hasParts
                                  ? 'bg-purple-100 hover:bg-purple-200 text-purple-900 border-purple-300'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-500 border-slate-300 font-medium'
                              }`}
                            >
                              <Package className={`w-3.5 h-3.5 ${hasParts ? 'text-purple-700' : 'text-slate-400'}`} />
                              {hasParts ? (
                                <>
                                  <span>{partsList.length} Part{partsList.length === 1 ? '' : 's'}</span>
                                  <span className="text-[10px] text-purple-600 font-mono">
                                    ({partsList[0]?.partNumber || 'Details'})
                                  </span>
                                </>
                              ) : (
                                <span>No Parts</span>
                              )}
                            </button>
                          </td>

                          {/* Overall ETA */}
                          <td className="py-1 px-1 min-w-[130px]">
                            {hasParts ? (
                              <div className="flex items-center justify-between gap-1">
                                <div className="min-w-0 font-mono text-xs font-bold text-slate-800">
                                  {formatEtaDisplayDate(partsList[0]?.currentEta || r.currentEta)}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEtaModalTarget({ rowId: r.id });
                                    setNewEtaInput(partsList[0]?.currentEta || r.currentEta || '');
                                    setNewEtaNote('');
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-purple-100 text-slate-700 hover:text-purple-900 font-bold text-[10px] border border-slate-300 transition-colors cursor-pointer shrink-0 flex items-center gap-1"
                                >
                                  <History className="w-3 h-3 text-purple-600" />
                                  <span>History</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400 font-medium text-xs font-mono">No Parts</span>
                            )}
                          </td>

                          {/* Parent Parts In Summary Toggle */}
                          <td className="py-1 px-1 text-center min-w-[96px]">
                            {hasParts ? (
                              <button
                                type="button"
                                onClick={() => handleTogglePartsInParent(r.id)}
                                className={`px-2 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border shadow-2xs ${
                                  partsInCount === partsList.length 
                                    ? 'bg-emerald-600 text-white border-emerald-700' 
                                    : partsInCount > 0 
                                    ? 'bg-amber-500 text-white border-amber-600' 
                                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-300'
                                }`}
                                title="Click to toggle Parts IN state for all parts"
                              >
                                {partsInCount === partsList.length ? (
                                  <span className="flex items-center gap-1 justify-center">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>All In ({partsInCount}/{partsList.length})</span>
                                  </span>
                                ) : partsInCount > 0 ? (
                                  <span className="flex items-center gap-1 justify-center">
                                    <Clock className="w-3.5 h-3.5" />
                                    <span>{partsInCount}/{partsList.length} In</span>
                                  </span>
                                ) : (
                                  <span>0/{partsList.length} In</span>
                                )}
                              </button>
                            ) : (
                              <span className="text-slate-400 font-medium text-xs">No Parts</span>
                            )}
                          </td>

                          {/* Parent Advisor Notified Summary Toggle */}
                          <td className="py-1 px-1 text-center min-w-[104px]">
                            {hasParts ? (
                              <button
                                type="button"
                                onClick={() => handleToggleAdvisorNotifiedParent(r.id)}
                                className={`px-2 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border shadow-2xs ${
                                  partsNotifiedCount === partsList.length 
                                    ? 'bg-blue-600 text-white border-blue-700' 
                                    : partsNotifiedCount > 0 
                                    ? 'bg-sky-500 text-white border-sky-600' 
                                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-300'
                                }`}
                                title="Click to toggle Service Advisor notification for all parts"
                              >
                                {partsNotifiedCount === partsList.length ? (
                                  <span className="flex items-center gap-1 justify-center">
                                    <Bell className="w-3.5 h-3.5" />
                                    <span>Notified ({partsNotifiedCount}/{partsList.length})</span>
                                  </span>
                                ) : partsNotifiedCount > 0 ? (
                                  <span className="flex items-center gap-1 justify-center">
                                    <Bell className="w-3.5 h-3.5" />
                                    <span>{partsNotifiedCount}/{partsList.length} Sent</span>
                                  </span>
                                ) : (
                                  <span>Not Notified</span>
                                )}
                              </button>
                            ) : (
                              <span className="text-slate-400 font-medium text-xs">N/A</span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="py-1 px-1 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(r.id, r.roNumber)}
                              className="p-1 rounded hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                              title="Remove entry"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>

                        </tr>

                        {/* Expandable Sub-Rows Section (Option 2) */}
                        {isExpanded && (
                          <tr className="bg-slate-50/90 border-b-2 border-purple-200">
                            <td colSpan={13} className="p-2 sm:p-2.5">
                              <div className="w-fit max-w-[calc(100vw-2rem)] sticky left-2 bg-white rounded-xl border-2 border-purple-300 p-2.5 shadow-sm space-y-2">
                                
                                <div className="flex items-center justify-start pb-1">
                                  <button
                                    type="button"
                                    onClick={() => handleAddSubPart(r.id)}
                                    className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-md shadow-2xs transition-colors cursor-pointer flex items-center gap-1"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>+ Add Part Item</span>
                                  </button>
                                </div>

                                {/* Sub-Parts Table */}
                                <div className="overflow-x-auto">
                                  <table className="w-auto text-left text-xs border border-purple-200 rounded-lg overflow-hidden">
                                    <thead className="bg-purple-100 text-purple-950 uppercase text-[10px] font-bold">
                                      <tr>
                                        <th className="p-1.5 w-24 min-w-[90px]">Part Number</th>
                                        <th className="p-1.5 w-36">Description</th>
                                        <th className="p-1.5 text-center w-14">Qty</th>
                                        <th className="p-1.5 w-28 min-w-[110px]">Order Date</th>
                                        <th className="p-1.5 w-36 min-w-[140px]">Part ETA & History</th>
                                        <th className="p-1.5 text-center w-20 min-w-[78px]">Parts In?</th>
                                        <th className="p-1.5 text-center w-24 min-w-[92px]">Advisor Notified?</th>
                                        <th className="p-1.5 text-center w-12">Action</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-purple-100 font-sans">
                                      {partsList.length === 0 ? (
                                        <tr>
                                          <td colSpan={8} className="p-4 text-center text-slate-500 bg-slate-50 font-medium text-xs">
                                            No parts currently ordered for this Repair Order. Click "+ Add Part Item" above to add part numbers.
                                          </td>
                                        </tr>
                                      ) : (
                                        partsList.map((sp, spIdx) => (
                                          <tr key={sp.id} className="hover:bg-purple-50/50">
                                            
                                            {/* Part Number (Compacted for ~10 digits) */}
                                            <td className="p-1 font-mono w-24">
                                              <input
                                                type="text"
                                                value={sp.partNumber}
                                                onFocus={() => markFieldFocus(r.id, 'parts')}
                                                onChange={(e) => handleUpdateSubPart(r.id, sp.id, { partNumber: e.target.value })}
                                                onBlur={() => markFieldBlur(r.id, 'parts')}
                                                className="w-24 px-1.5 py-1 border border-slate-300 rounded font-mono font-bold text-slate-900 focus:ring-1 focus:ring-purple-500 text-xs tracking-tight"
                                                
                                              />
                                            </td>

                                            {/* Description */}
                                            <td className="p-1 w-36">
                                              <input
                                                type="text"
                                                value={sp.partDescription || ''}
                                                onFocus={() => markFieldFocus(r.id, 'parts')}
                                                onChange={(e) => handleUpdateSubPart(r.id, sp.id, { partDescription: e.target.value })}
                                                onBlur={() => markFieldBlur(r.id, 'parts')}
                                                className="w-36 px-1.5 py-1 border border-slate-300 rounded text-slate-800 focus:ring-1 focus:ring-purple-500 text-xs"
                                                
                                              />
                                            </td>

                                            {/* Quantity */}
                                            <td className="p-1 text-center">
                                              <input
                                                type="number"
                                                min={1}
                                                value={sp.quantity !== undefined && sp.quantity !== null ? sp.quantity : ''}
                                                onFocus={() => markFieldFocus(r.id, 'parts')}
                                                onChange={(e) => {
                                                  const raw = e.target.value;
                                                  if (raw === '') {
                                                    handleUpdateSubPart(r.id, sp.id, { quantity: undefined });
                                                  } else {
                                                    const parsed = parseInt(raw, 10);
                                                    handleUpdateSubPart(r.id, sp.id, { quantity: isNaN(parsed) ? undefined : parsed });
                                                  }
                                                }}
                                                onBlur={() => markFieldBlur(r.id, 'parts')}
                                                className="w-12 px-1 py-1 border border-slate-300 rounded text-center font-bold text-slate-900 focus:ring-1 focus:ring-purple-500 text-xs"
                                              />
                                            </td>

                                            {/* Order Date */}
                                            <td className="p-1 font-mono">
                                              <input
                                                type="date"
                                                value={sp.orderDate || ''}
                                                onFocus={() => markFieldFocus(r.id, 'parts')}
                                                onChange={(e) => handleUpdateSubPart(r.id, sp.id, { orderDate: e.target.value })}
                                                onBlur={() => markFieldBlur(r.id, 'parts')}
                                                className="w-full px-1.5 py-1 border border-slate-300 rounded font-mono font-bold text-slate-900 focus:ring-1 focus:ring-purple-500 text-xs"
                                              />
                                            </td>

                                            {/* ETA & History */}
                                            <td className="p-1">
                                              <div className="flex items-center justify-between gap-1">
                                                <span className="font-mono text-xs font-bold text-slate-900">
                                                  {formatEtaDisplayDate(sp.currentEta)}
                                                </span>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setEtaModalTarget({ rowId: r.id, subPartId: sp.id });
                                                    setNewEtaInput(sp.currentEta || '');
                                                    setNewEtaNote('');
                                                  }}
                                                  className="px-1.5 py-0.5 rounded bg-purple-100 hover:bg-purple-200 text-purple-900 font-bold text-[10px] border border-purple-300 transition-colors cursor-pointer flex items-center gap-1"
                                                >
                                                  <History className="w-3 h-3 text-purple-700" />
                                                  <span>ETA History</span>
                                                </button>
                                              </div>
                                            </td>

                                            {/* Parts In Toggle */}
                                            <td className="p-1 text-center">
                                              <button
                                                type="button"
                                                onClick={() => handleToggleSubPartPartsIn(r.id, sp.id)}
                                                className={`w-full py-1 rounded text-xs font-bold transition-colors cursor-pointer border ${
                                                  sp.isPartsIn
                                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
                                                }`}
                                              >
                                                {sp.isPartsIn ? '✓ IN' : 'Waiting'}
                                              </button>
                                              {sp.partsInAt && (
                                                <div className="text-[9px] text-slate-400 font-mono mt-0.5">
                                                  {new Date(sp.partsInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                </div>
                                              )}
                                            </td>

                                            {/* Advisor Notified Toggle */}
                                            <td className="p-1 text-center">
                                              <button
                                                type="button"
                                                onClick={() => handleToggleSubPartAdvisorNotified(r.id, sp.id)}
                                                className={`w-full py-1 rounded text-xs font-bold transition-colors cursor-pointer border ${
                                                  sp.isAdvisorNotified
                                                    ? 'bg-blue-600 text-white border-blue-700'
                                                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
                                                }`}
                                              >
                                                {sp.isAdvisorNotified ? '✓ Notified' : 'Notify'}
                                              </button>
                                              {sp.advisorNotifiedAt && (
                                                <div className="text-[9px] text-slate-400 font-mono mt-0.5">
                                                  {new Date(sp.advisorNotifiedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                </div>
                                              )}
                                            </td>

                                            {/* Action */}
                                            <td className="p-1 text-center">
                                              <button
                                                type="button"
                                                onClick={() => handleDeleteSubPart(r.id, sp.id)}
                                                className="inline-flex items-center justify-center p-1 bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700 border border-rose-200 rounded-md transition-colors cursor-pointer shadow-2xs"
                                                title="Delete this part item"
                                              >
                                                <Trash2 className="w-4 h-4" />
                                              </button>
                                            </td>

                                          </tr>
                                        ))
                                      )}
                                    </tbody>
                                  </table>
                                </div>

                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>

      {/* ETA Audit Trail History Modal */}
      {etaModalTargetObj && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-300 max-w-lg w-full overflow-hidden flex flex-col max-h-[90vh]">
            
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <History className="w-5 h-5 text-purple-400" />
                <h3 className="font-extrabold text-sm sm:text-base text-white">
                  {etaModalTargetObj.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEtaModalTarget(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              
              {/* Summary Cards */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Original ETA</div>
                  <div className="text-sm font-black font-mono text-slate-900 mt-0.5">
                    {formatEtaDisplayDate(etaModalTargetObj.originalEta)}
                  </div>
                </div>
                <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl">
                  <div className="text-[10px] font-bold text-purple-800 uppercase tracking-wider">Current Revised ETA</div>
                  <div className="text-sm font-black font-mono text-purple-950 mt-0.5">
                    {formatEtaDisplayDate(etaModalTargetObj.currentEta)}
                  </div>
                </div>
              </div>

              {/* Add New ETA Date Change Entry */}
              <div className="p-4 bg-purple-50/50 border border-purple-200 rounded-xl space-y-3">
                <h4 className="text-xs font-black uppercase text-purple-950 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-purple-700" />
                  <span>Log Revised ETA Date Change</span>
                </h4>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">New ETA Date (MM/DD/YYYY)</label>
                    <input
                      type="text"
                      placeholder="e.g. 11/13/2026"
                      value={newEtaInput}
                      onChange={e => setNewEtaInput(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-2 focus:ring-purple-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Reason / Supplier Note</label>
                    <input
                      type="text"
                      placeholder="e.g. Supplier backordered 3 days"
                      value={newEtaNote}
                      onChange={e => setNewEtaNote(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-900 focus:ring-2 focus:ring-purple-500 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAddEtaRevision}
                  className="w-full py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
                >
                  Save Revised Date to Audit History
                </button>
              </div>

              {/* Audit History Timeline */}
              <div className="space-y-2">
                <h4 className="text-xs font-extrabold uppercase text-slate-700 tracking-wider">
                  Full Revision Log ({etaModalTargetObj.etaHistory.length} Record{etaModalTargetObj.etaHistory.length === 1 ? '' : 's'})
                </h4>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
                  {etaModalTargetObj.etaHistory.map((item, idx) => (
                    <div key={item.id} className="p-3 flex items-start justify-between gap-3 text-xs">
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-purple-100 text-purple-800 flex items-center justify-center font-mono font-bold text-[10px] shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <div>
                          <div className="font-mono font-black text-slate-900 text-xs">
                            ETA: {formatEtaDisplayDate(item.etaDate)}
                          </div>
                          {item.note && (
                            <p className="text-xs text-slate-600 mt-0.5 font-medium">
                              Note: {item.note}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[10px] text-slate-400 font-mono">
                          {new Date(item.updatedAt).toLocaleDateString()} {new Date(item.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        {item.updatedBy && (
                          <div className="text-[10px] text-purple-700 font-bold">
                            {item.updatedBy}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

            </div>

            <div className="p-3 bg-slate-50 border-t border-slate-200 text-right">
              <button
                type="button"
                onClick={() => setEtaModalTarget(null)}
                className="px-4 py-1.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                Close Audit Log
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Printable Isolated Hidden Template for Clean Print Output */}
      <div className="hidden">
        <div id="manager-spreadsheet-printable" className="p-8 text-slate-900 font-sans">
          <div className="flex items-center justify-between pb-4 mb-4 border-b-2 border-slate-900">
            <div>
              <h1 className="text-xl font-black uppercase">Service Manager Master RO & Parts Log</h1>
              <p className="text-xs text-slate-600">Generated: {new Date().toLocaleString()}</p>
            </div>
          </div>
          <table className="w-full text-left text-xs border border-slate-300 divide-y divide-slate-300">
            <thead className="bg-slate-100 font-bold uppercase text-[10px]">
              <tr>
                <th className="p-2">RO #</th>
                <th className="p-2">Customer</th>
                <th className="p-2">VIN</th>
                <th className="p-2">Tech</th>
                <th className="p-2">Status</th>
                <th className="p-2">Tech Update</th>
                <th className="p-2">Part #</th>
                <th className="p-2">Description</th>
                <th className="p-2">Order Date</th>
                <th className="p-2">Current ETA</th>
                <th className="p-2">Parts In?</th>
                <th className="p-2">Advisor Notified?</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono text-[11px]">
              {filteredRows.map(r => {
                const partsList = r.parts || [];
                if (partsList.length === 0) {
                  return (
                    <tr key={r.id}>
                      <td className="p-2 font-bold">{r.roNumber}</td>
                      <td className="p-2 font-sans font-bold">{r.customerName}</td>
                      <td className="p-2">{r.vin}</td>
                      <td className="p-2 font-sans">{r.assignedTechName || 'Unassigned'}</td>
                      <td className="p-2 font-sans font-bold">{r.status}</td>
                      <td className="p-2 font-sans">{r.techNotes || '-'}</td>
                      <td className="p-2 font-sans text-slate-500">No Parts Ordered</td>
                      <td className="p-2 font-sans text-slate-400">-</td>
                      <td className="p-2 font-sans text-slate-400">-</td>
                      <td className="p-2 font-sans text-slate-400">-</td>
                      <td className="p-2 font-sans">NO</td>
                      <td className="p-2 font-sans">NO</td>
                    </tr>
                  );
                }
                return partsList.map((p, pIdx) => (
                  <tr key={`${r.id}_${pIdx}`}>
                    <td className="p-2 font-bold">{pIdx === 0 ? r.roNumber : `${r.roNumber} (${pIdx + 1})`}</td>
                    <td className="p-2 font-sans font-bold">{r.customerName}</td>
                    <td className="p-2">{r.vin}</td>
                    <td className="p-2 font-sans">{r.assignedTechName || 'Unassigned'}</td>
                    <td className="p-2 font-sans font-bold">{r.status}</td>
                    <td className="p-2 font-sans">{r.techNotes || '-'}</td>
                    <td className="p-2 font-bold">{p.partNumber}</td>
                    <td className="p-2 font-sans">{p.partDescription || '-'}</td>
                    <td className="p-2">{p.orderDate || '-'}</td>
                    <td className="p-2">{p.currentEta}</td>
                    <td className="p-2 font-sans">{p.isPartsIn ? 'YES' : 'NO'}</td>
                    <td className="p-2 font-sans">{p.isAdvisorNotified ? 'YES' : 'NO'}</td>
                  </tr>
                ));
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cause & Correction Story Modal */}
      {(() => {
        const storyRow = storyModalRowId ? rows.find(r => r.id === storyModalRowId) : null;
        if (!storyRow) return null;
        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-300 max-w-3xl w-full overflow-hidden flex flex-col max-h-[90vh]">
              <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between border-b border-slate-800">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <Sparkles className="w-5 h-5 text-purple-400" />
                  <h3 className="font-black text-sm sm:text-base text-white">
                    RO #{storyRow.roNumber || '—'} • Cause &amp; Correction Story
                  </h3>
                  {storyRow.customerName && (
                    <span className="text-xs text-slate-300 font-semibold">
                      ({storyRow.customerName})
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setStoryModalRowId(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-3">
                <CauseCorrectionStoryBox
                  row={storyRow}
                  authorName={currentUser?.name || 'Service Manager'}
                  onPatchRow={(rowId, patch) => handleUpdateField(rowId, patch)}
                />
              </div>
              <div className="p-3 bg-slate-50 border-t border-slate-200 text-right">
                <button
                  type="button"
                  onClick={() => setStoryModalRowId(null)}
                  className="px-4 py-1.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Personal Manager Notepad Modal */}
      <ManagerNotepadModal
        isOpen={isNotepadOpen}
        onClose={() => setIsNotepadOpen(false)}
      />

      {/* Printable Missing Open ROs Checklist Modal */}
      <MissingOpenROsPrintModal
        isOpen={isMissingAuditOpen}
        onClose={() => setIsMissingAuditOpen(false)}
        existingLogRows={rows}
        onAddMissingRow={handleAddFromMissingAudit}
      />

      {/* Interactive Reynolds & Reynolds vs. Hub Comparison Modal */}
      <ReynoldsComparisonModal
        isOpen={isReynoldsCompareOpen}
        onClose={() => setIsReynoldsCompareOpen(false)}
        masterLogRows={rows}
        repairOrders={repairOrders}
        onAddMissingRows={handleAddBulkFromReynolds}
        onFixRowRoNumber={(rowId, correctRoNumber) =>
          handleUpdateField(rowId, { roNumber: correctRoNumber })
        }
        onMarkRowFinished={(rowId) => handleUpdateField(rowId, { status: 'Finished' })}
        onRemoveHubRow={handleRemoveRowDirect}
      />

      {/* Selective Restore to Shop Board Modal */}
      <MasterLogBoardSyncModal
        isOpen={isSelectivePushOpen}
        mode="RESTORE"
        onClose={() => setIsSelectivePushOpen(false)}
        onComplete={(msg) => triggerToast(msg)}
      />
    </div>
  );
};
