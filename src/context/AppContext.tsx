import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  User, 
  UserRole,
  RepairOrder, 
  ROStatus, 
  PartStatus, 
  PartItem, 
  UrgentNotification,
  CustomerContactRecord,
  CustomerContactType,
  CustomerContactOutcome,
  StatusHistory,
  RecommendedService,
  ShopChatMessage,
  Message,
  RepairQuote,
  QuoteStatus,
  LaborLineItem,
  QuotePartItem,
  WarrantyLaborTimePunch,
  WarrantyOperationType,
  ConcernPayType,
  Customer,
  VehiclePhoto,
  LinePhoto,
  InspectionChecklistItem,
  InspectionResultItem,
  InspectionSheet,
  StaffLeaveEntry,
  StaffLeaveType,
  LineApprovalStatus,
  ServiceAppointment,
  AppointmentStatus,
  TransportationType,
  ROChangeAlert,
  StandaloneQuote,
  StandaloneQuoteLine,
  StandaloneQuotePart,
  StandaloneQuoteStatus,
  RollToROParams,
  ROStickyNote,
  StickyNoteColor,
  SpecialPartNumber,
  ImportantNumberEntry,
  ManagerPasswordEntry,
  RecallWaitingEntry,
  InternalExtensionEntry
} from '../types';
import { ManagerSpreadsheetRow, ManagerLogStatus } from '../types/managerSpreadsheet';
import { doRoNumbersMatch, mapMasterLogStatusToROStatus } from '../utils/statusSyncMapping';
import { DEFAULT_INSPECTION_CHECKLIST } from '../data/defaultInspectionChecklist';
import { getInitialStaffLeaveEntries } from '../data/defaultStaffLeave';
import { getInitialServiceAppointments } from '../data/defaultAppointments';
import { calculateNextContactDate, formatContactType } from '../utils/cadenceUtils';
import { cleanRO3700, PAY_TYPE_RATES, isTechAddedConcernLine } from '../utils/formatters';
import { 
  INITIAL_USERS, 
  INITIAL_REPAIR_ORDERS, 
  STATUS_CONFIG, 
  INITIAL_SPECIAL_PARTS,
  INITIAL_IMPORTANT_NUMBERS,
  INITIAL_MANAGER_PASSWORDS,
  INITIAL_RECALL_WAITING_LIST,
  INITIAL_INTERNAL_EXTENSIONS,
  INITIAL_CUSTOMERS
} from '../data/mockData';
import { playNotificationChime, requestBrowserNotification } from '../utils/audio';
import {
  consolidateWoolwineCustomers,
  mergeTwoCustomers,
  isWoolwineCustomerName,
  updateROsForWoolwineConsolidation,
  updateQuotesForWoolwineConsolidation,
  DEFAULT_WOOLWINE_CUSTOMER
} from '../utils/customerMergeUtils';
import { isWoolwineVehicle } from '../utils/cadenceUtils';
import {
  subscribeToRepairOrders,
  subscribeToUsers,
  subscribeToNotifications,
  subscribeToShopSettings,
  subscribeToShopMessages,
  subscribeToCustomers,
  subscribeToStandaloneQuotes,
  saveShopMessage,
  deleteShopMessagesFromCloud,
  CHAT_MAX_AGE_MS,
  markShopMessagesReadInCloud,
  markShopChatNotificationsReadInCloud,
  syncRepairOrder,
  deleteRepairOrderDoc,
  syncUser,
  deleteUserDoc,
  syncNotification,
  syncCustomer,
  deleteCustomerDoc,
  syncStandaloneQuote,
  deleteStandaloneQuoteDoc,
  markNotificationReadDoc,
  markAllNotificationsReadDocs,
  syncShopSettings,
  fetchShopSettingsFromCloud,
  batchSyncRepairOrders,
  batchDeleteRepairOrders,
  addManagerSpreadsheetRowInCloud,
  clearAllROsFromFirestore,
  resetAllDataToCleanSlate,
  seedInitialDataIfEmpty,
  primeKnownROStatusMap,
} from '../lib/firestoreSync';
import { decodeVin, decodeVinOffline } from '../utils/vinDecoder';

interface AppContextType {
  shopName: string;
  setShopName: (name: string) => void;
  isInitialSetupCompleted: boolean;
  setIsInitialSetupCompleted: (completed: boolean) => void;
  isSetupWizardOpen: boolean;
  setIsSetupWizardOpen: (isOpen: boolean) => void;
  isCloudSynced: boolean;

  // Standalone Quote & Pre-RO Estimator Hub
  quotes: StandaloneQuote[];
  isQuoteBuilderOpen: boolean;
  setIsQuoteBuilderOpen: (open: boolean) => void;
  activeQuoteBuilderId: string | null;
  setActiveQuoteBuilderId: (id: string | null) => void;
  openQuoteBuilder: (quoteId?: string | null) => void;
  closeQuoteBuilder: () => void;
  createStandaloneQuote: (quoteData: Omit<StandaloneQuote, 'id' | 'quoteNumber' | 'createdAt' | 'updatedAt'>) => StandaloneQuote;
  updateStandaloneQuote: (quoteId: string, updates: Partial<StandaloneQuote>) => void;
  deleteStandaloneQuote: (quoteId: string) => void;
  convertQuoteToRepairOrder: (params: RollToROParams) => string;

  currentUser: User;
  users: User[];
  repairOrders: RepairOrder[];
  customers: Customer[];
  notifications: UrgentNotification[];
  selectedRO: RepairOrder | null;
  isNewROModalOpen: boolean;
  isLoginModalOpen: boolean;
  isStaffManagementOpen: boolean;
  isTimeCardCalculatorOpen: boolean;
  isCustomerDirectoryOpen: boolean;
  managerViewSection: 'FLOOR' | 'CALL_SHEET' | 'PARTS_TRACKER' | 'DAILY_SALES' | 'MANAGER_LOG';
  setManagerViewSection: (section: 'FLOOR' | 'CALL_SHEET' | 'PARTS_TRACKER' | 'DAILY_SALES' | 'MANAGER_LOG') => void;
  prefilledCustomerForNewRO: Customer | null;
  isSoundEnabled: boolean;
  pushPermission: NotificationPermission | 'default';
  isAuthenticated: boolean;
  setIsAuthenticated: (auth: boolean) => void;
  
  // Actions
  setCurrentUser: (user: User) => void;
  setSelectedRO: (ro: RepairOrder | null, tab?: 'DETAILS' | 'CHAT' | 'WARRANTY' | 'PARTS') => void;
  openROWithTab: (ro: RepairOrder, tab?: 'DETAILS' | 'CHAT' | 'WARRANTY' | 'PARTS') => void;
  selectedROModalTab: 'DETAILS' | 'CHAT' | 'WARRANTY' | 'PARTS' | null;
  setSelectedROModalTab: (tab: 'DETAILS' | 'CHAT' | 'WARRANTY' | 'PARTS' | null) => void;
  setIsNewROModalOpen: (isOpen: boolean) => void;
  setIsLoginModalOpen: (isOpen: boolean) => void;
  setIsStaffManagementOpen: (isOpen: boolean) => void;
  setIsTimeCardCalculatorOpen: (isOpen: boolean) => void;
  setIsCustomerDirectoryOpen: (isOpen: boolean) => void;
  setPrefilledCustomerForNewRO: (cust: Customer | null) => void;
  saveCustomer: (customer: Customer) => Promise<boolean>;
  deleteCustomer: (customerId: string) => Promise<void>;
  mergeCustomers: (primaryCustomerId: string, secondaryCustomerId: string, newPrimaryName?: string) => Promise<boolean>;
  consolidateWoolwineAccounts: () => Promise<{ merged: boolean; message: string }>;
  toggleSound: () => void;
  requestPushPermission: () => Promise<void>;
  
  // User Management
  addUser: (userData: Omit<User, 'id'>) => User;
  updateUser: (userId: string, updates: Partial<User>) => void;
  removeUser: (userId: string) => { success: boolean; message?: string };
  loginWithCredentials: (emailOrId: string, passwordOrPin: string) => { success: boolean; user?: User; message?: string };
  loginUser: (user: User, passwordOrPin: string) => { success: boolean; message?: string };
  logout: () => void;
  lockWorkstation: () => void;
  completeInitialSetup: (config: {
    shopName: string;
    manager: {
      name: string;
      email: string;
      employeeNumber?: string;
      password?: string;
      pin?: string;
      title?: string;
      phone?: string;
    };
    initialUsers: User[];
    startWithEmptyROs: boolean;
  }) => void;

  // RO & Shop Operations
  updateROStatus: (roId: string, newStatus: ROStatus, notes?: string, makeUrgent?: boolean) => void;
  startDiagnosis: (roId: string, notes?: string) => void;
  dispatchRO: (roId: string, techId: string, bay?: string) => void;
  reassignServiceWriter: (roId: string, newAdvisorId: string, notes?: string) => boolean;
  sendMessage: (roId: string, content: string, isUrgent?: boolean) => void;
  markROMessagesAsRead: (roId: string) => void;
  addPartOrder: (roId: string, part: Omit<PartItem, 'id' | 'roId'>) => void;
  addMultiplePartOrders: (roId: string, parts: Array<Omit<PartItem, 'id' | 'roId'>>) => void;
  updatePartStatus: (roId: string, partId: string, status: PartStatus, eta?: string, notes?: string) => void;
  updatePartItem: (roId: string, partId: string, updates: Partial<PartItem>) => void;
  markAllPartsOrderedOnRO: (roId: string, defaultEta?: string) => boolean;
  dismissPartsOrderAlert: (roId: string, notifId?: string, isClaimed?: boolean) => void;
  deletePartItem: (roId: string, partId: string) => void;
  createRepairOrder: (data: {
    roNumber?: string;
    customerName: string;
    customerPhone: string;
    vehicle: RepairOrder['vehicle'];
    advisorId?: string;
    advisorName?: string;
    primaryConcern?: string;
    concerns?: string[];
    concernPayTypes?: ConcernPayType[];
    concernTechIds?: (string | undefined)[];
    concernTechNames?: (string | undefined)[];
    promisedTime?: string;
    techId?: string;
    bay?: string;
    isUrgent?: boolean;
    isWaiter?: boolean;
    isTaxExempt?: boolean;
    taxExemptNumber?: string;
  }) => string;
  
  toggleCustomerTaxExempt: (roId: string, taxExemptNumber?: string) => boolean;
  addVehiclePhoto: (roId: string, photo: VehiclePhoto) => boolean;
  deleteVehiclePhoto: (roId: string, photoId: string) => boolean;
  addLinePhoto: (roId: string, photo: LinePhoto) => boolean;
  deleteLinePhoto: (roId: string, photoId: string) => boolean;
  updateLinePhotoCaption: (roId: string, photoId: string, caption: string) => boolean;
  markNotificationRead: (notifId: string) => void;
  markAllNotificationsRead: () => void;
  triggerNotification: (
    ro: RepairOrder,
    title: string,
    message: string,
    isUrgent: boolean,
    type: UrgentNotification['type'],
    targetRole?: UserRole,
    targetUserId?: string
  ) => void;
  deleteRepairOrder: (roId: string) => boolean;
  updateRepairOrderId: (oldRoId: string, newRoId: string) => Promise<{ success: boolean; error?: string }>;
  updateRepairOrderDetails: (roId: string, updates: Partial<RepairOrder>, options?: { isAutoSave?: boolean }) => boolean;
  updateOutMileage: (roId: string, outMileage: number | undefined, notes?: string, completeRepair?: boolean) => boolean;
  addRepairOrderConcern: (roId: string, concernText: string, payType?: ConcernPayType, techId?: string, techName?: string, initialLaborHours?: number | string, source?: 'CUSTOMER' | 'INSPECTION' | 'TECH') => boolean;
  updateTechCauseAndCorrection: (roId: string, cause: string, correction: string, options?: { isAutoSave?: boolean; notify?: boolean; concernCauses?: string[]; concernCorrections?: string[] }) => boolean;
  updateConcernPayType: (roId: string, concernIndex: number, payType: ConcernPayType) => boolean;
  updateConcernTech: (roId: string, concernIndex: number, techId: string, techName?: string) => boolean;
  updateConcernStatus: (roId: string, concernIndex: number, status: LineApprovalStatus) => boolean;
  updateRepairOrderConcernText: (roId: string, concernIndex: number, newText: string) => boolean;
  deleteRepairOrderConcern: (roId: string, concernIndex: number) => boolean;
  logCustomerContact: (
    roId: string, 
    contactData: {
      type: CustomerContactType;
      outcome: CustomerContactOutcome;
      summary: string;
      notes?: string;
      partsEtaDiscussed?: string;
      promisedDateDiscussed?: string;
      nextScheduledContactDate?: string;
      isPostRepairFollowUp?: boolean;
      postRepairOutcome?: 'SATISFIED_NO_CONCERNS' | 'HAS_NEW_CONCERNS' | 'LEFT_VOICEMAIL' | 'NO_ANSWER' | 'CUSTOMER_CALLBACK_REQUESTED';
    }
  ) => boolean;
  clearAllRepairOrders: () => void;
  resetAllDataToCleanSlateHandler: () => void;
  resetToDemoData: () => void;
  
  // Filter helper
  getFilteredROs: () => RepairOrder[];

  // Shop Team Chat & Person-to-Person Direct Messaging
  shopMessages: ShopChatMessage[];
  isChatBoxOpen: boolean;
  setIsChatBoxOpen: (open: boolean) => void;
  selectedChatRecipientId: string; // 'ALL' or user.id
  setSelectedChatRecipientId: (recipientId: string) => void;
  openDirectChat: (recipientUserId: string | 'ALL') => void;
  openShopChat: (targetRecipientId?: string) => void;
  sendShopChatMessage: (
    content: string, 
    recipientId?: string, 
    roId?: string, 
    isUrgent?: boolean
  ) => void;
  unreadShopMessages: ShopChatMessage[];
  unreadShopCount: number;
  latestUnreadShopMessage: ShopChatMessage | null;
  unreadCountBySender: Record<string, number>;
  markShopMessagesAsRead: (messageIds: string[]) => void;
  deleteShopMessage: (messageId: string) => void;

  // Tech Additional Recommendations & MPI Findings
  addRecommendedService: (roId: string, item: {
    serviceName: string;
    category?: RecommendedService['category'];
    urgency: 'SAFETY' | 'RECOMMENDED';
    notes?: string;
    cause?: string;
    correction?: string;
    laborHours?: number;
    payType?: ConcernPayType;
    inspectionItemId?: string;
  }) => boolean;
  updateRecommendedService: (
    roId: string,
    recId: string,
    updates: Partial<RecommendedService>
  ) => boolean;
  deleteRecommendedService: (roId: string, recId: string) => boolean;
  updateRecommendedServiceStatus: (
    roId: string, 
    recId: string, 
    status: 'APPROVED' | 'DECLINED', 
    declinedReason?: string
  ) => boolean;

  // 21-Point Multi-Point Inspection (MPI) System & Manager Customization
  inspectionChecklist: InspectionChecklistItem[];
  updateInspectionChecklist: (items: InspectionChecklistItem[]) => void;
  resetInspectionChecklistToDefaults: () => void;
  setInspectionItemResult: (
    roId: string, 
    itemId: string, 
    itemResult: Partial<InspectionResultItem>
  ) => void;
  passAllInspectionItems: (roId: string) => void;
  resetROInspection: (roId: string) => void;

  // Repair Quote Workflow (Initiated by Technician)
  activeQuoteRO: RepairOrder | null;
  openQuoteModal: (roId: string) => void;
  closeQuoteModal: () => void;
  saveRepairQuote: (roId: string, quote: RepairQuote, submitToAdvisor?: boolean, options?: { isAutoSave?: boolean; notify?: boolean }) => boolean;
  updateLineLaborHours: (roId: string, lineIndex: number, hoursVal: number | string) => boolean;
  updateQuoteStatus: (roId: string, status: 'APPROVED' | 'DECLINED', reason?: string) => boolean;

  // Warranty Labor Time Clock & Multi-Punch Tracking
  clockInToRO: (
    roId: string, 
    notes?: string, 
    operationType?: WarrantyOperationType,
    roLineNumber?: number
  ) => { success: boolean; message: string; punch?: WarrantyLaborTimePunch; autoClockedOutOf?: string };
  clockOutOfRO: (
    roId: string, 
    punchId?: string, 
    notes?: string
  ) => { success: boolean; message: string; durationMinutes?: number };
  addManualTimePunch: (roId: string, punch: Omit<WarrantyLaborTimePunch, 'id'>) => boolean;
  updateTimePunch: (roId: string, punchId: string, updates: Partial<WarrantyLaborTimePunch>) => boolean;
  deleteTimePunch: (roId: string, punchId: string) => boolean;

  // Active Workstation / Role View
  activeRoleView: UserRole;
  setActiveRoleView: (role: UserRole | null) => void;

  // Warranty Documentation & Print Feature
  activeWarrantyPrintRO: RepairOrder | null;
  openWarrantyPrintModal: (roId: string) => void;
  closeWarrantyPrintModal: () => void;

  // Repair Quote / Estimate Print Feature
  activeQuotePrintRO: RepairOrder | null;
  openQuotePrintModal: (roId: string) => void;
  closeQuotePrintModal: () => void;

  // Service Manager Staff Attendance & Calendar (Service Manager Only)
  staffLeaveEntries: StaffLeaveEntry[];
  addStaffLeaveEntry: (entry: Omit<StaffLeaveEntry, 'id' | 'createdAt' | 'createdByManagerId' | 'createdByManagerName'>) => boolean;
  updateStaffLeaveEntry: (id: string, updates: Partial<StaffLeaveEntry>) => boolean;
  deleteStaffLeaveEntry: (id: string) => boolean;
  isStaffCalendarOpen: boolean;
  setIsStaffCalendarOpen: (open: boolean) => void;

  // Service Appointment Calendar (Service Advisors & Service Manager)
  appointments: ServiceAppointment[];
  addAppointment: (data: Omit<ServiceAppointment, 'id' | 'createdAt' | 'updatedAt'>) => ServiceAppointment;
  updateAppointment: (id: string, updates: Partial<ServiceAppointment>) => boolean;
  deleteAppointment: (id: string) => boolean;
  clearAllAppointments: () => void;
  checkInAppointment: (id: string) => boolean;
  convertAppointmentToRO: (id: string) => string | null;
  isAppointmentCalendarOpen: boolean;
  setIsAppointmentCalendarOpen: (open: boolean) => void;

  // RO Change Alerts & Red Bell Notifications
  roChangeAlerts: Record<string, ROChangeAlert>;
  roChangeAlertsList: ROChangeAlert[];
  unreadROChangesCount: number;
  hasROChange: (roId: string, roObj?: RepairOrder) => boolean;
  clearROChangeAlert: (roId: string) => void;
  clearAllROChangeAlerts: () => void;
  recordROChange: (roId: string, changeSummary: string) => void;

  // Archived Repair Orders Hub
  isArchivedROsModalOpen: boolean;
  setIsArchivedROsModalOpen: (open: boolean) => void;
  openArchivedROsModal: () => void;
  closeArchivedROsModal: () => void;
  archiveRepairOrder: (roId: string, notes?: string) => boolean;
  unarchiveRepairOrder: (roId: string, targetStatus?: ROStatus, notes?: string) => boolean;

  // RO Digital Sticky Note
  setROStickyNote: (roId: string, note: { text: string; color?: StickyNoteColor; isUrgent?: boolean }) => boolean;
  removeROStickyNote: (roId: string) => boolean;
  isStickyNoteModalOpen: boolean;
  stickyNoteModalROId: string | null;
  openStickyNoteModal: (roId: string) => void;
  closeStickyNoteModal: () => void;

  // Special & Frequent Part Numbers (Service Manager Quick Reference)
  specialParts: SpecialPartNumber[];
  addSpecialPart: (category: string, partNumber: string, name?: string) => void;
  updateSpecialPart: (id: string, category: string, partNumber: string, name?: string) => void;
  deleteSpecialPart: (id: string) => void;
  isSpecialPartsModalOpen: boolean;
  setIsSpecialPartsModalOpen: (open: boolean) => void;
  openSpecialPartsModal: () => void;
  closeSpecialPartsModal: () => void;

  // Important Numbers Directory (Service Manager Quick Reference)
  importantNumbers: ImportantNumberEntry[];
  addImportantNumber: (category: string, name: string, number: string, notes?: string) => void;
  updateImportantNumber: (id: string, category: string, name: string, number: string, notes?: string) => void;
  deleteImportantNumber: (id: string) => void;
  isImportantNumbersModalOpen: boolean;
  setIsImportantNumbersModalOpen: (open: boolean) => void;
  openImportantNumbersModal: () => void;
  closeImportantNumbersModal: () => void;

  // Passwords & Portals Directory (Service Manager Quick Reference)
  managerPasswords: ManagerPasswordEntry[];
  addManagerPassword: (category: string, title: string, username: string, password: string, websiteUrl?: string, notes?: string) => void;
  updateManagerPassword: (id: string, category: string, title: string, username: string, password: string, websiteUrl?: string, notes?: string) => void;
  deleteManagerPassword: (id: string) => void;
  isManagerPasswordsModalOpen: boolean;
  setIsManagerPasswordsModalOpen: (open: boolean) => void;
  openManagerPasswordsModal: () => void;
  closeManagerPasswordsModal: () => void;

  // Recall Waiting on Parts Directory (Service Manager & Parts Waiting List)
  recallWaitingList: RecallWaitingEntry[];
  addRecallWaitingEntry: (entry: Omit<RecallWaitingEntry, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updateRecallWaitingEntry: (id: string, updates: Partial<RecallWaitingEntry>) => void;
  deleteRecallWaitingEntry: (id: string) => void;
  markRecallCustomerCalled: (id: string, dateCalled?: string) => void;
  isRecallWaitingModalOpen: boolean;
  setIsRecallWaitingModalOpen: (open: boolean) => void;
  openRecallWaitingModal: () => void;
  closeRecallWaitingModal: () => void;

  // Internal Phone & Extension Directory (By Name, Extension #, Department)
  internalExtensions: InternalExtensionEntry[];
  addInternalExtension: (entry: Omit<InternalExtensionEntry, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updateInternalExtension: (id: string, updates: Partial<InternalExtensionEntry>) => void;
  deleteInternalExtension: (id: string) => void;
  isInternalExtensionModalOpen: boolean;
  setIsInternalExtensionModalOpen: (open: boolean) => void;
  openInternalExtensionModal: () => void;
  closeInternalExtensionModal: () => void;

  // Employee Profitability & Labor Hours Ledger (Completely Standalone Spreadsheet)
  isEmployeeProfitabilityOpen: boolean;
  setIsEmployeeProfitabilityOpen: (open: boolean) => void;
  openEmployeeProfitability: () => void;
  closeEmployeeProfitability: () => void;
  isProfitLedgerPasswordModalOpen: boolean;
  setIsProfitLedgerPasswordModalOpen: (open: boolean) => void;
  openProfitLedgerPasswordModal: () => void;
  closeProfitLedgerPasswordModal: () => void;
  isProfitLedgerUnlocked: boolean;
  setIsProfitLedgerUnlocked: (unlocked: boolean) => void;
  profitLedgerPassword: string;
  updateProfitLedgerPassword: (newPass: string) => boolean;
  verifyProfitLedgerPassword: (password: string) => boolean;
  requestOpenProfitLedger: () => void;
  lockProfitLedger: () => void;

  // Recover specific ROs from Master RO & Parts Log if needed, or clean up bulk-restored ROs
  fetchMasterLogEntries: () => Promise<ManagerSpreadsheetRow[]>;
  restoreRepairOrdersFromMasterLog: (selectedRoNumbers?: string[]) => Promise<{ restoredCount: number; skippedCount: number }>;
  cleanupBulkRestoredROs: (keepRoNumbers: string[]) => Promise<{ removedCount: number; keptCount: number }>;
  syncROStatusFromMasterLog: (roNumber: string, masterStatus: ManagerLogStatus) => boolean;
}

const STORAGE_KEY_PROFIT_LEDGER_PASSWORD = 'dealership_profit_ledger_password_v1';
const STORAGE_KEY_RO_CHANGES = 'advisor_ro_change_alerts_v1';
const STORAGE_KEY_ROS = 'precision_auto_service_ros_v6_clean';
const STORAGE_KEY_ROS_BACKUP = 'precision_auto_service_ros_backup_v1';
const STORAGE_KEY_USER = 'precision_auto_active_user_v6_clean';
const STORAGE_KEY_USERS = 'precision_auto_users_v6_clean';
const STORAGE_KEY_NOTIFS = 'precision_auto_notifs_v6_clean';
const STORAGE_KEY_SHOP_NAME = 'precision_auto_shop_name_v6_clean';
const STORAGE_KEY_SETUP_DONE = 'precision_auto_setup_completed_v6_clean';
const STORAGE_KEY_WIPE_PERFORMED = 'precision_auto_wipe_performed_v6_clean';
const STORAGE_KEY_SESSION_AUTH = 'dealership_session_authenticated_v1';
const STORAGE_KEY_CUSTOMERS = 'the_hub_customers_cloud_cache_v1';
const STORAGE_KEY_INSPECTION_CHECKLIST = 'precision_auto_inspection_checklist_v1';
const STORAGE_KEY_STAFF_LEAVE = 'dealership_staff_leave_calendar_v1';
const STORAGE_KEY_APPOINTMENTS = 'dealership_service_appointments_v2_clean';
const STORAGE_KEY_RO_PURGE_ALL = 'dealership_purge_all_open_and_archived_ros_v1';

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Cloud sync status indicator
  const [isCloudSynced, setIsCloudSynced] = useState<boolean>(false);

  // Authentication gate state - requires staff login on new session visits
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(STORAGE_KEY_SESSION_AUTH) === 'true';
    } catch {
      return false;
    }
  });

  // Dealership/Shop Name
  const [shopName, setShopNameState] = useState<string>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_SHOP_NAME);
      if (stored && stored.trim()) {
        return stored.trim();
      }
      return 'Woolwine CDJR';
    } catch {
      return 'Woolwine CDJR';
    }
  });

  const setShopName = (name: string) => {
    setShopNameState(name);
    try {
      localStorage.setItem(STORAGE_KEY_SHOP_NAME, name);
    } catch {
      // ignore
    }
    syncShopSettings({ shopName: name });
  };

  // Initial Setup State
  const [isInitialSetupCompleted, setIsInitialSetupCompleted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_SETUP_DONE) === 'true';
    } catch {
      return false;
    }
  });

  const [isSetupWizardOpen, setIsSetupWizardOpen] = useState<boolean>(false);

  // Users state
  const [users, setUsers] = useState<User[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_USERS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((u: User) => ({
            ...u,
            employeeNumber: (u.employeeNumber && u.employeeNumber.trim()) 
              ? u.employeeNumber.trim() 
              : undefined
          }));
        }
      }
    } catch {
      // ignore
    }
    return INITIAL_USERS;
  });

  // Keep users cached locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(users));
    } catch {
      // ignore
    }
  }, [users]);
  
  // Current user initialization
  const [currentUser, setCurrentUserState] = useState<User>(() => {
    try {
      const savedUser = localStorage.getItem(STORAGE_KEY_USER);
      const savedUsersRaw = localStorage.getItem(STORAGE_KEY_USERS);
      const rawList: User[] = savedUsersRaw ? JSON.parse(savedUsersRaw) : INITIAL_USERS;
      const usersList: User[] = rawList.map((u: User) => ({
        ...u,
        employeeNumber: (u.employeeNumber && u.employeeNumber.trim()) 
          ? u.employeeNumber.trim() 
          : undefined
      }));

      if (savedUser) {
        const parsed = JSON.parse(savedUser);
        const match = usersList.find(u => 
          u.id === parsed.id || 
          (u.email && parsed.email && u.email.toLowerCase() === parsed.email.toLowerCase())
        );
        if (match) {
          return {
            ...match,
            employeeNumber: (match.employeeNumber && match.employeeNumber.trim()) || (parsed.employeeNumber && parsed.employeeNumber.trim()) || undefined
          };
        }
      }

      // If no valid match, default to the Service Manager or first employee in the roster
      const primaryManager = usersList.find(u => u.role === 'SERVICE_MANAGER');
      if (primaryManager) return primaryManager;
      if (usersList.length > 0) return usersList[0];
    } catch {
      // ignore
    }
    return INITIAL_USERS[0];
  });

  // Repair orders state - load from cached local storage until Firestore real-time sync arrives
  const [repairOrders, setRepairOrders] = useState<RepairOrder[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ROS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((ro: RepairOrder) => cleanRO3700(ro));
        }
      }
      const backup = localStorage.getItem(STORAGE_KEY_ROS_BACKUP);
      if (backup) {
        const parsedBackup = JSON.parse(backup);
        if (Array.isArray(parsedBackup) && parsedBackup.length > 0) {
          return parsedBackup.map((ro: RepairOrder) => cleanRO3700(ro));
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  const repairOrdersRef = useRef<RepairOrder[]>(repairOrders);
  repairOrdersRef.current = repairOrders;

  useEffect(() => {
    primeKnownROStatusMap(repairOrdersRef.current);
  }, []);

  // Notifications state
  const [notifications, setNotifications] = useState<UrgentNotification[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_NOTIFS);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  // Cloud Customers State
  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CUSTOMERS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const { consolidatedCustomers } = consolidateWoolwineCustomers(parsed);
          return consolidatedCustomers;
        }
      }
    } catch {
      // ignore
    }
    const { consolidatedCustomers } = consolidateWoolwineCustomers(INITIAL_CUSTOMERS);
    return consolidatedCustomers;
  });

  const [isCustomerDirectoryOpen, setIsCustomerDirectoryOpen] = useState(false);
  const [isArchivedROsModalOpen, setIsArchivedROsModalOpen] = useState(false);
  const [isStickyNoteModalOpen, setIsStickyNoteModalOpen] = useState(false);
  const [stickyNoteModalROId, setStickyNoteModalROId] = useState<string | null>(null);
  const [prefilledCustomerForNewRO, setPrefilledCustomerForNewRO] = useState<Customer | null>(null);

  const openStickyNoteModal = useCallback((roId: string) => {
    setStickyNoteModalROId(roId);
    setIsStickyNoteModalOpen(true);
  }, []);

  const closeStickyNoteModal = useCallback(() => {
    setIsStickyNoteModalOpen(false);
    setStickyNoteModalROId(null);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_CUSTOMERS, JSON.stringify(customers));
    } catch {
      // ignore
    }
  }, [customers]);

  // Standalone Quotes & Estimates State
  const STORAGE_KEY_STANDALONE_QUOTES = 'dealership_standalone_quotes';
  const [quotes, setQuotes] = useState<StandaloneQuote[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_STANDALONE_QUOTES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [isQuoteBuilderOpen, setIsQuoteBuilderOpen] = useState(false);
  const [activeQuoteBuilderId, setActiveQuoteBuilderId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_STANDALONE_QUOTES, JSON.stringify(quotes));
    } catch {
      // ignore
    }
  }, [quotes]);

  const [selectedROId, setSelectedROId] = useState<string | null>(null);
  const [selectedROModalTab, setSelectedROModalTab] = useState<'DETAILS' | 'CHAT' | 'WARRANTY' | 'PARTS' | null>(null);
  const [quoteModalROId, setQuoteModalROId] = useState<string | null>(null);
  const [quotePrintROId, setQuotePrintROId] = useState<string | null>(null);
  const [warrantyPrintROId, setWarrantyPrintROId] = useState<string | null>(null);
  const [isNewROModalOpen, setIsNewROModalOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isStaffManagementOpen, setIsStaffManagementOpen] = useState(false);
  const [isTimeCardCalculatorOpen, setIsTimeCardCalculatorOpen] = useState(false);
  const [isEmployeeProfitabilityOpen, setIsEmployeeProfitabilityOpen] = useState(false);
  const [isChatBoxOpen, setIsChatBoxOpen] = useState(false);

  const openEmployeeProfitability = useCallback(() => {
    setIsEmployeeProfitabilityOpen(true);
    setIsStaffManagementOpen(false);
    setIsTimeCardCalculatorOpen(false);
    setIsStaffCalendarOpen(false);
    setIsAppointmentCalendarOpen(false);
  }, []);

  const closeEmployeeProfitability = useCallback(() => {
    setIsEmployeeProfitabilityOpen(false);
    setIsProfitLedgerUnlocked(false);
  }, []);

  // Profit Ledger Additional Password Protection
  const [isProfitLedgerPasswordModalOpen, setIsProfitLedgerPasswordModalOpen] = useState(false);
  const [isProfitLedgerUnlocked, setIsProfitLedgerUnlocked] = useState(false);
  const [profitLedgerPassword, setProfitLedgerPasswordState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROFIT_LEDGER_PASSWORD);
      if (saved && saved.trim()) return saved.trim();
    } catch {
      // ignore
    }
    return '';
  });

  const updateProfitLedgerPassword = useCallback((newPass: string): boolean => {
    if (!newPass || !newPass.trim()) return false;
    const clean = newPass.trim();
    setProfitLedgerPasswordState(clean);
    try {
      localStorage.setItem(STORAGE_KEY_PROFIT_LEDGER_PASSWORD, clean);
    } catch {
      // ignore
    }
    return true;
  }, []);

  const verifyProfitLedgerPassword = useCallback((input: string): boolean => {
    const cred = (input || '').trim();
    if (!cred) return false;
    // Strictly verify against the password that was set or changed to - no default bypass
    return Boolean(profitLedgerPassword && cred === profitLedgerPassword);
  }, [profitLedgerPassword]);

  const requestOpenProfitLedger = useCallback(() => {
    setIsProfitLedgerUnlocked(false);
    setIsProfitLedgerPasswordModalOpen(true);
  }, []);

  const lockProfitLedger = useCallback(() => {
    setIsProfitLedgerUnlocked(false);
    setIsEmployeeProfitabilityOpen(false);
  }, []);

  const openProfitLedgerPasswordModal = useCallback(() => {
    setIsProfitLedgerPasswordModalOpen(true);
  }, []);

  const closeProfitLedgerPasswordModal = useCallback(() => {
    setIsProfitLedgerPasswordModalOpen(false);
  }, []);

  // 21-Point MPI Checklist (Configurable by Service Manager)
  const [inspectionChecklist, setInspectionChecklist] = useState<InspectionChecklistItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_INSPECTION_CHECKLIST);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((item: InspectionChecklistItem) => {
            if (item.id === 'insp_oil_fluid' && (!item.defaultRecommendationName || item.defaultRecommendationName === 'Engine Oil & Filter Service')) {
              return { ...item, defaultRecommendationName: 'Oil and filter change overdue' };
            }
            return item;
          });
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_INSPECTION_CHECKLIST;
  });

  // Service Manager Staff Attendance & Calendar (Service Manager Only)
  const [staffLeaveEntries, setStaffLeaveEntries] = useState<StaffLeaveEntry[]>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY_STAFF_LEAVE);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return getInitialStaffLeaveEntries();
  });
  const [isStaffCalendarOpen, setIsStaffCalendarOpen] = useState(false);
  const [managerViewSection, setManagerViewSection] = useState<'FLOOR' | 'CALL_SHEET' | 'PARTS_TRACKER' | 'DAILY_SALES' | 'MANAGER_LOG'>('FLOOR');

  // Service Appointment Calendar (Service Advisors & Service Manager)
  const [appointments, setAppointments] = useState<ServiceAppointment[]>(() => {
    try {
      localStorage.removeItem('dealership_service_appointments_v1');
      const cached = localStorage.getItem(STORAGE_KEY_APPOINTMENTS);
      if (cached !== null) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return getInitialServiceAppointments();
  });
  const [isAppointmentCalendarOpen, setIsAppointmentCalendarOpen] = useState(false);

  // Special & Frequent Part Numbers (Service Manager Quick Reference)
  const STORAGE_KEY_SPECIAL_PARTS = 'dealership_special_parts';
  const [specialParts, setSpecialParts] = useState<SpecialPartNumber[]>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY_SPECIAL_PARTS);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((p: any, idx: number) => ({
            id: p.id || `sp_${idx}`,
            category: p.category || 'General',
            partNumber: p.partNumber || '',
            name: p.name || '',
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
          }));
        }
      }
    } catch {}
    return INITIAL_SPECIAL_PARTS;
  });
  const [isSpecialPartsModalOpen, setIsSpecialPartsModalOpen] = useState(false);
  const openSpecialPartsModal = useCallback(() => setIsSpecialPartsModalOpen(true), []);
  const closeSpecialPartsModal = useCallback(() => setIsSpecialPartsModalOpen(false), []);

  // Important Numbers Directory (Service Manager Quick Reference)
  const STORAGE_KEY_IMPORTANT_NUMBERS = 'dealership_important_numbers';
  const [importantNumbers, setImportantNumbers] = useState<ImportantNumberEntry[]>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY_IMPORTANT_NUMBERS);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return INITIAL_IMPORTANT_NUMBERS;
  });
  const [isImportantNumbersModalOpen, setIsImportantNumbersModalOpen] = useState(false);
  const openImportantNumbersModal = useCallback(() => setIsImportantNumbersModalOpen(true), []);
  const closeImportantNumbersModal = useCallback(() => setIsImportantNumbersModalOpen(false), []);

  // Manager Passwords Directory (Service Manager Quick Reference)
  const STORAGE_KEY_MANAGER_PASSWORDS = 'dealership_manager_passwords';
  const [managerPasswords, setManagerPasswords] = useState<ManagerPasswordEntry[]>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY_MANAGER_PASSWORDS);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return INITIAL_MANAGER_PASSWORDS;
  });
  const [isManagerPasswordsModalOpen, setIsManagerPasswordsModalOpen] = useState(false);
  const openManagerPasswordsModal = useCallback(() => setIsManagerPasswordsModalOpen(true), []);
  const closeManagerPasswordsModal = useCallback(() => setIsManagerPasswordsModalOpen(false), []);

  // Recall Waiting on Parts Directory (Service Manager & Parts Waiting List)
  const STORAGE_KEY_RECALL_WAITING_LIST = 'dealership_recall_waiting_list';
  const [recallWaitingList, setRecallWaitingList] = useState<RecallWaitingEntry[]>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY_RECALL_WAITING_LIST);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return INITIAL_RECALL_WAITING_LIST;
  });
  const [isRecallWaitingModalOpen, setIsRecallWaitingModalOpen] = useState(false);
  const openRecallWaitingModal = useCallback(() => setIsRecallWaitingModalOpen(true), []);
  const closeRecallWaitingModal = useCallback(() => setIsRecallWaitingModalOpen(false), []);

  // Internal Phone & Extension Directory (By Name, Extension #, Department)
  const STORAGE_KEY_INTERNAL_EXTENSIONS = 'dealership_internal_extensions_list';
  const [internalExtensions, setInternalExtensions] = useState<InternalExtensionEntry[]>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY_INTERNAL_EXTENSIONS);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const hasFord = parsed.some((e: InternalExtensionEntry) => e.dealership === 'WOOLWINE_FORD');
          if (!hasFord) {
            const fordDefaults = INITIAL_INTERNAL_EXTENSIONS.filter(e => e.dealership === 'WOOLWINE_FORD');
            const combined = [...parsed.map((e: InternalExtensionEntry) => ({ ...e, dealership: e.dealership || 'WOOLWINE_CDJR' })), ...fordDefaults];
            try {
              localStorage.setItem(STORAGE_KEY_INTERNAL_EXTENSIONS, JSON.stringify(combined));
            } catch {}
            return combined;
          }
          return parsed.map((e: InternalExtensionEntry) => ({ ...e, dealership: e.dealership || 'WOOLWINE_CDJR' }));
        }
      }
    } catch {}
    return INITIAL_INTERNAL_EXTENSIONS;
  });
  const [isInternalExtensionModalOpen, setIsInternalExtensionModalOpen] = useState(false);
  const openInternalExtensionModal = useCallback(() => setIsInternalExtensionModalOpen(true), []);
  const closeInternalExtensionModal = useCallback(() => setIsInternalExtensionModalOpen(false), []);

  // RO Change Alerts & Red Bell Notifications
  const [roChangeAlerts, setRoChangeAlerts] = useState<Record<string, ROChangeAlert>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_RO_CHANGES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
    return {};
  });

  const recordROChange = useCallback((roId: string, changeSummary: string) => {
    const now = new Date().toISOString();
    setRepairOrders(currentROs => {
      const target = currentROs.find(r => r.id === roId);
      const roNum = target ? target.id : roId;
      const custName = target ? target.customerName : 'Customer';
      const vehDesc = target?.vehicle ? `${target.vehicle.year} ${target.vehicle.make} ${target.vehicle.model}` : 'Vehicle';
      const st = target ? target.status : 'CREATED';
      const advId = target?.advisorId;
      const advName = target?.advisorName;

      const newAlert: ROChangeAlert = {
        roId,
        roNumber: roNum,
        customerName: custName,
        vehicleDesc: vehDesc,
        status: st,
        changedAt: now,
        changeSummary: changeSummary || 'RO updated',
        advisorId: advId,
        advisorName: advName,
      };

      setRoChangeAlerts(alertPrev => {
        const next = { ...alertPrev, [roId]: newAlert };
        try {
          localStorage.setItem(STORAGE_KEY_RO_CHANGES, JSON.stringify(next));
        } catch {}
        return next;
      });

      return currentROs;
    });
  }, []);

  const clearROChangeAlert = useCallback((roId: string) => {
    setRoChangeAlerts(prev => {
      if (!prev[roId]) return prev;
      const next = { ...prev };
      delete next[roId];
      try {
        localStorage.setItem(STORAGE_KEY_RO_CHANGES, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const clearAllROChangeAlerts = useCallback(() => {
    setRoChangeAlerts({});
    try {
      localStorage.setItem(STORAGE_KEY_RO_CHANGES, JSON.stringify({}));
    } catch {}
  }, []);

  // Active Workstation / Role View state (Managers can inspect any workstation; other roles locked to their role)
  const [viewOverride, setViewOverride] = useState<UserRole | null>(null);
  const activeRoleView: UserRole = currentUser.role === 'SERVICE_MANAGER' ? (viewOverride || 'SERVICE_MANAGER') : currentUser.role;
  const setActiveRoleView = useCallback((role: UserRole | null) => {
    setViewOverride(role);
  }, []);

  // When currentUser changes, reset role view override
  useEffect(() => {
    setViewOverride(null);
  }, [currentUser.id, currentUser.role]);

  const hasROChange = useCallback((roId: string, roObj?: RepairOrder) => {
    const alert = roChangeAlerts[roId];
    if (!alert) return false;

    // Red Bell is strictly for the Service Advisor that has that ticket assigned
    const targetRO = roObj || repairOrders.find(r => r.id === roId);
    const assignedAdvisorId = targetRO?.advisorId || alert.advisorId;
    const assignedAdvisorName = targetRO?.advisorName || alert.advisorName;

    // If current user is a Service Advisor: only show if THIS advisor is assigned to this ticket
    if (currentUser.role === 'SERVICE_ADVISOR') {
      const idMatch = assignedAdvisorId ? assignedAdvisorId === currentUser.id : false;
      const nameMatch = assignedAdvisorName ? assignedAdvisorName.toLowerCase().trim() === currentUser.name.toLowerCase().trim() : false;
      return idMatch || nameMatch;
    }

    // If current user is a Service Manager:
    if (currentUser.role === 'SERVICE_MANAGER') {
      const idMatch = assignedAdvisorId ? assignedAdvisorId === currentUser.id : false;
      const nameMatch = assignedAdvisorName ? assignedAdvisorName.toLowerCase().trim() === currentUser.name.toLowerCase().trim() : false;
      if (idMatch || nameMatch) return true;
      if (activeRoleView === 'SERVICE_ADVISOR') {
        return Boolean(alert);
      }
      return false;
    }

    // Technicians, Parts Specialists, Sales, etc. NEVER see the red bell icon
    return false;
  }, [roChangeAlerts, repairOrders, currentUser.id, currentUser.name, currentUser.role, activeRoleView]);

  const roChangeAlertsList = useMemo(() => {
    const list = Object.values(roChangeAlerts);
    
    // Non-advisors / non-managers do not receive the Service Advisor RO change alerts
    if (currentUser.role !== 'SERVICE_ADVISOR' && currentUser.role !== 'SERVICE_MANAGER') {
      return [];
    }

    // For a Service Advisor: strictly filter to tickets assigned to THIS service advisor
    if (currentUser.role === 'SERVICE_ADVISOR') {
      const filtered = list.filter(a => {
        const targetRO = repairOrders.find(r => r.id === a.roId);
        const advId = targetRO?.advisorId || a.advisorId;
        const advName = targetRO?.advisorName || a.advisorName;
        const idMatch = advId ? advId === currentUser.id : false;
        const nameMatch = advName ? advName.toLowerCase().trim() === currentUser.name.toLowerCase().trim() : false;
        return idMatch || nameMatch;
      });
      return filtered.sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime());
    }

    // For Service Manager:
    if (currentUser.role === 'SERVICE_MANAGER') {
      if (activeRoleView === 'SERVICE_ADVISOR') {
        return list.sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime());
      }
      const filtered = list.filter(a => {
        const targetRO = repairOrders.find(r => r.id === a.roId);
        const advId = targetRO?.advisorId || a.advisorId;
        const advName = targetRO?.advisorName || a.advisorName;
        const idMatch = advId ? advId === currentUser.id : false;
        const nameMatch = advName ? advName.toLowerCase().trim() === currentUser.name.toLowerCase().trim() : false;
        return idMatch || nameMatch;
      });
      return filtered.sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime());
    }

    return [];
  }, [roChangeAlerts, repairOrders, currentUser.id, currentUser.name, currentUser.role, activeRoleView]);

  const unreadROChangesCount = roChangeAlertsList.length;

  const [selectedChatRecipientId, setSelectedChatRecipientId] = useState<string>('ALL');
  const [shopMessages, setShopMessages] = useState<ShopChatMessage[]>([]);
  const [readShopMessageIds, setReadShopMessageIds] = useState<Set<string>>(() => {
    try {
      const savedUser = localStorage.getItem(STORAGE_KEY_USER);
      const userId = savedUser ? JSON.parse(savedUser).id : null;
      if (userId) {
        const savedRead = localStorage.getItem(`shop_chat_read_ids_${userId}`);
        if (savedRead) {
          const arr = JSON.parse(savedRead);
          if (Array.isArray(arr)) {
            return new Set(arr);
          }
        }
      }
    } catch {
      // ignore
    }
    return new Set<string>();
  });

  const currentUserRef = useRef(currentUser);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  // When currentUser changes or shopMessages update, reload read message IDs & merge with cloud readBy & user record
  useEffect(() => {
    if (!currentUser?.id) return;
    try {
      const savedRead = localStorage.getItem(`shop_chat_read_ids_${currentUser.id}`);
      let readSet = new Set<string>();
      if (savedRead) {
        const arr = JSON.parse(savedRead);
        if (Array.isArray(arr)) {
          readSet = new Set(arr);
        }
      }
      // Also merge any messages already marked readBy currentUser in cloud
      shopMessages.forEach(m => {
        if (Array.isArray(m.readBy) && m.readBy.includes(currentUser.id)) {
          readSet.add(m.id);
        }
      });
      // Also merge user doc fields from Firestore
      if (Array.isArray(currentUser.readShopMessageIds)) {
        currentUser.readShopMessageIds.forEach(id => readSet.add(id));
      }
      if (currentUser.lastReadChatTimestamp) {
        const cutoff = new Date(currentUser.lastReadChatTimestamp).getTime();
        shopMessages.forEach(m => {
          if (new Date(m.timestamp).getTime() <= cutoff) {
            readSet.add(m.id);
          }
        });
      }
      setReadShopMessageIds(readSet);
      localStorage.setItem(`shop_chat_read_ids_${currentUser.id}`, JSON.stringify(Array.from(readSet)));
    } catch {
      // ignore
    }
  }, [currentUser?.id, currentUser?.lastReadChatTimestamp, shopMessages]);

  const markShopMessagesAsRead = useCallback((messageIds: string[]) => {
    if (!messageIds || messageIds.length === 0 || !currentUser?.id) return;

    // 1. Sync read state to Firestore cloud (both message docs and user profile doc)
    markShopMessagesReadInCloud(messageIds, currentUser.id);

    // 2. Mark any related UrgentNotifications of type SHOP_CHAT as read in memory and cloud
    const shopChatNotifIds: string[] = [];
    setNotifications(prev => {
      let changed = false;
      const updated = prev.map(n => {
        if (n.type === 'SHOP_CHAT' && !n.read) {
          changed = true;
          shopChatNotifIds.push(n.id);
          return { ...n, read: true };
        }
        return n;
      });
      if (changed) {
        try {
          localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify(updated));
        } catch {}
      }
      return changed ? updated : prev;
    });

    if (shopChatNotifIds.length > 0) {
      markShopChatNotificationsReadInCloud(shopChatNotifIds);
    }

    // 3. Update local read IDs state and localStorage
    setReadShopMessageIds(prev => {
      const next = new Set(prev);
      let changed = false;
      for (const id of messageIds) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      if (changed) {
        try {
          localStorage.setItem(`shop_chat_read_ids_${currentUser.id}`, JSON.stringify(Array.from(next)));
        } catch {
          // ignore
        }
        return next;
      }
      return prev;
    });
  }, [currentUser?.id]);

  // Unread messages intended for currentUser (not sent by currentUser)
  const unreadShopMessages = useMemo(() => {
    if (!currentUser || !currentUser.id) return [];
    const cutoff = currentUser.lastReadChatTimestamp ? new Date(currentUser.lastReadChatTimestamp).getTime() : 0;
    return shopMessages.filter(m => {
      if (m.senderId === currentUser.id) return false;
      const isForMe = !m.recipientId || m.recipientId === 'ALL' || m.recipientId === currentUser.id;
      if (!isForMe) return false;
      const isReadLocally = readShopMessageIds.has(m.id);
      const isReadInCloud = Array.isArray(m.readBy) && m.readBy.includes(currentUser.id);
      const isReadInUserDoc = Array.isArray(currentUser.readShopMessageIds) && currentUser.readShopMessageIds.includes(m.id);
      const isBeforeCutoff = cutoff > 0 && new Date(m.timestamp).getTime() <= cutoff;
      return !isReadLocally && !isReadInCloud && !isReadInUserDoc && !isBeforeCutoff;
    });
  }, [shopMessages, currentUser, readShopMessageIds]);

  const unreadShopCount = unreadShopMessages.length;

  const latestUnreadShopMessage = useMemo(() => {
    if (unreadShopMessages.length === 0) return null;
    return unreadShopMessages[unreadShopMessages.length - 1];
  }, [unreadShopMessages]);

  const unreadCountBySender = useMemo(() => {
    const map: Record<string, number> = {};
    for (const msg of unreadShopMessages) {
      if (!msg.recipientId || msg.recipientId === 'ALL') {
        map['ALL'] = (map['ALL'] || 0) + 1;
      } else {
        map[msg.senderId] = (map[msg.senderId] || 0) + 1;
      }
    }
    return map;
  }, [unreadShopMessages]);

  const deleteShopMessage = useCallback((messageId: string) => {
    if (!messageId) return;
    setShopMessages(prev => prev.filter(m => m.id !== messageId));
    deleteShopMessagesFromCloud([messageId]);
    setReadShopMessageIds(prev => {
      if (!prev.has(messageId)) return prev;
      const next = new Set(prev);
      next.delete(messageId);
      try {
        localStorage.setItem(`shop_chat_read_ids_${currentUser.id}`, JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  }, [currentUser?.id]);

  // Automatically delete any chat message that is over 24 hours old from Firestore and local state
  useEffect(() => {
    const purgeExpiredChatMessages = () => {
      const now = Date.now();
      setShopMessages(prev => {
        const expiredIds: string[] = [];
        const freshMessages = prev.filter(m => {
          const t = new Date(m.timestamp).getTime();
          if (!isNaN(t) && (now - t) > CHAT_MAX_AGE_MS) {
            expiredIds.push(m.id);
            return false;
          }
          return true;
        });

        if (expiredIds.length > 0) {
          deleteShopMessagesFromCloud(expiredIds);
          setReadShopMessageIds(rPrev => {
            const next = new Set(rPrev);
            expiredIds.forEach(id => next.delete(id));
            try {
              localStorage.setItem(`shop_chat_read_ids_${currentUser.id}`, JSON.stringify(Array.from(next)));
            } catch {}
            return next;
          });
        }

        return expiredIds.length > 0 ? freshMessages : prev;
      });

      // Also clean up any lingering SHOP_CHAT notifications older than 24 hours
      setNotifications(prev => {
        const expiredNotifIds: string[] = [];
        const fresh = prev.filter(n => {
          if (n.type === 'SHOP_CHAT') {
            const t = new Date(n.timestamp).getTime();
            if (!isNaN(t) && (now - t) > CHAT_MAX_AGE_MS) {
              expiredNotifIds.push(n.id);
              return false;
            }
          }
          return true;
        });
        if (expiredNotifIds.length > 0) {
          try {
            localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify(fresh));
          } catch {}
        }
        return fresh;
      });
    };

    purgeExpiredChatMessages();
    const intervalId = setInterval(purgeExpiredChatMessages, 60000);
    return () => clearInterval(intervalId);
  }, [currentUser?.id]);

  const openShopChat = useCallback((targetRecipientId?: string) => {
    if (targetRecipientId) {
      setSelectedChatRecipientId(targetRecipientId);
    } else {
      // When opening the chat box, check if there are unread messages:
      if (unreadShopMessages.length > 0) {
        // Direct messages to currentUser have highest priority
        const directUnread = [...unreadShopMessages].reverse().find(m => m.recipientId === currentUser?.id);
        if (directUnread) {
          setSelectedChatRecipientId(directUnread.senderId);
        } else {
          // Shop Floor announcement
          setSelectedChatRecipientId('ALL');
        }
      }
    }
    // Clear all unread alerts immediately upon opening shop chat
    if (unreadShopMessages.length > 0) {
      markShopMessagesAsRead(unreadShopMessages.map(m => m.id));
    }
    setIsChatBoxOpen(true);
  }, [unreadShopMessages, currentUser?.id, markShopMessagesAsRead]);
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'default'>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'default';
  });

  // Sync to local storage - only overwrite backup when non-empty to prevent accidental blank-outs
  useEffect(() => {
    try {
      if (isCloudSynced || (repairOrders && repairOrders.length > 0)) {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(repairOrders || []));
      }
      if (repairOrders && repairOrders.length > 0) {
        localStorage.setItem(STORAGE_KEY_ROS_BACKUP, JSON.stringify(repairOrders));
      }
    } catch {
      // ignore
    }
  }, [repairOrders, isCloudSynced]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify(notifications));
    } catch {
      // ignore
    }
  }, [notifications]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(currentUser));
    } catch {
      // ignore
    }
  }, [currentUser]);

  // Real-time Firestore Cloud Subscriptions
  useEffect(() => {
    // Automatically consolidate any legacy "Woolwine CDJR Inc" customer into "Woolwine CDJR"
    consolidateWoolwineAccounts();

    // Seed initial data ONLY if Firestore is brand new and not marked cleanSlateInitialized
    const isWiped = localStorage.getItem(STORAGE_KEY_WIPE_PERFORMED) === 'true';
    if (!isWiped) {
      seedInitialDataIfEmpty(INITIAL_USERS, INITIAL_REPAIR_ORDERS, shopName, INITIAL_CUSTOMERS);
    }

    // Subscribe to real-time Repair Orders
    let isInitialROLoad = true;
    const prevROMap = new Map<string, string>();

    const unsubscribeROs = subscribeToRepairOrders((cloudROs) => {
      // If cloud is empty or subscription returned 0 docs, keep repair orders clean and empty
      if (!cloudROs || cloudROs.length === 0) {
        setRepairOrders([]);
        setIsCloudSynced(true);
        return;
      }

      let ro37460NeedsSync: RepairOrder | null = null;
      const dedupedById = new Map<string, RepairOrder>();
      cloudROs.forEach((r: RepairOrder) => {
        const cleaned = cleanRO3700(r);
        let finalRO = cleaned;
        if ((cleaned.id === '37460' || cleaned.id === 'RO-37460' || cleaned.id.includes('37460')) && cleaned.customerName === 'Woolwine CDJR') {
          const updated = {
            ...cleaned,
            customerName: 'Woolwine Autoplex',
            updatedAt: new Date().toISOString()
          };
          ro37460NeedsSync = updated;
          finalRO = updated;
        }
        const key = String(finalRO.id || '').trim().toUpperCase();
        if (key && !dedupedById.has(key)) {
          dedupedById.set(key, finalRO);
        }
      });
      const sanitizedROs = Array.from(dedupedById.values());
      if (ro37460NeedsSync) {
        syncRepairOrder(ro37460NeedsSync);
      }
      setRepairOrders(sanitizedROs);
      setIsCloudSynced(true);
      try {
        if (sanitizedROs.length > 0) {
          localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(sanitizedROs));
          localStorage.setItem(STORAGE_KEY_ROS_BACKUP, JSON.stringify(sanitizedROs));
        }
      } catch {}

      if (isInitialROLoad) {
        cloudROs.forEach(r => {
          prevROMap.set(r.id, `${r.status}_${r.history?.length || 0}_${r.updatedAt || ''}_${r.recommendations?.length || 0}_${r.quote?.status || ''}_${r.parts?.length || 0}`);
        });
        isInitialROLoad = false;
        return;
      }

      cloudROs.forEach(r => {
        const sig = `${r.status}_${r.history?.length || 0}_${r.updatedAt || ''}_${r.recommendations?.length || 0}_${r.quote?.status || ''}_${r.parts?.length || 0}`;
        const prevSig = prevROMap.get(r.id);
        if (prevSig && prevSig !== sig) {
          const summary = r.lastChangeSummary || `Status: ${STATUS_CONFIG[r.status]?.label || r.status}`;
          recordROChange(r.id, summary);
        }
        prevROMap.set(r.id, sig);
      });
    });

    // Subscribe to real-time Users
    const unsubscribeUsers = subscribeToUsers((cloudUsers) => {
      if (cloudUsers.length > 0) {
        const normalizedUsers = cloudUsers.map((u) => ({
          ...u,
          employeeNumber: (u.employeeNumber && u.employeeNumber.trim())
            ? u.employeeNumber.trim()
            : undefined
        }));
        setUsers(normalizedUsers);
        try {
          localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(normalizedUsers));
        } catch {
          // ignore
        }
        // Keep active session user object current
        setCurrentUserState((prev) => {
          const fresh = normalizedUsers.find(u => 
            u.id === prev.id || 
            (u.email && prev.email && u.email.toLowerCase() === prev.email.toLowerCase())
          );
          if (fresh) return fresh;

          // If active user is no longer in the cloud roster, switch to the Service Manager or first employee
          const activeManager = normalizedUsers.find(u => u.role === 'SERVICE_MANAGER');
          return activeManager || normalizedUsers[0];
        });
        setIsCloudSynced(true);
      }
    });

    // Subscribe to real-time Notifications
    const unsubscribeNotifs = subscribeToNotifications((cloudNotifs) => {
      if (cloudNotifs.length > 0) {
        setNotifications(cloudNotifs);
      }
    });

    // Subscribe to real-time Shop Settings
    const unsubscribeSettings = subscribeToShopSettings((cloudSettings) => {
      if (cloudSettings) {
        if (cloudSettings.shopName && cloudSettings.shopName.trim()) {
          setShopNameState(cloudSettings.shopName.trim());
          localStorage.setItem(STORAGE_KEY_SHOP_NAME, cloudSettings.shopName.trim());
        }
        if (typeof cloudSettings.isSetupCompleted === 'boolean') {
          setIsInitialSetupCompleted(cloudSettings.isSetupCompleted);
          localStorage.setItem(STORAGE_KEY_SETUP_DONE, String(cloudSettings.isSetupCompleted));
          if (cloudSettings.isSetupCompleted) {
            setIsSetupWizardOpen(false);
          }
        }
        if (Array.isArray(cloudSettings.staffLeaveEntries)) {
          setStaffLeaveEntries(cloudSettings.staffLeaveEntries);
          try {
            localStorage.setItem(STORAGE_KEY_STAFF_LEAVE, JSON.stringify(cloudSettings.staffLeaveEntries));
          } catch {}
        }
        if (Array.isArray(cloudSettings.appointments)) {
          setAppointments(cloudSettings.appointments);
          try {
            localStorage.setItem(STORAGE_KEY_APPOINTMENTS, JSON.stringify(cloudSettings.appointments));
          } catch {}
        }
        if (Array.isArray(cloudSettings.specialParts)) {
          setSpecialParts(cloudSettings.specialParts);
          try {
            localStorage.setItem(STORAGE_KEY_SPECIAL_PARTS, JSON.stringify(cloudSettings.specialParts));
          } catch {}
        }
        if (Array.isArray(cloudSettings.importantNumbers)) {
          setImportantNumbers(cloudSettings.importantNumbers);
          try {
            localStorage.setItem(STORAGE_KEY_IMPORTANT_NUMBERS, JSON.stringify(cloudSettings.importantNumbers));
          } catch {}
        }
        if (Array.isArray(cloudSettings.managerPasswords)) {
          setManagerPasswords(cloudSettings.managerPasswords);
          try {
            localStorage.setItem(STORAGE_KEY_MANAGER_PASSWORDS, JSON.stringify(cloudSettings.managerPasswords));
          } catch {}
        }
        if (Array.isArray(cloudSettings.recallWaitingList)) {
          setRecallWaitingList(cloudSettings.recallWaitingList);
          try {
            localStorage.setItem(STORAGE_KEY_RECALL_WAITING_LIST, JSON.stringify(cloudSettings.recallWaitingList));
          } catch {}
        }
        if (Array.isArray(cloudSettings.internalExtensions)) {
          setInternalExtensions(cloudSettings.internalExtensions);
          try {
            localStorage.setItem(STORAGE_KEY_INTERNAL_EXTENSIONS, JSON.stringify(cloudSettings.internalExtensions));
          } catch {}
        }
      }
    });

    // Subscribe to real-time Shop Messages
    const knownShopMsgIds = new Set<string>();
    let isFirstShopMessagesLoad = true;

    const unsubscribeMessages = subscribeToShopMessages((cloudMessages) => {
      setShopMessages(cloudMessages);

      if (isFirstShopMessagesLoad) {
        cloudMessages.forEach(m => knownShopMsgIds.add(m.id));
        isFirstShopMessagesLoad = false;
        return;
      }

      const activeUser = currentUserRef.current;
      const incoming = cloudMessages.filter(m => 
        !knownShopMsgIds.has(m.id) &&
        m.senderId !== activeUser?.id &&
        (!m.recipientId || m.recipientId === 'ALL' || m.recipientId === activeUser?.id)
      );

      cloudMessages.forEach(m => knownShopMsgIds.add(m.id));

      if (incoming.length > 0) {
        const newest = incoming[incoming.length - 1];
        if (isSoundEnabled) {
          playNotificationChime(newest.isUrgent);
        }
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification(
              newest.recipientId === activeUser?.id
                ? `Direct chat from ${newest.senderName}`
                : `Shop Floor chat from ${newest.senderName}`,
              {
                body: newest.content,
                icon: '/favicon.ico'
              }
            );
          } catch {
            // ignore
          }
        }
      }
    });

    // Subscribe to real-time Customers in Google Cloud Firestore
    const unsubscribeCustomers = subscribeToCustomers((cloudCustomers) => {
      if (cloudCustomers.length > 0) {
        const { consolidatedCustomers, primaryCustomer, removedCustomerIds, wasConsolidated } = consolidateWoolwineCustomers(cloudCustomers);
        setCustomers(consolidatedCustomers);
        try {
          localStorage.setItem(STORAGE_KEY_CUSTOMERS, JSON.stringify(consolidatedCustomers));
        } catch {}

        if (wasConsolidated && primaryCustomer) {
          syncCustomer(primaryCustomer);
          removedCustomerIds.forEach(id => {
            deleteCustomerDoc(id);
          });
          setRepairOrders(prev => {
            const { updatedROs, changedCount } = updateROsForWoolwineConsolidation(prev, primaryCustomer);
            if (changedCount > 0) {
              updatedROs.filter(ro => ro.customerName === 'Woolwine CDJR').forEach(ro => syncRepairOrder(ro));
              return updatedROs;
            }
            return prev;
          });
          setQuotes(prev => {
            const { updatedQuotes, changedCount } = updateQuotesForWoolwineConsolidation(prev);
            if (changedCount > 0) {
              updatedQuotes.filter(q => q.customerName === 'Woolwine CDJR').forEach(q => syncStandaloneQuote(q));
              return updatedQuotes;
            }
            return prev;
          });
        }
      }
    });

    // Subscribe to real-time Standalone Quotes in Google Cloud Firestore
    const unsubscribeQuotes = subscribeToStandaloneQuotes((cloudQuotes) => {
      if (cloudQuotes && cloudQuotes.length > 0) {
        setQuotes(cloudQuotes);
      }
    });

    return () => {
      unsubscribeROs();
      unsubscribeUsers();
      unsubscribeNotifs();
      unsubscribeSettings();
      unsubscribeMessages();
      unsubscribeCustomers();
      unsubscribeQuotes();
    };
  }, []);

  // Ensure active session user is ALWAYS strictly synchronized with the current employee roster
  useEffect(() => {
    if (!users || users.length === 0) return;

    // Check if current user is an actual member of the shop's employee roster
    const match = users.find(u => 
      u.id === currentUser.id || 
      (u.email && currentUser.email && u.email.toLowerCase() === currentUser.email.toLowerCase())
    );

    if (!match) {
      // Current user is not in the roster (e.g. obsolete "Marcus Vance" in local storage).
      // Immediately switch to the Service Manager (e.g. Greg Saulters) or first staff member
      const designatedManager = users.find(u => u.role === 'SERVICE_MANAGER') || users[0];
      if (designatedManager) {
        setCurrentUserState(designatedManager);
        try {
          localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(designatedManager));
        } catch {
          // ignore
        }
      }
    } else {
      // If the current user was updated (name changed, title changed, cert level changed, etc.)
      if (
        match.name !== currentUser.name ||
        match.title !== currentUser.title ||
        match.role !== currentUser.role ||
        match.certificationLevel !== currentUser.certificationLevel ||
        match.phone !== currentUser.phone ||
        match.email !== currentUser.email
      ) {
        setCurrentUserState(match);
        try {
          localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(match));
        } catch {
          // ignore
        }
      }
    }
  }, [users, currentUser]);

  const selectedRO = useMemo(() => {
    const found = repairOrders.find(ro => ro.id === selectedROId);
    return found ? cleanRO3700(found) : null;
  }, [repairOrders, selectedROId]);

  const activeQuoteRO = useMemo(() => {
    const found = repairOrders.find(ro => ro.id === quoteModalROId);
    return found ? cleanRO3700(found) : null;
  }, [repairOrders, quoteModalROId]);

  const activeWarrantyPrintRO = useMemo(() => {
    if (!warrantyPrintROId) return null;
    const cleanId = warrantyPrintROId.trim();
    const cleanDigits = cleanId.replace(/\D/g, '');
    const found = repairOrders.find(ro => {
      if (ro.id === cleanId) return true;
      if (ro.id.toLowerCase() === cleanId.toLowerCase()) return true;
      if (cleanDigits && ro.id.replace(/\D/g, '') === cleanDigits) return true;
      return false;
    });
    if (found) return cleanRO3700(found);

    // Fallback RO for printout if ID not yet in memory
    const fallbackRO: RepairOrder = {
      id: cleanId.toUpperCase().startsWith('RO-') ? cleanId.toUpperCase() : `RO-${cleanId}`,
      customerName: 'Precision Customer',
      customerPhone: '601-765-2066',
      vehicle: {
        year: new Date().getFullYear(),
        make: 'Vehicle',
        model: '',
        vin: 'VIN ON FILE',
        mileage: 0,
      },
      createdAt: new Date().toISOString(),
      advisorId: currentUser.id,
      advisorName: currentUser.name,
      status: 'WAITING_DIAGNOSTICS',
      isUrgent: false,
      primaryConcern: 'Vehicle Service & Diagnostic Inspection',
      concerns: ['Vehicle Service & Diagnostic Inspection'],
      concernPayTypes: ['CUSTOMER_PAY'],
      concernTechIds: [],
      concernTechNames: [],
      parts: [],
      messages: [],
      history: [],
    };
    return fallbackRO;
  }, [repairOrders, warrantyPrintROId, currentUser]);

  const activeQuotePrintRO = useMemo(() => {
    if (!quotePrintROId) return null;
    const cleanId = quotePrintROId.trim();
    const cleanDigits = cleanId.replace(/\D/g, '');
    const found = repairOrders.find(ro => {
      if (ro.id === cleanId) return true;
      if (ro.id.toLowerCase() === cleanId.toLowerCase()) return true;
      if (cleanDigits && ro.id.replace(/\D/g, '') === cleanDigits) return true;
      return false;
    });
    if (found) return cleanRO3700(found);

    // Fallback RO for printout if ID not yet in memory (e.g. RO 37439)
    const fallbackRO: RepairOrder = {
      id: cleanId.toUpperCase().startsWith('RO-') ? cleanId.toUpperCase() : `RO-${cleanId}`,
      customerName: 'Precision Customer',
      customerPhone: '601-765-2066',
      vehicle: {
        year: new Date().getFullYear(),
        make: 'Vehicle',
        model: '',
        vin: 'VIN ON FILE',
        mileage: 0,
      },
      createdAt: new Date().toISOString(),
      advisorId: currentUser.id,
      advisorName: currentUser.name,
      status: 'WAITING_DIAGNOSTICS',
      isUrgent: false,
      primaryConcern: 'Inspection & Repair Estimate',
      concerns: ['Inspection & Repair Estimate'],
      concernPayTypes: ['CUSTOMER_PAY'],
      concernTechIds: [],
      concernTechNames: [],
      parts: [],
      messages: [],
      history: [],
    };
    return fallbackRO;
  }, [repairOrders, quotePrintROId, currentUser]);

  const setSelectedRO = (ro: RepairOrder | null, tab?: 'DETAILS' | 'CHAT' | 'WARRANTY' | 'PARTS') => {
    setSelectedROId(ro ? ro.id : null);
    if (tab) {
      setSelectedROModalTab(tab);
    } else if (!ro) {
      setSelectedROModalTab(null);
    }
    if (ro) {
      clearROChangeAlert(ro.id);
    }
  };

  const openROWithTab = (ro: RepairOrder, tab: 'DETAILS' | 'CHAT' | 'WARRANTY' | 'PARTS' = 'DETAILS') => {
    setSelectedROId(ro.id);
    setSelectedROModalTab(tab);
    clearROChangeAlert(ro.id);
  };

  const openQuoteModal = (roId: string) => {
    setQuoteModalROId(roId);
  };

  const closeQuoteModal = () => {
    setQuoteModalROId(null);
  };

  const openWarrantyPrintModal = (roId: string) => {
    setWarrantyPrintROId(roId);
  };

  const closeWarrantyPrintModal = () => {
    setWarrantyPrintROId(null);
  };

  const openQuotePrintModal = (roId: string) => {
    setQuotePrintROId(roId);
  };

  const closeQuotePrintModal = () => {
    setQuotePrintROId(null);
  };

  const openArchivedROsModal = () => {
    setIsArchivedROsModalOpen(true);
  };

  const closeArchivedROsModal = () => {
    setIsArchivedROsModalOpen(false);
  };

  const archiveRepairOrder = (roId: string, notes?: string): boolean => {
    const target = repairOrders.find(r => r.id === roId);
    if (!target) return false;
    updateROStatus(roId, 'CLOSED', notes || 'Archived and removed from active work stations');
    return true;
  };

  const unarchiveRepairOrder = (roId: string, targetStatus: ROStatus = 'READY_FOR_PICKUP', notes?: string): boolean => {
    const target = repairOrders.find(r => r.id === roId);
    if (!target) return false;
    const now = new Date().toISOString();
    const newHistoryItem = {
      id: `hist_${Date.now()}`,
      status: targetStatus,
      updatedBy: currentUser.id,
      updatedByName: currentUser.name,
      userRole: currentUser.role,
      timestamp: now,
      notes: notes || `Reopened & unarchived from Closed Archive by ${currentUser.name}`,
    };

    const updatedRO: RepairOrder = {
      ...target,
      status: targetStatus,
      isArchived: false,
      archivedAt: undefined,
      archivedBy: undefined,
      closedAt: undefined,
      history: [...target.history, newHistoryItem],
      updatedAt: now,
      lastChangeSummary: `Unarchived & Reopened: ${STATUS_CONFIG[targetStatus]?.label || targetStatus}`,
    };

    setRepairOrders(prev => prev.map(ro => ro.id === roId ? updatedRO : ro));
    syncRepairOrder(updatedRO);
    recordROChange(roId, `Unarchived & Reopened to ${STATUS_CONFIG[targetStatus]?.label || targetStatus}`);
    if (selectedRO && selectedRO.id === roId) {
      setSelectedRO(updatedRO);
    }
    return true;
  };

  // Sticky Note on Repair Order
  const setROStickyNote = (
    roId: string, 
    note: { text: string; color?: StickyNoteColor; isUrgent?: boolean }
  ): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const trimmedText = note.text.trim();
    if (!trimmedText) {
      return removeROStickyNote(roId);
    }

    const nowIso = new Date().toISOString();
    const existingNote = targetRO.stickyNote;

    let updatedEditHistory = existingNote?.editHistory ? [...existingNote.editHistory] : [];
    if (existingNote) {
      updatedEditHistory.push({
        editedAt: nowIso,
        editedByName: currentUser.name,
        editedByRole: currentUser.role,
        previousText: existingNote.text,
      });
    }

    const newStickyNote: ROStickyNote = {
      id: existingNote?.id || `sticky_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      text: trimmedText,
      color: note.color || (existingNote?.color || 'yellow'),
      authorId: existingNote ? existingNote.authorId : currentUser.id,
      authorName: existingNote ? existingNote.authorName : currentUser.name,
      authorRole: existingNote ? existingNote.authorRole : currentUser.role,
      createdAt: existingNote?.createdAt || nowIso,
      updatedAt: nowIso,
      lastEditedAt: existingNote ? nowIso : (existingNote?.lastEditedAt || undefined),
      lastEditedByName: existingNote ? currentUser.name : (existingNote?.lastEditedByName || undefined),
      lastEditedByRole: existingNote ? currentUser.role : (existingNote?.lastEditedByRole || undefined),
      editHistory: updatedEditHistory,
      isUrgent: note.isUrgent ?? (note.color === 'red'),
    };

    const updatedRO: RepairOrder = {
      ...targetRO,
      stickyNote: newStickyNote,
      updatedAt: nowIso,
      lastChangeSummary: `Sticky note ${existingNote ? 'updated' : 'pinned'} by ${currentUser.name}`,
    };

    setRepairOrders(prev => prev.map(r => r.id === roId ? updatedRO : r));
    syncRepairOrder(updatedRO);
    recordROChange(roId, `Sticky Note ${existingNote ? 'updated' : 'pinned'}: "${trimmedText.length > 35 ? trimmedText.substring(0, 35) + '...' : trimmedText}"`);
    if (selectedRO && selectedRO.id === roId) {
      setSelectedRO(updatedRO);
    }
    return true;
  };

  const removeROStickyNote = (roId: string): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO || !targetRO.stickyNote) return false;

    const nowIso = new Date().toISOString();
    const updatedRO: RepairOrder = {
      ...targetRO,
      stickyNote: null,
      updatedAt: nowIso,
      lastChangeSummary: `Sticky note removed by ${currentUser.name}`,
    };

    setRepairOrders(prev => prev.map(r => r.id === roId ? updatedRO : r));
    syncRepairOrder(updatedRO);
    recordROChange(roId, `Sticky Note removed by ${currentUser.name}`);
    if (selectedRO && selectedRO.id === roId) {
      setSelectedRO(updatedRO);
    }
    return true;
  };

  const setCurrentUser = (user: User) => {
    setCurrentUserState(user);
    try {
      localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(user));
    } catch {
      // ignore
    }
  };

  const toggleSound = () => {
    setIsSoundEnabled(prev => !prev);
  };

  const requestPushPermission = async () => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        const result = await Notification.requestPermission();
        setPushPermission(result);
        if (result === 'granted') {
          requestBrowserNotification(
            'Service Hub Alerts Enabled',
            'You will receive instant push notifications for urgent RO status changes and parts arrival.',
            false
          );
        }
      } catch {
        // ignore
      }
    }
  };

  // Add notification helper
  const triggerNotification = (
    ro: RepairOrder,
    title: string,
    message: string,
    isUrgent: boolean,
    type: UrgentNotification['type'],
    targetRole?: UserRole,
    targetUserId?: string
  ) => {
    const newNotif: UrgentNotification = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      roId: ro.id,
      roNumber: ro.id,
      title,
      message,
      timestamp: new Date().toISOString(),
      isUrgent,
      type,
      read: false,
      targetRole,
      targetUserId,
    };

    setNotifications(prev => {
      const nextNotifs = [newNotif, ...prev.slice(0, 49)];
      try {
        localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify(nextNotifs));
      } catch {
        // ignore
      }
      return nextNotifs;
    });
    syncNotification(newNotif);

    // When a part is requested, alert the Parts screen/specialist, NOT the technician on the tech screen
    const isPartsRequest = type === 'PARTS_UPDATE' || targetRole === 'PARTS_SPECIALIST' || title.toLowerCase().includes('part request') || title.toLowerCase().includes('parts request');
    const isTechScreen = activeRoleView === 'TECHNICIAN' || currentUser.role === 'TECHNICIAN';

    if (isPartsRequest && isTechScreen) {
      // Tech screen does not chime or trigger browser alert for parts requests
      return;
    }

    const isTargetedToOtherRole = targetRole && targetRole !== activeRoleView && targetRole !== currentUser.role && currentUser.role !== 'SERVICE_MANAGER';
    const isTargetedToOtherUser = targetUserId && targetUserId !== currentUser.id;

    if (!isTargetedToOtherRole && !isTargetedToOtherUser) {
      if (isSoundEnabled) {
        playNotificationChime(isUrgent);
      }

      if (isUrgent || type === 'STATUS_CHANGE') {
        requestBrowserNotification(`[${ro.id}] ${title}`, message, isUrgent);
      }
    }
  };

  // Update RO Status
  const updateROStatus = (
    roId: string, 
    newStatus: ROStatus, 
    notes?: string, 
    makeUrgent?: boolean
  ) => {
    if (currentUser.role === 'SALES') {
      return;
    }
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return;

    const isNowUrgent = makeUrgent !== undefined ? makeUrgent : (newStatus === 'WAITING_APPROVAL' || targetRO.isUrgent);
    const now = new Date().toISOString();

    let waitingDiagnosisAt = targetRO.waitingDiagnosisAt;
    let diagnosisStartedAt = targetRO.diagnosisStartedAt;
    let completedAt = targetRO.completedAt;
    let postRepairFollowUpDate = targetRO.postRepairFollowUpDate;
    let postRepairFollowUpCompleted = targetRO.postRepairFollowUpCompleted;

    if (newStatus === 'WAITING_DIAGNOSTICS' || newStatus === 'WAITING_DIAGNOSIS') {
      waitingDiagnosisAt = now;
    } else if (newStatus === 'IN_DIAG' || newStatus === 'BEING_DIAGNOSED' || newStatus === 'IN_BAY') {
      if (!diagnosisStartedAt) {
        diagnosisStartedAt = now;
      }
    } else if (newStatus === 'CLOSED' || newStatus === 'COMPLETED') {
      if (!completedAt) {
        completedAt = now;
      }
      if (!postRepairFollowUpDate) {
        // Automatically schedule 3-day post-repair customer follow-up call
        const followUpTarget = new Date(now);
        followUpTarget.setDate(followUpTarget.getDate() + 3);
        if (followUpTarget.getDay() === 0) {
          followUpTarget.setDate(followUpTarget.getDate() + 1); // roll past Sunday
        }
        postRepairFollowUpDate = followUpTarget.toISOString().split('T')[0];
        postRepairFollowUpCompleted = false;
      }
    }

    const newHistoryItem = {
      id: `hist_${Date.now()}`,
      status: newStatus,
      updatedBy: currentUser.id,
      updatedByName: currentUser.name,
      userRole: currentUser.role,
      timestamp: now,
      notes: notes || `Status changed to ${newStatus.replace(/_/g, ' ')} by ${currentUser.name}`,
    };

    const isApprovedStatus = newStatus === 'APPROVED';
    const isDeniedStatus = newStatus === 'DENIED';
    let updatedQuote = targetRO.quote;
    if (isApprovedStatus && updatedQuote && updatedQuote.status !== 'APPROVED') {
      updatedQuote = {
        ...updatedQuote,
        status: 'APPROVED',
        approvedAt: updatedQuote.approvedAt || now,
        approvedBy: updatedQuote.approvedBy || currentUser.name,
        updatedAt: now,
      };
    } else if (isDeniedStatus && updatedQuote && updatedQuote.status !== 'DECLINED') {
      updatedQuote = {
        ...updatedQuote,
        status: 'DECLINED',
        declinedAt: updatedQuote.declinedAt || now,
        declinedReason: notes || updatedQuote.declinedReason || 'Declined by customer',
        updatedAt: now,
      };
    }

    let updatedParts = targetRO.parts;
    if (isApprovedStatus) {
      updatedParts = targetRO.parts.map(p => {
        if (p.status === 'QUOTE_ONLY' || p.requestType === 'QUOTE_ONLY') {
          return {
            ...p,
            status: 'REQUESTED' as PartStatus,
            requestType: 'ORDER_NOW' as const,
            orderedAt: undefined,
            estimatedArrival: p.estimatedArrival && !p.estimatedArrival.toLowerCase().includes('quote') && !p.estimatedArrival.toLowerCase().includes('estimate')
              ? p.estimatedArrival
              : 'Customer Approved — Order Needed',
            notes: p.notes ? `${p.notes} (Customer Authorized — Order Parts)` : 'Customer Authorized — Order Parts',
          };
        }
        return p;
      });

      if (targetRO.quote?.partsItems) {
        targetRO.quote.partsItems.forEach((qp, idx) => {
          const alreadyExists = updatedParts.some(p => 
            (qp.sourcePartId && p.id === qp.sourcePartId) || 
            (qp.partNumber && p.partNumber && p.partNumber.trim().toUpperCase() === qp.partNumber.trim().toUpperCase()) ||
            (qp.description && p.description && p.description.trim().toLowerCase() === qp.description.trim().toLowerCase())
          );
          if (!alreadyExists) {
            const isLineDeclined = targetRO.quote?.lineStatuses?.[qp.roLineNumber || 1] === 'DECLINED';
            updatedParts.push({
              id: qp.sourcePartId || `qpart_approved_${Date.now()}_${idx}`,
              roId: targetRO.id,
              vendor: 'OEM / Parts Counter',
              partNumber: qp.partNumber || 'TBD',
              description: qp.description || 'Quoted Part',
              quantity: qp.quantity || 1,
              price: qp.unitPrice,
              status: isLineDeclined ? 'DECLINED' : 'REQUESTED',
              requestType: isLineDeclined ? 'QUOTE_ONLY' : 'ORDER_NOW',
              orderedAt: undefined,
              estimatedArrival: isLineDeclined ? undefined : 'Customer Approved — Order Needed',
              roLineNumber: qp.roLineNumber || 1,
              notes: isLineDeclined ? 'Declined by customer' : 'Customer authorized repair — place part order with supplier',
            });
          }
        });
      }
    } else if (isDeniedStatus) {
      updatedParts = targetRO.parts.map(p => {
        if (p.status === 'QUOTE_ONLY' || p.requestType === 'QUOTE_ONLY' || p.status === 'REQUESTED' || p.status === 'NEEDED') {
          return {
            ...p,
            status: 'DECLINED' as PartStatus,
            notes: p.notes ? `${p.notes} (Declined by customer)` : `Declined by customer${notes ? `: ${notes}` : ''}`,
          };
        }
        return p;
      });
    }

    const isClosedOrCompleted = newStatus === 'CLOSED' || newStatus === 'COMPLETED';
    const statusLabel = STATUS_CONFIG[newStatus]?.label || newStatus.replace(/_/g, ' ');
    const changeSummary = isClosedOrCompleted 
      ? `RO Closed & Archived: ${statusLabel}`
      : `Status: ${statusLabel}`;

    const updatedRO: RepairOrder = {
      ...targetRO,
      status: newStatus,
      parts: updatedParts,
      quote: updatedQuote,
      waitingDiagnosisAt,
      diagnosisStartedAt,
      completedAt,
      closedAt: isClosedOrCompleted ? (targetRO.closedAt || now) : undefined,
      isArchived: isClosedOrCompleted,
      archivedAt: isClosedOrCompleted ? (targetRO.archivedAt || now) : undefined,
      archivedBy: isClosedOrCompleted ? (targetRO.archivedBy || currentUser.name) : undefined,
      postRepairFollowUpDate,
      postRepairFollowUpCompleted,
      isUrgent: isClosedOrCompleted ? false : isNowUrgent,
      history: [...targetRO.history, newHistoryItem],
      updatedAt: now,
      lastChangeSummary: changeSummary,
    };

    // Optimistically update local state & sync to Firestore cloud
    setRepairOrders(prev => prev.map(ro => ro.id === roId ? updatedRO : ro));
    syncRepairOrder(updatedRO);
    recordROChange(roId, changeSummary);

    // If active selected RO is closed, update it in state
    if (selectedRO && selectedRO.id === roId) {
      setSelectedRO(updatedRO);
    }

    if (newStatus === 'APPROVED') {
      // Specifically target Service Manager, Parts Specialists, and the assigned Tech on this RO only
      triggerNotification(
        updatedRO,
        `📋 RO Approved: #${targetRO.id}`,
        `${currentUser.name} approved repairs for ${targetRO.customerName}.`,
        true,
        'STATUS_CHANGE',
        'SERVICE_MANAGER'
      );
      triggerNotification(
        updatedRO,
        `🚨 Parts Action: RO Approved #${targetRO.id}`,
        `Customer authorized repairs. Please verify and place parts orders now.`,
        true,
        'PARTS_UPDATE',
        'PARTS_SPECIALIST'
      );
      if (targetRO.techId) {
        triggerNotification(
          updatedRO,
          `🔧 Repairs Authorized: RO #${targetRO.id}`,
          `Customer approved repairs. Work is authorized to proceed.`,
          true,
          'STATUS_CHANGE',
          'TECHNICIAN',
          targetRO.techId
        );
      }
    } else if (isDeniedStatus) {
      triggerNotification(
        updatedRO,
        `RO Declined / Denied: #${targetRO.id}`,
        `${currentUser.name} marked RO as declined${notes ? ` (${notes})` : ''}.`,
        false,
        'STATUS_CHANGE'
      );
      triggerNotification(
        updatedRO,
        `🛑 RO Declined: #${targetRO.id}`,
        `Customer declined repair order. Quoted parts marked declined — do not order.`,
        false,
        'PARTS_UPDATE',
        'PARTS_SPECIALIST'
      );
      if (targetRO.techId) {
        triggerNotification(
          updatedRO,
          `⚠️ RO Declined: #${targetRO.id}`,
          `Customer declined repair order${notes ? ` (${notes})` : ''}.`,
          false,
          'STATUS_CHANGE',
          'TECHNICIAN',
          targetRO.techId
        );
      }
    } else {
      triggerNotification(
        updatedRO,
        `Status: ${newStatus.replace(/_/g, ' ')}`,
        `${currentUser.name} (${currentUser.title}) updated status. ${notes ? `Note: "${notes}"` : ''}`,
        isNowUrgent,
        'STATUS_CHANGE'
      );
    }
  };

  // Quick Action: Begin diagnosis
  const startDiagnosis = (roId: string, notes?: string) => {
    updateROStatus(
      roId, 
      'IN_DIAG', 
      notes || `Technician ${currentUser.name} commenced active diagnostic testing and inspection.`
    );
  };

  // Dispatch RO to a technician
  const dispatchRO = (roId: string, techId: string, _bay?: string) => {
    if (currentUser.role !== 'SERVICE_MANAGER' && currentUser.role !== 'SERVICE_ADVISOR') {
      console.warn('Technician assignment is only permitted by Service Manager and Service Advisor');
      return;
    }
    const tech = users.find(u => u.id === techId);
    if (!tech) return;

    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return;

    const now = new Date().toISOString();

    const newHistory = {
      id: `hist_${Date.now()}`,
      status: 'WAITING_DIAGNOSTICS' as ROStatus,
      updatedBy: currentUser.id,
      updatedByName: currentUser.name,
      userRole: currentUser.role,
      timestamp: now,
      notes: `Assigned by ${currentUser.name} to ${tech.name}. Staged and waiting to be diagnosed.`,
    };

    const updatedRO: RepairOrder = {
      ...targetRO,
      status: 'WAITING_DIAGNOSTICS',
      techId: tech.id,
      techName: tech.name,
      bay: '',
      dispatchedAt: now,
      waitingDiagnosisAt: now,
      history: [...targetRO.history, newHistory],
      updatedAt: now,
      lastChangeSummary: `Assigned to ${tech.name}`,
    };

    setRepairOrders(prev => prev.map(ro => ro.id === roId ? updatedRO : ro));
    syncRepairOrder(updatedRO);
    recordROChange(roId, `Assigned to ${tech.name}`);

    triggerNotification(
      updatedRO,
      `Job Assigned to ${tech.name}`,
      `Repair Order ${targetRO.id} for ${targetRO.customerName} (${targetRO.vehicle.year} ${targetRO.vehicle.make} ${targetRO.vehicle.model}) assigned to ${tech.name}. Staged and waiting to be diagnosed.`,
      true,
      'DISPATCH'
    );
  };

  // Reassign Service Writer (Advisor / Manager)
  const reassignServiceWriter = (roId: string, newAdvisorId: string, notes?: string): boolean => {
    if (currentUser.role === 'SALES' || currentUser.role === 'TECHNICIAN' || currentUser.role === 'PARTS_SPECIALIST') {
      alert('Permission Denied: Only Service Managers and Service Advisors can reassign Service Writers.');
      return false;
    }
    const newAdvisor = users.find(u => u.id === newAdvisorId);
    if (!newAdvisor) return false;

    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const prevAdvisorName = targetRO.advisorName || 'Unassigned';
    const now = new Date().toISOString();

    const newHistory = {
      id: `hist_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      status: targetRO.status,
      updatedBy: currentUser.id,
      updatedByName: currentUser.name,
      userRole: currentUser.role,
      timestamp: now,
      notes: notes || `Service Writer reassigned from ${prevAdvisorName} to ${newAdvisor.name}${newAdvisor.employeeNumber ? ` (#${newAdvisor.employeeNumber})` : ''} by ${currentUser.name}.`,
    };

    const updatedRO: RepairOrder = {
      ...targetRO,
      advisorId: newAdvisor.id,
      advisorName: newAdvisor.name,
      history: [...targetRO.history, newHistory],
      updatedAt: now,
      lastChangeSummary: `Service Writer: ${newAdvisor.name}`,
    };

    setRepairOrders(prev => prev.map(ro => ro.id === roId ? updatedRO : ro));
    syncRepairOrder(updatedRO);
    recordROChange(roId, `Service Writer: ${newAdvisor.name}`);

    triggerNotification(
      updatedRO,
      `Service Writer Reassigned`,
      `RO #${targetRO.id} (${targetRO.customerName}) reassigned to Service Writer ${newAdvisor.name}.`,
      false,
      'STATUS_CHANGE'
    );

    return true;
  };

  // Send message on an RO
  const sendMessage = (roId: string, content: string, isUrgent: boolean = false) => {
    if (currentUser.role === 'SALES') {
      return;
    }
    if (!content.trim()) return;

    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return;

    const newMsg: Message = {
      id: `msg_${Date.now()}`,
      roId: targetRO.id,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderRole: currentUser.role,
      content: content.trim(),
      timestamp: new Date().toISOString(),
      isUrgent,
      readBy: [currentUser.id],
    };

    const updatedRO: RepairOrder = {
      ...targetRO,
      isUrgent: isUrgent || targetRO.isUrgent,
      messages: [...(targetRO.messages || []), newMsg],
    };

    setRepairOrders(prev => prev.map(ro => ro.id === roId ? updatedRO : ro));
    syncRepairOrder(updatedRO);

    // If technician sends message -> notify SERVICE_ADVISOR & SERVICE_MANAGER
    // If advisor/manager sends message -> notify TECHNICIAN
    const targetRole: UserRole | undefined = 
      currentUser.role === 'TECHNICIAN' 
        ? 'SERVICE_ADVISOR' 
        : 'TECHNICIAN';

    triggerNotification(
      updatedRO,
      isUrgent ? `🚨 URGENT Message from ${currentUser.name}` : `💬 Message from ${currentUser.name}`,
      `[RO #${targetRO.id}] ${content.slice(0, 100)}${content.length > 100 ? '...' : ''}`,
      isUrgent,
      'NEW_MESSAGE',
      targetRole
    );
  };

  // Mark all messages on an RO as read by current user
  const markROMessagesAsRead = (roId: string) => {
    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO) return prev;

      let changed = false;
      const updatedMessages = (targetRO.messages || []).map(m => {
        const readBy = m.readBy || [];
        if (!readBy.includes(currentUser.id)) {
          changed = true;
          return { ...m, readBy: [...readBy, currentUser.id] };
        }
        return m;
      });

      if (!changed) return prev;

      // Check if any unread urgent messages remain for this user
      const hasUnreadUrgent = updatedMessages.some(m => m.isUrgent && !(m.readBy || []).includes(currentUser.id));

      const updatedRO: RepairOrder = {
        ...targetRO,
        isUrgent: hasUnreadUrgent ? targetRO.isUrgent : false,
        messages: updatedMessages,
      };

      syncRepairOrder(updatedRO);
      return prev.map(ro => ro.id === roId ? updatedRO : ro);
    });

    setNotifications(prev => prev.map(n => n.roId === roId ? { ...n, read: true } : n));
  };

  // Add Multiple Part Orders (Atomic batch insert)
  const addMultiplePartOrders = (roId: string, partsToAdd: Array<Omit<PartItem, 'id' | 'roId'>>) => {
    if (currentUser.role === 'SALES' || !partsToAdd.length) {
      return;
    }

    let updatedROToSync: RepairOrder | null = null;
    const isAuthorizedForPartStatus = true;

    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO) return prev;

      const newParts: PartItem[] = partsToAdd.map((part, idx) => {
        const defaultInitialStatus: PartStatus = part.requestType === 'QUOTE_ONLY' ? 'QUOTE_ONLY' : 'REQUESTED';
        const effectivePartStatus: PartStatus = isAuthorizedForPartStatus 
          ? part.status 
          : (part.status === 'NEEDED' || part.status === 'REQUESTED' || part.status === 'QUOTE_ONLY' ? part.status : defaultInitialStatus);

        let itemPrice: number | undefined = undefined;
        if (part.price !== undefined) {
          const clean = typeof part.price === 'string' ? String(part.price).replace(/[^0-9.-]/g, '') : part.price;
          if (clean !== '' && !isNaN(Number(clean))) {
            itemPrice = Number(Number(clean).toFixed(2));
          }
        }
        return {
          ...part,
          quantity: Math.max(1, Number(part.quantity) || 1),
          price: itemPrice,
          status: effectivePartStatus,
          id: (part as any).id || `prt_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 7)}`,
          roId,
          orderedAt: part.orderedAt || new Date().toISOString(),
        };
      });

      const isWaitingOnDelivery = newParts.some(newPart => 
        newPart.status === 'DAILY_ORDER' || 
        newPart.status === 'LOCAL_PURCHASE' ||
        newPart.status === 'SPECIAL_ORDER_1_5_DAYS' ||
        newPart.status === 'SPECIAL_ORDER' || 
        newPart.status === 'VOR_UPGRADE' || 
        newPart.status === 'ORDERED' || 
        newPart.status === 'IN_TRANSIT' || 
        (newPart.status === 'REQUESTED' && newPart.requestType !== 'QUOTE_ONLY')
      );
      const newROStatus = isWaitingOnDelivery ? 'WAITING_PARTS' : targetRO.status;

      const newHistoryEntries = newParts.map((newPart, idx) => {
        const effectivePartStatus = newPart.status;
        let historyNote = `[Parts Dept] Added part #${newPart.partNumber} (${newPart.description}) from ${newPart.vendor || 'supplier'}. Status: ${effectivePartStatus.replace(/_/g, ' ')}`;
        if (effectivePartStatus === 'QUOTE_ONLY' || newPart.requestType === 'QUOTE_ONLY') {
          historyNote = `[Parts Quote Request] Tech ${currentUser.name} requested parts quote/pricing for #${newPart.partNumber} (${newPart.description}) (Quote Only).`;
        } else if (newPart.requestType === 'ORDER_NOW') {
          historyNote = `[Parts Order Request] Tech ${currentUser.name} requested to ORDER #${newPart.partNumber} (${newPart.description}) (Order Now).`;
        } else if (effectivePartStatus === 'IN_STOCK' || effectivePartStatus === 'ISSUED_TO_TECH') {
          historyNote = `[Parts Dept] Added IN STOCK part #${newPart.partNumber} (${newPart.description}) from ${newPart.vendor || 'inventory'}.`;
        } else if (effectivePartStatus === 'LOCAL_PURCHASE') {
          historyNote = `[Parts Dept] Dispatched LOCAL PURCHASE for part #${newPart.partNumber} (${newPart.description}) from ${newPart.vendor || 'local supplier'}. ETA: ${newPart.estimatedArrival || 'Today'}`;
        } else if (effectivePartStatus === 'DAILY_ORDER') {
          historyNote = `[Parts Dept] Placed DAILY ORDER for part #${newPart.partNumber} (${newPart.description}) from ${newPart.vendor || 'supplier'}. ETA: ${newPart.estimatedArrival || 'TBD'}`;
        } else if (effectivePartStatus === 'SPECIAL_ORDER_1_5_DAYS' || effectivePartStatus === 'SPECIAL_ORDER') {
          historyNote = `[Parts Dept] Placed SPECIAL ORDER 1-5 DAYS for part #${newPart.partNumber} (${newPart.description}) from ${newPart.vendor || 'supplier'}. ETA: ${newPart.estimatedArrival || 'TBD'}`;
        } else if (effectivePartStatus === 'VOR_UPGRADE') {
          historyNote = `[Parts Dept] Placed VOR UPGRADE order for part #${newPart.partNumber} (${newPart.description}) from ${newPart.vendor || 'supplier'}. ETA: ${newPart.estimatedArrival || 'TBD'}`;
        } else if (effectivePartStatus === 'RECEIVED') {
          historyNote = `[Parts Dept] Added part #${newPart.partNumber} (${newPart.description}) as in-stock/received.`;
        } else if (effectivePartStatus === 'REQUESTED') {
          historyNote = `[Parts Request] Part request submitted for #${newPart.partNumber} (${newPart.description}). Pending classification by Parts/Service Manager.`;
        }

        return {
          id: `hist_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
          status: newROStatus,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: new Date().toISOString(),
          notes: historyNote,
        };
      });

      // If quote exists on RO, automatically merge parts so labor and parts come together on the quote
      let mergedQuote = targetRO.quote;
      if (mergedQuote) {
        let nextPartsItems = [...(mergedQuote.partsItems || [])];
        for (const newPart of newParts) {
          const matchIdx = nextPartsItems.findIndex(qp => 
            qp.sourcePartId === newPart.id || 
            (newPart.partNumber && newPart.partNumber !== 'TBD' && qp.partNumber && qp.partNumber !== 'TBD' && qp.partNumber.trim().toUpperCase() === newPart.partNumber.trim().toUpperCase())
          );
          const partPrice = (newPart.price !== undefined && Number(newPart.price) > 0) ? Number(newPart.price) : 0;
          const effectiveQty = Math.max(1, Number(newPart.quantity) || 1);
          if (matchIdx >= 0) {
            nextPartsItems[matchIdx] = {
              ...nextPartsItems[matchIdx],
              description: newPart.description || newPart.name || nextPartsItems[matchIdx].description,
              partNumber: newPart.partNumber || nextPartsItems[matchIdx].partNumber,
              quantity: effectiveQty,
              unitPrice: partPrice > 0 ? partPrice : nextPartsItems[matchIdx].unitPrice,
              subtotal: effectiveQty * (partPrice > 0 ? partPrice : (Number(nextPartsItems[matchIdx].unitPrice) || 0)),
              sourcePartId: newPart.id,
              roLineNumber: newPart.roLineNumber || nextPartsItems[matchIdx].roLineNumber,
            };
          } else {
            nextPartsItems.push({
              id: `qpart_${Date.now()}_${newPart.id}`,
              description: newPart.description || newPart.name,
              partNumber: newPart.partNumber,
              quantity: effectiveQty,
              unitPrice: partPrice > 0 ? partPrice : ('' as any),
              subtotal: effectiveQty * (partPrice > 0 ? partPrice : 0),
              sourcePartId: newPart.id,
              roLineNumber: newPart.roLineNumber,
            });
          }
        }
        const totalPartsCost = nextPartsItems.reduce((acc, p) => acc + (Number(p.subtotal) || 0), 0);
        const totalLaborCost = mergedQuote.totalLaborCost || 0;
        const supplies = Math.min(35.00, Number(mergedQuote.shopSuppliesFee) || 0);
        const isExempt = Boolean(targetRO.isTaxExempt || mergedQuote.isTaxExempt);
        const taxRate = isExempt ? 0 : (mergedQuote.taxRate ?? 0.07);
        // Sales tax applies to labor, parts, and shop supplies; only shop supplies is capped at $35
        const taxableAmount = totalLaborCost + totalPartsCost + supplies;
        const taxAmount = Number((taxableAmount * taxRate).toFixed(2));
        const grandTotal = Number((totalLaborCost + totalPartsCost + supplies + taxAmount).toFixed(2));

        mergedQuote = {
          ...mergedQuote,
          partsItems: nextPartsItems,
          totalPartsCost,
          shopSuppliesFee: supplies,
          isTaxExempt: isExempt,
          taxRate,
          taxAmount,
          grandTotal,
        };
      }

      const updatedRO: RepairOrder = {
        ...targetRO,
        status: newROStatus,
        parts: [...(targetRO.parts || []), ...newParts],
        quote: mergedQuote,
        history: [...(targetRO.history || []), ...newHistoryEntries],
      };

      updatedROToSync = updatedRO;
      return prev.map(ro => ro.id === roId ? updatedRO : ro);
    });

    if (updatedROToSync) {
      syncRepairOrder(updatedROToSync);
      if (selectedRO && selectedRO.id === roId) {
        setSelectedRO(updatedROToSync);
      }
      const firstPart = partsToAdd[0];
      triggerNotification(
        updatedROToSync,
        partsToAdd.length === 1 ? `Parts Requested: ${firstPart.description}` : `${partsToAdd.length} Parts Requested`,
        `Submitted by ${currentUser.name}`,
        false,
        'PARTS_UPDATE',
        'PARTS_SPECIALIST'
      );
    }
  };

  // Add Part Order (Single)
  const addPartOrder = (roId: string, part: Omit<PartItem, 'id' | 'roId'>) => {
    addMultiplePartOrders(roId, [part]);
  };

  // Update Part Status
  const updatePartStatus = (
    roId: string, 
    partId: string, 
    status: PartStatus, 
    eta?: string, 
    notes?: string
  ) => {
    // Allow Service Manager, Parts Specialist, Service Advisor, and assigned Technician to update part status directly on the RO
    if (currentUser.role === 'SALES' && activeRoleView === 'SALES') {
      console.warn('Unauthorized: Sales workspace is read-only for part ordering.');
      return;
    }

    let updatedROToSync: RepairOrder | null = null;
    let partDescription = '';
    let isUrgent = false;

    setRepairOrders(prevROs => {
      const targetRO = prevROs.find(r => r.id === roId);
      if (!targetRO) return prevROs;

      const updatedParts = (targetRO.parts || []).map(p => {
        if (p.id !== partId) return p;
        partDescription = p.description || p.name || 'Part';
        return {
          ...p,
          status,
          estimatedArrival: eta || p.estimatedArrival,
          notes: notes || p.notes,
        };
      });

      const allReceived = updatedParts.every(p => p.status === 'RECEIVED' || p.status === 'ISSUED_TO_TECH');
      const allOrderedOrReceived = updatedParts.length > 0 && updatedParts.every(p => 
        ['ORDERED', 'DAILY_ORDER', 'LOCAL_PURCHASE', 'SPECIAL_ORDER', 'SPECIAL_ORDER_1_5_DAYS', 'VOR_UPGRADE', 'IN_TRANSIT', 'RECEIVED', 'ISSUED_TO_TECH', 'IN_STOCK', 'DECLINED', 'CANCELLED'].includes(p.status)
      );

      let nextROStatus = targetRO.status;
      if (allReceived && (targetRO.status === 'PARTS_ORDERED' || targetRO.status === 'WAITING_PARTS')) {
        nextROStatus = status === 'ISSUED_TO_TECH' ? 'REPAIR_IN_PROGRESS' : 'PARTS_IN_TO_TECH';
      } else if (allOrderedOrReceived && (targetRO.status === 'APPROVED' || targetRO.status === 'WAITING_PARTS' || targetRO.status === 'ESTIMATE_DONE')) {
        nextROStatus = 'PARTS_ORDERED';
      }

      isUrgent = status === 'RECEIVED' || status === 'ISSUED_TO_TECH';

      const updatedRO: RepairOrder = {
        ...targetRO,
        status: nextROStatus,
        parts: updatedParts,
        history: [
          ...targetRO.history,
          {
            id: `hist_${Date.now()}`,
            status: nextROStatus,
            updatedBy: currentUser.id,
            updatedByName: currentUser.name,
            userRole: currentUser.role,
            timestamp: new Date().toISOString(),
            notes: `Part ${partDescription} status updated to ${status === 'SPECIAL_ORDER_1_5_DAYS' ? 'SPECIAL ORDER 1-5 DAYS' : status.replace(/_/g, ' ')}.${nextROStatus === 'REPAIR_IN_PROGRESS' ? ' All parts present, RO transitioned to Repair in Progress.' : nextROStatus === 'PARTS_IN_TO_TECH' ? ' Parts arrived, staged for tech.' : nextROStatus === 'PARTS_ORDERED' ? ' All parts on order.' : ''}`,
          },
        ],
      };

      updatedROToSync = updatedRO;
      return prevROs.map(ro => ro.id === roId ? updatedRO : ro);
    });

    if (updatedROToSync) {
      syncRepairOrder(updatedROToSync);
      if (selectedRO && selectedRO.id === roId) {
        setSelectedRO(updatedROToSync);
      }
      try {
        const saved = localStorage.getItem(STORAGE_KEY_ROS);
        if (saved) {
          const parsed = JSON.parse(saved);
          const updated = parsed.map((r: RepairOrder) => r.id === roId ? updatedROToSync : r);
          localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
        }
      } catch {
        // ignore
      }

      // Notify appropriate staff when part status changes
      if (status === 'RECEIVED' || status === 'ISSUED_TO_TECH') {
        triggerNotification(
          updatedROToSync,
          `Part ${status.replace(/_/g, ' ')}: ${partDescription}`,
          `Part is ready for installation. Status updated by ${currentUser.name}.`,
          true,
          'PARTS_UPDATE',
          'TECHNICIAN'
        );
      } else if (status !== 'ORDERED') {
        triggerNotification(
          updatedROToSync,
          `Part ${status === 'SPECIAL_ORDER_1_5_DAYS' ? 'SPECIAL ORDER 1-5 DAYS' : status.replace(/_/g, ' ')}: ${partDescription}`,
          `Status updated by ${currentUser.name}. ${eta ? `New ETA: ${eta}.` : ''}`,
          isUrgent,
          'PARTS_UPDATE',
          'SERVICE_ADVISOR'
        );
      }
    }
  };

  // Dismiss / Claim Parts Order Alert across all screens (Real-time Firestore sync)
  // Dismiss / Claim Parts Order Alert across all screens (Real-time Firestore sync)
  const dismissPartsOrderAlert = (roId: string, notifId?: string, isClaimed: boolean = false) => {
    const now = new Date().toISOString();
    let updatedROToSync: RepairOrder | null = null;

    if (roId) {
      setRepairOrders(prevROs => {
        const targetRO = prevROs.find(r => String(r.id) === String(roId));
        if (!targetRO) return prevROs;

        const updatedRO: RepairOrder = {
          ...targetRO,
          partsAlertDismissed: true,
          partsAlertDismissedAt: now,
          partsAlertDismissedBy: currentUser.name,
          ...(isClaimed ? {
            partsOrderClaimedBy: currentUser.name,
            partsOrderClaimedAt: now,
          } : {}),
          updatedAt: now,
        };
        updatedROToSync = updatedRO;
        return prevROs.map(r => String(r.id) === String(roId) ? updatedRO : r);
      });
    }

    if (updatedROToSync) {
      syncRepairOrder(updatedROToSync);
      try {
        const saved = localStorage.getItem(STORAGE_KEY_ROS);
        if (saved) {
          const parsed = JSON.parse(saved);
          const updated = parsed.map((r: RepairOrder) => String(r.id) === String(roId) ? updatedROToSync : r);
          localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
        }
      } catch {
        // ignore
      }
    }

    // Dismiss & mark as read all matching notifications for this RO across clients
    const notifIdsToMarkRead: string[] = [];
    setNotifications(prev => prev.map(n => {
      const isMatch = (notifId && n.id === notifId) || (roId && String(n.roId) === String(roId) && (
        n.type === 'PARTS_UPDATE' || 
        n.targetRole === 'PARTS_SPECIALIST' || 
        n.title.toLowerCase().includes('part') || 
        n.title.toLowerCase().includes('approved')
      ));
      if (isMatch) {
        if (!n.id.startsWith('auto_alert_ro_')) {
          notifIdsToMarkRead.push(n.id);
        }
        return { ...n, read: true };
      }
      return n;
    }));

    if (notifId && !notifId.startsWith('auto_alert_ro_') && !notifIdsToMarkRead.includes(notifId)) {
      notifIdsToMarkRead.push(notifId);
    }

    if (notifIdsToMarkRead.length > 0) {
      markAllNotificationsReadDocs(notifIdsToMarkRead);
    }
  };

  // Mark All Approved Parts as Ordered on an RO (Atomic update across all parts + RO status)
  const markAllPartsOrderedOnRO = (roId: string, defaultEta: string = 'Special Order 1-5 Days'): boolean => {
    let success = false;
    let updatedROToSync: RepairOrder | null = null;
    const now = new Date().toISOString();

    setRepairOrders(prevROs => {
      const targetRO = prevROs.find(r => String(r.id) === String(roId));
      if (!targetRO) return prevROs;

      const updatedParts = (targetRO.parts || []).map(p => {
        const lineStatus = targetRO.quote?.lineStatuses?.[p.roLineNumber || 1];
        if (lineStatus === 'DECLINED' || p.status === 'DECLINED' || p.status === 'CANCELLED') {
          return p;
        }
        if (p.status === 'RECEIVED' || p.status === 'ISSUED_TO_TECH' || p.status === 'IN_STOCK') {
          return p;
        }
        return {
          ...p,
          status: 'ORDERED' as PartStatus,
          requestType: 'ORDER_NOW' as const,
          estimatedArrival: (p.estimatedArrival && !p.estimatedArrival.toLowerCase().includes('quote') && !p.estimatedArrival.toLowerCase().includes('estimate'))
            ? p.estimatedArrival
            : defaultEta,
          orderedAt: p.orderedAt || now,
        };
      });

      // Also ensure quote partsItems are marked as APPROVED
      const updatedQuote = targetRO.quote ? {
        ...targetRO.quote,
        partsItems: (targetRO.quote.partsItems || []).map(qp => {
          const lineStatus = targetRO.quote?.lineStatuses?.[qp.roLineNumber || 1];
          if (lineStatus === 'DECLINED' || qp.status === 'DECLINED') {
            return qp;
          }
          return {
            ...qp,
            status: 'APPROVED' as LineApprovalStatus,
          };
        }),
      } : targetRO.quote;

      const nextROStatus: ROStatus = 'PARTS_ORDERED';
      const updatedRO: RepairOrder = {
        ...targetRO,
        status: nextROStatus,
        parts: updatedParts,
        quote: updatedQuote,
        partsAlertDismissed: true,
        partsAlertDismissedAt: now,
        partsAlertDismissedBy: currentUser.name,
        partsOrderClaimedBy: currentUser.name,
        partsOrderClaimedAt: now,
        partsOrderCompletedBy: currentUser.name,
        partsOrderCompletedAt: now,
        updatedAt: now,
        history: [
          ...targetRO.history,
          {
            id: `hist_${Date.now()}`,
            status: nextROStatus,
            updatedBy: currentUser.id,
            updatedByName: currentUser.name,
            userRole: currentUser.role,
            timestamp: now,
            notes: 'All approved parts placed on order with suppliers. RO status updated to PARTS_ORDERED.',
          },
        ],
      };

      updatedROToSync = updatedRO;
      success = true;

      return prevROs.map(r => String(r.id) === String(roId) ? updatedRO : r);
    });

    if (updatedROToSync) {
      syncRepairOrder(updatedROToSync);
      try {
        const saved = localStorage.getItem(STORAGE_KEY_ROS);
        if (saved) {
          const parsed = JSON.parse(saved);
          const updated = parsed.map((r: RepairOrder) => String(r.id) === String(roId) ? updatedROToSync : r);
          localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
        }
      } catch {
        // ignore
      }

      // Mark any pending parts order notifications for this RO as read across all clients
      const notifsToDismiss: string[] = [];
      setNotifications(prev => prev.map(n => {
        if (String(n.roId) === String(roId) && (n.type === 'PARTS_UPDATE' || n.targetRole === 'PARTS_SPECIALIST' || n.title.toLowerCase().includes('part') || n.title.toLowerCase().includes('approved'))) {
          if (!n.id.startsWith('auto_alert_ro_')) {
            notifsToDismiss.push(n.id);
          }
          return { ...n, read: true };
        }
        return n;
      }));
      if (notifsToDismiss.length > 0) {
        markAllNotificationsReadDocs(notifsToDismiss);
      }

      // Informational update for Service Advisor (NOT urgent, so it doesn't pop up on parts/manager screens)
      triggerNotification(
        updatedROToSync,
        `RO #${roId} Parts Placed on Order`,
        `All approved parts for RO #${roId} have been placed on order with suppliers by ${currentUser.name}.`,
        false,
        'PARTS_UPDATE',
        'SERVICE_ADVISOR'
      );
    }

    return success;
  };

  // Update Part Item Details (Full update: Part Number, Description, Vendor, Quantity, Price, ETA, Status, Notes)
  const updatePartItem = (
    roId: string,
    partId: string,
    updates: Partial<PartItem>
  ) => {
    let updatedROToSync: RepairOrder | null = null;
    let partDesc = '';

    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO) return prev;

      const updatedParts = (targetRO.parts || []).map(p => {
        if (p.id !== partId) return p;
        partDesc = updates.description || p.description;
        let parsedPrice = p.price;
        if (updates.price !== undefined) {
          const clean = typeof updates.price === 'number' ? updates.price : String(updates.price ?? '').replace(/[^0-9.-]/g, '');
          if (clean !== '' && !isNaN(Number(clean))) {
            parsedPrice = Number(Number(clean).toFixed(2));
          } else if (clean === '' || clean === null) {
            parsedPrice = undefined;
          }
        }
        return {
          ...p,
          ...updates,
          price: parsedPrice,
        };
      });

      // Check if parts are all received / issued
      const allReceived = updatedParts.length > 0 && updatedParts.every(p => p.status === 'RECEIVED' || p.status === 'ISSUED_TO_TECH');
      const hasPendingUnorderedParts = updatedParts.some(p => p.status === 'REQUESTED' || p.status === 'QUOTE_ONLY' || p.status === 'NEEDED' || p.requestType === 'QUOTE_ONLY');
      const allOrderedOrReceived = updatedParts.length > 0 && !hasPendingUnorderedParts && updatedParts.every(p => 
        ['ORDERED', 'DAILY_ORDER', 'LOCAL_PURCHASE', 'SPECIAL_ORDER', 'SPECIAL_ORDER_1_5_DAYS', 'VOR_UPGRADE', 'IN_TRANSIT', 'RECEIVED', 'ISSUED_TO_TECH', 'IN_STOCK', 'DECLINED', 'CANCELLED'].includes(p.status)
      );

      let nextROStatus = targetRO.status;
      if (allReceived && (targetRO.status === 'PARTS_ORDERED' || targetRO.status === 'WAITING_PARTS')) {
        nextROStatus = (updates.status === 'ISSUED_TO_TECH') ? 'REPAIR_IN_PROGRESS' : 'PARTS_IN_TO_TECH';
      } else if (allOrderedOrReceived && updates.status && ['DAILY_ORDER', 'LOCAL_PURCHASE', 'SPECIAL_ORDER', 'SPECIAL_ORDER_1_5_DAYS', 'ORDERED', 'VOR_UPGRADE'].includes(updates.status)) {
        if (targetRO.status === 'WAITING_PARTS' || targetRO.status === 'BEING_DIAGNOSED') {
          nextROStatus = 'PARTS_ORDERED';
        }
      }

      // Sync quote: Ensure quote exists and is updated with part pricing for estimate
      let mergedQuote = targetRO.quote;
      if (!mergedQuote) {
        const concernsList = (targetRO.concerns && targetRO.concerns.length > 0)
          ? targetRO.concerns
          : [targetRO.primaryConcern || 'General Diagnostic & Service'];
        const defaultPay = targetRO.concernPayTypes?.[0] || 'CUSTOMER_PAY';
        const hourlyRate = PAY_TYPE_RATES[defaultPay] || 165.00;
        
        const laborItems: LaborLineItem[] = concernsList.map((concern, idx) => ({
          id: `labor_${Date.now()}_ro_${idx}`,
          description: targetRO.correction ? `Concern: ${concern} — Correction: ${targetRO.correction}` : `Concern: ${concern}`,
          laborHours: 0,
          hourlyRate,
          subtotal: 0,
          payType: targetRO.concernPayTypes?.[idx] || defaultPay,
          roLineNumber: idx + 1,
          concernText: concern,
          correctionText: targetRO.correction || '',
          addedByAdvisor: false,
        }));

        mergedQuote = {
          id: `quote_${Date.now()}`,
          roId: targetRO.id,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          initiatedByTechId: currentUser.id,
          initiatedByTechName: currentUser.name,
          status: 'DRAFT',
          payType: defaultPay,
          laborItems,
          partsItems: [],
          defaultLaborRate: hourlyRate,
          shopSuppliesFee: 0,
          taxRate: targetRO.isTaxExempt ? 0 : 0.07,
          taxAmount: 0,
          totalLaborHours: 0,
          totalLaborCost: 0,
          totalPartsCost: 0,
          grandTotal: 0,
          techNotes: targetRO.correction ? `Correction: ${targetRO.correction}` : undefined,
        };
      }

      if (mergedQuote) {
        const existingQuoteParts = mergedQuote.partsItems || [];
        let nextPartsItems = [...existingQuoteParts];
        const targetPart = (targetRO.parts || []).find(p => p.id === partId);
        const effectiveLineNumber = updates.roLineNumber || targetPart?.roLineNumber;
        const cleanUpdatesPn = updates.partNumber && updates.partNumber !== 'TBD' ? updates.partNumber.trim().toUpperCase() : '';
        const cleanTargetPn = targetPart?.partNumber && targetPart.partNumber !== 'TBD' ? targetPart.partNumber.trim().toUpperCase() : '';

        const matchIdx = existingQuoteParts.findIndex(qp => {
          if (qp.sourcePartId && qp.sourcePartId === partId) return true;
          if (qp.id === partId || qp.id === `qpart_${partId}`) return true;
          if (cleanUpdatesPn && qp.partNumber && qp.partNumber.trim().toUpperCase() === cleanUpdatesPn) return true;
          if (cleanTargetPn && qp.partNumber && qp.partNumber.trim().toUpperCase() === cleanTargetPn) return true;
          if (partDesc && qp.description && qp.description.trim().toLowerCase() === partDesc.trim().toLowerCase()) return true;
          return false;
        });

        let partPrice: number | undefined = undefined;
        if (updates.price !== undefined) {
          const clean = typeof updates.price === 'number' ? updates.price : String(updates.price ?? '').replace(/[^0-9.-]/g, '');
          if (clean !== '' && !isNaN(Number(clean))) {
            partPrice = Number(Number(clean).toFixed(2));
          }
        }

        if (matchIdx >= 0) {
          const cur = nextPartsItems[matchIdx];
          const newUnitPrice = partPrice !== undefined ? partPrice : (cur.unitPrice || 0);
          const newQty = updates.quantity !== undefined 
            ? Math.max(1, Number(updates.quantity) || 1) 
            : (targetPart?.quantity || cur.quantity || 1);
          nextPartsItems[matchIdx] = {
            ...cur,
            description: updates.description || cur.description,
            partNumber: updates.partNumber || cur.partNumber,
            quantity: newQty,
            unitPrice: newUnitPrice,
            subtotal: Number((newQty * (Number(newUnitPrice) || 0)).toFixed(2)),
            sourcePartId: partId,
            roLineNumber: effectiveLineNumber || cur.roLineNumber,
          };
        } else if (partDesc || updates.partNumber) {
          const newPartQty = updates.quantity !== undefined 
            ? Math.max(1, Number(updates.quantity) || 1) 
            : (targetPart?.quantity || 1);
          nextPartsItems.push({
            id: `qpart_${Date.now()}_${partId}`,
            description: partDesc || `Part ${updates.partNumber || ''}`,
            partNumber: updates.partNumber || '',
            quantity: newPartQty,
            unitPrice: (partPrice !== undefined) ? partPrice : ('' as any),
            subtotal: Number((newPartQty * (partPrice || 0)).toFixed(2)),
            sourcePartId: partId,
            roLineNumber: effectiveLineNumber,
          });
        }
        const totalPartsCost = Number(nextPartsItems.reduce((acc, p) => acc + (Number(p.subtotal) || 0), 0).toFixed(2));
        const totalLaborCost = Number((mergedQuote.totalLaborCost || 0).toFixed(2));
        const supplies = Math.min(35.00, Number((mergedQuote.shopSuppliesFee || 0).toFixed(2)));
        const isExempt = Boolean(targetRO.isTaxExempt || mergedQuote.isTaxExempt);
        const taxRate = isExempt ? 0 : (mergedQuote.taxRate ?? 0.07);
        // Sales tax applies to labor, parts, and shop supplies; only shop supplies is capped at $35
        const taxableAmount = totalLaborCost + totalPartsCost + supplies;
        const taxAmount = Number((taxableAmount * taxRate).toFixed(2));
        const grandTotal = Number((totalLaborCost + totalPartsCost + supplies + taxAmount).toFixed(2));

        mergedQuote = {
          ...mergedQuote,
          partsItems: nextPartsItems,
          totalPartsCost,
          shopSuppliesFee: supplies,
          isTaxExempt: isExempt,
          taxRate,
          taxAmount,
          grandTotal,
          updatedAt: new Date().toISOString(),
        };
      }

      const updatedRO: RepairOrder = {
        ...targetRO,
        status: nextROStatus,
        parts: updatedParts,
        quote: mergedQuote,
        history: [
          ...(targetRO.history || []),
          {
            id: `hist_${Date.now()}`,
            status: nextROStatus,
            updatedBy: currentUser.id,
            updatedByName: currentUser.name,
            userRole: currentUser.role,
            timestamp: new Date().toISOString(),
            notes: `[Parts Dept] Updated part #${updates.partNumber || ''} (${partDesc}). Status: ${(updates.status || 'UPDATED').replace(/_/g, ' ')}`,
          },
        ],
      };

      updatedROToSync = updatedRO;
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (updatedROToSync) {
      syncRepairOrder(updatedROToSync);
      if (selectedRO && selectedRO.id === roId) {
        setSelectedRO(updatedROToSync);
      }
    }
  };

  // Delete Part Item
  const deletePartItem = (roId: string, partId: string) => {
    let updatedROToSync: RepairOrder | null = null;

    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO) return prev;

      const remainingParts = (targetRO.parts || []).filter(p => p.id !== partId);
      let mergedQuote = targetRO.quote;
      if (mergedQuote && mergedQuote.partsItems) {
        const nextPartsItems = mergedQuote.partsItems.filter(qp => qp.sourcePartId !== partId && qp.id !== partId);
        const totalPartsCost = nextPartsItems.reduce((acc, p) => acc + (Number(p.subtotal) || 0), 0);
        const totalLaborCost = mergedQuote.totalLaborCost || 0;
        const supplies = Math.min(35.00, Number(mergedQuote.shopSuppliesFee) || 0);
        const isExempt = Boolean(targetRO.isTaxExempt || mergedQuote.isTaxExempt);
        const taxRate = isExempt ? 0 : (mergedQuote.taxRate ?? 0.07);
        // Sales tax applies to labor, parts, and shop supplies; only shop supplies is capped at $35
        const taxableAmount = totalLaborCost + totalPartsCost + supplies;
        const taxAmount = Number((taxableAmount * taxRate).toFixed(2));
        const grandTotal = Number((totalLaborCost + totalPartsCost + supplies + taxAmount).toFixed(2));

        mergedQuote = {
          ...mergedQuote,
          partsItems: nextPartsItems,
          totalPartsCost,
          shopSuppliesFee: supplies,
          isTaxExempt: isExempt,
          taxRate,
          taxAmount,
          grandTotal,
        };
      }

      const updatedRO: RepairOrder = {
        ...targetRO,
        parts: remainingParts,
        quote: mergedQuote,
      };

      updatedROToSync = updatedRO;
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (updatedROToSync) {
      syncRepairOrder(updatedROToSync);
      if (selectedRO && selectedRO.id === roId) {
        setSelectedRO(updatedROToSync);
      }
    }
  };

  // Create new repair order
  const createRepairOrder = (data: {
    roNumber?: string;
    customerName: string;
    customerPhone: string;
    vehicle: RepairOrder['vehicle'];
    advisorId?: string;
    advisorName?: string;
    primaryConcern?: string;
    concerns?: string[];
    concernPayTypes?: ConcernPayType[];
    concernTechIds?: (string | undefined)[];
    concernTechNames?: (string | undefined)[];
    promisedTime?: string;
    techId?: string;
    bay?: string;
    isUrgent?: boolean;
    isWaiter?: boolean;
    isTaxExempt?: boolean;
    taxExemptNumber?: string;
  }): string => {
    let newId: string;
    const cleanRoInput = data.roNumber?.trim().toUpperCase();
    if (cleanRoInput) {
      const exists = repairOrders.some(r => r.id.toUpperCase() === cleanRoInput);
      newId = exists ? `${cleanRoInput}-${Date.now().toString().slice(-4)}` : cleanRoInput;
    } else {
      const maxRoNum = repairOrders.reduce((max, ro) => {
        const match = ro.id.match(/\d+/);
        const num = match ? parseInt(match[0], 10) : 0;
        return num > max ? num : max;
      }, 10488);
      newId = `RO-${maxRoNum + 1}`;
    }
    const now = new Date().toISOString();

    const cleanConcernsList = data.concerns && data.concerns.length > 0
      ? data.concerns.map(c => c.trim()).filter(Boolean)
      : (data.primaryConcern?.trim() ? [data.primaryConcern.trim()] : []);
    
    const primaryConcernText = cleanConcernsList[0] || data.primaryConcern?.trim() || 'General Inspection / Service';

    const initialConcernTechIds: (string | undefined)[] = data.concernTechIds && data.concernTechIds.length > 0
      ? data.concernTechIds
      : cleanConcernsList.map(() => data.techId);

    const initialConcernTechNames: (string | undefined)[] = data.concernTechNames && data.concernTechNames.length > 0
      ? data.concernTechNames
      : initialConcernTechIds.map(tId => (tId ? users.find(u => u.id === tId)?.name : undefined));

    // Resolve primary tech from explicit data.techId, or fallback to first assigned line tech
    const effectiveTechId = data.techId || initialConcernTechIds.find(Boolean);
    const tech = effectiveTechId ? users.find(u => u.id === effectiveTechId) : undefined;
    const initialStatus: ROStatus = 'WAITING_DIAGNOSTICS';

    const chosenAdvisor = data.advisorId ? users.find(u => u.id === data.advisorId) : undefined;
    const fallbackAdvisor = users.find(u => u.role === 'SERVICE_ADVISOR') || users.find(u => u.role === 'SERVICE_MANAGER') || currentUser;
    const effectiveAdvisorId = chosenAdvisor?.id || (currentUser.role === 'SERVICE_ADVISOR' ? currentUser.id : fallbackAdvisor.id);
    const effectiveAdvisorName = data.advisorName || chosenAdvisor?.name || (currentUser.role === 'SERVICE_ADVISOR' ? currentUser.name : fallbackAdvisor.name);

    const isWoolwineOrder = isWoolwineCustomerName(data.customerName);
    const standardCustomerName = isWoolwineOrder ? 'Woolwine CDJR' : data.customerName;

    const newRO: RepairOrder = {
      id: newId,
      customerName: standardCustomerName,
      customerPhone: data.customerPhone,
      vehicle: data.vehicle,
      createdAt: now,
      advisorId: effectiveAdvisorId,
      advisorName: effectiveAdvisorName,
      techId: tech?.id,
      techName: tech?.name,
      dispatchedAt: tech ? now : undefined,
      waitingDiagnosisAt: tech ? now : undefined,
      bay: '',
      status: initialStatus,
      isUrgent: !!data.isUrgent,
      isWaiter: !!data.isWaiter,
      isTaxExempt: !!data.isTaxExempt,
      taxExemptNumber: data.taxExemptNumber?.trim() || undefined,
      promisedTime: data.promisedTime || new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
      primaryConcern: primaryConcernText,
      concerns: cleanConcernsList.length > 0 ? cleanConcernsList : [primaryConcernText],
      concernPayTypes: data.concernPayTypes && data.concernPayTypes.length > 0
        ? data.concernPayTypes
        : cleanConcernsList.map(() => 'CUSTOMER_PAY'),
      concernTechIds: initialConcernTechIds,
      concernTechNames: initialConcernTechNames,
      parts: [],
      messages: [],
      history: [
        {
          id: `hist_${Date.now()}`,
          status: initialStatus,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: now,
          notes: tech 
            ? `RO Created and assigned to ${tech.name}. Staged and waiting to be diagnosed.`
            : `Repair Order created by ${currentUser.name}. Awaiting technician assignment.`,
        }
      ],
    };

    setRepairOrders(prev => [newRO, ...prev.filter(r => r.id.trim().toUpperCase() !== newRO.id.trim().toUpperCase())]);
    syncRepairOrder(newRO, { skipMasterLogStatusSync: true });

    // Auto-populate Service Manager Master RO & Parts Log
    try {
      const roDateStr = now.split('T')[0];
      const masterLogRow: ManagerSpreadsheetRow = {
        id: `mgr_log_${newRO.id}_${Date.now()}`,
        roNumber: String(newRO.id),
        roDate: roDateStr,
        customerName: newRO.customerName || 'Customer',
        vin:
          (newRO.vehicle?.vin || '').trim() ||
          `${newRO.vehicle?.year || ''} ${newRO.vehicle?.make || ''} ${newRO.vehicle?.model || ''}`.trim(),
        assignedTechId: newRO.techId || '',
        assignedTechName: newRO.techName || 'Unassigned',
        status: newRO.techId ? 'In Diag' : 'Dispatched',
        partNumber: '',
        partDescription: '',
        orderDate: roDateStr,
        originalEta: '',
        currentEta: '',
        etaHistory: [],
        isPartsIn: false,
        isAdvisorNotified: false,
        parts: [],
        notes:
          cleanConcernsList.length > 1
            ? cleanConcernsList.map((c, idx) => `${idx + 1}. ${c}`).join(' | ')
            : primaryConcernText,
        createdAt: now,
        updatedAt: now,
      };

      try {
        const storageKey = 'dealership_service_manager_ro_parts_spreadsheet_v2';
        const existingRaw = localStorage.getItem(storageKey);
        const existingLocal: ManagerSpreadsheetRow[] = existingRaw ? JSON.parse(existingRaw) : [];
        const roKey = String(newRO.id).trim().toLowerCase();
        if (
          Array.isArray(existingLocal) &&
          !existingLocal.some(r => String(r?.roNumber || '').trim().toLowerCase() === roKey)
        ) {
          localStorage.setItem(storageKey, JSON.stringify([masterLogRow, ...existingLocal]));
        }
      } catch {
        // ignore localStorage write errors
      }

      addManagerSpreadsheetRowInCloud(masterLogRow);
    } catch {
      // ignore master log sync errors
    }

    // Automatically persist customer in cloud database for future visits
    try {
      const rawCustName = (data.customerName || '').trim();
      const isWoolwine = isWoolwineCustomerName(rawCustName);
      const custName = isWoolwine ? 'Woolwine CDJR' : rawCustName;
      const custPhone = (data.customerPhone || '').trim();
      if (custName) {
        setCustomers(prev => {
          const match = prev.find(c => 
            (isWoolwine && isWoolwineCustomerName(c.name)) ||
            (custPhone && c.phone && c.phone.replace(/\D/g, '') === custPhone.replace(/\D/g, '')) ||
            (c.name.toLowerCase() === custName.toLowerCase())
          );
          let targetCust: Customer;
          if (match) {
            const vehicles = [...match.vehicles];
            if (data.vehicle?.vin && !vehicles.some(v => v.vin === data.vehicle.vin)) {
              vehicles.push(data.vehicle);
            }
            targetCust = {
              ...match,
              name: custName,
              phone: custPhone || match.phone,
              isTaxExempt: data.isTaxExempt !== undefined ? data.isTaxExempt : match.isTaxExempt,
              taxExemptNumber: data.taxExemptNumber || match.taxExemptNumber,
              vehicles,
              lastVisit: now,
              totalVisits: (match.totalVisits || 1) + 1,
              updatedAt: now,
            };
            syncCustomer(targetCust);
            return prev.map(c => c.id === targetCust.id ? targetCust : c);
          } else {
            targetCust = {
              id: `cust_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
              name: custName,
              phone: custPhone,
              email: '',
              isTaxExempt: !!data.isTaxExempt,
              taxExemptNumber: data.taxExemptNumber || '',
              notes: '',
              vehicles: data.vehicle ? [data.vehicle] : [],
              lastVisit: now,
              totalVisits: 1,
              createdAt: now,
              updatedAt: now,
            };
            syncCustomer(targetCust);
            return [targetCust, ...prev];
          }
        });
      }
    } catch (e) {
      console.error('Error auto-syncing customer to cloud:', e);
    }

    triggerNotification(
      newRO,
      `New RO Created: ${newRO.id}`,
      `Created for ${data.customerName} (${data.vehicle.year} ${data.vehicle.make} ${data.vehicle.model}). ${tech ? `Assigned to ${tech.name}` : 'Ready to assign.'}`,
      !!data.isUrgent,
      'DISPATCH'
    );

    return newId;
  };

  // ==========================================
  // Standalone Quote & Pre-RO Estimator Handlers
  // ==========================================
  const createStandaloneQuote = (quoteData: Omit<StandaloneQuote, 'id' | 'quoteNumber' | 'createdAt' | 'updatedAt'>): StandaloneQuote => {
    const maxQuoteNum = quotes.reduce((max, q) => {
      const match = (q.quoteNumber || q.id).match(/\d+/);
      const num = match ? parseInt(match[0], 10) : 0;
      return num > max ? num : max;
    }, 1040);
    
    const nextNum = maxQuoteNum + 1;
    const newId = `QTE-${nextNum}`;
    const now = new Date().toISOString();

    const newQuote: StandaloneQuote = {
      ...quoteData,
      id: newId,
      quoteNumber: `EST-${nextNum}`,
      createdAt: now,
      updatedAt: now,
    };

    setQuotes(prev => [newQuote, ...prev.filter(q => q.id !== newId)]);
    syncStandaloneQuote(newQuote);
    return newQuote;
  };

  const updateStandaloneQuote = (quoteId: string, updates: Partial<StandaloneQuote>) => {
    const now = new Date().toISOString();
    let updatedQuoteToSync: StandaloneQuote | null = null;

    setQuotes(prev => {
      const target = prev.find(q => q.id === quoteId);
      if (!target) return prev;

      const updated: StandaloneQuote = {
        ...target,
        ...updates,
        updatedAt: now
      };
      updatedQuoteToSync = updated;
      return prev.map(q => q.id === quoteId ? updated : q);
    });

    if (updatedQuoteToSync) {
      syncStandaloneQuote(updatedQuoteToSync);
    }
  };

  const deleteStandaloneQuote = (quoteId: string) => {
    setQuotes(prev => prev.filter(q => q.id !== quoteId));
    deleteStandaloneQuoteDoc(quoteId);
  };

  const convertQuoteToRepairOrder = (params: RollToROParams): string => {
    const targetQuote = quotes.find(q => q.id === params.quoteId);
    if (!targetQuote) return '';

    const maxRoNum = repairOrders.reduce((max, ro) => {
      const match = ro.id.match(/\d+/);
      const num = match ? parseInt(match[0], 10) : 0;
      return num > max ? num : max;
    }, 10488);
    const newRoId = `RO-${maxRoNum + 1}`;
    const now = new Date().toISOString();

    const cleanConcerns = targetQuote.lines.map(l => l.concern.trim()).filter(Boolean);
    const cleanPayTypes = targetQuote.lines.map(l => l.payType || 'CUSTOMER_PAY');
    const initialStatus: ROStatus = params.initialStatus || 'APPROVED';

    const advisor = params.advisorId ? users.find(u => u.id === params.advisorId) : undefined;
    const tech = params.techId ? users.find(u => u.id === params.techId) : undefined;

    // Map parts from quote lines to RO parts
    const roParts: PartItem[] = [];
    targetQuote.lines.forEach((line) => {
      (line.parts || []).forEach((part, pIdx) => {
        roParts.push({
          id: `prt_${Date.now()}_${line.lineNum}_${pIdx}_${Math.random().toString(36).substring(2, 6)}`,
          roId: newRoId,
          partNumber: part.partNumber || '',
          description: part.description,
          name: part.description,
          quantity: part.quantity || 1,
          status: (initialStatus === 'PARTS_ORDERED' || initialStatus === 'APPROVED') ? 'ORDERED' : 'NEEDED',
          cost: part.cost,
          price: part.price,
          vendor: part.vendor || 'STELLANTIS',
          estimatedArrival: part.estimatedArrival || 'Today 5:00 PM',
          roLineNumber: line.lineNum,
          requestType: 'ORDER_NOW'
        });
      });
    });

    // Map quote labor items
    const laborItems: LaborLineItem[] = targetQuote.lines.map((line) => ({
      id: `labor_${Date.now()}_line_${line.lineNum}`,
      description: line.correction ? `Concern: ${line.concern} — Correction: ${line.correction}` : `Concern: ${line.concern}`,
      laborHours: line.laborHours || 0,
      hourlyRate: line.laborRate || targetQuote.defaultLaborRate || 165.00,
      subtotal: line.laborSubtotal || 0,
      payType: line.payType || 'CUSTOMER_PAY',
      roLineNumber: line.lineNum,
      concernText: line.concern,
      correctionText: line.correction || '',
      addedByAdvisor: true
    }));

    const partsItems: QuotePartItem[] = roParts.map((p) => ({
      id: `qpart_${p.id}`,
      description: p.description,
      partNumber: p.partNumber,
      quantity: p.quantity,
      unitPrice: p.price || 0,
      subtotal: Number(((p.quantity || 1) * (p.price || 0)).toFixed(2)),
      sourcePartId: p.id,
      roLineNumber: p.roLineNumber
    }));

    const mergedQuote: RepairQuote = {
      id: `quote_${Date.now()}_${newRoId}`,
      roId: newRoId,
      createdAt: now,
      updatedAt: now,
      initiatedByTechId: tech?.id || currentUser.id,
      initiatedByTechName: tech?.name || currentUser.name,
      status: 'APPROVED',
      laborItems,
      partsItems,
      defaultLaborRate: targetQuote.defaultLaborRate || 165.00,
      shopSuppliesFee: targetQuote.shopSuppliesFee || 0,
      applyShopSupplies: targetQuote.applyShopSupplies ?? true,
      taxRate: targetQuote.taxRate || 0.07,
      taxAmount: targetQuote.taxAmount || 0,
      isTaxExempt: targetQuote.isTaxExempt,
      taxExemptNumber: targetQuote.taxExemptNumber,
      totalLaborHours: targetQuote.totalLaborHours || 0,
      totalLaborCost: targetQuote.totalLaborCost || 0,
      totalPartsCost: targetQuote.totalPartsCost || 0,
      grandTotal: targetQuote.grandTotal || 0,
      advisorNotes: `Rolled from Estimate #${targetQuote.quoteNumber || targetQuote.id}. Auth: ${params.authorizationMethod}. Quoted Total: $${targetQuote.grandTotal.toFixed(2)}`,
      approvedAt: now,
      approvedBy: currentUser.name
    };

    const newRO: RepairOrder = {
      id: newRoId,
      customerName: targetQuote.customerName,
      customerPhone: targetQuote.customerPhone,
      vehicle: {
        year: typeof targetQuote.vehicle.year === 'number'
          ? targetQuote.vehicle.year 
          : (parseInt(String(targetQuote.vehicle.year), 10) || new Date().getFullYear()),
        make: targetQuote.vehicle.make || 'Vehicle',
        model: targetQuote.vehicle.model || 'Model',
        vin: targetQuote.vehicle.vin || `1C4PJMCB${Math.random().toString().slice(2, 10)}`,
        mileage: params.inMileage !== undefined && params.inMileage !== ''
          ? (Number(params.inMileage) || 0) 
          : (targetQuote.vehicle.mileage !== undefined && targetQuote.vehicle.mileage !== ''
              ? (typeof targetQuote.vehicle.mileage === 'number' ? targetQuote.vehicle.mileage : (Number(targetQuote.vehicle.mileage) || 0))
              : 0),
        engine: targetQuote.vehicle.engine,
        licensePlate: targetQuote.vehicle.licensePlate
      },
      createdAt: now,
      advisorId: params.advisorId || targetQuote.advisorId || currentUser.id,
      advisorName: params.advisorName || targetQuote.advisorName || currentUser.name,
      techId: tech?.id,
      techName: tech?.name,
      primaryConcern: cleanConcerns[0] || 'Quoted Vehicle Repair Operations',
      concerns: cleanConcerns,
      concernPayTypes: cleanPayTypes,
      status: initialStatus,
      isUrgent: false,
      promisedTime: params.promisedTime,
      parts: roParts,
      quote: mergedQuote,
      isTaxExempt: targetQuote.isTaxExempt,
      taxExemptNumber: targetQuote.taxExemptNumber,
      messages: [],
      history: [
        {
          id: `hist_${Date.now()}_init`,
          status: initialStatus,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: now,
          notes: `[Estimate Converted to RO] Generated from Quote #${targetQuote.quoteNumber || targetQuote.id} by ${params.advisorName || currentUser.name}. Authorization: ${params.authorizationMethod}. Quoted Amount: $${targetQuote.grandTotal.toFixed(2)}`
        }
      ]
    };

    // 1. Add RO to State & Cloud
    setRepairOrders(prev => [newRO, ...prev]);
    syncRepairOrder(newRO);

    // 2. Mark Quote as ROLLED_TO_RO
    const updatedQuote: StandaloneQuote = {
      ...targetQuote,
      status: 'ROLLED_TO_RO',
      convertedRoId: newRoId,
      convertedAt: now,
      convertedBy: currentUser.name,
      authorizationMethod: params.authorizationMethod,
      updatedAt: now
    };

    setQuotes(prev => prev.map(q => q.id === targetQuote.id ? updatedQuote : q));
    syncStandaloneQuote(updatedQuote);

    // 3. Open the newly generated RO on screen
    setSelectedRO(newRO);

    return newRoId;
  };

  const openQuoteBuilder = (quoteId?: string | null) => {
    if (quoteId) {
      setActiveQuoteBuilderId(quoteId);
    } else {
      setActiveQuoteBuilderId(null);
    }
    setIsQuoteBuilderOpen(true);
  };

  const closeQuoteBuilder = () => {
    setIsQuoteBuilderOpen(false);
    setActiveQuoteBuilderId(null);
  };

  // Customer Management in the Cloud
  const saveCustomer = async (cust: Customer): Promise<boolean> => {
    let targetCust: Customer = { ...cust };
    const isWoolwine = isWoolwineCustomerName(targetCust.name);
    if (isWoolwine) {
      targetCust.name = 'Woolwine CDJR';
      targetCust.isTaxExempt = true;
      if (!targetCust.taxExemptNumber) {
        targetCust.taxExemptNumber = 'DEALER-RESALE';
      }
    }

    let secondaryIdToDelete: string | null = null;
    let finalCustToSync: Customer = targetCust;

    setCustomers(prev => {
      if (isWoolwine) {
        const existingWoolwine = prev.find(c => c.id !== targetCust.id && isWoolwineCustomerName(c.name));
        if (existingWoolwine) {
          secondaryIdToDelete = targetCust.id;
          finalCustToSync = mergeTwoCustomers(existingWoolwine, targetCust, 'Woolwine CDJR');
          const next = prev.filter(c => c.id !== targetCust.id).map(c => c.id === existingWoolwine.id ? finalCustToSync : c);
          try {
            localStorage.setItem(STORAGE_KEY_CUSTOMERS, JSON.stringify(next));
          } catch {}
          return next;
        }
      }

      const idx = prev.findIndex(c => c.id === targetCust.id);
      let next: Customer[];
      if (idx >= 0) {
        next = [...prev];
        next[idx] = targetCust;
      } else {
        next = [targetCust, ...prev];
      }
      try {
        localStorage.setItem(STORAGE_KEY_CUSTOMERS, JSON.stringify(next));
      } catch {}
      return next;
    });

    if (secondaryIdToDelete) {
      await syncCustomer(finalCustToSync);
      await deleteCustomerDoc(secondaryIdToDelete);
      return true;
    }
    return await syncCustomer(targetCust);
  };

  const deleteCustomer = async (customerId: string): Promise<void> => {
    setCustomers(prev => prev.filter(c => c.id !== customerId));
    await deleteCustomerDoc(customerId);
  };

  const mergeCustomers = async (primaryCustomerId: string, secondaryCustomerId: string, newPrimaryName?: string): Promise<boolean> => {
    const primary = customers.find(c => c.id === primaryCustomerId);
    const secondary = customers.find(c => c.id === secondaryCustomerId);
    if (!primary || !secondary) return false;

    const merged = mergeTwoCustomers(primary, secondary, newPrimaryName);
    
    // Update customers state
    setCustomers(prev => {
      const filtered = prev.filter(c => c.id !== secondaryCustomerId);
      const updated = filtered.map(c => c.id === primaryCustomerId ? merged : c);
      try {
        localStorage.setItem(STORAGE_KEY_CUSTOMERS, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    // Sync to cloud
    await syncCustomer(merged);
    await deleteCustomerDoc(secondaryCustomerId);

    // Update all repair orders that belonged to secondary or primary to the unified name
    setRepairOrders(prev => {
      let changed = false;
      const nextROs = prev.map(ro => {
        const matchesSecondary = ro.customerName?.trim().toLowerCase() === secondary.name?.trim().toLowerCase();
        const matchesPrimary = ro.customerName?.trim().toLowerCase() === primary.name?.trim().toLowerCase();
        if (matchesSecondary || (newPrimaryName && matchesPrimary)) {
          changed = true;
          const updatedRO: RepairOrder = {
            ...ro,
            customerName: merged.name,
            customerPhone: merged.phone || ro.customerPhone,
            isTaxExempt: merged.isTaxExempt !== undefined ? merged.isTaxExempt : ro.isTaxExempt,
            taxExemptNumber: merged.taxExemptNumber || ro.taxExemptNumber,
            updatedAt: new Date().toISOString()
          };
          syncRepairOrder(updatedRO);
          return updatedRO;
        }
        return ro;
      });
      return changed ? nextROs : prev;
    });

    // Update quotes as well
    setQuotes(prev => {
      let changed = false;
      const nextQuotes = prev.map(q => {
        const matchesSecondary = q.customerName?.trim().toLowerCase() === secondary.name?.trim().toLowerCase();
        if (matchesSecondary) {
          changed = true;
          const updatedQ: StandaloneQuote = {
            ...q,
            customerName: merged.name,
            customerPhone: merged.phone || q.customerPhone,
            updatedAt: new Date().toISOString()
          };
          syncStandaloneQuote(updatedQ);
          return updatedQ;
        }
        return q;
      });
      return changed ? nextQuotes : prev;
    });

    return true;
  };

  const consolidateWoolwineAccounts = async (): Promise<{ merged: boolean; message: string }> => {
    let currentCustomers = [...customers];
    
    // If no Woolwine customer exists at all, ensure standard Woolwine CDJR customer profile is initialized
    if (!currentCustomers.some(c => isWoolwineCustomerName(c.name))) {
      const dealershipVehicles = repairOrders
        .filter(ro => isWoolwineVehicle(ro) && ro.vehicle)
        .map(ro => ro.vehicle);
      const unified: Customer = {
        ...DEFAULT_WOOLWINE_CUSTOMER,
        vehicles: dealershipVehicles,
        totalVisits: Math.max(dealershipVehicles.length, 1),
        updatedAt: new Date().toISOString()
      };
      currentCustomers = [unified, ...currentCustomers];
    }

    const { consolidatedCustomers, primaryCustomer, removedCustomerIds, wasConsolidated } = consolidateWoolwineCustomers(currentCustomers);
    
    const finalPrimary = primaryCustomer || consolidatedCustomers.find(c => isWoolwineCustomerName(c.name)) || DEFAULT_WOOLWINE_CUSTOMER;
    
    const { updatedROs, changedCount: roChangedCount } = updateROsForWoolwineConsolidation(repairOrders, finalPrimary);
    const { updatedQuotes, changedCount: quoteChangedCount } = updateQuotesForWoolwineConsolidation(quotes);

    const hasChanges = wasConsolidated || roChangedCount > 0 || quoteChangedCount > 0 || currentCustomers.length !== customers.length;

    if (hasChanges) {
      setCustomers(consolidatedCustomers);
      try {
        localStorage.setItem(STORAGE_KEY_CUSTOMERS, JSON.stringify(consolidatedCustomers));
      } catch {}

      if (finalPrimary) {
        await syncCustomer(finalPrimary);
      }
      for (const id of removedCustomerIds) {
        await deleteCustomerDoc(id);
      }

      if (roChangedCount > 0) {
        setRepairOrders(updatedROs);
        updatedROs.filter(ro => ro.customerName === 'Woolwine CDJR').forEach(ro => syncRepairOrder(ro));
      }

      if (quoteChangedCount > 0) {
        setQuotes(updatedQuotes);
        updatedQuotes.filter(q => q.customerName === 'Woolwine CDJR').forEach(q => syncStandaloneQuote(q));
      }

      return {
        merged: true,
        message: `Successfully combined Woolwine CDJR and Woolwine CDJR Inc into one customer profile ("Woolwine CDJR") with ${finalPrimary?.vehicles?.length || 0} vehicle(s) archived and 0% dealer tax exemption.`
      };
    }

    return {
      merged: false,
      message: 'Woolwine CDJR is already unified as a single customer account ("Woolwine CDJR").'
    };
  };

  const markNotificationRead = (notifId: string) => {
    setNotifications(prev => prev.map(n => n.id === notifId ? { ...n, read: true } : n));
    markNotificationReadDoc(notifId);
  };

  const markAllNotificationsRead = () => {
    const unreadIds = notifications.filter(n => !n.read).map(n => n.id);
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    if (unreadIds.length > 0) {
      markAllNotificationsReadDocs(unreadIds);
    }
  };

  // User Management
  const addUser = (userData: Omit<User, 'id'>): User => {
    // If not currently marked as SERVICE_MANAGER, auto-elevate to manager mode if one exists
    if (currentUser.role !== 'SERVICE_MANAGER') {
      const mgr = users.find(u => u.role === 'SERVICE_MANAGER');
      if (mgr) {
        setCurrentUserState(mgr);
      }
    }

    const newId = `usr_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const pin = (userData.pin || userData.password || '1234').trim();

    // Do NOT automatically assign an employee number if one is not entered
    const empNum = (userData.employeeNumber && userData.employeeNumber.trim()) 
      ? userData.employeeNumber.trim() 
      : undefined;

    const defaultAvatar = (
      userData.role === 'SERVICE_MANAGER' ? 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80' :
      userData.role === 'SERVICE_ADVISOR' ? 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80' :
      userData.role === 'PARTS_SPECIALIST' ? 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=150&auto=format&fit=crop&q=80' :
      userData.role === 'SALES' ? 'https://images.unsplash.com/photo-1560250097-0b93528c311a?w=150&auto=format&fit=crop&q=80' :
      'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80'
    );

    const newUser: User = {
      id: newId,
      name: userData.name.trim(),
      employeeNumber: empNum,
      email: userData.email.trim().toLowerCase(),
      role: userData.role,
      title: (userData.title || '').trim() || (userData.role === 'TECHNICIAN' ? 'Automotive Technician' : userData.role),
      pin: pin,
      phone: (userData.phone || '').trim(),
      certificationLevel: (userData.certificationLevel || '').trim(),
      bayNumber: (userData.bayNumber || userData.certificationLevel || '').trim(),
      avatar: userData.avatar || defaultAvatar,
      isDeactivated: !!userData.isDeactivated,
    };

    setUsers(prev => {
      const updated = [...prev.filter(u => u.id !== newId), newUser];
      try {
        localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncUser(newUser);
    return newUser;
  };

  const updateUser = (userId: string, updates: Partial<User>) => {
    if (currentUser.role !== 'SERVICE_MANAGER') {
      const mgr = users.find(u => u.role === 'SERVICE_MANAGER');
      if (mgr) {
        setCurrentUserState(mgr);
      }
    }

    setUsers(prev => {
      const updatedList = prev.map(u => {
        if (u.id !== userId) return u;
        const nextEmpNum = ('employeeNumber' in updates)
          ? (updates.employeeNumber && updates.employeeNumber.trim() ? updates.employeeNumber.trim() : undefined)
          : u.employeeNumber;
        return {
          ...u,
          ...updates,
          employeeNumber: nextEmpNum,
          pin: updates.pin !== undefined ? updates.pin.trim() : u.pin,
          phone: updates.phone !== undefined ? updates.phone.trim() : (u.phone || ''),
          certificationLevel: updates.certificationLevel !== undefined ? updates.certificationLevel.trim() : (u.certificationLevel || ''),
          bayNumber: updates.bayNumber !== undefined ? updates.bayNumber.trim() : (u.bayNumber || ''),
        };
      });

      const target = updatedList.find(u => u.id === userId);
      if (target) {
        syncUser(target);
      }
      try {
        localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(updatedList));
      } catch {
        // ignore
      }
      return updatedList;
    });

    setCurrentUserState(prev => {
      if (
        prev.id === userId || 
        (updates.email && prev.email && prev.email.toLowerCase() === updates.email.toLowerCase()) ||
        users.length === 1
      ) {
        const nextEmpNum = ('employeeNumber' in updates)
          ? (updates.employeeNumber && updates.employeeNumber.trim() ? updates.employeeNumber.trim() : undefined)
          : prev.employeeNumber;
        const updated = { 
          ...prev, 
          ...updates,
          employeeNumber: nextEmpNum,
          pin: updates.pin !== undefined ? updates.pin.trim() : prev.pin,
        };
        try {
          localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      }
      return prev;
    });
  };

  const removeUser = (userId: string): { success: boolean; message?: string } => {
    const target = users.find(u => u.id === userId);
    if (!target) return { success: false, message: 'Employee not found.' };

    const remainingManagers = users.filter(u => u.role === 'SERVICE_MANAGER' && u.id !== userId);
    if (target.role === 'SERVICE_MANAGER' && remainingManagers.length === 0) {
      return { 
        success: false, 
        message: 'Cannot remove the primary Service Manager. Please add or designate another Service Manager first.' 
      };
    }

    // Unassign this user from any active repair orders
    setRepairOrders(prev => {
      const updatedROs = prev.map(ro => {
        let updated = { ...ro };
        let modified = false;
        if (ro.techId === userId) {
          updated.techId = '';
          updated.techName = '';
          updated.bay = '';
          if (updated.status === 'BEING_DIAGNOSED' || updated.status === 'IN_REPAIR') {
            updated.status = 'WAITING_DIAGNOSIS';
          }
          modified = true;
        }
        if (ro.advisorId === userId) {
          const fallbackAdvisor = users.find(u => u.id !== userId && (u.role === 'SERVICE_ADVISOR' || u.role === 'SERVICE_MANAGER'));
          if (fallbackAdvisor) {
            updated.advisorId = fallbackAdvisor.id;
            updated.advisorName = fallbackAdvisor.name;
            modified = true;
          }
        }
        if (modified) {
          syncRepairOrder(updated);
        }
        return updated;
      });
      return updatedROs;
    });

    setUsers(prev => {
      const filtered = prev.filter(u => u.id !== userId);
      try {
        localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(filtered));
      } catch {
        // ignore
      }
      return filtered;
    });
    deleteUserDoc(userId);

    if (currentUser.id === userId || (target && currentUser.email && target.email && currentUser.email.toLowerCase() === target.email.toLowerCase())) {
      const fallbackUser = remainingManagers[0] || users.find(u => u.id !== userId) || INITIAL_USERS[0];
      setCurrentUserState(fallbackUser);
      try {
        localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(fallbackUser));
      } catch {
        // ignore
      }
    }

    return { success: true };
  };

  // Delete a repair order (Restricted to Service Manager)
  const deleteRepairOrder = (roId: string): boolean => {
    if (currentUser.role !== 'SERVICE_MANAGER') {
      alert('Permission Denied: Only the Service Manager has permission to delete repair orders.');
      return false;
    }
    setRepairOrders(prev => {
      const updated = prev.filter(r => r.id !== roId);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
    if (selectedROId === roId) {
      setSelectedROId(null);
    }
    deleteRepairOrderDoc(roId);
    return true;
  };

  // Edit / Rename Repair Order Number
  const updateRepairOrderId = useCallback(async (oldRoId: string, newRoId: string): Promise<{ success: boolean; error?: string }> => {
    const cleanOld = (oldRoId || '').trim();
    let cleanNew = (newRoId || '').trim();
    if (cleanNew.startsWith('#')) {
      cleanNew = cleanNew.slice(1).trim();
    }

    if (!cleanNew) {
      return { success: false, error: 'Repair Order number cannot be empty.' };
    }

    if (cleanOld.toLowerCase() === cleanNew.toLowerCase()) {
      return { success: true };
    }

    // Check if newRoId is already taken by another RO
    const exists = repairOrders.some(
      ro => ro.id.toLowerCase() === cleanNew.toLowerCase() && ro.id.toLowerCase() !== cleanOld.toLowerCase()
    );
    if (exists) {
      return { success: false, error: `Repair Order #${cleanNew} already exists. Please choose a unique number.` };
    }

    const targetRO = repairOrders.find(ro => ro.id === cleanOld);
    if (!targetRO) {
      return { success: false, error: `Repair Order #${cleanOld} not found.` };
    }

    // Prepare updated RO with new ID
    const updatedRO: RepairOrder = {
      ...targetRO,
      id: cleanNew,
      quote: targetRO.quote ? { ...targetRO.quote, roId: cleanNew } : undefined,
      parts: (targetRO.parts || []).map(p => ({ ...p, roId: cleanNew })),
      inspection: targetRO.inspection ? { ...targetRO.inspection, roId: cleanNew } : undefined,
      recommendations: (targetRO.recommendations || []).map(r => ({ ...r, roId: cleanNew })),
      history: [
        ...(targetRO.history || []),
        {
          id: `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          status: targetRO.status,
          timestamp: new Date().toISOString(),
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          notes: `Repair Order number changed from #${cleanOld} to #${cleanNew} by ${currentUser.name} (${currentUser.role.replace(/_/g, ' ')})`
        }
      ]
    };

    // Update in-memory and localStorage for repairOrders
    setRepairOrders(prev => {
      const next = prev.map(ro => ro.id === cleanOld ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    // Update selectedROId so open modal stays smoothly active with the new ID
    setSelectedROId(prev => (prev === cleanOld ? cleanNew : prev));
    setQuoteModalROId(prev => (prev === cleanOld ? cleanNew : prev));
    setQuotePrintROId(prev => (prev === cleanOld ? cleanNew : prev));
    setWarrantyPrintROId(prev => (prev === cleanOld ? cleanNew : prev));

    // Update standalone quotes list if linked
    setQuotes(prev => {
      const next = prev.map(q => q.convertedRoId === cleanOld ? { ...q, convertedRoId: cleanNew } : q);
      try {
        localStorage.setItem(STORAGE_KEY_STANDALONE_QUOTES, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    // Update notifications if linked
    setNotifications(prev => {
      const next = prev.map(n => n.roId === cleanOld ? { ...n, roId: cleanNew, roNumber: cleanNew } : n);
      try {
        localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    // Sync to Cloud Firestore: set new doc, delete old doc
    try {
      await syncRepairOrder(updatedRO);
      await deleteRepairOrderDoc(cleanOld);
    } catch (err) {
      console.warn('[updateRepairOrderId] Firestore sync note:', err);
    }

    return { success: true };
  }, [repairOrders, currentUser]);

  // Update core entered repair order details (Service Manager & Advisor, or Tech for Out Mileage)
  const updateRepairOrderDetails = (
    roId: string, 
    updates: Partial<RepairOrder>,
    options?: { isAutoSave?: boolean }
  ): boolean => {
    const isTechUpdatingOutMiles = currentUser.role === 'TECHNICIAN' && (
      updates.outMileage !== undefined || 
      updates.testDriveNotes !== undefined ||
      (updates.vehicle !== undefined && updates.vehicle.outMileage !== undefined)
    );
    const canEdit = currentUser.role === 'SERVICE_MANAGER' || currentUser.role === 'SERVICE_ADVISOR' || isTechUpdatingOutMiles;
    if (!canEdit) {
      if (!options?.isAutoSave) {
        alert('Permission Denied: Only the Service Manager or Service Advisor has permission to modify core repair order records.');
      }
      return false;
    }
    setRepairOrders(prev => {
      const updated = prev.map(ro => {
        if (ro.id === roId) {
          const isAutoSave = options?.isAutoSave ?? false;
          const lastHist = ro.history[ro.history.length - 1];
          const isRecentSame = lastHist && 
            lastHist.updatedBy === currentUser.id && 
            lastHist.notes.includes('core records') &&
            (Date.now() - new Date(lastHist.timestamp).getTime() < 120000);

          let updatedQuote = ro.quote;
          if (updates.isTaxExempt !== undefined && ro.quote) {
            const nextIsTaxExempt = !!updates.isTaxExempt;
            const q = ro.quote;
            const curLaborCost = Number((q.totalLaborCost || 0).toFixed(2));
            const curPartsCost = Number((q.totalPartsCost || 0).toFixed(2));
            const curShopSupplies = Math.min(35.00, Number((q.shopSuppliesFee || 0).toFixed(2)));
            const newTaxRate = nextIsTaxExempt ? 0 : 0.07;
            const taxableAmount = curLaborCost + curPartsCost + curShopSupplies;
            const newTaxAmount = nextIsTaxExempt ? 0 : Number((taxableAmount * newTaxRate).toFixed(2));
            const newGrandTotal = Number((curLaborCost + curPartsCost + curShopSupplies + newTaxAmount).toFixed(2));
            updatedQuote = {
              ...q,
              isTaxExempt: nextIsTaxExempt,
              taxRate: newTaxRate,
              taxAmount: newTaxAmount,
              grandTotal: newGrandTotal,
              updatedAt: new Date().toISOString(),
            };
          }

          const newHistory = isAutoSave && isRecentSame
            ? ro.history
            : [
                ...ro.history,
                {
                  id: `hist-${Date.now()}`,
                  status: ro.status,
                  updatedBy: currentUser.id,
                  updatedByName: currentUser.name,
                  userRole: currentUser.role,
                  timestamp: new Date().toISOString(),
                  notes: `${currentUser.name} (${currentUser.role.replace(/_/g, ' ')}) ${isAutoSave ? 'auto-saved' : 'updated'} records (${Object.keys(updates).join(', ')})`
                }
              ];

          const now = new Date().toISOString();
          const changeSummary = `Updated: ${Object.keys(updates).slice(0, 3).join(', ')}`;

          // If concerns were updated / lines were removed, synchronize with recommendations, 21-point inspection items, and quote labor
          let updatedRecommendations = updates.recommendations !== undefined 
            ? (updates.recommendations ? [...updates.recommendations] : [])
            : (ro.recommendations ? [...ro.recommendations] : []);
          let updatedInspection = updates.inspection !== undefined ? updates.inspection : ro.inspection;
          let cleanedQuote = updatedQuote;

          if (updates.concerns && Array.isArray(updates.concerns)) {
            const oldConcerns = ro.concerns && ro.concerns.length > 0 ? ro.concerns : [ro.primaryConcern || ''];
            const newConcerns = updates.concerns;
            const removedConcerns = oldConcerns.filter(oc => oc.trim() && !newConcerns.some(nc => nc.trim().toLowerCase() === oc.trim().toLowerCase()));

            if (removedConcerns.length > 0) {
              const removedSet = new Set(removedConcerns.map(c => c.trim().toLowerCase()));

              // 1. Remove matching recommendations
              const matchingRecs = updatedRecommendations.filter(r => 
                removedSet.has(r.serviceName.trim().toLowerCase()) || 
                (r.notes && removedSet.has(r.notes.trim().toLowerCase()))
              );
              const removedRecIds = new Set(matchingRecs.map(r => r.id));
              const removedItemIds = new Set(matchingRecs.map(r => r.inspectionItemId).filter(Boolean));

              if (removedRecIds.size > 0) {
                updatedRecommendations = updatedRecommendations.filter(r => !removedRecIds.has(r.id));
              }

              // 2. Reset in 21-point inspection checklist
              if (updatedInspection && updatedInspection.items) {
                const newItems = { ...updatedInspection.items };
                let inspChanged = false;
                Object.keys(newItems).forEach(k => {
                  const item = newItems[k];
                  const itemName = (item.name || '').trim().toLowerCase();
                  if (
                    (item.recommendationId && removedRecIds.has(item.recommendationId)) ||
                    removedItemIds.has(k) ||
                    removedSet.has(itemName)
                  ) {
                    newItems[k] = {
                      ...item,
                      status: 'PASSED',
                      recommendationId: undefined,
                      notes: '',
                    };
                    inspChanged = true;
                  }
                });
                if (inspChanged) {
                  updatedInspection = {
                    ...updatedInspection,
                    items: newItems,
                  };
                }
              }

              // 3. Remove from quote labor items
              if (cleanedQuote && cleanedQuote.laborItems && cleanedQuote.laborItems.length > 0) {
                const filteredLabor = cleanedQuote.laborItems.filter(l => {
                  if (removedRecIds.has(l.id.replace('labor_rec_', ''))) return false;
                  if (l.concernText && removedSet.has(l.concernText.trim().toLowerCase())) return false;
                  return true;
                });
                if (filteredLabor.length !== cleanedQuote.laborItems.length) {
                  const totalLaborHours = Number(filteredLabor.reduce((acc, l) => acc + (Number(l.laborHours) || 0), 0).toFixed(1));
                  const totalLaborCost = Number(filteredLabor.reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0).toFixed(2));
                  const totalPartsCost = Number(cleanedQuote.totalPartsCost || 0);
                  const isExempt = cleanedQuote.isTaxExempt || false;
                  const taxRate = isExempt ? 0 : (cleanedQuote.taxRate !== undefined ? cleanedQuote.taxRate : 0.07);
                  const shopSupplies = Math.min(35, cleanedQuote.shopSuppliesFee || 0);
                  const taxAmount = isExempt ? 0 : Number(((totalLaborCost + totalPartsCost + shopSupplies) * taxRate).toFixed(2));
                  const grandTotal = Number((totalLaborCost + totalPartsCost + shopSupplies + taxAmount).toFixed(2));

                  cleanedQuote = {
                    ...cleanedQuote,
                    laborItems: filteredLabor,
                    totalLaborHours,
                    totalLaborCost,
                    taxAmount,
                    grandTotal,
                    updatedAt: new Date().toISOString(),
                  };
                }
              }
            }
          }

          const updatedRO = {
            ...ro,
            ...updates,
            recommendations: updatedRecommendations,
            inspection: updatedInspection,
            quote: cleanedQuote,
            history: newHistory,
            updatedAt: now,
            lastChangeSummary: changeSummary,
          };
          syncRepairOrder(updatedRO);
          if (!options?.isAutoSave) {
            recordROChange(roId, changeSummary);
          }
          return updatedRO;
        }
        return ro;
      });
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
    return true;
  };

  // Technician & Staff: Log Out Mileage when test drive is finished and repair is completed
  const updateOutMileage = (
    roId: string, 
    outMileage: number | undefined, 
    notes?: string, 
    completeRepair?: boolean
  ): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const now = new Date().toISOString();
    const inMiles = targetRO.vehicle.mileage;
    const numOut = outMileage !== undefined && outMileage !== null && !isNaN(Number(outMileage)) ? Number(outMileage) : undefined;
    const testDriveDistance = numOut !== undefined && inMiles !== undefined ? Math.max(0, numOut - inMiles) : undefined;

    const newStatus = completeRepair ? 'REPAIR_COMPLETE' : targetRO.status;
    const historyNotes = completeRepair
      ? `Repair completed & test drive finished by ${currentUser.name}. Out Miles: ${numOut ? `${numOut.toLocaleString()} mi` : 'Recorded'}${testDriveDistance !== undefined ? ` (+${testDriveDistance} mi test drive)` : ''}.${notes ? ` Notes: "${notes}"` : ''}`
      : `Out Miles updated to ${numOut ? `${numOut.toLocaleString()} mi` : 'cleared'} by ${currentUser.name}.${notes ? ` Notes: "${notes}"` : ''}`;

    const changeSummary = completeRepair ? 'Repair complete & out miles logged' : 'Out miles logged';

    const updatedRO: RepairOrder = {
      ...targetRO,
      status: newStatus,
      outMileage: numOut,
      vehicle: {
        ...targetRO.vehicle,
        outMileage: numOut
      },
      testDriveCompleted: numOut !== undefined,
      testDriveNotes: notes !== undefined ? notes : targetRO.testDriveNotes,
      testDriveCompletedAt: numOut !== undefined ? (targetRO.testDriveCompletedAt || now) : undefined,
      testDriveCompletedBy: numOut !== undefined ? (targetRO.testDriveCompletedBy || currentUser.name) : undefined,
      completedAt: completeRepair ? (targetRO.completedAt || now) : targetRO.completedAt,
      updatedAt: now,
      lastChangeSummary: changeSummary,
      history: [
        ...targetRO.history,
        {
          id: `hist_${Date.now()}`,
          status: newStatus,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: now,
          notes: historyNotes
        }
      ]
    };

    setRepairOrders(prev => {
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    recordROChange(roId, changeSummary);

    if (completeRepair) {
      triggerNotification(
        updatedRO,
        `✅ Repair & Test Drive Completed: #${targetRO.id}`,
        `Technician ${currentUser.name} completed repairs and test drive for ${targetRO.customerName}. Out Miles: ${numOut ? `${numOut.toLocaleString()} mi` : 'Recorded'}. Ready for advisor review / customer pickup.`,
        false,
        'STATUS_CHANGE',
        'SERVICE_ADVISOR',
        targetRO.advisorId
      );
    } else {
      triggerNotification(
        updatedRO,
        `🚗 Test Drive Out Miles: #${targetRO.id}`,
        `${currentUser.name} recorded Out Miles: ${numOut ? `${numOut.toLocaleString()} mi` : 'Updated'} for ${targetRO.customerName}.`,
        false,
        'STATUS_CHANGE',
        'SERVICE_ADVISOR',
        targetRO.advisorId
      );
    }

    return true;
  };

  // Customer Tax Exemption Toggle (Advisors & Managers)
  const toggleCustomerTaxExempt = (roId: string, taxExemptNumber?: string): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const nextIsTaxExempt = !targetRO.isTaxExempt;
    const nextTaxNumber = taxExemptNumber !== undefined ? taxExemptNumber : targetRO.taxExemptNumber;

    let updatedQuote = targetRO.quote;
    if (targetRO.quote) {
      const q = targetRO.quote;
      const curLaborCost = Number((q.totalLaborCost || 0).toFixed(2));
      const curPartsCost = Number((q.totalPartsCost || 0).toFixed(2));
      const curShopSupplies = Math.min(35.00, Number((q.shopSuppliesFee || 0).toFixed(2)));
      
      const newTaxRate = nextIsTaxExempt ? 0 : (q.taxRate && q.taxRate > 0 ? q.taxRate : 0.07);
      const taxableAmount = curLaborCost + curPartsCost + curShopSupplies;
      // Sales tax is never capped at $35; only shop supplies is capped at $35
      const newTaxAmount = nextIsTaxExempt ? 0 : Number((taxableAmount * newTaxRate).toFixed(2));
      const newGrandTotal = Number((curLaborCost + curPartsCost + curShopSupplies + newTaxAmount).toFixed(2));

      updatedQuote = {
        ...q,
        isTaxExempt: nextIsTaxExempt,
        taxExemptNumber: nextTaxNumber,
        taxRate: newTaxRate,
        taxAmount: newTaxAmount,
        grandTotal: newGrandTotal,
        updatedAt: new Date().toISOString(),
      };
    }

    const updatedRO: RepairOrder = {
      ...targetRO,
      isTaxExempt: nextIsTaxExempt,
      taxExemptNumber: nextTaxNumber,
      quote: updatedQuote,
      history: [
        ...targetRO.history,
        {
          id: `hist-${Date.now()}`,
          status: targetRO.status,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: new Date().toISOString(),
          notes: `${currentUser.name} marked customer as ${nextIsTaxExempt ? 'Tax Exempt (0% sales tax)' : 'Taxable (7% sales tax)'}${nextTaxNumber ? ` [Cert #${nextTaxNumber}]` : ''}.`,
        }
      ]
    };

    setRepairOrders(prev => {
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    return true;
  };

  // Vehicle Photos Management (Advisor Desk / Walkaround / Tablet)
  const addVehiclePhoto = (roId: string, photo: VehiclePhoto): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const currentPhotos = targetRO.vehiclePhotos || [];
    const updatedPhotos = [photo, ...currentPhotos];

    const updatedRO: RepairOrder = {
      ...targetRO,
      vehiclePhotos: updatedPhotos,
      history: [
        ...targetRO.history,
        {
          id: `hist-${Date.now()}`,
          status: targetRO.status,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: new Date().toISOString(),
          notes: `${currentUser.name} (${currentUser.role.replace(/_/g, ' ')}) attached vehicle photo (${photo.caption || 'Vehicle Intake'}).`,
        }
      ]
    };

    setRepairOrders(prev => {
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    return true;
  };

  const deleteVehiclePhoto = (roId: string, photoId: string): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const currentPhotos = targetRO.vehiclePhotos || [];
    const updatedPhotos = currentPhotos.filter(p => p.id !== photoId);

    const updatedRO: RepairOrder = {
      ...targetRO,
      vehiclePhotos: updatedPhotos,
      history: [
        ...targetRO.history,
        {
          id: `hist-${Date.now()}`,
          status: targetRO.status,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: new Date().toISOString(),
          notes: `${currentUser.name} removed vehicle photo.`,
        }
      ]
    };

    setRepairOrders(prev => {
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    return true;
  };

  // Line-Specific Concern Photos Management (Take photo on each line, attach & view)
  const addLinePhoto = (roId: string, photo: LinePhoto): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const currentPhotos = targetRO.linePhotos || [];
    const updatedPhotos = [photo, ...currentPhotos];

    const updatedRO: RepairOrder = {
      ...targetRO,
      linePhotos: updatedPhotos,
      history: [
        ...targetRO.history,
        {
          id: `hist-${Date.now()}`,
          status: targetRO.status,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: new Date().toISOString(),
          notes: `${currentUser.name} (${currentUser.role.replace(/_/g, ' ')}) attached photo to Line ${photo.roLineNumber}${photo.caption ? `: "${photo.caption}"` : ''}.`,
        }
      ]
    };

    setRepairOrders(prev => {
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    return true;
  };

  const deleteLinePhoto = (roId: string, photoId: string): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const currentPhotos = targetRO.linePhotos || [];
    const removedPhoto = currentPhotos.find(p => p.id === photoId);
    const updatedPhotos = currentPhotos.filter(p => p.id !== photoId);

    const updatedRO: RepairOrder = {
      ...targetRO,
      linePhotos: updatedPhotos,
      history: [
        ...targetRO.history,
        {
          id: `hist-${Date.now()}`,
          status: targetRO.status,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: new Date().toISOString(),
          notes: `${currentUser.name} removed photo from Line ${removedPhoto?.roLineNumber || ''}.`,
        }
      ]
    };

    setRepairOrders(prev => {
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    return true;
  };

  const updateLinePhotoCaption = (roId: string, photoId: string, caption: string): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const currentPhotos = targetRO.linePhotos || [];
    const updatedPhotos = currentPhotos.map(p => p.id === photoId ? { ...p, caption } : p);

    const updatedRO: RepairOrder = {
      ...targetRO,
      linePhotos: updatedPhotos,
    };

    setRepairOrders(prev => {
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    return true;
  };

  // Technician & Staff: Update Cause & Correction for diagnostic & repair documentation
  const updateTechCauseAndCorrection = (
    roId: string, 
    cause: string, 
    correction: string,
    options?: { isAutoSave?: boolean; notify?: boolean; concernCauses?: string[]; concernCorrections?: string[] }
  ): boolean => {
    let syncedRO: RepairOrder | null = null;
    const isAutoSave = options?.isAutoSave ?? false;
    const shouldNotify = options?.notify ?? (!isAutoSave);

    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO) return prev;

      // CRITICAL: When auto-saving while typing, do NOT strip trailing whitespace/spaces,
      // so pressing the spacebar does not snap the cursor back to the end of the previous word!
      const effectiveCause = isAutoSave ? cause : cause.trim();
      const effectiveCorrection = isAutoSave ? correction : correction.trim();

      const effectiveConcernCauses = options?.concernCauses;
      const effectiveConcernCorrections = options?.concernCorrections;

      const causesChanged = effectiveConcernCauses !== undefined && 
        JSON.stringify(effectiveConcernCauses) !== JSON.stringify(targetRO.concernCauses || []);
      const correctionsChanged = effectiveConcernCorrections !== undefined && 
        JSON.stringify(effectiveConcernCorrections) !== JSON.stringify(targetRO.concernCorrections || []);

      // If nothing changed, return prev without doing redundant work
      if (
        targetRO.cause === effectiveCause && 
        targetRO.correction === effectiveCorrection &&
        !causesChanged &&
        !correctionsChanged
      ) {
        return prev;
      }

      const now = new Date().toISOString();
      const lastHist = targetRO.history?.[targetRO.history.length - 1];
      const isRecentSame = lastHist && 
        lastHist.updatedBy === currentUser.id && 
        lastHist.notes?.includes('Cause & Correction') &&
        (Date.now() - new Date(lastHist.timestamp).getTime() < 120000);

      const newHistoryItem = {
        id: `hist_${Date.now()}`,
        status: targetRO.status,
        updatedBy: currentUser.id,
        updatedByName: currentUser.name,
        userRole: currentUser.role,
        timestamp: now,
        notes: `${currentUser.name} (${currentUser.role.replace(/_/g, ' ')}) ${isAutoSave ? 'auto-saved' : 'updated'} Cause & Correction documentation`,
      };

      const newHistory = isAutoSave && isRecentSame
        ? (targetRO.history || [])
        : [...(targetRO.history || []), newHistoryItem];

      const updatedRO: RepairOrder = {
        ...targetRO,
        cause: effectiveCause,
        correction: effectiveCorrection,
        concernCauses: effectiveConcernCauses !== undefined ? effectiveConcernCauses : targetRO.concernCauses,
        concernCorrections: effectiveConcernCorrections !== undefined ? effectiveConcernCorrections : targetRO.concernCorrections,
        // For backwards compatibility, sync diagnosticNotes if empty
        diagnosticNotes: effectiveCause || targetRO.diagnosticNotes,
        history: newHistory,
        updatedAt: now,
      };

      syncedRO = updatedRO;
      const updated = prev.map(ro => ro.id === roId ? updatedRO : ro);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (syncedRO) {
      syncRepairOrder(syncedRO);
      if (selectedRO && selectedRO.id === roId) {
        setSelectedRO(syncedRO);
      }

      // Notify team if requested or manual save
      if (shouldNotify) {
        triggerNotification(
          syncedRO,
          `Cause & Correction Updated`,
          `${currentUser.name} documented Cause & Correction on RO #${roId}`,
          false,
          'STATUS_CHANGE'
        );
      }
    }
    return true;
  };

  // Add a new customer complaint / additional concern found line to an open or dispatched repair order
  const addRepairOrderConcern = (
    roId: string, 
    concernText: string, 
    payType: ConcernPayType = 'CUSTOMER_PAY', 
    techId?: string, 
    techName?: string,
    initialLaborHours?: number | string,
    source?: 'CUSTOMER' | 'INSPECTION' | 'TECH'
  ): boolean => {
    const cleanConcern = concernText.trim();
    if (!cleanConcern) return false;

    let updatedRO: RepairOrder | null = null;
    setRepairOrders(prev => {
      const updated = prev.map(ro => {
        if (ro.id === roId) {
          const currentConcerns = ro.concerns && ro.concerns.length > 0 ? [...ro.concerns] : [ro.primaryConcern || 'General Service'];
          const currentPayTypes = ro.concernPayTypes && ro.concernPayTypes.length >= currentConcerns.length
            ? [...ro.concernPayTypes]
            : currentConcerns.map((_, i) => ro.concernPayTypes?.[i] || 'CUSTOMER_PAY');
          const currentTechIds = ro.concernTechIds && ro.concernTechIds.length >= currentConcerns.length
            ? [...ro.concernTechIds]
            : currentConcerns.map((_, i) => ro.concernTechIds?.[i] || ro.techId);
          const currentTechNames = ro.concernTechNames && ro.concernTechNames.length >= currentConcerns.length
            ? [...ro.concernTechNames]
            : currentConcerns.map((_, i) => ro.concernTechNames?.[i] || ro.techName);
          const currentSources: ('CUSTOMER' | 'INSPECTION' | 'TECH')[] = ro.concernSources && ro.concernSources.length >= currentConcerns.length
            ? [...ro.concernSources]
            : currentConcerns.map((_, i) => ro.concernSources?.[i] || 'CUSTOMER');

          const finalTechId = techId || (currentUser.role === 'TECHNICIAN' ? currentUser.id : ro.techId);
          const finalTechName = techName || (techId ? users.find(u => u.id === techId)?.name : (currentUser.role === 'TECHNICIAN' ? currentUser.name : ro.techName));
          const lineOrigin: 'CUSTOMER' | 'INSPECTION' | 'TECH' = source || (currentUser.role === 'TECHNICIAN' ? 'TECH' : 'CUSTOMER');

          currentConcerns.push(cleanConcern);
          currentPayTypes.push(payType);
          currentTechIds.push(finalTechId);
          currentTechNames.push(finalTechName);
          currentSources.push(lineOrigin);

          const historyItem = {
            id: `hist_${Date.now()}`,
            status: ro.status,
            updatedBy: currentUser.id,
            updatedByName: currentUser.name,
            userRole: currentUser.role,
            timestamp: new Date().toISOString(),
            notes: `${currentUser.name} (${currentUser.role.replace(/_/g, ' ')}) added ${currentUser.role === 'TECHNICIAN' ? 'Additional Concern Found' : 'Customer Complaint'} Line ${currentConcerns.length}: "${cleanConcern}" (${payType.replace(/_/g, ' ')})`
          };

          const currentCauses = ro.concernCauses ? [...ro.concernCauses, ''] : undefined;
          const currentCorrections = ro.concernCorrections ? [...ro.concernCorrections, ''] : undefined;

          // Mirror into quote (create if doesn't exist, or update existing)
          const lineNum = currentConcerns.length;
          const lineRate = PAY_TYPE_RATES[payType] || ro.quote?.defaultLaborRate || 165.00;
          const parsedHours = (initialLaborHours !== undefined && initialLaborHours !== null && initialLaborHours !== '')
            ? Math.max(0, Number(initialLaborHours) || 0)
            : 0;
          const subtotal = Number((parsedHours * lineRate).toFixed(2));

          const newLaborItem: LaborLineItem = {
            id: `labor_${Date.now()}_ro_${lineNum}`,
            description: `Concern: ${cleanConcern}`,
            laborHours: parsedHours > 0 ? parsedHours : 0,
            hourlyRate: lineRate,
            subtotal,
            payType,
            roLineNumber: lineNum,
            concernText: cleanConcern,
            correctionText: '',
            addedByAdvisor: false,
          };

          let nextQuote: RepairQuote;
          if (ro.quote) {
            const existingItems = ro.quote.laborItems || [];
            const allItems = [...existingItems, newLaborItem];
            const totalLaborHours = Number(allItems.reduce((acc, l) => acc + (Number(l.laborHours) || 0), 0).toFixed(1));
            const totalLaborCost = Number(allItems.reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0).toFixed(2));
            const totalPartsCost = ro.quote.totalPartsCost || 0;
            const shouldApplySupplies = ro.quote.applyShopSupplies !== false;
            const fivePercent = totalLaborCost * 0.05;
            const shopSuppliesFee = shouldApplySupplies
              ? Number((fivePercent > 0 ? Math.min(Math.max(fivePercent, 15), 35) : (ro.quote.shopSuppliesFee && ro.quote.shopSuppliesFee > 0 ? Math.min(ro.quote.shopSuppliesFee, 35) : 25)).toFixed(2))
              : 0;
            const isExempt = ro.isTaxExempt || ro.quote.isTaxExempt;
            const taxRate = isExempt ? 0 : (ro.quote.taxRate !== undefined ? ro.quote.taxRate : 0.07);
            const taxableAmount = totalLaborCost + totalPartsCost + shopSuppliesFee;
            const taxAmount = isExempt ? 0 : Number((taxableAmount * taxRate).toFixed(2));
            const grandTotal = Number((totalLaborCost + totalPartsCost + shopSuppliesFee + taxAmount).toFixed(2));

            nextQuote = {
              ...ro.quote,
              applyShopSupplies: shouldApplySupplies,
              shopSuppliesFee,
              laborItems: allItems,
              totalLaborHours,
              totalLaborCost,
              taxAmount,
              grandTotal,
              updatedAt: new Date().toISOString(),
            };
          } else {
            // Build fresh quote mirroring all lines up to lineNum
            const mirroredItems: LaborLineItem[] = currentConcerns.map((c, i) => {
              const pType = currentPayTypes[i] || 'CUSTOMER_PAY';
              const pRate = PAY_TYPE_RATES[pType] || 165.00;
              const pHours = i === lineNum - 1 ? parsedHours : 0;
              return {
                id: `labor_${Date.now()}_ro_${i + 1}`,
                description: `Concern: ${c}`,
                laborHours: pHours,
                hourlyRate: pRate,
                subtotal: Number((pHours * pRate).toFixed(2)),
                payType: pType,
                roLineNumber: i + 1,
                concernText: c,
                correctionText: '',
                addedByAdvisor: false,
                status: 'PENDING'
              };
            });
            const totalLaborHours = Number(mirroredItems.reduce((acc, l) => acc + (Number(l.laborHours) || 0), 0).toFixed(1));
            const totalLaborCost = Number(mirroredItems.reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0).toFixed(2));
            const isExempt = Boolean(ro.isTaxExempt);
            const taxRate = isExempt ? 0 : 0.07;
            const fivePercent = totalLaborCost * 0.05;
            // Shop supplies is capped at $35.00
            const calcSupplies = Number((fivePercent > 0 ? Math.min(Math.max(fivePercent, 15), 35) : 25).toFixed(2));
            const taxableAmount = totalLaborCost + calcSupplies;
            // Sales tax is never capped at $35; only shop supplies is capped at $35
            const taxAmount = isExempt ? 0 : Number((taxableAmount * taxRate).toFixed(2));
            const grandTotal = Number((totalLaborCost + calcSupplies + taxAmount).toFixed(2));

            nextQuote = {
              id: `quote_${Date.now()}`,
              roId: ro.id,
              status: 'DRAFT',
              laborItems: mirroredItems,
              partsItems: [],
              totalLaborHours,
              totalLaborCost,
              totalPartsCost: 0,
              applyShopSupplies: true,
              shopSuppliesFee: calcSupplies,
              isTaxExempt: isExempt,
              taxRate,
              taxAmount,
              grandTotal,
              defaultLaborRate: lineRate,
              payType,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              initiatedByTechId: currentUser.id,
              initiatedByTechName: currentUser.name,
            };
          }

          const updatedItem: RepairOrder = {
            ...ro,
            concerns: currentConcerns,
            concernPayTypes: currentPayTypes,
            concernTechIds: currentTechIds,
            concernTechNames: currentTechNames,
            concernCauses: currentCauses,
            concernCorrections: currentCorrections,
            quote: nextQuote,
            history: [...ro.history, historyItem]
          };
          updatedRO = updatedItem;
          return updatedItem;
        }
        return ro;
      });

      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (updatedRO) {
      syncRepairOrder(updatedRO);
      triggerNotification(
        updatedRO,
        'New Customer Complaint Added',
        `${currentUser.name} added complaint line to RO #${updatedRO.id || roId}: "${cleanConcern}"`,
        false,
        'STATUS_CHANGE'
      );
    }
    return true;
  };

  // Update Pay Type for a specific customer complaint / concern line item (Customer Pay, Warranty, or Internal)
  const updateConcernPayType = (roId: string, concernIndex: number, payType: ConcernPayType): boolean => {
    if (currentUser.role !== 'SERVICE_MANAGER' && currentUser.role !== 'SERVICE_ADVISOR') {
      console.warn('Selecting Pay Type is only permitted by Service Manager and Service Advisor');
      return false;
    }
    let updatedRO: RepairOrder | null = null;
    setRepairOrders(prev => {
      const updated = prev.map(ro => {
        if (ro.id === roId) {
          const concernCount = Math.max(ro.concerns?.length || 1, concernIndex + 1);
          const currentTypes: ConcernPayType[] = ro.concernPayTypes && ro.concernPayTypes.length >= concernCount
            ? [...ro.concernPayTypes]
            : Array.from({ length: concernCount }, (_, i) => ro.concernPayTypes?.[i] || 'CUSTOMER_PAY');
          currentTypes[concernIndex] = payType;

          const updatedItem: RepairOrder = {
            ...ro,
            concernPayTypes: currentTypes
          };
          updatedRO = updatedItem;
          return updatedItem;
        }
        return ro;
      });
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (updatedRO) {
      syncRepairOrder(updatedRO);
    }
    return true;
  };

  // Update Assigned Technician for a specific customer complaint / concern line item
  const updateConcernTech = (roId: string, concernIndex: number, techId: string, techName?: string): boolean => {
    if (currentUser.role !== 'SERVICE_MANAGER' && currentUser.role !== 'SERVICE_ADVISOR') {
      console.warn('Changing technicians is only permitted by Service Manager and Service Advisor');
      return false;
    }
    let updatedRO: RepairOrder | null = null;
    const resolvedTechName = techName || (techId ? users.find(u => u.id === techId)?.name : undefined);

    setRepairOrders(prev => {
      const updated = prev.map(ro => {
        if (ro.id === roId) {
          const concernCount = Math.max(ro.concerns?.length || 1, concernIndex + 1);

          const currentTechIds: (string | undefined)[] = ro.concernTechIds && ro.concernTechIds.length >= concernCount
            ? [...ro.concernTechIds]
            : Array.from({ length: concernCount }, (_, i) => ro.concernTechIds?.[i] || ro.techId);

          const currentTechNames: (string | undefined)[] = ro.concernTechNames && ro.concernTechNames.length >= concernCount
            ? [...ro.concernTechNames]
            : Array.from({ length: concernCount }, (_, i) => ro.concernTechNames?.[i] || ro.techName);

          currentTechIds[concernIndex] = techId || undefined;
          currentTechNames[concernIndex] = resolvedTechName || undefined;

          // If the RO has no overall tech, use this assigned tech as primary
          const fallbackTechId = ro.techId || techId || undefined;
          const fallbackTechName = ro.techName || resolvedTechName || undefined;

          const updatedItem: RepairOrder = {
            ...ro,
            techId: fallbackTechId,
            techName: fallbackTechName,
            concernTechIds: currentTechIds,
            concernTechNames: currentTechNames
          };
          updatedRO = updatedItem;
          return updatedItem;
        }
        return ro;
      });
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (updatedRO) {
      syncRepairOrder(updatedRO);

      // Trigger notification if assigned to another technician
      if (techId && techId !== currentUser?.id) {
        const notif: UrgentNotification = {
          id: `notif_assign_${Date.now()}`,
          roId,
          roNumber: roId,
          title: `Assigned to Line ${concernIndex + 1} on RO #${roId}`,
          message: `${currentUser.name} assigned you to concern line ${concernIndex + 1}: "${updatedRO.concerns[concernIndex] || ''}"`,
          timestamp: new Date().toISOString(),
          isUrgent: false,
          type: 'STATUS_CHANGE',
          read: false,
          targetUserId: techId,
        };
        setNotifications(prev => [notif, ...prev.slice(0, 49)]);
        syncNotification(notif);
      }
    }
    return true;
  };

  // Update Customer Approval Decision (APPROVED or DECLINED) for a specific line item
  const updateConcernStatus = (roId: string, concernIndex: number, status: LineApprovalStatus): boolean => {
    let updatedRO: RepairOrder | null = null;
    const lineNum = concernIndex + 1;

    setRepairOrders(prev => {
      const updated = prev.map(ro => {
        if (ro.id === roId) {
          const concernCount = Math.max(ro.concerns?.length || 1, concernIndex + 1);

          const currentStatuses: LineApprovalStatus[] = ro.concernStatuses && ro.concernStatuses.length >= concernCount
            ? [...ro.concernStatuses]
            : Array.from({ length: concernCount }, (_, i) => ro.concernStatuses?.[i] || 'PENDING');

          currentStatuses[concernIndex] = status;

          // Update quote lineStatuses and item status if quote exists
          let nextQuote = ro.quote;
          if (nextQuote) {
            const nextLineStatuses = { ...(nextQuote.lineStatuses || {}), [lineNum]: status };
            const nextLabor = (nextQuote.laborItems || []).map(item => {
              if ((item.roLineNumber || 1) === lineNum) {
                return { ...item, status };
              }
              return item;
            });
            const nextParts = (nextQuote.partsItems || []).map(item => {
              if ((item.roLineNumber || 1) === lineNum) {
                return { ...item, status };
              }
              return item;
            });

            // Calculate approved vs declined totals
            const totalApprovedLabor = nextLabor
              .filter(l => (nextLineStatuses[l.roLineNumber || 1] || 'PENDING') !== 'DECLINED')
              .reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0);
            const totalApprovedParts = nextParts
              .filter(p => (nextLineStatuses[p.roLineNumber || 1] || 'PENDING') !== 'DECLINED')
              .reduce((acc, p) => acc + (Number(p.subtotal) || 0), 0);

            const totalDeclinedLabor = nextLabor
              .filter(l => (nextLineStatuses[l.roLineNumber || 1] || 'PENDING') === 'DECLINED')
              .reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0);
            const totalDeclinedParts = nextParts
              .filter(p => (nextLineStatuses[p.roLineNumber || 1] || 'PENDING') === 'DECLINED')
              .reduce((acc, p) => acc + (Number(p.subtotal) || 0), 0);

            nextQuote = {
              ...nextQuote,
              lineStatuses: nextLineStatuses,
              laborItems: nextLabor,
              partsItems: nextParts,
              totalApprovedAmount: Number((totalApprovedLabor + totalApprovedParts).toFixed(2)),
              totalDeclinedAmount: Number((totalDeclinedLabor + totalDeclinedParts).toFixed(2)),
              updatedAt: new Date().toISOString()
            };
          }

          // Update ro.parts statuses for this line item
          const updatedPartsList = (ro.parts || []).map(p => {
            const pLine = p.roLineNumber !== undefined ? p.roLineNumber : 1;
            if (pLine === lineNum) {
              if (status === 'DECLINED' && (p.status === 'QUOTE_ONLY' || p.requestType === 'QUOTE_ONLY' || p.status === 'REQUESTED')) {
                return {
                  ...p,
                  status: 'DECLINED' as PartStatus,
                  notes: p.notes ? `${p.notes} (Declined on Line ${lineNum})` : `Declined by customer on Line ${lineNum}`,
                };
              }
              if (status === 'APPROVED' && (p.status === 'QUOTE_ONLY' || p.requestType === 'QUOTE_ONLY')) {
                return {
                  ...p,
                  status: 'REQUESTED' as PartStatus,
                  requestType: 'ORDER_NOW' as const,
                  orderedAt: undefined,
                  notes: p.notes ? `${p.notes} (Customer Authorized Line ${lineNum})` : `Customer Authorized Line ${lineNum} — Order Needed`,
                };
              }
            }
            return p;
          });

          const updatedItem: RepairOrder = {
            ...ro,
            parts: updatedPartsList,
            concernStatuses: currentStatuses,
            quote: nextQuote
          };
          updatedRO = updatedItem;
          return updatedItem;
        }
        return ro;
      });
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (updatedRO) {
      syncRepairOrder(updatedRO);
      recordROChange(roId, `Line ${lineNum} marked ${status.toLowerCase()}`);

      if (status === 'DECLINED') {
        triggerNotification(
          updatedRO,
          `🛑 Line ${lineNum} Declined: RO #${(updatedRO as RepairOrder).id}`,
          `Customer declined Line ${lineNum}. Quoted parts marked declined — do not order.`,
          false,
          'PARTS_UPDATE',
          'PARTS_SPECIALIST'
        );
      } else if (status === 'APPROVED') {
        triggerNotification(
          updatedRO,
          `🚨 Line ${lineNum} Approved: RO #${(updatedRO as RepairOrder).id}`,
          `Customer authorized Line ${lineNum}. Please place parts orders now.`,
          true,
          'PARTS_UPDATE',
          'PARTS_SPECIALIST'
        );
      }
    }
    return true;
  };

  // Update customer complaint / symptom text on an existing line
  const updateRepairOrderConcernText = (roId: string, concernIndex: number, newText: string): boolean => {
    if (currentUser.role !== 'SERVICE_MANAGER' && currentUser.role !== 'SERVICE_ADVISOR') {
      console.warn('Editing complaints is only permitted by Service Manager and Service Advisor');
      return false;
    }
    const cleanText = newText.trim();
    if (!cleanText) return false;

    let updatedRO: RepairOrder | null = null;
    setRepairOrders(prev => {
      const updated = prev.map(ro => {
        if (ro.id === roId) {
          const currentConcerns = ro.concerns && ro.concerns.length > 0 
            ? [...ro.concerns] 
            : [ro.primaryConcern || 'Customer Concern'];
          
          if (concernIndex >= currentConcerns.length) {
            currentConcerns.push(cleanText);
          } else {
            currentConcerns[concernIndex] = cleanText;
          }

          const primaryConcern = currentConcerns[0] || cleanText;

          // Also update quote labor item description if it mirrors this line
          let updatedQuote = ro.quote;
          if (updatedQuote && updatedQuote.laborItems) {
            const lineNum = concernIndex + 1;
            const updatedLabor = updatedQuote.laborItems.map(item => {
              if ((item.roLineNumber || 1) === lineNum) {
                return {
                  ...item,
                  description: `Concern: ${cleanText}`,
                  concernText: cleanText
                };
              }
              return item;
            });
            updatedQuote = {
              ...updatedQuote,
              laborItems: updatedLabor,
              updatedAt: new Date().toISOString()
            };
          }

          const updatedItem: RepairOrder = {
            ...ro,
            primaryConcern,
            concerns: currentConcerns,
            quote: updatedQuote
          };
          updatedRO = updatedItem;
          return updatedItem;
        }
        return ro;
      });

      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (updatedRO) {
      syncRepairOrder(updatedRO);
      recordROChange(roId, `Updated Line ${concernIndex + 1} complaint: "${cleanText}"`);
    }
    return true;
  };

  // Delete a job / concern line from the repair order (Strictly restricted to the Service Manager - no one else)
  const deleteRepairOrderConcern = (roId: string, concernIndex: number): boolean => {
    const isServiceManager = currentUser.role === 'SERVICE_MANAGER' || activeRoleView === 'SERVICE_MANAGER';
    if (!isServiceManager) {
      console.warn('Permission Denied: Deleting jobs from repair orders is strictly restricted to the Service Manager.');
      return false;
    }

    let updatedRO: RepairOrder | null = null;
    let deletedLineTitle = '';
    setRepairOrders(prev => {
      const updated = prev.map(ro => {
        if (ro.id === roId) {
          const currentConcerns = ro.concerns && ro.concerns.length > 0 
            ? [...ro.concerns] 
            : [ro.primaryConcern || 'Customer Concern'];
          
          if (concernIndex < 0 || concernIndex >= currentConcerns.length) {
            return ro;
          }

          if (currentConcerns.length <= 1) {
            // Keep at least one concern on the repair order
            console.warn(`Cannot delete the only concern on RO #${roId}. At least one job must remain.`);
            return ro;
          }

          deletedLineTitle = currentConcerns[concernIndex];
          const targetLineNum = concernIndex + 1;

          const newConcerns = currentConcerns.filter((_, i) => i !== concernIndex);
          const newPayTypes = (ro.concernPayTypes || []).filter((_, i) => i !== concernIndex);
          const newTechIds = (ro.concernTechIds || []).filter((_, i) => i !== concernIndex);
          const newTechNames = (ro.concernTechNames || []).filter((_, i) => i !== concernIndex);
          const newCauses = (ro.concernCauses || []).filter((_, i) => i !== concernIndex);
          const newCorrections = (ro.concernCorrections || []).filter((_, i) => i !== concernIndex);
          const newSources = (ro.concernSources || []).filter((_, i) => i !== concernIndex);

          const newStatuses = (ro.concernStatuses || []).filter((_, i) => i !== concernIndex);

          // Clean up & shift quote labor and parts items
          let updatedQuote = ro.quote;
          if (ro.quote) {
            const filteredLabor = (ro.quote.laborItems || [])
              .filter(l => (l.roLineNumber || 1) !== targetLineNum)
              .map(l => {
                const lNum = l.roLineNumber || 1;
                return lNum > targetLineNum ? { ...l, roLineNumber: lNum - 1 } : l;
              });

            const filteredQuoteParts = (ro.quote.partsItems || [])
              .filter(p => (p.roLineNumber || 1) !== targetLineNum)
              .map(p => {
                const pNum = p.roLineNumber || 1;
                return pNum > targetLineNum ? { ...p, roLineNumber: pNum - 1 } : p;
              });

            const nextLineStatuses: Record<number, LineApprovalStatus> = {};
            if (ro.quote.lineStatuses) {
              Object.keys(ro.quote.lineStatuses).forEach(k => {
                const lNum = Number(k);
                if (lNum < targetLineNum) {
                  nextLineStatuses[lNum] = ro.quote!.lineStatuses![lNum];
                } else if (lNum > targetLineNum) {
                  nextLineStatuses[lNum - 1] = ro.quote!.lineStatuses![lNum];
                }
              });
            }

            const totalLaborHours = Number(filteredLabor.reduce((acc, l) => acc + (Number(l.laborHours) || 0), 0).toFixed(1));
            const totalLaborCost = Number(filteredLabor.reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0).toFixed(2));
            const totalPartsCost = Number(filteredQuoteParts.reduce((acc, p) => acc + (Number(p.subtotal) || 0), 0).toFixed(2));
            const isExempt = Boolean(ro.isTaxExempt || ro.quote.isTaxExempt);
            const taxRate = isExempt ? 0 : (ro.quote.taxRate !== undefined ? ro.quote.taxRate : 0.07);
            const rawShopSupplies = ro.quote.shopSuppliesFee !== undefined ? ro.quote.shopSuppliesFee : Math.min(35, Number((totalLaborCost * 0.05).toFixed(2)));
            const shopSupplies = Math.min(35, rawShopSupplies);
            const taxableAmount = totalLaborCost + totalPartsCost + shopSupplies;
            // Sales tax is never capped at $35; only shop supplies is capped at $35
            const taxAmount = isExempt ? 0 : Number((taxableAmount * taxRate).toFixed(2));
            const grandTotal = Number((totalLaborCost + totalPartsCost + shopSupplies + taxAmount).toFixed(2));

            updatedQuote = {
              ...ro.quote,
              laborItems: filteredLabor,
              partsItems: filteredQuoteParts,
              lineStatuses: nextLineStatuses,
              totalLaborHours,
              totalLaborCost,
              totalPartsCost,
              shopSuppliesFee: shopSupplies,
              taxAmount,
              grandTotal,
              updatedAt: new Date().toISOString(),
            };
          }

          // Clean up & shift ro.parts
          const updatedParts = (ro.parts || [])
            .filter(p => (p.roLineNumber || 1) !== targetLineNum)
            .map(p => {
              const pNum = p.roLineNumber || 1;
              return pNum > targetLineNum ? { ...p, roLineNumber: pNum - 1 } : p;
            });

          // Check if any recommendation matched deletedLineTitle
          let updatedRecommendations = ro.recommendations ? [...ro.recommendations] : [];
          const recIdx = updatedRecommendations.findIndex(r => r.serviceName.trim().toLowerCase() === deletedLineTitle.trim().toLowerCase());
          let linkedRecId: string | undefined;
          if (recIdx >= 0) {
            linkedRecId = updatedRecommendations[recIdx].id;
            updatedRecommendations.splice(recIdx, 1);
          }

          // Reset linked inspection point to PASSED if found
          let updatedInspection = ro.inspection;
          if (ro.inspection && ro.inspection.items) {
            const newItems = { ...ro.inspection.items };
            let changed = false;
            Object.keys(newItems).forEach(k => {
              const item = newItems[k];
              if (
                (linkedRecId && item.recommendationId === linkedRecId) ||
                (item.concern && item.concern.trim().toLowerCase() === deletedLineTitle.trim().toLowerCase()) ||
                (item.name && item.name.trim().toLowerCase() === deletedLineTitle.trim().toLowerCase())
              ) {
                newItems[k] = {
                  ...item,
                  status: 'PASSED',
                  recommendationId: undefined,
                  notes: '',
                  concern: undefined,
                };
                changed = true;
              }
            });
            if (changed) {
              updatedInspection = { ...ro.inspection, items: newItems };
            }
          }

          const primaryConcern = newConcerns[0] || 'Customer Concern';

          const updatedItem: RepairOrder = {
            ...ro,
            primaryConcern,
            concerns: newConcerns,
            concernPayTypes: newPayTypes,
            concernTechIds: newTechIds,
            concernTechNames: newTechNames,
            concernCauses: newCauses,
            concernCorrections: newCorrections,
            concernStatuses: newStatuses,
            concernSources: newSources,
            parts: updatedParts,
            quote: updatedQuote,
            recommendations: updatedRecommendations,
            inspection: updatedInspection,
            history: [
              ...ro.history,
              {
                id: `hist_${Date.now()}`,
                status: ro.status,
                updatedBy: currentUser.id,
                updatedByName: currentUser.name,
                userRole: currentUser.role,
                timestamp: new Date().toISOString(),
                notes: `${currentUser.name} (${currentUser.role.replace(/_/g, ' ')}) deleted Line ${targetLineNum} job: "${deletedLineTitle}"`,
              },
            ],
          };
          updatedRO = updatedItem;
          return updatedItem;
        }
        return ro;
      });

      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (updatedRO) {
      syncRepairOrder(updatedRO);
      recordROChange(roId, `Removed Line ${concernIndex + 1} job: "${deletedLineTitle}"`);
    }
    return true;
  };

  // Technician Request Additional Services (MPI Findings: Air filter, cabin air filter, tires, scheduled maint, etc.)
  const addRecommendedService = (roId: string, item: {
    serviceName: string;
    category?: RecommendedService['category'];
    urgency: 'SAFETY' | 'RECOMMENDED';
    notes?: string;
    cause?: string;
    correction?: string;
    laborHours?: number;
    payType?: ConcernPayType;
    inspectionItemId?: string;
  }): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const trimmedName = item.serviceName.trim();
    if (!trimmedName) return false;

    let syncedRO: RepairOrder | null = null;
    let createdRec: RecommendedService | null = null;

    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO) return prev;

      const newRec: RecommendedService = {
        id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        roId,
        serviceName: trimmedName,
        category: item.category || 'OTHER',
        urgency: item.urgency,
        notes: item.notes?.trim() || undefined,
        cause: item.cause?.trim() || undefined,
        correction: item.correction?.trim() || undefined,
        laborHours: item.laborHours !== undefined ? Number(item.laborHours) : undefined,
        payType: item.payType || 'CUSTOMER_PAY',
        techId: currentUser.id,
        techName: currentUser.name,
        inspectionItemId: item.inspectionItemId,
        status: 'PENDING',
        requestedByTechId: currentUser.id,
        requestedByTechName: currentUser.name,
        requestedAt: new Date().toISOString(),
      };

      const existingRecs = targetRO.recommendations || [];
      const updatedRecs = [...existingRecs, newRec];

      const updatedRO: RepairOrder = {
        ...targetRO,
        recommendations: updatedRecs,
      };

      createdRec = newRec;
      syncedRO = updatedRO;

      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (syncedRO && createdRec) {
      syncRepairOrder(syncedRO);
      triggerNotification(
        syncedRO,
        `Tech Rec: ${(createdRec as RecommendedService).serviceName}`,
        `Tech ${currentUser.name} requested "${(createdRec as RecommendedService).serviceName}" (${(createdRec as RecommendedService).urgency === 'SAFETY' ? 'Immediate Concern' : 'Recommended Maintenance'}). Advisor authorization needed.`,
        (createdRec as RecommendedService).urgency === 'SAFETY',
        'RECOMMENDED_SERVICE'
      );
      return true;
    }

    return false;
  };

  // Update existing recommended service (labor hours, cause, correction, pay type, notes, etc.)
  const updateRecommendedService = (
    roId: string, 
    recId: string, 
    updates: Partial<RecommendedService>
  ): boolean => {
    let syncedRO: RepairOrder | null = null;

    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO || !targetRO.recommendations) return prev;

      const targetRec = targetRO.recommendations.find(r => r.id === recId);
      const recNameLower = (targetRec?.serviceName || '').trim().toLowerCase();

      const updatedRecs = targetRO.recommendations.map(rec => {
        if (rec.id !== recId) return rec;
        return {
          ...rec,
          ...updates,
        };
      });

      // Synchronize into concerns if present
      let updatedConcerns = targetRO.concerns ? [...targetRO.concerns] : undefined;
      let updatedPayTypes = targetRO.concernPayTypes ? [...targetRO.concernPayTypes] : undefined;
      let updatedCauses = targetRO.concernCauses ? [...targetRO.concernCauses] : undefined;
      let updatedCorrections = targetRO.concernCorrections ? [...targetRO.concernCorrections] : undefined;
      let updatedStatuses = targetRO.concernStatuses ? [...targetRO.concernStatuses] : undefined;
      let updatedQuote = targetRO.quote;

      const baseConcernsCount = (updatedConcerns && updatedConcerns.length > 0) 
        ? updatedConcerns.length 
        : (targetRO.primaryConcern ? 1 : 0);
      const recIndex = updatedRecs.findIndex(r => r.id === recId);
      const globalLineNum = recIndex >= 0 ? baseConcernsCount + recIndex + 1 : 1;

      if (recNameLower && updatedConcerns && updatedConcerns.length > 0) {
        const cIdx = updatedConcerns.findIndex(c => c.trim().toLowerCase() === recNameLower);
        if (cIdx >= 0) {
          if (updates.status && updatedStatuses) {
            updatedStatuses[cIdx] = updates.status === 'APPROVED' ? 'APPROVED' : updates.status === 'DECLINED' ? 'DECLINED' : 'PENDING';
          }
          if (updates.cause !== undefined && updatedCauses) {
            updatedCauses[cIdx] = updates.cause;
          }
          if (updates.correction !== undefined && updatedCorrections) {
            updatedCorrections[cIdx] = updates.correction;
          }
          if (updates.payType && updatedPayTypes) {
            updatedPayTypes[cIdx] = updates.payType;
          }
        }
      }

      if (updatedQuote) {
        const updatedLineStatuses = { ...(updatedQuote.lineStatuses || {}) };
        if (updates.status) {
          updatedLineStatuses[globalLineNum] = updates.status === 'APPROVED' ? 'APPROVED' : updates.status === 'DECLINED' ? 'DECLINED' : 'PENDING';
        }

        let updatedLabor = updatedQuote.laborItems ? [...updatedQuote.laborItems] : [];
        const lIdx = updatedLabor.findIndex(l => 
          l.id === `labor_rec_${recId}` || 
          l.roLineNumber === globalLineNum || 
          (l.concernText && l.concernText.trim().toLowerCase() === recNameLower)
        );

        const targetRecObj = updatedRecs.find(r => r.id === recId);
        const hourlyRate = (lIdx >= 0 && updatedLabor[lIdx].hourlyRate) || 165.00;
        const currentHours = updates.laborHours !== undefined ? Number(updates.laborHours) : (targetRecObj?.laborHours || (lIdx >= 0 ? updatedLabor[lIdx].laborHours : 0));
        const subtotal = Number(((Number(currentHours) || 0) * hourlyRate).toFixed(2));
        const corrText = updates.correction !== undefined ? updates.correction : (targetRecObj?.correction || (lIdx >= 0 ? updatedLabor[lIdx].correctionText : ''));
        const causeNotes = updates.cause !== undefined ? `Cause: ${updates.cause}` : (targetRecObj?.cause ? `Cause: ${targetRecObj.cause}` : '');

        if (lIdx >= 0) {
          updatedLabor[lIdx] = {
            ...updatedLabor[lIdx],
            roLineNumber: globalLineNum,
            description: corrText || updatedLabor[lIdx].description || targetRecObj?.serviceName || 'Inspection Finding',
            correctionText: corrText,
            techNotes: causeNotes || updatedLabor[lIdx].techNotes,
            laborHours: Number(currentHours) || 0,
            hourlyRate,
            subtotal,
            payType: updates.payType || updatedLabor[lIdx].payType || targetRecObj?.payType || 'CUSTOMER_PAY',
          };
        } else if (targetRecObj) {
          updatedLabor.push({
            id: `labor_rec_${recId}`,
            description: corrText || targetRecObj.serviceName,
            laborHours: Number(currentHours) || 0,
            hourlyRate,
            subtotal,
            payType: updates.payType || targetRecObj.payType || 'CUSTOMER_PAY',
            roLineNumber: globalLineNum,
            concernText: targetRecObj.serviceName,
            correctionText: corrText,
            techNotes: causeNotes || undefined,
            addedByAdvisor: false,
          });
        }

        const totalLaborHours = Number(updatedLabor.reduce((acc, l) => acc + (Number(l.laborHours) || 0), 0).toFixed(1));
        const totalLaborCost = Number(updatedLabor.reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0).toFixed(2));
        const totalPartsCost = Number(updatedQuote.totalPartsCost || 0);
        const isExempt = updatedQuote.isTaxExempt || false;
        const taxRate = isExempt ? 0 : (updatedQuote.taxRate !== undefined ? updatedQuote.taxRate : 0.07);
        const shopSupplies = updatedQuote.shopSuppliesFee || 0;
        const taxableAmount = totalLaborCost + totalPartsCost + shopSupplies;
        const taxAmount = isExempt ? 0 : Number((taxableAmount * taxRate).toFixed(2));
        const grandTotal = Number((totalLaborCost + totalPartsCost + shopSupplies + taxAmount).toFixed(2));

        updatedQuote = {
          ...updatedQuote,
          lineStatuses: updatedLineStatuses,
          laborItems: updatedLabor,
          totalLaborHours,
          totalLaborCost,
          taxAmount,
          grandTotal,
          updatedAt: new Date().toISOString(),
        };
      }

      const updatedRO: RepairOrder = {
        ...targetRO,
        concerns: updatedConcerns,
        concernPayTypes: updatedPayTypes,
        concernCauses: updatedCauses,
        concernCorrections: updatedCorrections,
        concernStatuses: updatedStatuses,
        recommendations: updatedRecs,
        quote: updatedQuote,
      };

      syncedRO = updatedRO;

      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (syncedRO) {
      syncRepairOrder(syncedRO);
      return true;
    }
    return false;
  };

  // Delete a recommended service from RO (Strictly restricted to the Service Manager - no one else)
  const deleteRecommendedService = (roId: string, recId: string): boolean => {
    const isServiceManager = currentUser.role === 'SERVICE_MANAGER' || activeRoleView === 'SERVICE_MANAGER';
    if (!isServiceManager) {
      console.warn('Permission Denied: Deleting recommended services / jobs is strictly restricted to the Service Manager.');
      return false;
    }

    let syncedRO: RepairOrder | null = null;

    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO || !targetRO.recommendations) return prev;

      const recToDelete = targetRO.recommendations.find(rec => rec.id === recId);
      const updatedRecs = targetRO.recommendations.filter(rec => rec.id !== recId);
      const recNameLower = (recToDelete?.serviceName || '').trim().toLowerCase();

      // 1. Clean up inspection checklist items (reset status to PASSED / OK)
      let updatedInspection = targetRO.inspection;
      if (targetRO.inspection && targetRO.inspection.items) {
        const newItems = { ...targetRO.inspection.items };
        let changed = false;
        Object.keys(newItems).forEach(k => {
          const item = newItems[k];
          const itemNameLower = (item.name || '').trim().toLowerCase();
          if (
            item.recommendationId === recId || 
            (recToDelete?.inspectionItemId && k === recToDelete.inspectionItemId) ||
            (recNameLower && itemNameLower === recNameLower)
          ) {
            newItems[k] = {
              ...item,
              status: 'PASSED',
              recommendationId: undefined,
              notes: '',
            };
            changed = true;
          }
        });
        if (changed) {
          updatedInspection = {
            ...targetRO.inspection,
            items: newItems,
          };
        }
      }

      // 2. Clean up from targetRO.concerns if present
      let updatedConcerns = targetRO.concerns ? [...targetRO.concerns] : (targetRO.primaryConcern ? [targetRO.primaryConcern] : []);
      let updatedPayTypes = targetRO.concernPayTypes ? [...targetRO.concernPayTypes] : undefined;
      let updatedTechIds = targetRO.concernTechIds ? [...targetRO.concernTechIds] : undefined;
      let updatedTechNames = targetRO.concernTechNames ? [...targetRO.concernTechNames] : undefined;
      let updatedCauses = targetRO.concernCauses ? [...targetRO.concernCauses] : undefined;
      let updatedCorrections = targetRO.concernCorrections ? [...targetRO.concernCorrections] : undefined;
      let updatedStatuses = targetRO.concernStatuses ? [...targetRO.concernStatuses] : undefined;

      if (recNameLower && updatedConcerns.length > 0) {
        const cIdx = updatedConcerns.findIndex(c => c.trim().toLowerCase() === recNameLower);
        if (cIdx >= 0 && updatedConcerns.length > 1) {
          updatedConcerns.splice(cIdx, 1);
          if (updatedPayTypes) updatedPayTypes.splice(cIdx, 1);
          if (updatedTechIds) updatedTechIds.splice(cIdx, 1);
          if (updatedTechNames) updatedTechNames.splice(cIdx, 1);
          if (updatedCauses) updatedCauses.splice(cIdx, 1);
          if (updatedCorrections) updatedCorrections.splice(cIdx, 1);
          if (updatedStatuses) updatedStatuses.splice(cIdx, 1);
        } else if (cIdx === 0 && updatedConcerns.length === 1 && targetRO.primaryConcern && targetRO.primaryConcern.trim().toLowerCase() === recNameLower) {
          updatedConcerns = ['General Inspection'];
        }
      }

      // 3. Clean up from quote labor items
      let updatedQuote = targetRO.quote;
      if (targetRO.quote?.laborItems && targetRO.quote.laborItems.length > 0) {
        const filteredLabor = targetRO.quote.laborItems.filter(l => {
          if (l.id === `labor_rec_${recId}`) return false;
          if (recNameLower && l.concernText && l.concernText.trim().toLowerCase() === recNameLower) return false;
          return true;
        });

        if (filteredLabor.length !== targetRO.quote.laborItems.length) {
          const totalLaborHours = Number(filteredLabor.reduce((acc, l) => acc + (Number(l.laborHours) || 0), 0).toFixed(1));
          const totalLaborCost = Number(filteredLabor.reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0).toFixed(2));
          const totalPartsCost = Number(targetRO.quote.totalPartsCost || 0);
          const isExempt = targetRO.quote.isTaxExempt || false;
          const taxRate = isExempt ? 0 : (targetRO.quote.taxRate !== undefined ? targetRO.quote.taxRate : 0.07);
          const shopSupplies = targetRO.quote.shopSuppliesFee || 0;
          const taxableAmount = totalLaborCost + totalPartsCost + shopSupplies;
          const taxAmount = isExempt ? 0 : Number((taxableAmount * taxRate).toFixed(2));
          const grandTotal = Number((totalLaborCost + totalPartsCost + shopSupplies + taxAmount).toFixed(2));

          updatedQuote = {
            ...targetRO.quote,
            laborItems: filteredLabor,
            totalLaborHours,
            totalLaborCost,
            taxAmount,
            grandTotal,
            updatedAt: new Date().toISOString(),
          };
        }
      }

      const updatedRO: RepairOrder = {
        ...targetRO,
        concerns: updatedConcerns,
        concernPayTypes: updatedPayTypes,
        concernTechIds: updatedTechIds,
        concernTechNames: updatedTechNames,
        concernCauses: updatedCauses,
        concernCorrections: updatedCorrections,
        concernStatuses: updatedStatuses,
        inspection: updatedInspection,
        recommendations: updatedRecs,
        quote: updatedQuote,
      };

      syncedRO = updatedRO;

      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (syncedRO) {
      syncRepairOrder(syncedRO);
      recordROChange(roId, 'Inspection recommendation line removed');
      return true;
    }
    return false;
  };

  // Service Advisor & Manager: Review & Update Tech Recommended Service (Approve or Decline)
  const updateRecommendedServiceStatus = (
    roId: string, 
    recId: string, 
    status: 'APPROVED' | 'DECLINED', 
    declinedReason?: string
  ): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO || !targetRO.recommendations) return false;

    const now = new Date().toISOString();
    const targetRec = targetRO.recommendations.find(rec => rec.id === recId);
    if (!targetRec) return false;

    const updatedRecs = targetRO.recommendations.map(rec => {
      if (rec.id !== recId) return rec;
      return {
        ...rec,
        status,
        reviewedByAdvisorId: currentUser.id,
        reviewedByAdvisorName: currentUser.name,
        reviewedAt: now,
        declinedReason: status === 'DECLINED' ? (declinedReason || 'Declined by customer') : undefined,
      };
    });

    const updatedRO: RepairOrder = {
      ...targetRO,
      recommendations: updatedRecs,
    };

    setRepairOrders(prev => {
      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);

    triggerNotification(
      updatedRO,
      status === 'APPROVED' ? `Service Approved: ${targetRec.serviceName}` : `Service Declined: ${targetRec.serviceName}`,
      status === 'APPROVED' 
        ? `Customer authorized "${targetRec.serviceName}". Work added to repair scope.`
        : `Customer declined "${targetRec.serviceName}".`,
      false,
      'RECOMMENDED_SERVICE'
    );

    return true;
  };

  // 21-Point Multi-Point Inspection (MPI) Actions
  const updateInspectionChecklist = useCallback((items: InspectionChecklistItem[]) => {
    setInspectionChecklist(items);
    try {
      localStorage.setItem(STORAGE_KEY_INSPECTION_CHECKLIST, JSON.stringify(items));
    } catch {
      // ignore
    }
    syncShopSettings({ inspectionChecklist: items });
  }, []);

  const resetInspectionChecklistToDefaults = useCallback(() => {
    setInspectionChecklist(DEFAULT_INSPECTION_CHECKLIST);
    try {
      localStorage.setItem(STORAGE_KEY_INSPECTION_CHECKLIST, JSON.stringify(DEFAULT_INSPECTION_CHECKLIST));
    } catch {
      // ignore
    }
    syncShopSettings({ inspectionChecklist: DEFAULT_INSPECTION_CHECKLIST });
  }, []);

  const setInspectionItemResult = useCallback((
    roId: string, 
    itemId: string, 
    itemResult: Partial<InspectionResultItem>
  ) => {
    let syncedRO: RepairOrder | null = null;

    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO) return prev;

      const currentSheet: InspectionSheet = targetRO.inspection || {
        id: `insp_${roId}_${Date.now()}`,
        roId,
        items: {},
      };

      const checklistItem = inspectionChecklist.find(i => i.id === itemId);
      const existingItem = currentSheet.items[itemId] || {
        itemId,
        name: checklistItem?.name || itemId,
        category: checklistItem?.category || 'UNDER_HOOD',
        status: 'PASSED',
      };

      const updatedItem: InspectionResultItem = {
        ...existingItem,
        ...itemResult,
      };

      const updatedSheet: InspectionSheet = {
        ...currentSheet,
        items: {
          ...currentSheet.items,
          [itemId]: updatedItem,
        },
        completedByTechId: currentUser.id,
        completedByTechName: currentUser.name,
        completedAt: new Date().toISOString(),
      };

      // Collect all possible name aliases for this inspection item to prevent duplicate lines
      const possibleNames = new Set<string>();
      if (checklistItem?.name) possibleNames.add(checklistItem.name.toLowerCase().trim());
      if (checklistItem?.defaultRecommendationName) possibleNames.add(checklistItem.defaultRecommendationName.toLowerCase().trim());
      if (updatedItem.name) possibleNames.add(updatedItem.name.toLowerCase().trim());
      if (existingItem.name) possibleNames.add(existingItem.name.toLowerCase().trim());

      let updatedRecommendations = targetRO.recommendations ? [...targetRO.recommendations] : [];
      let updatedConcerns = targetRO.concerns ? [...targetRO.concerns] : (targetRO.primaryConcern ? [targetRO.primaryConcern] : []);
      let updatedPayTypes = targetRO.concernPayTypes ? [...targetRO.concernPayTypes] : undefined;
      let updatedTechIds = targetRO.concernTechIds ? [...targetRO.concernTechIds] : undefined;
      let updatedTechNames = targetRO.concernTechNames ? [...targetRO.concernTechNames] : undefined;
      let updatedCauses = targetRO.concernCauses ? [...targetRO.concernCauses] : undefined;
      let updatedCorrections = targetRO.concernCorrections ? [...targetRO.concernCorrections] : undefined;
      let updatedStatuses = targetRO.concernStatuses ? [...targetRO.concernStatuses] : undefined;
      let updatedSources = targetRO.concernSources ? [...targetRO.concernSources] : updatedConcerns.map(() => 'CUSTOMER' as const);
      let updatedQuote = targetRO.quote;

      // Include any previously linked recommendation names
      updatedRecommendations.forEach(r => {
        if (r.inspectionItemId === itemId || (updatedItem.recommendationId && r.id === updatedItem.recommendationId)) {
          if (r.serviceName) possibleNames.add(r.serviceName.toLowerCase().trim());
        }
      });

      if (updatedItem.status === 'PASSED' || updatedItem.status === 'NOT_APPLICABLE' || updatedItem.status === 'FUTURE_ATTENTION') {
        const recsToRemove = updatedRecommendations.filter(r => {
          if (r.inspectionItemId && r.inspectionItemId === itemId) return true;
          if (updatedItem.recommendationId && r.id === updatedItem.recommendationId) return true;
          if (r.serviceName && possibleNames.has(r.serviceName.toLowerCase().trim())) return true;
          return false;
        });

        const removedRecIds = new Set(recsToRemove.map(r => r.id));
        const removedRecNames = new Set(recsToRemove.map(r => r.serviceName.toLowerCase().trim()));
        possibleNames.forEach(n => removedRecNames.add(n));

        updatedRecommendations = updatedRecommendations.filter(r => !removedRecIds.has(r.id) && !possibleNames.has(r.serviceName.toLowerCase().trim()));
        updatedItem.recommendationId = undefined;

        // Clean up from quote labor items if linked to this recommendation
        if (targetRO.quote?.laborItems && targetRO.quote.laborItems.length > 0 && (removedRecIds.size > 0 || removedRecNames.size > 0)) {
          const filteredLabor = targetRO.quote.laborItems.filter(l => {
            if (removedRecIds.has(l.id.replace('labor_rec_', ''))) return false;
            if (l.concernText && removedRecNames.has(l.concernText.toLowerCase().trim())) return false;
            if (l.description && removedRecNames.has(l.description.toLowerCase().trim())) return false;
            return true;
          });

          if (filteredLabor.length !== targetRO.quote.laborItems.length) {
            const totalLaborHours = Number(filteredLabor.reduce((acc, l) => acc + (Number(l.laborHours) || 0), 0).toFixed(1));
            const totalLaborCost = Number(filteredLabor.reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0).toFixed(2));
            const totalPartsCost = Number(targetRO.quote.totalPartsCost || 0);
            const isExempt = Boolean(targetRO.isTaxExempt || targetRO.quote.isTaxExempt);
            const taxRate = isExempt ? 0 : (targetRO.quote.taxRate !== undefined ? targetRO.quote.taxRate : 0.07);
            const shopSupplies = Math.min(35.00, Number(targetRO.quote.shopSuppliesFee) || 0);
            const taxableAmount = totalLaborCost + totalPartsCost + shopSupplies;
            // Sales tax is never capped at $35; only shop supplies is capped at $35
            const taxAmount = isExempt ? 0 : Number((taxableAmount * taxRate).toFixed(2));
            const grandTotal = Number((totalLaborCost + totalPartsCost + shopSupplies + taxAmount).toFixed(2));

            updatedQuote = {
              ...targetRO.quote,
              laborItems: filteredLabor,
              totalLaborHours,
              totalLaborCost,
              taxAmount,
              grandTotal,
              updatedAt: new Date().toISOString(),
            };
          }
        }
      } else if (
        updatedItem.status === 'IMMEDIATE_ATTENTION'
      ) {
        const urgency = 'SAFETY';
        // Use the technician-provided concern or note, fallback to the checklist item name
        const recName = (updatedItem.concern || updatedItem.notes || '').trim() || updatedItem.name;
        possibleNames.add(recName.toLowerCase().trim());
        if (checklistItem?.name) possibleNames.add(checklistItem.name.toLowerCase().trim());

        const defaultHours = updatedItem.category === 'TIRES_WHEELS' ? 1.0 : updatedItem.category === 'BRAKES_SUSPENSION' ? 2.0 : 0.5;

        const recNotes = [
          updatedItem.concern ? `Finding: ${updatedItem.concern}` : '',
          updatedItem.cause ? `Cause: ${updatedItem.cause}` : '',
          updatedItem.correction ? `Correction: ${updatedItem.correction}` : '',
          updatedItem.notes && updatedItem.notes !== updatedItem.concern ? `Notes: ${updatedItem.notes}` : '',
          updatedItem.measurementValue ? `Measurement: ${updatedItem.measurementValue}` : '',
        ].filter(Boolean).join(' | ');

        let activeRecId = '';

        // Find single existing recommendation to update in place
        const existingRecIdx = updatedRecommendations.findIndex(r => 
          (r.inspectionItemId && r.inspectionItemId === itemId) || 
          (updatedItem.recommendationId && r.id === updatedItem.recommendationId) ||
          (r.serviceName && possibleNames.has(r.serviceName.toLowerCase().trim()))
        );

        if (existingRecIdx >= 0) {
          activeRecId = updatedRecommendations[existingRecIdx].id;
          const existingLaborHours = updatedRecommendations[existingRecIdx].laborHours;
          updatedRecommendations[existingRecIdx] = {
            ...updatedRecommendations[existingRecIdx],
            serviceName: recName,
            urgency,
            notes: recNotes || updatedRecommendations[existingRecIdx].notes,
            cause: updatedItem.cause || updatedRecommendations[existingRecIdx].cause || '',
            correction: updatedItem.correction || updatedRecommendations[existingRecIdx].correction || '',
            laborHours: existingLaborHours !== undefined ? existingLaborHours : 0,
            inspectionItemId: itemId,
          };
          updatedItem.recommendationId = activeRecId;
        } else {
          const newRecId = `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          activeRecId = newRecId;
          updatedRecommendations.push({
            id: newRecId,
            roId,
            serviceName: recName,
            category: updatedItem.category === 'TIRES_WHEELS' ? 'TIRES' : updatedItem.category === 'BRAKES_SUSPENSION' ? 'BRAKES' : 'OTHER',
            urgency,
            notes: recNotes || undefined,
            cause: updatedItem.cause || '',
            correction: updatedItem.correction || '',
            laborHours: 0,
            payType: 'CUSTOMER_PAY',
            inspectionItemId: itemId,
            status: 'PENDING',
            requestedByTechId: currentUser.id,
            requestedByTechName: currentUser.name,
            requestedAt: new Date().toISOString(),
          });
          updatedItem.recommendationId = newRecId;
        }
      }

      // Synchronize updatedConcerns with 21-point inspection finding
      if (updatedItem.status === 'IMMEDIATE_ATTENTION') {
        const recName = (updatedItem.concern || updatedItem.notes || '').trim() || updatedItem.name;
        const existingConcernIdx = updatedConcerns.findIndex(c => possibleNames.has(c.trim().toLowerCase()));

        if (existingConcernIdx >= 0) {
          updatedConcerns[existingConcernIdx] = recName;
          if (updatedSources) updatedSources[existingConcernIdx] = 'INSPECTION';
          if (updatedCorrections) updatedCorrections[existingConcernIdx] = updatedItem.correction || updatedCorrections[existingConcernIdx] || `Perform ${recName}`;
          if (updatedCauses) updatedCauses[existingConcernIdx] = updatedItem.cause || updatedCauses[existingConcernIdx] || '';
          if (updatedTechNames && currentUser?.name) updatedTechNames[existingConcernIdx] = currentUser.name;
          if (updatedTechIds && currentUser?.id) updatedTechIds[existingConcernIdx] = currentUser.id;
        } else {
          updatedConcerns.push(recName);
          if (updatedSources) updatedSources.push('INSPECTION');
          if (updatedPayTypes) updatedPayTypes.push('CUSTOMER_PAY');
          if (updatedTechIds) updatedTechIds.push(currentUser.id);
          if (updatedTechNames) updatedTechNames.push(currentUser.name);
          if (updatedCauses) updatedCauses.push(updatedItem.cause || '');
          if (updatedCorrections) updatedCorrections.push(updatedItem.correction || `Perform ${recName}`);
          if (updatedStatuses) updatedStatuses.push('PENDING');
        }
      } else if (updatedConcerns.length > 0 && possibleNames.size > 0) {
        // If status changed away from IMMEDIATE_ATTENTION (e.g. to PASSED / N/A), remove from concerns if it was generated from this inspection item
        const keepIndices: number[] = [];
        const cleanConcerns: string[] = [];
        updatedConcerns.forEach((c, i) => {
          const cLower = c.trim().toLowerCase();
          if (!possibleNames.has(cLower)) {
            cleanConcerns.push(c);
            keepIndices.push(i);
          }
        });

        if (cleanConcerns.length > 0 && cleanConcerns.length < updatedConcerns.length) {
          updatedConcerns = cleanConcerns;
          if (updatedPayTypes) updatedPayTypes = keepIndices.map(i => updatedPayTypes![i]);
          if (updatedTechIds) updatedTechIds = keepIndices.map(i => updatedTechIds![i]);
          if (updatedTechNames) updatedTechNames = keepIndices.map(i => updatedTechNames![i]);
          if (updatedCauses) updatedCauses = keepIndices.map(i => updatedCauses![i]);
          if (updatedCorrections) updatedCorrections = keepIndices.map(i => updatedCorrections![i]);
          if (updatedStatuses) updatedStatuses = keepIndices.map(i => updatedStatuses![i]);
          if (updatedSources) updatedSources = keepIndices.map(i => updatedSources![i]);
        }
      }

      const updatedRO: RepairOrder = {
        ...targetRO,
        concerns: updatedConcerns,
        concernPayTypes: updatedPayTypes,
        concernTechIds: updatedTechIds,
        concernTechNames: updatedTechNames,
        concernCauses: updatedCauses,
        concernCorrections: updatedCorrections,
        concernStatuses: updatedStatuses,
        concernSources: updatedSources,
        inspection: updatedSheet,
        recommendations: updatedRecommendations,
        quote: updatedQuote,
      };

      syncedRO = updatedRO;

      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (syncedRO) {
      syncRepairOrder(syncedRO);
      recordROChange(roId, 'Inspection checklist updated');
    }
  }, [inspectionChecklist, currentUser, recordROChange]);

  const passAllInspectionItems = useCallback((roId: string) => {
    let syncedRO: RepairOrder | null = null;

    setRepairOrders(prev => {
      const targetRO = prev.find(r => r.id === roId);
      if (!targetRO) return prev;

      const currentSheet: InspectionSheet = targetRO.inspection || {
        id: `insp_${roId}_${Date.now()}`,
        roId,
        items: {},
      };

      const newItems: Record<string, InspectionResultItem> = { ...currentSheet.items };
      inspectionChecklist.filter(i => i.isEnabled !== false).forEach(item => {
        if (!newItems[item.id] || (newItems[item.id].status !== 'IMMEDIATE_ATTENTION' && newItems[item.id].status !== 'FUTURE_ATTENTION')) {
          newItems[item.id] = {
            itemId: item.id,
            name: item.name,
            category: item.category,
            status: 'PASSED',
            measurementValue: newItems[item.id]?.measurementValue,
            notes: newItems[item.id]?.notes,
          };
        }
      });

      const updatedSheet: InspectionSheet = {
        ...currentSheet,
        items: newItems,
        completedByTechId: currentUser.id,
        completedByTechName: currentUser.name,
        completedAt: new Date().toISOString(),
      };

      const updatedRO: RepairOrder = {
        ...targetRO,
        inspection: updatedSheet,
      };

      syncedRO = updatedRO;

      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (syncedRO) {
      syncRepairOrder(syncedRO);
      recordROChange(roId, 'Inspection checklist checked');
    }
  }, [inspectionChecklist, currentUser, recordROChange]);

  const resetROInspection = useCallback((roId: string) => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return;

    const updatedRO: RepairOrder = {
      ...targetRO,
      inspection: undefined,
    };

    setRepairOrders(prev => {
      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
  }, [repairOrders]);

  // Service Manager Staff Attendance & Calendar Actions (Manager Only)
  const addStaffLeaveEntry = useCallback((entryData: Omit<StaffLeaveEntry, 'id' | 'createdAt' | 'createdByManagerId' | 'createdByManagerName'>): boolean => {
    if (currentUser.role !== 'SERVICE_MANAGER') {
      console.warn('[StaffCalendar] Only Service Manager can add leave records');
      return false;
    }
    const newEntry: StaffLeaveEntry = {
      ...entryData,
      id: `leave_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      createdAt: new Date().toISOString(),
      createdByManagerId: currentUser.id,
      createdByManagerName: currentUser.name,
    };
    setStaffLeaveEntries(prev => {
      const updated = [newEntry, ...prev];
      try {
        localStorage.setItem(STORAGE_KEY_STAFF_LEAVE, JSON.stringify(updated));
      } catch {
        // ignore
      }
      syncShopSettings({ staffLeaveEntries: updated });
      return updated;
    });
    return true;
  }, [currentUser]);

  const updateStaffLeaveEntry = useCallback((id: string, updates: Partial<StaffLeaveEntry>): boolean => {
    if (currentUser.role !== 'SERVICE_MANAGER') return false;
    setStaffLeaveEntries(prev => {
      const updated = prev.map(e => e.id === id ? { ...e, ...updates } : e);
      try {
        localStorage.setItem(STORAGE_KEY_STAFF_LEAVE, JSON.stringify(updated));
      } catch {
        // ignore
      }
      syncShopSettings({ staffLeaveEntries: updated });
      return updated;
    });
    return true;
  }, [currentUser]);

  const deleteStaffLeaveEntry = useCallback((id: string): boolean => {
    if (currentUser.role !== 'SERVICE_MANAGER') return false;
    setStaffLeaveEntries(prev => {
      const updated = prev.filter(e => e.id !== id);
      try {
        localStorage.setItem(STORAGE_KEY_STAFF_LEAVE, JSON.stringify(updated));
      } catch {
        // ignore
      }
      syncShopSettings({ staffLeaveEntries: updated });
      return updated;
    });
    return true;
  }, [currentUser]);

  // Service Appointment Actions (Advisors & Service Manager)
  const addAppointment = useCallback((data: Omit<ServiceAppointment, 'id' | 'createdAt' | 'updatedAt'>): ServiceAppointment => {
    const newAppt: ServiceAppointment = {
      ...data,
      id: `appt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setAppointments(prev => {
      const updated = [newAppt, ...prev];
      try {
        localStorage.setItem(STORAGE_KEY_APPOINTMENTS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ appointments: updated });
      return updated;
    });
    return newAppt;
  }, []);

  const updateAppointment = useCallback((id: string, updates: Partial<ServiceAppointment>): boolean => {
    setAppointments(prev => {
      const updated = prev.map(a => a.id === id ? { ...a, ...updates, updatedAt: new Date().toISOString() } : a);
      try {
        localStorage.setItem(STORAGE_KEY_APPOINTMENTS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ appointments: updated });
      return updated;
    });
    return true;
  }, []);

  const deleteAppointment = useCallback((id: string): boolean => {
    setAppointments(prev => {
      const updated = prev.filter(a => a.id !== id);
      try {
        localStorage.setItem(STORAGE_KEY_APPOINTMENTS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ appointments: updated });
      return updated;
    });
    return true;
  }, []);

  const clearAllAppointments = useCallback(() => {
    setAppointments([]);
    try {
      localStorage.setItem(STORAGE_KEY_APPOINTMENTS, JSON.stringify([]));
    } catch {}
    syncShopSettings({ appointments: [] });
  }, []);

  const checkInAppointment = useCallback((id: string): boolean => {
    return updateAppointment(id, { status: 'ARRIVED' });
  }, [updateAppointment]);

  const convertAppointmentToRO = useCallback((id: string): string | null => {
    const appt = appointments.find(a => a.id === id);
    if (!appt) return null;

    // If already converted, open existing RO
    if (appt.createdRoId) {
      const existing = repairOrders.find(r => r.id === appt.createdRoId);
      if (existing) {
        setSelectedRO(existing);
        return existing.id;
      }
    }

    const effectiveAdvisorId = appt.advisorId || currentUser.id;
    const effectiveAdvisorName = appt.advisorName || currentUser.name;

    const newRoId = createRepairOrder({
      customerName: appt.customerName,
      customerPhone: appt.customerPhone,
      vehicle: {
        year: Number(appt.vehicleYear) || 2022,
        make: appt.vehicleMake,
        model: appt.vehicleModel,
        vin: appt.vehicleVin || '',
        mileage: appt.vehicleMileage ? Number(appt.vehicleMileage) : undefined,
        licensePlate: appt.licensePlate,
      },
      advisorId: effectiveAdvisorId,
      advisorName: effectiveAdvisorName,
      primaryConcern: appt.serviceConcerns[0] || 'Scheduled Service Appointment',
      concerns: appt.serviceConcerns && appt.serviceConcerns.length > 0 ? appt.serviceConcerns : ['Scheduled Service Appointment'],
      isWaiter: appt.transportationType === 'WAITER',
      techId: appt.preferredTechId,
    });

    updateAppointment(id, {
      status: 'CONVERTED_TO_RO',
      createdRoId: newRoId,
    });

    // Auto-select newly created RO so it immediately opens for the user
    setSelectedROId(newRoId);

    return newRoId;
  }, [appointments, repairOrders, currentUser, createRepairOrder, setSelectedRO, updateAppointment]);

  // Special Part Numbers Actions (Service Manager)
  const addSpecialPart = useCallback((category: string, partNumber: string, name?: string) => {
    const cleanCategory = (category || '').trim();
    const cleanPn = (partNumber || '').trim().toUpperCase();
    const cleanName = (name || '').trim();
    if (!cleanCategory || !cleanPn) return;
    const newPart: SpecialPartNumber = {
      id: `sp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      category: cleanCategory,
      partNumber: cleanPn,
      name: cleanName || undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setSpecialParts(prev => {
      const updated = [newPart, ...prev];
      try {
        localStorage.setItem(STORAGE_KEY_SPECIAL_PARTS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ specialParts: updated });
      return updated;
    });
  }, []);

  const updateSpecialPart = useCallback((id: string, category: string, partNumber: string, name?: string) => {
    const cleanCategory = (category || '').trim();
    const cleanPn = (partNumber || '').trim().toUpperCase();
    const cleanName = (name || '').trim();
    if (!cleanCategory || !cleanPn) return;
    setSpecialParts(prev => {
      const updated = prev.map(p => p.id === id ? { 
        ...p, 
        category: cleanCategory, 
        partNumber: cleanPn, 
        name: cleanName || undefined, 
        updatedAt: new Date().toISOString() 
      } : p);
      try {
        localStorage.setItem(STORAGE_KEY_SPECIAL_PARTS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ specialParts: updated });
      return updated;
    });
  }, []);

  const deleteSpecialPart = useCallback((id: string) => {
    setSpecialParts(prev => {
      const updated = prev.filter(p => p.id !== id);
      try {
        localStorage.setItem(STORAGE_KEY_SPECIAL_PARTS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ specialParts: updated });
      return updated;
    });
  }, []);

  // Important Numbers Actions (Service Manager)
  const addImportantNumber = useCallback((category: string, name: string, number: string, notes?: string) => {
    const cleanCategory = (category || '').trim();
    const cleanName = (name || '').trim();
    const cleanNum = (number || '').trim();
    const cleanNotes = (notes || '').trim();
    if (!cleanCategory || !cleanNum) return;
    const newEntry: ImportantNumberEntry = {
      id: `in_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      category: cleanCategory,
      name: cleanName || cleanCategory,
      number: cleanNum,
      notes: cleanNotes || undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setImportantNumbers(prev => {
      const updated = [newEntry, ...prev];
      try {
        localStorage.setItem(STORAGE_KEY_IMPORTANT_NUMBERS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ importantNumbers: updated });
      return updated;
    });
  }, []);

  const updateImportantNumber = useCallback((id: string, category: string, name: string, number: string, notes?: string) => {
    const cleanCategory = (category || '').trim();
    const cleanName = (name || '').trim();
    const cleanNum = (number || '').trim();
    const cleanNotes = (notes || '').trim();
    if (!cleanCategory || !cleanNum) return;
    setImportantNumbers(prev => {
      const updated = prev.map(item => item.id === id ? {
        ...item,
        category: cleanCategory,
        name: cleanName || cleanCategory,
        number: cleanNum,
        notes: cleanNotes || undefined,
        updatedAt: new Date().toISOString(),
      } : item);
      try {
        localStorage.setItem(STORAGE_KEY_IMPORTANT_NUMBERS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ importantNumbers: updated });
      return updated;
    });
  }, []);

  const deleteImportantNumber = useCallback((id: string) => {
    setImportantNumbers(prev => {
      const updated = prev.filter(item => item.id !== id);
      try {
        localStorage.setItem(STORAGE_KEY_IMPORTANT_NUMBERS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ importantNumbers: updated });
      return updated;
    });
  }, []);

  // Manager Passwords Actions (Service Manager)
  const addManagerPassword = useCallback((category: string, title: string, username: string, password: string, websiteUrl?: string, notes?: string) => {
    const cleanCategory = (category || '').trim();
    const cleanTitle = (title || '').trim();
    const cleanUsername = (username || '').trim();
    const cleanPassword = (password || '').trim();
    const cleanUrl = (websiteUrl || '').trim();
    const cleanNotes = (notes || '').trim();
    if (!cleanCategory || !cleanTitle || !cleanPassword) return;
    const newEntry: ManagerPasswordEntry = {
      id: `pw_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      category: cleanCategory,
      title: cleanTitle,
      username: cleanUsername,
      password: cleanPassword,
      websiteUrl: cleanUrl || undefined,
      notes: cleanNotes || undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setManagerPasswords(prev => {
      const updated = [newEntry, ...prev];
      try {
        localStorage.setItem(STORAGE_KEY_MANAGER_PASSWORDS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ managerPasswords: updated });
      return updated;
    });
  }, []);

  const updateManagerPassword = useCallback((id: string, category: string, title: string, username: string, password: string, websiteUrl?: string, notes?: string) => {
    const cleanCategory = (category || '').trim();
    const cleanTitle = (title || '').trim();
    const cleanUsername = (username || '').trim();
    const cleanPassword = (password || '').trim();
    const cleanUrl = (websiteUrl || '').trim();
    const cleanNotes = (notes || '').trim();
    if (!cleanCategory || !cleanTitle || !cleanPassword) return;
    setManagerPasswords(prev => {
      const updated = prev.map(item => item.id === id ? {
        ...item,
        category: cleanCategory,
        title: cleanTitle,
        username: cleanUsername,
        password: cleanPassword,
        websiteUrl: cleanUrl || undefined,
        notes: cleanNotes || undefined,
        updatedAt: new Date().toISOString(),
      } : item);
      try {
        localStorage.setItem(STORAGE_KEY_MANAGER_PASSWORDS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ managerPasswords: updated });
      return updated;
    });
  }, []);

  const deleteManagerPassword = useCallback((id: string) => {
    setManagerPasswords(prev => {
      const updated = prev.filter(item => item.id !== id);
      try {
        localStorage.setItem(STORAGE_KEY_MANAGER_PASSWORDS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ managerPasswords: updated });
      return updated;
    });
  }, []);

  // Recall Waiting on Parts Actions (Service Manager & Parts Waiting List)
  const addRecallWaitingEntry = useCallback((entry: Omit<RecallWaitingEntry, 'id' | 'createdAt' | 'updatedAt'>) => {
    const cleanCustomerName = (entry.customerName || '').trim();
    const cleanVin = (entry.vin || '').trim().toUpperCase();
    const cleanPartNumber = (entry.partNumber || '').trim().toUpperCase();
    const cleanDatePutOnList = (entry.datePutOnList || '').trim() || new Date().toISOString().split('T')[0];
    const cleanPhone = (entry.phoneNumber || '').trim();
    const cleanDateCalled = (entry.dateCalled || '').trim();
    const cleanRecallNumber = (entry.recallNumber || entry.campaignCode || '').trim().toUpperCase();
    const cleanNotes = (entry.notes || '').trim();
    if (!cleanCustomerName || !cleanPartNumber) return;

    const newEntry: RecallWaitingEntry = {
      id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      customerName: cleanCustomerName,
      vin: cleanVin,
      partNumber: cleanPartNumber,
      datePutOnList: cleanDatePutOnList,
      phoneNumber: cleanPhone,
      dateCalled: cleanDateCalled || undefined,
      recallNumber: cleanRecallNumber || undefined,
      campaignCode: cleanRecallNumber || undefined,
      notes: cleanNotes || undefined,
      status: entry.status || 'WAITING_ON_PART',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setRecallWaitingList(prev => {
      // Keep sorted by oldest datePutOnList first
      const updated = [...prev, newEntry].sort((a, b) => {
        const timeA = new Date(a.datePutOnList || a.createdAt || 0).getTime();
        const timeB = new Date(b.datePutOnList || b.createdAt || 0).getTime();
        return timeA - timeB;
      });
      try {
        localStorage.setItem(STORAGE_KEY_RECALL_WAITING_LIST, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ recallWaitingList: updated });
      return updated;
    });
  }, []);

  const updateRecallWaitingEntry = useCallback((id: string, updates: Partial<RecallWaitingEntry>) => {
    setRecallWaitingList(prev => {
      const updated = prev.map(item => {
        if (item.id !== id) return item;
        const updatedRecall = updates.recallNumber !== undefined 
          ? updates.recallNumber.trim().toUpperCase() 
          : updates.campaignCode !== undefined 
          ? updates.campaignCode.trim().toUpperCase() 
          : (item.recallNumber || item.campaignCode);

        return {
          ...item,
          ...updates,
          vin: updates.vin !== undefined ? updates.vin.trim().toUpperCase() : item.vin,
          partNumber: updates.partNumber !== undefined ? updates.partNumber.trim().toUpperCase() : item.partNumber,
          customerName: updates.customerName !== undefined ? updates.customerName.trim() : item.customerName,
          phoneNumber: updates.phoneNumber !== undefined ? updates.phoneNumber.trim() : item.phoneNumber,
          datePutOnList: updates.datePutOnList !== undefined ? updates.datePutOnList.trim() : item.datePutOnList,
          dateCalled: updates.dateCalled !== undefined ? updates.dateCalled.trim() : item.dateCalled,
          recallNumber: updatedRecall,
          campaignCode: updatedRecall,
          notes: updates.notes !== undefined ? updates.notes.trim() : item.notes,
          status: updates.status || item.status,
          updatedAt: new Date().toISOString(),
        };
      }).sort((a, b) => {
        const timeA = new Date(a.datePutOnList || a.createdAt || 0).getTime();
        const timeB = new Date(b.datePutOnList || b.createdAt || 0).getTime();
        return timeA - timeB;
      });
      try {
        localStorage.setItem(STORAGE_KEY_RECALL_WAITING_LIST, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ recallWaitingList: updated });
      return updated;
    });
  }, []);

  const deleteRecallWaitingEntry = useCallback((id: string) => {
    setRecallWaitingList(prev => {
      const updated = prev.filter(item => item.id !== id);
      try {
        localStorage.setItem(STORAGE_KEY_RECALL_WAITING_LIST, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ recallWaitingList: updated });
      return updated;
    });
  }, []);

  const markRecallCustomerCalled = useCallback((id: string, dateCalled?: string) => {
    const effectiveDate = dateCalled || new Date().toISOString().split('T')[0];
    setRecallWaitingList(prev => {
      const updated = prev.map(item => {
        if (item.id !== id) return item;
        return {
          ...item,
          dateCalled: effectiveDate,
          updatedAt: new Date().toISOString(),
        };
      });
      try {
        localStorage.setItem(STORAGE_KEY_RECALL_WAITING_LIST, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ recallWaitingList: updated });
      return updated;
    });
  }, []);

  // Internal Phone Directory Actions (By Name, Extension #, Department)
  const addInternalExtension = useCallback((entry: Omit<InternalExtensionEntry, 'id' | 'createdAt' | 'updatedAt'>) => {
    const cleanName = (entry.name || '').trim();
    const cleanExtension = (entry.extension || '').trim();
    const cleanDept = (entry.department || '').trim() || 'General';
    const cleanPhone = (entry.directPhone || '').trim();
    const cleanTitle = (entry.title || '').trim();
    const cleanNotes = (entry.notes || '').trim();
    if (!cleanName || !cleanExtension) return;

    const newEntry: InternalExtensionEntry = {
      id: `ext_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: cleanName,
      extension: cleanExtension,
      department: cleanDept,
      dealership: entry.dealership || 'WOOLWINE_CDJR',
      directPhone: cleanPhone || undefined,
      title: cleanTitle || undefined,
      notes: cleanNotes || undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setInternalExtensions(prev => {
      const updated = [...prev, newEntry].sort((a, b) => {
        const numA = parseInt(a.extension.replace(/\D/g, ''), 10);
        const numB = parseInt(b.extension.replace(/\D/g, ''), 10);
        if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
          return numA - numB;
        }
        return a.extension.localeCompare(b.extension);
      });
      try {
        localStorage.setItem(STORAGE_KEY_INTERNAL_EXTENSIONS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ internalExtensions: updated });
      return updated;
    });
  }, []);

  const updateInternalExtension = useCallback((id: string, updates: Partial<InternalExtensionEntry>) => {
    setInternalExtensions(prev => {
      const updated = prev.map(item => {
        if (item.id !== id) return item;
        return {
          ...item,
          ...updates,
          name: updates.name !== undefined ? updates.name.trim() : item.name,
          extension: updates.extension !== undefined ? updates.extension.trim() : item.extension,
          department: updates.department !== undefined ? updates.department.trim() : item.department,
          dealership: updates.dealership !== undefined ? updates.dealership : (item.dealership || 'WOOLWINE_CDJR'),
          directPhone: updates.directPhone !== undefined ? updates.directPhone.trim() : item.directPhone,
          title: updates.title !== undefined ? updates.title.trim() : item.title,
          notes: updates.notes !== undefined ? updates.notes.trim() : item.notes,
          updatedAt: new Date().toISOString(),
        };
      }).sort((a, b) => {
        const numA = parseInt(a.extension.replace(/\D/g, ''), 10);
        const numB = parseInt(b.extension.replace(/\D/g, ''), 10);
        if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
          return numA - numB;
        }
        return a.extension.localeCompare(b.extension);
      });
      try {
        localStorage.setItem(STORAGE_KEY_INTERNAL_EXTENSIONS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ internalExtensions: updated });
      return updated;
    });
  }, []);

  const deleteInternalExtension = useCallback((id: string) => {
    setInternalExtensions(prev => {
      const updated = prev.filter(item => item.id !== id);
      try {
        localStorage.setItem(STORAGE_KEY_INTERNAL_EXTENSIONS, JSON.stringify(updated));
      } catch {}
      syncShopSettings({ internalExtensions: updated });
      return updated;
    });
  }, []);

  // Technician Repair Quote Workflow
  const saveRepairQuote = (
    roId: string, 
    quote: RepairQuote, 
    submitToAdvisor: boolean = false,
    options?: { isAutoSave?: boolean; notify?: boolean }
  ): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const isAutoSave = options?.isAutoSave ?? false;
    const now = new Date().toISOString();
    const nextStatus: QuoteStatus = submitToAdvisor ? 'SUBMITTED' : (quote.status || 'DRAFT');
    
    const isExempt = Boolean(targetRO.isTaxExempt || quote.isTaxExempt);
    const finalTaxRate = isExempt ? 0 : (quote.taxRate !== undefined ? quote.taxRate : 0.07);
    
    // Automatically charge Shop Supplies unless explicitly unchecked (applyShopSupplies === false)
    const shouldApplySupplies = quote.applyShopSupplies !== false;
    let finalSupplies = 0;
    if (shouldApplySupplies) {
      if (quote.shopSuppliesFee && Number(quote.shopSuppliesFee) > 0) {
        finalSupplies = Math.min(Number(quote.shopSuppliesFee), 35);
      } else {
        const labor = Number(quote.totalLaborCost) || 0;
        finalSupplies = Number((labor > 0 ? Math.min(Math.max(labor * 0.05, 15), 35) : 25).toFixed(2));
      }
    }
    const taxableAmount = (Number(quote.totalLaborCost) || 0) + (Number(quote.totalPartsCost) || 0) + finalSupplies;
    // Sales tax is never capped at $35; only shop supplies is capped at $35
    const finalTaxAmount = isExempt ? 0 : Number((taxableAmount * finalTaxRate).toFixed(2));
    const finalGrandTotal = Number(((quote.totalLaborCost || 0) + (quote.totalPartsCost || 0) + finalSupplies + finalTaxAmount).toFixed(2));

    // Calculate approved vs declined totals if lines have been reviewed
    let totalApproved = 0;
    let totalDeclined = 0;
    if (quote.lineStatuses) {
      (quote.laborItems || []).forEach(l => {
        const lNum = l.roLineNumber || 1;
        const st = quote.lineStatuses?.[lNum] || 'PENDING';
        if (st === 'DECLINED') {
          totalDeclined += Number(l.subtotal) || 0;
        } else {
          totalApproved += Number(l.subtotal) || 0;
        }
      });
      (quote.partsItems || []).forEach(p => {
        const pNum = p.roLineNumber || 1;
        const st = quote.lineStatuses?.[pNum] || 'PENDING';
        const pSub = Number(p.subtotal) || ((Number(p.unitPrice) || 0) * (Number(p.quantity) || 1));
        if (st === 'DECLINED') {
          totalDeclined += pSub;
        } else {
          totalApproved += pSub;
        }
      });
    }

    const nextQuote: RepairQuote = {
      ...quote,
      applyShopSupplies: shouldApplySupplies,
      shopSuppliesFee: finalSupplies,
      totalApprovedAmount: totalApproved > 0 ? Number(totalApproved.toFixed(2)) : undefined,
      totalDeclinedAmount: totalDeclined > 0 ? Number(totalDeclined.toFixed(2)) : undefined,
      isTaxExempt: isExempt,
      taxRate: finalTaxRate,
      taxAmount: finalTaxAmount,
      grandTotal: finalGrandTotal,
      status: nextStatus,
      updatedAt: now,
      submittedAt: submitToAdvisor ? (quote.submittedAt || now) : quote.submittedAt,
    };

    let syncedRO: RepairOrder | null = null;

    setRepairOrders(prev => {
      const currentTargetRO = prev.find(r => r.id === roId);
      if (!currentTargetRO) return prev;

      // Sync lineStatuses to RO concernStatuses
      let nextConcernStatuses = currentTargetRO.concernStatuses ? [...currentTargetRO.concernStatuses] : [];
      if (quote.lineStatuses) {
        Object.entries(quote.lineStatuses).forEach(([lineStr, st]) => {
          const idx = parseInt(lineStr, 10) - 1;
          if (idx >= 0) {
            while (nextConcernStatuses.length <= idx) {
              nextConcernStatuses.push('PENDING');
            }
            nextConcernStatuses[idx] = st;
          }
        });
      }

      // Sync individual parts items statuses from quote.partsItems into updatedRO.parts
      let updatedParts = currentTargetRO.parts ? [...currentTargetRO.parts] : [];
      if (quote.partsItems && quote.partsItems.length > 0) {
        updatedParts = updatedParts.map(p => {
          const matchingQuotePart = quote.partsItems.find(qp => 
            (qp.sourcePartId && qp.sourcePartId === p.id) ||
            (qp.partNumber && p.partNumber && qp.partNumber.trim().toUpperCase() === p.partNumber.trim().toUpperCase()) ||
            (qp.description && p.description && qp.description.trim().toLowerCase() === p.description.trim().toLowerCase())
          );
          if (matchingQuotePart) {
            if (matchingQuotePart.status === 'DECLINED') {
              return {
                ...p,
                status: 'DECLINED' as PartStatus,
                notes: p.notes ? `${p.notes} (Declined by customer)` : 'Declined by customer',
              };
            }
          }
          return p;
        });
      }

      // Sync recommendation hours and line details from quote.laborItems
      let updatedRecommendations = currentTargetRO.recommendations ? [...currentTargetRO.recommendations] : [];
      const baseConcernsCount = (currentTargetRO.concerns && currentTargetRO.concerns.length > 0)
        ? currentTargetRO.concerns.length
        : (currentTargetRO.primaryConcern ? 1 : 0);

      if (updatedRecommendations.length > 0 && quote.laborItems && quote.laborItems.length > 0) {
        updatedRecommendations = updatedRecommendations.map((rec, rIdx) => {
          const globalLineNum = baseConcernsCount + rIdx + 1;
          const matchedLabor = quote.laborItems?.find(l => 
            l.id === `labor_rec_${rec.id}` || 
            l.roLineNumber === globalLineNum || 
            (l.concernText && l.concernText.trim().toLowerCase() === rec.serviceName.trim().toLowerCase())
          );
          if (matchedLabor && matchedLabor.laborHours !== undefined && (matchedLabor.laborHours as any) !== '') {
            return {
              ...rec,
              laborHours: Number(matchedLabor.laborHours) || 0,
              correction: matchedLabor.correctionText || matchedLabor.description || rec.correction,
              cause: (matchedLabor.techNotes && matchedLabor.techNotes.startsWith('Cause:'))
                ? matchedLabor.techNotes.replace(/^Cause:\s*/i, '')
                : rec.cause,
            };
          }
          return rec;
        });
      }

      const nextROStatus: ROStatus = submitToAdvisor ? 'ESTIMATE_DONE' : currentTargetRO.status;

      let newHistory = [...currentTargetRO.history];
      const isTechUser = currentUser.role === 'TECHNICIAN';
      if (submitToAdvisor) {
        newHistory.push({
          id: `hist_${Date.now()}`,
          status: nextROStatus,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: now,
          notes: isTechUser
            ? `Tech ${currentUser.name} submitted job labor time (${nextQuote.totalLaborHours} hrs) for RO #${currentTargetRO.id}. Sent to Service Advisor to merge with parts pricing.`
            : `Quote totaling $${nextQuote.grandTotal.toFixed(2)} (${nextQuote.totalLaborHours} hrs labor + $${nextQuote.totalPartsCost.toFixed(2)} parts) submitted to Service Advisor for customer authorization.`,
        });
      } else if (!isAutoSave) {
        newHistory.push({
          id: `hist_${Date.now()}`,
          status: nextROStatus,
          updatedBy: currentUser.id,
          updatedByName: currentUser.name,
          userRole: currentUser.role,
          timestamp: now,
          notes: isTechUser
            ? `Tech ${currentUser.name} saved labor time draft (${nextQuote.totalLaborHours} hrs).`
            : `Saved repair quote draft ($${nextQuote.grandTotal.toFixed(2)}).`,
        });
      }

      const changeSummary = submitToAdvisor 
        ? `Labor time submitted (${nextQuote.totalLaborHours} hrs)` 
        : `Quote estimate updated ($${nextQuote.grandTotal.toFixed(2)})`;

      const updatedRO: RepairOrder = {
        ...currentTargetRO,
        status: nextROStatus,
        parts: updatedParts,
        concernStatuses: nextConcernStatuses.length > 0 ? nextConcernStatuses : currentTargetRO.concernStatuses,
        recommendations: updatedRecommendations,
        quote: nextQuote,
        history: newHistory,
        updatedAt: now,
        lastChangeSummary: changeSummary,
      };

      syncedRO = updatedRO;

      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (syncedRO) {
      syncRepairOrder(syncedRO);
      if (!isAutoSave) {
        recordROChange(roId, (syncedRO as RepairOrder).lastChangeSummary || 'Quote updated');
      }
    }

    if (submitToAdvisor && syncedRO) {
      const isTech = currentUser.role === 'TECHNICIAN';
      playNotificationChime(true);
      triggerNotification(
        syncedRO,
        isTech 
          ? `Labor Time Ready: ${nextQuote.totalLaborHours} hrs`
          : `Quote Ready: $${nextQuote.grandTotal.toFixed(2)}`,
        isTech
          ? `Tech ${currentUser.name} submitted ${nextQuote.totalLaborHours} hrs labor time for RO #${targetRO.id}. Ready for Service Advisor to review and merge with parts pricing.`
          : `Repair quote for RO #${targetRO.id} ($${nextQuote.grandTotal.toFixed(2)}: ${nextQuote.totalLaborHours} hrs labor, $${nextQuote.totalPartsCost.toFixed(2)} parts). Awaiting customer authorization.`,
        true,
        'QUOTE_UPDATE'
      );
    }

    return true;
  };

  // Update labor hours requested for a specific customer concern line (syncs directly to repair quote)
  const updateLineLaborHours = (roId: string, lineIndex: number, hoursVal: number | string): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const numHours = Math.max(0, Number(hoursVal) || 0);
    const concernsList = (targetRO.concerns && targetRO.concerns.length > 0)
      ? targetRO.concerns
      : [targetRO.primaryConcern || 'General Diagnostic & Service'];
    const recsList = targetRO.recommendations || [];

    const linePayType: ConcernPayType = targetRO.concernPayTypes?.[lineIndex] || targetRO.quote?.payType || 'CUSTOMER_PAY';
    const hourlyRate = PAY_TYPE_RATES[linePayType] || targetRO.quote?.defaultLaborRate || 165.00;

    const existingLaborItems: LaborLineItem[] = targetRO.quote?.laborItems ? [...targetRO.quote.laborItems] : [];

    // Ensure all concerns have mirrored labor items
    const concernLaborItems: LaborLineItem[] = concernsList.map((concern, idx) => {
      const matched = existingLaborItems.find(item => item.roLineNumber === idx + 1);
      const itemPay = matched?.payType || targetRO.concernPayTypes?.[idx] || 'CUSTOMER_PAY';
      const itemRate = matched?.hourlyRate || PAY_TYPE_RATES[itemPay] || 165.00;
      const currentHours = idx === lineIndex 
        ? numHours 
        : (matched?.laborHours !== undefined ? Number(matched.laborHours) || 0 : 0);
      const subtotal = Number((currentHours * itemRate).toFixed(2));
      const correction = targetRO.concernCorrections?.[idx] || targetRO.correction;

      return {
        id: matched?.id || `labor_${Date.now()}_ro_${idx}`,
        description: correction || '',
        laborHours: currentHours,
        hourlyRate: itemRate,
        subtotal,
        payType: itemPay,
        roLineNumber: idx + 1,
        concernText: concern,
        correctionText: correction || '',
        addedByAdvisor: false,
      };
    });

    // Ensure all recommendation lines also have mirrored labor items
    const recLaborItems: LaborLineItem[] = recsList.map((rec, rIdx) => {
      const globalLineNum = concernsList.length + rIdx + 1;
      const matched = existingLaborItems.find(item => item.roLineNumber === globalLineNum);
      const itemPay = matched?.payType || rec.payType || 'CUSTOMER_PAY';
      const itemRate = matched?.hourlyRate || PAY_TYPE_RATES[itemPay] || 165.00;
      const currentHours = lineIndex === globalLineNum - 1
        ? numHours
        : (matched?.laborHours !== undefined ? Number(matched.laborHours) || 0 : (rec.laborHours || 0));
      const subtotal = Number((currentHours * itemRate).toFixed(2));
      const correction = rec.correction || `Perform ${rec.serviceName}`;

      return {
        id: matched?.id || `labor_rec_${rec.id}`,
        description: correction,
        laborHours: currentHours,
        hourlyRate: itemRate,
        subtotal,
        payType: itemPay,
        roLineNumber: globalLineNum,
        concernText: rec.serviceName,
        correctionText: correction,
        addedByAdvisor: false,
      };
    });

    // Keep advisor added lines if any
    const advisorLines = existingLaborItems.filter(item => item.addedByAdvisor === true && (!item.roLineNumber || item.roLineNumber > concernsList.length + recsList.length));
    const updatedLaborItems = [...concernLaborItems, ...recLaborItems, ...advisorLines];

    const totalLaborHours = Number(updatedLaborItems.reduce((acc, l) => acc + (Number(l.laborHours) || 0), 0).toFixed(1));
    const totalLaborCost = Number(updatedLaborItems.reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0).toFixed(2));
    const totalPartsCost = targetRO.quote?.totalPartsCost || 0;
    const shopSuppliesFee = Math.min(35.00, Number(targetRO.quote?.shopSuppliesFee) || 0);
    const isExempt = Boolean(targetRO.isTaxExempt || targetRO.quote?.isTaxExempt);
    const taxRate = isExempt ? 0 : (targetRO.quote?.taxRate !== undefined ? targetRO.quote.taxRate : 0.07);
    const taxableAmount = totalLaborCost + totalPartsCost + shopSuppliesFee;
    // Sales tax is never capped at $35; only shop supplies is capped at $35
    const taxAmount = isExempt ? 0 : Number((taxableAmount * taxRate).toFixed(2));
    const grandTotal = Number((totalLaborCost + totalPartsCost + shopSuppliesFee + taxAmount).toFixed(2));

    const updatedQuote: RepairQuote = {
      ...(targetRO.quote || {
        id: `quote_${Date.now()}`,
        roId: targetRO.id,
        createdAt: new Date().toISOString(),
        initiatedByTechId: currentUser.id,
        initiatedByTechName: currentUser.name,
        partsItems: [],
        defaultLaborRate: hourlyRate,
        payType: linePayType,
        shopSuppliesFee: 0,
      }),
      status: targetRO.quote?.status || 'DRAFT',
      laborItems: updatedLaborItems,
      totalLaborHours,
      totalLaborCost,
      totalPartsCost,
      shopSuppliesFee,
      isTaxExempt: isExempt,
      taxRate,
      taxAmount,
      grandTotal,
      updatedAt: new Date().toISOString(),
    };

    return saveRepairQuote(roId, updatedQuote, false, { isAutoSave: true });
  };

  const updateQuoteStatus = (roId: string, status: 'APPROVED' | 'DECLINED', reason?: string): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO || !targetRO.quote) return false;

    const now = new Date().toISOString();
    const updatedQuote: RepairQuote = {
      ...targetRO.quote,
      status,
      updatedAt: now,
      approvedAt: status === 'APPROVED' ? now : targetRO.quote.approvedAt,
      approvedBy: status === 'APPROVED' ? currentUser.name : targetRO.quote.approvedBy,
      declinedAt: status === 'DECLINED' ? now : targetRO.quote.declinedAt,
      declinedReason: status === 'DECLINED' ? reason : targetRO.quote.declinedReason,
    };

    const targetROStatus: ROStatus = status === 'APPROVED' ? 'APPROVED' : 'DENIED';

    const historyItem: StatusHistory = {
      id: `hist_${Date.now()}`,
      status: targetROStatus,
      updatedBy: currentUser.id,
      updatedByName: currentUser.name,
      userRole: currentUser.role,
      timestamp: now,
      notes: status === 'APPROVED'
        ? `${currentUser.name} authorized repair quote ($${updatedQuote.grandTotal.toFixed(2)}) on customer behalf`
        : `${currentUser.name} marked repair quote as declined${reason ? `: ${reason}` : ''}`,
    };

    let updatedParts = status === 'APPROVED'
      ? targetRO.parts.map(p => {
          const matchingQuotePart = targetRO.quote?.partsItems?.find(qp => 
            (qp.sourcePartId && qp.sourcePartId === p.id) ||
            (qp.partNumber && p.partNumber && qp.partNumber.trim().toUpperCase() === p.partNumber.trim().toUpperCase()) ||
            (qp.description && p.description && qp.description.trim().toLowerCase() === p.description.trim().toLowerCase())
          );
          const lineNum = p.roLineNumber || 1;
          const isLineDeclined = targetRO.quote?.lineStatuses?.[lineNum] === 'DECLINED';
          const isPartDeclined = matchingQuotePart?.status === 'DECLINED' || isLineDeclined;

          if (isPartDeclined) {
            return {
              ...p,
              status: 'DECLINED' as PartStatus,
              notes: p.notes ? `${p.notes} (Declined by customer)` : 'Declined by customer',
            };
          }

          if (p.status === 'QUOTE_ONLY' || p.requestType === 'QUOTE_ONLY') {
            return {
              ...p,
              status: 'REQUESTED' as PartStatus,
              requestType: 'ORDER_NOW' as const,
              orderedAt: undefined,
              estimatedArrival: p.estimatedArrival && !p.estimatedArrival.toLowerCase().includes('quote') && !p.estimatedArrival.toLowerCase().includes('estimate')
                ? p.estimatedArrival
                : 'Customer Approved — Order Needed',
              notes: p.notes ? `${p.notes} (Customer Authorized — Order Parts)` : 'Customer Authorized — Order Parts',
            };
          }
          return p;
        })
      : targetRO.parts.map(p => {
          if (p.status === 'QUOTE_ONLY' || p.requestType === 'QUOTE_ONLY' || p.status === 'REQUESTED') {
            return {
              ...p,
              status: 'DECLINED' as PartStatus,
              notes: p.notes ? `${p.notes} (Declined by customer)` : `Declined by customer${reason ? `: ${reason}` : ''}`,
            };
          }
          return p;
        });

    // Merge any quote partsItems that were not yet in ro.parts
    if (status === 'APPROVED' && targetRO.quote?.partsItems) {
      targetRO.quote.partsItems.forEach((qp, idx) => {
        const alreadyExists = updatedParts.some(p => 
          (qp.sourcePartId && p.id === qp.sourcePartId) || 
          (qp.partNumber && p.partNumber && p.partNumber.trim().toUpperCase() === qp.partNumber.trim().toUpperCase()) ||
          (qp.description && p.description && p.description.trim().toLowerCase() === qp.description.trim().toLowerCase())
        );
        if (!alreadyExists) {
          const isPartDeclined = qp.status === 'DECLINED' || targetRO.quote?.lineStatuses?.[qp.roLineNumber || 1] === 'DECLINED';
          updatedParts.push({
            id: qp.sourcePartId || (isPartDeclined ? `qpart_declined_${Date.now()}_${idx}` : `qpart_approved_${Date.now()}_${idx}`),
            roId: targetRO.id,
            vendor: 'OEM / Parts Counter',
            partNumber: qp.partNumber || 'TBD',
            description: qp.description || 'Quoted Part',
            quantity: qp.quantity || 1,
            price: qp.unitPrice,
            status: isPartDeclined ? 'DECLINED' : 'REQUESTED',
            requestType: isPartDeclined ? 'QUOTE_ONLY' : 'ORDER_NOW',
            orderedAt: undefined,
            estimatedArrival: isPartDeclined ? undefined : 'Customer Approved — Order Needed',
            roLineNumber: qp.roLineNumber || 1,
            notes: isPartDeclined ? 'Declined by customer' : 'Customer authorized repair — place part order with supplier',
          });
        }
      });
    }

    const changeSummary = status === 'APPROVED' ? 'Quote authorized' : 'Quote declined';

    const updatedRO: RepairOrder = {
      ...targetRO,
      status: targetROStatus,
      parts: updatedParts,
      quote: updatedQuote,
      history: [...targetRO.history, historyItem],
      updatedAt: now,
      lastChangeSummary: changeSummary,
    };

    setRepairOrders(prev => {
      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    recordROChange(roId, changeSummary);

    if (status === 'APPROVED') {
      // 1. Service Manager
      triggerNotification(
        updatedRO,
        `📋 Quote Approved: RO #${targetRO.id}`,
        `${currentUser.name} authorized repair quote ($${updatedQuote.grandTotal.toFixed(2)}) for ${targetRO.customerName}.`,
        true,
        'STATUS_CHANGE',
        'SERVICE_MANAGER'
      );

      // 2. Role Alert for Parts Specialist / Parts Counter
      triggerNotification(
        updatedRO,
        `🚨 Parts Action: Quote Approved for RO #${targetRO.id}`,
        `Customer authorized repairs ($${updatedQuote.grandTotal.toFixed(2)}). Please place parts orders now.`,
        true,
        'PARTS_UPDATE',
        'PARTS_SPECIALIST'
      );

      // 3. Role Alert strictly for the Assigned Technician on this RO
      if (targetRO.techId) {
        triggerNotification(
          updatedRO,
          `🔧 Repairs Authorized: RO #${targetRO.id}`,
          `Customer approved repair estimate ($${updatedQuote.grandTotal.toFixed(2)}). Parts are being ordered, proceed with repairs.`,
          true,
          'STATUS_CHANGE',
          'TECHNICIAN',
          targetRO.techId
        );
      }
    } else {
      triggerNotification(
        updatedRO,
        `Quote Declined: RO #${targetRO.id}`,
        `${currentUser.name} marked quote as declined${reason ? ` (${reason})` : ''}.`,
        false,
        'STATUS_CHANGE'
      );
      // Direct notification to Parts Department to clear quote and not order parts
      triggerNotification(
        updatedRO,
        `🛑 Quote Declined: RO #${targetRO.id}`,
        `Customer declined repair quote. Quoted parts marked declined — do not order.`,
        false,
        'PARTS_UPDATE',
        'PARTS_SPECIALIST'
      );
      if (targetRO.techId) {
        triggerNotification(
          updatedRO,
          `⚠️ Quote Declined: RO #${targetRO.id}`,
          `Customer declined repair quote${reason ? ` (${reason})` : ''}.`,
          false,
          'STATUS_CHANGE',
          'TECHNICIAN',
          targetRO.techId
        );
      }
    }

    return true;
  };

  // Warranty Labor Time Clock Operations (Multi-punch per ticket & Tech-Specific Auto Clock-Out)
  const clockInToRO = (
    roId: string, 
    notes?: string, 
    operationType?: WarrantyOperationType,
    roLineNumber?: number
  ): { success: boolean; message: string; punch?: WarrantyLaborTimePunch; autoClockedOutOf?: string } => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return { success: false, message: 'Repair order not found.' };

    const now = new Date().toISOString();
    const nowMs = new Date(now).getTime();
    const techId = currentUser.id;
    const techName = currentUser.name;

    // Check if the current technician already has an active clock-in on THIS exact RO & line
    const currentROActivePunch = (targetRO.timePunches || []).find(p => !p.clockOut && p.techId === techId);
    if (currentROActivePunch) {
      if (roLineNumber && currentROActivePunch.roLineNumber === roLineNumber) {
        return { 
          success: false, 
          message: `You are already clocked in on RO #${targetRO.id} (Line ${roLineNumber}) since ${new Date(currentROActivePunch.clockIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` 
        };
      } else if (!roLineNumber && !currentROActivePunch.roLineNumber) {
        return { 
          success: false, 
          message: `You are already clocked in to ticket #${targetRO.id} since ${new Date(currentROActivePunch.clockIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` 
        };
      }
    }

    let autoClockedOutSummary: string | null = null;
    const rosToSync: RepairOrder[] = [];

    const newPunch: WarrantyLaborTimePunch = {
      id: `punch_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      techId: techId,
      techName: techName,
      techEmployeeNumber: currentUser.employeeNumber,
      clockIn: now,
      notes: notes?.trim() || undefined,
      operationType: operationType || (targetRO.status === 'IN_DIAG' ? 'DIAGNOSTIC' : 'REPAIR'),
      roLineNumber: roLineNumber,
      createdAt: now,
    };

    setRepairOrders(prev => {
      // Step 1: Auto clock-out THIS technician from any other active punch across ALL repair orders
      const updatedAll = prev.map(ro => {
        const punches = ro.timePunches ? [...ro.timePunches] : [];
        const hasOpenPunchForTech = punches.some(p => !p.clockOut && p.techId === techId);

        // Auto clock-out if it's a different RO, or if it's the target RO with an active punch on a different line
        if (hasOpenPunchForTech && (ro.id !== roId || (ro.id === roId && currentROActivePunch))) {
          let closedLineNum: number | undefined;
          const updatedPunches = punches.map(p => {
            if (!p.clockOut && p.techId === techId) {
              const inMs = new Date(p.clockIn).getTime();
              const durationMinutes = Math.max(1, Math.round((nowMs - inMs) / 60000));
              const hours = (durationMinutes / 60).toFixed(2);
              closedLineNum = p.roLineNumber;
              const prevLineStr = p.roLineNumber ? ` Line ${p.roLineNumber}` : '';
              const targetLineStr = roLineNumber ? ` Line ${roLineNumber}` : '';
              
              autoClockedOutSummary = `RO #${ro.id}${prevLineStr} (${durationMinutes}m / ${hours} hrs logged)`;

              return {
                ...p,
                clockOut: now,
                durationMinutes,
                notes: p.notes 
                  ? `${p.notes} | [Auto Clock-Out: Switched to RO #${targetRO.id}${targetLineStr}]`
                  : `[Auto Clock-Out: Switched to RO #${targetRO.id}${targetLineStr}]`
              };
            }
            return p;
          });

          const prevLineText = closedLineNum ? ` Line ${closedLineNum}` : '';
          const autoHistoryItem: StatusHistory = {
            id: `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            status: ro.status,
            updatedBy: techId,
            updatedByName: techName,
            userRole: currentUser.role,
            timestamp: now,
            notes: `[Auto Clock-Out] ${techName} automatically clocked out of RO #${ro.id}${prevLineText} (switched to RO #${targetRO.id}${roLineNumber ? ` Line ${roLineNumber}` : ''}).`,
          };

          const closedRO: RepairOrder = {
            ...ro,
            timePunches: updatedPunches,
            history: [...ro.history, autoHistoryItem],
          };

          if (ro.id !== roId) {
            rosToSync.push(closedRO);
          }
          return closedRO;
        }

        return ro;
      });

      // Step 2: Now add the new punch to the target RO
      const currentTargetInUpdated = updatedAll.find(r => r.id === roId) || targetRO;
      const punchesForTarget = currentTargetInUpdated.timePunches ? [...currentTargetInUpdated.timePunches] : [];
      punchesForTarget.push(newPunch);

      const targetHistoryItem: StatusHistory = {
        id: `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        status: currentTargetInUpdated.status,
        updatedBy: techId,
        updatedByName: techName,
        userRole: currentUser.role,
        timestamp: now,
        notes: `[Labor Clock-In] ${techName}${currentUser.employeeNumber ? ` (#${currentUser.employeeNumber})` : ''} clocked in for ${newPunch.operationType || 'REPAIR'} work${roLineNumber ? ` on Line ${roLineNumber}` : ''}${notes ? `: "${notes}"` : ''}${autoClockedOutSummary ? ` (Auto clocked out of ${autoClockedOutSummary})` : ''}`,
      };

      const finalTargetRO: RepairOrder = {
        ...currentTargetInUpdated,
        timePunches: punchesForTarget,
        history: [...currentTargetInUpdated.history, targetHistoryItem],
      };

      rosToSync.push(finalTargetRO);

      const finalAll = updatedAll.map(r => r.id === roId ? finalTargetRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(finalAll));
      } catch {
        // ignore
      }
      return finalAll;
    });

    // Sync all affected ROs to Cloud Firestore
    rosToSync.forEach(r => syncRepairOrder(r));

    const timeStr = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const lineLabel = roLineNumber ? ` (Line ${roLineNumber})` : '';
    const message = autoClockedOutSummary
      ? `⏱️ Auto clocked out of ${autoClockedOutSummary}. Now clocked in to RO #${targetRO.id}${lineLabel} at ${timeStr}.`
      : `Clocked in to RO #${targetRO.id}${lineLabel} at ${timeStr}.`;

    triggerNotification(
      targetRO,
      `Tech Clocked In: RO #${targetRO.id}`,
      `${techName} clocked in on ticket #${targetRO.id}${lineLabel}.${autoClockedOutSummary ? ` (Auto clocked out of ${autoClockedOutSummary})` : ''}`,
      false,
      'STATUS_CHANGE'
    );

    return { 
      success: true, 
      message,
      punch: newPunch,
      autoClockedOutOf: autoClockedOutSummary || undefined
    };
  };

  const clockOutOfRO = (
    roId: string, 
    punchId?: string, 
    notes?: string
  ): { success: boolean; message: string; durationMinutes?: number } => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO || !targetRO.timePunches || targetRO.timePunches.length === 0) {
      return { success: false, message: 'No active clock-in session found on this repair order.' };
    }

    const now = new Date().toISOString();
    let punchIndex = -1;
    if (punchId) {
      punchIndex = targetRO.timePunches.findIndex(p => p.id === punchId && !p.clockOut);
    } else {
      // Find open punch for current technician
      punchIndex = targetRO.timePunches.findIndex(p => !p.clockOut && p.techId === currentUser.id);
      if (punchIndex === -1 && (currentUser.role === 'SERVICE_MANAGER' || currentUser.role === 'SERVICE_ADVISOR')) {
        // Managers/Advisors can close any open punch if needed
        punchIndex = targetRO.timePunches.findIndex(p => !p.clockOut);
      }
    }

    if (punchIndex === -1) {
      return { success: false, message: 'No open clock session found to clock out of.' };
    }

    const openPunch = targetRO.timePunches[punchIndex];
    const inMs = new Date(openPunch.clockIn).getTime();
    const outMs = new Date(now).getTime();
    const durationMinutes = Math.max(1, Math.round((outMs - inMs) / 60000));
    const hours = (durationMinutes / 60).toFixed(2);

    const mergedNotes = notes?.trim() 
      ? (openPunch.notes ? `${openPunch.notes} | ${notes.trim()}` : notes.trim())
      : openPunch.notes;

    const closedPunch: WarrantyLaborTimePunch = {
      ...openPunch,
      clockOut: now,
      durationMinutes,
      notes: mergedNotes,
    };

    const updatedPunches = [...targetRO.timePunches];
    updatedPunches[punchIndex] = closedPunch;

    const historyItem: StatusHistory = {
      id: `hist_${Date.now()}`,
      status: targetRO.status,
      updatedBy: currentUser.id,
      updatedByName: currentUser.name,
      userRole: currentUser.role,
      timestamp: now,
      notes: `[Warranty Clock-Out] ${closedPunch.techName} clocked out. Elapsed: ${durationMinutes} min (${hours} hrs).${notes ? ` Work: "${notes}"` : ''}`,
    };

    const updatedRO: RepairOrder = {
      ...targetRO,
      timePunches: updatedPunches,
      history: [...targetRO.history, historyItem],
    };

    setRepairOrders(prev => {
      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);

    triggerNotification(
      updatedRO,
      `Tech Clocked Out: RO #${targetRO.id}`,
      `${closedPunch.techName} clocked out of RO #${targetRO.id} (${hours} hrs recorded).`,
      false,
      'STATUS_CHANGE'
    );

    return { 
      success: true, 
      message: `Clocked out of RO #${targetRO.id}. Logged ${durationMinutes} min (${hours} hrs).`,
      durationMinutes
    };
  };

  const addManualTimePunch = (roId: string, punchData: Omit<WarrantyLaborTimePunch, 'id'>): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const inMs = new Date(punchData.clockIn).getTime();
    const outMs = punchData.clockOut ? new Date(punchData.clockOut).getTime() : undefined;
    const durationMinutes = (outMs && outMs > inMs) 
      ? Math.max(1, Math.round((outMs - inMs) / 60000))
      : punchData.durationMinutes;

    const newPunch: WarrantyLaborTimePunch = {
      ...punchData,
      id: `punch_manual_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      durationMinutes,
      manuallyEntered: true,
      createdAt: new Date().toISOString(),
    };

    const updatedPunches = [...(targetRO.timePunches || []), newPunch];

    const historyItem: StatusHistory = {
      id: `hist_${Date.now()}`,
      status: targetRO.status,
      updatedBy: currentUser.id,
      updatedByName: currentUser.name,
      userRole: currentUser.role,
      timestamp: new Date().toISOString(),
      notes: `[Warranty Punch Added Manually] ${currentUser.name} recorded session for ${newPunch.techName} (${newPunch.durationMinutes ? `${(newPunch.durationMinutes / 60).toFixed(2)} hrs` : 'Open session'}).`,
    };

    const updatedRO: RepairOrder = {
      ...targetRO,
      timePunches: updatedPunches,
      history: [...targetRO.history, historyItem],
    };

    setRepairOrders(prev => {
      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    return true;
  };

  const updateTimePunch = (roId: string, punchId: string, updates: Partial<WarrantyLaborTimePunch>): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO || !targetRO.timePunches) return false;

    const updatedPunches = targetRO.timePunches.map(p => {
      if (p.id !== punchId) return p;
      const merged = { ...p, ...updates };
      if (merged.clockIn && merged.clockOut) {
        const inMs = new Date(merged.clockIn).getTime();
        const outMs = new Date(merged.clockOut).getTime();
        if (outMs > inMs) {
          merged.durationMinutes = Math.max(1, Math.round((outMs - inMs) / 60000));
        }
      }
      return merged;
    });

    const updatedRO: RepairOrder = {
      ...targetRO,
      timePunches: updatedPunches,
    };

    setRepairOrders(prev => {
      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    return true;
  };

  const deleteTimePunch = (roId: string, punchId: string): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO || !targetRO.timePunches) return false;

    const updatedPunches = targetRO.timePunches.filter(p => p.id !== punchId);
    const updatedRO: RepairOrder = {
      ...targetRO,
      timePunches: updatedPunches,
    };

    setRepairOrders(prev => {
      const updated = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    syncRepairOrder(updatedRO);
    return true;
  };

  const openDirectChat = (recipientUserId: string | 'ALL') => {
    setSelectedChatRecipientId(recipientUserId);
    setIsChatBoxOpen(true);
  };

  // Person-to-Person Direct Chat & Shop Floor messaging
  const sendShopChatMessage = (
    content: string, 
    recipientId?: string, 
    roId?: string, 
    isUrgent: boolean = false
  ) => {
    const trimmed = content.trim();
    if (!trimmed) return;

    const targetRecipientId = (recipientId && recipientId !== 'ALL') ? recipientId : undefined;
    const recipientUser = targetRecipientId ? users.find(u => u.id === targetRecipientId) : undefined;

    const newMsg: ShopChatMessage = {
      id: `shop_msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderRole: currentUser.role,
      recipientId: targetRecipientId,
      recipientName: recipientUser?.name,
      recipientRole: recipientUser?.role,
      content: trimmed,
      timestamp: new Date().toISOString(),
      roId: roId ? roId.trim() : undefined,
      isUrgent,
    };

    setShopMessages(prev => [...prev, newMsg]);
    saveShopMessage(newMsg).catch(err => {
      console.error('Failed to sync shop chat message:', err);
    });

    if (isSoundEnabled) {
      playNotificationChime(isUrgent);
    }

    // Direct message notification to recipient or urgent shop announcement
    if (targetRecipientId) {
      const notif: UrgentNotification = {
        id: `notif_chat_${Date.now()}`,
        roId: roId || 'DIRECT_MESSAGE',
        roNumber: roId || 'Direct Message',
        title: isUrgent ? `URGENT Direct Message from ${currentUser.name}` : `Direct Message from ${currentUser.name}`,
        message: trimmed,
        timestamp: new Date().toISOString(),
        isUrgent,
        type: 'SHOP_CHAT',
        read: false,
        targetUserId: targetRecipientId,
        targetRole: recipientUser?.role,
      };
      setNotifications(prev => [notif, ...prev.slice(0, 49)]);
      syncNotification(notif);
    } else if (isUrgent) {
      const notif: UrgentNotification = {
        id: `notif_chat_${Date.now()}`,
        roId: roId || 'SHOP',
        roNumber: roId || 'Shop Floor',
        title: `URGENT Announcement from ${currentUser.name}`,
        message: trimmed,
        timestamp: new Date().toISOString(),
        isUrgent: true,
        type: 'SHOP_CHAT',
        read: false,
      };
      setNotifications(prev => [notif, ...prev.slice(0, 49)]);
      syncNotification(notif);
    }
  };

  // Log customer contact touchpoint & update cadence schedule
  const logCustomerContact = (
    roId: string, 
    contactData: {
      type: CustomerContactType;
      outcome: CustomerContactOutcome;
      summary: string;
      notes?: string;
      partsEtaDiscussed?: string;
      promisedDateDiscussed?: string;
      nextScheduledContactDate?: string;
      isPostRepairFollowUp?: boolean;
      postRepairOutcome?: 'SATISFIED_NO_CONCERNS' | 'HAS_NEW_CONCERNS' | 'LEFT_VOICEMAIL' | 'NO_ANSWER' | 'CUSTOMER_CALLBACK_REQUESTED';
    }
  ): boolean => {
    const targetRO = repairOrders.find(r => r.id === roId);
    if (!targetRO) return false;

    const now = new Date().toISOString();
    const contactId = `cnt_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;

    const isPostRepair = Boolean(
      contactData.isPostRepairFollowUp || 
      contactData.outcome === 'POST_REPAIR_SATISFIED' || 
      contactData.outcome === 'POST_REPAIR_HAS_CONCERNS' || 
      contactData.outcome === 'POST_REPAIR_VOICEMAIL' ||
      (targetRO.status === 'CLOSED' || targetRO.status === 'COMPLETED')
    );

    const postRepairFollowUpCompleted = isPostRepair ? true : targetRO.postRepairFollowUpCompleted;
    const postRepairFollowUpCompletedAt = isPostRepair ? now : targetRO.postRepairFollowUpCompletedAt;
    const postRepairFollowUpOutcome = isPostRepair 
      ? (contactData.postRepairOutcome || (contactData.outcome === 'POST_REPAIR_HAS_CONCERNS' ? 'HAS_NEW_CONCERNS' : 'SATISFIED_NO_CONCERNS'))
      : targetRO.postRepairFollowUpOutcome;
    const postRepairFollowUpNotes = isPostRepair 
      ? (contactData.notes || contactData.summary).trim()
      : targetRO.postRepairFollowUpNotes;

    const nextDueDate = contactData.nextScheduledContactDate || (isPostRepair ? undefined : calculateNextContactDate(now, 3.5));

    const newRecord: CustomerContactRecord = {
      id: contactId,
      timestamp: now,
      advisorId: currentUser.id,
      advisorName: currentUser.name,
      type: contactData.type,
      outcome: contactData.outcome,
      summary: contactData.summary.trim(),
      notes: (contactData.notes || '').trim(),
      partsEtaDiscussed: contactData.partsEtaDiscussed?.trim() || '',
      promisedDateDiscussed: contactData.promisedDateDiscussed?.trim() || '',
      nextScheduledContactDate: nextDueDate,
    };

    const typeInfo = formatContactType(contactData.type);

    const newHistoryEntry: StatusHistory = {
      id: `hist_${Date.now()}`,
      status: targetRO.status,
      updatedBy: currentUser.id,
      updatedByName: currentUser.name,
      userRole: currentUser.role,
      timestamp: now,
      notes: isPostRepair
        ? `3-Day Follow Up conducted (${typeInfo.label}): ${contactData.summary.trim()}`
        : `Customer contact logged (${typeInfo.label}): ${contactData.summary.trim()}.${nextDueDate ? ` Next scheduled update: ${nextDueDate}.` : ''}`,
    };

    const updatedContactHistory = [newRecord, ...(targetRO.contactHistory || [])];

    const updatedRO: RepairOrder = {
      ...targetRO,
      lastContactDate: now,
      lastContactBy: currentUser.name,
      lastContactOutcome: contactData.outcome,
      nextContactDueDate: nextDueDate,
      contactHistory: updatedContactHistory,
      postRepairFollowUpCompleted,
      postRepairFollowUpCompletedAt,
      postRepairFollowUpOutcome,
      postRepairFollowUpNotes,
      history: [...targetRO.history, newHistoryEntry],
    };

    setRepairOrders(prev => {
      const updatedList = prev.map(r => r.id === roId ? updatedRO : r);
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(updatedList));
      } catch {
        // ignore
      }
      return updatedList;
    });

    syncRepairOrder(updatedRO);

    triggerNotification(
      updatedRO,
      `Customer Contact: ${targetRO.customerName}`,
      `${currentUser.name} reached out (${typeInfo.label}). Next call scheduled for ${nextDueDate}.`,
      false,
      'STATUS_CHANGE'
    );

    return true;
  };

  const fetchMasterLogEntries = async (): Promise<ManagerSpreadsheetRow[]> => {
    const cloudSettings = await fetchShopSettingsFromCloud();
    let masterRows: ManagerSpreadsheetRow[] = Array.isArray(cloudSettings?.managerROPartsSpreadsheet)
      ? (cloudSettings!.managerROPartsSpreadsheet as ManagerSpreadsheetRow[])
      : [];

    if (masterRows.length === 0) {
      try {
        const localRaw = localStorage.getItem('dealership_service_manager_ro_parts_spreadsheet_v2');
        if (localRaw) {
          const parsed = JSON.parse(localRaw);
          if (Array.isArray(parsed)) masterRows = parsed;
        }
      } catch {}
    }

    return masterRows;
  };

  const restoreRepairOrdersFromMasterLog = async (
    selectedRoNumbers?: string[]
  ): Promise<{ restoredCount: number; skippedCount: number }> => {
    if (Array.isArray(selectedRoNumbers) && selectedRoNumbers.length === 0) {
      return { restoredCount: 0, skippedCount: 0 };
    }

    const masterRows = await fetchMasterLogEntries();

    if (masterRows.length === 0) {
      return { restoredCount: 0, skippedCount: 0 };
    }

    const selectedSet = Array.isArray(selectedRoNumbers)
      ? new Set(selectedRoNumbers.map(n => String(n || '').trim().toUpperCase()).filter(Boolean))
      : null;

    const existingExact = new Set(repairOrders.map(r => r.id.trim().toUpperCase()));
    const existingDigits = new Set(
      repairOrders.map(r => r.id.replace(/\D/g, '')).filter(d => d.length >= 3)
    );

    const mapLogStatusToROStatus = (logStatus?: string): ROStatus => {
      switch (logStatus) {
        case 'In Diag':
          return 'IN_DIAG';
        case 'Pending Customer Approval':
        case 'Pending Warranty Approval':
          return 'WAITING_FOR_APPROVAL';
        case 'Waiting on Parts':
          return 'PARTS_ORDERED';
        case 'Parts In – Awaiting Tech':
          return 'PARTS_IN_TO_TECH';
        case 'In Repair':
        case 'At Body Shop':
          return 'REPAIR_IN_PROGRESS';
        case 'Finished':
        case 'Waiting on Payment':
        case 'Waiting for Payment':
          return 'READY_FOR_PICKUP';
        default:
          return 'WAITING_DIAGNOSTICS';
      }
    };

    const defaultAdvisor =
      (currentUser.role === 'SERVICE_ADVISOR' ? currentUser : undefined) ||
      users.find(u => u.role === 'SERVICE_ADVISOR' && !u.isDeactivated) ||
      currentUser;

    const rowsToRestore: ManagerSpreadsheetRow[] = [];
    let skippedCount = 0;

    for (const row of masterRows) {
      const roNum = String(row.roNumber || '').trim().toUpperCase();
      if (!roNum) {
        skippedCount++;
        continue;
      }
      if (selectedSet && !selectedSet.has(roNum)) {
        continue;
      }
      const digits = roNum.replace(/\D/g, '');
      if (existingExact.has(roNum) || (digits.length >= 3 && existingDigits.has(digits))) {
        skippedCount++;
        continue;
      }
      existingExact.add(roNum);
      if (digits.length >= 3) existingDigits.add(digits);
      rowsToRestore.push(row);
    }

    if (rowsToRestore.length === 0) {
      return { restoredCount: 0, skippedCount };
    }

    // Pre-decode any 17-char VINs not already matched in customers (batched with quick timeout)
    const decodedByVin = new Map<string, { year?: number; make?: string; model?: string; mileage?: number }>();
    const vinsToDecode: string[] = [];
    for (const row of rowsToRestore) {
      const vin = String(row.vin || '').trim().toUpperCase();
      if (/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) && !decodedByVin.has(vin)) {
        const custMatch = customers.find(c =>
          c.vehicles?.some(v => v.vin?.trim().toUpperCase() === vin)
        );
        const vehMatch = custMatch?.vehicles?.find(v => v.vin?.trim().toUpperCase() === vin);
        if (vehMatch && (vehMatch.year || vehMatch.make || vehMatch.model)) {
          decodedByVin.set(vin, {
            year: vehMatch.year,
            make: vehMatch.make,
            model: vehMatch.model,
            mileage: vehMatch.mileage,
          });
        } else {
          vinsToDecode.push(vin);
        }
      }
    }

    const DECODE_CONCURRENCY = 10;
    for (let i = 0; i < vinsToDecode.length; i += DECODE_CONCURRENCY) {
      const slice = vinsToDecode.slice(i, i + DECODE_CONCURRENCY);
      await Promise.all(
        slice.map(async (vin) => {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3000);
            const res = await decodeVin(vin, controller.signal);
            clearTimeout(timer);
            if (res.success && (res.year || res.make || res.model)) {
              decodedByVin.set(vin, { year: res.year, make: res.make, model: res.model });
              return;
            }
          } catch {}
          const offline = decodeVinOffline(vin);
          if (offline) {
            decodedByVin.set(vin, { year: offline.year, make: offline.make, model: offline.model });
          }
        })
      );
    }

    const nowIso = new Date().toISOString();
    const restoredROs: RepairOrder[] = rowsToRestore.map((row) => {
      const roId = String(row.roNumber || '').trim().toUpperCase();
      const rawCustName = String(row.customerName || 'Customer').trim();
      const standardCustName = isWoolwineCustomerName(rawCustName) ? 'Woolwine CDJR' : rawCustName;
      const rawVin = String(row.vin || '').trim().toUpperCase();
      const isRealVin = /^[A-HJ-NPR-Z0-9]{17}$/.test(rawVin);

      const matchedCustomerByName = customers.find(
        c => c.name?.trim().toLowerCase() === rawCustName.toLowerCase()
          || c.name?.trim().toLowerCase() === standardCustName.toLowerCase()
      );
      const matchedCustomerByVin = isRealVin
        ? customers.find(c => c.vehicles?.some(v => v.vin?.trim().toUpperCase() === rawVin))
        : undefined;
      const matchedCustomer = matchedCustomerByName || matchedCustomerByVin;

      const decodedVeh = isRealVin ? decodedByVin.get(rawVin) : undefined;

      let vehYear = decodedVeh?.year || new Date().getFullYear();
      let vehMake = decodedVeh?.make || 'Vehicle';
      let vehModel = decodedVeh?.model || '';
      const vehMileage = decodedVeh?.mileage || 0;

      if (!isRealVin && rawVin) {
        const ymMatch = rawVin.match(/^((?:19|20)\d{2})\s+([A-Z0-9-]+)(?:\s+(.+))?$/);
        if (ymMatch) {
          vehYear = Number(ymMatch[1]) || vehYear;
          vehMake = ymMatch[2];
          vehModel = ymMatch[3] || '';
        }
      }

      const matchedTech = users.find(
        u =>
          (row.assignedTechId && u.id === row.assignedTechId) ||
          (row.assignedTechName &&
            row.assignedTechName !== 'Unassigned' &&
            u.name.trim().toLowerCase() === row.assignedTechName.trim().toLowerCase())
      );

      const rawNotes = String(row.notes || '').trim();
      const parsedConcerns = rawNotes
        ? rawNotes
            .split('|')
            .map(s => s.trim().replace(/^\d+\.\s*/, '').trim())
            .filter(Boolean)
        : [];
      const concernsList = parsedConcerns.length > 0 ? parsedConcerns : ['General Inspection / Service'];

      const mappedParts: PartItem[] = [];
      if (Array.isArray(row.parts) && row.parts.length > 0) {
        row.parts.forEach((p, idx) => {
          mappedParts.push({
            id: p.id || `part_restored_${roId}_${idx}_${Date.now()}`,
            roId,
            partNumber: p.partNumber || 'TBD',
            description: p.partDescription || 'Ordered Part',
            quantity: 1,
            status: p.isPartsIn ? 'RECEIVED' : 'ORDERED',
            requestType: 'ORDER_NOW',
            orderedAt: p.orderDate || row.orderDate || row.roDate,
            estimatedArrival: p.currentEta || p.originalEta || 'Pending',
            vendor: 'Shop Supplier',
            roLineNumber: 1,
          });
        });
      } else if (row.partNumber?.trim() || row.partDescription?.trim()) {
        mappedParts.push({
          id: `part_restored_${roId}_0_${Date.now()}`,
          roId,
          partNumber: row.partNumber?.trim() || 'TBD',
          description: row.partDescription?.trim() || 'Ordered Part',
          quantity: 1,
          status: row.isPartsIn ? 'RECEIVED' : 'ORDERED',
          requestType: 'ORDER_NOW',
          orderedAt: row.orderDate || row.roDate,
          estimatedArrival: row.currentEta || row.originalEta || 'Pending',
          vendor: 'Shop Supplier',
          roLineNumber: 1,
        });
      }

      const roStatus = mapLogStatusToROStatus(row.status);
      const createdTs = row.createdAt || (row.roDate ? `${row.roDate}T12:00:00.000Z` : nowIso);

      return {
        id: roId,
        customerName: matchedCustomer?.name || standardCustName,
        customerPhone: matchedCustomer?.phone || '',
        vehicle: {
          year: vehYear,
          make: vehMake,
          model: vehModel,
          vin: isRealVin ? rawVin : '',
          mileage: vehMileage,
        },
        createdAt: createdTs,
        updatedAt: nowIso,
        advisorId: defaultAdvisor.id,
        advisorName: defaultAdvisor.name,
        techId: matchedTech?.id,
        techName: matchedTech?.name,
        dispatchedAt: matchedTech ? createdTs : undefined,
        waitingDiagnosisAt: matchedTech ? createdTs : undefined,
        bay: '',
        status: roStatus,
        isUrgent: false,
        isWaiter: false,
        isTaxExempt: Boolean(matchedCustomer?.isTaxExempt),
        taxExemptNumber: matchedCustomer?.taxExemptNumber || undefined,
        primaryConcern: concernsList[0],
        concerns: concernsList,
        concernPayTypes: concernsList.map(() => 'CUSTOMER_PAY' as ConcernPayType),
        concernTechIds: concernsList.map(() => matchedTech?.id),
        concernTechNames: concernsList.map(() => matchedTech?.name),
        parts: mappedParts,
        messages: [],
        history: [
          {
            id: `hist_restore_${roId}_${Date.now()}`,
            status: roStatus,
            updatedBy: currentUser.id,
            updatedByName: currentUser.name,
            userRole: currentUser.role,
            timestamp: nowIso,
            notes: `Restored from Service Manager Master RO & Parts Log (${row.status || 'Active'}).`,
          },
        ],
      };
    });

    await batchSyncRepairOrders(restoredROs);

    // Deduplicate by normalized ID so live onSnapshot + local update never double entries
    setRepairOrders(prev => {
      const byId = new Map<string, RepairOrder>();
      restoredROs.forEach(r => byId.set(r.id.trim().toUpperCase(), r));
      prev.forEach(r => {
        const key = r.id.trim().toUpperCase();
        if (!byId.has(key)) {
          byId.set(key, r);
        }
      });
      const merged = Array.from(byId.values());
      try {
        localStorage.removeItem(STORAGE_KEY_WIPE_PERFORMED);
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(merged));
        localStorage.setItem(STORAGE_KEY_ROS_BACKUP, JSON.stringify(merged));
      } catch {}
      return merged;
    });

    return { restoredCount: restoredROs.length, skippedCount };
  };

  const cleanupBulkRestoredROs = async (
    keepRoNumbers: string[]
  ): Promise<{ removedCount: number; keptCount: number }> => {
    const keepSet = new Set(keepRoNumbers.map(n => String(n || '').trim().toUpperCase()).filter(Boolean));
    const idsToDelete: string[] = [];
    const enrichedToSync: RepairOrder[] = [];
    const remainingROs: RepairOrder[] = [];

    for (const ro of repairOrders) {
      const isBulkRestored = Boolean(
        ro.history?.[0]?.notes?.startsWith('Restored from Service Manager Master RO & Parts Log')
      );
      const normId = ro.id.trim().toUpperCase();
      if (isBulkRestored && !keepSet.has(normId)) {
        idsToDelete.push(ro.id);
        continue;
      }

      // If kept RO was restored without phone/mileage, enrich from customers by VIN
      let nextRO = ro;
      if (isBulkRestored && keepSet.has(normId)) {
        const rawVin = String(ro.vehicle?.vin || '').trim().toUpperCase();
        if (rawVin) {
          const custMatch = customers.find(c =>
            c.vehicles?.some(v => v.vin?.trim().toUpperCase() === rawVin)
          );
          const vehMatch = custMatch?.vehicles?.find(v => v.vin?.trim().toUpperCase() === rawVin);
          if (custMatch && (!ro.customerPhone || !ro.vehicle?.mileage)) {
            nextRO = {
              ...ro,
              customerName: custMatch.name || ro.customerName,
              customerPhone: ro.customerPhone || custMatch.phone || '',
              vehicle: {
                ...ro.vehicle,
                year: ro.vehicle.year || vehMatch?.year || new Date().getFullYear(),
                make: (ro.vehicle.make && ro.vehicle.make !== 'Vehicle') ? ro.vehicle.make : (vehMatch?.make || ro.vehicle.make),
                model: ro.vehicle.model || vehMatch?.model || '',
                mileage: ro.vehicle.mileage || vehMatch?.mileage || 0,
              },
              isTaxExempt: ro.isTaxExempt || Boolean(custMatch.isTaxExempt),
              taxExemptNumber: ro.taxExemptNumber || custMatch.taxExemptNumber || undefined,
            };
            enrichedToSync.push(nextRO);
          }
        }
      }
      remainingROs.push(nextRO);
    }

    if (idsToDelete.length > 0) {
      await batchDeleteRepairOrders(idsToDelete);
    }
    if (enrichedToSync.length > 0) {
      await batchSyncRepairOrders(enrichedToSync);
    }

    // Deduplicate remaining list
    const deduped = Array.from(
      new Map(remainingROs.map(r => [r.id.trim().toUpperCase(), r])).values()
    );

    setRepairOrders(deduped);
    if (selectedROId && idsToDelete.includes(selectedROId)) {
      setSelectedROId(null);
    }
    try {
      localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(deduped));
      localStorage.setItem(STORAGE_KEY_ROS_BACKUP, JSON.stringify(deduped));
    } catch {}

    return {
      removedCount: idsToDelete.length,
      keptCount: deduped.length,
    };
  };

  // Sync a status change made in Service Manager Master RO & Parts Log (or Tech Quick Board)
  // onto the matching Repair Order on the Master Dashboard, if that RO# exists on the board.
  const syncROStatusFromMasterLog = useCallback((
    roNumber: string,
    masterStatus: ManagerLogStatus
  ): boolean => {
    const cleanRo = String(roNumber || '').trim();
    if (!cleanRo || !masterStatus) return false;

    const currentList = repairOrdersRef.current;
    const exactKey = cleanRo.toLowerCase();
    const targetRO =
      currentList.find(r => String(r.id || '').trim().toLowerCase() === exactKey) ||
      currentList.find(r => doRoNumbersMatch(r.id, cleanRo));

    if (!targetRO) return false;

    const mappedROStatus = mapMasterLogStatusToROStatus(masterStatus);
    if (targetRO.status === mappedROStatus) return false;

    const now = new Date().toISOString();
    let waitingDiagnosisAt = targetRO.waitingDiagnosisAt;
    let diagnosisStartedAt = targetRO.diagnosisStartedAt;

    if (mappedROStatus === 'WAITING_DIAGNOSTICS') {
      waitingDiagnosisAt = now;
    } else if (mappedROStatus === 'IN_DIAG' && !diagnosisStartedAt) {
      diagnosisStartedAt = now;
    }

    const changeSummary = `Status synced from Master Log: ${masterStatus}`;
    const historyItem: StatusHistory = {
      id: `hist_log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      status: mappedROStatus,
      updatedBy: currentUser?.id || 'system',
      updatedByName: currentUser?.name || 'Service Manager',
      userRole: currentUser?.role || 'SERVICE_MANAGER',
      timestamp: now,
      notes: `Status synced from Service Manager Master Log (${masterStatus})`,
    };

    const updatedRO: RepairOrder = {
      ...targetRO,
      status: mappedROStatus,
      waitingDiagnosisAt,
      diagnosisStartedAt,
      closedAt: undefined,
      isArchived: false,
      archivedAt: undefined,
      archivedBy: undefined,
      history: [...(targetRO.history || []), historyItem],
      updatedAt: now,
      lastChangeSummary: changeSummary,
    };

    setRepairOrders(prev => {
      const next = prev.map(ro => (ro.id === targetRO.id ? updatedRO : ro));
      repairOrdersRef.current = next;
      try {
        localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify(next));
        localStorage.setItem(STORAGE_KEY_ROS_BACKUP, JSON.stringify(next));
      } catch {
        // ignore localStorage errors
      }
      return next;
    });

    syncRepairOrder(updatedRO, { skipMasterLogStatusSync: true });
    recordROChange(targetRO.id, changeSummary);

    return true;
  }, [currentUser?.id, currentUser?.name, currentUser?.role, recordROChange]);

  const clearAllRepairOrders = () => {
    if (currentUser.role !== 'SERVICE_MANAGER') {
      alert('Permission Denied: Only the Service Manager has permission to clear repair orders.');
      return;
    }
    setRepairOrders([]);
    setNotifications([]);
    setSelectedROId(null);
    try {
      localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEY_ROS_BACKUP, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEY_WIPE_PERFORMED, 'true');
      localStorage.setItem(STORAGE_KEY_RO_PURGE_ALL, 'true');
    } catch {
      // ignore
    }
    clearAllROsFromFirestore();
    syncShopSettings({ cleanSlateInitialized: true, seededDemoData: false });
  };

  const loginWithCredentials = (emailOrId: string, passwordOrPin: string): { success: boolean; user?: User; message?: string } => {
    const search = emailOrId.trim().toLowerCase();
    const cred = passwordOrPin.trim();

    const found = users.find(u => 
      u.email.toLowerCase() === search || 
      u.id.toLowerCase() === search ||
      u.name.toLowerCase() === search ||
      (u.employeeNumber && u.employeeNumber.toLowerCase() === search) ||
      (u.employeeNumber && `#${u.employeeNumber.toLowerCase()}` === search)
    );

    if (!found) {
      return { success: false, message: 'No employee found with this name, employee #, or email.' };
    }

    const matchesPin = found.pin && found.pin === cred;
    const matchesDefault = cred === '1234' || cred === 'admin123' || cred === 'admin';

    if (!matchesPin && !matchesDefault) {
      return { success: false, message: 'Invalid Quick PIN code entered.' };
    }

    setCurrentUserState(found);
    setIsAuthenticated(true);
    try {
      localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(found));
      sessionStorage.setItem(STORAGE_KEY_SESSION_AUTH, 'true');
    } catch {
      // ignore
    }
    setIsLoginModalOpen(false);
    return { success: true, user: found };
  };

  const loginUser = (user: User, passwordOrPin: string): { success: boolean; message?: string } => {
    const cred = passwordOrPin.trim();
    const matchesPin = user.pin && user.pin === cred;
    const matchesDefault = cred === '1234' || cred === 'admin123' || cred === 'admin';

    if (!matchesPin && !matchesDefault) {
      return { success: false, message: 'Invalid Quick PIN code entered.' };
    }

    setCurrentUserState(user);
    setIsAuthenticated(true);
    try {
      localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(user));
      sessionStorage.setItem(STORAGE_KEY_SESSION_AUTH, 'true');
    } catch {
      // ignore
    }
    setIsLoginModalOpen(false);
    return { success: true };
  };

  const lockWorkstation = () => {
    setIsAuthenticated(false);
    setIsProfitLedgerUnlocked(false);
    setIsEmployeeProfitabilityOpen(false);
    try {
      sessionStorage.removeItem(STORAGE_KEY_SESSION_AUTH);
    } catch {
      // ignore
    }
    setIsLoginModalOpen(false);
  };

  const logout = () => {
    lockWorkstation();
  };

  const completeInitialSetup = (config: {
    shopName: string;
    manager: {
      name: string;
      email: string;
      employeeNumber?: string;
      password?: string;
      pin?: string;
      title?: string;
      phone?: string;
    };
    initialUsers: User[];
    startWithEmptyROs: boolean;
  }) => {
    const trimmedShop = config.shopName.trim() || 'Woolwine CDJR';
    setShopName(trimmedShop);

    const managerUser: User = {
      id: `usr_mgr_${Date.now()}`,
      name: config.manager.name.trim() || 'Service Manager',
      employeeNumber: config.manager.employeeNumber?.trim() || undefined,
      email: config.manager.email.trim().toLowerCase() || 'manager@woolwinecdjr.com',
      pin: config.manager.pin?.trim() || '1234',
      role: 'SERVICE_MANAGER',
      title: config.manager.title?.trim() || 'Service Director / General Manager',
      phone: config.manager.phone?.trim() || '',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    };

    const otherUsers = config.initialUsers.filter(u => u.role !== 'SERVICE_MANAGER' && u.email !== managerUser.email);
    const finalUsers = [managerUser, ...otherUsers].map((u) => ({
      ...u,
      employeeNumber: (u.employeeNumber && u.employeeNumber.trim()) ? u.employeeNumber.trim() : undefined,
      phone: (u.phone || '').trim(),
      certificationLevel: (u.certificationLevel || '').trim(),
      bayNumber: (u.bayNumber || u.certificationLevel || '').trim(),
      pin: u.pin || '1234',
    }));

    setUsers(finalUsers);
    try {
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(finalUsers));
      sessionStorage.setItem(STORAGE_KEY_SESSION_AUTH, 'true');
    } catch {
      // ignore
    }
    finalUsers.forEach(u => syncUser(u));

    setCurrentUserState(managerUser);
    setIsAuthenticated(true);

    if (config.startWithEmptyROs) {
      clearAllRepairOrders();
      try {
        localStorage.setItem(STORAGE_KEY_WIPE_PERFORMED, 'true');
      } catch {
        // ignore
      }
    } else {
      try {
        localStorage.removeItem(STORAGE_KEY_WIPE_PERFORMED);
      } catch {
        // ignore
      }
      setRepairOrders(INITIAL_REPAIR_ORDERS);
      INITIAL_REPAIR_ORDERS.forEach(ro => syncRepairOrder(ro));
    }

    setIsInitialSetupCompleted(true);
    setIsSetupWizardOpen(false);

    syncShopSettings({
      shopName: trimmedShop,
      isSetupCompleted: true,
      cleanSlateInitialized: config.startWithEmptyROs,
      seededDemoData: !config.startWithEmptyROs,
    });
  };

  const resetAllDataToCleanSlateHandler = () => {
    const cleanManager: User = {
      id: `usr_mgr_${Date.now()}`,
      name: 'Service Manager',
      employeeNumber: undefined,
      email: 'admin@precisionauto.com',
      pin: '1234',
      role: 'SERVICE_MANAGER',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
      title: 'Service Manager',
      phone: '',
    };

    setUsers([cleanManager]);
    setCurrentUserState(cleanManager);
    setRepairOrders([]);
    setNotifications([]);
    setAppointments([]);
    setSelectedROId(null);
    setShopNameState('My Service Department');
    setIsInitialSetupCompleted(false);
    setIsSetupWizardOpen(true);

    try {
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify([cleanManager]));
      localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(cleanManager));
      localStorage.setItem(STORAGE_KEY_ROS, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEY_APPOINTMENTS, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEY_SHOP_NAME, 'My Service Department');
      localStorage.setItem(STORAGE_KEY_SETUP_DONE, 'false');
      localStorage.setItem(STORAGE_KEY_WIPE_PERFORMED, 'true');
    } catch {
      // ignore
    }

    resetAllDataToCleanSlate(cleanManager, 'My Service Department');
  };

  const resetToDemoData = () => {
    setUsers(INITIAL_USERS);
    INITIAL_USERS.forEach(u => syncUser(u));

    setRepairOrders([]);
    clearAllROsFromFirestore();
    syncShopSettings({ cleanSlateInitialized: true, seededDemoData: false });
  };

  const getFilteredROs = (): RepairOrder[] => {
    if (currentUser.role === 'SERVICE_MANAGER') {
      return repairOrders;
    }
    if (currentUser.role === 'PARTS_SPECIALIST') {
      return repairOrders;
    }
    if (currentUser.role === 'SERVICE_ADVISOR') {
      return repairOrders.filter(ro => ro.advisorId === currentUser.id);
    }
    if (currentUser.role === 'TECHNICIAN') {
      return repairOrders.filter(ro => ro.techId === currentUser.id || ro.concernTechIds?.includes(currentUser.id));
    }
    return repairOrders;
  };

  return (
    <AppContext.Provider
      value={{
        shopName,
        setShopName,
        isInitialSetupCompleted,
        setIsInitialSetupCompleted,
        isSetupWizardOpen,
        setIsSetupWizardOpen,
        isCloudSynced,
        completeInitialSetup,
        currentUser,
        users,
        repairOrders,
        customers,
        notifications,
        selectedRO,
        isNewROModalOpen,
        isLoginModalOpen,
        isStaffManagementOpen,
        isTimeCardCalculatorOpen,
        isCustomerDirectoryOpen,
        quotes,
        isQuoteBuilderOpen,
        setIsQuoteBuilderOpen,
        activeQuoteBuilderId,
        setActiveQuoteBuilderId,
        openQuoteBuilder,
        closeQuoteBuilder,
        createStandaloneQuote,
        updateStandaloneQuote,
        deleteStandaloneQuote,
        convertQuoteToRepairOrder,
        managerViewSection,
        setManagerViewSection,
        prefilledCustomerForNewRO,
        isSoundEnabled,
        pushPermission,
        isAuthenticated,
        setIsAuthenticated,
        setCurrentUser,
        setSelectedRO,
        openROWithTab,
        selectedROModalTab,
        setSelectedROModalTab,
        setIsNewROModalOpen,
        setIsLoginModalOpen,
        setIsStaffManagementOpen,
        setIsTimeCardCalculatorOpen,
        setIsCustomerDirectoryOpen,
        setPrefilledCustomerForNewRO,
        saveCustomer,
        deleteCustomer,
        mergeCustomers,
        consolidateWoolwineAccounts,
        toggleSound,
        requestPushPermission,
        addUser,
        updateUser,
        removeUser,
        loginWithCredentials,
        loginUser,
        logout,
        lockWorkstation,
        updateROStatus,
        startDiagnosis,
        dispatchRO,
        reassignServiceWriter,
        sendMessage,
        markROMessagesAsRead,
        addPartOrder,
        addMultiplePartOrders,
        updatePartStatus,
        updatePartItem,
        markAllPartsOrderedOnRO,
        dismissPartsOrderAlert,
        deletePartItem,
        createRepairOrder,
        markNotificationRead,
        markAllNotificationsRead,
        triggerNotification,
        deleteRepairOrder,
        updateRepairOrderId,
        updateRepairOrderDetails,
        updateOutMileage,
        addRepairOrderConcern,
        toggleCustomerTaxExempt,
        addVehiclePhoto,
        deleteVehiclePhoto,
        addLinePhoto,
        deleteLinePhoto,
        updateLinePhotoCaption,
        updateTechCauseAndCorrection,
        updateConcernPayType,
        updateConcernTech,
        updateConcernStatus,
        updateRepairOrderConcernText,
        deleteRepairOrderConcern,
        logCustomerContact,
        clearAllRepairOrders,
        resetAllDataToCleanSlateHandler,
        resetToDemoData,
        getFilteredROs,
        shopMessages,
        isChatBoxOpen,
        setIsChatBoxOpen,
        selectedChatRecipientId,
        setSelectedChatRecipientId,
        openDirectChat,
        openShopChat,
        sendShopChatMessage,
        unreadShopMessages,
        unreadShopCount,
        latestUnreadShopMessage,
        unreadCountBySender,
        markShopMessagesAsRead,
        deleteShopMessage,
        addRecommendedService,
        updateRecommendedService,
        deleteRecommendedService,
        updateRecommendedServiceStatus,
        inspectionChecklist,
        updateInspectionChecklist,
        resetInspectionChecklistToDefaults,
        setInspectionItemResult,
        passAllInspectionItems,
        resetROInspection,
        activeQuoteRO,
        openQuoteModal,
        closeQuoteModal,
        saveRepairQuote,
        updateLineLaborHours,
        updateQuoteStatus,
        clockInToRO,
        clockOutOfRO,
        addManualTimePunch,
        updateTimePunch,
        deleteTimePunch,
        activeWarrantyPrintRO,
        openWarrantyPrintModal,
        closeWarrantyPrintModal,
        activeQuotePrintRO,
        openQuotePrintModal,
        closeQuotePrintModal,
        activeRoleView,
        setActiveRoleView,
        staffLeaveEntries,
        addStaffLeaveEntry,
        updateStaffLeaveEntry,
        deleteStaffLeaveEntry,
        isStaffCalendarOpen,
        setIsStaffCalendarOpen,
        appointments,
        addAppointment,
        updateAppointment,
        deleteAppointment,
        clearAllAppointments,
        checkInAppointment,
        convertAppointmentToRO,
        isAppointmentCalendarOpen,
        setIsAppointmentCalendarOpen,
        roChangeAlerts,
        roChangeAlertsList,
        unreadROChangesCount,
        hasROChange,
        clearROChangeAlert,
        clearAllROChangeAlerts,
        recordROChange,
        isArchivedROsModalOpen,
        setIsArchivedROsModalOpen,
        openArchivedROsModal,
        closeArchivedROsModal,
        archiveRepairOrder,
        unarchiveRepairOrder,
        setROStickyNote,
        removeROStickyNote,
        isStickyNoteModalOpen,
        stickyNoteModalROId,
        openStickyNoteModal,
        closeStickyNoteModal,
        specialParts,
        addSpecialPart,
        updateSpecialPart,
        deleteSpecialPart,
        isSpecialPartsModalOpen,
        setIsSpecialPartsModalOpen,
        openSpecialPartsModal,
        closeSpecialPartsModal,
        importantNumbers,
        addImportantNumber,
        updateImportantNumber,
        deleteImportantNumber,
        isImportantNumbersModalOpen,
        setIsImportantNumbersModalOpen,
        openImportantNumbersModal,
        closeImportantNumbersModal,
        managerPasswords,
        addManagerPassword,
        updateManagerPassword,
        deleteManagerPassword,
        isManagerPasswordsModalOpen,
        setIsManagerPasswordsModalOpen,
        openManagerPasswordsModal,
        closeManagerPasswordsModal,
        recallWaitingList,
        addRecallWaitingEntry,
        updateRecallWaitingEntry,
        deleteRecallWaitingEntry,
        markRecallCustomerCalled,
        isRecallWaitingModalOpen,
        setIsRecallWaitingModalOpen,
        openRecallWaitingModal,
        closeRecallWaitingModal,
        internalExtensions,
        addInternalExtension,
        updateInternalExtension,
        deleteInternalExtension,
        isInternalExtensionModalOpen,
        setIsInternalExtensionModalOpen,
        openInternalExtensionModal,
        closeInternalExtensionModal,
        isEmployeeProfitabilityOpen,
        setIsEmployeeProfitabilityOpen,
        openEmployeeProfitability,
        closeEmployeeProfitability,
        isProfitLedgerPasswordModalOpen,
        setIsProfitLedgerPasswordModalOpen,
        openProfitLedgerPasswordModal,
        closeProfitLedgerPasswordModal,
        isProfitLedgerUnlocked,
        setIsProfitLedgerUnlocked,
        profitLedgerPassword,
        updateProfitLedgerPassword,
        verifyProfitLedgerPassword,
        requestOpenProfitLedger,
        lockProfitLedger,
        fetchMasterLogEntries,
        restoreRepairOrdersFromMasterLog,
        cleanupBulkRestoredROs,
        syncROStatusFromMasterLog,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
