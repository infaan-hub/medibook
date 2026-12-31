/**
 * MediBook root (PHASE 5 â€” React Authentication).
 * Providers â†’ routes. Guest-only screens render without the app shell;
 * every app screen sits behind RequireSession (+ RequireRole/RequirePatient
 * for finer role slices). Guests never reach the shell without a login.
 * The Splash hides once the boot probe resolves.
 * PHASE 18: React.lazy + Suspense for code splitting.
 * PHASE 21: Onboarding shown only on first visit; auto-login on return.
 */

import { Suspense, lazy, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import "./i18n";
import { registerServiceWorker } from "./lib/pwa";
import { isStandalonePWA } from "./lib/platform";
import { AppShell } from "./components/AppShell";
import { DashboardRoute } from "./components/DashboardRoute";
import { RequireGuest, RequirePatient, RequireRole, RequireSession, launchPath } from "./components/guards";
import { SplashScreen, UpdatePrompt } from "./components/Splash";
import { Spinner } from "./components/ui";
import { ToastViewport } from "./components/ToastViewport";
import {
  ForgotPasswordScreen,
  LoginScreen,
  OnboardingScreen,
  RegisterScreen,
  ResetPasswordScreen,
  WelcomeScreen,
} from "./screens/auth";
import { SettingsScreen } from "./screens/patient";
import { ProfileScreen } from "./screens/profile";
import { SessionProvider, ToastProvider, useSession } from "./state/app-context";
import { RealtimeProvider } from "./realtime/RealtimeProvider";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { NotificationGate } from "./components/NotificationGate";

const CHUNK_RECOVERY_PARAM = "__chunk_recovery";

function clearChunkRecoveryMarker(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CHUNK_RECOVERY_PARAM)) return;
    url.searchParams.delete(CHUNK_RECOVERY_PARAM);
    window.history.replaceState(window.history.state, "", url.toString());
  } catch {
    // Recovery is best-effort; the app should still render if URL state is unavailable.
  }
}

/** Reload the current route once with a fresh document URL after stale chunks. */
function reloadOnceForChunkError(): boolean {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has(CHUNK_RECOVERY_PARAM)) return false;
    url.searchParams.set(CHUNK_RECOVERY_PARAM, String(Date.now()));
    window.location.replace(url.toString());
    return true;
  } catch {
    return false;
  }
}

/**
 * Lazy load with retry on ChunkLoadError.
 * Retries up to 3 times with exponential backoff.
 */
function lazyWithRetry<T extends React.ComponentType<any>>(
  importFn: () => Promise<{ default: T }>,
  maxRetries = 3
) {
  return lazy(async () => {
    let lastError: Error;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const module = await importFn();
        clearChunkRecoveryMarker();
        return module;
      } catch (error) {
        lastError = error as Error;
        // Check if it's a chunk load error
        const isChunkError = error instanceof Error && 
          (error.name === 'ChunkLoadError' || 
           error.message.includes('ChunkLoadError') ||
           error.message.includes('Loading chunk') ||
           error.message.includes('chunk') && error.message.includes('failed'));
        
        if (!isChunkError) {
          throw error;
        }
        if (attempt === maxRetries) {
          reloadOnceForChunkError();
          throw error;
        }
        // Wait before retry with exponential backoff
        await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
      }
    }
    throw lastError!;
  });
}

/* ---- Lazy-loaded page groups (PHASE 18 code splitting) ---- */

const HomeScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.HomeScreen })));
const NotFoundPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.NotFoundPage })));
const DoctorsPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorsPage })));
const ListDoctorsPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.ListDoctorsPage })));
const DoctorProfileScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorProfileScreen })));
const BookingScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.BookingScreen })));
const BookingSuccessScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.BookingSuccessScreen })));
const RescheduleScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.RescheduleScreen })));
const AppointmentsListScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AppointmentsListScreen })));
const AppointmentDetailScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AppointmentDetailScreen })));
const DoctorDashboardScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorDashboardScreen })));
const DoctorAppointmentsScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorAppointmentsScreen })));
const DoctorMedicalTreatmentScreen = lazyWithRetry(() => import("./screens/doctor-medical-treatment").then((m) => ({ default: m.DoctorMedicalTreatmentScreen })));
const DoctorAvailabilityScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorAvailabilityScreen })));
const DoctorPersonalScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorPersonalScreen })));
const DoctorOnboardingScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorOnboardingScreen })));
const NotificationsScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.NotificationsScreen })));
const CoordinatorScreen = lazyWithRetry(() => import("./screens/coordinator").then((m) => ({ default: m.CoordinatorScreen })));
const TrainingScreen = lazyWithRetry(() => import("./screens/training").then((m) => ({ default: m.TrainingScreen })));
const TrainingRequestScreen = lazyWithRetry(() => import("./screens/training-request").then((m) => ({ default: m.TrainingRequestScreen })));
const TrainingSuccessScreen = lazyWithRetry(() => import("./screens/training-success").then((m) => ({ default: m.TrainingSuccessScreen })));
const CoordinatorTrainingScreen = lazyWithRetry(() => import("./screens/coordinator-training").then((m) => ({ default: m.CoordinatorTrainingScreen })));
const DoctorTrainingScreen = lazyWithRetry(() => import("./screens/doctor-training").then((m) => ({ default: m.DoctorTrainingScreen })));
const PsychotherapyScreen = lazyWithRetry(() => import("./screens/psychotherapy").then((m) => ({ default: m.PsychotherapyScreen })));
const PsychotherapyRequestScreen = lazyWithRetry(() => import("./screens/psychotherapy-request").then((m) => ({ default: m.PsychotherapyRequestScreen })));
const PsychotherapySuccessScreen = lazyWithRetry(() => import("./screens/psychotherapy-success").then((m) => ({ default: m.PsychotherapySuccessScreen })));
const CoordinatorPsychotherapyScreen = lazyWithRetry(() => import("./screens/coordinator-psychotherapy").then((m) => ({ default: m.CoordinatorPsychotherapyScreen })));
const DoctorPsychotherapyScreen = lazyWithRetry(() => import("./screens/doctor-psychotherapy").then((m) => ({ default: m.DoctorPsychotherapyScreen })));
const AdminDashboardScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminDashboardScreen })));
const AdminUsersScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminUsersScreen })));
const AdminDoctorsScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminDoctorsScreen })));
const AdminDoctorDetailScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminDoctorDetailScreen })));
const AdminCreateUserScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminCreateUserScreen })));
const AdminCreateDoctorScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminCreateDoctorScreen })));
const AdminAuditScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminAuditScreen })));
const AdminAppointmentsScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminAppointmentsScreen })));
const AdminTrainingScreen = lazyWithRetry(() => import("./screens/admin-training").then((m) => ({ default: m.AdminTrainingScreen })));
const AdminPsychotherapyScreen = lazyWithRetry(() => import("./screens/admin-psychotherapy").then((m) => ({ default: m.AdminPsychotherapyScreen })));
const MchClinicScreen = lazyWithRetry(() => import("./screens/mch-clinic").then((m) => ({ default: m.MchClinicScreen })));
const RchEntryRedirect = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchEntryRedirect })));
const RchClinicListScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicListScreen })));
const RchClinicDetailScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicDetailScreen })));
const RchClinicCardScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicCardScreen })));
const RchClinicRecordDetailsScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicRecordDetailsScreen })));
const RchClinicSectionScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicSectionScreen })));
const RchClinicAncScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicAncScreen })));
const RchRegisterScreen = lazyWithRetry(() => import("./screens/rch-register").then((m) => ({ default: m.RchRegisterScreen })));
const PhysiotherapyListScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyListScreen })));
const PhysiotherapyDetailScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyDetailScreen })));
const PhysiotherapyInfoScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyInfoScreen })));
const PhysiotherapySubScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapySubScreen })));
const PhysiotherapyRegisterScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyRegisterScreen })));
const PhysiotherapyPatientScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyPatientScreen })));
const SpecialtyListPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.SpecialtyListPage })));
const SpecialtyDetailPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.SpecialtyDetailPage })));
const HospitalListPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.HospitalListPage })));
const HospitalDetailPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.HospitalDetailPage })));
const BlogListPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.BlogListPage })));
const BlogArticlePage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.BlogArticlePage })));
const VisitHistoryPage = lazyWithRetry(() => import("./screens/visit-history").then((m) => ({ default: m.default })));
const PatientEmergencyScreen = lazyWithRetry(() => import("./screens/emergency").then((m) => ({ default: m.PatientEmergencyScreen })));
const DoctorEmergencyScreen = lazyWithRetry(() => import("./screens/emergency").then((m) => ({ default: m.DoctorEmergencyScreen })));
const PatientAmbulanceScreen = lazyWithRetry(() => import("./screens/ambulance").then((m) => ({ default: m.PatientAmbulanceScreen })));
const AdminAmbulanceUnitsScreen = lazyWithRetry(() => import("./screens/admin-ambulance").then((m) => ({ default: m.AdminAmbulanceUnitsScreen })));
const DriverDashboardScreen = lazyWithRetry(() => import("./screens/driver-ambulance").then((m) => ({ default: m.DriverDashboardScreen })));
const DriverEmergencyPoolScreen = lazyWithRetry(() => import("./screens/driver-ambulance").then((m) => ({ default: m.DriverEmergencyPoolScreen })));
const DriverDispatchesScreen = lazyWithRetry(() => import("./screens/driver-ambulance").then((m) => ({ default: m.DriverDispatchesScreen })));
const DriverAmbulanceHistoryScreen = lazyWithRetry(() => import("./screens/driver-ambulance").then((m) => ({ default: m.DriverAmbulanceHistoryScreen })));
const DoctorHealthTipsScreen = lazyWithRetry(() => import("./screens/doctor-health-tips").then((m) => ({ default: m.DoctorHealthTipsScreen })));

function PageFallback() {
  return (
    <div className="page" style={{ display: "grid", placeItems: "center", minHeight: "40vh" }}>
      <Spinner size={32} label="Loading page" />
    </div>
  );
}

/**
 * First-run flag (Â§21 onboarding). Written by `OnboardingScreen` when the
 * carousel is finished or skipped, and deliberately kept across logout so a
 * returning visitor lands on /login instead of the carousel again.
 */
const ONBOARDED_KEY = "medibook_onboarding_completed";

function hasOnboarded(): boolean {
  try {
    return localStorage.getItem(ONBOARDED_KEY) === "1";
  } catch {
    // Storage unavailable (private mode) â€” never block the sign-in screen.
    return true;
  }
}

/**
 * The root route is deliberately unguarded.  It resolves the launch destination
 * before a guest can reach RequireSession (which would otherwise redirect to login).
 *
 *   already signed in       â†’ that role's home (no onboarding, no welcome)
 *   first ever visit        â†’ /onboarding â†’ /onboarding/welcome (sign up / sign in)
 *   signed out, seen before â†’ /login
 */
function LaunchRoute() {
  const { status, user } = useSession();
  // In a web browser (not installed PWA), guests land on the home screen
  // instead of being pushed to login. Installed apps keep the original flow.
  if (!isStandalonePWA() && status === "guest") {
    return <Navigate to="/dashboard" replace />;
  }
  const destination = launchPath(status, user, hasOnboarded());
  if (!destination) return null;
  return <Navigate to={destination} replace />;
}

/** Keep the splash visible until both its minimum duration and session restore finish. */
function LaunchSplash({ timerComplete }: { timerComplete: boolean }) {
  const { status } = useSession();
  return <SplashScreen hidden={timerComplete && status !== "booting"} />;
}

/**
 * Blocking notification prompt on first load (Phase 2). Mounted once at the
 * app root so guests never see it and it never stacks on a screen's own UI.
 */
function NotificationGateRoot() {
  const { status, user } = useSession();
  return <NotificationGate userId={status === "authed" && user ? user.id : null} />;
}

export default function App() {
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setBooted(true), 5000);
    registerServiceWorker();
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <ErrorBoundary>
    <BrowserRouter>
      <SessionProvider>
        <ToastProvider>
          <RealtimeProvider>
          <LaunchSplash timerComplete={booted} />
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<LaunchRoute />} />
              <Route path="/dashboard" element={<DashboardRoute><HomeScreen /></DashboardRoute>} />
              {/* Guest-only screens (no app shell). Signed-in users bounce to
                  their own home, so /onboarding and /onboarding/welcome stay
                  first-run only. */}
              <Route
                path="/onboarding"
                element={
                  <RequireGuest>
                    <OnboardingScreen />
                  </RequireGuest>
                }
              />
              {/* Welcome (sign up / sign in) lives inside the onboarding flow. */}
              <Route
                path="/onboarding/welcome"
                element={
                  <RequireGuest>
                    <WelcomeScreen />
                  </RequireGuest>
                }
              />
              {/* Legacy /welcome bookmark â†’ the onboarding flow. */}
              <Route
                path="/welcome"
                element={<Navigate to="/onboarding/welcome" replace />}
              />
              <Route
                path="/login"
                element={
                  <RequireGuest>
                    <LoginScreen />
                  </RequireGuest>
                }
              />
              {/* /signin is the canonical sign-out landing: always guest-only. */}
              <Route
                path="/signin"
                element={
                  <RequireGuest>
                    <LoginScreen />
                  </RequireGuest>
                }
              />
              <Route
                path="/register"
                element={
                  <RequireGuest>
                    <RegisterScreen />
                  </RequireGuest>
                }
              />
              <Route
                path="/forgot-password"
                element={
                  <RequireGuest>
                    <ForgotPasswordScreen />
                  </RequireGuest>
                }
              />
              <Route
                path="/reset-password"
                element={
                  <RequireGuest>
                    <ResetPasswordScreen />
                  </RequireGuest>
                }
              />
              {/* Authenticated app screens (inside the shell).
                  RequireSession: must be signed in AND allowed on this path
                  prefix â€” roles stay independent on refresh and deep links. */}
              <Route
                element={
                  <RequireSession>
                    <AppShell>
                      <Outlet />
                    </AppShell>
                  </RequireSession>
                }
              >
                <Route path="/doctors" element={<RequirePatient><DoctorsPage /></RequirePatient>} />
                <Route path="/list-doctors" element={<RequirePatient><ListDoctorsPage /></RequirePatient>} />
                <Route path="/home-visit/doctor" element={<RequirePatient><DoctorsPage /></RequirePatient>} />
                <Route path="/home-visit/doctors/:id" element={<RequirePatient><DoctorProfileScreen /></RequirePatient>} />
                <Route path="/home-visit/booking/:id" element={<RequirePatient><BookingScreen /></RequirePatient>} />
                <Route path="/home-visit/success" element={<RequirePatient><BookingSuccessScreen /></RequirePatient>} />
                <Route path="/doctors/:id" element={<RequirePatient><DoctorProfileScreen /></RequirePatient>} />
                <Route path="/booking/:id" element={<RequirePatient><BookingScreen /></RequirePatient>} />
                <Route path="/booking/success" element={<RequirePatient><BookingSuccessScreen /></RequirePatient>} />
                <Route path="/appointments" element={<RequirePatient><AppointmentsListScreen /></RequirePatient>} />
<Route path="/training" element={<RequirePatient><TrainingScreen /></RequirePatient>} />
<Route path="/training/request" element={<RequirePatient><TrainingRequestScreen /></RequirePatient>} />
<Route path="/training/success" element={<RequirePatient><TrainingSuccessScreen /></RequirePatient>} />
<Route path="/psychotherapy" element={<RequirePatient><PsychotherapyScreen /></RequirePatient>} />
<Route path="/psychotherapy/request" element={<RequirePatient><PsychotherapyRequestScreen /></RequirePatient>} />
<Route path="/psychotherapy/success" element={<RequirePatient><PsychotherapySuccessScreen /></RequirePatient>} />
{/* MCH Clinic screens are shared: patients request for themselves, and
    staff (doctor, coordinator, admin) register a request for a chosen
    patient via the request form's patient picker. */}
<Route path="/mch-clinic" element={<MchClinicScreen />} />
{/* Registration happens at the clinic (doctor/coordinator); the old
    self-request screens now return to the patient's MCH Clinic view. */}
<Route path="/mch-clinic/request" element={<Navigate to="/mch-clinic" replace />} />
<Route path="/mch-clinic/success" element={<Navigate to="/mch-clinic" replace />} />
{/* /rch → the user's RCH home (the clinic list lives under each staff
    role path); /rch/new/* → the 4-step ANC-RCH4 registration wizard. The
    record itself is maintained on the clinic pages under each role. */}
<Route path="/rch" element={<RchEntryRedirect />} />
<Route path="/rch/new/*" element={<RchRegisterScreen />} />
{/* Physiotherapy Clinic: the child reads its own records at
    /physiotherapy; staff register and maintain them under their role path. */}
<Route path="/physiotherapy" element={<PhysiotherapyPatientScreen />} />
<Route path="/physiotherapy/new" element={<PhysiotherapyRegisterScreen />} />
{/* The child's own record: view only. */}
<Route path="/physiotherapy/:id/info" element={<PhysiotherapyInfoScreen basePath="/physiotherapy" readOnly />} />
<Route path="/physiotherapy/:id/:kind" element={<PhysiotherapySubScreen basePath="/physiotherapy" readOnly />} />
                <Route path="/appointments/:id" element={<AppointmentDetailScreen />} />
                <Route path="/appointments/:id/reschedule" element={<RequirePatient><RescheduleScreen /></RequirePatient>} />
                {/* First-login setup: gates every other /doctor/* route until
                    the server has verified notifications, location, photo and
                    My Doctor information. Reachable while incomplete, and only
                    from this role. */}
                <Route path="/doctor/onboarding" element={<RequireRole role="doctor"><DoctorOnboardingScreen /></RequireRole>} />
                <Route path="/doctor/dashboard" element={<RequireRole role="doctor"><DoctorDashboardScreen /></RequireRole>} />
                <Route path="/doctor/personal" element={<RequireRole role="doctor"><DoctorPersonalScreen /></RequireRole>} />
                <Route path="/doctor/appointments" element={<RequireRole role="doctor"><DoctorAppointmentsScreen /></RequireRole>} />
                <Route path="/doctor/home-visit" element={<RequireRole role="doctor"><DoctorAppointmentsScreen /></RequireRole>} />
                <Route path="/doctor/medical-treatment" element={<RequireRole role="doctor"><DoctorMedicalTreatmentScreen /></RequireRole>} />
                <Route path="/doctor/medical-treatment/emergency" element={<RequireRole role="doctor"><DoctorMedicalTreatmentScreen /></RequireRole>} />
<Route path="/doctor/health-tips" element={<RequireRole role="doctor"><DoctorHealthTipsScreen /></RequireRole>} />
                <Route path="/doctor/visit-history/:patientId" element={<RequireRole role="doctor"><VisitHistoryPage /></RequireRole>} />
                <Route path="/doctor/availability" element={<RequireRole role="doctor"><DoctorAvailabilityScreen /></RequireRole>} />
          <Route path="/doctor/emergency" element={<RequireRole role="doctor"><DoctorEmergencyScreen /></RequireRole>} />
<Route path="/doctor/training" element={<RequireRole role="doctor"><DoctorTrainingScreen /></RequireRole>} />
<Route path="/doctor/psychotherapy" element={<RequireRole role="doctor"><DoctorPsychotherapyScreen /></RequireRole>} />
<Route path="/doctor/rch" element={<RequireRole role="doctor"><RchClinicListScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/rch/clinic/:id/mchdetail" element={<RequireRole role="doctor"><RchClinicRecordDetailsScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/rch/clinic/:id/anc/:visitId" element={<RequireRole role="doctor"><RchClinicAncScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/rch/clinic/:id/card" element={<RequireRole role="doctor"><RchClinicCardScreen basePath="/doctor/rch" /></RequireRole>} />
                <Route path="/doctor/rch/clinic/:id/:section" element={<RequireRole role="doctor"><RchClinicSectionScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/rch/clinic/:id" element={<RequireRole role="doctor"><RchClinicDetailScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/physiotherapy" element={<RequireRole role="doctor"><PhysiotherapyListScreen basePath="/doctor/physiotherapy" /></RequireRole>} />
<Route path="/doctor/physiotherapy/:id/info" element={<RequireRole role="doctor"><PhysiotherapyInfoScreen basePath="/doctor/physiotherapy" /></RequireRole>} />
<Route path="/doctor/physiotherapy/:id/:kind" element={<RequireRole role="doctor"><PhysiotherapySubScreen basePath="/doctor/physiotherapy" /></RequireRole>} />
<Route path="/doctor/physiotherapy/:id" element={<RequireRole role="doctor"><PhysiotherapyDetailScreen basePath="/doctor/physiotherapy" /></RequireRole>} />
                <Route path="/notifications" element={<NotificationsScreen />} />
          <Route path="/emergency" element={<RequirePatient><PatientEmergencyScreen /></RequirePatient>} />
          <Route path="/ambulance" element={<RequirePatient><PatientAmbulanceScreen /></RequirePatient>} />
                <Route path="/profile" element={<ProfileScreen />} />
                <Route
                  path="/settings"
                  element={
                    <RequirePatient>
                      <SettingsScreen />
                    </RequirePatient>
                  }
                />
                <Route path="/coordinator/dashboard" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
                <Route path="/coordinator/doctors" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
                <Route path="/coordinator/appointment" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
                <Route path="/coordinator/emergency" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
                <Route path="/coordinator/ambulance" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
                <Route path="/driver/dashboard" element={<RequireRole role="driver"><DriverDashboardScreen /></RequireRole>} />
                <Route path="/driver/emergency" element={<RequireRole role="driver"><DriverEmergencyPoolScreen /></RequireRole>} />
                <Route path="/driver/dispatches" element={<RequireRole role="driver"><DriverDispatchesScreen /></RequireRole>} />
                <Route path="/driver/emergency-track" element={<RequireRole role="driver"><DriverAmbulanceHistoryScreen /></RequireRole>} />
                <Route path="/driver" element={<Navigate to="/driver/dashboard" replace />} />
                <Route path="/coordinator/patient" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
<Route path="/coordinator/training" element={<RequireRole role="coordinator"><CoordinatorTrainingScreen /></RequireRole>} />
<Route path="/coordinator/psychotherapy" element={<RequireRole role="coordinator"><CoordinatorPsychotherapyScreen /></RequireRole>} />
<Route path="/coordinator/rch" element={<RequireRole role="coordinator"><RchClinicListScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/rch/clinic/:id/mchdetail" element={<RequireRole role="coordinator"><RchClinicRecordDetailsScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/rch/clinic/:id/anc/:visitId" element={<RequireRole role="coordinator"><RchClinicAncScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/rch/clinic/:id/card" element={<RequireRole role="coordinator"><RchClinicCardScreen basePath="/coordinator/rch" /></RequireRole>} />
                <Route path="/coordinator/rch/clinic/:id/:section" element={<RequireRole role="coordinator"><RchClinicSectionScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/rch/clinic/:id" element={<RequireRole role="coordinator"><RchClinicDetailScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/physiotherapy" element={<RequireRole role="coordinator"><PhysiotherapyListScreen basePath="/coordinator/physiotherapy" /></RequireRole>} />
<Route path="/coordinator/physiotherapy/:id/info" element={<RequireRole role="coordinator"><PhysiotherapyInfoScreen basePath="/coordinator/physiotherapy" /></RequireRole>} />
<Route path="/coordinator/physiotherapy/:id/:kind" element={<RequireRole role="coordinator"><PhysiotherapySubScreen basePath="/coordinator/physiotherapy" /></RequireRole>} />
<Route path="/coordinator/physiotherapy/:id" element={<RequireRole role="coordinator"><PhysiotherapyDetailScreen basePath="/coordinator/physiotherapy" /></RequireRole>} />
                <Route path="/admin" element={<RequireRole role="admin"><AdminDashboardScreen /></RequireRole>} />
                <Route path="/admin/users" element={<RequireRole role="admin"><AdminUsersScreen /></RequireRole>} />
                <Route path="/admin/doctors" element={<RequireRole role="admin"><AdminDoctorsScreen /></RequireRole>} />
                <Route path="/admin/doctors/:id" element={<RequireRole role="admin"><AdminDoctorDetailScreen /></RequireRole>} />
                <Route path="/admin/users/new" element={<RequireRole role="admin"><AdminCreateUserScreen /></RequireRole>} />
                <Route path="/admin/doctors/new" element={<RequireRole role="admin"><AdminCreateDoctorScreen /></RequireRole>} />
                <Route path="/admin/ambulance-units" element={<RequireRole role="admin"><AdminAmbulanceUnitsScreen /></RequireRole>} />
                <Route path="/admin/audit" element={<RequireRole role="admin"><AdminAuditScreen /></RequireRole>} />
                <Route path="/admin/training" element={<RequireRole role="admin"><AdminTrainingScreen /></RequireRole>} />
                <Route path="/admin/psychotherapy" element={<RequireRole role="admin"><AdminPsychotherapyScreen /></RequireRole>} />
                <Route path="/admin/rch" element={<RequireRole role="admin"><RchClinicListScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id/mchdetail" element={<RequireRole role="admin"><RchClinicRecordDetailsScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id/anc/:visitId" element={<RequireRole role="admin"><RchClinicAncScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id/card" element={<RequireRole role="admin"><RchClinicCardScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id/:section" element={<RequireRole role="admin"><RchClinicSectionScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id" element={<RequireRole role="admin"><RchClinicDetailScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/physiotherapy" element={<RequireRole role="admin"><PhysiotherapyListScreen basePath="/admin/physiotherapy" /></RequireRole>} />
                <Route path="/admin/physiotherapy/:id/info" element={<RequireRole role="admin"><PhysiotherapyInfoScreen basePath="/admin/physiotherapy" /></RequireRole>} />
                <Route path="/admin/physiotherapy/:id/:kind" element={<RequireRole role="admin"><PhysiotherapySubScreen basePath="/admin/physiotherapy" /></RequireRole>} />
                <Route path="/admin/physiotherapy/:id" element={<RequireRole role="admin"><PhysiotherapyDetailScreen basePath="/admin/physiotherapy" /></RequireRole>} />
                <Route path="/admin/appointments" element={<RequireRole role="admin"><AdminAppointmentsScreen /></RequireRole>} />
                <Route path="/admin/home-visit" element={<RequireRole role="admin"><AdminAppointmentsScreen /></RequireRole>} />
                <Route path="/specialties" element={<SpecialtyListPage />} />
                <Route path="/specialties/:id" element={<SpecialtyDetailPage />} />
                <Route path="/hospitals" element={<HospitalListPage />} />
                <Route path="/hospitals/:id" element={<HospitalDetailPage />} />
                <Route path="/blog" element={<BlogListPage />} />
                <Route path="/blog/:slug" element={<BlogArticlePage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
          {/* PWA banners (Â§18) live at app level; the stack keeps them clear of
              each other and of the guest screens (which have no bottom nav). */}
          <div className="prompt-stack">
            <UpdatePrompt />
          </div>
          <NotificationGateRoot />
          <ToastViewport />
          </RealtimeProvider>
        </ToastProvider>
      </SessionProvider>
    </BrowserRouter>
    </ErrorBoundary>
  );
}
