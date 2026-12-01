import React, { useState, useEffect, useRef, Suspense } from 'react';
import {
  X,
  Lock,
  Mail,
  Building2,
  AlertCircle,
  GraduationCap,
  ArrowRight,
  CheckCircle2,
  Shield,
  RefreshCw,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  BAUSTDepartment,
  UserProfile,
  UserRole,
  formatDepartmentDisplayName,
} from '../types/index.ts';
import {
  supabase,
  isSupabaseConfigured,
  ensureAuthenticatedProfile,
  resolveDepartmentUuid,
} from '../lib/supabase.ts';
import type { DemoAccount } from '../config/demoAccounts.ts';

const IS_DEV_MODE = import.meta.env.DEV && import.meta.env.MODE === 'development';

const DevDemoLoginPanel = IS_DEV_MODE
  ? React.lazy(() =>
      import('./DemoLoginPanel.tsx').then((m) => ({ default: m.DemoLoginPanel }))
    )
  : null;

interface BAUSTAuthModalProps {
  isOpen: boolean;
  onClose?: () => void;
  departments: BAUSTDepartment[];
  onAuthSuccess?: (profile: UserProfile) => void;
  initialMode?: 'login' | 'register';
  isStandalonePage?: boolean;
}

export const BAUSTAuthModal: React.FC<BAUSTAuthModalProps> = ({
  isOpen,
  onClose,
  departments,
  onAuthSuccess,
  initialMode = 'login',
  isStandalonePage = false,
}) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setEmailNotConfirmedError(false);
  }, [initialMode]);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [autoFilledAccount, setAutoFilledAccount] = useState<string | null>(null);

  // Register form state (Student or Faculty / Department Admin)
  const [role, setRole] = useState<UserRole>('student');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [studentOrEmpId, setStudentOrEmpId] = useState('');
  const [studentIdBlurred, setStudentIdBlurred] = useState(false);
  const studentIdInputRef = useRef<HTMLInputElement>(null);
  const [facultyDeptCode, setFacultyDeptCode] = useState(
    departments.find((d) => d.code === 'CSE')?.code || departments[0]?.code || 'CSE'
  );
  const [facultyCustomId, setFacultyCustomId] = useState('');
  const [phone, setPhone] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [emailNotConfirmedError, setEmailNotConfirmedError] = useState(false);
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState('');
  const [resendingEmail, setResendingEmail] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [anonLoading, setAnonLoading] = useState(false);

  useEffect(() => {
    if (!departmentId || departments.length === 0) return;
    if (!departments.some((d) => d.id === departmentId)) {
      const codeGuess = departmentId.replace(/^dept-/i, '').toUpperCase();
      const matched = departments.find((d) => d.code.toUpperCase() === codeGuess);
      if (matched) {
        setDepartmentId(matched.id);
      }
    }
  }, [departments, departmentId]);

  if (!isOpen && !isStandalonePage) return null;

  const performLogin = async (emailToUse: string, passwordToUse: string) => {
    setError(null);
    setEmailNotConfirmedError(false);
    setInfoMessage(null);

    if (!emailToUse.trim() || !passwordToUse) {
      setError(t('auth.err_missing_creds'));
      return;
    }

    if (!isSupabaseConfigured) {
      setError(t('auth.err_not_configured'));
      return;
    }

    setLoading(true);
    try {
      const normalizedEmail = emailToUse.trim().toLowerCase();
      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password: passwordToUse,
      });

      if (signInError) {
        if (signInError.message.toLowerCase().includes('email not confirmed')) {
          setEmailNotConfirmedError(true);
          setPendingConfirmEmail(normalizedEmail);
          throw new Error(t('auth.err_email_not_confirmed'));
        }
        throw new Error(signInError.message);
      }

      if (!signInData.user) {
        throw new Error('Authentication succeeded, but no user session was returned.');
      }

      const { profile, error: profileError } = await ensureAuthenticatedProfile(signInData.user);
      if (!profile) {
        throw new Error(
          profileError || 'Unable to load your BAUST user profile. Please try again.'
        );
      }

      onAuthSuccess?.(profile);
      onClose?.();
    } catch (err: any) {
      setError(err.message || 'Authentication failed. Check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(loginEmail, loginPassword);
  };

  const handleDemoAccountSelect = async (account: DemoAccount) => {
    if (!IS_DEV_MODE) return;
    setAutoFilledAccount(account.id);
    setLoginEmail(account.email);
    setLoginPassword(account.password);
    await performLogin(account.email, account.password);
  };

  const handleAnonymousLogin = async () => {
    setError(null);
    setEmailNotConfirmedError(false);
    setInfoMessage(null);

    if (!isSupabaseConfigured) {
      setError(t('auth.err_not_configured'));
      return;
    }

    setAnonLoading(true);
    try {
      const { data, error: anonError } = await supabase.auth.signInAnonymously({
        options: {
          data: {
            full_name: 'Anonymous Student',
          },
        },
      });

      if (anonError) {
        const lower = anonError.message.toLowerCase();
        if (lower.includes('anonymous sign-ins are disabled')) {
          throw new Error(
            'Anonymous sign-ins are currently disabled. Please sign in with your BAUST email or contact ICT support.'
          );
        }
        throw new Error(anonError.message);
      }

      if (!data.user) {
        throw new Error('Anonymous session succeeded, but no user record was returned.');
      }

      const { profile, error: profileError } = await ensureAuthenticatedProfile(data.user);
      if (!profile) {
        throw new Error(
          profileError || 'Unable to initialize anonymous student profile.'
        );
      }

      onAuthSuccess?.(profile);
      onClose?.();
    } catch (err: any) {
      setError(err.message || 'Anonymous sign-in failed.');
    } finally {
      setAnonLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    const targetEmail = (pendingConfirmEmail || loginEmail).trim().toLowerCase();
    if (!targetEmail) {
      setError(t('auth.err_missing_creds'));
      return;
    }
    setResendingEmail(true);
    setError(null);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: targetEmail,
        options: {
          emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
        },
      });
      if (resendError) {
        throw new Error(resendError.message);
      }
      setEmailNotConfirmedError(false);
      setInfoMessage(
        `Verification email resent to ${targetEmail}. Please check your inbox and spam folder, then click the confirmation link.`
      );
    } catch (err: any) {
      setError(err.message || 'Failed to resend confirmation email.');
    } finally {
      setResendingEmail(false);
    }
  };

  const handleFacultyDeptCodeChange = (code: string) => {
    setFacultyDeptCode(code);
    const matched = departments.find((d) => d.code === code);
    if (matched) {
      setDepartmentId(matched.id);
    }
  };

  const handleDepartmentSelectChange = (deptId: string) => {
    setDepartmentId(deptId);
    const matched = departments.find((d) => d.id === deptId);
    if (matched) {
      setFacultyDeptCode(matched.code);
    }
  };

  const handleSelectRole = (nextRole: UserRole) => {
    setRole(nextRole);
    setError(null);
    if (nextRole !== 'student') {
      const currentMatch = departments.find((d) => d.id === departmentId);
      const targetDept =
        currentMatch ||
        departments.find((d) => d.code === facultyDeptCode) ||
        departments[0];
      if (targetDept) {
        setFacultyDeptCode(targetDept.code);
        setDepartmentId(targetDept.id);
      }
    }
  };

  const trimmedStudentDigits = studentOrEmpId.replace(/\D/g, '');
  const isStudentIdInvalid =
    trimmedStudentDigits.length > 0 &&
    (trimmedStudentDigits.length < 4
      ? studentIdBlurred || !'0802'.startsWith(trimmedStudentDigits)
      : !trimmedStudentDigits.startsWith('0802') ||
        (studentIdBlurred && trimmedStudentDigits.length <= 4));

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setEmailNotConfirmedError(false);
    setInfoMessage(null);

    if (role === 'student') {
      if (!trimmedStudentDigits.startsWith('0802') || trimmedStudentDigits.length <= 4) {
        setStudentIdBlurred(true);
        setError(t('auth.err_student_id_format'));
        studentIdInputRef.current?.focus();
        return;
      }
    }

    const trimmedCustomFacultyId = facultyCustomId.trim().replace(/^-+/, '').replace(/\s+/g, '').toUpperCase();
    const effectiveId =
      role === 'student'
        ? `BAUST-${trimmedStudentDigits}`
        : trimmedCustomFacultyId && facultyDeptCode
        ? `FAC-${facultyDeptCode.toUpperCase()}-${trimmedCustomFacultyId}`
        : '';

    if (!fullName.trim() || !email.trim() || !effectiveId || !registerPassword) {
      setError(
        role === 'student' ? t('auth.err_required_fields') : t('auth.err_faculty_fields')
      );
      return;
    }

    if (registerPassword.length < 6) {
      setError(t('auth.err_password_min'));
      return;
    }

    if (registerPassword !== confirmPassword) {
      setError(t('auth.err_password_mismatch'));
      return;
    }

    if (role === 'student' && !departmentId) {
      setError(t('auth.err_select_dept'));
      return;
    }

    if (role !== 'student' && !departmentId && !facultyDeptCode) {
      setError(t('auth.err_faculty_dept'));
      return;
    }

    if (!isSupabaseConfigured) {
      setError(t('auth.err_not_configured'));
      return;
    }

    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = fullName.trim();
      const cleanId = effectiveId;
      const selectedDept =
        departments.find((d) => d.id === departmentId) ||
        (role !== 'student' ? departments.find((d) => d.code === facultyDeptCode) : undefined);
      const selectedDeptCode =
        selectedDept?.code || (role !== 'student' ? facultyDeptCode : '') || null;

      let resolvedDeptId = await resolveDepartmentUuid(
        departmentId || selectedDeptCode,
        departments
      );

      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: cleanEmail,
        password: registerPassword,
        options: {
          emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
          data: {
            full_name: cleanName,
            student_or_emp_id: cleanId,
            phone: phone.trim(),
            role,
            department_id: resolvedDeptId,
            department_code: selectedDeptCode,
          },
        },
      });

      if (signUpError) {
        throw new Error(signUpError.message);
      }

      if (signUpData.user && signUpData.session) {
        if (!resolvedDeptId && (departmentId || selectedDeptCode)) {
          resolvedDeptId = await resolveDepartmentUuid(
            departmentId || selectedDeptCode,
            departments
          );
        }

        let { error: upsertError } = await supabase.from('profiles').upsert(
          {
            id: signUpData.user.id,
            full_name: cleanName,
            email: cleanEmail,
            student_or_emp_id: cleanId,
            phone: phone.trim() || null,
            role,
            department_id: resolvedDeptId,
            avatar_url: '',
          },
          { onConflict: 'id' }
        );

        if (
          upsertError &&
          (upsertError.code === '23505' ||
            upsertError.message.toLowerCase().includes('student_or_emp_id'))
        ) {
          const uniqueSuffix = signUpData.user.id.replace(/-/g, '').slice(0, 6).toUpperCase();
          const collisionSafeId = `${cleanId.slice(0, 42)}-${uniqueSuffix}`;
          const retryRes = await supabase.from('profiles').upsert(
            {
              id: signUpData.user.id,
              full_name: cleanName,
              email: cleanEmail,
              student_or_emp_id: collisionSafeId,
              phone: phone.trim() || null,
              role,
              department_id: resolvedDeptId,
              avatar_url: '',
            },
            { onConflict: 'id' }
          );
          upsertError = retryRes.error;
        }

        if (upsertError) {
          throw new Error(`Account created, but profile save failed: ${upsertError.message}`);
        }

        const { profile, error: profileError } = await ensureAuthenticatedProfile(signUpData.user);
        if (!profile) {
          throw new Error(profileError || 'Account created, but profile could not be loaded.');
        }

        onAuthSuccess?.(profile);
        onClose?.();
      } else {
        setPendingConfirmEmail(cleanEmail);
        setInfoMessage(
          `Account created for ${cleanEmail}! Please check your inbox to confirm your email before signing in.`
        );
        setLoginEmail(cleanEmail);
        setMode('login');
      }
    } catch (err: any) {
      setError(err.message || 'Registration error.');
    } finally {
      setLoading(false);
    }
  };

  const cardContent = (
    <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full border border-slate-200 overflow-hidden flex flex-col text-slate-800">
      {/* Header */}
      <div className="bg-slate-900 text-white p-4 sm:p-6 relative">
        {!isStandalonePage && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        <div className="hidden md:flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center font-bold text-white text-sm shadow-md border border-emerald-400/40 shrink-0">
            BAUST
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-white leading-tight truncate">
              {t('auth.portal_title')}
            </h2>
            <p className="text-xs text-emerald-400 truncate">
              {t('auth.university_name')}
            </p>
          </div>
        </div>

        <div className="md:hidden pr-8">
          <h2 className="text-base font-bold tracking-tight text-white leading-tight">
            {t('auth.portal_title_mobile')}
          </h2>
        </div>

        {/* Tab Switcher */}
        <div className="flex bg-slate-800 p-1 rounded-xl mt-3 md:mt-5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setEmailNotConfirmedError(false);
            }}
            className={`flex-1 py-2 rounded-lg transition-all ${
              mode === 'login'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('auth.tab_sign_in')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
              setEmailNotConfirmedError(false);
            }}
            className={`flex-1 py-2 rounded-lg transition-all ${
              mode === 'register'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('auth.tab_create_account')}
          </button>
        </div>
      </div>

      {/* Body */}
      <div className={`p-4 sm:p-6 ${isStandalonePage ? 'overflow-visible' : 'overflow-y-auto max-h-[75vh]'}`}>
        {!isSupabaseConfigured && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
            <strong>{t('auth.config_required')}</strong> {t('auth.config_required_desc')}
          </div>
        )}

        {infoMessage && (
          <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2 text-xs text-emerald-800">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
            {pendingConfirmEmail && (
              <div className="pl-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleResendConfirmation()}
                  disabled={resendingEmail}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-700 hover:bg-emerald-600 text-white font-semibold rounded-lg text-[11px] transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${resendingEmail ? 'animate-spin' : ''}`} />
                  <span>{resendingEmail ? t('auth.resending') : t('auth.resend_email')}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-xs text-rose-800">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {emailNotConfirmedError && (
              <div className="pl-6">
                <button
                  type="button"
                  onClick={() => void handleResendConfirmation()}
                  disabled={resendingEmail}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white font-semibold rounded-lg text-[11px] transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resendingEmail ? 'animate-spin' : ''}`} />
                  <span>{resendingEmail ? t('auth.resending') : t('auth.resend_email')}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {mode === 'login' ? (
          <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                {t('auth.email_label')}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => {
                    setLoginEmail(e.target.value);
                    setAutoFilledAccount(null);
                  }}
                  placeholder={t('auth.email_placeholder')}
                  autoComplete="email"
                  className={`w-full pl-9 pr-3 py-2 text-xs border rounded-lg outline-none transition-all ${
                    autoFilledAccount
                      ? 'border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/20 text-slate-900 font-medium'
                      : 'border-slate-300 text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500'
                  }`}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                {t('auth.password_label')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => {
                    setLoginPassword(e.target.value);
                    setAutoFilledAccount(null);
                  }}
                  placeholder={t('auth.password_placeholder')}
                  autoComplete="current-password"
                  className={`w-full pl-9 pr-3 py-2 text-xs border rounded-lg outline-none transition-all ${
                    autoFilledAccount
                      ? 'border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/20 text-slate-900 font-medium'
                      : 'border-slate-300 text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500'
                  }`}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || anonLoading}
              className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <span>{loading ? t('auth.signing_in') : t('auth.sign_in_btn')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center" aria-hidden="true">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-white px-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {t('auth.or_anonymous')}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => void handleAnonymousLogin()}
                disabled={loading || anonLoading}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl border border-slate-800 shadow-xs transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Shield className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  {anonLoading ? t('auth.anon_loading') : t('auth.anon_btn')}
                </span>
              </button>
              <p className="text-[11px] text-slate-500 text-center leading-relaxed">
                {t('auth.anon_desc')}
              </p>
            </div>

            {/* Demo Accounts Panel is strictly restricted to development mode */}
            {IS_DEV_MODE && DevDemoLoginPanel && (
              <Suspense fallback={null}>
                <DevDemoLoginPanel
                  onSelectAccount={(account) => void handleDemoAccountSelect(account)}
                  loading={loading}
                  selectedAccountEmail={loginEmail}
                />
              </Suspense>
            )}
          </form>
        ) : (
          <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-4">
            {/* Role Selection */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                {t('auth.role_label')}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleSelectRole('student')}
                  className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                    role === 'student'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <GraduationCap className="w-4 h-4 text-emerald-700 shrink-0" />
                  <div>
                    <span className="block font-bold">{t('auth.role_student')}</span>
                    <span className="text-[10px] text-slate-500 font-normal">
                      {t('auth.role_student_desc')}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectRole('office_head')}
                  className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                    role !== 'student'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <Building2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <div>
                    <span className="block font-bold">{t('auth.role_faculty')}</span>
                    <span className="text-[10px] text-slate-500 font-normal">
                      {t('auth.role_faculty_desc')}
                    </span>
                  </div>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                {t('auth.full_name_label')}
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t('auth.full_name_placeholder')}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
              />
            </div>

            {role === 'student' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    {t('auth.student_id_label')}
                  </label>
                  <div className="flex items-stretch gap-1.5 font-mono text-xs">
                    <span className="px-2.5 sm:px-3 py-2 bg-slate-100 border border-slate-300 rounded-lg font-bold text-slate-700 flex items-center select-none shrink-0">
                      BAUST
                    </span>
                    <span className="flex items-center text-slate-400 font-bold select-none">-</span>
                    <input
                      ref={studentIdInputRef}
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={16}
                      value={studentOrEmpId}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/\D/g, '');
                        setStudentOrEmpId(digitsOnly);
                        if (
                          digitsOnly.length === 0 ||
                          '0802'.startsWith(digitsOnly) ||
                          digitsOnly.startsWith('0802')
                        ) {
                          setStudentIdBlurred(false);
                        }
                      }}
                      onBlur={() => {
                        if (studentOrEmpId.length > 0) {
                          setStudentIdBlurred(true);
                        }
                      }}
                      placeholder="0802420405101103"
                      aria-label="Student ID"
                      aria-invalid={isStudentIdInvalid}
                      className={`flex-1 min-w-0 px-3 py-2 text-xs border rounded-lg outline-none font-mono transition-colors ${
                        isStudentIdInvalid
                          ? 'border-rose-500 text-rose-600 bg-rose-50/40 focus:ring-2 focus:ring-rose-500 focus:border-rose-500'
                          : 'border-slate-300 text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    {t('auth.contact_label')}
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={t('auth.contact_placeholder')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none font-mono"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    {t('auth.faculty_id_label')}
                  </label>
                  <div className="flex items-stretch gap-1.5 font-mono text-xs">
                    <span className="px-2.5 sm:px-3 py-2 bg-slate-100 border border-slate-300 rounded-lg font-bold text-slate-700 flex items-center select-none shrink-0">
                      FAC
                    </span>
                    <span className="flex items-center text-slate-400 font-bold select-none">-</span>
                    <select
                      value={facultyDeptCode}
                      onChange={(e) => handleFacultyDeptCodeChange(e.target.value)}
                      required
                      aria-label="Faculty department code"
                      className="px-2 sm:px-2.5 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 font-bold focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none shrink-0 max-w-[140px] sm:max-w-[180px]"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.code}>
                          {d.code}
                        </option>
                      ))}
                    </select>
                    <span className="flex items-center text-slate-400 font-bold select-none">-</span>
                    <input
                      type="text"
                      required
                      value={facultyCustomId}
                      onChange={(e) => setFacultyCustomId(e.target.value)}
                      placeholder="001"
                      aria-label="Faculty number"
                      className="flex-1 min-w-[70px] px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none uppercase font-mono"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 font-mono">
                    {t('auth.faculty_id_full')}{' '}
                    <strong className="text-emerald-700">
                      FAC-{facultyDeptCode || 'DEPT'}-
                      {facultyCustomId.trim().replace(/^-+/, '').replace(/\s+/g, '').toUpperCase() || '001'}
                    </strong>
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    {t('auth.contact_label')}
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={t('auth.contact_placeholder')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none font-mono"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                {t('auth.email_label')}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('auth.email_placeholder')}
                autoComplete="email"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                {role === 'student'
                  ? t('auth.department_label')
                  : t('auth.faculty_department_label')}
              </label>
              <select
                value={departmentId}
                onChange={(e) => handleDepartmentSelectChange(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none bg-white"
              >
                <option value="">{t('auth.select_department')}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {formatDepartmentDisplayName(d)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  {t('auth.register_password_label')}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={registerPassword}
                  onChange={(e) => setRegisterPassword(e.target.value)}
                  placeholder={t('auth.register_password_placeholder')}
                  autoComplete="new-password"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  {t('auth.confirm_password_label')}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={t('auth.confirm_password_placeholder')}
                  autoComplete="new-password"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <span>{loading ? t('auth.registering') : t('auth.register_btn')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );

  if (isStandalonePage) {
    return cardContent;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
      <div className="my-6 w-full max-w-xl">{cardContent}</div>
    </div>
  );
};
