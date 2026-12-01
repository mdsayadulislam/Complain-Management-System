import React, { useState, useEffect, useCallback, useRef } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  BAUSTDepartment,
  UserProfile,
  Complaint,
  ComplaintNotification,
} from './types/index.ts';
import {
  supabase,
  isSupabaseConfigured,
  ensureAuthenticatedProfile,
  isValidUuid,
  isAnonymousProfile,
} from './lib/supabase.ts';
import { BAUST_OFFICIAL_DEPARTMENTS } from './lib/departments.ts';
import { BAUSTNavbar } from './components/BAUSTNavbar.tsx';
import { BAUSTSOSBanner } from './components/BAUSTSOSBanner.tsx';
import { BAUSTSubmitModal } from './components/BAUSTSubmitModal.tsx';
import { BAUSTComplaintDetailModal } from './components/BAUSTComplaintDetailModal.tsx';
import { BAUSTAuthModal } from './components/BAUSTAuthModal.tsx';
import { BAUSTProfileModal } from './components/BAUSTProfileModal.tsx';
import { ProtectedRoute } from './components/ProtectedRoute.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { BAUSTStudentPortal } from './views/BAUSTStudentPortal.tsx';
import { BAUSTDepartmentTriage } from './views/BAUSTDepartmentTriage.tsx';
import { BAUSTPublicTracker } from './views/BAUSTPublicTracker.tsx';
import { BAUSTAnalyticsView } from './views/BAUSTAnalytics.tsx';
import { BAUSTAuditLogsView } from './views/BAUSTAuditLogs.tsx';

function cleanDepartmentName(name: string): string {
  return name
    .replace(/\s*\(([A-Za-z0-9\s,&_-]+)\)\s*\(\1\)/gi, ' ($1)')
    .replace(/\s*\(([A-Za-z0-9\s]+),\s*\1\)/gi, ' ($1)');
}

function getReadNotifStorageKey(userId: string): string {
  return `baust_read_notifs_${userId}`;
}

function loadReadNotificationIds(userId: string): Set<string> {
  try {
    const raw = localStorage.getItem(getReadNotifStorageKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveReadNotificationIds(userId: string, ids: Set<string>): void {
  try {
    localStorage.setItem(getReadNotifStorageKey(userId), JSON.stringify([...ids].slice(-200)));
  } catch {
    // ignore storage quota errors
  }
}

interface HomeDashboardProps {
  currentUser: UserProfile;
  departments: BAUSTDepartment[];
  onSelectComplaint: (id: string) => void;
  onOpenSubmitModal: () => void;
  refreshTrigger: number;
  onCategoriesChanged: () => void;
}

const HomeDashboard: React.FC<HomeDashboardProps> = ({
  currentUser,
  departments,
  onSelectComplaint,
  onOpenSubmitModal,
  refreshTrigger,
  onCategoriesChanged,
}) => {
  const isStaffOrAdmin =
    currentUser.role === 'office_head' ||
    currentUser.role === 'dept_admin' ||
    currentUser.role === 'staff' ||
    currentUser.role === 'officer' ||
    currentUser.role === 'super_admin';

  if (isStaffOrAdmin) {
    return (
      <BAUSTDepartmentTriage
        currentUser={currentUser}
        departments={departments}
        onSelectComplaint={onSelectComplaint}
        refreshTrigger={refreshTrigger}
        onCategoriesChanged={onCategoriesChanged}
      />
    );
  }

  return (
    <BAUSTStudentPortal
      currentUser={currentUser}
      onSelectComplaint={onSelectComplaint}
      onOpenSubmitModal={onOpenSubmitModal}
      refreshTrigger={refreshTrigger}
    />
  );
};

function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [departments, setDepartments] = useState<BAUSTDepartment[]>(BAUST_OFFICIAL_DEPARTMENTS);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const currentUserRef = useRef<UserProfile | null>(null);
  currentUserRef.current = currentUser;

  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const [selectedComplaintId, setSelectedComplaintId] = useState<string | null>(null);
  const [submitModalOpen, setSubmitModalOpen] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [profileModalOpen, setProfileModalOpen] = useState<boolean>(false);

  const [notifications, setNotifications] = useState<ComplaintNotification[]>([]);
  const notificationsTableAvailableRef = useRef<boolean>(true);
  const [activeSosComplaint, setActiveSosComplaint] = useState<Complaint | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);
  const [categoryRefreshKey, setCategoryRefreshKey] = useState<number>(0);

  // Load BAUST Departments catalog from Supabase (with static official catalog fallback)
  const loadDepartments = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    try {
      const { data, error } = await supabase
        .from('departments')
        .select('id, code, name, head_title, email, category_tags')
        .eq('is_active', true)
        .order('name', { ascending: true });

      if (!error && data && data.length > 0) {
        const cleaned = (data as BAUSTDepartment[]).map((d) => ({
          ...d,
          name: cleanDepartmentName(d.name),
        }));
        setDepartments(cleaned);
      }
    } catch (err) {
      console.error('Failed to fetch BAUST departments:', err);
    }
  }, []);

  // Real Supabase Auth session bootstrap & state listener
  useEffect(() => {
    void loadDepartments();

    if (!isSupabaseConfigured) {
      setCurrentUser(null);
      setLoading(false);
      return;
    }

    let mounted = true;

    const syncSession = async (
      authUser: import('@supabase/supabase-js').User | null,
      showLoader = false
    ) => {
      if (!authUser) {
        if (mounted) {
          setCurrentUser(null);
          setAuthError(null);
          setNotifications([]);
          setActiveSosComplaint(null);
          setLoading(false);
        }
        return;
      }

      const isSameActiveUser = currentUserRef.current?.id === authUser.id;
      if (mounted && showLoader && !isSameActiveUser) {
        setLoading(true);
      }

      const { profile, error } = await ensureAuthenticatedProfile(authUser);
      if (mounted) {
        if (profile && profile.department_name) {
          profile.department_name = cleanDepartmentName(profile.department_name);
        }
        setCurrentUser(profile);
        setAuthError(error);
        if (profile) {
          setAuthModalOpen(false);
        }
        setLoading(false);
      }
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      void syncSession(session?.user || null, true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const shouldShowLoader = event === 'SIGNED_IN' || event === 'SIGNED_OUT';
      void syncSession(session?.user || null, shouldShowLoader);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadDepartments]);

  // Re-load live Supabase department UUIDs once a user authenticates
  useEffect(() => {
    if (currentUser) {
      void loadDepartments();
    }
  }, [currentUser?.id, loadDepartments]);

  const fetchActiveSOS = useCallback(async () => {
    if (!isSupabaseConfigured || !currentUser) {
      setActiveSosComplaint(null);
      return;
    }

    try {
      let query = supabase
        .from('complaints')
        .select('*, dept:department_id (code, name)')
        .eq('is_sos', true)
        .not('status', 'in', '(resolved,closed)')
        .order('created_at', { ascending: false })
        .limit(1);

      if (currentUser.role === 'student') {
        query = query.eq('user_id', currentUser.id);
      } else if (currentUser.role !== 'super_admin' && isValidUuid(currentUser.department_id)) {
        query = query.eq('department_id', currentUser.department_id);
      }

      const { data } = await query;
      if (data && data.length > 0) {
        const row: any = data[0];
        const deptObj = Array.isArray(row.dept) ? row.dept[0] : row.dept;
        setActiveSosComplaint({
          ...row,
          department_code: deptObj?.code || '',
          department_name: deptObj?.name || '',
        } as Complaint);
      } else {
        setActiveSosComplaint(null);
      }
    } catch {
      setActiveSosComplaint(null);
    }
  }, [currentUser]);

  // Fetch persistent & derived notifications from Supabase so the panel is always populated
  const loadNotifications = useCallback(async () => {
    if (!isSupabaseConfigured || !currentUser) {
      setNotifications([]);
      return;
    }

    try {
      const readSet = loadReadNotificationIds(currentUser.id);
      const collected: ComplaintNotification[] = [];

      // 1. Query dedicated public.notifications table if deployed
      if (notificationsTableAvailableRef.current) {
        const { data: dbNotifs, error: dbNotifsErr } = await supabase
          .from('notifications')
          .select('id, user_id, complaint_id, tracking_id, text, type, is_read, created_at')
          .eq('user_id', currentUser.id)
          .order('created_at', { ascending: false })
          .limit(20);

        if (dbNotifsErr) {
          if (
            dbNotifsErr.code === 'PGRST205' ||
            dbNotifsErr.code === '42P01' ||
            dbNotifsErr.message?.toLowerCase().includes('schema cache') ||
            dbNotifsErr.message?.toLowerCase().includes('does not exist')
          ) {
            notificationsTableAvailableRef.current = false;
          }
        } else if (dbNotifs) {
          for (const n of dbNotifs as any[]) {
            collected.push({
              id: `db-${n.id}`,
              user_id: n.user_id,
              complaint_id: n.complaint_id || '',
              tracking_id: n.tracking_id || '',
              text: n.text,
              type: n.type || 'status_change',
              is_read: Boolean(n.is_read) || readSet.has(`db-${n.id}`),
              created_at: n.created_at,
            });
          }
        }
      }

      // 2. Query RLS-scoped complaints for active SOS & recent department/student activity
      let cmpQuery = supabase
        .from('complaints')
        .select('id, tracking_id, subject, status, is_sos, department_id, user_id, created_at, updated_at')
        .order('updated_at', { ascending: false })
        .limit(25);

      if (currentUser.role === 'student') {
        cmpQuery = cmpQuery.eq('user_id', currentUser.id);
      } else if (currentUser.role !== 'super_admin' && isValidUuid(currentUser.department_id)) {
        cmpQuery = cmpQuery.eq('department_id', currentUser.department_id);
      }

      const { data: cmpRows } = await cmpQuery;
      const complaintMap = new Map<string, any>();
      for (const c of (cmpRows || []) as any[]) {
        complaintMap.set(c.id, c);

        if (c.is_sos && c.status !== 'resolved' && c.status !== 'closed') {
          const nid = `sos-${c.id}`;
          collected.push({
            id: nid,
            user_id: currentUser.id,
            complaint_id: c.id,
            tracking_id: c.tracking_id,
            text: `CRITICAL SOS: ${c.subject || c.tracking_id}`,
            type: 'sos_alert',
            is_read: readSet.has(nid),
            created_at: c.created_at,
          });
        } else if (currentUser.role !== 'student' && c.status === 'submitted') {
          const nid = `intake-${c.id}`;
          collected.push({
            id: nid,
            user_id: currentUser.id,
            complaint_id: c.id,
            tracking_id: c.tracking_id,
            text: `New grievance ${c.tracking_id}: ${c.subject}`,
            type: 'assignment',
            is_read: readSet.has(nid),
            created_at: c.created_at,
          });
        }
      }

      // 3. Query RLS-scoped complaint_history updates
      const { data: histRows } = await supabase
        .from('complaint_history')
        .select('id, complaint_id, actor_id, actor_name, action, from_status, to_status, note, created_at')
        .order('created_at', { ascending: false })
        .limit(20);

      for (const h of (histRows || []) as any[]) {
        if (h.actor_id === currentUser.id && h.action !== 'SUBMITTED') continue;
        const c = complaintMap.get(h.complaint_id);
        const trackingLabel = c?.tracking_id || 'Ticket';
        const nid = `hist-${h.id}`;
        let text = `${trackingLabel} updated`;
        let type: ComplaintNotification['type'] = 'status_change';

        if (h.action === 'DEPARTMENT_TRANSFERRED') {
          text = `${trackingLabel} forwarded across departments`;
          type = 'forwarded';
        } else if (h.action === 'REOPENED') {
          text = `${trackingLabel} was reopened`;
          type = 'status_change';
        } else if (h.action === 'STATUS_UPDATED' && h.to_status) {
          text = `${trackingLabel} status changed to ${String(h.to_status).replace('_', ' ')}`;
          type = 'status_change';
        } else if (h.action === 'SUBMITTED') {
          text = `${trackingLabel} registered (${c?.subject || 'Grievance'})`;
          type = 'assignment';
        }

        collected.push({
          id: nid,
          user_id: currentUser.id,
          complaint_id: h.complaint_id,
          tracking_id: c?.tracking_id || '',
          text,
          type,
          is_read: readSet.has(nid),
          created_at: h.created_at,
        });
      }

      // 4. Query RLS-scoped complaint_messages from other parties
      let msgQuery = supabase
        .from('complaint_messages')
        .select('id, complaint_id, sender_id, sender_name, body, is_internal, created_at')
        .neq('sender_id', currentUser.id)
        .order('created_at', { ascending: false })
        .limit(15);

      if (currentUser.role === 'student') {
        msgQuery = msgQuery.eq('is_internal', false);
      }

      const { data: msgRows } = await msgQuery;
      for (const m of (msgRows || []) as any[]) {
        const c = complaintMap.get(m.complaint_id);
        const trackingLabel = c?.tracking_id || 'Ticket';
        const nid = `msg-${m.id}`;
        collected.push({
          id: nid,
          user_id: currentUser.id,
          complaint_id: m.complaint_id,
          tracking_id: c?.tracking_id || '',
          text: `New message on ${trackingLabel} from ${m.sender_name}: "${String(m.body || '').slice(0, 60)}"`,
          type: 'new_message',
          is_read: readSet.has(nid),
          created_at: m.created_at,
        });
      }

      // Deduplicate and sort newest first
      const deduped = new Map<string, ComplaintNotification>();
      for (const item of collected) {
        if (!deduped.has(item.id)) {
          deduped.set(item.id, item);
        }
      }

      const sorted = Array.from(deduped.values())
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 25);

      setNotifications(sorted);
    } catch (err) {
      console.error('Failed to load notifications:', err);
    }
  }, [currentUser]);

  // Real-time SOS, grievance, history & message updates via Supabase Realtime
  useEffect(() => {
    if (!isSupabaseConfigured || !currentUser) return;

    void fetchActiveSOS();
    void loadNotifications();

    const channel = supabase
      .channel(`baust-realtime-${currentUser.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'complaints' },
        (payload) => {
          const record: any = payload.new || payload.old;
          if (record) {
            const isRelevant =
              currentUser.role === 'super_admin' ||
              record.user_id === currentUser.id ||
              (currentUser.department_id && record.department_id === currentUser.department_id);

            if (isRelevant) {
              void fetchActiveSOS();
              void loadNotifications();
              setRefreshTrigger((prev) => prev + 1);
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'complaint_history' },
        () => {
          void loadNotifications();
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'complaint_messages' },
        (payload) => {
          const msg: any = payload.new;
          if (msg && msg.sender_id !== currentUser.id) {
            if (!(currentUser.role === 'student' && msg.is_internal)) {
              void loadNotifications();
            }
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUser, fetchActiveSOS, loadNotifications]);

  const handleAuthSuccess = (profile: UserProfile) => {
    if (profile.department_name) {
      profile.department_name = cleanDepartmentName(profile.department_name);
    }
    setCurrentUser(profile);
    setAuthError(null);
    setAuthModalOpen(false);
    setLoading(false);
    setRefreshTrigger((prev) => prev + 1);
  };

  const handleLogout = async () => {
    if (isSupabaseConfigured) {
      await supabase.auth.signOut();
    }
    setCurrentUser(null);
    setAuthError(null);
    setNotifications([]);
    setActiveSosComplaint(null);
  };

  const handleProfileUpdated = (updatedUser: UserProfile) => {
    setCurrentUser(updatedUser);
    setRefreshTrigger((prev) => prev + 1);
  };

  const handleMarkNotificationRead = (id: string) => {
    if (currentUser) {
      const readSet = loadReadNotificationIds(currentUser.id);
      readSet.add(id);
      saveReadNotificationIds(currentUser.id, readSet);
      if (id.startsWith('db-') && notificationsTableAvailableRef.current) {
        const dbId = id.slice(3);
        void supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('id', dbId)
          .eq('user_id', currentUser.id);
      }
    }
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
    );
  };

  const handleMarkAllNotificationsRead = () => {
    if (currentUser) {
      const readSet = loadReadNotificationIds(currentUser.id);
      notifications.forEach((n) => readSet.add(n.id));
      saveReadNotificationIds(currentUser.id, readSet);
      if (notificationsTableAvailableRef.current) {
        void supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('user_id', currentUser.id)
          .eq('is_read', false);
      }
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const handleComplaintSubmitted = (complaint: Complaint) => {
    if (complaint.is_sos) {
      setActiveSosComplaint(complaint);
    }
    setRefreshTrigger((prev) => prev + 1);
    void loadNotifications();
  };

  const isLandingView = !loading && !currentUser && location.pathname === '/';

  const handleAuthComplete = (profile: UserProfile, openAnonSubmit = false) => {
    handleAuthSuccess(profile);
    if (openAnonSubmit || isAnonymousProfile(profile)) {
      setSubmitModalOpen(true);
      navigate('/student', { replace: true });
    }
  };

  const authElement =
    !loading && currentUser ? (
      <Navigate to="/" replace />
    ) : (
      <LoginPage
        departments={departments}
        onAuthSuccess={(profile) => handleAuthComplete(profile)}
      />
    );

  return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-900 antialiased selection:bg-emerald-600 selection:text-white">
        {/* Emergency SOS Banner */}
        <BAUSTSOSBanner
          sosComplaint={activeSosComplaint}
          onTriageClick={(c) => setSelectedComplaintId(c.id)}
        />

        {/* Sticky Top Navbar */}
        <BAUSTNavbar
          currentUser={currentUser}
          onLogout={() => void handleLogout()}
          onOpenAuthModal={(mode) => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
          onOpenProfileModal={() => setProfileModalOpen(true)}
          notifications={notifications}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onSelectComplaintFromNotif={(id) => setSelectedComplaintId(id)}
        />

        {/* Main Viewport with Public Landing Page, Auth Route, and Protected Portal Routes */}
        <main
          className={
            isLandingView
              ? 'flex-1'
              : 'flex-1 pt-6 pb-8 sm:pt-8 sm:pb-10 px-3 sm:px-6 lg:px-8'
          }
        >
          {authError && (
            <div className="max-w-xl mx-auto mb-5 p-4 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 space-y-2.5 shadow-xs">
              <div>
                <strong className="block font-bold text-rose-950 mb-0.5">Session Profile Error</strong>
                <span className="leading-relaxed">{authError}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white font-semibold rounded-lg transition-colors"
                >
                  Retry Connection
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="px-3 py-1.5 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 font-semibold rounded-lg transition-colors"
                >
                  Sign Out
                </button>
              </div>
            </div>
          )}
          <Routes>
            <Route
              path="/"
              element={
                loading ? (
                  <ProtectedRoute user={null} loading={true} />
                ) : currentUser ? (
                  <HomeDashboard
                    currentUser={currentUser}
                    departments={departments}
                    onSelectComplaint={(id) => setSelectedComplaintId(id)}
                    onOpenSubmitModal={() => setSubmitModalOpen(true)}
                    refreshTrigger={refreshTrigger}
                    onCategoriesChanged={() => setCategoryRefreshKey((k) => k + 1)}
                  />
                ) : (
                  <LandingPage
                    onAnonymousSuccess={(profile) => handleAuthComplete(profile, true)}
                  />
                )
              }
            />

            <Route path="/auth" element={authElement} />
            <Route path="/login" element={authElement} />

            <Route
              path="/track"
              element={<BAUSTPublicTracker currentUser={currentUser} />}
            />

            <Route element={<ProtectedRoute user={currentUser} loading={loading} />}>
              <Route
                path="/student"
                element={
                  currentUser ? (
                    <BAUSTStudentPortal
                      currentUser={currentUser}
                      onSelectComplaint={(id) => setSelectedComplaintId(id)}
                      onOpenSubmitModal={() => setSubmitModalOpen(true)}
                      refreshTrigger={refreshTrigger}
                    />
                  ) : (
                    <Navigate to="/auth" replace />
                  )
                }
              />

              <Route
                path="/triage"
                element={
                  <ProtectedRoute
                    user={currentUser}
                    loading={loading}
                    allowedRoles={['office_head', 'dept_admin', 'staff', 'officer', 'super_admin']}
                  >
                    {currentUser && (
                      <BAUSTDepartmentTriage
                        currentUser={currentUser}
                        departments={departments}
                        onSelectComplaint={(id) => setSelectedComplaintId(id)}
                        refreshTrigger={refreshTrigger}
                        onCategoriesChanged={() => setCategoryRefreshKey((k) => k + 1)}
                      />
                    )}
                  </ProtectedRoute>
                }
              />

              <Route
                path="/analytics"
                element={
                  <ProtectedRoute
                    user={currentUser}
                    loading={loading}
                    allowedRoles={['office_head', 'dept_admin', 'staff', 'officer', 'super_admin']}
                  >
                    <BAUSTAnalyticsView departments={departments} currentUser={currentUser} />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/audit"
                element={
                  <ProtectedRoute
                    user={currentUser}
                    loading={loading}
                    allowedRoles={['super_admin']}
                  >
                    <BAUSTAuditLogsView />
                  </ProtectedRoute>
                }
              />
            </Route>

            {/* Fallback catches deep-links/unknown routes cleanly */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>

        {/* Authentication Modal */}
        <BAUSTAuthModal
          isOpen={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          departments={departments}
          initialMode={authModalMode}
          onAuthSuccess={(profile) => handleAuthComplete(profile)}
        />

        {/* Submission Modal */}
        {currentUser && (
          <BAUSTSubmitModal
            isOpen={submitModalOpen}
            onClose={() => setSubmitModalOpen(false)}
            departments={departments}
            currentUser={currentUser}
            onSuccess={handleComplaintSubmitted}
            categoryRefreshKey={categoryRefreshKey}
          />
        )}

        {/* Detail Drawer, Atomic Status Transition RPC, Forwarding & Live Chat */}
        {currentUser && (
          <BAUSTComplaintDetailModal
            complaintId={selectedComplaintId}
            isOpen={Boolean(selectedComplaintId)}
            onClose={() => setSelectedComplaintId(null)}
            currentUser={currentUser}
            departments={departments}
            onRefresh={() => {
              setRefreshTrigger((prev) => prev + 1);
              void fetchActiveSOS();
              void loadNotifications();
            }}
          />
        )}

        {/* Self-Service Profile Management Modal */}
        {currentUser && (
          <BAUSTProfileModal
            isOpen={profileModalOpen}
            onClose={() => setProfileModalOpen(false)}
            currentUser={currentUser}
            departments={departments}
            onProfileUpdated={handleProfileUpdated}
          />
        )}

        {/* Institutional Footer (hidden in mobile responsive mode) */}
        <footer className="hidden md:block bg-slate-900 border-t border-slate-800 text-slate-400 text-xs py-5 mt-auto">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
            <div className="flex items-center gap-2.5">
              <img
                src="/baust-logo.png"
                alt="BAUST Logo"
                className="h-7 w-auto object-contain rounded-md bg-white/95 p-0.5 shrink-0"
              />
              <span className="font-bold text-white">BAUST</span>
              <span>·</span>
              <span>Bangladesh Army University of Science and Technology</span>
              <span>·</span>
              <span className="text-slate-500">Office of the Proctor &amp; Student Affairs</span>
            </div>

            <div className="text-[11px] text-slate-500 font-mono">
              Department-Level Routing Engine · Role-Based Access Active
            </div>
          </div>
        </footer>
      </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
