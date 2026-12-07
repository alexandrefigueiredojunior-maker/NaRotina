import { Check, Shield, Building2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AccessRole } from '../types/domain';
import { ROLE_LABELS } from '../utils/formatters';
import { Avatar } from './ui/Avatar';
import { SlideOver } from './ui/SlideOver';

const ROLES: { role: AccessRole; summary: string }[] = [
  {
    role: 'proprietario',
    summary: 'Acesso total: agenda, clientes, equipe, caixa geral, relatórios e configurações.',
  },
  {
    role: 'gerente',
    summary: 'Gestão operacional, caixa, relatórios e equipe. Sem edição de dados fiscais.',
  },
  {
    role: 'recepcionista',
    summary: 'Agenda completa e cadastro de clientes. Sem movimentação do caixa geral.',
  },
  {
    role: 'profissional',
    summary: 'Visualiza sua própria agenda e conclui atendimentos sem acesso ao caixa geral.',
  },
];

export function ProfilePanel() {
  const {
    isProfileOpen,
    setIsProfileOpen,
    currentUser,
    switchPreviewRole,
    permissions,
    settings,
  } = useApp();

  return (
    <SlideOver
      open={isProfileOpen}
      onClose={() => setIsProfileOpen(false)}
      title="Perfil e acesso"
      subtitle="Conta conectada e permissões na unidade"
    >
      <div className="space-y-6">
        <div className="flex items-center gap-4 pb-5 border-b border-zinc-200">
          <Avatar src={currentUser.avatarUrl} name={currentUser.name} size="lg" />
          <div className="min-w-0">
            <p className="text-base font-semibold text-zinc-900 truncate">{currentUser.name}</p>
            <p className="text-sm text-zinc-500 truncate">{currentUser.email}</p>
            <p className="mt-1 text-xs text-zinc-600">
              {ROLE_LABELS[currentUser.role]} · {currentUser.phone}
            </p>
          </div>
        </div>

        <div className="space-y-2 pb-5 border-b border-zinc-200">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
            <Building2 className="h-3.5 w-3.5" />
            <span>Unidade ativa</span>
          </div>
          <p className="text-sm font-semibold text-zinc-900">{settings.company.name}</p>
          <p className="text-xs text-zinc-500">
            {settings.company.address} · {settings.company.cityState}
          </p>
        </div>

        <div className="space-y-2 pb-5 border-b border-zinc-200">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
            <Shield className="h-3.5 w-3.5" />
            <span>Permissões do perfil atual</span>
          </div>
          <ul className="space-y-1.5 text-sm text-zinc-700">
            <li className="flex items-center justify-between py-1">
              <span>Movimentar caixa geral</span>
              <span className="font-medium text-zinc-900">
                {permissions.canManageCash ? 'Permitido' : 'Restrito'}
              </span>
            </li>
            <li className="flex items-center justify-between py-1">
              <span>Visualizar agenda de toda a equipe</span>
              <span className="font-medium text-zinc-900">
                {permissions.canViewAllSchedules ? 'Permitido' : 'Somente própria'}
              </span>
            </li>
            <li className="flex items-center justify-between py-1">
              <span>Acessar relatórios financeiros</span>
              <span className="font-medium text-zinc-900">
                {permissions.canViewReports ? 'Permitido' : 'Restrito'}
              </span>
            </li>
            <li className="flex items-center justify-between py-1">
              <span>Editar configurações da unidade</span>
              <span className="font-medium text-zinc-900">
                {permissions.canManageSettings ? 'Permitido' : 'Restrito'}
              </span>
            </li>
          </ul>
        </div>

        <div className="space-y-3">
          <div>
            <p className="text-xs font-medium text-zinc-500">
              Visualizar interface por nível de acesso
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              Alterna a visualização das telas para validar permissões antes da conexão com o Supabase Auth.
            </p>
          </div>
          <div className="space-y-2">
            {ROLES.map((item) => {
              const selected = currentUser.role === item.role;
              return (
                <button
                  key={item.role}
                  type="button"
                  onClick={() => switchPreviewRole(item.role)}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    selected
                      ? 'border-zinc-900 bg-zinc-50'
                      : 'border-zinc-200 bg-white hover:bg-zinc-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-zinc-900">
                      {ROLE_LABELS[item.role]}
                    </span>
                    {selected ? <Check className="h-4 w-4 text-zinc-900 shrink-0" /> : null}
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">{item.summary}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </SlideOver>
  );
}
