import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Search,
  CheckSquare,
  Square,
  RefreshCw,
  Trash2,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { RepairOrder } from '../types';
import { ManagerSpreadsheetRow } from '../types/managerSpreadsheet';

export const isBulkRestoredRO = (ro: RepairOrder): boolean => {
  return Boolean(
    ro.history?.[0]?.notes?.startsWith('Restored from Service Manager Master RO & Parts Log')
  );
};

interface MasterLogBoardSyncModalProps {
  isOpen: boolean;
  mode: 'RESTORE' | 'CLEANUP';
  onClose: () => void;
  onComplete?: (message: string) => void;
}

export const MasterLogBoardSyncModal: React.FC<MasterLogBoardSyncModalProps> = ({
  isOpen,
  mode,
  onClose,
  onComplete,
}) => {
  const {
    repairOrders,
    customers,
    fetchMasterLogEntries,
    restoreRepairOrdersFromMasterLog,
    cleanupBulkRestoredROs,
  } = useApp();

  const [masterRows, setMasterRows] = useState<ManagerSpreadsheetRow[]>([]);
  const [isLoadingRows, setIsLoadingRows] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Bulk-restored ROs currently on the active board
  const bulkRestoredROs = useMemo(
    () => repairOrders.filter(isBulkRestoredRO),
    [repairOrders]
  );

  // Detect ROs from yesterday (2026-12-07) entered on the RO side
  // Matches: Hub-created mgr_log_ entries on Dec 7, OR VINs/ROs matching customers created on 2026-12-07
  const yesterdayRecommendedIds = useMemo(() => {
    const yesterdayCustVins = new Set<string>();
    const yesterdayCustNames = new Set<string>();
    customers.forEach(c => {
      const ts = c.createdAt || c.lastVisit || '';
      if (ts.startsWith('2026-12-07')) {
        if (c.name) yesterdayCustNames.add(c.name.trim().toUpperCase());
        (c.vehicles || []).forEach(v => {
          if (v.vin) yesterdayCustVins.add(v.vin.trim().toUpperCase());
        });
      }
    });

    const matches = new Set<string>();
    if (mode === 'CLEANUP') {
      bulkRestoredROs.forEach(ro => {
        const vin = String(ro.vehicle?.vin || '').trim().toUpperCase();
        const name = String(ro.customerName || '').trim().toUpperCase();
        const created = String(ro.createdAt || '');
        const isHubCreatedDec7 = created.startsWith('2026-12-07T22:') || created.startsWith('2026-12-07T21:') || created.startsWith('2026-12-07T23:');
        if (
          isHubCreatedDec7 ||
          (vin && yesterdayCustVins.has(vin)) ||
          (name && yesterdayCustNames.has(name)) ||
          ['37936', '37938', '37894'].includes(ro.id.trim().toUpperCase())
        ) {
          matches.add(ro.id.trim().toUpperCase());
        }
      });
    } else {
      masterRows.forEach(row => {
        const roNum = String(row.roNumber || '').trim().toUpperCase();
        const vin = String(row.vin || '').trim().toUpperCase();
        const name = String(row.customerName || '').trim().toUpperCase();
        const isHubId = String(row.id || '').startsWith('mgr_log_') && !String(row.id || '').startsWith('mgr_log_manual_') && !String(row.id || '').startsWith('mgr_log_reynolds_');
        if (
          isHubId ||
          (vin && yesterdayCustVins.has(vin)) ||
          (name && yesterdayCustNames.has(name)) ||
          ['37936', '37938', '37894'].includes(roNum)
        ) {
          matches.add(roNum);
        }
      });
    }
    return matches;
  }, [mode, bulkRestoredROs, masterRows, customers]);

  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');

    if (mode === 'CLEANUP') {
      // Pre-select yesterday's 3 ROs so 1 click cleans up all other 83 bulk-restored tickets
      setSelectedIds(new Set(yesterdayRecommendedIds));
      return;
    }

    // RESTORE mode: fetch Master Log entries and leave nothing checked by default
    setSelectedIds(new Set());
    setIsLoadingRows(true);
    fetchMasterLogEntries()
      .then(rows => setMasterRows(rows))
      .finally(() => setIsLoadingRows(false));
  }, [isOpen, mode]);

  // Keep pre-selection synced if yesterdayRecommendedIds computes after modal mounts in CLEANUP mode
  useEffect(() => {
    if (isOpen && mode === 'CLEANUP' && selectedIds.size === 0 && yesterdayRecommendedIds.size > 0) {
      setSelectedIds(new Set(yesterdayRecommendedIds));
    }
  }, [isOpen, mode, yesterdayRecommendedIds]);

  const existingBoardIds = useMemo(() => {
    const exact = new Set(repairOrders.map(r => r.id.trim().toUpperCase()));
    const digits = new Set(repairOrders.map(r => r.id.replace(/\D/g, '')).filter(d => d.length >= 3));
    return { exact, digits };
  }, [repairOrders]);

  const missingMasterRows = useMemo(() => {
    const seen = new Set<string>();
    return masterRows.filter(row => {
      const roNum = String(row.roNumber || '').trim().toUpperCase();
      if (!roNum || seen.has(roNum)) return false;
      const digits = roNum.replace(/\D/g, '');
      if (existingBoardIds.exact.has(roNum) || (digits.length >= 3 && existingBoardIds.digits.has(digits))) {
        return false;
      }
      seen.add(roNum);
      return true;
    });
  }, [masterRows, existingBoardIds]);

  const cleanupList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = [...bulkRestoredROs].sort((a, b) => {
      const aRec = yesterdayRecommendedIds.has(a.id.trim().toUpperCase()) ? 0 : 1;
      const bRec = yesterdayRecommendedIds.has(b.id.trim().toUpperCase()) ? 0 : 1;
      if (aRec !== bRec) return aRec - bRec;
      return b.id.localeCompare(a.id, undefined, { numeric: true });
    });

    if (!q) return list;
    return list.filter(ro =>
      ro.id.toLowerCase().includes(q) ||
      (ro.customerName || '').toLowerCase().includes(q) ||
      (ro.vehicle?.vin || '').toLowerCase().includes(q) ||
      (ro.techName || '').toLowerCase().includes(q) ||
      (ro.primaryConcern || '').toLowerCase().includes(q)
    );
  }, [bulkRestoredROs, searchQuery, yesterdayRecommendedIds]);

  const restoreList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = [...missingMasterRows].sort((a, b) => {
      const aNum = String(a.roNumber || '').trim().toUpperCase();
      const bNum = String(b.roNumber || '').trim().toUpperCase();
      const aRec = yesterdayRecommendedIds.has(aNum) ? 0 : 1;
      const bRec = yesterdayRecommendedIds.has(bNum) ? 0 : 1;
      if (aRec !== bRec) return aRec - bRec;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    if (!q) return list;
    return list.filter(row =>
      (row.roNumber || '').toLowerCase().includes(q) ||
      (row.customerName || '').toLowerCase().includes(q) ||
      (row.vin || '').toLowerCase().includes(q) ||
      (row.assignedTechName || '').toLowerCase().includes(q) ||
      (row.roDate || '').toLowerCase().includes(q) ||
      (row.notes || '').toLowerCase().includes(q)
    );
  }, [missingMasterRows, searchQuery, yesterdayRecommendedIds]);

  if (!isOpen) return null;

  const toggleId = (rawId: string) => {
    const key = rawId.trim().toUpperCase();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleConfirm = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (mode === 'CLEANUP') {
        const keepList = Array.from(selectedIds);
        const { removedCount, keptCount } = await cleanupBulkRestoredROs(keepList);
        onComplete?.(
          `Kept ${keptCount} repair order${keptCount === 1 ? '' : 's'} on the Shop Board and removed ${removedCount} bulk-restored RO${removedCount === 1 ? '' : 's'}. Master Log was untouched.`
        );
        onClose();
      } else {
        const toRestore = Array.from(selectedIds);
        const { restoredCount } = await restoreRepairOrdersFromMasterLog(toRestore);
        onComplete?.(
          restoredCount > 0
            ? `Restored ${restoredCount} selected RO${restoredCount === 1 ? '' : 's'} to the Shop Board.`
            : 'No new repair orders were restored.'
        );
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const removeCount = mode === 'CLEANUP' ? Math.max(0, bulkRestoredROs.length - selectedIds.size) : 0;

  return (
    <div className="fixed inset-0 z-[90] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-start justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2">
              {mode === 'CLEANUP' ? (
                <>
                  <Trash2 className="w-5 h-5 text-amber-400" />
                  <span>Keep Only Selected ROs on Shop Board</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-5 h-5 text-emerald-400" />
                  <span>Select Specific ROs to Restore to Shop Board</span>
                </>
              )}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              {mode === 'CLEANUP'
                ? 'Check ONLY the ROs you want to keep on the Shop Board. Unchecked bulk-restored ROs are cleared from this screen only.'
                : 'Choose only the specific ROs you want copied onto the Shop Board instead of importing the whole Master Log.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Safety Guarantee */}
        <div className="px-5 py-2.5 bg-emerald-50 border-b border-emerald-200 flex items-center gap-2 text-xs font-bold text-emerald-900 shrink-0">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>
            Service Manager Master RO &amp; Parts Log stays 100% untouched — the RO Board and Master Log do not need to match.
          </span>
        </div>

        {/* Search & Quick Presets */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search by RO #, customer, VIN, or tech..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {yesterdayRecommendedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(yesterdayRecommendedIds))}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs cursor-pointer transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Select Yesterday&apos;s {yesterdayRecommendedIds.size}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer transition-colors"
            >
              Clear All
            </button>
          </div>
        </div>

        {/* Scrollable List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-1.5">
          {mode === 'RESTORE' && isLoadingRows ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-500 flex flex-col items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
              <span>Loading Master Log entries...</span>
            </div>
          ) : mode === 'CLEANUP' ? (
            cleanupList.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No bulk-restored ROs found on the Shop Board.
              </div>
            ) : (
              cleanupList.map(ro => {
                const key = ro.id.trim().toUpperCase();
                const isChecked = selectedIds.has(key);
                const isYesterday = yesterdayRecommendedIds.has(key);
                return (
                  <button
                    key={ro.id}
                    type="button"
                    onClick={() => toggleId(ro.id)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                      isChecked
                        ? 'bg-blue-50 border-blue-400 ring-1 ring-blue-300'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-black text-xs text-blue-700">#{ro.id}</span>
                          <span className="font-bold text-xs text-slate-900 truncate">{ro.customerName}</span>
                          {isYesterday && (
                            <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                              Entered Yesterday (Dec 7)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {ro.vehicle?.year || ''} {ro.vehicle?.make !== 'Vehicle' ? ro.vehicle?.make : ''} {ro.vehicle?.model || ''}
                          {ro.vehicle?.vin ? ` • VIN ${ro.vehicle.vin}` : ''}
                          {ro.techName ? ` • Tech: ${ro.techName}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded shrink-0 ${
                      isChecked ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'
                    }`}>
                      {isChecked ? 'Keep' : 'Remove from Board'}
                    </span>
                  </button>
                );
              })
            )
          ) : restoreList.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {missingMasterRows.length === 0
                ? 'All Master Log ROs are already on the Shop Board.'
                : 'No Master Log entries match your search.'}
            </div>
          ) : (
            restoreList.map(row => {
              const roNum = String(row.roNumber || '').trim().toUpperCase();
              const isChecked = selectedIds.has(roNum);
              const isYesterday = yesterdayRecommendedIds.has(roNum);
              return (
                <button
                  key={row.id || roNum}
                  type="button"
                  onClick={() => toggleId(roNum)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                    isChecked
                      ? 'bg-emerald-50 border-emerald-400 ring-1 ring-emerald-300'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {isChecked ? (
                      <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-black text-xs text-blue-700">#{row.roNumber}</span>
                        <span className="font-bold text-xs text-slate-900 truncate">{row.customerName || 'Customer'}</span>
                        {isYesterday && (
                          <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                            Entered Yesterday (Dec 7)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {row.roDate ? `Date: ${row.roDate}` : ''}
                        {row.vin ? ` • VIN ${row.vin}` : ''}
                        {row.assignedTechName && row.assignedTechName !== 'Unassigned' ? ` • Tech: ${row.assignedTechName}` : ''}
                        {row.notes ? ` • ${row.notes}` : ''}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                    {row.status || 'Dispatched'}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs font-semibold text-slate-600">
            {mode === 'CLEANUP' ? (
              <span>
                Keeping <strong className="text-blue-700">{selectedIds.size}</strong> RO{selectedIds.size === 1 ? '' : 's'} • Removing{' '}
                <strong className="text-amber-700">{removeCount}</strong> extra bulk-restored RO{removeCount === 1 ? '' : 's'}
              </span>
            ) : (
              <span>
                <strong className="text-emerald-700">{selectedIds.size}</strong> RO{selectedIds.size === 1 ? '' : 's'} selected to restore
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSubmitting || (mode === 'RESTORE' && selectedIds.size === 0)}
              onClick={handleConfirm}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-black text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50 ${
                mode === 'CLEANUP'
                  ? 'bg-blue-600 hover:bg-blue-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>{mode === 'CLEANUP' ? 'Updating Board...' : 'Restoring Selected...'}</span>
                </>
              ) : mode === 'CLEANUP' ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Keep Selected ({selectedIds.size}) &amp; Remove Extra ({removeCount})</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Restore Selected ({selectedIds.size})</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
