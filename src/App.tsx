import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { SiteLayout, Protected } from './components/SiteLayout';
import { PostLoginLandingSwitcher } from './components/PostLoginLandingSwitcher';


const LandingPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.LandingPage })));
const InfoPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.InfoPage })));
const AboutPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.AboutPage })));
const AboutFounderPage = lazy(() => import('./pages/AboutFounderPage').then(m => ({ default: m.AboutFounderPage })));
const PricingPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.PricingPage })));
const PricingRatesPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.PricingRatesPage })));
const LoginPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.LoginPage })));
const CampusHomePage = lazy(() => import('./pages/CampusHomePage').then(m => ({ default: m.CampusHomePage })));
const OrderPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.OrderPage })));
const LegalPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.LegalPage })));
const DownloadPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.DownloadPage })));
const MentorshipPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.MentorshipPage })));
const MentorshipComingSoonPage = lazy(() => import('./pages/MentorshipComingSoonPage').then(m => ({ default: m.MentorshipComingSoonPage })));

const ExploreManualsPage = lazy(() =>
  import('./pages/ExploreManualsPage').then(m => ({ default: m.ExploreManualsPage })),
);
const ManualDetailsPage = lazy(() =>
  import('./pages/ManualDetailsPage').then(m => ({ default: m.ManualDetailsPage })),
);

const LibraryShell = lazy(() => import('./pages/library/LibraryShell').then(m => ({ default: m.LibraryShell })));
const LibraryIndexRedirect = lazy(() => import('./pages/library/LibraryOnboarding').then(m => ({ default: m.LibraryIndexRedirect })));
const LibraryOnboardingPage = lazy(() => import('./pages/library/LibraryOnboarding').then(m => ({ default: m.LibraryOnboardingPage })));
const LibraryHomePage = lazy(() => import('./pages/library/LibraryHome').then(m => ({ default: m.LibraryHomePage })));
const LibraryInsightsPage = lazy(() => import('./pages/library/LibraryInsights').then(m => ({ default: m.LibraryInsightsPage })));
const LibraryResourceDetailPage = lazy(() => import('./pages/library/LibraryResourceDetail').then(m => ({ default: m.LibraryResourceDetailPage })));
const LibraryMyLibraryPage = lazy(() => import('./pages/library/LibrarySaved').then(m => ({ default: m.LibraryMyLibraryPage })));
const NotesStorePage = lazy(() => import('./pages/NotesStorePage').then(m => ({ default: m.NotesStorePage })));
const EchoWalletPage = lazy(() => import('./pages/EchoWalletPage').then(m => ({ default: m.EchoWalletPage })));
const ReferAmbassadorPage = lazy(() => import('./pages/ReferAmbassadorPage').then(m => ({ default: m.ReferAmbassadorPage })));
const AmbassadorPublicPage = lazy(() => import('./pages/ReferAmbassadorPage').then(m => ({ default: m.AmbassadorPublicPage })));
const MiniServicesPage = lazy(() => import('./pages/MiniServicesPage').then(m => ({ default: m.MiniServicesPage })));
const MiniServicesPublicPage = lazy(() => import('./pages/MiniServicesPage').then(m => ({ default: m.MiniServicesPublicPage })));
const RoadmapHubPage = lazy(() => import('./pages/RoadmapPage').then(m => ({ default: m.RoadmapHubPage })));
const RoadmapDetailPage = lazy(() => import('./pages/RoadmapPage').then(m => ({ default: m.RoadmapDetailPage })));

const ApplicationPage = lazy(() => import('./pages/Workflows').then(m => ({ default: m.ApplicationPage })));
const ApplicationConfirmationPage = lazy(() =>
  import('./pages/Workflows').then(m => ({ default: m.ApplicationConfirmationPage })),
);
const AdminWorkspace = lazy(() => import('./pages/Workflows').then(m => ({ default: m.AdminWorkspace })));
const CustomerOrders = lazy(() => import('./pages/Workflows').then(m => ({ default: m.CustomerOrders })));
const HandoverVerifyPage = lazy(() => import('./pages/Workflows').then(m => ({ default: m.HandoverVerifyPage })));
const ProfileWorkspace = lazy(() => import('./pages/Workflows').then(m => ({ default: m.ProfileWorkspace })));
const RunnerWorkspace = lazy(() => import('./pages/Workflows').then(m => ({ default: m.RunnerWorkspace })));
const WriterWorkspace = lazy(() => import('./pages/Workflows').then(m => ({ default: m.WriterWorkspace })));

const AdminRunnerApplicationDetailPage = lazy(() =>
  import('./components/AdminRunnerApplications').then(m => ({ default: m.AdminRunnerApplicationDetailPage })),
);
const ComponentShowcase = lazy(() =>
  import('./components/ui/ComponentShowcase').then(m => ({ default: m.ComponentShowcase })),
);

function RoleHome() {
  return <CampusHomePage />;
}

export default function App() {
  return (
    <>
      {import.meta.env.DEV ? <PostLoginLandingSwitcher /> : null}
      <Routes>
        <Route element={<SiteLayout />}>
          <Route index element={<LandingPage />} />
          <Route path="how-it-works" element={<InfoPage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="about-founder" element={<AboutFounderPage />} />
          <Route path="pricing" element={<PricingPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="mentorship" element={<MentorshipComingSoonPage />} />
          <Route path="library" element={<LibraryShell />}>
            <Route index element={<LibraryIndexRedirect />} />
            <Route path="onboarding" element={<LibraryOnboardingPage />} />
            <Route path="home" element={<LibraryHomePage />} />
            <Route path="insights" element={<LibraryInsightsPage />} />
            <Route path="browse" element={<LibraryHomePage />} />
            <Route path="stream/:streamSlug" element={<LibraryHomePage />} />
            <Route path="course/:courseSlug" element={<LibraryHomePage />} />
            <Route path="resource/:resourceId" element={<LibraryResourceDetailPage />} />
            <Route path="store" element={<NotesStorePage />} />
            <Route path="my-library" element={<LibraryMyLibraryPage />} />
          </Route>
          <Route path="services" element={<MiniServicesPublicPage />} />
          <Route path="ambassador" element={<AmbassadorPublicPage />} />
          <Route path="roadmap" element={<RoadmapHubPage />} />
          <Route path="roadmap/bpharm" element={<RoadmapDetailPage track="bpharm" />} />
          <Route path="roadmap/btech" element={<RoadmapDetailPage track="btech" />} />
          <Route path="roadmaps" element={<Navigate to="/roadmap" replace />} />
          <Route path="roadmaps/bpharm" element={<Navigate to="/roadmap/bpharm" replace />} />
          <Route path="roadmaps/btech" element={<Navigate to="/roadmap/btech" replace />} />
          <Route path="download" element={<DownloadPage />} />
          <Route path="join/:kind" element={<ApplicationPage />} />
          <Route path="terms" element={<LegalPage kind="terms" />} />
          <Route path="privacy" element={<LegalPage kind="privacy" />} />
          {import.meta.env.DEV && <Route path="showcase" element={<ComponentShowcase />} />}
          {import.meta.env.DEV && <Route path="__course-flow-preview" element={<OrderPage />} />}
          <Route path="app" element={<Protected><RoleHome /></Protected>} />
          <Route path="app/explore" element={<Protected><ExploreManualsPage /></Protected>} />
          <Route path="app/explore/:subjectId" element={<Protected><ManualDetailsPage /></Protected>} />
          <Route path="app/mentorship" element={<Protected><MentorshipPage /></Protected>} />
          <Route path="app/orders" element={<Protected><CustomerOrders /></Protected>} />
          <Route path="app/orders/new" element={<Protected><OrderPage /></Protected>} />
          <Route path="app/pricing" element={<Protected><PricingRatesPage /></Protected>} />
          <Route path="app/wallet" element={<Protected><EchoWalletPage /></Protected>} />
          <Route path="app/services" element={<Protected><MiniServicesPage /></Protected>} />
          <Route path="app/refer" element={<Protected><ReferAmbassadorPage /></Protected>} />
          <Route path="app/writer" element={<Protected><WriterWorkspace /></Protected>} />
          <Route path="app/runner" element={<Protected><RunnerWorkspace /></Protected>} />
          <Route path="app/profile" element={<Protected><ProfileWorkspace /></Protected>} />
          <Route path="app/application/:applicationId" element={<Protected><ApplicationConfirmationPage /></Protected>} />
          <Route path="app/handover" element={<Protected><HandoverVerifyPage /></Protected>} />
          <Route path="admin" element={<Protected admin><AdminWorkspace /></Protected>} />
          <Route
            path="admin/runner-applications/:applicationId"
            element={<Protected admin><AdminRunnerApplicationDetailPage /></Protected>}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </>
  );
}
