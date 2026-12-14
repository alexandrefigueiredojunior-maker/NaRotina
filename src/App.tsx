import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { PublicBookingPage } from './pages/PublicBookingPage';
export default function App() {
 const match=window.location.pathname.match(/^\/agendar\/([^/]+)\/?$/);
 return (
  <ErrorBoundary>
   {match ? <PublicBookingPage slug={decodeURIComponent(match[1])}/> : <AuthGate/>}
  </ErrorBoundary>
 );
}
