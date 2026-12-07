import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Upload,
  FileSpreadsheet,
  Printer,
  Download,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Search,
  RefreshCw,
  Trash2,
  Wrench,
  ClipboardPaste,
  GitCompare,
  ArrowRightLeft,
  Loader2,
} from 'lucide-react';
import { ManagerSpreadsheetRow } from '../types/managerSpreadsheet';
import { RepairOrder } from '../types';
import {
  ReynoldsReportRow,
  ReynoldsReportSnapshot,
  parseReynoldsTextOrCsv,
  compareReynoldsToMasterLog,
} from '../utils/reynoldsComparison';
import { printIsolatedDocument, downloadPrintableDocument } from '../utils/printUtils';

const STORAGE_KEY_REYNOLDS_SNAPSHOT = 'dealership_reynolds_comparison_snapshot_v1';

type ComparisonTab = 'MISSING_FROM_HUB' | 'IN_HUB_ONLY' | 'MATCHED' | 'VIN_CROSS_MATCH';

interface ReynoldsComparisonModalProps {
  isOpen: boolean;
  onClose: () => void;
  masterLogRows: ManagerSpreadsheetRow[];
  repairOrders: RepairOrder[];
  onAddMissingRows: (items: ReynoldsReportRow[]) => void;
  onFixRowRoNumber: (rowId: string, correctRoNumber: string) => void;
  onMarkRowFinished: (rowId: string) => void;
  onRemoveHubRow: (rowId: string, roNumber: string) => void;
}

export const ReynoldsComparisonModal: React.FC<ReynoldsComparisonModalProps> = ({
  isOpen,
  onClose,
  masterLogRows,
  repairOrders,
  onAddMissingRows,
  onFixRowRoNumber,
  onMarkRowFinished,
  onRemoveHubRow,
}) => {
  const [snapshot, setSnapshot] = useState<ReynoldsReportSnapshot | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_REYNOLDS_SNAPSHOT);
      if (saved) {
        const parsed = JSON.parse(saved) as ReynoldsReportSnapshot;
        if (parsed && Array.isArray(parsed.rows) && parsed.rows.length > 0) {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
    return null;
  });

  const [activeTab, setActiveTab] = useState<ComparisonTab>('MISSING_FROM_HUB');
  const [missingGroupFilter, setMissingGroupFilter] = useState<'ALL' | 'CUSTOMER_FLEET' | 'INTERNAL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showUploadPanel, setShowUploadPanel] = useState<boolean>(() => !snapshot);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const saveSnapshot = useCallback((next: ReynoldsReportSnapshot | null) => {
    setSnapshot(next);
    try {
      if (next) {
        localStorage.setItem(STORAGE_KEY_REYNOLDS_SNAPSHOT, JSON.stringify(next));
      } else {
        localStorage.removeItem(STORAGE_KEY_REYNOLDS_SNAPSHOT);
      }
    } catch {
      // ignore
    }
  }, []);

  const comparison = useMemo(() => {
    if (!snapshot) return null;
    return compareReynoldsToMasterLog(snapshot.rows, masterLogRows, repairOrders);
  }, [snapshot, masterLogRows, repairOrders]);

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : '';
        resolve(res);
      };
      reader.onerror = () => reject(new Error('Failed to read selected file.'));
      reader.readAsDataURL(file);
    });

  const handleFileUpload = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);

    const lowerName = file.name.toLowerCase();
    const isTextFormat =
      lowerName.endsWith('.csv') ||
      lowerName.endsWith('.tsv') ||
      lowerName.endsWith('.txt') ||
      file.type.startsWith('text/');

    if (isTextFormat) {
      try {
        const text = await file.text();
        const { rows, reportDate } = parseReynoldsTextOrCsv(text);
        if (rows.length === 0) {
          setErrorMsg('No RO rows were detected in that CSV/text file. Verify it has RO# and Customer/VIN columns.');
          return;
        }
        const nextSnap: ReynoldsReportSnapshot = {
          fileName: file.name,
          uploadedAt: new Date().toISOString(),
          reportDate,
          totalListedCount: rows.length,
          rows,
        };
        saveSnapshot(nextSnap);
        setShowUploadPanel(false);
        setActiveTab('MISSING_FROM_HUB');
        setStatusMsg(`Loaded ${rows.length} ROs from ${file.name} and compared against live Master Log.`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to parse CSV file.');
      }
      return;
    }

    // PDF or Image -> parse via server-side Gemini endpoint
    const mimeType = file.type || (lowerName.endsWith('.pdf') ? 'application/pdf' : '');
    if (
      !['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(mimeType.toLowerCase())
    ) {
      setErrorMsg('Please upload a Reynolds Open ROs PDF, CSV, TSV, TXT, or screenshot (PNG/JPG).');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('File exceeds 15 MB limit. Please export as CSV from Reynolds or upload fewer pages.');
      return;
    }

    setIsParsing(true);
    try {
      const dataUrl = await readFileAsBase64(file);
      const response = await fetch('/api/parse-reynolds-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: dataUrl,
          mimeType,
          fileName: file.name,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || 'Could not parse Reynolds report.');
      }
      const rows = Array.isArray(payload.rows) ? (payload.rows as ReynoldsReportRow[]) : [];
      if (rows.length === 0) {
        throw new Error('No RO rows were extracted from this document. Try a clearer PDF or CSV export.');
      }
      const nextSnap: ReynoldsReportSnapshot = {
        fileName: file.name,
        uploadedAt: new Date().toISOString(),
        reportDate: payload.reportDate,
        storeBranch: payload.storeBranch,
        totalListedCount: payload.totalListedCount ?? rows.length,
        rows,
      };
      saveSnapshot(nextSnap);
      setShowUploadPanel(false);
      setActiveTab('MISSING_FROM_HUB');
      setStatusMsg(
        `Extracted ${rows.length} ROs${
          payload.totalListedCount && payload.totalListedCount !== rows.length
            ? ` (footer listed ${payload.totalListedCount})`
            : ''
        } from ${file.name}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to read Reynolds report.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleParsePasted = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const { rows } = parseReynoldsTextOrCsv(pastedText);
    if (rows.length === 0) {
      setErrorMsg('No RO rows found in pasted text. Paste rows with RO# and Customer/VIN columns.');
      return;
    }
    const nextSnap: ReynoldsReportSnapshot = {
      fileName: 'Pasted Reynolds Table',
      uploadedAt: new Date().toISOString(),
      totalListedCount: rows.length,
      rows,
    };
    saveSnapshot(nextSnap);
    setShowUploadPanel(false);
    setShowPasteBox(false);
    setPastedText('');
    setActiveTab('MISSING_FROM_HUB');
    setStatusMsg(`Parsed ${rows.length} pasted ROs and compared against live Master Log.`);
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredMissing = useMemo(() => {
    if (!comparison) return [];
    return comparison.inReynoldsOnly.filter((item) => {
      if (missingGroupFilter === 'CUSTOMER_FLEET' && item.isDealerInternal) return false;
      if (missingGroupFilter === 'INTERNAL' && !item.isDealerInternal) return false;
      if (!q) return true;
      return (
        item.reynolds.roNumber.toLowerCase().includes(q) ||
        item.reynolds.customerName.toLowerCase().includes(q) ||
        item.reynolds.vin.toLowerCase().includes(q) ||
        (item.reynolds.make || '').toLowerCase().includes(q)
      );
    });
  }, [comparison, missingGroupFilter, q]);

  const filteredHubOnly = useMemo(() => {
    if (!comparison) return [];
    return comparison.inHubOnly.filter((item) => {
      if (!q) return true;
      return (
        item.hubRow.roNumber.toLowerCase().includes(q) ||
        item.hubRow.customerName.toLowerCase().includes(q) ||
        item.hubRow.vin.toLowerCase().includes(q) ||
        (item.hubRow.assignedTechName || '').toLowerCase().includes(q)
      );
    });
  }, [comparison, q]);

  const filteredMatched = useMemo(() => {
    if (!comparison) return [];
    return comparison.matched.filter((item) => {
      if (!q) return true;
      return (
        item.reynolds.roNumber.toLowerCase().includes(q) ||
        item.reynolds.customerName.toLowerCase().includes(q) ||
        item.hubRow.customerName.toLowerCase().includes(q) ||
        item.reynolds.vin.toLowerCase().includes(q)
      );
    });
  }, [comparison, q]);

  const filteredVinGroups = useMemo(() => {
    if (!comparison) return [];
    return comparison.vinCrossMatches.filter((grp) => {
      if (!q) return true;
      return (
        grp.vin.toLowerCase().includes(q) ||
        grp.reynoldsRows.some(
          (r) =>
            r.roNumber.toLowerCase().includes(q) ||
            r.customerName.toLowerCase().includes(q)
        ) ||
        grp.hubRows.some(
          (h) =>
            h.roNumber.toLowerCase().includes(q) ||
            h.customerName.toLowerCase().includes(q)
        )
      );
    });
  }, [comparison, q]);

  const handlePrint = useCallback(() => {
    const tabTitleMap: Record<ComparisonTab, string> = {
      MISSING_FROM_HUB: 'Reynolds Open ROs Missing From Hub',
      IN_HUB_ONLY: 'Hub Master Log ROs Not Open In Reynolds',
      MATCHED: 'Reynolds & Hub Matched Open ROs',
      VIN_CROSS_MATCH: 'Reynolds & Hub VIN Cross-Matches',
    };
    const title = tabTitleMap[activeTab];
    const ok = printIsolatedDocument('reynolds-comparison-printable', title);
    setStatusMsg(
      ok
        ? 'Print dialog sent. If blocked by browser settings, use "Download Printable Sheet".'
        : 'Direct print blocked. Click "Download Printable Sheet" to open and print cleanly.'
    );
  }, [activeTab]);

  const handleDownloadPrintable = useCallback(() => {
    const title = `Reynolds vs Hub Comparison (${activeTab})`;
    const filename = `Reynolds_vs_Hub_${activeTab.toLowerCase()}_${new Date().toISOString().split('T')[0]}`;
    downloadPrintableDocument('reynolds-comparison-printable', filename, title);
    setStatusMsg('Printable sheet downloaded — open the HTML file to print.');
  }, [activeTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 z-50 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-300 max-w-6xl w-full max-h-[93vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 shrink-0 no-print">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-blue-600 text-white shadow-xs shrink-0">
              <GitCompare className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-sm sm:text-base text-white">
                Reynolds &amp; Reynolds vs. Hub Comparison
              </h3>
              <p className="text-[11px] text-slate-300">
                {snapshot
                  ? `Comparing "${snapshot.fileName}" (${snapshot.rows.length} ROs${
                      snapshot.reportDate ? ` • ${snapshot.reportDate}` : ''
                    }) against ${masterLogRows.length} Master Log entries`
                  : 'Upload your Reynolds Open ROs PDF, CSV/Excel export, or paste table rows to reconcile'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {snapshot && (
              <>
                <button
                  type="button"
                  onClick={() => setShowUploadPanel((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 cursor-pointer transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-blue-400" />
                  <span>{showUploadPanel ? 'Hide Upload' : 'Upload New Report'}</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print View</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPrintable}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Sheet</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer transition-colors"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Upload / Paste Area */}
        {(showUploadPanel || !snapshot) && (
          <div className="p-4 sm:p-5 bg-slate-50 border-b border-slate-200 space-y-3 shrink-0 no-print">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) handleFileUpload(dropped);
              }}
              className={`border-2 border-dashed rounded-xl p-5 text-center transition-colors ${
                isDragging
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-slate-300 bg-white hover:border-blue-400'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.csv,.tsv,.txt,.png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  if (picked) handleFileUpload(picked);
                  e.target.value = '';
                }}
              />

              {isParsing ? (
                <div className="flex flex-col items-center gap-2 py-2">
                  <Loader2 className="w-7 h-7 text-blue-600 animate-spin" />
                  <p className="text-xs font-black text-slate-800">
                    Reading Reynolds &amp; Reynolds report pages...
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Extracting RO#, Customer Name, Make, CWI, Advisor, and VINs. Multi-page PDFs take ~10–25 seconds.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3 text-left">
                    <div className="p-2.5 rounded-xl bg-blue-100 text-blue-700 shrink-0">
                      <FileSpreadsheet className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm font-black text-slate-900">
                        Drop your Reynolds &amp; Reynolds Open ROs PDF or CSV here
                      </p>
                      <p className="text-[11px] text-slate-600">
                        Supports Reynolds Open RO PDFs (even rotated/scanned), CSV/TSV exports, or report screenshots.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Choose File</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowPasteBox((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold cursor-pointer transition-colors"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>Paste CSV / Rows</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {showPasteBox && !isParsing && (
              <div className="bg-white border border-slate-300 rounded-xl p-3 space-y-2">
                <textarea
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  rows={5}
                  placeholder="Paste CSV or tab-separated rows copied from Excel / Reynolds (e.g., RO#, Customer Name, VIN)..."
                  className="w-full p-2.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPasteBox(false)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleParsePasted}
                    className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Compare Pasted Rows
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Messages */}
        {(errorMsg || statusMsg) && (
          <div className="px-4 sm:px-6 py-2 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 no-print bg-white">
            {errorMsg ? (
              <div className="flex items-center gap-2 text-xs font-bold text-red-700">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-700">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{statusMsg}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setStatusMsg(null);
              }}
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Comparison Results */}
        {comparison && snapshot && (
          <>
            {/* Summary Tab Cards */}
            <div className="px-4 sm:px-6 py-3 bg-slate-100 border-b border-slate-200 space-y-2.5 shrink-0 no-print">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('MISSING_FROM_HUB')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    activeTab === 'MISSING_FROM_HUB'
                      ? 'bg-amber-600 text-white border-amber-700 shadow-sm'
                      : 'bg-white hover:bg-amber-50 text-slate-900 border-slate-300'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase tracking-wider opacity-85">
                    In Reynolds Only (Missing)
                  </div>
                  <div className="text-xl font-black mt-0.5">
                    {comparison.inReynoldsOnly.length}
                  </div>
                  <div className="text-[10px] font-semibold opacity-90">
                    {comparison.inReynoldsOnlyCustomerCount} Customer/Fleet • {comparison.inReynoldsOnlyInternalCount} Internal
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('IN_HUB_ONLY')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    activeTab === 'IN_HUB_ONLY'
                      ? 'bg-purple-700 text-white border-purple-800 shadow-sm'
                      : 'bg-white hover:bg-purple-50 text-slate-900 border-slate-300'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase tracking-wider opacity-85">
                    In Hub Only (Not Open)
                  </div>
                  <div className="text-xl font-black mt-0.5">
                    {comparison.inHubOnly.length}
                  </div>
                  <div className="text-[10px] font-semibold opacity-90">
                    {comparison.inHubOnly.filter((x) => x.sameVinReynoldsRows.length > 0).length} possible RO# typo(s)
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('MATCHED')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    activeTab === 'MATCHED'
                      ? 'bg-emerald-700 text-white border-emerald-800 shadow-sm'
                      : 'bg-white hover:bg-emerald-50 text-slate-900 border-slate-300'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase tracking-wider opacity-85">
                    Matched (In Both)
                  </div>
                  <div className="text-xl font-black mt-0.5">
                    {comparison.matched.length}
                  </div>
                  <div className="text-[10px] font-semibold opacity-90">
                    Out of {comparison.totalReynolds} Reynolds / {comparison.totalHubLog} Hub
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('VIN_CROSS_MATCH')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    activeTab === 'VIN_CROSS_MATCH'
                      ? 'bg-slate-900 text-white border-slate-950 shadow-sm'
                      : 'bg-white hover:bg-slate-50 text-slate-900 border-slate-300'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase tracking-wider opacity-85">
                    Shared VIN / Multi-RO
                  </div>
                  <div className="text-xl font-black mt-0.5">
                    {comparison.vinCrossMatches.length}
                  </div>
                  <div className="text-[10px] font-semibold opacity-90">
                    Typos &amp; repeat VIN tickets
                  </div>
                </button>
              </div>

              {/* Filter & Search Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter RO#, Customer, VIN, Make..."
                    className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {activeTab === 'MISSING_FROM_HUB' && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setMissingGroupFilter('ALL')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        missingGroupFilter === 'ALL'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-700 border border-slate-300'
                      }`}
                    >
                      All ({comparison.inReynoldsOnly.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setMissingGroupFilter('CUSTOMER_FLEET')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        missingGroupFilter === 'CUSTOMER_FLEET'
                          ? 'bg-amber-600 text-white'
                          : 'bg-white text-slate-700 border border-slate-300'
                      }`}
                    >
                      Customer / Fleet ({comparison.inReynoldsOnlyCustomerCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setMissingGroupFilter('INTERNAL')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        missingGroupFilter === 'INTERNAL'
                          ? 'bg-amber-600 text-white'
                          : 'bg-white text-slate-700 border border-slate-300'
                      }`}
                    >
                      Dealer Internal ({comparison.inReynoldsOnlyInternalCount})
                    </button>

                    {filteredMissing.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onAddMissingRows(filteredMissing.map((x) => x.reynolds));
                          setStatusMsg(`Added ${filteredMissing.length} RO(s) to Master Log.`);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer shadow-2xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add All Visible ({filteredMissing.length})</span>
                      </button>
                    )}
                  </div>
                )}

                {snapshot && (
                  <button
                    type="button"
                    onClick={() => {
                      saveSnapshot(null);
                      setShowUploadPanel(true);
                      setStatusMsg(null);
                    }}
                    className="text-[11px] font-bold text-slate-500 hover:text-red-600 cursor-pointer self-start sm:self-center"
                  >
                    Clear Loaded Report
                  </button>
                )}
              </div>
            </div>

            {/* Table Content (also Printable Container) */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-200/60">
              <div
                id="reynolds-comparison-printable"
                className="bg-white mx-auto max-w-5xl p-4 sm:p-5 rounded-xl border border-slate-300 shadow-xs text-slate-900 space-y-3"
              >
                <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-2.5">
                  <div>
                    <h2 className="text-sm sm:text-base font-black uppercase tracking-tight text-slate-900">
                      {activeTab === 'MISSING_FROM_HUB' && 'Reynolds Open ROs — Missing From Hub Master Log'}
                      {activeTab === 'IN_HUB_ONLY' && 'Hub Master Log Entries — Not Open In Reynolds'}
                      {activeTab === 'MATCHED' && 'Reynolds & Hub — Matched Open ROs'}
                      {activeTab === 'VIN_CROSS_MATCH' && 'VIN Cross-Matches & Possible RO# Typos'}
                    </h2>
                    <p className="text-[11px] text-slate-600 font-semibold">
                      Source: {snapshot.fileName}
                      {snapshot.reportDate ? ` (${snapshot.reportDate})` : ''}
                      {snapshot.storeBranch ? ` • ${snapshot.storeBranch}` : ''}
                    </p>
                  </div>
                  <div className="text-right text-[10px] font-mono text-slate-600 shrink-0">
                    <div>Reynolds: {comparison.totalReynolds} ROs</div>
                    <div>Hub Log: {comparison.totalHubLog} ROs</div>
                  </div>
                </div>

                {/* TAB 1: MISSING FROM HUB */}
                {activeTab === 'MISSING_FROM_HUB' && (
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 border-y border-slate-400 text-[10px] font-black uppercase text-slate-800">
                        <th className="py-1.5 px-2 w-8 text-center border-x border-slate-300">☐</th>
                        <th className="py-1.5 px-2 w-16 border-r border-slate-300">RO #</th>
                        <th className="py-1.5 px-2 border-r border-slate-300">Customer Name</th>
                        <th className="py-1.5 px-1.5 w-12 text-center border-r border-slate-300">Make</th>
                        <th className="py-1.5 px-1.5 w-12 text-center border-r border-slate-300">CWI</th>
                        <th className="py-1.5 px-1.5 w-12 text-center border-r border-slate-300">Adv</th>
                        <th className="py-1.5 px-2 w-40 border-r border-slate-300">VIN</th>
                        <th className="py-1.5 px-2 w-40 border-r border-slate-300">Notes / Cross-Check</th>
                        <th className="py-1.5 px-2 w-24 text-center border-r border-slate-300 no-print print:hidden">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMissing.map((item, idx) => (
                        <tr
                          key={item.reynolds.roNumber}
                          className={`border-b border-slate-300 ${idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}`}
                        >
                          <td className="py-1.5 px-2 text-center border-x border-slate-300">
                            <span className="inline-block w-3.5 h-3.5 border border-slate-800 rounded-[2px] align-middle" />
                          </td>
                          <td className="py-1.5 px-2 font-mono font-black border-r border-slate-300">
                            {item.reynolds.roNumber}
                          </td>
                          <td className="py-1.5 px-2 font-bold border-r border-slate-300">
                            {item.reynolds.customerName}
                            {item.isDealerInternal && (
                              <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 font-bold uppercase">
                                Internal
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-center font-mono border-r border-slate-300">
                            {item.reynolds.make || '-'}
                          </td>
                          <td className="py-1.5 px-1.5 text-center font-mono border-r border-slate-300">
                            {item.reynolds.cwi || '-'}
                          </td>
                          <td className="py-1.5 px-1.5 text-center font-mono border-r border-slate-300">
                            {item.reynolds.advisorCode || '-'}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-[10px] border-r border-slate-300">
                            {item.reynolds.vin || '-'}
                          </td>
                          <td className="py-1.5 px-2 text-[10px] border-r border-slate-300">
                            {item.sameVinHubRows.length > 0 ? (
                              <span className="font-bold text-amber-800">
                                VIN in Hub as RO# {item.sameVinHubRows.map((h) => h.roNumber).join(', ')}
                              </span>
                            ) : item.matchingShopTicket ? (
                              <span className="font-semibold text-blue-700">
                                In Shop Board ({item.matchingShopTicket.status})
                              </span>
                            ) : (
                              <span className="text-slate-300 print:hidden">&nbsp;</span>
                            )}
                          </td>
                          <td className="py-1 px-2 text-center border-r border-slate-300 no-print print:hidden">
                            <button
                              type="button"
                              onClick={() => {
                                onAddMissingRows([item.reynolds]);
                                setStatusMsg(`Added RO #${item.reynolds.roNumber} to Master Log.`);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-600 hover:bg-purple-700 text-white text-[10px] font-bold cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              Add
                            </button>
                          </td>
                        </tr>
                      ))}
                      {filteredMissing.length === 0 && (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-xs font-bold text-slate-500">
                            No missing ROs match this filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}

                {/* TAB 2: IN HUB ONLY */}
                {activeTab === 'IN_HUB_ONLY' && (
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 border-y border-slate-400 text-[10px] font-black uppercase text-slate-800">
                        <th className="py-1.5 px-2 w-20 border-x border-slate-300">Hub RO #</th>
                        <th className="py-1.5 px-2 border-r border-slate-300">Customer Name</th>
                        <th className="py-1.5 px-2 w-36 border-r border-slate-300">VIN</th>
                        <th className="py-1.5 px-2 w-24 border-r border-slate-300">Tech</th>
                        <th className="py-1.5 px-2 w-36 border-r border-slate-300">Hub Status</th>
                        <th className="py-1.5 px-2 border-r border-slate-300">Reynolds Match Note</th>
                        <th className="py-1.5 px-2 w-40 text-center border-r border-slate-300 no-print print:hidden">
                          Cleanup Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHubOnly.map((item, idx) => {
                        const typoMatch = item.sameVinReynoldsRows[0];
                        return (
                          <tr
                            key={item.hubRow.id}
                            className={`border-b border-slate-300 ${idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}`}
                          >
                            <td className="py-1.5 px-2 font-mono font-black border-x border-slate-300">
                              {item.hubRow.roNumber}
                            </td>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">
                              {item.hubRow.customerName}
                            </td>
                            <td className="py-1.5 px-2 font-mono text-[10px] border-r border-slate-300">
                              {item.hubRow.vin}
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-300">
                              {item.hubRow.assignedTechName || 'Unassigned'}
                            </td>
                            <td className="py-1.5 px-2 font-semibold border-r border-slate-300">
                              {item.hubRow.status}
                            </td>
                            <td className="py-1.5 px-2 text-[10px] border-r border-slate-300">
                              {typoMatch ? (
                                <span className="font-bold text-amber-800">
                                  Same VIN open in Reynolds as RO# {typoMatch.roNumber}
                                </span>
                              ) : item.isFiveDigitCounterTicket ? (
                                <span className="text-slate-600 font-semibold">
                                  Parts/counter ticket (not Service RO)
                                </span>
                              ) : (
                                <span className="text-slate-500">Not on Reynolds Open RO list (likely closed)</span>
                              )}
                            </td>
                            <td className="py-1 px-2 border-r border-slate-300 no-print print:hidden">
                              <div className="flex items-center justify-center gap-1 flex-wrap">
                                {typoMatch && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onFixRowRoNumber(item.hubRow.id, typoMatch.roNumber);
                                      setStatusMsg(
                                        `Updated RO# ${item.hubRow.roNumber} to ${typoMatch.roNumber}.`
                                      );
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold cursor-pointer"
                                    title={`Change RO# to ${typoMatch.roNumber}`}
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    Fix → {typoMatch.roNumber}
                                  </button>
                                )}
                                {item.hubRow.status !== 'Finished' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onMarkRowFinished(item.hubRow.id);
                                      setStatusMsg(`Marked RO #${item.hubRow.roNumber} as Finished.`);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold cursor-pointer"
                                    title="Mark status as Finished"
                                  >
                                    <Wrench className="w-3 h-3" />
                                    Finish
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onRemoveHubRow(item.hubRow.id, item.hubRow.roNumber)
                                  }
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-100 hover:bg-red-200 text-red-700 text-[10px] font-bold cursor-pointer"
                                  title="Remove from Master Log"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredHubOnly.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-xs font-bold text-slate-500">
                            No Hub-only ROs match this filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}

                {/* TAB 3: MATCHED */}
                {activeTab === 'MATCHED' && (
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 border-y border-slate-400 text-[10px] font-black uppercase text-slate-800">
                        <th className="py-1.5 px-2 w-16 border-x border-slate-300">RO #</th>
                        <th className="py-1.5 px-2 border-r border-slate-300">Reynolds Customer</th>
                        <th className="py-1.5 px-2 border-r border-slate-300">Hub Customer</th>
                        <th className="py-1.5 px-2 w-36 border-r border-slate-300">VIN</th>
                        <th className="py-1.5 px-2 w-24 border-r border-slate-300">Tech</th>
                        <th className="py-1.5 px-2 w-36 border-r border-slate-300">Hub Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMatched.map((item, idx) => (
                        <tr
                          key={item.hubRow.id}
                          className={`border-b border-slate-300 ${idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}`}
                        >
                          <td className="py-1.5 px-2 font-mono font-black border-x border-slate-300">
                            {item.reynolds.roNumber}
                          </td>
                          <td className="py-1.5 px-2 font-semibold border-r border-slate-300">
                            {item.reynolds.customerName}
                          </td>
                          <td className="py-1.5 px-2 font-bold border-r border-slate-300">
                            {item.hubRow.customerName}
                          </td>
                          <td
                            className={`py-1.5 px-2 font-mono text-[10px] border-r border-slate-300 ${
                              item.vinMismatch ? 'bg-red-100 text-red-900 font-bold' : ''
                            }`}
                          >
                            {item.reynolds.vin || item.hubRow.vin}
                            {item.vinMismatch && ` (Hub: ${item.hubRow.vin})`}
                          </td>
                          <td className="py-1.5 px-2 border-r border-slate-300">
                            {item.hubRow.assignedTechName || 'Unassigned'}
                          </td>
                          <td className="py-1.5 px-2 font-semibold border-r border-slate-300">
                            {item.hubRow.status}
                          </td>
                        </tr>
                      ))}
                      {filteredMatched.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-xs font-bold text-slate-500">
                            No matched ROs match this filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}

                {/* TAB 4: VIN CROSS-MATCHES */}
                {activeTab === 'VIN_CROSS_MATCH' && (
                  <div className="space-y-2.5">
                    {filteredVinGroups.map((grp) => (
                      <div key={grp.vin} className="border border-slate-300 rounded-lg p-3 bg-slate-50">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-1.5 mb-2">
                          <span className="font-mono text-xs font-black text-slate-900">
                            VIN: {grp.vin}
                          </span>
                          <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                            Multiple RO numbers share this VIN
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          <div>
                            <div className="text-[10px] font-black uppercase text-slate-500 mb-1">
                              In Reynolds Report ({grp.reynoldsRows.length})
                            </div>
                            {grp.reynoldsRows.length === 0 ? (
                              <p className="text-[11px] text-slate-400">None</p>
                            ) : (
                              <ul className="space-y-1">
                                {grp.reynoldsRows.map((r) => (
                                  <li key={r.roNumber} className="bg-white p-1.5 rounded border border-slate-200">
                                    <span className="font-mono font-black">RO# {r.roNumber}</span> — {r.customerName} ({r.make || '-'}, {r.cwi || '-'})
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div>
                            <div className="text-[10px] font-black uppercase text-slate-500 mb-1">
                              In Hub Master Log ({grp.hubRows.length})
                            </div>
                            {grp.hubRows.length === 0 ? (
                              <p className="text-[11px] text-slate-400">None</p>
                            ) : (
                              <ul className="space-y-1">
                                {grp.hubRows.map((h) => (
                                  <li key={h.id} className="bg-white p-1.5 rounded border border-slate-200 flex items-center justify-between gap-2">
                                    <span>
                                      <span className="font-mono font-black">RO# {h.roNumber}</span> — {h.customerName} ({h.status})
                                    </span>
                                    {grp.reynoldsRows.length === 1 &&
                                      grp.reynoldsRows[0].roNumber !== h.roNumber && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            onFixRowRoNumber(h.id, grp.reynoldsRows[0].roNumber);
                                            setStatusMsg(
                                              `Updated Hub RO# ${h.roNumber} to ${grp.reynoldsRows[0].roNumber}.`
                                            );
                                          }}
                                          className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold shrink-0 cursor-pointer no-print print:hidden"
                                        >
                                          Fix → {grp.reynoldsRows[0].roNumber}
                                        </button>
                                      )}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                    {filteredVinGroups.length === 0 && (
                      <div className="py-8 text-center text-xs font-bold text-slate-500">
                        No shared VIN / duplicate RO discrepancies found.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
};
