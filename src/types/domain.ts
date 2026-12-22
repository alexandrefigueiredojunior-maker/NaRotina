export type NavSection =
  | 'overview'
  | 'schedule'
  | 'walk_in_queue'
  | 'clients'
  | 'services'
  | 'team'
  | 'cash'
  | 'reports'
  | 'settings';

export type SettingsTab =
  | 'company'
  | 'hours'
  | 'team'
  | 'booking'
  | 'attendance'
  | 'whatsapp'
  | 'bot'
  | 'system';

export type AccessRole =
  | 'proprietario'
  | 'gerente'
  | 'recepcionista'
  | 'profissional';

export type AppointmentStatus =
  | 'agendado'
  | 'confirmado'
  | 'em_atendimento'
  | 'concluido'
  | 'cancelado'
  | 'falta';

export type PaymentMethod =
  | 'pix'
  | 'cartao_credito'
  | 'cartao_debito'
  | 'dinheiro'
  | 'transferencia'
  | 'outro';

export interface PaymentSplit {
  amount: number;
  method: PaymentMethod;
}

export type CashEntryType = 'entrada' | 'saida';

export type CashApprovalStatus = 'lancado' | 'pendente_conferencia';

export interface RolePermissions {
  canManageCash: boolean;
  canViewReports: boolean;
  canManageTeam: boolean;
  canManageServices: boolean;
  canManageSettings: boolean;
  canViewAllSchedules: boolean;
}

export interface Company {
  id: string;
  name: string;
  tradeName: string;
  phone: string;
  email: string;
  address: string;
  cityState: string;
  cnpj: string;
  timezone: string;
  attendanceMode: 'appointment' | 'queue';
}

export interface UserProfile {
  id: string;
  companyId: string;
  name: string;
  email: string;
  phone: string;
  avatarUrl: string;
  role: AccessRole;
  professionalId?: string;
  permissions?: Record<string, boolean>;
}

export interface WorkScheduleShift {
  startTime: string;
  endTime: string;
}

export interface WorkScheduleDay {
  dayIndex: number; // 0 = Dom, 1 = Seg, ..., 6 = Sab
  label: string;
  active: boolean;
  startTime: string;
  endTime: string;
}

export interface ProfessionalWorkScheduleDay extends WorkScheduleDay {
  shifts: WorkScheduleShift[];
}

export interface TeamMember {
  id: string;
  companyId: string;
  membershipId?: string;
  name: string;
  phone: string;
  email: string;
  avatarUrl: string;
  role: AccessRole;
  defaultCommissionPercent: number;
  serviceIds: string[];
  workSchedule: ProfessionalWorkScheduleDay[];
  active: boolean;
  colorToken: string;
}

export interface ServiceItem {
  id: string;
  companyId: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  defaultCommissionPercent: number;
  professionalIds: string[];
  active: boolean;
  imageUrl?: string;
}

export interface ClientVisitRecord {
  id: string;
  date: string;
  serviceName: string;
  professionalName: string;
  amount: number;
  status: AppointmentStatus;
}

export interface Client {
  id: string;
  companyId: string;
  name: string;
  phone: string;
  email?: string;
  preferredProfessionalId?: string;
  lastVisitDate?: string;
  totalVisits: number;
  notes: string;
  history: ClientVisitRecord[];
}

export interface Appointment {
  id: string;
  companyId: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationMinutes: number;
  clientId: string;
  clientName: string;
  clientPhone: string;
  professionalId: string;
  serviceId: string;
  serviceName: string;
  price: number;
  commissionPercent: number;
  status: AppointmentStatus;
  notes?: string;
  cashRecorded?: boolean;
  amountPaid?: number;
  remainingDue?: number;
}

export interface CommissionEntry {
  id: string;
  professionalId: string;
  professionalName: string;
  appointmentId: string;
  appointmentDate: string;
  serviceName: string;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  commissionPercent: number;
  status: 'pending' | 'partially_paid' | 'paid' | 'cancelled';
  createdAt: string;
}

export interface CommissionPayout {
  id: string;
  professionalId: string;
  professionalName: string;
  amount: number;
  paymentMethod: PaymentMethod;
  paidAt: string;
  notes?: string;
}

export interface CashEntry {
  id: string;
  companyId: string;
  type: CashEntryType;
  description: string;
  category: string;
  amount: number;
  paymentMethod: PaymentMethod;
  occurredAt: string; // ISO or YYYY-MM-DD HH:mm
  recordedByUserId: string;
  recordedByName: string;
  appointmentId?: string;
  status: CashApprovalStatus;
}

export interface NotificationItem {
  id: string;
  companyId: string;
  title: string;
  description: string;
  createdAt: string;
  read: boolean;
  targetSection: NavSection;
}

export interface BookingRulesSettings {
  slotIntervalMinutes: 15 | 30 | 60;
  minAdvanceHours: number;
  maxAdvanceDays: number;
  allowSimultaneousPerProfessional: boolean;
  requireClientPhoneConfirmation: boolean;
  cancellationNoticeHours: number;
}

export interface WhatsAppSettings {
  enabled: boolean;
  connectedNumber: string;
  sendReminderBeforeMinutes: number;
  sendConfirmationOnBooking: boolean;
  templateReminder: string;
  templateBookingConfirmation: string;
  templateWaitlistAvailable: string;
  templateBookingConfirmed: string;
  templateCancellation: string;
  templateAppointmentRescheduled: string;
  templateProfessionalBookingConfirmed: string;
  templateProfessionalCancellation: string;
  templateBotGreeting: string;
  templateBotThanks: string;
  templateBotUnknown: string;
  templateBotQueueBooking: string;
  templateBotServices: string;
  templateBotServicesCarousel: boolean;
  templateBotPrices: string;
  templateBotLocation: string;
  templateBotOpeningHours: string;
  openingHoursCarouselUrls: string[];
  openingHoursPhotoUrl: string;
  templateBotQueueStatus: string;
  templateBotAway: string;
  groupAttendanceEnabled: boolean;
  whatsappGroupId: string;
  whatsappGroupName: string;
}

export interface SystemPreferencesSettings {
  defaultScheduleView: 'day' | 'week' | 'month';
  showCancelledInSchedule: boolean;
  compactTables: boolean;
  currencyDisplay: 'BRL';
}

export interface CompanySettings {
  company: Company;
  openingHours: WorkScheduleDay[];
  bookingRules: BookingRulesSettings;
  whatsapp: WhatsAppSettings;
  preferences: SystemPreferencesSettings;
}
