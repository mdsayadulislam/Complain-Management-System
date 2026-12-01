-- ============================================================================
-- MIGRATION: Promote mdsayadulislamsayad2626@gmail.com to Super Admin
-- Safe to run standalone or multiple times (100% idempotent)
-- ============================================================================

UPDATE public.profiles
SET role = 'super_admin',
    department_id = NULL,
    updated_at = NOW()
WHERE LOWER(email) = 'mdsayadulislamsayad2626@gmail.com';

UPDATE auth.users
SET raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('role', 'super_admin')
WHERE LOWER(email) = 'mdsayadulislamsayad2626@gmail.com';

NOTIFY pgrst, 'reload schema';
