import { AuthGate } from './components/AuthGate';
import { PublicBookingPage } from './pages/PublicBookingPage';
export default function App() {
 const match=window.location.pathname.match(/^\/agendar\/([^/]+)\/?$/);
 if(match)return <PublicBookingPage slug={decodeURIComponent(match[1])}/>;
 return <AuthGate/>;
}
