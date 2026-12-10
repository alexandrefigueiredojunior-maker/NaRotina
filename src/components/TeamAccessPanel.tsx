import React, { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, Mail, ShieldCheck, UserPlus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { supabase } from '../services/supabaseClient';

type AccessRole = 'owner' | 'manager' | 'receptionist' | 'professional';
type PermissionKey =
  | 'manage_cash'
  | 'view_reports'
  | 'manage_team'
  | 'manage_services'
  | 'manage_settings'
  | 'view_all_schedules'
  | 'manage_schedule'
  | 'manage_clients';

type AccessMember = {
  id: string;
  user_id: string;
  role: AccessRole;
  permissions: Record<string, boolean>;
  is_active: boolean;
  invited_email: string | null;
  invited_name: string | null;
};

const permissionLabels: { key: PermissionKey; label: string }[] = [
  { key: 'manage_cash', label: 'Acessar e movimentar o caixa' },
  { key: 'view_reports', label: 'Visualizar relatórios' },
  { key: 'manage_team', label: 'Gerenciar equipe' },
  { key: 'manage_services', label: 'Gerenciar serviços' },
  { key: 'manage_settings', label: 'Alterar configurações' },
  { key: 'view_all_schedules', label: 'Visualizar agenda de todos' },
  { key: 'manage_schedule', label: 'Gerenciar horários e bloqueios' },
  { key: 'manage_clients', label: 'Editar e excluir clientes' },
];

function defaultPermissions(role: Exclude<AccessRole, 'owner'>): Record<string, boolean> {
  return {
    manage_cash: false,
    view_reports: role === 'manager',
    manage_team: role === 'manager',
    manage_services: role === 'manager',
    manage_settings: false,
    view_all_schedules: role !== 'professional',
    manage_schedule: role === 'manager' || role === 'receptionist',
    manage_clients: role === 'manager' || role === 'receptionist',
  };
}

export function TeamAccessPanel() {
  const { currentUser, permissions, team, reloadWorkspace } = useApp();
  const [members, setMembers] = useState<AccessMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [openInvite, setOpenInvite] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Exclude<AccessRole, 'owner'>>('professional');
  const [professionalId, setProfessionalId] = useState('');
  const [invitePermissions, setInvitePermissions] = useState<Record<string, boolean>>(defaultPermissions('professional'));

  const loadMembers = useCallback(async () => {
    if (!supabase) {
      setError('Supabase não está configurado.');
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error: queryError } = await supabase
      .from('company_members')
      .select('id, user_id, role, permissions, is_active, invited_email, invited_name')
      .eq('company_id', currentUser.companyId)
      .order('joined_at', { ascending: true });
    if (queryError) setError(queryError.message);
    else setMembers((data ?? []) as AccessMember[]);
    setLoading(false);
  }, [currentUser.companyId]);

  useEffect(() => { void loadMembers(); }, [loadMembers]);

  const updateMember = async (member: AccessMember, patch: Partial<Pick<AccessMember, 'role' | 'permissions' | 'is_active'>>) => {
    if (!supabase || member.role === 'owner' || member.user_id === currentUser.id) return;
    setSavingId(member.id);
    setError('');
    setNotice('');
    const { error: updateError } = await supabase.from('company_members')
      .update(patch).eq('id', member.id).eq('company_id', currentUser.companyId);
    if (updateError) setError(updateError.message);
    else {
      setMembers((prev) => prev.map((item) => item.id === member.id ? { ...item, ...patch } : item));
      setNotice('Permissões atualizadas.');
    }
    setSavingId(null);
  };

  const submitInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setSending(true);
    setError('');
    setNotice('');
    const { data, error: inviteError } = await supabase.functions.invoke('invite-team-member', {
      body: {
        companyId: currentUser.companyId,
        fullName: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        role,
        permissions: invitePermissions,
        professionalId: professionalId || null,
      },
    });
    let responseData: any = data;
    if (inviteError && inviteError.context instanceof Response) {
      try {
        responseData = await inviteError.context.clone().json();
      } catch (parseError) {
        console.warn('[NaRotina] Não foi possível interpretar a resposta da Edge Function', parseError);
      }
    }
    if (inviteError || responseData?.error) {
      const details = responseData?.details;
      const diagnostic = [
        responseData?.code ? `Código: ${responseData.code}` : '',
        details?.message ? `Detalhe: ${details.message}` : '',
        details?.code ? `Código Supabase: ${details.code}` : '',
        details?.status ? `Status: ${details.status}` : '',
        responseData?.requestId ? `Referência: ${responseData.requestId}` : '',
      ].filter(Boolean).join(' | ');
      console.error('[NaRotina] Falha ao convidar integrante', {
        code: responseData?.code,
        details,
        requestId: responseData?.requestId,
        invokeError: inviteError?.message,
      });
      setError([responseData?.error || inviteError?.message || 'Não foi possível enviar o convite.', diagnostic].filter(Boolean).join(' — '));
    } else {
      setNotice(responseData?.message || 'Convite enviado.');
      setName('');
      setEmail('');
      setPhone('');
      setProfessionalId('');
      setRole('professional');
      setInvitePermissions(defaultPermissions('professional'));
      setOpenInvite(false);
      await loadMembers();
      await reloadWorkspace();
    }
    setSending(false);
  };

  const changeRole = (member: AccessMember, nextRole: Exclude<AccessRole, 'owner'>) => {
    const nextPermissions = {
      ...member.permissions,
      ...defaultPermissions(nextRole),
    };
    void updateMember(member, { role: nextRole, permissions: nextPermissions });
  };

  const togglePermission = (member: AccessMember, key: PermissionKey, value: boolean) => {
    void updateMember(member, { permissions: { ...member.permissions, [key]: value } });
  };

  const unlinkedProfessionals = team.filter((member) => member.role === 'profissional' && !member.membershipId);

  if (!permissions.canManageTeam) return null;

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-zinc-500" />
            <h2 className="text-base font-semibold text-zinc-900">Contas e permissões</h2>
          </div>
          <p className="mt-1 text-xs text-zinc-500">Convide cada integrante para entrar com seu próprio e-mail e controle o que ele pode acessar.</p>
        </div>
        <button type="button" onClick={() => { setOpenInvite((v) => !v); setError(''); setNotice(''); }} className="inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-3.5 py-2.5 text-sm font-medium text-white hover:bg-zinc-800">
          <UserPlus className="h-4 w-4" /> Convidar integrante
        </button>
      </div>

      {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {openInvite && (
        <form onSubmit={submitInvite} className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-zinc-700">Nome completo
              <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm" placeholder="Nome do integrante" />
            </label>
            <label className="text-xs font-medium text-zinc-700">E-mail para convite
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm" placeholder="pessoa@email.com" />
            </label>
            <label className="text-xs font-medium text-zinc-700">Telefone
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm" placeholder="(00) 00000-0000" />
            </label>
            <label className="text-xs font-medium text-zinc-700">Perfil de acesso
              <select value={role} onChange={(e) => { const next = e.target.value as Exclude<AccessRole, 'owner'>; setRole(next); setInvitePermissions(defaultPermissions(next)); }} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm">
                <option value="professional">Profissional</option>
                <option value="receptionist">Recepcionista</option>
                <option value="manager">Gerente</option>
              </select>
            </label>
          </div>

          {role === 'professional' && (
            <label className="block text-xs font-medium text-zinc-700">Vincular a um profissional já cadastrado
              <select required value={professionalId} onChange={(e) => setProfessionalId(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm">
                <option value="">Selecione o profissional</option>
                {unlinkedProfessionals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}

          {role === 'professional' && unlinkedProfessionals.length === 0 && <p className="text-xs text-amber-700">Cadastre primeiro o profissional na lista abaixo. Depois volte aqui para vincular o acesso.</p>}

          <div>
            <p className="mb-2 text-xs font-semibold text-zinc-700">Permissões adicionais</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {permissionLabels.map(({ key, label }) => {
                const fixedByRole = role === 'manager' && (key === 'manage_team' || key === 'manage_services');
                return (
                  <label key={key} className="flex items-center gap-2 text-xs text-zinc-700">
                    <input type="checkbox" checked={fixedByRole || invitePermissions[key] === true} disabled={fixedByRole} onChange={(e) => setInvitePermissions((prev) => ({ ...prev, [key]: e.target.checked }))} className="rounded border-zinc-300" />
                    {label}{fixedByRole ? ' (padrão do gerente)' : ''}
                  </label>
                );
              })}
            </div>
          </div>
          <p className="text-xs text-zinc-500">O convite será enviado por e-mail. O integrante precisará aceitar e criar/confirmar a senha para entrar.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpenInvite(false)} className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700">Cancelar</button>
            <button disabled={sending || (role === 'professional' && (!professionalId || unlinkedProfessionals.length === 0))} type="submit" className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-60">
              {sending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              {sending ? 'Enviando...' : 'Enviar convite'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-5 text-sm text-zinc-500"><LoaderCircle className="h-4 w-4 animate-spin" /> Carregando acessos...</div>
      ) : (
        <div className="divide-y divide-zinc-100">
          {members.map((member) => {
            const isOwner = member.role === 'owner';
            const canEdit = !isOwner && member.user_id !== currentUser.id;
            return (
              <div key={member.id} className="py-4 first:pt-1 last:pb-1">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-900">{member.invited_name || (isOwner ? currentUser.name : 'Integrante convidado')}</p>
                    <p className="mt-0.5 text-xs text-zinc-500">{member.invited_email || (isOwner ? currentUser.email : 'E-mail não informado')}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs ${member.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-500'}`}>{member.is_active ? 'Acesso ativo' : 'Acesso desativado'}</span>
                    <select value={member.role} disabled={!canEdit || savingId === member.id} onChange={(e) => changeRole(member, e.target.value as Exclude<AccessRole, 'owner'>)} className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 disabled:opacity-60">
                      {isOwner && <option value="owner">Proprietário</option>}
                      <option value="manager">Gerente</option>
                      <option value="receptionist">Recepcionista</option>
                      <option value="professional" disabled={member.role !== 'professional'}>Profissional</option>
                    </select>
                    {canEdit && <button type="button" disabled={savingId === member.id} onClick={() => void updateMember(member, { is_active: !member.is_active })} className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 disabled:opacity-60">{member.is_active ? 'Desativar' : 'Reativar'}</button>}
                  </div>
                </div>
                {canEdit && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-medium text-zinc-600">Configurar permissões</summary>
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {permissionLabels.map(({ key, label }) => {
                        const fixedByRole = member.role === 'manager' && (key === 'manage_team' || key === 'manage_services');
                        return <label key={key} className="flex items-center gap-2 text-xs text-zinc-700">
                          <input type="checkbox" checked={fixedByRole || member.permissions?.[key] === true} disabled={fixedByRole || savingId === member.id} onChange={(e) => togglePermission(member, key, e.target.checked)} className="rounded border-zinc-300" />
                          {label}
                        </label>;
                      })}
                    </div>
                  </details>
                )}
              </div>
            );
          })}
          {members.length === 0 && <p className="py-5 text-sm text-zinc-500">Nenhuma conta vinculada à equipe.</p>}
        </div>
      )}
    </section>
  );
}
