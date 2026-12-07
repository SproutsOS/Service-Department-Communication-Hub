import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Plus,
  FileText,
  User,
  Car,
  Clock,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  RefreshCw,
  Hash,
  Trash2,
  Wrench,
  ShieldCheck,
  Users,
  Archive,
  Pencil
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { decodeVin } from '../utils/vinDecoder';
import { ConcernPayType, Customer } from '../types';
import { CustomerVehiclesModal } from './CustomerVehiclesModal';
import { isWoolwineVehicle } from '../utils/cadenceUtils';

export const NewROModal: React.FC = () => {
  const {
    isNewROModalOpen,
    setIsNewROModalOpen,
    createRepairOrder,
    users,
    currentUser,
    setSelectedRO,
    repairOrders,
    customers,
    prefilledCustomerForNewRO,
    setPrefilledCustomerForNewRO
  } = useApp();

  // Next suggested RO number based on current orders
  const nextSuggestedRoNumber = useMemo(() => {
    const maxRoNum = repairOrders.reduce((max, ro) => {
      const match = ro.id.match(/\d+/);
      const num = match ? parseInt(match[0], 10) : 0;
      return num > max ? num : max;
    }, 10488);
    return `RO-${maxRoNum + 1}`;
  }, [repairOrders]);

  const [roNumber, setRoNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [taxExemptNumber, setTaxExemptNumber] = useState('');
  const [year, setYear] = useState<number | string>('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [vin, setVin] = useState('');
  const [mileage, setMileage] = useState<number | string>('');
  const [showManualVehicleFields, setShowManualVehicleFields] = useState(false);
  const [concerns, setConcerns] = useState<string[]>(['']);
  const [concernPayTypes, setConcernPayTypes] = useState<ConcernPayType[]>(['CUSTOMER_PAY']);
  const [concernTechIds, setConcernTechIds] = useState<string[]>(['']);
  const [techId, setTechId] = useState('');
  const [isUrgent, setIsUrgent] = useState(false);
  const [isWaiter, setIsWaiter] = useState(false);
  const [isTaxExempt, setIsTaxExempt] = useState(false);
  const [isCustomerVehiclesModalOpen, setIsCustomerVehiclesModalOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Auto-VIN Decoding state
  const [isDecodingVin, setIsDecodingVin] = useState(false);
  const [vinDecodedMsg, setVinDecodedMsg] = useState<string | null>(null);
  const [vinError, setVinError] = useState<string | null>(null);
  const decodeAbortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Initialize all fields or pre-populate from Customer Cloud Directory
  useEffect(() => {
    if (isNewROModalOpen) {
      if (prefilledCustomerForNewRO) {
        setRoNumber('');
        setCustomerName(prefilledCustomerForNewRO.name || '');
        setCustomerPhone(prefilledCustomerForNewRO.phone || '');
        setIsTaxExempt(!!prefilledCustomerForNewRO.isTaxExempt);
        setTaxExemptNumber(prefilledCustomerForNewRO.taxExemptNumber || '');
        setSelectedCustomerId(prefilledCustomerForNewRO.id);

        const firstVeh = prefilledCustomerForNewRO.vehicles?.[0];
        if (firstVeh) {
          setYear(firstVeh.year || '');
          setMake(firstVeh.make || '');
          setModel(firstVeh.model || '');
          setVin(firstVeh.vin || '');
          setMileage('');
          setVinDecodedMsg(null);
        } else {
          setYear('');
          setMake('');
          setModel('');
          setVin('');
          setMileage('');
          setVinDecodedMsg(null);
        }
        setPrefilledCustomerForNewRO(null);
      } else {
        setRoNumber('');
        setCustomerName('');
        setCustomerPhone('');
        setSelectedCustomerId(null);
        setTaxExemptNumber('');
        setYear('');
        setMake('');
        setModel('');
        setVin('');
        setMileage('');
        setVinDecodedMsg(null);
      }

      setShowManualVehicleFields(false);
      setConcerns(['']);
      setConcernTechIds(['']);
      setTechId('');
      setIsUrgent(false);
      setIsWaiter(false);
      setVinError(null);
      setSubmitError(null);
      setConcernPayTypes(['CUSTOMER_PAY']);

      // Auto-focus the first input field on modal open
      setTimeout(() => {
        const first = document.getElementById('new-ro-number-input') as HTMLInputElement | null;
        if (first) {
          first.focus();
          first.select();
        }
      }, 100);
    }
  }, [isNewROModalOpen, prefilledCustomerForNewRO, setPrefilledCustomerForNewRO]);

  // Duplicate / Previously Used RO check
  const cleanedRoNumber = roNumber.trim().toUpperCase();
  const existingUsedRO = useMemo(() => {
    if (!cleanedRoNumber) return null;
    const cleanNum = cleanedRoNumber.replace(/[^A-Z0-9]/g, '');
    const cleanDigits = cleanedRoNumber.replace(/\D/g, '');

    return (
      repairOrders.find(ro => {
        const roIdUpper = ro.id.trim().toUpperCase();
        const roNum = roIdUpper.replace(/[^A-Z0-9]/g, '');
        const roDigits = roIdUpper.replace(/\D/g, '');

        if (roIdUpper === cleanedRoNumber) return true;
        if (cleanNum && roNum === cleanNum) return true;
        if (cleanDigits && roDigits && cleanDigits.length >= 3 && cleanDigits === roDigits) return true;
        return false;
      }) || null
    );
  }, [cleanedRoNumber, repairOrders]);

  const isDuplicateRo = Boolean(existingUsedRO);

  // Cloud customer search matches
  const matchedCustomers = useMemo(() => {
    if (!customerName.trim() && !customerPhone.trim()) return [];
    const nameQuery = customerName.trim().toLowerCase();
    const phoneDigits = customerPhone.replace(/\D/g, '');

    return customers
      .filter(c => {
        const matchName = nameQuery.length >= 2 && c.name?.toLowerCase().includes(nameQuery);
        const matchPhone = phoneDigits.length >= 3 && c.phone?.replace(/\D/g, '').includes(phoneDigits);
        return matchName || matchPhone;
      })
      .slice(0, 5);
  }, [customers, customerName, customerPhone]);

  // Selected customer saved vehicles in cloud
  const activeCustomerRecord = useMemo(() => {
    if (selectedCustomerId) {
      return customers.find(c => c.id === selectedCustomerId) || null;
    }
    const cleanPhone = customerPhone.replace(/\D/g, '');
    if (cleanPhone.length >= 7) {
      const match = customers.find(c => c.phone?.replace(/\D/g, '') === cleanPhone);
      if (match) return match;
    }
    const cleanName = customerName.trim().toLowerCase();
    if (cleanName.length >= 3) {
      const match = customers.find(c => c.name?.trim().toLowerCase() === cleanName);
      if (match) return match;
    }
    return null;
  }, [customers, selectedCustomerId, customerPhone, customerName]);

  const handleSelectMatchedCustomer = (cust: Customer) => {
    setSelectedCustomerId(cust.id);
    setCustomerName(cust.name);
    setCustomerPhone(cust.phone || '');
    setIsTaxExempt(!!cust.isTaxExempt);
    setTaxExemptNumber(cust.taxExemptNumber || '');
    setShowCustomerDropdown(false);

    const isWoolwine = isWoolwineVehicle(cust.name);
    if (!isWoolwine && cust.vehicles && cust.vehicles.length >= 1) {
      const veh = cust.vehicles[0];
      setYear(veh.year || '');
      setMake(veh.make || '');
      setModel(veh.model || '');
      setVin(veh.vin || '');
      setMileage('');
      setVinDecodedMsg(null);
    }
  };

  const handleConcernChange = (index: number, val: string) => {
    setConcerns(prev => {
      const next = [...prev];
      next[index] = val;
      return next;
    });
  };

  const handleAddConcern = (
    initialText = '',
    payType: ConcernPayType = 'CUSTOMER_PAY',
    assignedTechId = ''
  ) => {
    setConcerns(prev => [...prev, initialText]);
    setConcernPayTypes(prev => [...prev, payType]);
    setConcernTechIds(prev => [...prev, assignedTechId]);
  };

  const handleRemoveConcern = (index: number) => {
    setConcerns(prev => {
      if (prev.length <= 1) return [''];
      return prev.filter((_, i) => i !== index);
    });
    setConcernPayTypes(prev => {
      if (prev.length <= 1) return ['CUSTOMER_PAY'];
      return prev.filter((_, i) => i !== index);
    });
    setConcernTechIds(prev => {
      if (prev.length <= 1) return [''];
      return prev.filter((_, i) => i !== index);
    });
  };

  const handlePayTypeChange = (index: number, payType: ConcernPayType) => {
    setConcernPayTypes(prev => {
      const next = [...prev];
      next[index] = payType;
      return next;
    });
  };

  const handleConcernTechChange = (index: number, tId: string) => {
    setConcernTechIds(prev => {
      const next = [...prev];
      next[index] = tId;
      return next;
    });
  };

  // Function to execute VIN lookup
  const runVinDecode = async (inputVin: string, isManual = false) => {
    const cleanVin = inputVin.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanVin.length < 10) {
      if (isManual) setVinError('VIN must be at least 10 characters');
      return;
    }

    if (decodeAbortRef.current) {
      decodeAbortRef.current.abort();
    }
    decodeAbortRef.current = new AbortController();

    setIsDecodingVin(true);
    setVinError(null);
    setVinDecodedMsg(null);

    try {
      const result = await decodeVin(cleanVin, decodeAbortRef.current.signal);
      if (result.success) {
        if (result.year) setYear(result.year);
        if (result.make) setMake(result.make);
        if (result.model) setModel(result.model);

        const summary = [result.year, result.make, result.model].filter(Boolean).join(' ');
        setVinDecodedMsg(summary || 'Decoded successfully');
      } else if (isManual || cleanVin.length === 17) {
        setVinError(result.error || 'Could not decode VIN');
        setShowManualVehicleFields(true);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setVinError('Error decoding VIN');
        setShowManualVehicleFields(true);
      }
    } finally {
      setIsDecodingVin(false);
    }
  };

  const handleVinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    setVin(rawVal);
    setVinDecodedMsg(null);
    setVinError(null);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    if (rawVal.length === 17) {
      runVinDecode(rawVal, false);
    } else if (rawVal.length >= 10) {
      debounceTimerRef.current = setTimeout(() => {
        runVinDecode(rawVal, false);
      }, 500);
    }
  };

  if (!isNewROModalOpen) return null;

  const technicians = users.filter(u => u.role === 'TECHNICIAN' && !u.isDeactivated);
  const validConcerns = concerns.map(c => c.trim()).filter(Boolean);
  const hasValidConcern = validConcerns.length > 0;
  const decodedVehicleSummary = [year, make, model].filter(Boolean).join(' ');

  // Allows pressing Enter to advance from one field to the next (Shift+Enter to go backwards)
  const handleFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter') return;

    const target = e.target as HTMLElement;
    if (!target) return;

    if (target.tagName === 'BUTTON') {
      return;
    }

    if (target.tagName === 'TEXTAREA' && e.shiftKey) {
      return;
    }

    e.preventDefault();

    if (target.id === 'new-ro-customer-name-input' || target.id === 'new-ro-customer-phone-input') {
      setShowCustomerDropdown(false);
    }

    if (target.id === 'new-ro-vin-input' && vin.trim().length >= 10) {
      runVinDecode(vin, false);
    }

    const form = e.currentTarget;
    if (!e.shiftKey && target.id === 'new-ro-vin-input') {
      const mileageInput = form.querySelector<HTMLElement>('#new-ro-mileage-input');
      if (mileageInput) {
        mileageInput.focus();
        if (mileageInput instanceof HTMLInputElement) mileageInput.select?.();
        return;
      }
    }

    const elements = Array.from(
      form.querySelectorAll<HTMLElement>('[data-ro-enter-flow="true"]')
    ).filter(el => el.offsetParent !== null && !el.hasAttribute('disabled'));

    const currentIndex = elements.indexOf(target);
    if (currentIndex === -1) return;

    const isShift = e.shiftKey;
    const nextIndex = isShift ? currentIndex - 1 : currentIndex + 1;

    if (nextIndex >= 0 && nextIndex < elements.length) {
      const nextElement = elements[nextIndex];
      nextElement.focus();
      if (nextElement instanceof HTMLInputElement || nextElement instanceof HTMLTextAreaElement) {
        nextElement.select?.();
      }
    } else if (!isShift && nextIndex >= elements.length) {
      const submitBtn = document.getElementById('submit-new-ro-btn');
      if (submitBtn && !submitBtn.hasAttribute('disabled')) {
        submitBtn.focus();
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (isDuplicateRo && existingUsedRO) {
      setSubmitError(
        `Repair Order #${existingUsedRO.id} has already been used for ${existingUsedRO.customerName}. Please enter a unique RO number.`
      );
      return;
    }
    if (!customerName.trim() || !hasValidConcern || isDuplicateRo) return;

    const resolvedAdvisorId =
      currentUser.role === 'SERVICE_ADVISOR' || currentUser.role === 'SERVICE_MANAGER'
        ? currentUser.id
        : users.find(u => u.role === 'SERVICE_ADVISOR')?.id || currentUser.id;

    const resolvedTechId = concernTechIds.find(Boolean) || undefined;

    const newROId = createRepairOrder({
      roNumber: cleanedRoNumber || undefined,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      vehicle: {
        year: year ? Number(year) : new Date().getFullYear(),
        make: make.trim() || 'Vehicle',
        model: model.trim() || '',
        vin: vin.trim(),
        mileage: mileage ? Number(mileage) : 0,
      },
      primaryConcern: validConcerns[0],
      concerns: validConcerns,
      concernPayTypes: validConcerns.map((_, i) => concernPayTypes[i] || 'CUSTOMER_PAY'),
      concernTechIds: validConcerns.map((_, i) => concernTechIds[i] || resolvedTechId || undefined),
      concernTechNames: validConcerns.map((_, i) => {
        const tId = concernTechIds[i] || resolvedTechId;
        return tId ? users.find(u => u.id === tId)?.name : undefined;
      }),
      advisorId: resolvedAdvisorId,
      techId: resolvedTechId,
      isUrgent,
      isWaiter,
      isTaxExempt,
      taxExemptNumber: isTaxExempt ? taxExemptNumber.trim() || undefined : undefined,
    });

    setIsNewROModalOpen(false);
    setConcerns(['']);
    setConcernPayTypes(['CUSTOMER_PAY']);

    setTimeout(() => {
      const created = repairOrders.find(r => r.id === newROId);
      if (created) setSelectedRO(created);
    }, 100);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
      <div
        id="new-ro-modal"
        className="bg-white rounded-xl shadow-2xl border-2 border-slate-400 max-w-5xl w-full max-h-[94vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-300 flex items-center justify-between bg-slate-50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-sm">
              <Plus className="w-5 h-5" />
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Create New Repair Order
              </h2>
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200">
                Enter ↵ jumps between boxes
              </span>
            </div>
          </div>
          <button
            id="close-new-ro-modal-btn"
            type="button"
            onClick={() => setIsNewROModalOpen(false)}
            className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body — Clean 2-Column Layout */}
        <form
          onSubmit={handleSubmit}
          onKeyDown={handleFormKeyDown}
          className="flex-1 flex flex-col overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {submitError && (
              <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-300 text-xs font-bold text-red-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* LEFT COLUMN: RO #, Customer, Vehicle (5 cols) */}
              <div className="lg:col-span-5 space-y-3.5">
                {/* Repair Order # Box */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-300">
                  <label
                    htmlFor="new-ro-number-input"
                    className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5 mb-2"
                  >
                    <Hash className="w-3.5 h-3.5 text-blue-600" />
                    <span>Repair Order #</span>
                  </label>
                  <input
                    id="new-ro-number-input"
                    data-ro-enter-flow="true"
                    type="text"
                    placeholder="Enter Repair Order # (e.g. 37933)"
                    value={roNumber}
                    onChange={e => setRoNumber(e.target.value)}
                    className={`w-full text-xs font-mono font-bold px-3 py-2.5 border-2 rounded-lg focus:ring-2 focus:outline-none uppercase bg-white shadow-xs ${
                      isDuplicateRo
                        ? 'border-red-500 focus:ring-red-400 text-red-700 bg-red-50/50'
                        : 'border-slate-600 focus:border-blue-600 focus:ring-blue-500/20 text-slate-900'
                    }`}
                  />

                  {isDuplicateRo && existingUsedRO && (
                    <div className="mt-2 p-2.5 bg-red-50 border border-red-400 rounded-lg text-xs space-y-1.5 animate-in fade-in duration-150">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 font-black text-red-950">
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                          <span>RO #{existingUsedRO.id} already exists!</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsNewROModalOpen(false);
                            setSelectedRO(existingUsedRO);
                          }}
                          className="px-2 py-0.5 bg-red-100 hover:bg-red-200 text-red-900 rounded font-bold text-[11px] cursor-pointer border border-red-300"
                        >
                          View RO →
                        </button>
                      </div>
                      <div className="text-[11px] text-red-900">
                        {existingUsedRO.customerName} — {existingUsedRO.vehicle.year}{' '}
                        {existingUsedRO.vehicle.make} {existingUsedRO.vehicle.model}
                      </div>
                      {nextSuggestedRoNumber && (
                        <div className="flex items-center justify-between text-[11px] text-red-900 pt-1 border-t border-red-200">
                          <span>Use next number?</span>
                          <button
                            type="button"
                            onClick={() => setRoNumber(nextSuggestedRoNumber)}
                            className="font-bold text-blue-700 hover:text-blue-900 underline cursor-pointer"
                          >
                            Use {nextSuggestedRoNumber}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Customer Information */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-300 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-blue-600" /> Customer
                      </h3>
                      {activeCustomerRecord && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full">
                          <CheckCircle2 className="w-3 h-3 text-blue-600" />
                          <span>{activeCustomerRecord.totalVisits || 0} Visits</span>
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      id="new-ro-tax-exempt-btn"
                      onClick={() => setIsTaxExempt(!isTaxExempt)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold transition-all cursor-pointer border ${
                        isTaxExempt
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white hover:bg-emerald-50 text-slate-600 border-slate-300'
                      }`}
                      title="Toggle 0% Tax Exempt status"
                    >
                      <ShieldCheck className={`w-3 h-3 ${isTaxExempt ? 'text-white' : 'text-slate-400'}`} />
                      <span>{isTaxExempt ? 'Tax Exempt ✓' : 'Tax Exempt'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 relative">
                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1">
                        Customer Name *
                      </label>
                      <input
                        id="new-ro-customer-name-input"
                        data-ro-enter-flow="true"
                        type="text"
                        required
                        placeholder="Customer name"
                        value={customerName}
                        onFocus={() => setShowCustomerDropdown(true)}
                        onChange={e => {
                          setCustomerName(e.target.value);
                          setShowCustomerDropdown(true);
                        }}
                        className="w-full text-xs px-3 py-2 border-2 border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none text-slate-900 bg-white font-medium"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1">
                        Phone Number
                      </label>
                      <input
                        id="new-ro-customer-phone-input"
                        data-ro-enter-flow="true"
                        type="tel"
                        placeholder="Phone number"
                        value={customerPhone}
                        onFocus={() => setShowCustomerDropdown(true)}
                        onChange={e => {
                          setCustomerPhone(e.target.value);
                          setShowCustomerDropdown(true);
                        }}
                        className="w-full text-xs px-3 py-2 border-2 border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none text-slate-900 bg-white font-medium font-mono"
                      />
                    </div>

                    {/* Cloud Auto-complete Suggestions Dropdown */}
                    {showCustomerDropdown && matchedCustomers.length > 0 && (
                      <div className="absolute top-full left-0 right-0 z-30 mt-1 bg-white border-2 border-blue-400 rounded-xl shadow-xl overflow-hidden divide-y divide-slate-100">
                        <div className="bg-blue-50 px-3 py-1.5 text-[11px] font-bold text-blue-900 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-blue-600" />
                            <span>Saved Customers (Click to fill)</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowCustomerDropdown(false)}
                            className="text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {matchedCustomers.map(cust => (
                          <div
                            key={cust.id}
                            onClick={() => handleSelectMatchedCustomer(cust)}
                            className="p-2 hover:bg-blue-50/70 cursor-pointer flex items-center justify-between text-left transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-slate-900">{cust.name}</span>
                                {cust.isTaxExempt && (
                                  <span className="text-[9px] font-extrabold bg-emerald-100 text-emerald-800 px-1.5 rounded border border-emerald-300">
                                    0% Tax
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 truncate">
                                {cust.phone && <span className="font-mono font-semibold mr-2">{cust.phone}</span>}
                                {!isWoolwineVehicle(cust.name) && cust.vehicles && cust.vehicles.length > 0 && (
                                  <span>
                                    {cust.vehicles[0].year} {cust.vehicles[0].make} {cust.vehicles[0].model}
                                  </span>
                                )}
                              </div>
                            </div>
                            <span className="text-[11px] font-bold text-blue-600 bg-white px-2 py-0.5 rounded border border-blue-200 shrink-0 ml-2">
                              Select
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {isTaxExempt && (
                    <input
                      id="new-ro-tax-exempt-input"
                      data-ro-enter-flow="true"
                      type="text"
                      placeholder="Tax Exemption Permit / Certificate # (optional)"
                      value={taxExemptNumber}
                      onChange={e => setTaxExemptNumber(e.target.value)}
                      className="w-full text-xs px-2.5 py-1.5 border border-emerald-400 bg-white rounded-md text-slate-900 font-mono"
                    />
                  )}

                  {/* Saved Vehicles quick strip */}
                  {activeCustomerRecord &&
                    activeCustomerRecord.vehicles &&
                    activeCustomerRecord.vehicles.length > 0 &&
                    (() => {
                      const isWoolwineRecord =
                        isWoolwineVehicle(activeCustomerRecord.name) || isWoolwineVehicle(customerName);
                      if (isWoolwineRecord) {
                        return (
                          <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-600 font-medium flex items-center gap-1">
                              <Archive className="w-3.5 h-3.5 text-slate-400" />
                              Dealership Inventory ({activeCustomerRecord.vehicles.length} archived)
                            </span>
                            <button
                              type="button"
                              onClick={() => setIsCustomerVehiclesModalOpen(true)}
                              className="font-bold text-blue-700 hover:underline cursor-pointer"
                            >
                              Browse
                            </button>
                          </div>
                        );
                      }

                      return (
                        <div className="pt-2 border-t border-slate-200 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-slate-700">
                              Saved Vehicles ({activeCustomerRecord.vehicles.length})
                            </span>
                            {activeCustomerRecord.vehicles.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setIsCustomerVehiclesModalOpen(true)}
                                className="font-bold text-blue-700 hover:underline cursor-pointer"
                              >
                                View All →
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {activeCustomerRecord.vehicles.slice(0, 3).map((v, idx) => {
                              const isCurrent = vin && v.vin && vin.toUpperCase() === v.vin.toUpperCase();
                              return (
                                <button
                                  key={v.vin || idx}
                                  type="button"
                                  onClick={() => {
                                    setYear(v.year || '');
                                    setMake(v.make || '');
                                    setModel(v.model || '');
                                    setVin(v.vin || '');
                                    setMileage('');
                                    setVinDecodedMsg(null);
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer border ${
                                    isCurrent
                                      ? 'bg-blue-600 text-white border-blue-700'
                                      : 'bg-white hover:bg-blue-50 text-slate-800 border-slate-300'
                                  }`}
                                >
                                  <Car className="w-3 h-3" />
                                  <span>
                                    {v.year} {v.make} {v.model}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                </div>

                {/* Vehicle: VIN + Mileage + Decoded Year/Make/Model display */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-300 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Car className="w-3.5 h-3.5 text-blue-600" /> Vehicle
                    </h3>
                    <div className="flex items-center gap-2">
                      {vin.trim().length >= 10 && (
                        <button
                          type="button"
                          onClick={() => runVinDecode(vin, true)}
                          disabled={isDecodingVin}
                          className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer flex items-center gap-1 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${isDecodingVin ? 'animate-spin' : ''}`} />
                          Decode
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowManualVehicleFields(v => !v)}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer flex items-center gap-1"
                        title="Edit Year, Make & Model manually if no VIN"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{showManualVehicleFields ? 'Hide Y/M/M' : 'Edit Y/M/M'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1">
                        VIN
                      </label>
                      <input
                        id="new-ro-vin-input"
                        data-ro-enter-flow="true"
                        type="text"
                        placeholder="Enter 17-character VIN"
                        value={vin}
                        onChange={handleVinChange}
                        maxLength={17}
                        className="w-full text-xs px-3 py-2 font-mono font-bold tracking-wider border-2 border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none uppercase bg-white text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1">
                        Mileage
                      </label>
                      <input
                        id="new-ro-mileage-input"
                        data-ro-enter-flow="true"
                        type="number"
                        placeholder="Mileage"
                        value={mileage}
                        onChange={e => setMileage(e.target.value)}
                        className="w-full text-xs px-3 py-2 border-2 border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white font-semibold text-slate-900"
                      />
                    </div>
                  </div>

                  {/* Decoded Year / Make / Model Readout */}
                  {(isDecodingVin || decodedVehicleSummary || vinError) && (
                    <div className="pt-0.5">
                      {isDecodingVin ? (
                        <div className="inline-flex items-center gap-1.5 text-xs text-blue-700 font-semibold">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Decoding VIN...</span>
                        </div>
                      ) : decodedVehicleSummary ? (
                        <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-300 rounded-lg px-3 py-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>{decodedVehicleSummary}</span>
                          </div>
                          {vinDecodedMsg && (
                            <span className="text-[10px] font-bold text-emerald-700 uppercase">
                              VIN Loaded
                            </span>
                          )}
                        </div>
                      ) : vinError ? (
                        <div className="text-[11px] text-amber-800 font-medium bg-amber-50 px-2.5 py-1.5 rounded-md border border-amber-300">
                          {vinError}
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Optional Manual Year / Make / Model fields only when requested or VIN decode fails */}
                  {showManualVehicleFields && (
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-600 block mb-0.5">Year</label>
                        <input
                          id="new-ro-year-input"
                          data-ro-enter-flow="true"
                          type="number"
                          placeholder="Year"
                          value={year}
                          onChange={e => setYear(e.target.value)}
                          className="w-full text-xs px-2.5 py-1.5 border border-slate-400 rounded-md bg-white font-semibold text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-600 block mb-0.5">Make</label>
                        <input
                          id="new-ro-make-input"
                          data-ro-enter-flow="true"
                          type="text"
                          placeholder="Make"
                          value={make}
                          onChange={e => setMake(e.target.value)}
                          className="w-full text-xs px-2.5 py-1.5 border border-slate-400 rounded-md bg-white font-semibold text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-600 block mb-0.5">Model</label>
                        <input
                          id="new-ro-model-input"
                          data-ro-enter-flow="true"
                          type="text"
                          placeholder="Model"
                          value={model}
                          onChange={e => setModel(e.target.value)}
                          className="w-full text-xs px-2.5 py-1.5 border border-slate-400 rounded-md bg-white font-semibold text-slate-900"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT COLUMN: Customer Complaints / Concerns & Flags (7 cols) */}
              <div className="lg:col-span-7 space-y-3.5">
                <div className="bg-slate-50 p-3.5 sm:p-4 rounded-xl border border-slate-300 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-blue-600" /> Customer Complaints / Concerns *
                      </label>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                        {concerns.length} {concerns.length === 1 ? 'Line Item' : 'Line Items'}
                      </span>
                    </div>
                  </div>

                  {/* List of Concerns (kept familiar per user request) */}
                  <div className="space-y-2.5">
                    {concerns.map((concern, idx) => {
                      const currentPayType: ConcernPayType = concernPayTypes[idx] || 'CUSTOMER_PAY';
                      return (
                        <div
                          key={idx}
                          className="bg-white p-3 rounded-lg border-2 border-slate-400 shadow-2xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 tracking-wider">
                              {idx === 0 ? 'Line 1 (Primary Concern)' : `Line ${idx + 1}`}
                            </span>

                            <div className="flex flex-wrap items-center gap-2">
                              {/* Pay Type Selector */}
                              <div className="flex items-center gap-1 bg-slate-50 p-1 rounded-md border border-slate-300 flex-wrap">
                                <span className="text-[10px] font-bold text-slate-500 mr-1 hidden xs:inline uppercase tracking-wider">
                                  Pay:
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handlePayTypeChange(idx, 'CUSTOMER_PAY')}
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                                    currentPayType === 'CUSTOMER_PAY'
                                      ? 'bg-blue-600 text-white border-blue-700 shadow-xs'
                                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                                  }`}
                                >
                                  Customer Pay
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePayTypeChange(idx, 'WARRANTY')}
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                                    currentPayType === 'WARRANTY'
                                      ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                                  }`}
                                >
                                  Warranty
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePayTypeChange(idx, 'INTERNAL')}
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                                    currentPayType === 'INTERNAL'
                                      ? 'bg-purple-600 text-white border-purple-700 shadow-xs'
                                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                                  }`}
                                >
                                  Internal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePayTypeChange(idx, 'EXTENDED_WARRANTY')}
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                                    currentPayType === 'EXTENDED_WARRANTY'
                                      ? 'bg-teal-600 text-white border-teal-700 shadow-xs'
                                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                                  }`}
                                >
                                  Extended Warranty
                                </button>
                              </div>

                              {/* Assigned Tech Selector */}
                              <div className="flex items-center gap-1.5 bg-slate-50 px-2 py-1 rounded-md border border-slate-300">
                                <Wrench className="w-3 h-3 text-slate-500 shrink-0" />
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider hidden xs:inline shrink-0">
                                  Tech:
                                </span>
                                <select
                                  value={concernTechIds[idx] || ''}
                                  onChange={e => handleConcernTechChange(idx, e.target.value)}
                                  className="text-[11px] font-semibold bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                                >
                                  <option value="">
                                    {techId
                                      ? `Default (${users.find(u => u.id === techId)?.name || 'Assigned'})`
                                      : 'Unassigned'}
                                  </option>
                                  {technicians.map(t => (
                                    <option key={t.id} value={t.id}>
                                      {t.name}
                                      {t.employeeNumber ? ` #${t.employeeNumber}` : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            {concerns.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveConcern(idx)}
                                className="text-[11px] text-red-500 hover:text-red-700 cursor-pointer flex items-center gap-1 hover:bg-red-50 px-1.5 py-0.5 rounded transition-colors ml-auto"
                              >
                                <Trash2 className="w-3 h-3" /> Remove Line
                              </button>
                            )}
                          </div>

                          <textarea
                            id={`new-ro-concern-input-${idx}`}
                            data-ro-enter-flow="true"
                            rows={2}
                            required={idx === 0}
                            placeholder={
                              idx === 0
                                ? 'Enter primary customer complaint or requested service... (Enter ↵ to advance, Shift+Enter for newline)'
                                : `Enter additional concern line ${idx + 1}... (Enter ↵ to advance)`
                            }
                            value={concern}
                            onChange={e => handleConcernChange(idx, e.target.value)}
                            className="w-full text-xs p-2.5 border-2 border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none leading-relaxed bg-white text-slate-900 font-medium"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Action Row: Add Another Concern Line, High Priority & Waiter */}
                <div className="flex items-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    id="new-ro-add-concern-btn"
                    onClick={() => handleAddConcern()}
                    className="px-3.5 py-2 rounded-lg border-2 border-slate-500 bg-white hover:border-blue-600 hover:bg-blue-50 text-blue-700 hover:text-blue-900 text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer shadow-xs select-none"
                  >
                    <Plus className="w-4 h-4 text-blue-600" />
                    <span>Add Another Concern Line</span>
                  </button>

                  <button
                    type="button"
                    id="new-ro-high-priority-btn"
                    onClick={() => setIsUrgent(!isUrgent)}
                    className={`px-3.5 py-2 rounded-lg border-2 text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer select-none ${
                      isUrgent
                        ? 'border-red-600 bg-red-50 text-red-600 shadow-sm ring-1 ring-red-500'
                        : 'border-slate-500 bg-white text-slate-700 hover:border-red-500 hover:text-red-600'
                    }`}
                  >
                    <AlertTriangle className={`w-4 h-4 ${isUrgent ? 'text-red-600' : 'text-slate-500'}`} />
                    <span>High Priority</span>
                    {isUrgent && (
                      <span className="text-[10px] font-black uppercase text-red-600 bg-red-200/80 px-1.5 py-0.5 rounded">
                        Active
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    id="new-ro-waiter-btn"
                    onClick={() => setIsWaiter(!isWaiter)}
                    className={`px-3.5 py-2 rounded-lg border-2 text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer select-none ${
                      isWaiter
                        ? 'border-red-600 bg-red-50 text-red-600 shadow-sm ring-1 ring-red-500'
                        : 'border-slate-500 bg-white text-slate-700 hover:border-red-500 hover:text-red-600'
                    }`}
                  >
                    <Clock className={`w-4 h-4 ${isWaiter ? 'text-red-600' : 'text-slate-500'}`} />
                    <span>Waiter</span>
                    {isWaiter && (
                      <span className="text-[10px] font-black uppercase text-red-600 bg-red-200/80 px-1.5 py-0.5 rounded">
                        Active
                      </span>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Submit Footer */}
          <div className="px-5 py-3.5 border-t border-slate-300 bg-slate-50 flex justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsNewROModalOpen(false)}
              className="px-4 py-2 border border-slate-400 text-xs font-semibold text-slate-800 rounded-lg hover:bg-slate-200/60 cursor-pointer"
            >
              Cancel
            </button>
            <button
              id="submit-new-ro-btn"
              data-ro-enter-flow="true"
              type="submit"
              disabled={isDuplicateRo || !customerName.trim() || !hasValidConcern}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Open Repair Order
            </button>
          </div>
        </form>
      </div>

      {/* Customer Vehicles Fleet Selection Modal */}
      {activeCustomerRecord && (
        <CustomerVehiclesModal
          isOpen={isCustomerVehiclesModalOpen}
          onClose={() => setIsCustomerVehiclesModalOpen(false)}
          customer={activeCustomerRecord}
          selectedVin={typeof vin === 'string' ? vin : undefined}
          title={`All Registered Vehicles: ${activeCustomerRecord.name}`}
          onSelectVehicle={veh => {
            setYear(veh.year || '');
            setMake(veh.make || '');
            setModel(veh.model || '');
            setVin(veh.vin || '');
            if (veh.mileage) setMileage(veh.mileage);
            setVinDecodedMsg(null);
          }}
        />
      )}
    </div>
  );
};
