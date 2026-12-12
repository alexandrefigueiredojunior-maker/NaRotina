import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { Scissors, Mail, LockKeyhole, UserRound, Phone, Building2, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { AppProvider } from '../context/AppContext';
import { AppWorkspace } from '../AppWorkspace';
import { Company, UserProfile } from '../types/domain';
import { supabase } from '../services/supabaseClient';

type Membership = {
  id: string;
  company_id: string;
  role: 'owner' | 'manager' | 'receptionist' | 'professional';
  permissions: Record<string, boolean>;
  is_active: boolean;
};

type Identity = {
  user: User;
  profile: { full_name: string; phone: string; avatar_url: string };
  member: Membership | null;
  company: Company | null;
  appUser: UserProfile | null;
};

function friendlyError(message: string) {
  if (/Invalid login credentials/i.test(message)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(message)) return 'Confirme seu e-mail antes de entrar.';
  if (/User already registered/i.test(message)) return 'Este e-mail já possui uma conta. Faça login.';
  if (/Password should be at least/i.test(message)) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (/rate limit/i.test(message)) return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
  return message;
}

function AuthScreen({ onRecovery }: { onRecovery: (active: boolean) => void }) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'recovery'>(
    new URLSearchParams(window.location.search).get('mode') === 'recovery' ? 'recovery' : 'login'
  );
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => onRecovery(mode === 'recovery'), [mode, onRecovery]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase) {
      setError('A conexão com o Supabase não está configurada neste ambiente.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'signup') {
        if (password.length < 8) throw new Error('Use uma senha com pelo menos 8 caracteres.');
        if (password !== confirmPassword) throw new Error('As senhas não coincidem.');
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            data: { full_name: name.trim(), phone: phone.trim() },
            emailRedirectTo: window.location.origin,
          },
        });
        if (signUpError) throw signUpError;
        if (data.session) {
          setNotice('Conta criada. Vamos configurar seu estabelecimento.');
        } else {
          setNotice('Conta criada! Enviamos um link de confirmação para seu e-mail. Confirme para continuar.');
          setMode('login');
        }
      } else if (mode === 'login') {
        const { error: loginError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (loginError) throw loginError;
      } else if (mode === 'forgot') {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(
          email.trim().toLowerCase(),
          { redirectTo: window.location.origin + '/?mode=recovery' }
        );
        if (resetError) throw resetError;
        setNotice('Se existir uma conta para esse e-mail, enviaremos as instruções de recuperação.');
      } else {
        if (password.length < 8) throw new Error('Use uma senha com pelo menos 8 caracteres.');
        if (password !== confirmPassword) throw new Error('As senhas não coincidem.');
        const { error: updateError } = await supabase.auth.updateUser({ password });
        if (updateError) throw updateError;
        await supabase.auth.signOut();
        window.history.replaceState({}, '', window.location.pathname);
        setMode('login');
        setPassword('');
        setConfirmPassword('');
        setNotice('Senha atualizada. Entre com sua nova senha.');
      }
    } catch (err) {
      setError(friendlyError(err instanceof Error ? err.message : 'Não foi possível concluir a operação.'));
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'signup' ? 'Crie sua conta' : mode === 'forgot' ? 'Recuperar senha' : mode === 'recovery' ? 'Nova senha' : 'Bem-vindo de volta';
  const subtitle = mode === 'signup' ? 'Comece a organizar seu negócio com o NaRotina.' : mode === 'forgot' ? 'Enviaremos um link para redefinir sua senha.' : mode === 'recovery' ? 'Escolha uma senha nova para sua conta.' : 'Entre para acessar seu estabelecimento.';

  return (
    <main className="min-h-screen bg-[#f6f5f2] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="flex items-center justify-center gap-3 mb-8">
          <div className="h-11 w-11 rounded-2xl bg-[#171717] text-amber-400 flex items-center justify-center"><Scissors className="h-5 w-5" /></div>
          <span className="text-2xl font-semibold tracking-tight text-zinc-900">NaRotina</span>
        </div>
        <section className="rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 shadow-sm">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{title}</h1>
          <p className="mt-2 text-sm text-zinc-500">{subtitle}</p>
          <form onSubmit={submit} className="mt-7 space-y-4">
            {mode === 'signup' && <>
              <Field icon={<UserRound />} label="Seu nome" value={name} onChange={setName} placeholder="Nome completo" required />
              <Field icon={<Phone />} label="Celular" value={phone} onChange={setPhone} placeholder="(00) 00000-0000" />
            </>}
            {mode !== 'recovery' && <Field icon={<Mail />} label="E-mail" value={email} onChange={setEmail} placeholder="voce@email.com" type="email" required />}
            {mode !== 'forgot' && <>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-zinc-700">{mode === 'recovery' ? 'Nova senha' : 'Senha'}</label>
                <div className="relative">
                  <LockKeyhole className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  <input type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="Mínimo de 8 caracteres" className="w-full rounded-lg border border-zinc-300 bg-white py-3 pl-10 pr-11 text-sm outline-none transition focus:border-amber-600 focus:ring-2 focus:ring-amber-600/10" />
                  <button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
              </div>
              {(mode === 'signup' || mode === 'recovery') && <div>
                <label className="mb-1.5 block text-sm font-medium text-zinc-700">Confirme a senha</label>
                <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required minLength={8} autoComplete="new-password" placeholder="Digite novamente" className="w-full rounded-lg border border-zinc-300 px-3 py-3 text-sm outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-600/10" />
              </div>}
            </>}
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
            {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">{notice}</p>}
            <button disabled={busy} type="submit" className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#171717] px-4 py-3 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60">
              {busy && <LoaderCircle className="h-4 w-4 animate-spin" />}
              {busy ? 'Aguarde...' : mode === 'signup' ? 'Criar conta' : mode === 'forgot' ? 'Enviar link de recuperação' : mode === 'recovery' ? 'Salvar nova senha' : 'Entrar'}
            </button>
          </form>
          <div className="mt-6 flex flex-col items-center gap-3 text-sm">
            {mode === 'login' && <>
              <button onClick={() => { setMode('forgot'); setError(''); setNotice(''); }} className="font-medium text-amber-700 hover:text-amber-800">Esqueci minha senha</button>
              <p className="text-zinc-500">Ainda não tem conta? <button onClick={() => { setMode('signup'); setError(''); setNotice(''); }} className="font-semibold text-zinc-900 hover:underline">Criar conta</button></p>
            </>}
            {mode !== 'login' && mode !== 'recovery' && <button onClick={() => { setMode('login'); setError(''); setNotice(''); }} className="font-medium text-zinc-700 hover:underline">Voltar para entrar</button>}
          </div>
        </section>
        <p className="mt-6 text-center text-xs text-zinc-400">Sua rotina, organizada em um só lugar.</p>
      </div>
    </main>
  );
}

function Field({ icon, label, value, onChange, placeholder, type = 'text', required = false }: {
  icon: ReactNode; label: string; value: string; onChange: (value: string) => void;
  placeholder: string; type?: string; required?: boolean;
}) {
  return <div>
    <label className="mb-1.5 block text-sm font-medium text-zinc-700">{label}</label>
    <div className="relative">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400">{icon}</span>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} required={required} placeholder={placeholder} autoComplete={type === 'email' ? 'email' : 'name'} className="w-full rounded-lg border border-zinc-300 bg-white py-3 pl-10 pr-3 text-sm outline-none transition focus:border-amber-600 focus:ring-2 focus:ring-amber-600/10" />
    </div>
  </div>;
}

function SetupCompany({ user, onCreated }: { user: User; onCreated: () => void }) {
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState(String(user.user_metadata?.phone ?? ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function createCompany(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError('');
    try {
      const fullName = String(user.user_metadata?.full_name ?? user.email?.split('@')[0] ?? 'Proprietário');
      const { error: profileError } = await supabase.from('profiles').upsert({
        id: user.id, full_name: fullName, phone: phone.trim() || null,
      }, { onConflict: 'id' });
      if (profileError) throw profileError;

      const slugBase = companyName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'estabelecimento';
      const slug = slugBase + '-' + crypto.randomUUID().slice(0, 8);
      const { error: companyError } = await supabase.from('companies').insert({
        name: companyName.trim(), slug, business_type: 'barbershop',
        phone: phone.trim() || null, email: user.email ?? null, created_by: user.id,
      });
      if (companyError) throw companyError;
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar o estabelecimento.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="min-h-screen bg-[#f6f5f2] flex items-center justify-center px-4 py-10">
    <section className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 shadow-sm">
      <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><Building2 className="h-5 w-5" /></div>
      <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">Só falta uma etapa</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900">Cadastre seu estabelecimento</h1>
      <p className="mt-2 text-sm text-zinc-500">Vamos criar o espaço da sua empresa. Você será cadastrado como proprietário.</p>
      <form onSubmit={createCompany} className="mt-7 space-y-4">
        <Field icon={<Building2 />} label="Nome do estabelecimento" value={companyName} onChange={setCompanyName} placeholder="Ex.: Barbearia Central" required />
        <Field icon={<Phone />} label="Celular / WhatsApp" value={phone} onChange={setPhone} placeholder="(00) 00000-0000" />
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
        <button disabled={busy || companyName.trim().length < 2} type="submit" className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#171717] px-4 py-3 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-60">
          {busy && <LoaderCircle className="h-4 w-4 animate-spin" />}
          {busy ? 'Criando...' : 'Criar meu estabelecimento'}
        </button>
      </form>
      <button onClick={() => supabase?.auth.signOut()} className="mt-4 w-full text-center text-sm text-zinc-500 hover:text-zinc-800">Sair da conta</button>
    </section>
  </main>;
}

function roleToAppRole(role: Membership['role']): UserProfile['role'] {
  return role === 'owner' ? 'proprietario' : role === 'manager' ? 'gerente' : role === 'receptionist' ? 'recepcionista' : 'profissional';
}

export function AuthGate() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [identityLoading, setIdentityLoading] = useState(false);
  const [identityError, setIdentityError] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(new URLSearchParams(window.location.search).get('mode') === 'recovery');
  const [refreshKey, setRefreshKey] = useState(0);

  const loadIdentity = useCallback(async (user: User) => {
    if (!supabase) return;
    setIdentityLoading(true);
    setIdentityError('');
    try {
      const metadataName = String(user.user_metadata?.full_name ?? user.email?.split('@')[0] ?? 'Usuário');
      const metadataPhone = String(user.user_metadata?.phone ?? '');
      const { error: profileUpsertError } = await supabase.from('profiles').upsert({
        id: user.id, full_name: metadataName, phone: metadataPhone || null,
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (profileUpsertError) throw profileUpsertError;

      const { data: profile, error: profileError } = await supabase.from('profiles')
        .select('full_name, phone, avatar_url').eq('id', user.id).single();
      if (profileError) throw profileError;

      const { data: member, error: memberError } = await supabase.from('company_members')
        .select('id, company_id, role, permissions, is_active')
        .eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle();
      if (memberError) throw memberError;
      if (!member) {
        setIdentity({
          user, profile: { full_name: profile.full_name ?? metadataName, phone: profile.phone ?? '', avatar_url: profile.avatar_url ?? '' },
          member: null, company: null, appUser: null,
        });
        return;
      }

      const { data: company, error: companyError } = await supabase.from('companies')
        .select('id, name, legal_name, phone, email, cnpj, address, city_state, timezone').eq('id', member.company_id).single();
      if (companyError) throw companyError;

      const { data: professional } = await supabase.from('professionals')
        .select('id').eq('member_id', member.id).eq('company_id', member.company_id).maybeSingle();

      const appCompany: Company = {
        id: company.id, name: company.name, tradeName: company.legal_name ?? company.name, phone: company.phone ?? '',
        email: company.email ?? user.email ?? '', address: company.address ?? '', cityState: company.city_state ?? '',
        cnpj: company.cnpj ?? '', timezone: company.timezone ?? 'America/Sao_Paulo',
      };
      const appUser: UserProfile = {
        id: user.id, companyId: company.id, name: profile.full_name ?? metadataName,
        email: user.email ?? '', phone: profile.phone ?? '', avatarUrl: profile.avatar_url ?? '',
        role: roleToAppRole(member.role), professionalId: professional?.id,
        permissions: member.permissions ?? {},
      };
      setIdentity({
        user, profile: { full_name: appUser.name, phone: appUser.phone, avatar_url: appUser.avatarUrl },
        member, company: appCompany, appUser,
      });
    } catch (err) {
      setIdentityError(err instanceof Error ? err.message : 'Não foi possível carregar seu acesso.');
      setIdentity(null);
    } finally {
      setIdentityLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // A renovação do token não representa uma troca de usuário.
      // Ignorá-la evita recarregar a identidade e remontar o AppWorkspace
      // quando o usuário retorna a uma aba em segundo plano.
      if (event === 'TOKEN_REFRESHED') return;

      const nextUser = session?.user ?? null;
      setAuthUser((currentUser) => {
        // Eventos repetidos para o mesmo usuário não devem reinicializar
        // o workspace. USER_UPDATED continua atualizando os metadados.
        if (currentUser?.id === nextUser?.id && event !== 'USER_UPDATED') {
          return currentUser;
        }
        return nextUser;
      });

      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
    });
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) setIdentityError(error.message);
      setAuthUser(data.session?.user ?? null);
      setAuthReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!authUser) {
      setIdentity(null);
      setIdentityLoading(false);
      return;
    }
    void loadIdentity(authUser);
  }, [authReady, authUser, loadIdentity, refreshKey]);

  const setRecovery = useCallback((active: boolean) => setRecoveryMode(active), []);

  if (!supabase) return <div className="min-h-screen flex items-center justify-center p-6 text-sm text-red-700">Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY para habilitar o acesso.</div>;
  if (!authReady || identityLoading) return <div className="min-h-screen flex items-center justify-center gap-3 bg-[#f6f5f2] text-sm text-zinc-500"><LoaderCircle className="h-5 w-5 animate-spin" /> Carregando sua conta...</div>;
  if (!authUser) return <AuthScreen onRecovery={setRecovery} />;
  if (recoveryMode) return <AuthScreen onRecovery={setRecovery} />;
  if (identityError) return <main className="min-h-screen flex items-center justify-center p-6"><div className="max-w-md text-center"><p className="font-semibold text-zinc-900">Não foi possível validar seu acesso</p><p className="mt-2 text-sm text-zinc-500">{identityError}</p><button onClick={() => setRefreshKey(v => v + 1)} className="mt-5 rounded-lg bg-zinc-900 px-4 py-2 text-sm text-white">Tentar novamente</button></div></main>;
  if (!identity?.member || !identity.company) return <SetupCompany user={authUser} onCreated={() => setRefreshKey(v => v + 1)} />;
  if (!identity.appUser) return <div className="min-h-screen flex items-center justify-center text-sm text-zinc-500">Preparando seu ambiente...</div>;
  return <AppProvider currentUser={identity.appUser} company={identity.company}><AppWorkspace /></AppProvider>;
}
