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
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserProfile } from '../types/index.ts';
import { signInAnonymouslyWithProfile } from '../lib/supabase.ts';

interface LandingPageProps {
  onAnonymousSuccess: (profile: UserProfile) => void;
}

const FEATURE_CARDS = [
  {
    id: 'routing',
    titleKey: 'landing.card_routing_title',
    subtitleKey: 'landing.card_routing_subtitle',
    descriptionKey: 'landing.card_routing_desc',
    badgeKey: 'landing.card_routing_badge',
    icon: Building2,
    accent: 'emerald',
  },
  {
    id: 'sla',
    titleKey: 'landing.card_sla_title',
    subtitleKey: 'landing.card_sla_subtitle',
    descriptionKey: 'landing.card_sla_desc',
    badgeKey: 'landing.card_sla_badge',
    icon: Clock,
    accent: 'sky',
  },
  {
    id: 'anonymous',
    titleKey: 'landing.card_anon_title',
    subtitleKey: 'landing.card_anon_subtitle',
    descriptionKey: 'landing.card_anon_desc',
    badgeKey: 'landing.card_anon_badge',
    icon: ShieldAlert,
    accent: 'amber',
  },
] as const;

export const LandingPage: React.FC<LandingPageProps> = ({ onAnonymousSuccess }) => {
  const { t } = useTranslation();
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
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24 lg:py-28">
          <div className="max-w-3xl space-y-6">
            {/* Main Title, English Tagline & Description */}
            <div className="space-y-3">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-[1.12] drop-shadow-xs">
                {t('landing.hero_title')}
              </h1>
              <p className="text-base sm:text-xl font-semibold text-emerald-300 tracking-wide">
                {t('landing.hero_tagline')}
              </p>
              <p className="text-sm sm:text-base text-slate-200/95 leading-relaxed max-w-2xl">
                {t('landing.hero_description')}
              </p>
            </div>

            {/* Trust Indicators */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-xs sm:text-sm text-slate-200 font-medium">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t('landing.check_routing')}</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t('landing.check_anonymous')}</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t('landing.check_realtime')}</span>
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
                <span>{t('landing.btn_sign_in')}</span>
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
                <span>{t('landing.btn_sign_up')}</span>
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
                  {anonLoading ? t('landing.btn_anonymous_loading') : t('landing.btn_anonymous')}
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
                <span>{t('landing.track_prompt')}</span>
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
              <span>{t('landing.section_badge')}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              {t('landing.section_title')}
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md">
            {t('landing.section_desc')}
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
                    {t(card.badgeKey)}
                  </span>
                </div>

                <h3 className="text-base font-bold text-slate-900 tracking-tight mb-1">
                  {t(card.titleKey)}
                </h3>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  {t(card.subtitleKey)}
                </p>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed flex-1">
                  {t(card.descriptionKey)}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
