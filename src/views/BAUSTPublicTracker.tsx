import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  Send,
  MessageSquare,
  Star,
  Lock,
  Loader2,
  Clock,
} from 'lucide-react';
import {
  Complaint,
  ComplaintHistoryItem,
  ComplaintMessage,
  ComplaintStatus,
  UserProfile,
  formatTicketSubject,
} from '../types/index.ts';
import { supabase, isSupabaseConfigured } from '../lib/supabase.ts';

interface BAUSTPublicTrackerProps {
  currentUser?: UserProfile | null;
}

type TrackedComplaint = Complaint & {
  is_owner?: boolean;
  is_stakeholder?: boolean;
};

function sanitizePublicMilestoneNote(h: ComplaintHistoryItem): string {
  switch (h.action) {
    case 'SUBMITTED':
      return 'Complaint registered and routed to the designated department.';
    case 'DEPARTMENT_TRANSFERRED':
      return 'Complaint reassigned to another BAUST department for handling.';
    case 'REOPENED':
      return 'Complainant requested case reopening.';
    case 'STATUS_UPDATED':
      return h.to_status
        ? `Status updated to ${h.to_status.replace('_', ' ')}.`
        : 'Case status updated.';
    default:
      return 'Public lifecycle milestone recorded.';
  }
}

export const BAUSTPublicTracker: React.FC<BAUSTPublicTrackerProps> = ({ currentUser }) => {
  const [trackingIdInput, setTrackingIdInput] = useState('');
  const [complaint, setComplaint] = useState<TrackedComplaint | null>(null);
  const [messages, setMessages] = useState<ComplaintMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Feedback, Chat & Reopen State
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [showReopenBox, setShowReopenBox] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenSubmitting, setReopenSubmitting] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const canInteractAsStakeholder = Boolean(
    currentUser &&
      complaint &&
      (complaint.is_stakeholder ||
        (complaint.user_id && currentUser.id === complaint.user_id) ||
        currentUser.role === 'super_admin' ||
        (currentUser.role !== 'student' &&
          currentUser.department_id === complaint.department_id))
  );

  // Live Realtime updates for messages ONLY when authenticated stakeholder
  useEffect(() => {
    if (!complaint?.id || !canInteractAsStakeholder || !isSupabaseConfigured) return;

    const channel = supabase
      .channel(`tracker-messages-${complaint.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'complaint_messages',
          filter: `complaint_id=eq.${complaint.id}`,
        },
        (payload) => {
          const incoming = payload.new as ComplaintMessage | undefined;
          if (!incoming || !incoming.id || incoming.is_internal) return;

          const safeMessage: ComplaintMessage =
            complaint.is_anonymous && incoming.sender_id === complaint.user_id
              ? { ...incoming, sender_name: 'Anonymous Student' }
              : incoming;

          setMessages((prev) => {
            if (prev.some((m) => m.id === safeMessage.id)) return prev;
            return [...prev, safeMessage].sort(
              (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
            );
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [complaint?.id, complaint?.is_anonymous, complaint?.user_id, canInteractAsStakeholder]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleTrack = async (e?: React.FormEvent, customId?: string) => {
    if (e) e.preventDefault();
    const id = (customId || trackingIdInput).trim();
    if (!id) return;

    if (!isSupabaseConfigured) {
      setErrorMsg('Public tracking service is currently unavailable.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const { data, error } = await supabase.rpc('track_complaint_by_id', {
        p_tracking_id: id,
      });

      let tracked: TrackedComplaint | null = null;

      if (error) {
        const lowerMsg = error.message.toLowerCase();
        const isMissingRpc =
          error.code === 'PGRST202' ||
          lowerMsg.includes('schema cache') ||
          lowerMsg.includes('could not find the function');

        if (!isMissingRpc) {
          throw new Error(error.message);
        }

        if (!currentUser) {
          throw new Error(
            'Public tracking lookup requires sign-in or service configuration. Please sign in to track your complaint.'
          );
        }

        const { data: row, error: rowErr } = await supabase
          .from('complaints')
          .select('*, dept:department_id (code, name)')
          .ilike('tracking_id', id)
          .maybeSingle();

        if (rowErr) throw new Error(rowErr.message);
        if (!row) throw new Error('No BAUST grievance found with this tracking ID.');

        const deptObj = Array.isArray((row as any).dept) ? (row as any).dept[0] : (row as any).dept;
        const isStakeholder =
          currentUser.id === row.user_id ||
          currentUser.role === 'super_admin' ||
          (currentUser.role !== 'student' && currentUser.department_id === row.department_id);

        const [{ data: histRows }, { data: msgRows }, { data: fbRow }] = await Promise.all([
          supabase
            .from('complaint_history')
            .select('id, complaint_id, actor_id, actor_name, action, from_status, to_status, note, created_at')
            .eq('complaint_id', row.id)
            .order('created_at', { ascending: true }),
          isStakeholder
            ? supabase
                .from('complaint_messages')
                .select('id, complaint_id, sender_id, sender_name, sender_role, body, is_internal, created_at')
                .eq('complaint_id', row.id)
                .eq('is_internal', false)
                .order('created_at', { ascending: true })
            : Promise.resolve({ data: [] }),
          isStakeholder
            ? supabase
                .from('complaint_feedback')
                .select('*')
                .eq('complaint_id', row.id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
        ]);

        tracked = {
          ...(row as any),
          is_owner: currentUser.id === row.user_id,
          is_stakeholder: isStakeholder,
          department_code: deptObj?.code || '',
          department_name: deptObj?.name || '',
          history: (histRows || []) as ComplaintHistoryItem[],
          messages: (msgRows || []) as ComplaintMessage[],
          feedback: (fbRow as any) || undefined,
        } as TrackedComplaint;
      } else {
        if (!data) {
          throw new Error('No BAUST grievance found with this tracking ID.');
        }
        tracked = data as TrackedComplaint;
      }

      // Defense-in-depth client sanitization: strip private fields for non-stakeholders
      const isAuthorizedViewer = Boolean(
        currentUser &&
          tracked &&
          (tracked.is_stakeholder ||
            (tracked.user_id && currentUser.id === tracked.user_id) ||
            currentUser.role === 'super_admin' ||
            (currentUser.role !== 'student' &&
              currentUser.department_id === tracked.department_id))
      );

      if (!isAuthorizedViewer && tracked) {
        tracked = {
          ...tracked,
          user_id: '',
          student_name: '',
          student_id: '',
          student_email: '',
          description: '',
          messages: [],
          feedback: null,
          history: (tracked.history || [])
            .filter((h) => h.action !== 'IDENTITY_REVEALED')
            .map((h) => ({
              ...h,
              actor_id: '',
              actor_name:
                h.action === 'SUBMITTED' || h.action === 'REOPENED'
                  ? 'Complainant'
                  : 'Department Authority',
              note: sanitizePublicMilestoneNote(h),
            })),
        };
      }

      setComplaint(tracked);
      setMessages(isAuthorizedViewer ? (tracked.messages || []).filter((m) => !m.is_internal) : []);
      setFeedbackSent(Boolean(tracked.feedback));
    } catch (err: any) {
      setComplaint(null);
      setMessages([]);
      setErrorMsg(err.message || 'Tracking ID not found.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !complaint ||
      !currentUser ||
      !canInteractAsStakeholder ||
      !newMessage.trim() ||
      !isSupabaseConfigured ||
      sendingMessage
    ) {
      return;
    }

    setSendingMessage(true);
    setErrorMsg(null);
    try {
      const senderName =
        complaint.is_anonymous && currentUser.id === complaint.user_id
          ? 'Anonymous Student'
          : currentUser.full_name;

      const { data, error } = await supabase
        .from('complaint_messages')
        .insert({
          complaint_id: complaint.id,
          sender_id: currentUser.id,
          sender_name: senderName,
          sender_role: currentUser.role,
          body: newMessage.trim(),
          is_internal: false,
        })
        .select('*')
        .single();

      if (error) throw error;
      if (data) {
        const inserted = data as ComplaintMessage;
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted]
        );
        setNewMessage('');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to send message.');
    } finally {
      setSendingMessage(false);
    }
  };

  const handleFeedbackSubmit = async () => {
    if (!complaint || !currentUser || !isSupabaseConfigured || feedbackSubmitting) return;

    setFeedbackSubmitting(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.from('complaint_feedback').insert({
        complaint_id: complaint.id,
        rating,
        comment: comment.trim(),
      });
      if (error) {
        if (error.code === '23505' || error.message.toLowerCase().includes('duplicate')) {
          setFeedbackSent(true);
          return;
        }
        throw error;
      }
      setFeedbackSent(true);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to submit feedback.');
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const handleReopenSubmit = async () => {
    if (!complaint || !currentUser || !reopenReason.trim() || !isSupabaseConfigured || reopenSubmitting) {
      return;
    }

    setReopenSubmitting(true);
    setErrorMsg(null);
    try {
      const prevStatus = complaint.status;
      let { error } = await supabase
        .from('complaints')
        .update({ status: 'reopened', resolved_at: null })
        .eq('id', complaint.id);

      if (
        error &&
        (error.code === 'PGRST204' || error.message.toLowerCase().includes('resolved_at'))
      ) {
        const retryRes = await supabase
          .from('complaints')
          .update({ status: 'reopened' })
          .eq('id', complaint.id);
        error = retryRes.error;
      }

      if (error) throw error;

      await supabase.from('complaint_history').insert({
        complaint_id: complaint.id,
        actor_id: currentUser.id,
        actor_name: currentUser.full_name,
        action: 'REOPENED',
        from_status: prevStatus,
        to_status: 'reopened',
        note: `Student reopened grievance. Reason: "${reopenReason.trim()}"`,
      });

      setShowReopenBox(false);
      setReopenReason('');
      await handleTrack(undefined, complaint.tracking_id);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to reopen grievance.');
    } finally {
      setReopenSubmitting(false);
    }
  };

  const steps: ComplaintStatus[] = ['submitted', 'under_review', 'assigned', 'in_progress', 'resolved'];
  const currentStepIndex = complaint ? steps.indexOf(complaint.status as any) : -1;
  const isOwner = Boolean(
    currentUser && complaint && (complaint.is_owner || (complaint.user_id && currentUser.id === complaint.user_id))
  );
  const isResolvedOrClosed =
    complaint?.status === 'resolved' || complaint?.status === 'closed';

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="text-center max-w-xl mx-auto space-y-2">
        <img
          src="/baust-logo.png"
          alt="BAUST Logo"
          className="h-12 w-auto object-contain mx-auto"
        />
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
          BAUST Grievance Public Tracking Engine
        </h1>
        <p className="text-xs text-slate-500 leading-relaxed">
          Bangladesh Army University of Science and Technology. Enter your official BAUST tracking
          ID (e.g., <span className="font-mono">CMP-BAUST-2026-XXXXXX</span>) to inspect resolution progress.
        </p>
      </div>

      {/* Search Input Box */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-xs space-y-3">
        <form onSubmit={(e) => void handleTrack(e)} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={trackingIdInput}
              onChange={(e) => setTrackingIdInput(e.target.value)}
              placeholder="Enter Tracking ID (e.g. CMP-BAUST-2026-104821)"
              required
              className="w-full pl-10 pr-4 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full sm:w-auto px-6 py-2.5 sm:py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors shrink-0 disabled:opacity-50"
          >
            {loading ? 'Searching...' : 'Track Ticket'}
          </button>
        </form>
      </div>

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl text-center font-medium">
          {errorMsg}
        </div>
      )}

      {/* Complaint Result */}
      {complaint && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs space-y-6">
          {/* Header Card */}
          <div className="p-4 sm:p-6 border-b border-slate-100 bg-slate-50/60">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm sm:text-base font-mono font-bold text-emerald-800 bg-emerald-50 px-2.5 sm:px-3 py-1 rounded border border-emerald-200">
                  {complaint.tracking_id}
                </span>

                <span className="text-xs font-bold text-slate-800 bg-slate-200/80 px-2 py-0.5 rounded uppercase">
                  Target: {complaint.department_code}
                </span>

                {complaint.is_sos && (
                  <span className="text-xs font-bold text-rose-700 bg-rose-100 px-2.5 py-0.5 rounded border border-rose-300 uppercase flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Critical SOS
                  </span>
                )}
              </div>

              <span className="text-xs font-semibold text-slate-600">
                Routed to: {complaint.department_name}
              </span>
            </div>

            <h2 className="text-base sm:text-lg font-bold text-slate-900 mt-3">
              {formatTicketSubject(complaint.subject)}
            </h2>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-2">
              <span>{complaint.category}</span>
              <span aria-hidden="true">·</span>
              <span>Priority: {complaint.priority.toUpperCase()}</span>
              <span aria-hidden="true">·</span>
              <span>Registered {new Date(complaint.created_at).toLocaleDateString()}</span>
              <span aria-hidden="true">·</span>
              {isResolvedOrClosed ? (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Resolved{' '}
                  {new Date(complaint.resolved_at || complaint.updated_at).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              ) : complaint.deadline ? (
                <span className="inline-flex items-center gap-1 font-mono text-slate-600">
                  <Clock className="w-3.5 h-3.5" />
                  SLA: {new Date(complaint.deadline).toLocaleDateString()}
                </span>
              ) : null}
            </div>
          </div>

          {/* 5-Step Progress Bar */}
          <div className="px-4 sm:px-6 py-2">
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-4">
              Lifecycle Progress
            </h3>

            <div className="flex items-start justify-between relative px-1 sm:px-2 gap-1">
              <div className="absolute left-5 right-5 top-3 sm:top-4 h-0.5 bg-slate-200 -z-0"></div>
              {steps.map((st, index) => {
                const isCompleted = currentStepIndex >= index;
                const isCurrent = complaint.status === st;

                return (
                  <div key={st} className="flex flex-col items-center relative z-10 flex-1 min-w-0">
                    <div
                      className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-[11px] sm:text-xs font-bold transition-all ${
                        isCurrent
                          ? 'bg-emerald-700 text-white ring-4 ring-emerald-100'
                          : isCompleted
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white text-slate-400 border border-slate-300'
                      }`}
                    >
                      {isCompleted && !isCurrent ? <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : index + 1}
                    </div>
                    <span
                      className={`text-[9px] sm:text-xs mt-1.5 capitalize text-center leading-tight ${
                        isCurrent
                          ? 'font-bold text-emerald-800'
                          : isCompleted
                          ? 'font-medium text-slate-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {st.replace('_', ' ')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Grievance Statement (Authorized Stakeholders Only; Masked for Public) */}
          {canInteractAsStakeholder && complaint.description ? (
            <div className="px-4 sm:px-6">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Grievance Details
              </h3>
              <div className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                {complaint.description}
              </div>
            </div>
          ) : (
            <div className="px-4 sm:px-6">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center gap-2.5 text-xs text-slate-600">
                <Lock className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  Detailed grievance statement, complainant identity, and case messages are privacy-protected. Sign in as the complainant or assigned department authority to inspect full case correspondence.
                </span>
              </div>
            </div>
          )}

          {/* Action History (Sanitized public milestones for non-stakeholders) */}
          <div className="px-4 sm:px-6 pb-2">
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              {canInteractAsStakeholder ? 'Department Action Log' : 'Public Status Milestones'}
            </h3>
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden bg-white">
              {complaint.history && complaint.history.length > 0 ? (
                complaint.history.map((h, i) => (
                  <div key={h.id} className="p-3 text-xs flex items-start gap-3">
                    <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    <div className="flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          {canInteractAsStakeholder
                            ? h.actor_name
                            : h.action === 'SUBMITTED' || h.action === 'REOPENED'
                            ? 'Complainant'
                            : 'Department Authority'}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {new Date(h.created_at).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-slate-600 mt-1">
                        {canInteractAsStakeholder ? h.note : sanitizePublicMilestoneNote(h)}
                      </p>
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-4 text-center text-xs text-slate-400">
                  Complaint registered. Department initial review in progress.
                </div>
              )}
            </div>
          </div>

          {/* Feedback & Reopen (Authenticated Complainant Only) */}
          {isResolvedOrClosed && isOwner && (
            <div className="mx-4 sm:mx-6 p-4 bg-emerald-50 border border-emerald-200 rounded-lg space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-emerald-950">Grievance Resolved</h4>
                  <p className="text-[11px] text-emerald-800">
                    Satisfaction & reopening controls for {complaint.department_code}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowReopenBox(!showReopenBox)}
                  className="px-3 py-1 text-xs font-semibold text-rose-700 bg-white border border-rose-300 rounded hover:bg-rose-50"
                >
                  Reopen Issue
                </button>
              </div>

              {feedbackSent || complaint.feedback ? (
                <div className="p-3 bg-white rounded border border-emerald-200 text-xs text-slate-800">
                  <div className="flex items-center gap-1 text-amber-500 mb-1">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-4 h-4 ${
                          s <= (complaint.feedback?.rating || rating)
                            ? 'fill-current text-amber-400'
                            : 'text-slate-200'
                        }`}
                      />
                    ))}
                  </div>
                  <p>"{complaint.feedback?.comment || comment || 'Thank you for your rating!'}"</p>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-emerald-200">
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button key={s} type="button" onClick={() => setRating(s)}>
                        <Star
                          className={`w-4 h-4 ${
                            s <= rating ? 'fill-current text-amber-400' : 'text-slate-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Comment on resolution..."
                    className="flex-1 px-3 py-1 text-xs bg-white border border-slate-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => void handleFeedbackSubmit()}
                    disabled={feedbackSubmitting}
                    className="px-4 py-1 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold rounded transition-colors"
                  >
                    {feedbackSubmitting ? 'Submitting...' : 'Submit Feedback'}
                  </button>
                </div>
              )}

              {showReopenBox && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded space-y-2">
                  <input
                    type="text"
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    disabled={reopenSubmitting}
                    placeholder="State reason for reopening..."
                    className="w-full p-2 text-xs bg-white border border-slate-300 rounded disabled:bg-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleReopenSubmit()}
                    disabled={!reopenReason.trim() || reopenSubmitting}
                    className="px-4 py-1 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold rounded transition-colors"
                  >
                    {reopenSubmitting ? 'Reopening...' : 'Confirm Reopen'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Live Chat (Strictly Authenticated Stakeholders Only) */}
          <div className="p-4 sm:p-6 border-t border-slate-100 bg-slate-50/60 space-y-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-emerald-700" />
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Department Communication Log ({complaint.department_code})
              </h3>
            </div>

            {canInteractAsStakeholder ? (
              <>
                <div className="max-h-60 overflow-y-auto space-y-2.5 p-3 bg-white rounded-lg border border-slate-200">
                  {messages.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">
                      No chat messages exchanged yet.
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div key={m.id} className="text-xs space-y-0.5">
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                          <span className="font-semibold text-slate-700">{m.sender_name}</span>
                          <span className="uppercase text-[9px] px-1 bg-slate-100 rounded">
                            {m.sender_role}
                          </span>
                        </div>
                        <div className="p-2.5 bg-slate-50 text-slate-800 rounded border border-slate-200 max-w-lg leading-relaxed">
                          {m.body}
                        </div>
                      </div>
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <form onSubmit={(e) => void handleSendMessage(e)} className="flex gap-2">
                  <input
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    disabled={sendingMessage}
                    placeholder="Ask assigned department officer..."
                    className="flex-1 min-w-0 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={!newMessage.trim() || sendingMessage}
                    className="px-3.5 sm:px-4 py-2 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 shrink-0"
                  >
                    {sendingMessage ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Send</span>
                      </>
                    )}
                  </button>
                </form>
              </>
            ) : (
              <div className="p-3 bg-white border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>
                    Sign in with your verified BAUST account to view case messages or post replies on this ticket.
                  </span>
                </div>
                {!currentUser && (
                  <Link
                    to="/auth"
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-md shrink-0 self-start sm:self-auto"
                  >
                    Sign In
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
