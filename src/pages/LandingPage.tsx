import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Shield,
  LogIn,
  UserPlus,
  UserX,
  Building2,
  Clock,
  ShieldAlert,
  ArrowRight,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  GraduationCap,
} from 'lucide-react';
import { UserProfile } from '../types/index.ts';
import { signInAnonymouslyWithProfile } from '../lib/supabase.ts';

interface LandingPageProps {
  onAnonymousSuccess: (profile: UserProfile) => void;
}

const FEATURE_CARDS = [
  {
    id: 'routing',
    title: 'Department-Specific Routing',
    subtitle: 'Isolated Jurisdiction & Forwarding',
    description:
      'Grievances are automatically routed exclusively to the designated BAUST academic department, Proctor office, Hall Provost, or administrative wing with full transfer audit history.',
    icon: Building2,
    accent: 'emerald',
    badge: '14 Official Wings',
  },
  {
    id: 'sla',
    title: '5-Step Lifecycle & SLA Tracking',
    subtitle: 'Transparent Resolution Pipeline',
    description:
      'Every submission receives a unique tracking ID advancing through Submitted, Under Review, Assigned, In Progress, and Resolved stages with live SLA deadlines and two-way updates.',
    icon: Clock,
    accent: 'sky',
    badge: 'Real-Time SLA',
  },
  {
    id: 'anonymous',
    title: '100% Protected Anonymous & SOS Reporting',
    subtitle: 'Whistleblower & Emergency Safeguard',
    description:
      'Submit sensitive academic, ragging, or campus safety grievances anonymously or trigger priority SOS alerts. Identity remains masked unless authorized under Proctorial review.',
    icon: ShieldAlert,
    accent: 'amber',
    badge: 'Zero-Exposure Mode',
  },
] as const;

export const LandingPage: React.FC<LandingPageProps> = ({ onAnonymousSuccess }) => {
  const navigate = useNavigate();
  const [anonLoading, setAnonLoading] = useState(false);
  const [anonError, setAnonError] = useState<string | null>(null);

  const handleContinueAnonymous = async () => {
    setAnonError(null);
    setAnonLoading(true);
    try {
      const { profile, error } = await signInAnonymouslyWithProfile();
      if (!profile) {
        setAnonError(error || 'Unable to start anonymous session. Please try again.');
        return;
      }
      onAnonymousSuccess(profile);
    } catch (err: any) {
      setAnonError(err?.message || 'Unable to start anonymous session.');
    } finally {
      setAnonLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col bg-slate-50">
      {/* Full-Width Institutional Hero Section */}
      <section className="relative w-full overflow-hidden bg-slate-950 text-white">
        {/* Background Campus Photography */}
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <img
            src="/baust-campus.png"
            alt="Bangladesh Army University of Science and Technology (BAUST) Campus"
            className="w-full h-full object-cover object-center scale-[1.03] select-none"
          />
          {/* Rich Dark-Emerald & Slate Gradient Overlay */}
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-900/80 to-emerald-950/75" />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-slate-950/40" />
        </div>

        {/* Hero Foreground Content */}
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-24">
          <div className="max-w-3xl space-y-6">
            {/* University Emblem & Institutional Badge */}
            <div className="inline-flex items-center gap-3 px-3.5 py-2 rounded-2xl bg-slate-900/70 backdrop-blur-md border border-emerald-500/30 shadow-lg">
              <div className="w-10 h-10 rounded-xl bg-emerald-700 border border-emerald-400/50 flex items-center justify-center shadow-inner shrink-0">
                <GraduationCap className="w-5 h-5 text-white" />
              </div>
              <div className="leading-tight">
                <span className="block text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-300">
                  Bangladesh Army University of Science and Technology
                </span>
                <span className="block text-[11px] text-slate-300 font-medium">
                  Saidpur Cantonment · Office of the Proctor &amp; Student Affairs
                </span>
              </div>
            </div>

            {/* Main Institutional Title & Bengali Subtitle */}
            <div className="space-y-3">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-[1.12] drop-shadow-xs">
                BAUST Complaint &amp; Grievance Management System
              </h1>
              <p className="text-lg sm:text-xl font-semibold text-emerald-300 tracking-wide">
                বাউস্ট অভিযোগ ও প্রতিকার ব্যবস্থাপনা সিস্টেম
              </p>
              <p className="text-sm sm:text-base text-slate-200/95 leading-relaxed max-w-2xl">
                Official transparent grievance resolution portal for students, faculty, and administration with isolated department routing, real-time SLA tracking, and protected anonymous reporting.
              </p>
            </div>

            {/* Trust Indicators */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Verified Student &amp; Faculty Access</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Encrypted Whistleblower Identity</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Audit-Logged Resolution</span>
              </span>
            </div>

            {/* Three Hero Action Buttons */}
            <div className="pt-2 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 sm:gap-3.5">
              {/* 1. Sign In (Primary Emerald) */}
              <button
                type="button"
                onClick={() => navigate('/auth?mode=login')}
                disabled={anonLoading}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold shadow-lg shadow-emerald-950/40 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 focus:ring-offset-slate-950 disabled:opacity-50"
              >
                <LogIn className="w-4 h-4 shrink-0" />
                <span>Sign In</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              {/* 2. Sign Up / Create Account (Secondary Glass / Outlined) */}
              <button
                type="button"
                onClick={() => navigate('/auth?mode=register')}
                disabled={anonLoading}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-white/10 hover:bg-white/20 backdrop-blur-md text-white text-sm font-bold border border-white/30 shadow-md transition-all focus:outline-none focus:ring-2 focus:ring-white/60 disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>Sign Up / Create Account</span>
              </button>

              {/* 3. Continue as Anonymous (Distinct Amber / Slate Whistleblower) */}
              <button
                type="button"
                onClick={() => void handleContinueAnonymous()}
                disabled={anonLoading}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-amber-200 hover:text-amber-100 text-sm font-bold border border-amber-400/50 hover:border-amber-300 shadow-lg backdrop-blur-md transition-all focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-60"
              >
                {anonLoading ? (
                  <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
                ) : (
                  <UserX className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <span>
                  {anonLoading ? 'Starting Anonymous Session...' : 'Continue as Anonymous'}
                </span>
              </button>
            </div>

            {anonError && (
              <div className="p-3 rounded-xl bg-rose-950/85 border border-rose-500/50 text-rose-100 text-xs flex items-start gap-2 max-w-xl backdrop-blur-md">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{anonError}</span>
              </div>
            )}

            {/* Quick Public Tracking Link */}
            <div className="pt-1">
              <Link
                to="/track"
                className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300 hover:text-emerald-200 underline underline-offset-4 transition-colors"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span>Already filed a grievance? Track status by Tracking ID</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Highlights Section */}
      <section className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-emerald-700 mb-1.5">
              <Shield className="w-3.5 h-3.5" />
              <span>Institutional Governance Framework</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Structured Accountability Across Every Department
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md">
            Built for Bangladesh Army University of Science and Technology to ensure timely, fair, and verifiable resolution of campus grievances.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {FEATURE_CARDS.map((card) => {
            const Icon = card.icon;
            const accentStyles =
              card.accent === 'emerald'
                ? {
                    iconBg: 'bg-emerald-50 border-emerald-200 text-emerald-700',
                    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                    topBar: 'bg-emerald-600',
                  }
                : card.accent === 'sky'
                ? {
                    iconBg: 'bg-sky-50 border-sky-200 text-sky-700',
                    badge: 'bg-sky-50 text-sky-800 border-sky-200',
                    topBar: 'bg-sky-600',
                  }
                : {
                    iconBg: 'bg-amber-50 border-amber-200 text-amber-700',
                    badge: 'bg-amber-50 text-amber-800 border-amber-200',
                    topBar: 'bg-amber-500',
                  };

            return (
              <div
                key={card.id}
                className="group relative bg-white border border-slate-200 rounded-2xl p-6 shadow-xs hover:shadow-md hover:border-slate-300 transition-all overflow-hidden flex flex-col"
              >
                <div className={`absolute top-0 left-0 right-0 h-1 ${accentStyles.topBar}`} />

                <div className="flex items-start justify-between gap-3 mb-4">
                  <div
                    className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${accentStyles.iconBg}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${accentStyles.badge}`}
                  >
                    {card.badge}
                  </span>
                </div>

                <h3 className="text-base font-bold text-slate-900 tracking-tight mb-1">
                  {card.title}
                </h3>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  {card.subtitle}
                </p>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed flex-1">
                  {card.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
