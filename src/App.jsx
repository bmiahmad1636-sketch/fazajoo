import {
  Fragment,
  useSyncExternalStore,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useSearchParams,
} from "react-router-dom";

import { sessionProfile } from "./utils/sessionProfile";
import Header from "./components/Header";
import { shouldUseAdminHeader } from "./components/adminHeaderCMS02";
import SiteFooterFT01 from "./components/SiteFooterFT01";
import {usePublishedSiteContentCMS01} from "./components/usePublishedSiteContentCMS01";
import {toFooterContent} from "./utils/siteContentCMS01";
import AdminSiteContentCMS01 from "./pages/AdminSiteContentCMS01";
import PublicContentCMS01 from "./pages/PublicContentCMS01";
import Hero from "./components/Hero";

import Parking from "./pages/parking";
import ParkingDetails from "./pages/ParkingDetails";
import AddParking from "./pages/AddParking";
import EditParking from "./pages/EditParking";
import Register from "./pages/Register";
import Login from "./pages/Login";
import MyParkings from "./pages/MyParkings";
import Favorites from "./pages/Favorites";
import Chat from "./pages/Chat";
import Inbox from "./pages/Inbox";
import AgencyDashboard from "./pages/AgencyDashboard";
import AgencyCollaborationME04B2 from "./pages/AgencyCollaborationME04B2";
import AgencyApplicants from "./pages/AgencyApplicants";
import AgencyAccess from "./pages/AgencyAccess";
import AdminDashboard from "./pages/AdminDashboard";
import AdminNavigationADM06 from "./components/AdminNavigationADM06";
import AdminPolicyWorkspaceADM07 from "./pages/AdminPolicyWorkspaceADM07";
import FeaturedShowcaseAdmin from "./pages/FeaturedShowcaseAdmin";
import LegalCenterJalali from "./pages/LegalCenterJalali";
import FindForMe from "./pages/FindForMe";
import Account from "./pages/Account";
import Wallet from "./pages/Wallet";
import AgencyPublicProfile from "./pages/AgencyPublicProfile";
import AdminModeration from "./pages/AdminModeration";
import AdminDirectManagement from "./pages/AdminDirectManagement";
import Notifications from "./pages/Notifications";
import ModerationNoticeModal from "./components/ModerationNoticeModal";

import { getSpaces } from "./services/spaceService";


import {
  getAuthSnapshot,
  initializeAuthSession,
  revalidateActiveSession,
  logoutUser,
  subscribeToAuth,
} from "./services/authService";

import "./compact.css";
import "./typography.css";
import "./HomePremiumHP01.css";
import "./HomeCompactHP02.css";
import "./HomeShowcaseHP03.css";

function CatalogError() {
  return <div className="hp01-home__error" role="alert" dir="rtl">
    ارتباط با آگهی‌های آنلاین برقرار نشد. برای دیدن آگهی‌های به‌روز، اتصال را بررسی کن.{" "}
    <button type="button" onClick={() => window.dispatchEvent(new Event("fazajoo:spaces-changed"))}>تلاش مجدد</button>
  </div>;
}

function Home({
  parkings,
  parkingsLoading,
  parkingsError,
}) {
  return (
    <div className="hp01-home hp02-home hp03-home">
      <Hero parkings={parkings} />

      <section className="hp01-home__discover" aria-label="آگهی‌های فضا" dir="rtl">
        {parkingsError && (<CatalogError />)}
        {!parkingsError && (parkingsLoading ? (
          <div className="hp01-home__state" role="status">در حال دریافت آگهی‌ها...</div>
        ) : parkings.length > 0 ? (
          <Parking parkings={parkings} showHero={false} />
        ) : (
          <div className="hp01-home__state">
            هنوز آگهی‌ای برای نمایش وجود ندارد. می‌توانی اولین آگهی را ثبت کنی یا از جستجوی هوشمند استفاده کنی.
          </div>
        ))}
      </section>
    </div>
  );
}

function SessionCheck({ message }) {
  const { phase } = useSyncExternalStore(subscribeToAuth, getAuthSnapshot);
  if (phase === "unavailable") {
    return (
      <main role="alert" dir="rtl" style={{ textAlign: "center", padding: "3rem 1rem" }}>
        <p>ارتباط با سرور برقرار نشد. برای بررسی حساب دوباره تلاش کنید.</p>
        <button type="button" onClick={() => void initializeAuthSession()}
          style={{ minHeight: 44, padding: "0 1.5rem", cursor: "pointer" }}>
          تلاش مجدد
        </button>
      </main>
    );
  }

  return <div dir="rtl" role="status" style={{ textAlign: "center", padding: "50px" }}>{message}</div>;
}

function ProtectedRoute({
  user,
  authLoading,
  children,
}) {
  if (authLoading) {
    return (
      <SessionCheck message="در حال بررسی حساب کاربری..." />
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
      />
    );
  }

  return children;
}


function AgentRoute({
  user,
  authLoading,
  userProfile,
  profileLoading,
  children,
}) {
  // Only render agent content for a matching session and profile.
  const profilePending = user && (!userProfile ||
    userProfile.id !== (user.backendId || user.id || user.uid || "") ||
    userProfile.accountType !== (user.accountType || "user") ||
    userProfile.agencyStatus !== (user.agencyStatus || "none"));
  if (authLoading || profileLoading || profilePending) {
    return (
      <SessionCheck message="در حال بررسی دسترسی مشاور..." />
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
      />
    );
  }

  const isApprovedAgent =
    userProfile?.accountType === "agent" &&
    userProfile?.agencyStatus === "approved";

  if (!isApprovedAgent) {
    return (
      <Navigate
        to="/agency-access"
        replace
      />
    );
  }

  return children;
}


function AdminRoute({
  user,
  authLoading,
  userProfile,
  profileLoading,
  children,
}) {
  if (authLoading || profileLoading) {
    return (
      <SessionCheck message="در حال بررسی دسترسی مدیریت..." />
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const isAdmin =
    userProfile?.systemRole === "admin";

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  return (
    <>
      <AdminNavigationADM06 />
      {children}
    </>
  );
}

function App() {
  const { pathname } = useLocation();
  const [catalogParams] = useSearchParams();
  const catalogText = catalogParams.get("search");
  const siteContent = usePublishedSiteContentCMS01();
  const [parkings, setParkings] =
    useState([]);

  const [parkingsLoading, setParkingsLoading] =
    useState(true);

  const [parkingsError, setParkingsError] =
    useState("");

  const { user, phase } = useSyncExternalStore(subscribeToAuth, getAuthSnapshot);
  const authLoading = phase !== "ready";

  // Guards and navigation must see the same user and role on the first
  // authenticated render, including a direct visit or a page reload.
  const userProfile = useMemo(() => sessionProfile(user), [user]);
  const profileLoading = authLoading;

  useEffect(() => {
    const retry = () => {
      if (getAuthSnapshot().phase === "unavailable") void initializeAuthSession();
    };
    window.addEventListener("online", retry);
    void initializeAuthSession();
    return () => window.removeEventListener("online", retry);
  }, []);

  // Other browsers/devices do not share localStorage events.
  // Re-check server-side session validity when returning to this tab.
  useEffect(() => {
    let lastCheckedAt = 0;
    const checkOnReturn = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastCheckedAt < 1500) return;
      lastCheckedAt = now;
      void revalidateActiveSession();
    };
    window.addEventListener("focus", checkOnReturn);
    document.addEventListener("visibilitychange", checkOnReturn);
    return () => {
      window.removeEventListener("focus", checkOnReturn);
      document.removeEventListener("visibilitychange", checkOnReturn);
    };
  }, []);

  // Refresh only views that consume the public catalogue. Details perform
  // their own check, and the private agency feed has its own lifecycle.
  const usesCatalog = /^\/(?:parking|chat\/[^/]+)?\/?$/i.test(pathname);
  useLayoutEffect(() => {
    if (!usesCatalog) return;
    let generation = 0;
    let controller;
    const loadSpaces = async (background = false) => {
      const current = ++generation;
      controller?.abort();
      controller = new AbortController();
      if (!background) {
        setParkingsLoading(true);
        setParkingsError("");
      }
      try {
        const backendSpaces = await getSpaces({signal:controller.signal});
        if (current === generation) { setParkings(backendSpaces); setParkingsError(""); }
      } catch (error) {
        if (current !== generation) return;
        console.error("Load backend spaces error:", error);
        setParkings([]);
        setParkingsError("دریافت آگهی‌ها از سرور فضاجو انجام نشد.");
      } finally {
        if (current === generation) setParkingsLoading(false);
      }
    };
    const refresh = () => loadSpaces(true);
    loadSpaces();
    window.addEventListener("focus", refresh);
    window.addEventListener("fazajoo:spaces-changed", refresh);
    return () => {
      generation++;
      controller?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("fazajoo:spaces-changed", refresh);
    };
  }, [usesCatalog, pathname, catalogText]);

  const deleteParking = (id) => {
    setParkings((currentParkings) =>
      currentParkings.filter(
        (parking) =>
          String(parking.id) !== String(id)
      )
    );
  };

  const updateParkingInState = (
    id,
    updatedData
  ) => {
    setParkings((currentParkings) =>
      currentParkings.map((parking) =>
        String(parking.id) === String(id)
          ? {
              ...parking,
              ...updatedData,
            }
          : parking
      )
    );
  };

  const adminHeaderMode = shouldUseAdminHeader(pathname, {
    user, userProfile, authLoading, profileLoading,
  });

  // Discard component state and pending results when the account changes.
  return (
    <Fragment key={user?.uid || "guest"}>
      <Header
        user={user}
        key={adminHeaderMode ? "admin" : "public"}
        adminMode={adminHeaderMode}
        userProfile={userProfile}
        profileLoading={profileLoading}
        onLogout={logoutUser}
      />

      <ModerationNoticeModal user={user} />

      <Routes>
        <Route
          path="/"
          element={
            <Home
              parkings={parkings}
              parkingsLoading={
                parkingsLoading
              }
              parkingsError={
                parkingsError
              }
            />
          }
        />


        <Route
          path="/find-for-me"
          element={
            <FindForMe parkings={parkings} user={user} />
          }
        />

        <Route
          path="/parking"
          element={
            parkingsError ? <CatalogError /> : parkingsLoading ? (
              <div
                style={{
                  textAlign: "center",
                  padding: "50px",
                  direction: "rtl",
                }}
              >
                در حال دریافت
                آگهی‌ها...
              </div>
            ) : (
              <Parking
                parkings={parkings}
              />
            )
          }
        />

        <Route
          path="/parking/:id"
          element={
            <ParkingDetails
              deleteParking={
                deleteParking
              }
            />
          }
        />

        <Route
          path="/edit-parking/:id"
          element={
            <ProtectedRoute
              user={user}
              authLoading={
                authLoading
              }
            >
              <EditParking
                parkings={parkings}
                updateParkingInState={
                  updateParkingInState
                }
              />
            </ProtectedRoute>
          }
        />

        <Route
          path="/add-parking"
          element={
            <ProtectedRoute
              user={user}
              authLoading={
                authLoading
              }
            >
              <AddParking />
            </ProtectedRoute>
          }
        />

        <Route
          path="/my-parkings"
          element={
            <ProtectedRoute
              user={user}
              authLoading={
                authLoading
              }
            >
              <MyParkings />
            </ProtectedRoute>
          }
        />


        <Route
          path="/favorites"
          element={
            <ProtectedRoute
              user={user}
              authLoading={
                authLoading
              }
            >
              <Favorites />
            </ProtectedRoute>
          }
        />


        <Route
          path="/chat/:parkingId"
          element={
            <ProtectedRoute
              user={user}
              authLoading={
                authLoading
              }
            >
              <Chat
                parkings={parkings}
              />
            </ProtectedRoute>
          }
        />


        <Route
          path="/inbox"
          element={
            <ProtectedRoute
              user={user}
              authLoading={
                authLoading
              }
            >
              {userProfile?.accountType === "agent" &&
              userProfile?.agencyStatus === "approved" ? (
                <Navigate
                  to="/agency/inbox"
                  replace
                />
              ) : (
                <Inbox />
              )}
            </ProtectedRoute>
          }
        />



        <Route
          path="/agency-profile/:userId"
          element={<AgencyPublicProfile />}
        />

        <Route
          path="/agency-access"
          element={
            <ProtectedRoute
              user={user}
              authLoading={
                authLoading
              }
            >
              <AgencyAccess
                currentUser={user}
                userProfile={userProfile}
                profileLoading={profileLoading}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path="/agency"
          element={
            <AgentRoute
              user={user}
              authLoading={authLoading}
              userProfile={userProfile}
              profileLoading={profileLoading}
            >
              <AgencyDashboard key={user?.uid} currentUser={user} />
            </AgentRoute>
          }
        />




        <Route path="/agency/collaboration" element={
          <AgentRoute user={user} authLoading={authLoading} userProfile={userProfile} profileLoading={profileLoading}>
            <AgencyCollaborationME04B2 key={user?.uid} currentUser={user} />
          </AgentRoute>
        } />

        <Route
          path="/agency/inbox"
          element={
            <AgentRoute
              user={user}
              authLoading={authLoading}
              userProfile={userProfile}
              profileLoading={profileLoading}
            >
              <Inbox mode="agency" />
            </AgentRoute>
          }
        />

        <Route
          path="/agency/applicants"
          element={
            <AgentRoute
              user={user}
              authLoading={authLoading}
              userProfile={userProfile}
              profileLoading={profileLoading}
            >
              <AgencyApplicants key={user?.uid} currentUser={user} />
            </AgentRoute>
          }
        />


        <Route
          path="/admin"
          element={
            <AdminRoute
              user={user}
              authLoading={authLoading}
              userProfile={userProfile}
              profileLoading={profileLoading}
            >
              <AdminDashboard />
            </AdminRoute>
          }
        />


        <Route path="/admin/site-content" element={
          <AdminRoute user={user} authLoading={authLoading} userProfile={userProfile} profileLoading={profileLoading}>
            <AdminSiteContentCMS01 />
          </AdminRoute>
        } />
        <Route path="/about" element={<PublicContentCMS01 id="about" state={siteContent} />} />
        <Route path="/faq" element={<PublicContentCMS01 id="faq" state={siteContent} />} />
        <Route path="/guide" element={<PublicContentCMS01 id="guide" state={siteContent} />} />
        <Route path="/terms" element={<PublicContentCMS01 id="terms" state={siteContent} />} />
        <Route path="/privacy" element={<PublicContentCMS01 id="privacy" state={siteContent} />} />
        <Route path="/contact" element={<PublicContentCMS01 id="contact" state={siteContent} />} />

        <Route path="/admin/notification-policy" element={
          <AdminRoute user={user} authLoading={authLoading} userProfile={userProfile} profileLoading={profileLoading}>
            <AdminPolicyWorkspaceADM07 key="notification" kind="notification" />
          </AdminRoute>
        } />
        <Route path="/admin/chat-policy" element={
          <AdminRoute user={user} authLoading={authLoading} userProfile={userProfile} profileLoading={profileLoading}>
            <AdminPolicyWorkspaceADM07 key="chat" kind="chat" />
          </AdminRoute>
        } />

        <Route path="/admin/featured" element={
          <AdminRoute user={user} authLoading={authLoading} userProfile={userProfile} profileLoading={profileLoading}>
            <FeaturedShowcaseAdmin />
          </AdminRoute>
        } />
        <Route
          path="/admin/direct-management"
          element={
            <AdminRoute user={user} authLoading={authLoading} userProfile={userProfile} profileLoading={profileLoading}>
              <AdminDirectManagement />
            </AdminRoute>
          }
        />


        <Route
          path="/admin/moderation"
          element={
            <AdminRoute user={user} authLoading={authLoading} userProfile={userProfile} profileLoading={profileLoading}>
              <AdminModeration />
            </AdminRoute>
          }
        />


        <Route
          path="/admin/legal"
          element={
            <AdminRoute user={user} authLoading={authLoading} userProfile={userProfile} profileLoading={profileLoading}>
              <LegalCenterJalali />
            </AdminRoute>
          }
        />


        <Route
          path="/notifications"
          element={
            <ProtectedRoute
              user={user}
              authLoading={authLoading}
            >
              <Notifications />
            </ProtectedRoute>
          }
        />


        <Route
          path="/wallet"
          element={
            <ProtectedRoute user={user} authLoading={authLoading}>
              <Wallet />
            </ProtectedRoute>
          }
        />

        <Route
          path="/account"
          element={
            <ProtectedRoute
              user={user}
              authLoading={authLoading}
            >
              <Account
                user={user}
                userProfile={userProfile}
              />
            </ProtectedRoute>
          }
        />


        <Route
          path="/register"
          element={
            authLoading ? (
              <SessionCheck message="در حال بررسی حساب کاربری..." />
            ) : user ? (
              <Navigate
                to="/"
                replace
              />
            ) : (
              <Register />
            )
          }
        />

        <Route
          path="/login"
          element={
            authLoading ? (
              <SessionCheck message="در حال بررسی حساب کاربری..." />
            ) : user ? (
              <Navigate
                to="/"
                replace
              />
            ) : (
              <Login />
            )
          }
        />

        <Route
          path="*"
          element={
            <Navigate
              to="/"
              replace
            />
          }
        />
      </Routes>

      <SiteFooterFT01 user={user} userProfile={userProfile} profileLoading={profileLoading} content={toFooterContent(siteContent.content)} />
    </Fragment>
  );
}

export default App;