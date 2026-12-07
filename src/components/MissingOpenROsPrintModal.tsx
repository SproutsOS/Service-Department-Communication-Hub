import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Download, Plus, CheckCircle2, FileWarning } from 'lucide-react';
import {
  MISSING_OPEN_ROS_DEC07,
  MissingOpenROAuditItem,
  MissingOpenROCategory,
  OPEN_ROS_AUDIT_REPORT_DATE,
  OPEN_ROS_AUDIT_STORE,
} from '../data/openRosAuditDec07';
import { ManagerSpreadsheetRow } from '../types/managerSpreadsheet';
import { printIsolatedDocument, downloadPrintableDocument } from '../utils/printUtils';

interface MissingOpenROsPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingLogRows: ManagerSpreadsheetRow[];
  onAddMissingRow?: (item: MissingOpenROAuditItem) => void;
}

export const MissingOpenROsPrintModal: React.FC<MissingOpenROsPrintModalProps> = ({
  isOpen,
  onClose,
  existingLogRows,
  onAddMissingRow,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MissingOpenROCategory>('ALL');
  const [onlyStillMissing, setOnlyStillMissing] = useState(false);
  const [printStatusMsg, setPrintStatusMsg] = useState<string | null>(null);

  const existingRoSet = useMemo(() => {
    const set = new Set<string>();
    existingLogRows.forEach((r) => {
      const norm = (r.roNumber || '').trim().toLowerCase();
      if (norm) set.add(norm);
    });
    return set;
  }, [existingLogRows]);

  const enrichedItems = useMemo(() => {
    return MISSING_OPEN_ROS_DEC07.map((item) => ({
      ...item,
      isInLogNow: existingRoSet.has(item.roNumber.trim().toLowerCase()),
    }));
  }, [existingRoSet]);

  const filteredItems = useMemo(() => {
    return enrichedItems.filter((item) => {
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (onlyStillMissing && item.isInLogNow) return false;
      return true;
    });
  }, [enrichedItems, categoryFilter, onlyStillMissing]);

  const customerFleetItems = useMemo(
    () => filteredItems.filter((i) => i.category === 'CUSTOMER_FLEET'),
    [filteredItems]
  );

  const woolwineInternalItems = useMemo(
    () => filteredItems.filter((i) => i.category === 'WOOLWINE_INTERNAL'),
    [filteredItems]
  );

  const totalStillMissing = useMemo(
    () => enrichedItems.filter((i) => !i.isInLogNow).length,
    [enrichedItems]
  );

  const handlePrint = useCallback(() => {
    const title = 'Open ROs Missing From Master Log (12-07-26)';
    const ok = printIsolatedDocument('missing-open-ros-printable', title);
    setPrintStatusMsg(
      ok
        ? 'Print dialog sent. If blocked by browser iframe settings, click "Download Printable Sheet".'
        : 'Direct print blocked. Click "Download Printable Sheet" to open and print cleanly.'
    );
    setTimeout(() => setPrintStatusMsg(null), 5000);
  }, []);

  const handleDownload = useCallback(() => {
    const title = 'Open ROs Missing From Master Log (12-07-26)';
    const filename = 'Missing_Open_ROs_From_Master_Log_12-07-26';
    downloadPrintableDocument('missing-open-ros-printable', filename, title);
    setPrintStatusMsg('Printable HTML downloaded — open the file to launch your print dialog.');
    setTimeout(() => setPrintStatusMsg(null), 5000);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, handlePrint]);

  if (!isOpen) return null;

  const renderSectionTable = (
    title: string,
    items: Array<MissingOpenROAuditItem & { isInLogNow: boolean }>
  ) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-1 pt-2">
          <h2 className="text-xs font-black uppercase tracking-wide text-slate-900">
            {title} ({items.length})
          </h2>
          <span className="text-[10px] font-semibold text-slate-600">
            Check off each RO as reviewed or entered into Master Log
          </span>
        </div>

        <table className="w-full border-collapse text-left text-[11px]">
          <thead>
            <tr className="bg-slate-100 border-y border-slate-400 text-[10px] font-black uppercase text-slate-800">
              <th className="py-1.5 px-2 w-8 text-center border-x border-slate-300">Done</th>
              <th className="py-1.5 px-2 w-16 border-r border-slate-300">RO #</th>
              <th className="py-1.5 px-2 border-r border-slate-300">Customer Name</th>
              <th className="py-1.5 px-1.5 w-12 text-center border-r border-slate-300">Make</th>
              <th className="py-1.5 px-1.5 w-12 text-center border-r border-slate-300">CWI</th>
              <th className="py-1.5 px-1.5 w-12 text-center border-r border-slate-300">Adv</th>
              <th className="py-1.5 px-2 w-40 border-r border-slate-300">VIN</th>
              <th className="py-1.5 px-2 w-44 border-r border-slate-300">Notes / Tech / Status</th>
              {onAddMissingRow && (
                <th className="py-1.5 px-2 w-24 text-center border-r border-slate-300 no-print print:hidden">
                  Action
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => (
              <tr
                key={item.roNumber}
                className={`border-b border-slate-300 ${
                  idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'
                }`}
              >
                <td className="py-1.5 px-2 text-center border-x border-slate-300 align-middle">
                  {item.isInLogNow ? (
                    <span className="inline-block font-bold text-emerald-700 text-[10px]">
                      ✓ LOGGED
                    </span>
                  ) : (
                    <span
                      className="inline-block w-3.5 h-3.5 border border-slate-800 rounded-[2px] align-middle"
                      aria-hidden="true"
                    />
                  )}
                </td>
                <td className="py-1.5 px-2 font-mono font-black text-slate-900 border-r border-slate-300">
                  {item.roNumber}
                </td>
                <td className="py-1.5 px-2 font-bold text-slate-900 border-r border-slate-300">
                  {item.customerName}
                </td>
                <td className="py-1.5 px-1.5 text-center font-mono font-semibold text-slate-800 border-r border-slate-300">
                  {item.make}
                </td>
                <td className="py-1.5 px-1.5 text-center font-mono text-slate-700 border-r border-slate-300">
                  {item.cwi}
                </td>
                <td className="py-1.5 px-1.5 text-center font-mono text-slate-700 border-r border-slate-300">
                  {item.advisorCode}
                </td>
                <td className="py-1.5 px-2 font-mono text-[10px] text-slate-900 border-r border-slate-300">
                  {item.vin}
                </td>
                <td className="py-1.5 px-2 text-[10px] text-slate-700 border-r border-slate-300">
                  {item.auditNote ? (
                    <span className="font-semibold text-amber-800">{item.auditNote}</span>
                  ) : (
                    <span className="text-slate-300 print:hidden">&nbsp;</span>
                  )}
                </td>
                {onAddMissingRow && (
                  <td className="py-1 px-2 text-center border-r border-slate-300 no-print print:hidden">
                    {item.isInLogNow ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                        <CheckCircle2 className="w-3 h-3" />
                        Added
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAddMissingRow(item)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-600 hover:bg-purple-700 text-white text-[10px] font-bold cursor-pointer transition-colors"
                        title={`Add RO #${item.roNumber} to Master RO & Parts Log`}
                      >
                        <Plus className="w-3 h-3" />
                        Add
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return createPortal(
    <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 z-50 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-300 max-w-6xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 shrink-0 no-print">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0">
              <FileWarning className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-sm sm:text-base text-white">
                Open ROs Missing From Master Log — Printable Checklist
              </h3>
              <p className="text-[11px] text-slate-300">
                DMS Report {OPEN_ROS_AUDIT_REPORT_DATE} • {filteredItems.length} shown ({totalStillMissing} of 66 still missing from live log)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>Print Checklist</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
              title="Downloads a ready-to-print HTML sheet if browser print popup is blocked"
            >
              <Download className="w-4 h-4" />
              <span>Download Printable Sheet</span>
            </button>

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

        {/* Filter Controls */}
        <div className="px-4 sm:px-6 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 no-print">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-black uppercase text-slate-500 mr-1">Filter Group:</span>
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                categoryFilter === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
              }`}
            >
              All Missing (66)
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('CUSTOMER_FLEET')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                categoryFilter === 'CUSTOMER_FLEET'
                  ? 'bg-purple-600 text-white'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
              }`}
            >
              Customer / Fleet (44)
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('WOOLWINE_INTERNAL')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                categoryFilter === 'WOOLWINE_INTERNAL'
                  ? 'bg-purple-600 text-white'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
              }`}
            >
              Woolwine Internal (22)
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyStillMissing}
              onChange={(e) => setOnlyStillMissing(e.target.checked)}
              className="rounded border-slate-400 text-purple-600 focus:ring-purple-500"
            />
            <span>Hide ROs already added to Master Log</span>
          </label>
        </div>

        {printStatusMsg && (
          <div className="px-4 sm:px-6 py-2 bg-blue-50 border-b border-blue-200 text-xs font-semibold text-blue-900 shrink-0 no-print">
            {printStatusMsg}
          </div>
        )}

        {/* Printable Document Preview */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-200/70">
          <div
            id="missing-open-ros-printable"
            className="bg-white mx-auto max-w-[8.25in] p-5 sm:p-6 shadow-sm border border-slate-300 text-slate-900 space-y-4"
          >
            <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
              <div>
                <h1 className="text-base sm:text-lg font-black uppercase tracking-tight text-slate-900">
                  Open ROs PDF Only — Missing From Master RO &amp; Parts Log
                </h1>
                <p className="text-[11px] font-semibold text-slate-700 mt-0.5">
                  {OPEN_ROS_AUDIT_STORE} • DMS Open ROs Snapshot: {OPEN_ROS_AUDIT_REPORT_DATE}
                </p>
              </div>
              <div className="text-right text-[10px] font-mono text-slate-700 shrink-0">
                <div className="font-bold text-slate-900">Listed: {filteredItems.length} ROs</div>
                <div>Printed: {new Date().toLocaleString()}</div>
              </div>
            </div>

            {renderSectionTable('A. Customer / Fleet / Outside Open ROs', customerFleetItems)}
            {renderSectionTable('B. Woolwine Internal / Inventory Open ROs', woolwineInternalItems)}

            {filteredItems.length === 0 && (
              <div className="py-10 text-center text-xs font-bold text-slate-500">
                All ROs in this filter are now logged in the Master RO &amp; Parts Log.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
