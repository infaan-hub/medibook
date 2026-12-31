/**
 * App shell (Â§22.6 responsive layout): sticky header, phone bottom nav,
 * tablet+ sidebar rail, update prompt, offline banner. The A2HS install CTA
 * lives in `components/InstallAppBarge.tsx` (Â§69) — a right-edge barge plus a
 * "Download app" button below the sidebar nav; the header only ever shows the
 * notification bell.
 * PHASE 5: navigation and the header user chip are role-aware.
 * PHASE 13: notification bell with unread count badge.
 * Responsive: CSS Grid layout, hamburger toggle at all sizes,
 * mobile/tablet drawer, desktop collapsible sidebar with localStorage persistence.
 * Premium medical sidebar with Lucide icons.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSession, useToast } from "../state/app-context";
import type { User } from "../api/types";
import { listUnreadNotifications } from "../api/notifications";
import { tokenStore } from "../api/tokens";
import { ensureServerSubscription } from "../push/sync";
import { useRealtimeEvent, useRealtimeSync } from "../realtime/socket";
import { LanguageSwitcher } from "./LanguageSwitcher";
import {
  InstallAppBarge,
  InstallInfoDialog,
  useInstallCta,
} from "./InstallAppBarge";
import {
  Home,
  Stethoscope,
  Calendar,
  LayoutDashboard,
  HeartPulse,
  User as UserIcon,
  Bell,
  Menu,
  ChevronRight,
  Activity,
  FilePlus2,
  Users as UsersIcon,
  UserPlus,
  X,
  LogIn,
  LogOut,
  Newspaper,
  Siren,
  Download,
  House,
  GraduationCap,
  Brain,
  Baby,
  Ambulance,
} from "lucide-react";

const DESKTOP_BP = 1200;
const STORAGE_KEY = "medibook_sidebar_collapsed";

export interface NavItem {
  to: string;
  label: string;
  /** Translation key; `label` stays the English fallback used by tests. */
  labelKey?: string;
  icon: ReactNode;
}

export function guestNavItemsFor(): NavItem[] {
  return [
    { to: "/dashboard", label: "Home", labelKey: "nav.home", icon: <Home size={20} /> },
    { to: "/doctors", label: "Doctors", labelKey: "nav.doctors", icon: <Stethoscope size={20} /> },
  ];
}

export function navItemsFor(user: User | null): NavItem[] {
  if (user?.role === "admin" && user.is_superuser) {
    return [
      { to: "/admin", label: "Overview", labelKey: "nav.overview", icon: <LayoutDashboard size={20} /> },
      { to: "/admin/users", label: "Users", labelKey: "nav.users", icon: <UsersIcon size={20} /> },
      { to: "/admin/users/new", label: "Add user", labelKey: "nav.addUser", icon: <UserPlus size={20} /> },
      { to: "/admin/doctors", label: "Doctors", labelKey: "nav.doctors", icon: <Stethoscope size={20} /> },
      { to: "/admin/doctors/new", label: "Add doctor", labelKey: "nav.addDoctor", icon: <FilePlus2 size={20} /> },
      { to: "/admin/appointments", label: "Appointments", labelKey: "nav.appointments", icon: <Calendar size={20} /> },
      { to: "/admin/home-visit", label: "Home Service", labelKey: "nav.homeService", icon: <House size={20} /> },
      { to: "/admin/training", label: "Training", labelKey: "nav.training", icon: <GraduationCap size={20} /> },
      { to: "/admin/psychotherapy", label: "Psychology service", labelKey: "nav.psychologyService", icon: <Brain size={20} /> },
      { to: "/admin/rch", label: "RCH Service", labelKey: "nav.rchService", icon: <Baby size={20} /> },
      { to: "/admin/physiotherapy", label: "Physiotherapy", labelKey: "nav.physiotherapy", icon: <Activity size={20} /> },
      { to: "/notifications", label: "Notifications", labelKey: "nav.notifications", icon: <Bell size={20} /> },
      { to: "/admin/ambulance-units", label: "Ambulance units", labelKey: "nav.ambulanceUnits", icon: <Ambulance size={20} /> },
      { to: "/admin/audit", label: "Audit log", labelKey: "nav.auditLog", icon: <Activity size={20} /> },
    ];
  }
  if (user?.role === "coordinator") {
    return [
      { to: "/coordinator/dashboard", label: "Coordinator dashboard", labelKey: "nav.coordinatorDashboard", icon: <LayoutDashboard size={20} /> },
      { to: "/coordinator/doctors", label: "Doctors", labelKey: "nav.doctors", icon: <Stethoscope size={20} /> },
      { to: "/coordinator/appointment", label: "Appointments", labelKey: "nav.appointments", icon: <Calendar size={20} /> },
      { to: "/coordinator/emergency", label: "Emergency", labelKey: "nav.emergency", icon: <Siren size={20} /> },
      { to: "/coordinator/ambulance", label: "Ambulance", labelKey: "nav.ambulance", icon: <Ambulance size={20} /> },
      { to: "/coordinator/patient", label: "Patients", labelKey: "nav.patients", icon: <UsersIcon size={20} /> },
      { to: "/coordinator/training", label: "Training", labelKey: "nav.training", icon: <GraduationCap size={20} /> },
      { to: "/coordinator/psychotherapy", label: "Psychotherapy", labelKey: "nav.psychotherapy", icon: <Brain size={20} /> },
      { to: "/coordinator/rch", label: "RCH Service", labelKey: "nav.rchService", icon: <Baby size={20} /> },
      { to: "/coordinator/physiotherapy", label: "Physiotherapy", labelKey: "nav.physiotherapy", icon: <Activity size={20} /> },
    ];
  }
  if (user?.role === "driver") {
    return [
      { to: "/driver/dashboard", label: "Dashboard", labelKey: "nav.dashboard", icon: <LayoutDashboard size={20} /> },
      { to: "/driver/emergency", label: "Emergency requests", labelKey: "nav.emergencyRequests", icon: <Siren size={20} /> },
      { to: "/driver/dispatches", label: "Dispatches", labelKey: "nav.driverDispatches", icon: <Ambulance size={20} /> },
      { to: "/driver/emergency-track", label: "Ambulance history", labelKey: "nav.ambulanceHistory", icon: <Activity size={20} /> },
      { to: "/notifications", label: "Notifications", labelKey: "nav.notifications", icon: <Bell size={20} /> },
    ];
  }
  if (user?.role === "doctor") {
    return [
      { to: "/doctor/dashboard", label: "Dashboard", labelKey: "nav.dashboard", icon: <LayoutDashboard size={20} /> },
      { to: "/doctor/personal", label: "My card", labelKey: "nav.myCard", icon: <UserIcon size={20} /> },
      { to: "/doctor/appointments", label: "Appointments", labelKey: "nav.appointments", icon: <Calendar size={20} /> },
      { to: "/doctor/home-visit", label: "Home Service", labelKey: "nav.homeService", icon: <House size={20} /> },
      { to: "/doctor/emergency", label: "Emergency", labelKey: "nav.emergency", icon: <Siren size={20} /> },
      { to: "/doctor/medical-treatment", label: "Treatments", labelKey: "nav.treatments", icon: <HeartPulse size={20} /> },
      { to: "/doctor/health-tips", label: "Health Tips", labelKey: "nav.blog", icon: <Newspaper size={20} /> },
      { to: "/doctor/training", label: "Training", labelKey: "nav.training", icon: <GraduationCap size={20} /> },
      { to: "/doctor/psychotherapy", label: "Psychotherapy", labelKey: "nav.psychotherapy", icon: <Brain size={20} /> },
      { to: "/doctor/rch", label: "RCH Service", labelKey: "nav.rchService", icon: <Baby size={20} /> },
      { to: "/doctor/physiotherapy", label: "Physiotherapy", labelKey: "nav.physiotherapy", icon: <Activity size={20} /> },
      { to: "/notifications", label: "Notifications", labelKey: "nav.notifications", icon: <Bell size={20} /> },
    ];
  }
  return [
    { to: "/dashboard", label: "Home", labelKey: "nav.home", icon: <Home size={20} /> },
    { to: "/doctors", label: "Doctors", labelKey: "nav.doctors", icon: <Stethoscope size={20} /> },
    { to: "/home-visit/doctor", label: "Home Service", labelKey: "nav.homeService", icon: <House size={20} /> },
    { to: "/appointments", label: "Appointments", labelKey: "nav.appointments", icon: <Calendar size={20} /> },
    { to: "/emergency", label: "Emergency", labelKey: "nav.emergency", icon: <Siren size={20} /> },
    { to: "/settings", label: "Medical", labelKey: "nav.medical", icon: <HeartPulse size={20} /> },
    { to: "/training", label: "Training", labelKey: "nav.training", icon: <GraduationCap size={20} /> },
    { to: "/psychotherapy", label: "Psychotherapy", labelKey: "nav.psychotherapy", icon: <Brain size={20} /> },
    { to: "/mch-clinic", label: "MCH Clinic", labelKey: "nav.mchClinic", icon: <Baby size={20} /> },
    { to: "/physiotherapy", label: "Physiotherapy", labelKey: "nav.physiotherapy", icon: <Activity size={20} /> },
    { to: "/notifications", label: "Notifications", labelKey: "nav.notifications", icon: <Bell size={20} /> },
  ];
}

/** Bottom nav: exactly 5 items per role (mobile only). */
export function bottomNavItemsFor(user: User | null): NavItem[] {
  if (user?.role === "admin" && user.is_superuser) {
    return [
      { to: "/admin", label: "Overview", labelKey: "nav.overview", icon: <LayoutDashboard size={20} /> },
      { to: "/admin/users", label: "Users", labelKey: "nav.users", icon: <UsersIcon size={20} /> },
      { to: "/admin/doctors", label: "Doctors", labelKey: "nav.doctors", icon: <Stethoscope size={20} /> },
      { to: "/admin/ambulance-units", label: "Ambulance units", labelKey: "nav.ambulanceUnits", icon: <Ambulance size={20} /> },
      { to: "/admin/audit", label: "Audit log", labelKey: "nav.auditLog", icon: <Activity size={20} /> },
      { to: "/profile", label: "Profile", labelKey: "nav.profile", icon: <UserIcon size={20} /> },
    ];
  }
  if (user?.role === "coordinator") {
    return [
      { to: "/coordinator/dashboard", label: "Coordinator dashboard", labelKey: "nav.coordinatorDashboard", icon: <LayoutDashboard size={20} /> },
      { to: "/coordinator/doctors", label: "Doctors", labelKey: "nav.doctors", icon: <Stethoscope size={20} /> },
      { to: "/coordinator/appointment", label: "Appointments", labelKey: "nav.appointments", icon: <Calendar size={20} /> },
      { to: "/coordinator/emergency", label: "Emergency", labelKey: "nav.emergency", icon: <Siren size={20} /> },
      { to: "/coordinator/ambulance", label: "Ambulance", labelKey: "nav.ambulance", icon: <Ambulance size={20} /> },
      { to: "/coordinator/patient", label: "Patients", labelKey: "nav.patients", icon: <UsersIcon size={20} /> },
    ];
  }
  if (user?.role === "driver") {
    return [
      { to: "/driver/dashboard", label: "Dashboard", labelKey: "nav.dashboard", icon: <LayoutDashboard size={20} /> },
      { to: "/driver/emergency", label: "Emergency requests", labelKey: "nav.emergencyRequests", icon: <Siren size={20} /> },
      { to: "/driver/dispatches", label: "Dispatches", labelKey: "nav.driverDispatches", icon: <Ambulance size={20} /> },
      { to: "/driver/emergency-track", label: "Ambulance history", labelKey: "nav.ambulanceHistory", icon: <Activity size={20} /> },
      { to: "/notifications", label: "Notifications", labelKey: "nav.notifications", icon: <Bell size={20} /> },
    ];
  }
  if (user?.role === "doctor") {
    return [
      { to: "/doctor/dashboard", label: "Dashboard", labelKey: "nav.dashboard", icon: <LayoutDashboard size={20} /> },
      { to: "/doctor/personal", label: "My card", labelKey: "nav.myCard", icon: <UserIcon size={20} /> },
      { to: "/doctor/appointments", label: "Appointments", labelKey: "nav.appointments", icon: <Calendar size={20} /> },
      { to: "/doctor/emergency", label: "Emergency", labelKey: "nav.emergency", icon: <Siren size={20} /> },
      { to: "/profile", label: "Profile", labelKey: "nav.profile", icon: <UserIcon size={20} /> },
    ];
  }
  return [
    { to: "/dashboard", label: "Home", labelKey: "nav.home", icon: <Home size={20} /> },
    { to: "/doctors", label: "Doctors", labelKey: "nav.doctors", icon: <Stethoscope size={20} /> },
    { to: "/appointments", label: "Appointments", labelKey: "nav.appointments", icon: <Calendar size={20} /> },
    { to: "/emergency", label: "Emergency", labelKey: "nav.emergency", icon: <Siren size={20} /> },
    { to: "/profile", label: "Profile", labelKey: "nav.profile", icon: <UserIcon size={20} /> },
  ];
}

function initials(user: User): string {
  const first = user.first_name.trim()[0] ?? "";
  const last = user.last_name.trim()[0] ?? "";
  return (first + last).toUpperCase() || user.email[0].toUpperCase();
}

/** Hook: returns true when viewport >= DESKTOP_BP */
function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= DESKTOP_BP
  );
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${DESKTOP_BP}px)`);
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener("change", handler);
    setIsDesktop(mq.matches);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return isDesktop;
}

/** Notification bell with unread count badge (live via WebSocket + poll fallback). */
function NotificationBell() {
  const { t } = useTranslation();
  const [unreadCount, setUnreadCount] = useState(0);
  const { notify } = useToast();

  const refresh = useCallback(() => {
    if (!tokenStore.getAccess()) return;
    listUnreadNotifications()
      .then((r) => setUnreadCount(r.data.count))
      .catch(() => {});
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useRealtimeSync({ refresh, events: ["notification.created", "appointment.created", "appointment.updated"] });

  // Toast on new notification (not handled by useRealtimeSync).
  useRealtimeEvent((event, payload) => {
    if (event === "notification.created") {
      setUnreadCount((count) => count + 1);
      notify(
        "info",
        typeof payload.message === "string" ? payload.message : t("notifications.newNotification")
      );
    }
  });

  return (
    <Link to="/notifications" className="notif-bell" title={t("notifications.title")}>
      <Bell size={20} />
      {unreadCount > 0 && (
        <span className="notif-bell__badge">{unreadCount > 99 ? "99+" : unreadCount}</span>
      )}
    </Link>
  );
}

/**
 * Header actions.
 *
 * Shared by patients, doctors, and admins (the shell header is the same for
 * all three roles). The install CTA moved out of the header (Â§22.1): the
 * "Download app" barge sits on the right edge, middle of the viewport, and
 * the sidebar keeps its own button below the nav — the header therefore
 * always shows the notification bell.
 */
function HeaderActions() {
  return <NotificationBell />;
}

/** Avatar that shows profile image or initials fallback. */
function ProfileAvatar({
  user,
  size = 36,
  className = "",
}: {
  user: User | null;
  size?: number;
  className?: string;
}) {
  // Remember a photo whose bytes never arrived (deleted media, an
  // unreachable optimizer, a dead connection): a broken-image icon is never
  // an acceptable fallback — the initials are.
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  if (!user) return null;
  const src = user.profile_image && user.profile_image !== brokenSrc ? user.profile_image : null;
  if (src) {
    return (
      <img
        src={src}
        alt={[user.first_name, user.last_name].filter(Boolean).join(" ") || user.email}
        className={`profile-avatar ${className}`}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        onError={() => setBrokenSrc(src)}
      />
    );
  }
  return (
    <span
      className={`profile-avatar profile-avatar--initials ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {initials(user)}
    </span>
  );
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);
  return online;
}

/**
 * Self-heal Web Push through the shared sync path. PatientHome also probes
 * this subscription, and the shared helper coalesces both calls into one
 * server request.
 */
function usePushResync(userId: number | null): void {
  const ranFor = useRef<number | null>(null);
  useEffect(() => {
    if (!userId || ranFor.current === userId) return;
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    ranFor.current = userId;
    void ensureServerSubscription();
  }, [userId]);
}

/**
 * Profile photo used as the Profile nav icon. The photo is optional: when it
 * is missing, or when its bytes fail to load, the normal nav icon shows
 * instead — never a broken-image glyph.
 */
function ProfileNavIcon({ user, icon }: { user?: User | null; icon: ReactNode }) {
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const src = user?.profile_image && user.profile_image !== brokenSrc ? user.profile_image : null;
  if (!src) return icon;
  return (
    <img
      src={src}
      alt=""
      className="nav-item__profile-img"
      width={22}
      height={22}
      onError={() => setBrokenSrc(src)}
    />
  );
}

/**
 * Which nav item owns the current pathname: the LONGEST segment-safe prefix,
 * so nested admin routes highlight exactly ONE item instead of stacking every
 * parent (`/admin` + `/admin/users` + `/admin/users/new` all used to render as
 * active because NavLink prefix-matches each of them independently).
 */
export function activeNavTo(items: NavItem[], pathname: string): string | null {
  let best: string | null = null;
  for (const item of items) {
    const homeServiceChild = item.to === "/home-visit/doctor" &&
      ["/home-visit/doctors/", "/home-visit/booking/", "/home-visit/success"].some((prefix) => pathname.startsWith(prefix));
    const matched = homeServiceChild || (
      item.to === "/"
        ? pathname === "/"
        : pathname === item.to || pathname.startsWith(`${item.to}/`));
    if (matched && (best === null || item.to.length > best.length)) best = item.to;
  }
  return best;
}

function NavLinks({ items, side = false, onNavigate, user }: { items: NavItem[]; side?: boolean; onNavigate?: () => void; user?: User | null }) {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const activeTo = activeNavTo(items, pathname);
  return (
    <>
      {items.map((item) => {
        const isActive = activeTo === item.to;
        const className = [
          "nav-item",
          side ? "nav-item--side" : "",
          isActive ? "nav-item--active" : "",
          side && isActive ? "nav-item--side--active" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <Link
            key={item.to}
            to={item.to}
            className={className}
            aria-current={isActive ? "page" : undefined}
            onClick={onNavigate}
          >
            <span className="nav-item__icon" aria-hidden="true">
              {item.to === "/profile" && !side ? (
                <ProfileNavIcon user={user} icon={item.icon} />
              ) : (
                item.icon
              )}
            </span>
            <span className="nav-item__label">{item.labelKey ? t(item.labelKey) : item.label}</span>
            {!side && <span className="nav-item__bar" aria-hidden="true" />}
          </Link>
        );
      })}
    </>
  );
}

export function AppShell({ children, guestMode = false }: { children: ReactNode; guestMode?: boolean }) {
  const { t } = useTranslation();
  const online = useOnline();
  const { user, logout } = useSession();
  usePushResync(user?.id ?? null);
  // Install CTA state: right-edge barge + sidebar button + how-to popup (§69).
  const installCta = useInstallCta();
  const items = guestMode ? guestNavItemsFor() : navItemsFor(user);
  const bottomItems = guestMode ? guestNavItemsFor() : bottomNavItemsFor(user);
  const isDesktop = useIsDesktop();
  const location = useLocation();
  const navigate = useNavigate();
  const sidebarRef = useRef<HTMLElement>(null);

  // Sidebar open state: on desktop, defaults to "not collapsed"; on mobile, defaults to closed
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    if (window.innerWidth >= DESKTOP_BP) {
      return localStorage.getItem(STORAGE_KEY) !== "true";
    }
    return false;
  });

  // Persist desktop sidebar state
  useEffect(() => {
    if (isDesktop) {
      localStorage.setItem(STORAGE_KEY, String(!sidebarOpen));
    }
  }, [sidebarOpen, isDesktop]);

  // Close mobile/tablet sidebar on route change
  useEffect(() => {
    if (!isDesktop) {
      setSidebarOpen(false);
    }
  }, [location.pathname, isDesktop]);

  // Close sidebar on Escape key
  useEffect(() => {
    if (!sidebarOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [sidebarOpen]);

  // Lock body scroll when mobile/tablet drawer is open
  useEffect(() => {
    if (isDesktop || !sidebarOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [sidebarOpen, isDesktop]);

  const closeSidebar = useCallback(() => {
    setSidebarOpen(false);
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((o) => !o);
  }, []);

  return (
    <div className={`shell${sidebarOpen && !isDesktop ? " shell--drawer-open" : ""}${user?.role === "admin" && user.is_superuser ? " shell--admin" : ""}`}>
      <header className={`shell__header${guestMode ? " shell__header--guest" : ""}`}>
        {true && (
          <button
            className="shell__hamburger"
            type="button"
            aria-label={sidebarOpen ? t("nav.closeNavigation") : t("nav.openNavigation")}
            aria-expanded={sidebarOpen}
            aria-controls="shell-sidebar"
            onClick={toggleSidebar}
          >
            <Menu size={20} />
          </button>
        )}
        <span className="shell__brand shell__brand--centered">
          <img className="shell__logo" src="/images/logo.jpeg" alt="MediBook" width={28} height={28} draggable={false} />
          <span className="shell__brand-text">MediBook</span>
        </span>
        {!guestMode && <div className="shell__header-actions"><HeaderActions /></div>}
      </header>

      {sidebarOpen && !isDesktop && (
        <div className="shell__overlay" onClick={closeSidebar} aria-hidden="true" />
      )}

      <div className="shell__body">
        <nav
          ref={sidebarRef}
          id="shell-sidebar"
          className={`shell__nav--side${sidebarOpen ? " shell__nav--side--open" : ""}`}
          aria-label={t("nav.primary")}
        >
          <div className="sidebar__header">
            <img className="sidebar__logo" src="/images/logo.jpeg" alt="" width={32} height={32} draggable={false} />
            <span className="sidebar__title">MediBook</span>
            {!isDesktop && (
              <button
                type="button"
                className="sidebar__close"
                onClick={closeSidebar}
                aria-label={t("nav.closeNavigation")}
              >
                <X size={20} />
              </button>
            )}
          </div>
          <div className="sidebar__divider" />
          <NavLinks items={items} side onNavigate={closeSidebar} user={user} />
          <div className="sidebar__spacer" />
          <div className="sidebar__divider" />
          {installCta.ctaVisible && (
            <button
              type="button"
              className="sidebar__install"
              onClick={installCta.show}
            >
              <Download size={18} aria-hidden="true" />
              <span>{t("nav.downloadApp")}</span>
            </button>
          )}
          <LanguageSwitcher variant="sidebar" />
          {guestMode ? (
            <div className="sidebar__auth-actions">
              <Link to="/login" className="sidebar__signout sidebar__auth-link" onClick={closeSidebar}>
                <LogIn size={18} />
                <span>{t("nav.logIn")}</span>
              </Link>
              <Link to="/register" className="sidebar__auth-register" onClick={closeSidebar}>
                <UserPlus size={18} />
                <span>{t("nav.register")}</span>
              </Link>
            </div>
          ) : (
            <>
              <Link
                to="/profile"
                className="sidebar__user"
                onClick={closeSidebar}
              >
                <ProfileAvatar user={user} size={44} className="sidebar__user-avatar" />
                <div className="sidebar__user-info">
                  <span className="sidebar__user-name">
                    {user ? [user.first_name, user.last_name].filter(Boolean).join(" ") || user.email : ""}
                  </span>
                  <span className="sidebar__user-role">
                    {user?.role ? t(`roles.${user.role}`) : ""}
                  </span>
                </div>
                <ChevronRight size={16} className="sidebar__user-chevron" aria-hidden="true" />
              </Link>
              <button
                type="button"
                className="sidebar__signout"
                onClick={() => {
                  closeSidebar();
                  logout().then(() => {
                    navigate("/login", { replace: true });
                  });
                }}
              >
                <LogOut size={18} />
                <span>{t("nav.signOut")}</span>
              </button>
            </>
          )}
        </nav>

        <main className="shell__content" id="main">
          {!online && (
            <div className="offline-banner" role="alert">
              {t("common.offline")}
            </div>
          )}
          {children}
        </main>
      </div>

      <nav className="shell__nav--bottom" aria-label={t("nav.primary")}>
        <NavLinks items={bottomItems} user={user} />
      </nav>

      {/* "Download app" barge (right edge, middle) + installation instructions. */}
      <InstallAppBarge visible={installCta.bargeVisible} onOpen={installCta.show} />
      <InstallInfoDialog
        open={installCta.open}
        onClose={installCta.close}
        onGotIt={installCta.dismiss}
        installable={installCta.installable}
        install={installCta.install}
      />
    </div>
  );
}
