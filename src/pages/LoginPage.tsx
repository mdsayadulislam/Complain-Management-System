import React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, Search, Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BAUSTDepartment, UserProfile } from '../types/index.ts';
import { isAnonymousProfile } from '../lib/supabase.ts';
import { BAUSTAuthModal } from '../components/BAUSTAuthModal.tsx';
import { BAUSTComplaintStatsChart } from '../components/BAUSTComplaintStatsChart.tsx';

interface LoginPageProps {
  departments: BAUSTDepartment[];
  onAuthSuccess?: (profile: UserProfile) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ departments, onAuthSuccess }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const modeParam = searchParams.get('mode') || searchParams.get('tab');
  const initialMode = modeParam === 'register' ? 'register' : 'login';
  const currentLanguage = i18n.language || 'en';

  const toggleLanguage = () => {
    void i18n.changeLanguage(currentLanguage === 'en' ? 'bn' : 'en');
  };

  return (
    <div className="min-h-[75vh] flex flex-col items-center justify-center py-4 sm:py-8 px-1 sm:px-4">
      <div className="w-full max-w-xl space-y-4 sm:space-y-5">
        <div className="flex justify-end md:hidden">
          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 transition-colors shadow-xs"
          >
            <Globe className="w-3.5 h-3.5 text-emerald-400" />
            <span>{currentLanguage === 'en' ? 'বাংলা' : 'English'}</span>
          </button>
        </div>

        <div className="text-center space-y-1.5">
          <img
            src="/baust-logo.png"
            alt="BAUST Logo"
            className="h-12 w-auto object-contain mx-auto mb-1"
          />
          <div className="inline-flex items-center gap-1.5 text-emerald-800 text-[11px] font-semibold uppercase tracking-wider">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{t('auth.session_required')}</span>
          </div>
          <h1 className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight">
            {t('auth.system_title')}
          </h1>
          <p className="text-xs text-slate-500">
            {t('auth.system_subtitle')}
          </p>
        </div>

        <BAUSTAuthModal
          isOpen={true}
          isStandalonePage={true}
          initialMode={initialMode}
          departments={departments}
          onAuthSuccess={(profile) => {
            onAuthSuccess?.(profile);
            navigate(isAnonymousProfile(profile) ? '/student' : '/', { replace: true });
          }}
        />

        <div className="text-center">
          <Link
            to="/track"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{t('auth.track_link')}</span>
          </Link>
        </div>
      </div>

      <div className="w-full max-w-4xl mt-8 sm:mt-10">
        <BAUSTComplaintStatsChart />
      </div>
    </div>
  );
};
