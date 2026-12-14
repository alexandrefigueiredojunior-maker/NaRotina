import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Appointment,
  Company,
  AppointmentStatus,
  CashEntry,
  CommissionEntry,
  CommissionPayout,
  PaymentSplit,
  Client,
  CompanySettings,
  NavSection,
  NotificationItem,
  RolePermissions,
  ServiceItem,
  SettingsTab,
  TeamMember,
  UserProfile,
} from '../types/domain';
import { INITIAL_SETTINGS } from '../data/demoData';
import { narotinaService } from '../services/narotinaService';
import { getRolePermissions } from '../utils/formatters';

interface AppContextValue {
  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  activeSettingsTab: SettingsTab;
  setActiveSettingsTab: (tab: SettingsTab) => void;
  walkInPaymentQueueId: string | null;
  setWalkInPaymentQueueId: (id: string | null) => void;
  currentUser: UserProfile;
  permissions: RolePermissions;
  isLoading: boolean;
  error: string | null;
  reloadWorkspace: () => Promise<void>;
  settings: CompanySettings;
  updateSettings: (next: CompanySettings) => Promise<void>;
  team: TeamMember[];
  saveTeamMember: (member: TeamMember) => Promise<void>;
  toggleTeamMemberActive: (id: string) => Promise<void>;
  services: ServiceItem[];
  saveService: (service: ServiceItem) => Promise<void>;
  toggleServiceActive: (id: string) => Promise<void>;
  clients: Client[];
  saveClient: (client: Client) => Promise<Client>;
  appointments: Appointment[];
  createAppointment: (appointment: Omit<Appointment, 'id' | 'companyId'>) => Promise<Appointment>;
  updateAppointmentStatus: (id: string, status: AppointmentStatus) => Promise<void>;
  rescheduleAppointment: (appointment: Appointment) => Promise<void>;
  updateAppointment: (appointment: Appointment) => void;
  deleteAppointment: (id: string) => Promise<void>;
  cashEntries: CashEntry[];
  commissionEntries: CommissionEntry[];
  commissionPayouts: CommissionPayout[];
  recordCommissionPayout: (professionalId: string, commissionEntryIds: string[], method: PaymentSplit['method'], amount: number, notes?: string) => Promise<void>;
  addCashEntry: (entry: Omit<CashEntry, 'id' | 'companyId' | 'recordedByUserId' | 'recordedByName'>) => Promise<void>;
  confirmAppointmentIntoCash: (appointmentId: string, payments: PaymentSplit[]) => Promise<void>;
  notifications: NotificationItem[];
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  isProfileOpen: boolean;
  setIsProfileOpen: (open: boolean) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children, currentUser, company }: { children: React.ReactNode; currentUser: UserProfile; company: Company }) {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTab>('company');
  const [walkInPaymentQueueId, setWalkInPaymentQueueId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [settings, setSettings] = useState<CompanySettings>(INITIAL_SETTINGS);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [cashEntries, setCashEntries] = useState<CashEntry[]>([]);
  const [commissionEntries, setCommissionEntries] = useState<CommissionEntry[]>([]);
  const [commissionPayouts, setCommissionPayouts] = useState<CommissionPayout[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [isProfileOpen, setIsProfileOpen] = useState<boolean>(false);

  const permissions = useMemo(() => {
    const base = getRolePermissions(currentUser.role);
    if (currentUser.role === 'proprietario') return base;
    const explicit = currentUser.permissions ?? {};
    return {
      canManageCash: base.canManageCash || explicit.manage_cash === true,
      canViewReports: base.canViewReports || explicit.view_reports === true,
      canManageTeam: base.canManageTeam || explicit.manage_team === true,
      canManageServices: base.canManageServices || explicit.manage_services === true,
      canManageSettings: base.canManageSettings || explicit.manage_settings === true,
      canViewAllSchedules: base.canViewAllSchedules || explicit.view_all_schedules === true,
    };
  }, [currentUser.role, currentUser.permissions]);

  const reloadWorkspace = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const snapshot = await narotinaService.loadWorkspace(currentUser.companyId, company, currentUser);
      setSettings(snapshot.settings);
      setTeam(snapshot.team);
      setServices(snapshot.services);
      setClients(snapshot.clients);
      setAppointments(snapshot.appointments);
      setCashEntries(snapshot.cashEntries);
      setCommissionEntries(snapshot.commissionEntries);
      setCommissionPayouts(snapshot.commissionPayouts);
    } catch (err) {
      console.error('[NaRotina] loadWorkspace:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível carregar os dados da unidade. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  }, [currentUser.companyId, company]);

  useEffect(() => {
    void reloadWorkspace();
  }, [reloadWorkspace]);

  const updateSettings = useCallback(async (next: CompanySettings) => {
    try {
      await narotinaService.saveSettings(currentUser.companyId, next);
      await reloadWorkspace();
    } catch (err) {
      console.error('[NaRotina] saveSettings:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível salvar as configurações.');
      throw err;
    }
  }, [currentUser.companyId, reloadWorkspace]);

  const saveTeamMember = useCallback(async (member: TeamMember) => {
    try {
      await narotinaService.saveTeamMember(currentUser.companyId, member);
      await reloadWorkspace();
    } catch (err) {
      console.error('[NaRotina] saveTeamMember:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o profissional.');
      throw err;
    }
  }, [currentUser.companyId, reloadWorkspace]);

  const toggleTeamMemberActive = useCallback(async (id: string) => {
    const target = team.find((member) => member.id === id);
    if (!target) return;
    try {
      await narotinaService.setTeamMemberActive(currentUser.companyId, id, !target.active);
      await reloadWorkspace();
    } catch (err) {
      console.error('[NaRotina] toggleTeamMemberActive:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o profissional.');
      throw err;
    }
  }, [currentUser.companyId, reloadWorkspace, team]);

  const saveService = useCallback(async (service: ServiceItem) => {
    try {
      await narotinaService.saveService(currentUser.companyId, service);
      await reloadWorkspace();
    } catch (err) {
      console.error('[NaRotina] saveService:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o serviço.');
      throw err;
    }
  }, [currentUser.companyId, reloadWorkspace]);

  const toggleServiceActive = useCallback(async (id: string) => {
    const target = services.find((item) => item.id === id);
    if (!target) return;
    try {
      await narotinaService.setServiceActive(currentUser.companyId, id, !target.active);
      await reloadWorkspace();
    } catch (err) {
      console.error('[NaRotina] toggleServiceActive:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o serviço.');
      throw err;
    }
  }, [currentUser.companyId, reloadWorkspace, services]);

  const saveClient = useCallback(async (client: Client) => {
    try {
      const saved = await narotinaService.saveClient(currentUser.companyId, client);
      await reloadWorkspace();
      return saved;
    } catch (err) {
      console.error('[NaRotina] saveClient:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o cliente.');
      throw err;
    }
  }, [currentUser.companyId, reloadWorkspace]);

  const createAppointment = useCallback(
    async (appointment: Omit<Appointment, 'id' | 'companyId'>): Promise<Appointment> => {
      try {
        const id = await narotinaService.createAppointment(currentUser.companyId, appointment);
        await reloadWorkspace();
        return { ...appointment, id, companyId: currentUser.companyId };
      } catch (err) {
        console.error('[NaRotina] createAppointment:', err);
        setError(err instanceof Error ? err.message : 'Não foi possível criar o agendamento.');
        throw err;
      }
    },
    [currentUser.companyId, reloadWorkspace]
  );

  const updateAppointmentStatus = useCallback(async (id: string, status: AppointmentStatus) => {
    try {
      await narotinaService.updateAppointmentStatus(currentUser.companyId, id, status);
      await reloadWorkspace();
    } catch (err) {
      console.error('[NaRotina] updateAppointmentStatus:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o agendamento.');
      throw err;
    }
  }, [currentUser.companyId, reloadWorkspace]);

  const rescheduleAppointment = useCallback(async (appointment: Appointment) => {
    try {
      await narotinaService.rescheduleAppointment(currentUser.companyId, appointment);
      await reloadWorkspace();
    } catch (err) {
      console.error('[NaRotina] rescheduleAppointment:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível reagendar o atendimento.');
      throw err;
    }
  }, [currentUser.companyId, reloadWorkspace]);

  const updateAppointment = useCallback((appointment: Appointment) => {
    setAppointments((prev) =>
      prev.map((apt) => (apt.id === appointment.id ? appointment : apt))
    );
  }, []);

  const deleteAppointment = useCallback(async (id: string) => {
    try {
      await narotinaService.cancelAppointment(currentUser.companyId, id);
      await reloadWorkspace();
    } catch (err) {
      console.error('[NaRotina] cancelAppointment:', err);
      setError(err instanceof Error ? err.message : 'Não foi possível cancelar o agendamento.');
      throw err;
    }
  }, [currentUser.companyId, reloadWorkspace]);

  const addCashEntry = useCallback(
    async (entry: Omit<CashEntry, 'id' | 'companyId' | 'recordedByUserId' | 'recordedByName'>): Promise<void> => {
      if (!permissions.canManageCash) throw new Error('Você não possui permissão para movimentar o caixa.');
      try {
        await narotinaService.addCashEntry(currentUser.companyId, entry);
        await reloadWorkspace();
      } catch (err) {
        console.error('[NaRotina] addCashEntry:', err);
        setError(err instanceof Error ? err.message : 'Não foi possível registrar a movimentação.');
        throw err;
      }
    },
    [currentUser.companyId, permissions.canManageCash, reloadWorkspace]
  );

  const confirmAppointmentIntoCash = useCallback(
    async (appointmentId: string, payments: PaymentSplit[]): Promise<void> => {
      if (!permissions.canManageCash) throw new Error('Você não possui permissão para registrar recebimentos.');
      try {
        await narotinaService.recordAppointmentPayments(currentUser.companyId, appointmentId, payments);
        await reloadWorkspace();
      } catch (err) {
        console.error('[NaRotina] recordAppointmentPayments:', err);
        setError(err instanceof Error ? err.message : 'Não foi possível registrar o recebimento.');
        throw err;
      }
    },
    [currentUser.companyId, permissions.canManageCash, reloadWorkspace]
  );

  const recordCommissionPayout = useCallback(
    async (professionalId: string, commissionEntryIds: string[], method: PaymentSplit['method'], amount: number, notes?: string): Promise<void> => {
      if (!permissions.canManageCash) throw new Error('Você não possui permissão para pagar comissões.');
      try {
        await narotinaService.recordCommissionPayout(currentUser.companyId, professionalId, commissionEntryIds, method, amount, notes);
        await reloadWorkspace();
      } catch (err) {
        console.error('[NaRotina] recordCommissionPayout:', err);
        setError(err instanceof Error ? err.message : 'Não foi possível registrar o pagamento das comissões.');
        throw err;
      }
    },
    [currentUser.companyId, permissions.canManageCash, reloadWorkspace]
  );

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, read: true } : item))
    );
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
  }, []);

  return (
    <AppContext.Provider
      value={{
        activeSection,
        setActiveSection,
        activeSettingsTab,
        setActiveSettingsTab,
        walkInPaymentQueueId,
        setWalkInPaymentQueueId,
        currentUser,
        permissions,
        isLoading,
        error,
        reloadWorkspace,
        settings,
        updateSettings,
        team,
        saveTeamMember,
        toggleTeamMemberActive,
        services,
        saveService,
        toggleServiceActive,
        clients,
        saveClient,
        appointments,
        createAppointment,
        updateAppointmentStatus,
        rescheduleAppointment,
        updateAppointment,
        deleteAppointment,
        cashEntries,
        commissionEntries,
        commissionPayouts,
        recordCommissionPayout,
        addCashEntry,
        confirmAppointmentIntoCash,
        notifications,
        markNotificationRead,
        markAllNotificationsRead,
        isProfileOpen,
        setIsProfileOpen,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp deve ser usado dentro de AppProvider');
  }
  return ctx;
}
