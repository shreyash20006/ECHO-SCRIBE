import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { SiteLayout, Protected } from './components/SiteLayout';

const LandingPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.LandingPage })));
const InfoPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.InfoPage })));
const AboutPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.AboutPage })));
const AboutFounderPage = lazy(() => import('./pages/AboutFounderPage').then(m => ({ default: m.AboutFounderPage })));
const PricingPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.PricingPage })));
const PricingRatesPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.PricingRatesPage })));
const LoginPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.LoginPage })));
const DashboardPage = lazy(() => import('./pages/Pages').then(m => ({ default: m.DashboardPage })));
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

const LibraryLandingPage = lazy(() => import('./pages/DigitalLibraryPages').then(m => ({ default: m.LibraryLandingPage })));
const LibraryBrowsePage = lazy(() => import('./pages/DigitalLibraryPages').then(m => ({ default: m.LibraryBrowsePage })));
const LibraryStreamPage = lazy(() => import('./pages/DigitalLibraryPages').then(m => ({ default: m.LibraryStreamPage })));
const LibraryResourceDetailPage = lazy(() => import('./pages/DigitalLibraryPages').then(m => ({ default: m.LibraryResourceDetailPage })));
const MyLibraryPage = lazy(() => import('./pages/DigitalLibraryPages').then(m => ({ default: m.MyLibraryPage })));
const NotesStorePage = lazy(() => import('./pages/NotesStorePage').then(m => ({ default: m.NotesStorePage })));
const EchoWalletPage = lazy(() => import('./pages/EchoWalletPage').then(m => ({ default: m.EchoWalletPage })));
const ReferAmbassadorPage = lazy(() => import('./pages/ReferAmbassadorPage').then(m => ({ default: m.ReferAmbassadorPage })));
const AmbassadorPublicPage = lazy(() => import('./pages/ReferAmbassadorPage').then(m => ({ default: m.AmbassadorPublicPage })));
const MiniServicesPage = lazy(() => import('./pages/MiniServicesPage').then(m => ({ default: m.MiniServicesPage })));
const MiniServicesPublicPage = lazy(() => import('./pages/MiniServicesPage').then(m => ({ default: m.MiniServicesPublicPage })));
const RoadmapHubPage = lazy(() => import('./pages/RoadmapPage').then(m => ({ default: m.RoadmapHubPage })));
const RoadmapDetailPage = lazy(() => import('./pages/RoadmapPage').then(m => ({ default: m.RoadmapDetailPage })));
const OpportunitiesPage = lazy(() => import('./pages/OpportunitiesPage').then(m => ({ default: m.OpportunitiesPage })));
const SavedItemsPage = lazy(() => import('./pages/SavedItemsPage').then(m => ({ default: m.SavedItemsPage })));
const SupportPage = lazy(() => import('./pages/SupportPage').then(m => ({ default: m.SupportPage })));
const AlertsPage = lazy(() => import('./pages/AlertsPage').then(m => ({ default: m.AlertsPage })));
const MentorWorkspace = lazy(() => import('./pages/MentorWorkspace').then(m => ({ default: m.MentorWorkspace })));
const OrganisationWorkspace = lazy(() => import('./pages/OrganisationWorkspace').then(m => ({ default: m.OrganisationWorkspace })));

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
const AdminUserDirectoryPage = lazy(() =>
  import('./pages/AdminUserDirectoryPage').then(m => ({ default: m.AdminUserDirectoryPage })),
);
const AdminCustomer360Page = lazy(() =>
  import('./pages/AdminCustomer360Page').then(m => ({ default: m.AdminCustomer360Page })),
);
const ComponentShowcase = lazy(() =>
  import('./components/ui/ComponentShowcase').then(m => ({ default: m.ComponentShowcase })),
);

function RoleHome() {
  return <DashboardPage />;
}

export default function App() {
  return (
      <Routes>
        <Route element={<SiteLayout />}>
          <Route index element={<LandingPage />} />
          <Route path="how-it-works" element={<InfoPage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="about-founder" element={<AboutFounderPage />} />
          <Route path="pricing" element={<PricingPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="mentorship" element={<MentorshipComingSoonPage />} />
          <Route path="library" element={<LibraryLandingPage />} />
          <Route path="library/browse" element={<LibraryBrowsePage />} />
          <Route path="library/stream/:streamSlug" element={<LibraryStreamPage />} />
          <Route path="library/course/:courseSlug" element={<LibraryStreamPage />} />
          <Route path="library/resource/:resourceId" element={<LibraryResourceDetailPage />} />
          <Route path="library/store" element={<NotesStorePage />} />
          <Route path="library/my-library" element={<Protected><MyLibraryPage /></Protected>} />
          <Route path="services" element={<MiniServicesPublicPage />} />
          <Route path="opportunities" element={<OpportunitiesPage />} />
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
          <Route path="app/saved" element={<Protected><SavedItemsPage /></Protected>} />
          <Route path="app/support" element={<Protected><SupportPage /></Protected>} />
          <Route path="app/alerts" element={<Protected><AlertsPage /></Protected>} />
          <Route path="app/mentor" element={<Protected><MentorWorkspace /></Protected>} />
          <Route path="app/organisation" element={<Protected><OrganisationWorkspace /></Protected>} />
          <Route path="app/writer" element={<Protected><WriterWorkspace /></Protected>} />
          <Route path="app/runner" element={<Protected><RunnerWorkspace /></Protected>} />
          <Route path="app/profile" element={<Protected><ProfileWorkspace /></Protected>} />
          <Route path="app/application/:applicationId" element={<Protected><ApplicationConfirmationPage /></Protected>} />
          <Route path="app/handover" element={<Protected><HandoverVerifyPage /></Protected>} />
          <Route path="admin" element={<Protected admin><AdminWorkspace /></Protected>} />
          <Route path="admin/users" element={<Protected admin><AdminUserDirectoryPage /></Protected>} />
          <Route path="admin/users/:userId" element={<Protected admin><AdminCustomer360Page /></Protected>} />
          <Route
            path="admin/runner-applications/:applicationId"
            element={<Protected admin><AdminRunnerApplicationDetailPage /></Protected>}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
  );
}
