export const ROLE_LABELS: Record<string, string> = {
  proprietario: 'Proprietário',
  gerente: 'Gerente',
  recepcionista: 'Recepcionista',
  profissional: 'Profissional',
};

export const APPOINTMENT_STATUS_LABELS: Record<string, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  em_atendimento: 'Em atendimento',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
  falta: 'Falta',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  pix: 'Pix',
  cartao_credito: 'Cartão de crédito',
  cartao_debito: 'Cartão de débito',
  dinheiro: 'Dinheiro',
  transferencia: 'Transferência',
  outro: 'Outro',
};

export function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (rem === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${rem}min`;
}

export function formatDateBR(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateTimeBR(dateTimeStr: string): string {
  if (!dateTimeStr) return '—';
  const [datePart, timePart] = dateTimeStr.split(' ');
  const dateFormatted = formatDateBR(datePart);
  if (!timePart) return dateFormatted;
  return `${dateFormatted} às ${timePart.slice(0, 5)}`;
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function getRolePermissions(role: string) {
  switch (role) {
    case 'proprietario':
      return {
        canManageCash: true,
        canViewReports: false,
        canManageTeam: true,
        canManageServices: true,
        canManageSettings: true,
        canViewAllSchedules: true,
      };
    case 'gerente':
      return {
        // Gerentes não recebem acesso financeiro automaticamente.
        // O acesso ao caixa deverá vir de uma permissão explícita no vínculo da empresa.
        canManageCash: false,
        canViewReports: true,
        canManageTeam: true,
        canManageServices: true,
        canManageSettings: false,
        canViewAllSchedules: false,
      };
    case 'recepcionista':
      return {
        canManageCash: false,
        canViewReports: false,
        canManageTeam: false,
        canManageServices: false,
        canManageSettings: false,
        canViewAllSchedules: false,
      };
    case 'profissional':
    default:
      return {
        canManageCash: false,
        canViewReports: false,
        canManageTeam: false,
        canManageServices: false,
        canManageSettings: false,
        canViewAllSchedules: false,
      };
  }
}
