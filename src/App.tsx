import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { SiteLayout, Protected } from './components/SiteLayout';
import { LandingPage, InfoPage, AboutPage, PricingPage, DownloadPage, LoginPage, DashboardPage, OrderPage, LegalPage, MentorshipPage } from './pages/Pages';
import { ExploreManualsPage } from './pages/ExploreManualsPage';
import { ManualDetailsPage } from './pages/ManualDetailsPage';
import { ApplicationPage, ApplicationConfirmationPage, AdminWorkspace, CustomerOrders, HandoverVerifyPage, ProfileWorkspace, RunnerWorkspace, WriterWorkspace } from './pages/Workflows';
import { ComponentShowcase } from './components/ui/ComponentShowcase';
import { AdminRunnerApplicationDetailPage } from './components/AdminRunnerApplications';
import { useAuth } from './auth/AuthProvider';
import { isNativeApp } from './lib/nativeBridge';
import { getRoleLandingPath } from './lib/nativeRouting.js';

function RoleHome() {
  const { roles } = useAuth();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const nativeApp = isNativeApp();
  const state = location.state as { fromBack?: boolean } | null;

  if (nativeApp && (searchParams.get('home') === '1' || state?.fromBack)) {
    return <DashboardPage />;
  }

  const landingPath = getRoleLandingPath(roles);
  if (landingPath !== '/app') {
    return <Navigate to={landingPath} replace />;
  }
  return <DashboardPage />;
}

export default function App() { return <Routes><Route element={<SiteLayout/>}><Route index element={<LandingPage/>}/><Route path="how-it-works" element={<InfoPage/>}/><Route path="about" element={<AboutPage/>}/><Route path="pricing" element={<PricingPage/>}/><Route path="download" element={<DownloadPage/>}/><Route path="login" element={<LoginPage/>}/><Route path="join/:kind" element={<ApplicationPage/>}/><Route path="terms" element={<LegalPage kind="terms"/>}/><Route path="privacy" element={<LegalPage kind="privacy"/>}/>{import.meta.env.DEV&&<Route path="showcase" element={<ComponentShowcase/>}/>}{import.meta.env.DEV&&<Route path="__course-flow-preview" element={<OrderPage/>}/>}<Route path="app" element={<Protected><RoleHome/></Protected>}/><Route path="app/explore" element={<Protected><ExploreManualsPage/></Protected>}/><Route path="app/explore/:subjectId" element={<Protected><ManualDetailsPage/></Protected>}/><Route path="app/mentorship" element={<Protected><MentorshipPage/></Protected>}/><Route path="app/orders" element={<Protected><CustomerOrders/></Protected>}/><Route path="app/orders/new" element={<Protected><OrderPage/></Protected>}/><Route path="app/writer" element={<Protected><WriterWorkspace/></Protected>}/><Route path="app/runner" element={<Protected><RunnerWorkspace/></Protected>}/><Route path="app/profile" element={<Protected><ProfileWorkspace/></Protected>}/><Route path="app/application/:applicationId" element={<Protected><ApplicationConfirmationPage/></Protected>}/><Route path="app/handover" element={<Protected><HandoverVerifyPage/></Protected>}/><Route path="admin" element={<Protected admin><AdminWorkspace/></Protected>}/><Route path="admin/runner-applications/:applicationId" element={<Protected admin><AdminRunnerApplicationDetailPage/></Protected>}/><Route path="*" element={<Navigate to="/" replace/>}/></Route></Routes>; }
