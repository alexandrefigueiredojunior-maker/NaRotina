import { Building2, LogOut, Shield } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ROLE_LABELS } from '../utils/formatters';
import { Avatar } from './ui/Avatar';
import { SlideOver } from './ui/SlideOver';
import { supabase } from '../services/supabaseClient';

export function ProfilePanel() {
  const { isProfileOpen, setIsProfileOpen, currentUser, permissions, settings } = useApp();

  async function signOut() {
    await supabase?.auth.signOut();
    setIsProfileOpen(false);
  }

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
            <p className="mt-1 text-xs text-zinc-600">{ROLE_LABELS[currentUser.role]} · {currentUser.phone}</p>
          </div>
        </div>

        <div className="space-y-2 pb-5 border-b border-zinc-200">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
            <Building2 className="h-3.5 w-3.5" /><span>Unidade ativa</span>
          </div>
          <p className="text-sm font-semibold text-zinc-900">{settings.company.name}</p>
          <p className="text-xs text-zinc-500">{settings.company.address || 'Endereço ainda não cadastrado'}</p>
        </div>

        <div className="space-y-2 pb-5 border-b border-zinc-200">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
            <Shield className="h-3.5 w-3.5" /><span>Permissões do perfil atual</span>
          </div>
          <ul className="space-y-1.5 text-sm text-zinc-700">
            <li className="flex items-center justify-between py-1"><span>Movimentar caixa geral</span><span className="font-medium text-zinc-900">{permissions.canManageCash ? 'Permitido' : 'Restrito'}</span></li>
            <li className="flex items-center justify-between py-1"><span>Visualizar agenda da equipe</span><span className="font-medium text-zinc-900">{permissions.canViewAllSchedules ? 'Permitido' : 'Somente própria'}</span></li>
            <li className="flex items-center justify-between py-1"><span>Acessar relatórios</span><span className="font-medium text-zinc-900">{permissions.canViewReports ? 'Permitido' : 'Restrito'}</span></li>
            <li className="flex items-center justify-between py-1"><span>Editar configurações</span><span className="font-medium text-zinc-900">{permissions.canManageSettings ? 'Permitido' : 'Restrito'}</span></li>
          </ul>
        </div>

        <button type="button" onClick={signOut} className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-300 px-4 py-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">
          <LogOut className="h-4 w-4" /> Sair da conta
        </button>
      </div>
    </SlideOver>
  );
}
