import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  BarChart3, 
  Users, 
  Wrench, 
  Package, 
  Clock, 
  AlertTriangle, 
  Search, 
  Filter, 
  CheckCircle2, 
  Send, 
  Truck, 
  LayoutGrid, 
  ListFilter, 
  Check, 
  Calendar, 
  CalendarDays, 
  CalendarCheck, 
  Award, 
  Calculator, 
  ShieldCheck, 
  PhoneCall, 
  ExternalLink, 
  Receipt, 
  Archive, 
  ChevronRight, 
  ChevronDown,
  BookOpen,
  Bell, 
  X, 
  Bookmark, 
  Tag, 
  Phone, 
  KeyRound, 
  ShieldAlert, 
  PhoneForwarded, 
  RefreshCw, 
  Plus,
  FileSpreadsheet,
  CheckSquare
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ManagerNotepadModal } from './ManagerNotepadModal';
import { ROCard } from './ROCard';
import { ROStatus, RepairOrder, User } from '../types';
import { STATUS_CONFIG, normalizeROStatus } from '../data/mockData';
import { formatEtaBadge, formatTimeOnly, formatDateTime, formatDurationSince, sortROsNumerically, matchesROSearch } from '../utils/formatters';
import { CustomerCallSheetWidget } from './CustomerCallSheetWidget';
import { CustomerFollowUpModal } from './CustomerFollowUpModal';
import { ManagerPartsOnOrderModal } from './ManagerPartsOnOrderModal';
import { TechWorkloadModal } from './TechWorkloadModal';
import { DailyPartsTrackerBoard } from './DailyPartsTrackerBoard';
import { DailySalesTrackerBoard } from './DailySalesTrackerBoard';
import { ManagerROPartsSpreadsheet } from './ManagerROPartsSpreadsheet';
import { MasterLogBoardSyncModal, isBulkRestoredRO } from './MasterLogBoardSyncModal';
import { getContactCadenceStatus, isEligibleForCadence, isWoolwineVehicle } from '../utils/cadenceUtils';

export const ManagerDashboard: React.FC = () => {
  const { 
    repairOrders, 
    users, 
    setSelectedRO, 
    setIsNewROModalOpen, 
    startDiagnosis, 
    staffLeaveEntries,
    setIsStaffCalendarOpen,
    managerViewSection: viewSection,
    setManagerViewSection: setViewSection,
    openQuoteBuilder,
    quotes,
    openArchivedROsModal,
    notifications,
    markNotificationRead,
    dismissPartsOrderAlert,
    setActiveRoleView,
    specialParts,
    openSpecialPartsModal,
    importantNumbers,
    openImportantNumbersModal,
    managerPasswords,
    openManagerPasswordsModal,
    recallWaitingList,
    openRecallWaitingModal,
    internalExtensions,
    openInternalExtensionModal,
  } = useApp();

  const [selectedWorkloadTech, setSelectedWorkloadTech] = useState<User | null>(null);
  const [selectedFollowUpRO, setSelectedFollowUpRO] = useState<RepairOrder | null>(null);
  const [isPartsOnOrderModalOpen, setIsPartsOnOrderModalOpen] = useState(false);
  const [isDirectoriesMenuOpen, setIsDirectoriesMenuOpen] = useState(false);
  const [isNotepadOpen, setIsNotepadOpen] = useState(false);
  const [syncModalMode, setSyncModalMode] = useState<'RESTORE' | 'CLEANUP' | null>(null);
  const [restoreFeedback, setRestoreFeedback] = useState<string | null>(null);
  const directoriesMenuRef = useRef<HTMLDivElement>(null);

  const bulkRestoredCount = useMemo(
    () => repairOrders.filter(isBulkRestoredRO).length,
    [repairOrders]
  );

  useEffect(() => {
    if (!isDirectoriesMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDirectoriesMenuOpen(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (directoriesMenuRef.current && !directoriesMenuRef.current.contains(e.target as Node)) {
        setIsDirectoriesMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isDirectoriesMenuOpen]);

  const totalDirectoriesCount = (specialParts?.length || 0) + 
    (importantNumbers?.length || 0) + 
    (managerPasswords?.length || 0) + 
    (recallWaitingList?.length || 0) + 
    (internalExtensions?.length || 0);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ROStatus | 'ALL' | 'CALLS_DUE'>('ALL');
  const [techFilter, setTechFilter] = useState<string>('ALL');
  const [advisorFilter, setAdvisorFilter] = useState<string>('ALL');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [displayMode, setDisplayMode] = useState<'TABLE' | 'CARDS'>(() => {
    try {
      const saved = localStorage.getItem('manager_display_mode');
      if (saved === 'TABLE' || saved === 'CARDS') return saved;
    } catch {
      // ignore
    }
    return 'CARDS';
  });

  const handleSetDisplayMode = (mode: 'TABLE' | 'CARDS') => {
    setDisplayMode(mode);
    try {
      localStorage.setItem('manager_display_mode', mode);
    } catch {
      // ignore
    }
  };

  // Today string YYYY-MM-DD
  const todayStr = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  // Today's shop holidays
  const todayHolidays = useMemo(() => {
    return (staffLeaveEntries || []).filter(
      e => e.leaveType === 'HOLIDAY' && todayStr >= e.startDate && todayStr <= e.endDate
    );
  }, [staffLeaveEntries, todayStr]);

  // Today's shop events (Christmas Party, Staff Meetings, etc.)
  const todayEvents = useMemo(() => {
    return (staffLeaveEntries || []).filter(
      e => e.leaveType === 'EVENT' && todayStr >= e.startDate && todayStr <= e.endDate
    );
  }, [staffLeaveEntries, todayStr]);

  // Today's absences (Leave early, out sick, vacation, etc.)
  const todayAbsences = useMemo(() => {
    return (staffLeaveEntries || []).filter(
      e => e.leaveType !== 'HOLIDAY' && e.leaveType !== 'EVENT' && todayStr >= e.startDate && todayStr <= e.endDate
    );
  }, [staffLeaveEntries, todayStr]);

  // Technicians & Service Writers
  const technicians = users.filter(u => u.role === 'TECHNICIAN');
  const serviceWriters = users.filter(u => 
    (u.role === 'SERVICE_ADVISOR' || u.role === 'SERVICE_MANAGER') && !u.isDeactivated
  );

  // Cadence tracking (Twice-per-week policy dealership overview)
  const activeROsList = repairOrders.filter(r => r.status !== 'CLOSED' && r.status !== 'COMPLETED' && !r.isArchived);
  const eligibleROs = activeROsList.filter(r => isEligibleForCadence(r));
  const overdueCallsCount = eligibleROs.filter(r => getContactCadenceStatus(r).isOverdue).length;
  const dueTodayCallsCount = eligibleROs.filter(r => getContactCadenceStatus(r).isDueToday).length;
  const totalCallsDue = overdueCallsCount + dueTodayCallsCount;

  // Metrics matching user flow (Uniform with Service Advisor)
  const openROsCount = activeROsList.length;
  const waitingDiagCount = activeROsList.filter(r => normalizeROStatus(r.status) === 'WAITING_DIAGNOSTICS').length;
  const inDiagCount = activeROsList.filter(r => normalizeROStatus(r.status) === 'IN_DIAG').length;
  const estimateDoneCount = activeROsList.filter(r => normalizeROStatus(r.status) === 'ESTIMATE_DONE').length;
  const waitingApprovalCount = activeROsList.filter(r => normalizeROStatus(r.status) === 'WAITING_FOR_APPROVAL').length;
  const approvedCount = activeROsList.filter(r => normalizeROStatus(r.status) === 'APPROVED').length;
  const partsOrderedCount = activeROsList.filter(r => normalizeROStatus(r.status) === 'PARTS_ORDERED' || normalizeROStatus(r.status) === 'PARTS_IN_TO_TECH').length;
  const inRepairCount = activeROsList.filter(r => normalizeROStatus(r.status) === 'REPAIR_IN_PROGRESS' || normalizeROStatus(r.status) === 'REPAIR_COMPLETE').length;
  const readyPickupCount = activeROsList.filter(r => normalizeROStatus(r.status) === 'READY_FOR_PICKUP').length;
  const completedCount = repairOrders.filter(r => normalizeROStatus(r.status) === 'CLOSED' || r.status === 'COMPLETED' || r.isArchived).length;

  // Parts in transit / courier deliveries expected today (active ROs only)
  const partsInTransit = activeROsList.flatMap(ro => 
    ro.parts
      .filter(p => p.status === 'IN_TRANSIT')
      .map(p => ({ ...p, roId: ro.id, customerName: ro.customerName, techName: ro.techName }))
  );

  // Total active parts on order across all open ROs
  const totalPartsOnOrderCount = useMemo(() => {
    return activeROsList.reduce((acc, ro) => {
      const active = (ro.parts || []).filter(p => p.status !== 'QUOTE_ONLY' && p.requestType !== 'QUOTE_ONLY' && p.status !== 'RECEIVED' && p.status !== 'ISSUED_TO_TECH');
      return acc + active.length;
    }, 0);
  }, [activeROsList]);

  // Set of dismissed notification IDs in the current session on manager screen
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Set<string>>(new Set());

  // Parts Order Notifications visible to Service Manager & Parts Counter (Synchronized via Firestore)
  const partsAlertNotifications = useMemo(() => {
    const isFulfilled = (st?: string) => [
      'ORDERED', 'DAILY_ORDER', 'LOCAL_PURCHASE', 'SPECIAL_ORDER', 
      'SPECIAL_ORDER_1_5_DAYS', 'VOR_UPGRADE', 'IN_TRANSIT', 
      'RECEIVED', 'ISSUED_TO_TECH', 'IN_STOCK', 'DECLINED', 'CANCELLED'
    ].includes(st || '');

    const directNotifs = (notifications || []).filter(n => {
      if (n.read) return false;
      if (dismissedAlertIds.has(n.id)) return false;

      const titleLower = (n.title || '').toLowerCase();
      const msgLower = (n.message || '').toLowerCase();
      if (
        titleLower.includes('parts ordered') || 
        titleLower.includes('placed on order') || 
        msgLower.includes('placed on order')
      ) {
        return false;
      }

      // Do NOT classify "no parts required", "no part", or "labor only" notifications as parts order alerts
      if (
        titleLower.includes('no part') ||
        msgLower.includes('no part') ||
        msgLower.includes('labor only') ||
        titleLower.includes('labor only') ||
        msgLower.includes('labor-only') ||
        titleLower.includes('labor-only') ||
        msgLower.includes('zero parts')
      ) {
        return false;
      }

      const isParts = n.type === 'PARTS_UPDATE' || 
        n.targetRole === 'PARTS_SPECIALIST' || 
        n.targetRole === 'SERVICE_MANAGER' ||
        titleLower.includes('part') ||
        titleLower.includes('approved') ||
        msgLower.includes('part') ||
        msgLower.includes('place parts orders');

      if (!isParts) return false;

      if (n.roId) {
        const ro = repairOrders.find(r => String(r.id) === String(n.roId));
        if (ro && (ro.partsAlertDismissed || ro.partsOrderClaimedBy || ro.partsOrderCompletedBy || ro.status === 'PARTS_ORDERED' || ro.status === 'PARTS_IN_TO_TECH')) {
          return false;
        }
        // If RO has no parts and no quoted parts at all, it's labor only
        const allParts = ro?.parts || [];
        const quoteParts = ro?.quote?.partsItems || [];
        if (allParts.length === 0 && quoteParts.length === 0) {
          return false;
        }
        // If all parts in RO and quote are already fulfilled/declined/in-stock, do not show order alert
        const unfulfilledROParts = allParts.filter(p => !isFulfilled(p.status));
        const unfulfilledQuoteParts = quoteParts.filter(qp => !isFulfilled(qp.status));
        if (unfulfilledROParts.length === 0 && unfulfilledQuoteParts.length === 0) {
          return false;
        }
      }

      return true;
    });

    const autoAlerts = repairOrders
      .filter(ro => {
        if (ro.status === 'COMPLETED' || ro.status === 'CLOSED' || ro.status === 'DENIED') return false;
        if (ro.status === 'PARTS_ORDERED' || ro.status === 'PARTS_IN_TO_TECH') return false;
        if (ro.partsAlertDismissed || ro.partsOrderClaimedBy || ro.partsOrderCompletedBy) return false;
        if (directNotifs.some(n => String(n.roId) === String(ro.id))) return false;
        if (dismissedAlertIds.has(`auto_alert_ro_${ro.id}`) || dismissedAlertIds.has(`auto_alert_ro_${String(ro.id)}`)) return false;

        const isApproved = ro.quote?.status === 'APPROVED' || 
                           ro.status === 'APPROVED' || 
                           (ro.quote?.lineStatuses && Object.values(ro.quote.lineStatuses).some(st => st === 'APPROVED'));
        if (!isApproved) return false;

        const allParts = ro.parts || [];
        const quoteParts = ro.quote?.partsItems || [];
        if (allParts.length === 0 && quoteParts.length === 0) return false;

        return allParts.some(p => !isFulfilled(p.status)) || quoteParts.some(qp => !isFulfilled(qp.status));
      })
      .map(ro => ({
        id: `auto_alert_ro_${ro.id}`,
        roId: ro.id,
        roNumber: ro.id,
        title: `🚨 Parts Action: RO Approved #${ro.id}`,
        message: `Customer authorized repairs for ${ro.customerName} (${ro.vehicle.year} ${ro.vehicle.make} ${ro.vehicle.model}). Verify and place parts orders now.`,
        timestamp: ro.updatedAt || new Date().toISOString(),
        isUrgent: true,
        type: 'PARTS_UPDATE' as const,
        read: false,
        targetRole: 'SERVICE_MANAGER' as const,
      }));

    return [...directNotifs, ...autoAlerts];
  }, [notifications, repairOrders, dismissedAlertIds]);

  // Filter & Sort ROs in numerical order
  const filteredROs = sortROsNumerically(repairOrders.filter(ro => {
    const isClosed = ro.status === 'CLOSED' || ro.status === 'COMPLETED' || ro.isArchived;
    if (urgentOnly && !ro.isUrgent) return false;
    if (statusFilter === 'CALLS_DUE') {
      if (isWoolwineVehicle(ro)) return false;
      const cadence = getContactCadenceStatus(ro);
      if (!cadence.needsCall) return false;
    } else if (statusFilter === 'ALL') {
      // Default view ONLY shows active open tickets, never closed archived ones
      if (isClosed) return false;
    } else if (statusFilter === 'CLOSED') {
      if (!isClosed) return false;
    } else {
      const roNorm = normalizeROStatus(ro.status);
      const filterNorm = normalizeROStatus(statusFilter);
      if (isClosed) return false;
      if (filterNorm === 'PARTS_ORDERED') {
        if (roNorm !== 'PARTS_ORDERED' && roNorm !== 'PARTS_IN_TO_TECH') return false;
      } else if (filterNorm === 'REPAIR_IN_PROGRESS') {
        if (roNorm !== 'REPAIR_IN_PROGRESS' && roNorm !== 'REPAIR_COMPLETE') return false;
      } else if (filterNorm === 'READY_FOR_PICKUP') {
        if (roNorm !== 'READY_FOR_PICKUP') return false;
      } else {
        if (roNorm !== filterNorm) return false;
      }
    }
    if (techFilter !== 'ALL' && ro.techId !== techFilter) return false;
    if (advisorFilter !== 'ALL' && ro.advisorId !== advisorFilter && ro.advisorName !== advisorFilter) return false;

    if (searchQuery.trim()) {
      return matchesROSearch(ro, searchQuery, users);
    }

    return true;
  }));

  return (
    <div className="space-y-6">
      
      {/* Top Header / Action Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight">
            Master Dashboard
          </h1>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Daily RO & Sales Tracker Board Toggle */}
          <button
            id="open-daily-sales-tracker-mgr"
            onClick={() => setViewSection(viewSection === 'DAILY_SALES' ? 'FLOOR' : 'DAILY_SALES')}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer ${
              viewSection === 'DAILY_SALES'
                ? 'bg-emerald-600 text-white border-2 border-emerald-300 ring-2 ring-emerald-400/40'
                : 'bg-emerald-700 hover:bg-emerald-800 text-white'
            }`}
            title="Open Daily Repair Order Count & Sales Tracker (Starts Sept 1, 2025)"
          >
            <BarChart3 className="w-4 h-4 text-emerald-200" />
            <span>Daily RO & Sales Tracker</span>
          </button>

          {/* Daily Parts Tracker Board Toggle */}
          <button
            id="open-parts-on-order-report-mgr"
            onClick={() => setViewSection(viewSection === 'PARTS_TRACKER' ? 'FLOOR' : 'PARTS_TRACKER')}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer ${
              viewSection === 'PARTS_TRACKER'
                ? 'bg-blue-600 text-white border-2 border-blue-300 ring-2 ring-blue-400/40'
                : 'bg-orange-600 hover:bg-orange-700 text-white'
            }`}
            title="Open Master Daily Parts Pipeline & Status Tracker"
          >
            <Truck className="w-4 h-4 text-orange-200" />
            <span>Daily Parts Tracker</span>
            {totalPartsOnOrderCount > 0 && (
              <span className="bg-orange-950 text-orange-200 text-[10px] px-1.5 py-0.2 rounded-full font-black border border-orange-400">
                {totalPartsOnOrderCount}
              </span>
            )}
          </button>

          {/* Service Manager Master Log & Parts Spreadsheet Button */}
          <button
            id="open-manager-log-spreadsheet-btn"
            onClick={() => setViewSection(viewSection === 'MANAGER_LOG' ? 'FLOOR' : 'MANAGER_LOG')}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer ${
              viewSection === 'MANAGER_LOG'
                ? 'bg-purple-600 text-white border-2 border-purple-300 ring-2 ring-purple-400/40'
                : 'bg-purple-700 hover:bg-purple-800 text-white'
            }`}
            title="Open Service Manager RO & Parts Spreadsheet Log"
          >
            <FileSpreadsheet className="w-4 h-4 text-purple-200" />
            <span>Service Manager Log</span>
          </button>

          {/* Personal Manager Notepad Button */}
          <button
            id="open-manager-notepad-btn"
            onClick={() => setIsNotepadOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer bg-amber-600 hover:bg-amber-700 text-white border border-amber-500 hover:shadow-md"
            title="Open Personal Checklist, Scratchpad & Quick References"
          >
            <CheckSquare className="w-4 h-4 text-amber-100" />
            <span>Manager Notepad</span>
          </button>

          {/* Quick Directories & Resources Dropdown */}
          <div ref={directoriesMenuRef} className="relative">
            <button
              id="open-directories-menu-mgr"
              type="button"
              onClick={() => setIsDirectoriesMenuOpen(prev => !prev)}
              className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer border ${
                isDirectoriesMenuOpen
                  ? 'bg-slate-700 text-white border-blue-400 ring-2 ring-blue-400/30'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-600'
              }`}
              title="Shop Directories, Numbers, Passwords & Recall Lists"
            >
              <BookOpen className="w-4 h-4 text-amber-400" />
              <span>Directories & Vaults</span>
              {totalDirectoriesCount > 0 && (
                <span className="bg-slate-900 text-amber-300 text-[10px] px-1.5 py-0.2 rounded-full font-black border border-slate-700 font-mono">
                  {totalDirectoriesCount}
                </span>
              )}
              <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isDirectoriesMenuOpen ? 'rotate-180 text-white' : ''}`} />
            </button>

            {isDirectoriesMenuOpen && (
              <div 
                id="manager-directories-dropdown"
                className="absolute right-0 top-full mt-2 w-72 sm:w-80 bg-white rounded-xl shadow-2xl border-2 border-slate-300 z-50 animate-in fade-in zoom-in-95 duration-100 text-slate-900 overflow-hidden"
              >
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-blue-600" />
                    <span className="font-black text-xs uppercase tracking-wider text-slate-700">Shop References</span>
                  </div>
                  <span className="text-[10px] font-bold text-slate-400">Quick Access</span>
                </div>

                <div className="p-1.5 divide-y divide-slate-100">
                  {/* Special Parts */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsDirectoriesMenuOpen(false);
                      openSpecialPartsModal();
                    }}
                    className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-amber-50/70 text-left transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-amber-100 text-amber-700 group-hover:bg-amber-200 transition-colors">
                        <Bookmark className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 group-hover:text-amber-800">Special Parts</div>
                        <div className="text-[10px] text-slate-500">Frequent & special order part numbers</div>
                      </div>
                    </div>
                    {specialParts.length > 0 && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-mono">
                        {specialParts.length}
                      </span>
                    )}
                  </button>

                  {/* Important Numbers */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsDirectoriesMenuOpen(false);
                      openImportantNumbersModal();
                    }}
                    className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-sky-50/70 text-left transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-sky-100 text-sky-700 group-hover:bg-sky-200 transition-colors">
                        <Phone className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 group-hover:text-sky-800">Important Numbers</div>
                        <div className="text-[10px] text-slate-500">Vendors, hotlines & towing contacts</div>
                      </div>
                    </div>
                    {importantNumbers.length > 0 && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-300 font-mono">
                        {importantNumbers.length}
                      </span>
                    )}
                  </button>

                  {/* Manager Passwords */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsDirectoriesMenuOpen(false);
                      openManagerPasswordsModal();
                    }}
                    className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-indigo-50/70 text-left transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-indigo-100 text-indigo-700 group-hover:bg-indigo-200 transition-colors">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 group-hover:text-indigo-800">Manager Passwords</div>
                        <div className="text-[10px] text-slate-500">Portals & DMS credentials vault</div>
                      </div>
                    </div>
                    {managerPasswords.length > 0 && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-300 font-mono">
                        {managerPasswords.length}
                      </span>
                    )}
                  </button>

                  {/* Recall Waiting List */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsDirectoriesMenuOpen(false);
                      openRecallWaitingModal();
                    }}
                    className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-red-50/70 text-left transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-red-100 text-red-700 group-hover:bg-red-200 transition-colors">
                        <ShieldAlert className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 group-hover:text-red-800">Recall Waiting List</div>
                        <div className="text-[10px] text-slate-500">Customers waiting on recall parts</div>
                      </div>
                    </div>
                    {recallWaitingList.length > 0 && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300 font-mono">
                        {recallWaitingList.length}
                      </span>
                    )}
                  </button>

                  {/* Internal Phone Extensions */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsDirectoriesMenuOpen(false);
                      openInternalExtensionModal();
                    }}
                    className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-teal-50/70 text-left transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-teal-100 text-teal-700 group-hover:bg-teal-200 transition-colors">
                        <PhoneForwarded className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 group-hover:text-teal-800">Phone Extensions</div>
                        <div className="text-[10px] text-slate-500">Dealership staff internal extensions</div>
                      </div>
                    </div>
                    {internalExtensions.length > 0 && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 border border-teal-300 font-mono">
                        {internalExtensions.length}
                      </span>
                    )}
                  </button>

                  {/* ProDemand (Mitchell 1) */}
                  <a
                    href="https://www.prodemand.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsDirectoriesMenuOpen(false)}
                    className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-red-50/80 text-left transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-red-100 text-red-700 group-hover:bg-red-200 transition-colors">
                        <Wrench className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 group-hover:text-red-800 flex items-center gap-1">
                          <span>ProDemand (Mitchell 1)</span>
                          <ExternalLink className="w-3 h-3 text-red-500 opacity-70" />
                        </div>
                        <div className="text-[10px] text-slate-500">OEM repair info, wiring diagrams & labor times</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300 font-mono uppercase">
                      Portal
                    </span>
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* ProDemand Quick Launch Button */}
          <a
            id="open-prodemand-btn-mgr"
            href="https://www.prodemand.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-extrabold bg-gradient-to-r from-red-600 via-rose-600 to-red-700 hover:from-red-700 hover:to-rose-800 text-white shadow-sm transition-all cursor-pointer border border-red-400/50 hover:shadow-md hover:scale-[1.02] active:scale-95"
            title="Open Mitchell 1 ProDemand OEM Repair Info & Labor Estimator"
          >
            <Wrench className="w-4 h-4 text-red-100" />
            <span>ProDemand</span>
            <ExternalLink className="w-3.5 h-3.5 text-red-200 opacity-90" />
          </a>

          {/* Primary Action Button */}
          <button
            id="create-new-ro-btn-mgr"
            onClick={() => setIsNewROModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-xs font-bold shadow-sm transition-colors cursor-pointer"
          >
            + Create New RO
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* NEW PARTS ORDER NOTIFICATIONS (Real-time sync with Parts Counter)          */}
      {/* ========================================================================= */}
      {partsAlertNotifications.length > 0 && viewSection === 'FLOOR' && (
        <div className="bg-gradient-to-r from-red-600 via-rose-600 to-amber-600 text-white rounded-2xl p-4 sm:p-5 shadow-lg border-2 border-red-400 space-y-3 animate-in fade-in slide-in-from-top-3 duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/20">
            <div className="flex items-center gap-3">
              <div className="relative">
                <span className="w-4 h-4 rounded-full bg-yellow-300 animate-ping absolute inset-0 m-auto" />
                <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center text-white font-black shadow-inner relative border border-white/30">
                  <Bell className="w-5 h-5 text-yellow-300 animate-bounce" />
                </div>
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base sm:text-lg font-black tracking-tight text-white flex items-center gap-2">
                    <span>NEW PARTS ORDER NOTIFICATIONS</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white text-rose-700 text-xs font-black uppercase tracking-wider shadow-xs">
                      {partsAlertNotifications.length} {partsAlertNotifications.length === 1 ? 'Alert' : 'Alerts'}
                    </span>
                  </h3>
                </div>
                <p className="text-xs text-rose-100 font-medium">
                  Service Advisor authorized repairs — action required to verify and place parts orders with suppliers.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setDismissedAlertIds(prev => {
                  const next = new Set(prev);
                  partsAlertNotifications.forEach(n => {
                    next.add(n.id);
                    if (n.roId) next.add(n.roId);
                  });
                  return next;
                });
                partsAlertNotifications.forEach(n => {
                  markNotificationRead(n.id);
                  dismissPartsOrderAlert(n.roId, n.id, false);
                });
              }}
              className="self-start sm:self-auto px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs font-bold transition-all border border-white/30 cursor-pointer flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Mark All Read</span>
            </button>
          </div>

          {/* Individual Notification Items */}
          <div className="space-y-2">
            {partsAlertNotifications.map(notif => {
              const notifRO = repairOrders.find(r => String(r.id) === String(notif.roId));
              return (
                <div
                  key={notif.id}
                  className="bg-black/25 hover:bg-black/35 backdrop-blur-xs rounded-xl p-3 border border-white/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all"
                >
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                    <span className="px-2 py-0.5 rounded-md bg-yellow-400 text-slate-900 font-black text-xs shrink-0 font-mono">
                      {notif.roNumber || notif.roId}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black text-white">{notif.title}</span>
                        <span className="text-[10px] text-white/70 font-mono">
                          {new Date(notif.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-[11px] text-rose-100 font-medium truncate sm:whitespace-normal">
                        {notif.message}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                    {notifRO && (
                      <button
                        type="button"
                        onClick={() => {
                          setDismissedAlertIds(prev => new Set([...prev, notif.id, notif.roId, `auto_alert_ro_${notif.roId}`, `auto_alert_ro_${String(notif.roId)}`, `parts_alert_${notif.roId}`]));
                          markNotificationRead(notif.id);
                          dismissPartsOrderAlert(notif.roId, notif.id, true);
                          setSelectedRO(notifRO);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white text-slate-900 hover:bg-yellow-300 text-xs font-black transition-colors shadow-xs cursor-pointer flex items-center gap-1"
                      >
                        {(() => {
                          const isFulfilledStatus = (st?: string) => [
                            'ORDERED', 'DAILY_ORDER', 'LOCAL_PURCHASE', 'SPECIAL_ORDER', 
                            'SPECIAL_ORDER_1_5_DAYS', 'VOR_UPGRADE', 'IN_TRANSIT', 
                            'RECEIVED', 'ISSUED_TO_TECH', 'IN_STOCK', 'DECLINED', 'CANCELLED'
                          ].includes(st || '');

                          const isNoPartsAlert = (notif.message || '').toLowerCase().includes('no part') ||
                            (notif.message || '').toLowerCase().includes('labor only') ||
                            (notif.message || '').toLowerCase().includes('labor-only') ||
                            (notif.title || '').toLowerCase().includes('no part') ||
                            (notif.title || '').toLowerCase().includes('labor only');

                          const neededParts = (notifRO.parts || []).filter(p => !isFulfilledStatus(p.status));
                          const neededQuoteParts = (notifRO.quote?.partsItems || []).filter(qp => !isFulfilledStatus(qp.status));
                          const hasPartsToOrder = !isNoPartsAlert && (neededParts.length > 0 || neededQuoteParts.length > 0);

                          if (hasPartsToOrder) {
                            return (
                              <>
                                <Package className="w-3.5 h-3.5 text-blue-600" />
                                <span>Order Parts Now</span>
                              </>
                            );
                          }
                          return (
                            <>
                              <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                              <span>View RO #{notifRO.id}</span>
                            </>
                          );
                        })()}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDismissedAlertIds(prev => new Set([...prev, notif.id, notif.roId, `auto_alert_ro_${notif.roId}`, `auto_alert_ro_${String(notif.roId)}`, `parts_alert_${notif.roId}`]));
                        markNotificationRead(notif.id);
                        dismissPartsOrderAlert(notif.roId, notif.id, false);
                      }}
                      className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/20 transition-colors cursor-pointer"
                      title="Dismiss notification"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Cadence Notification Alert for Service Manager */}
      {totalCallsDue > 0 && viewSection === 'FLOOR' && (
        <div className="p-4 bg-gradient-to-r from-red-50 to-amber-50 border border-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-black text-slate-900 flex items-center gap-2">
                <span>Dealership 2x/Week Customer Follow-Up Policy: {totalCallsDue} Calls Pending</span>
                {overdueCallsCount > 0 && (
                  <span className="bg-red-600 text-white text-[10px] font-bold px-2 py-0.2 rounded-full">
                    {overdueCallsCount} Overdue
                  </span>
                )}
                {dueTodayCallsCount > 0 && (
                  <span className="bg-amber-600 text-white text-[10px] font-bold px-2 py-0.2 rounded-full">
                    {dueTodayCallsCount} Due Today
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Ensure customers waiting on backordered parts, teardown, or lengthy repairs are contacted at least twice per week.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setViewSection('CALL_SHEET')}
            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-xs transition-colors shrink-0 cursor-pointer flex items-center gap-1.5"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span>Manage Dealership Call Log</span>
          </button>
        </div>
      )}

      {/* Today's Staff Attendance, Holiday & Event Banner for Service Manager */}
      {viewSection === 'FLOOR' && (todayHolidays.length > 0 || todayEvents.length > 0 || todayAbsences.length > 0) && (
        <div className="p-3.5 bg-gradient-to-r from-purple-50 via-indigo-50 to-amber-50 border border-purple-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs ${
              todayHolidays.length > 0 && todayAbsences.length === 0
                ? 'bg-red-600'
                : todayEvents.length > 0 && todayAbsences.length === 0
                ? 'bg-teal-600'
                : 'bg-purple-600'
            }`}>
              <CalendarDays className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-black text-slate-900 flex items-center gap-2 flex-wrap">
                {todayHolidays.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {todayHolidays.map(h => (
                      <span
                        key={h.id}
                        className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-md bg-red-600 text-white border border-red-700 shadow-2xs"
                      >
                        <span>🎉</span>
                        <span>{h.userName}</span>
                        {h.timeDetails && (
                          <span className="text-red-100 font-semibold">({h.timeDetails})</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
                {todayEvents.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {todayEvents.map(ev => (
                      <span
                        key={ev.id}
                        className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-md bg-teal-600 text-white border border-teal-700 shadow-2xs"
                      >
                        <span>⭐</span>
                        <span>{ev.userName}</span>
                        {ev.timeDetails && (
                          <span className="text-teal-100 font-semibold">({ev.timeDetails})</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
                {todayAbsences.length > 0 && (
                  <>
                    {(todayHolidays.length > 0 || todayEvents.length > 0) && <span className="text-slate-300">•</span>}
                    <span>Today's Staff Attendance: {todayAbsences.length} Member{todayAbsences.length > 1 ? 's' : ''} Out or Left Early</span>
                    <span className="text-slate-300">•</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {todayAbsences.map(e => (
                        <span 
                          key={e.id}
                          className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-white border border-purple-200 text-slate-800 shadow-2xs"
                        >
                          <span>
                            {e.leaveType === 'LEFT_EARLY'
                              ? '⏰'
                              : e.leaveType === 'SICK'
                              ? '🤒'
                              : e.leaveType === 'VACATION'
                              ? '🌴'
                              : e.leaveType === 'TRAINING'
                              ? '🎓'
                              : e.leaveType === 'LATE_ARRIVAL'
                              ? '⏱️'
                              : '📋'}
                          </span>
                          <span className="font-extrabold">{e.userName}</span>
                          <span className="text-slate-500 font-medium">
                            ({e.timeDetails || (e.leaveType === 'LEFT_EARLY' ? 'Left Early' : e.leaveType === 'SICK' ? 'Out Sick' : e.leaveType === 'TRAINING' ? 'Training' : e.leaveType === 'LATE_ARRIVAL' ? 'Late Arrival' : 'Vacation')})
                          </span>
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {todayAbsences.length === 0
                  ? todayHolidays.length > 0 && todayEvents.length > 0
                    ? 'Shop holiday and event scheduled on the Staff Calendar today.'
                    : todayHolidays.length > 0
                    ? 'Shop holiday scheduled on the Staff Calendar today.'
                    : 'Shop event scheduled on the Staff Calendar today.'
                  : "Keep shop job dispatch and technician workload aligned with today's staff coverage."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsStaffCalendarOpen(true)}
            className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 shadow-2xs flex items-center gap-1.5"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Open Staff Calendar</span>
          </button>
        </div>
      )}

      {viewSection === 'MANAGER_LOG' ? (
        <ManagerROPartsSpreadsheet onBackToDashboard={() => setViewSection('FLOOR')} />
      ) : viewSection === 'PARTS_TRACKER' ? (
        <DailyPartsTrackerBoard onOpenRO={(ro) => setSelectedRO(ro)} />
      ) : viewSection === 'DAILY_SALES' ? (
        <DailySalesTrackerBoard onBackToDashboard={() => setViewSection('FLOOR')} />
      ) : viewSection === 'CALL_SHEET' ? (
        <CustomerCallSheetWidget 
          onSelectRO={setSelectedRO}
          onOpenFollowUpModal={setSelectedFollowUpRO}
        />
      ) : (
        <>
      {restoreFeedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl flex items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{restoreFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setRestoreFeedback(null)}
            className="p-1 rounded-lg text-emerald-700 hover:bg-emerald-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bulkRestoredCount > 3 && (
        <div className="p-4 bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 border-2 border-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-black text-slate-900">
                {bulkRestoredCount} Master Log ROs are currently on the Shop Board
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Want to keep only the 3 ROs entered yesterday and clear the extra bulk-restored entries from this board? Your 86-row Service Manager Master Log stays untouched.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSyncModalMode('CLEANUP')}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-lg shadow-xs transition-colors shrink-0 cursor-pointer flex items-center gap-1.5"
          >
            <CheckSquare className="w-4 h-4" />
            <span>Keep Selected ROs &amp; Clear Extra</span>
          </button>
        </div>
      )}

      {/* Quick Status Pill Filters (Matching Service Advisor Flow Uniformity) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-2.5">
        
            {/* 1. Open RO's */}
            <button
              onClick={() => setStatusFilter('ALL')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                statusFilter === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 shadow-sm'
              }`}
            >
              <div className={`text-[10px] font-bold uppercase mb-1 truncate ${statusFilter === 'ALL' ? 'text-slate-300' : 'text-slate-500'}`}>
                Open RO's
              </div>
              <div className={`text-lg sm:text-xl font-black ${statusFilter === 'ALL' ? 'text-white' : 'text-slate-950'}`}>
                {openROsCount}
              </div>
            </button>

            {/* Cadence filter */}
            <button
              onClick={() => setStatusFilter(statusFilter === 'CALLS_DUE' ? 'ALL' : 'CALLS_DUE')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                statusFilter === 'CALLS_DUE'
                  ? 'bg-red-100 border-2 border-red-500 ring-2 ring-red-400/30 shadow-sm'
                  : 'bg-white border-slate-200 hover:bg-red-50/40 shadow-sm'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className={`text-[10px] font-bold uppercase truncate ${statusFilter === 'CALLS_DUE' ? 'text-red-900' : 'text-slate-500'}`}>
                  Calls Due (2x/Wk)
                </span>
                <PhoneCall className="w-3.5 h-3.5 text-red-600" />
              </div>
              <div className="text-lg sm:text-xl font-black text-slate-950">{totalCallsDue}</div>
            </button>

        {/* 2. Waiting Diag */}
        <button
          onClick={() => setStatusFilter(statusFilter === 'WAITING_DIAGNOSTICS' ? 'ALL' : 'WAITING_DIAGNOSTICS')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            statusFilter === 'WAITING_DIAGNOSTICS'
              ? 'bg-amber-100 border-2 border-amber-500 ring-2 ring-amber-400/30 shadow-sm'
              : 'bg-white border-slate-200 hover:bg-amber-50/40 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className={`text-[10px] font-bold uppercase truncate ${statusFilter === 'WAITING_DIAGNOSTICS' ? 'text-amber-900' : 'text-slate-500'}`}>
              Waiting Diag
            </span>
            <Clock className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="text-lg sm:text-xl font-black text-slate-950">{waitingDiagCount}</div>
        </button>

        {/* 3. In Diag */}
        <button
          onClick={() => setStatusFilter(statusFilter === 'IN_DIAG' ? 'ALL' : 'IN_DIAG')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            statusFilter === 'IN_DIAG'
              ? 'bg-blue-100 border-2 border-blue-500 ring-2 ring-blue-400/30 shadow-sm'
              : 'bg-white border-slate-200 hover:bg-blue-50/40 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className={`text-[10px] font-bold uppercase truncate ${statusFilter === 'IN_DIAG' ? 'text-blue-900' : 'text-slate-500'}`}>
              In Diag
            </span>
            <Wrench className="w-3.5 h-3.5 text-blue-600" />
          </div>
          <div className="text-lg sm:text-xl font-black text-slate-950">{inDiagCount}</div>
        </button>

        {/* 4. Estimate Done */}
        <button
          onClick={() => setStatusFilter(statusFilter === 'ESTIMATE_DONE' ? 'ALL' : 'ESTIMATE_DONE')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            statusFilter === 'ESTIMATE_DONE'
              ? 'bg-indigo-100 border-2 border-indigo-500 ring-2 ring-indigo-400/30 shadow-sm'
              : 'bg-white border-slate-200 hover:bg-indigo-50/40 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className={`text-[10px] font-bold uppercase truncate ${statusFilter === 'ESTIMATE_DONE' ? 'text-indigo-900' : 'text-slate-500'}`}>
              Estimate Done
            </span>
            <Calculator className="w-3.5 h-3.5 text-indigo-600" />
          </div>
          <div className="text-lg sm:text-xl font-black text-slate-950">{estimateDoneCount}</div>
        </button>

        {/* 5. Needs Approval */}
        <button
          onClick={() => setStatusFilter(statusFilter === 'WAITING_FOR_APPROVAL' ? 'ALL' : 'WAITING_FOR_APPROVAL')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            statusFilter === 'WAITING_FOR_APPROVAL'
              ? 'bg-orange-100 border-2 border-orange-500 ring-2 ring-orange-400/30 shadow-sm'
              : 'bg-white border-slate-200 hover:bg-orange-50/40 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className={`text-[10px] font-bold uppercase truncate ${statusFilter === 'WAITING_FOR_APPROVAL' ? 'text-orange-900' : 'text-slate-500'}`}>
              Needs Approval
            </span>
            <AlertTriangle className="w-3.5 h-3.5 text-orange-600" />
          </div>
          <div className="text-lg sm:text-xl font-black text-slate-950">{waitingApprovalCount}</div>
        </button>

        {/* 6. Approved */}
        <button
          onClick={() => setStatusFilter(statusFilter === 'APPROVED' ? 'ALL' : 'APPROVED')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            statusFilter === 'APPROVED'
              ? 'bg-teal-100 border-2 border-teal-500 ring-2 ring-teal-400/30 shadow-sm'
              : 'bg-white border-slate-200 hover:bg-teal-50/40 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className={`text-[10px] font-bold uppercase truncate ${statusFilter === 'APPROVED' ? 'text-teal-900' : 'text-slate-500'}`}>
              Approved
            </span>
            <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
          </div>
          <div className="text-lg sm:text-xl font-black text-slate-950">{approvedCount}</div>
        </button>

        {/* 7. Parts Ordered */}
        <button
          onClick={() => setStatusFilter(statusFilter === 'PARTS_ORDERED' ? 'ALL' : 'PARTS_ORDERED')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            statusFilter === 'PARTS_ORDERED'
              ? 'bg-purple-100 border-2 border-purple-500 ring-2 ring-purple-400/30 shadow-sm'
              : 'bg-white border-slate-200 hover:bg-purple-50/40 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className={`text-[10px] font-bold uppercase truncate ${statusFilter === 'PARTS_ORDERED' ? 'text-purple-900' : 'text-slate-500'}`}>
              Parts Ordered
            </span>
            <Package className="w-3.5 h-3.5 text-purple-600" />
          </div>
          <div className="text-lg sm:text-xl font-black text-slate-950">{partsOrderedCount}</div>
        </button>

        {/* 8. In Repair */}
        <button
          onClick={() => setStatusFilter(statusFilter === 'REPAIR_IN_PROGRESS' ? 'ALL' : 'REPAIR_IN_PROGRESS')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            statusFilter === 'REPAIR_IN_PROGRESS'
              ? 'bg-cyan-100 border-2 border-cyan-500 ring-2 ring-cyan-400/30 shadow-sm'
              : 'bg-white border-slate-200 hover:bg-cyan-50/40 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className={`text-[10px] font-bold uppercase truncate ${statusFilter === 'REPAIR_IN_PROGRESS' ? 'text-cyan-900' : 'text-slate-500'}`}>
              In Repair
            </span>
            <CheckCircle2 className="w-3.5 h-3.5 text-cyan-600" />
          </div>
          <div className="text-lg sm:text-xl font-black text-slate-950">{inRepairCount}</div>
        </button>

        {/* 9. Ready/Pickup */}
        <button
          onClick={() => setStatusFilter(statusFilter === 'READY_FOR_PICKUP' ? 'ALL' : 'READY_FOR_PICKUP')}
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            statusFilter === 'READY_FOR_PICKUP'
              ? 'bg-emerald-100 border-2 border-emerald-500 ring-2 ring-emerald-400/30 shadow-sm'
              : 'bg-white border-slate-200 hover:bg-emerald-50/40 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className={`text-[10px] font-bold uppercase truncate ${statusFilter === 'READY_FOR_PICKUP' ? 'text-emerald-900' : 'text-slate-500'}`}>
              Ready/Pickup
            </span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="text-lg sm:text-xl font-black text-slate-950">{readyPickupCount + completedCount}</div>
        </button>

      </div>

      {/* Live Parts Tracking & ETA Strip */}
      {partsInTransit.length > 0 && (
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-orange-600" />
              <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Live Parts Tracking & Estimated Arrivals
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-orange-600 font-bold">
                {partsInTransit.length} deliveries expected today
              </span>
              <button
                type="button"
                onClick={() => setIsPartsOnOrderModalOpen(true)}
                className="text-xs text-blue-600 hover:text-blue-800 font-bold hover:underline flex items-center gap-1 cursor-pointer bg-blue-50 px-2.5 py-1 rounded-md border border-blue-200"
              >
                <span>Open Full Master Report</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {partsInTransit.map(part => {
              const etaBadge = formatEtaBadge(part.estimatedArrival);
              const targetRO = repairOrders.find(r => r.id === part.roId);

              return (
                <div 
                  key={part.id}
                  onClick={() => targetRO && setSelectedRO(targetRO)}
                  className="bg-slate-50 p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-white transition-all cursor-pointer flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-xs text-blue-600">#{part.roId}</span>
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        etaBadge.pastDue ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'
                      }`}>
                        {etaBadge.text}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-800 mt-1.5 truncate">
                      {part.description}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5 truncate">
                      #{part.partNumber} • {part.vendor}
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-200/80 text-[10px] text-slate-500 flex items-center justify-between">
                    <span className="flex items-center gap-1 flex-wrap">
                      <span>Assigned Tech: <strong className="text-slate-700">{part.techName || 'Unassigned'}</strong></span>
                      {part.techName && (() => {
                        const tch = users.find(u => u.name === part.techName);
                        return tch?.employeeNumber ? (
                          <span className="font-mono text-[10px] font-bold px-1 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200">
                            {tch.employeeNumber}
                          </span>
                        ) : null;
                      })()}
                    </span>
                    <span className="text-blue-600 font-bold">View RO &rarr;</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Repair Orders Container (Matching Professional Polish Table Pattern) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-lg overflow-hidden flex flex-col">
        
        {/* Table Header with Search & Filter bar (Exact pattern from Theme) */}
        <div className="bg-slate-50 border-b border-slate-200 px-4 sm:px-6 py-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-bold text-slate-700 text-base">Live Repair Orders</h2>
            <span className="bg-slate-200 text-slate-700 text-xs font-bold px-2 py-0.5 rounded-full">
              {filteredROs.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {/* Search Input */}
            <div className="relative flex-1 md:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input 
                type="text" 
                placeholder="Search RO, Tech, or Customer..." 
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full text-sm pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white" 
              />
            </div>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as ROStatus | 'ALL')}
              className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-medium text-slate-700 focus:ring-2 focus:ring-blue-500 outline-none"
            >
              <option value="ALL">All Ticket Stages</option>
              <option value="WAITING_DIAGNOSTICS">1. Waiting Diagnostics</option>
              <option value="IN_DIAG">2. In Diag</option>
              <option value="ESTIMATE_DONE">3. Estimate Done</option>
              <option value="WAITING_FOR_APPROVAL">4. Waiting for Approval</option>
              <option value="APPROVED">5. Approved</option>
              <option value="DENIED">5b. Denied</option>
              <option value="PARTS_ORDERED">6. Parts Ordered (ETA)</option>
              <option value="PARTS_IN_TO_TECH">7. Parts In / To Tech</option>
              <option value="REPAIR_IN_PROGRESS">8. Repair in Progress</option>
              <option value="REPAIR_COMPLETE">9. Repair Complete</option>
              <option value="READY_FOR_PICKUP">10. Ready for Pickup</option>
              <option value="CLOSED">11. Closed</option>
            </select>

            {/* Service Writer (Advisor) Filter */}
            <select
              value={advisorFilter}
              onChange={e => setAdvisorFilter(e.target.value)}
              className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-medium text-slate-700 focus:ring-2 focus:ring-blue-500 outline-none"
            >
              <option value="ALL">All Service Writers</option>
              {serviceWriters.map(w => (
                <option key={w.id} value={w.id}>
                  {w.name}{w.employeeNumber ? ` #${w.employeeNumber}` : ''}
                </option>
              ))}
            </select>

            {/* Tech Filter */}
            <select
              value={techFilter}
              onChange={e => setTechFilter(e.target.value)}
              className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-medium text-slate-700 focus:ring-2 focus:ring-blue-500 outline-none"
            >
              <option value="ALL">All Techs</option>
              {technicians.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name}{t.employeeNumber ? ` ${t.employeeNumber}` : ''}
                </option>
              ))}
            </select>

            {/* Urgent Only Filter Button */}
            <button 
              onClick={() => setUrgentOnly(!urgentOnly)}
              className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                urgentOnly 
                  ? 'bg-red-500 text-white shadow-xs' 
                  : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
              }`}
            >
              Urgent
            </button>

            {/* View Switcher (Table vs Cards) */}
            <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white">
              <button
                onClick={() => handleSetDisplayMode('TABLE')}
                className={`p-1.5 transition-colors ${
                  displayMode === 'TABLE' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Table View (Professional Polish)"
              >
                <ListFilter className="w-4 h-4" />
              </button>
              <button
                onClick={() => handleSetDisplayMode('CARDS')}
                className={`p-1.5 transition-colors ${
                  displayMode === 'CARDS' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Cards View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>

          </div>
        </div>

        {/* Display: Table View (From Professional Polish HTML) */}
        {displayMode === 'TABLE' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 sticky top-0 z-10">
                <tr className="text-[11px] uppercase text-slate-400 border-b border-slate-200 font-bold">
                  <th className="px-6 py-3">RO #</th>
                  <th className="px-6 py-3">Customer & Vehicle</th>
                  <th className="px-6 py-3">Follow-Up (2x/Wk)</th>
                  <th className="px-6 py-3">Date Created</th>
                  <th className="px-6 py-3">Assigned Tech</th>
                  <th className="px-6 py-3">Current Status</th>
                  <th className="px-6 py-3">Parts Status / ETA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredROs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-slate-500">
                      <div className="flex flex-col items-center justify-center gap-2.5">
                        <p className="text-base font-semibold text-slate-700">No repair orders match your criteria.</p>
                        {repairOrders.length === 0 ? (
                          <div className="flex flex-col items-center gap-2.5 mt-1">
                            <p className="text-sm text-slate-500 max-w-md">
                              No open or active repair orders on the board right now. Pick specific tickets from your Master Log or create a new RO.
                            </p>
                            {restoreFeedback && (
                              <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
                                {restoreFeedback}
                              </p>
                            )}
                            <div className="flex items-center gap-2.5 flex-wrap justify-center mt-1">
                              <button
                                type="button"
                                onClick={() => setSyncModalMode('RESTORE')}
                                className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>Restore Selected ROs from Master Log</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsNewROModalOpen(true)}
                                className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Create New RO
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400">Try adjusting your status filter, search query, or technician filters above.</p>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredROs.map(ro => {
                    const statusInfo = STATUS_CONFIG[ro.status] || STATUS_CONFIG.CREATED;
                    const isWaitingParts = ro.status === 'WAITING_PARTS';
                    const activePart = ro.parts.find(p => p.status === 'IN_TRANSIT' || p.status === 'ORDERED');
                    const etaBadge = activePart ? formatEtaBadge(activePart.estimatedArrival) : null;
                    const techInitials = ro.techName
                      ? ro.techName.split(' ').map(n => n[0]).join('')
                      : '--';

                    return (
                      <tr 
                        key={ro.id}
                        id={`ro-row-${ro.id}`}
                        onClick={() => setSelectedRO(ro)}
                        className={`cursor-pointer transition-colors ${
                          ro.isUrgent 
                            ? 'bg-red-50/50 hover:bg-red-50' 
                            : isWaitingParts 
                            ? 'bg-orange-50/30 hover:bg-orange-50/50' 
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        {/* RO # */}
                        <td className="px-6 py-4 font-bold text-blue-600 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>#{ro.id}</span>
                            {ro.isUrgent && (
                              <span className="text-[9px] font-black uppercase tracking-wider text-red-600 bg-red-50 px-1.5 py-0.5 rounded border border-red-400">
                                HIGH PRIORITY
                              </span>
                            )}
                            {ro.isWaiter && (
                              <span className="text-[9px] font-black uppercase tracking-wider text-red-600 bg-red-50 px-1.5 py-0.5 rounded border border-red-400">
                                WAITER
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 font-normal mt-0.5 flex items-center gap-1 flex-wrap">
                            <span>Adv: {ro.advisorName}</span>
                            {(() => {
                              const adv = users.find(u => u.id === ro.advisorId || u.name === ro.advisorName);
                              return adv?.employeeNumber ? (
                                <span className="font-mono text-[10px] font-bold px-1 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                  {adv.employeeNumber}
                                </span>
                              ) : null;
                            })()}
                          </div>
                        </td>

                        {/* Customer & Vehicle */}
                        <td className="px-6 py-4">
                          <div className="font-semibold text-slate-800">
                            {ro.customerName}
                          </div>
                          <div className="text-xs text-slate-400">
                            {ro.vehicle.year} {ro.vehicle.make} {ro.vehicle.model}
                          </div>
                        </td>

                        {/* Customer Follow-Up Cadence */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          {(() => {
                            const cadence = getContactCadenceStatus(ro);
                            return (
                              <div>
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${cadence.badgeClass}`}>
                                  <PhoneCall className="w-2.5 h-2.5" />
                                  <span>{cadence.label}</span>
                                </span>
                                <div className="text-[10px] text-slate-400 mt-0.5">
                                  {cadence.lastContactText}
                                </div>
                              </div>
                            );
                          })()}
                        </td>

                        {/* Date Created */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-slate-600 text-xs">
                            {formatDateTime(ro.createdAt)}
                          </div>
                        </td>

                        {/* Assigned Tech */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          {ro.techName ? (
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 rounded-full bg-blue-100 flex items-center justify-center text-[10px] font-bold text-blue-700">
                                {techInitials}
                              </div>
                              <div>
                                <div className="flex items-center gap-1 flex-wrap">
                                  <span className="font-medium text-slate-700 text-xs">
                                    {ro.techName}
                                  </span>
                                  {(() => {
                                    const tch = users.find(u => u.id === ro.techId || u.name === ro.techName);
                                    return tch?.employeeNumber ? (
                                      <span className="font-mono text-xs font-bold px-1 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                        {tch.employeeNumber}
                                      </span>
                                    ) : null;
                                  })()}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-orange-600 font-semibold italic">
                              Unassigned
                            </span>
                          )}
                        </td>

                        {/* Current Status */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2 py-1 text-[10px] font-bold rounded-full uppercase border ${statusInfo.badgeClass}`}>
                            {statusInfo.label}
                          </span>
                          {ro.status === 'WAITING_DIAGNOSIS' && (
                            <div className="text-[10px] text-amber-700 font-medium mt-1 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                              <span>Waiting {formatDurationSince(ro.waitingDiagnosisAt)}</span>
                            </div>
                          )}
                          {(ro.status === 'BEING_DIAGNOSED' || ro.status === 'IN_BAY') && (
                            <div className="text-[10px] text-blue-700 font-medium mt-1 flex items-center gap-1">
                              <Wrench className="w-3 h-3 text-blue-600 shrink-0" />
                              <span>Diagnosing: {formatDurationSince(ro.diagnosisStartedAt)} active</span>
                            </div>
                          )}
                        </td>

                        {/* Parts Status / ETA */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          {ro.parts.length > 0 ? (
                            <div className="flex flex-col">
                              {activePart ? (
                                <>
                                  <span className="text-xs font-bold text-orange-600">
                                    {activePart.status.replace('_', ' ')}
                                  </span>
                                  <span className="text-[10px] text-slate-500 uppercase font-semibold">
                                    {etaBadge?.text}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <span className="text-xs font-bold text-emerald-600">
                                    In Hand / Issued
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    {ro.parts.length} part{ro.parts.length > 1 ? 's' : ''} staged
                                  </span>
                                </>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">No parts required</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* Display: Cards Grid View (Main RO Cards ~1/2" wider) */
          filteredROs.length === 0 ? (
            <div className="p-12 text-center text-slate-500 flex flex-col items-center justify-center gap-2.5">
              <p className="text-base font-semibold text-slate-700">No repair orders match your criteria.</p>
              {repairOrders.length === 0 ? (
                <div className="flex flex-col items-center gap-2.5 mt-1">
                  <p className="text-sm text-slate-500 max-w-md">
                    No open or active repair orders on the board right now. Pick specific tickets from your Master Log or create a new RO.
                  </p>
                  {restoreFeedback && (
                    <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
                      {restoreFeedback}
                    </p>
                  )}
                  <div className="flex items-center gap-2.5 flex-wrap justify-center mt-1">
                    <button
                      type="button"
                      onClick={() => setSyncModalMode('RESTORE')}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Restore Selected ROs from Master Log</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsNewROModalOpen(true)}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create New RO
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400">Try adjusting your status filter, search query, or technician filters above.</p>
              )}
            </div>
          ) : (
            <div className="p-3.5 sm:p-4.5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-4.5">
              {filteredROs.map(ro => (
                <ROCard 
                  key={ro.id} 
                  ro={ro} 
                  onClick={() => setSelectedRO(ro)} 
                  isMainCard={true}
                />
              ))}
            </div>
          )
        )}

      </div>
      </>
      )}

      {/* Customer Follow-Up Modal */}
      {selectedFollowUpRO && (
        <CustomerFollowUpModal
          ro={selectedFollowUpRO}
          onClose={() => setSelectedFollowUpRO(null)}
        />
      )}

      {/* Service Manager Master Parts on Order & ETA Control Report */}
      <ManagerPartsOnOrderModal
        isOpen={isPartsOnOrderModalOpen}
        onClose={() => setIsPartsOnOrderModalOpen(false)}
        onOpenRO={(ro) => setSelectedRO(ro, 'PARTS')}
      />

      {/* Service Manager: Technician Workload Modal (View all assigned ROs and click to see whole RO) */}
      <TechWorkloadModal
        isOpen={Boolean(selectedWorkloadTech)}
        onClose={() => setSelectedWorkloadTech(null)}
        tech={selectedWorkloadTech}
        repairOrders={repairOrders}
        onSelectRO={(ro) => {
          setSelectedRO(ro);
        }}
        onStartDiag={(roId) => startDiagnosis(roId)}
      />

      {/* Personal Manager Notepad & Scratchpad Modal */}
      <ManagerNotepadModal
        isOpen={isNotepadOpen}
        onClose={() => setIsNotepadOpen(false)}
      />

      {/* Selective Restore / Bulk Cleanup Modal */}
      <MasterLogBoardSyncModal
        isOpen={syncModalMode !== null}
        mode={syncModalMode || 'RESTORE'}
        onClose={() => setSyncModalMode(null)}
        onComplete={(msg) => setRestoreFeedback(msg)}
      />

    </div>
  );
};
