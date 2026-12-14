import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Settings,
  Shield,
  SlidersHorizontal,
  UserRound,
  Users,
  ListOrdered,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { NavSection, SettingsTab } from '../types/domain';
import { ROLE_LABELS } from '../utils/formatters';
import { Avatar } from '../components/ui/Avatar';
import { ProfilePanel } from '../components/ProfilePanel';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

function ServicesIcon({ className = '' }: { className?: string }) {
  const isActive = className.includes('text-amber-400');
  return (
    <img
      src="/assets/aistudio/5062832_51364c45.png"
      alt=""
      aria-hidden="true"
      className={`h-4 w-4 shrink-0 object-contain brightness-0 invert ${
        isActive ? 'opacity-100' : 'opacity-65'
      }`}
    />
  );
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard },
  { id: 'schedule', label: 'Agenda', icon: CalendarDays },
  { id: 'walk_in_queue', label: 'Fila presencial', icon: ListOrdered },
  { id: 'clients', label: 'Clientes', icon: Users },
  { id: 'services', label: 'Serviços', icon: ServicesIcon },
  { id: 'team', label: 'Equipe', icon: UserRound },
  { id: 'cash', label: 'Caixa', icon: Wallet },
  { id: 'reports', label: 'Relatórios', icon: BarChart3 },
  { id: 'settings', label: 'Configurações', icon: Settings },
];

const SETTINGS_SUBMENU: {
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'company', label: 'Dados da Empresa', icon: Building2 },
  { id: 'hours', label: 'Horários de funcionamento', icon: Clock },
  { id: 'team', label: 'Equipe e permissões', icon: Shield },
  { id: 'booking', label: 'Regras de agendamento', icon: CalendarClock },
  { id: 'attendance', label: 'Modo de atendimento', icon: SlidersHorizontal },
  { id: 'whatsapp', label: 'Integração com WhatsApp', icon: MessageSquare },
  { id: 'bot', label: 'Personalização do robô', icon: MessageSquare },
  { id: 'system', label: 'Preferências do sistema', icon: SlidersHorizontal },
];

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const {
    activeSection,
    setActiveSection,
    activeSettingsTab,
    setActiveSettingsTab,
    settings,
    currentUser,
    permissions,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    setIsProfileOpen,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (item.id === 'team') return permissions.canManageTeam;
    if (item.id === 'services') return permissions.canManageServices;
    if (item.id === 'cash') return permissions.canManageCash;
    if (item.id === 'reports') return permissions.canViewReports;
    if (item.id === 'settings') return permissions.canManageSettings;
    return true;
  });

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
    }
    if (notifOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notifOpen]);

  const handleSelectNav = (id: NavSection) => {
    if (id === 'settings') {
      if (activeSection === 'settings') {
        setSettingsMenuOpen((prev) => !prev);
      } else {
        setActiveSection('settings');
        setSettingsMenuOpen(true);
      }
      return;
    }
    setActiveSection(id);
    setSettingsMenuOpen(false);
    setMobileMenuOpen(false);
  };

  const handleSelectSettingsTab = (tab: SettingsTab) => {
    setActiveSection('settings');
    setActiveSettingsTab(tab);
    setSettingsMenuOpen(true);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F7F8F9] text-zinc-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#111318] text-zinc-100 border-r border-zinc-800">
        <div className="flex h-16 items-center px-5 border-b border-zinc-800/80">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-600/20 border border-amber-500/30 text-amber-400">
              <Clock className="h-4 w-4" />
            </div>
            <span className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap">
              NaRotina
            </span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu principal">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const isSettings = item.id === 'settings';
            const submenuVisible = isSettings && settingsMenuOpen;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  onClick={() => handleSelectNav(item.id)}
                  aria-expanded={isSettings ? submenuVisible : undefined}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-zinc-800/90 text-white'
                      : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-100'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-amber-400' : 'text-zinc-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isSettings ? (
                    submenuVisible ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    )
                  ) : null}
                </button>

                {submenuVisible ? (
                  <div className="mt-1 ml-3 pl-3 border-l border-zinc-800 space-y-0.5">
                    {SETTINGS_SUBMENU.map((sub) => {
                      const SubIcon = sub.icon;
                      const subActive = activeSection === 'settings' && activeSettingsTab === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => handleSelectSettingsTab(sub.id)}
                          className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                            subActive
                              ? 'bg-zinc-800 text-amber-400'
                              : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-100'
                          }`}
                        >
                          <SubIcon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-zinc-800/80 p-4">
          <button
            type="button"
            onClick={() => setIsProfileOpen(true)}
            className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-zinc-800/60"
          >
            <Avatar src={currentUser.avatarUrl} name={currentUser.name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-white truncate">{currentUser.name}</p>
              <p className="text-xs text-zinc-400 truncate">{ROLE_LABELS[currentUser.role]}</p>
            </div>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-zinc-950/50"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="flex w-72 max-w-[82vw] flex-col bg-[#111318] text-zinc-100 h-full shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-14 items-center justify-between px-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-600/20 border border-amber-500/30 text-amber-400">
                  <Clock className="h-3.5 w-3.5" />
                </div>
                <span className="font-display text-base font-semibold text-white">NaRotina</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu móvel">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                const isSettings = item.id === 'settings';
                const submenuVisible = isSettings && settingsMenuOpen;
                return (
                  <div key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectNav(item.id)}
                      aria-expanded={isSettings ? submenuVisible : undefined}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-3 text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-zinc-800 text-white'
                          : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-100'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${active ? 'text-amber-400' : 'text-zinc-400'}`}
                        />
                        <span>{item.label}</span>
                      </span>
                      {isSettings ? (
                        submenuVisible ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                        )
                      ) : null}
                    </button>

                    {submenuVisible ? (
                      <div className="mt-1 ml-3 pl-3 border-l border-zinc-800 space-y-0.5">
                        {SETTINGS_SUBMENU.map((sub) => {
                          const SubIcon = sub.icon;
                          const subActive = activeSection === 'settings' && activeSettingsTab === sub.id;
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => handleSelectSettingsTab(sub.id)}
                              className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left text-xs font-medium transition-colors ${
                                subActive
                                  ? 'bg-zinc-800 text-amber-400'
                                  : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-100'
                              }`}
                            >
                              <SubIcon className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{sub.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </nav>

            <div className="border-t border-zinc-800 p-4">
              <p className="text-xs text-zinc-400 truncate">{settings.company.name}</p>
              <p className="text-xs text-zinc-500 truncate mt-0.5">{settings.company.cityState}</p>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex flex-1 flex-col lg:pl-64 min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-4 border-b border-zinc-200 bg-white/95 backdrop-blur-sm px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu de navegação"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-50 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-display text-sm sm:text-base font-semibold text-zinc-900 truncate">
              {settings.company.name}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Notifications */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notificações"
                className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 transition-colors hover:bg-zinc-50"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 ? (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-semibold text-white tabular-nums">
                    {unreadCount}
                  </span>
                ) : null}
              </button>

              {notifOpen ? (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-zinc-200 bg-white shadow-lg z-40">
                  <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
                    <span className="text-sm font-semibold text-zinc-900">Notificações</span>
                    {unreadCount > 0 ? (
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="text-xs font-medium text-amber-700 hover:text-amber-800 whitespace-nowrap"
                      >
                        Marcar lidas
                      </button>
                    ) : null}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-zinc-100">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-zinc-500">
                        Nenhuma notificação no momento.
                      </div>
                    ) : (
                      notifications.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            markNotificationRead(item.id);
                            setActiveSection(item.targetSection);
                            setNotifOpen(false);
                          }}
                          className={`w-full px-4 py-3 text-left transition-colors hover:bg-zinc-50 ${
                            item.read ? 'bg-white' : 'bg-amber-50/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`text-xs ${
                                item.read
                                  ? 'font-medium text-zinc-700'
                                  : 'font-semibold text-zinc-900'
                              }`}
                            >
                              {item.title}
                            </p>
                            <span className="text-[11px] text-zinc-400 whitespace-nowrap shrink-0">
                              {item.createdAt}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-zinc-500 line-clamp-2">
                            {item.description}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Profile Access */}
            <button
              type="button"
              onClick={() => setIsProfileOpen(true)}
              className="flex h-10 items-center gap-2.5 rounded-lg border border-zinc-200 bg-white pl-1.5 pr-3 transition-colors hover:bg-zinc-50 shrink-0"
            >
              <Avatar src={currentUser.avatarUrl} name={currentUser.name} size="xs" />
              <div className="hidden sm:flex flex-col items-start text-left">
                <span className="text-xs font-semibold text-zinc-900 leading-tight whitespace-nowrap">
                  {currentUser.name}
                </span>
                <span className="text-[11px] text-zinc-500 leading-tight whitespace-nowrap">
                  {ROLE_LABELS[currentUser.role]}
                </span>
              </div>
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>

      <ProfilePanel />
    </div>
  );
}
