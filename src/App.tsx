/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AppProvider, useApp } from './context/AppContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { ErrorState, PageSkeleton } from './components/ui/StateViews';
import { OverviewPage } from './pages/OverviewPage';
import { SchedulePage } from './pages/SchedulePage';
import { ClientsPage } from './pages/ClientsPage';
import { ServicesPage } from './pages/ServicesPage';
import { TeamPage } from './pages/TeamPage';
import { CashPage } from './pages/CashPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';

function WorkspaceContent() {
  const { activeSection, isLoading, error, reloadWorkspace } = useApp();

  if (isLoading) {
    return <PageSkeleton rows={6} />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={reloadWorkspace} />;
  }

  switch (activeSection) {
    case 'overview':
      return <OverviewPage />;
    case 'schedule':
      return <SchedulePage />;
    case 'clients':
      return <ClientsPage />;
    case 'services':
      return <ServicesPage />;
    case 'team':
      return <TeamPage />;
    case 'cash':
      return <CashPage />;
    case 'reports':
      return <ReportsPage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <OverviewPage />;
  }
}

export default function App() {
  return (
    <AppProvider>
      <DashboardLayout>
        <WorkspaceContent />
      </DashboardLayout>
    </AppProvider>
  );
}
