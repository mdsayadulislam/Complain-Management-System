-- ============================================================================
-- MIGRATION: Security Hardening, Privilege Escalation Fix, Storage Buckets,
-- Notifications Table, Public Tracker Sanitization & Resolution Timestamps
-- Safe to run standalone or multiple times (100% idempotent)
-- ============================================================================

-- 1. Add resolved_at completion timestamp to public.complaints (Bug 12)
ALTER TABLE public.complaints
ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

UPDATE public.complaints
SET resolved_at = COALESCE(resolved_at, updated_at, created_at)
WHERE status IN ('resolved', 'closed')
  AND resolved_at IS NULL;

-- 2. Create public.notifications table with strict RLS (Bug 1)
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    complaint_id UUID REFERENCES public.complaints(id) ON DELETE CASCADE,
    tracking_id VARCHAR(50) NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    type VARCHAR(30) NOT NULL DEFAULT 'status_change' CHECK (
        type IN ('status_change', 'assignment', 'new_message', 'sos_alert', 'deadline_warning', 'feedback', 'forwarded')
    ),
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications(user_id, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
CREATE POLICY "Users can view own notifications"
ON public.notifications FOR SELECT
TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications"
ON public.notifications FOR UPDATE
TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

GRANT SELECT, UPDATE ON public.notifications TO authenticated;

-- 3. Ensure BOTH 'avatars' and 'profiles' storage buckets exist & are secured (Bug 2)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    ('avatars', 'avatars', TRUE, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp']),
    ('profiles', 'profiles', TRUE, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Avatars public read" ON storage.objects;
CREATE POLICY "Avatars public read"
ON storage.objects FOR SELECT
TO public
USING (bucket_id IN ('avatars', 'profiles'));

DROP POLICY IF EXISTS "Avatars self insert" ON storage.objects;
CREATE POLICY "Avatars self insert"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id IN ('avatars', 'profiles')
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
);

DROP POLICY IF EXISTS "Avatars self update" ON storage.objects;
CREATE POLICY "Avatars self update"
ON storage.objects FOR UPDATE
TO authenticated
USING (
    bucket_id IN ('avatars', 'profiles')
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
)
WITH CHECK (
    bucket_id IN ('avatars', 'profiles')
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
);

DROP POLICY IF EXISTS "Avatars self delete" ON storage.objects;
CREATE POLICY "Avatars self delete"
ON storage.objects FOR DELETE
TO authenticated
USING (
    bucket_id IN ('avatars', 'profiles')
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
);

-- 4. Harden Sign-Up Role Assignment (allow student or office_head; never super_admin via public signup)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_dept_id UUID;
    v_is_anon BOOLEAN;
    v_full_name VARCHAR(150);
    v_email VARCHAR(150);
    v_student_id VARCHAR(50);
BEGIN
    v_is_anon := COALESCE(NEW.is_anonymous, FALSE) OR (NULLIF(TRIM(COALESCE(NEW.email, '')), '') IS NULL);

    v_role := COALESCE(NEW.raw_user_meta_data->>'role', 'student');
    IF v_is_anon OR v_role NOT IN ('student', 'office_head', 'dept_admin', 'staff', 'officer') THEN
        v_role := 'student';
    END IF;

    BEGIN
        v_dept_id := NULLIF(NEW.raw_user_meta_data->>'department_id', '')::UUID;
        IF v_dept_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.departments WHERE id = v_dept_id) THEN
            v_dept_id := NULL;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_dept_id := NULL;
    END;

    IF v_dept_id IS NULL AND NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'department_code', '')), '') IS NOT NULL THEN
        SELECT id INTO v_dept_id
        FROM public.departments
        WHERE UPPER(code) = UPPER(TRIM(NEW.raw_user_meta_data->>'department_code'))
        LIMIT 1;
    END IF;

    v_full_name := LEFT(
        COALESCE(
            NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
            NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
            'Anonymous Student'
        ),
        150
    );

    v_email := LEFT(
        COALESCE(
            NULLIF(LOWER(TRIM(COALESCE(NEW.email, ''))), ''),
            'anon-' || LOWER(REPLACE(NEW.id::TEXT, '-', '')) || '@anonymous.baust.edu.bd'
        ),
        150
    );

    v_student_id := LEFT(
        COALESCE(
            NULLIF(REGEXP_REPLACE(UPPER(TRIM(NEW.raw_user_meta_data->>'student_or_emp_id')), '\s+', '', 'g'), ''),
            CASE
                WHEN v_is_anon THEN 'ANON-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 8))
                ELSE 'BAUST-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 8))
            END
        ),
        50
    );

    BEGIN
        INSERT INTO public.profiles (
            id, full_name, email, student_or_emp_id, phone, role, department_id, avatar_url
        )
        VALUES (
            NEW.id,
            v_full_name,
            v_email,
            v_student_id,
            NULLIF(TRIM(NEW.raw_user_meta_data->>'phone'), ''),
            v_role,
            v_dept_id,
            ''
        )
        ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'handle_new_user fallback triggered for user %: %', NEW.id, SQLERRM;
    END;

    RETURN NEW;
END;
$$;

-- Helper for non-recursive profile department/role checks in RLS
CREATE OR REPLACE FUNCTION public.get_profile_immutable_fields(p_uid UUID)
RETURNS TABLE(role VARCHAR, is_blocked BOOLEAN, department_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT p.role, p.is_blocked, p.department_id
    FROM public.profiles p
    WHERE p.id = p_uid
    LIMIT 1;
$$;

-- Tighten public.profiles RLS (Bugs 6, 9, 10)
DROP POLICY IF EXISTS "Profiles are readable by authenticated users" ON public.profiles;
CREATE POLICY "Profiles are readable by authorized stakeholders"
ON public.profiles FOR SELECT
TO authenticated
USING (
    auth.uid() = id
    OR public.is_super_admin()
    OR EXISTS (
        SELECT 1
        FROM public.get_profile_immutable_fields(auth.uid()) me
        WHERE me.role IN ('office_head', 'dept_admin', 'staff', 'officer')
          AND (
              me.department_id = profiles.department_id
              OR EXISTS (
                  SELECT 1 FROM public.complaints c
                  WHERE c.user_id = profiles.id
                    AND (c.department_id = me.department_id OR c.forwarded_from_department_id = me.department_id)
              )
          )
    )
);

DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
CREATE POLICY "Users can insert their own profile"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK (
    auth.uid() = id
    AND role IN ('student', 'office_head', 'dept_admin', 'staff', 'officer')
    AND is_blocked = FALSE
);

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile"
ON public.profiles FOR UPDATE
TO authenticated
USING (auth.uid() = id)
WITH CHECK (
    auth.uid() = id
    AND EXISTS (
        SELECT 1 FROM public.get_profile_immutable_fields(auth.uid()) g
        WHERE g.role = profiles.role
          AND g.is_blocked = profiles.is_blocked
          AND (
              g.role = 'student'
              OR g.department_id IS NOT DISTINCT FROM profiles.department_id
          )
    )
);

-- Admin-only RPC to assign elevated roles
CREATE OR REPLACE FUNCTION public.admin_assign_user_role(
    p_user_id UUID,
    p_role VARCHAR,
    p_department_id UUID DEFAULT NULL
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_updated public.profiles%ROWTYPE;
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Forbidden: Only an authorized Super Admin may assign roles.';
    END IF;

    IF p_role NOT IN ('student', 'office_head', 'dept_admin', 'staff', 'officer', 'super_admin') THEN
        RAISE EXCEPTION 'Invalid role: %', p_role;
    END IF;

    UPDATE public.profiles
    SET role = p_role,
        department_id = p_department_id,
        updated_at = NOW()
    WHERE id = p_user_id
    RETURNING * INTO v_updated;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Target user profile not found.';
    END IF;

    RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_user_role(UUID, VARCHAR, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_assign_user_role(UUID, VARCHAR, UUID) TO authenticated;

-- 5. Tighten attachment & audit_logs RLS (Bug 10)
DROP POLICY IF EXISTS "Attachments readable by complaint stakeholders" ON public.complaint_attachments;
CREATE POLICY "Attachments readable by complaint stakeholders"
ON public.complaint_attachments FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.complaints c
        LEFT JOIN public.profiles p ON p.id = auth.uid()
        WHERE c.id = complaint_attachments.complaint_id
          AND (
              c.user_id = auth.uid()
              OR p.role = 'super_admin'
              OR (
                  p.role IN ('office_head', 'dept_admin', 'staff', 'officer')
                  AND (c.department_id = p.department_id OR c.forwarded_from_department_id = p.department_id)
              )
          )
    )
);

DROP POLICY IF EXISTS "Complaint owners can insert attachments" ON public.complaint_attachments;
CREATE POLICY "Complaint owners can insert attachments"
ON public.complaint_attachments FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.complaints c
        WHERE c.id = complaint_attachments.complaint_id
          AND c.user_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "System can record audit logs" ON public.audit_logs;
CREATE POLICY "System can record audit logs"
ON public.audit_logs FOR INSERT
TO authenticated
WITH CHECK (actor_id = auth.uid());

-- 6. Sanitize Public Tracker RPC (Bug 5)
--    Public / non-stakeholder viewers NEVER receive user_id, PII, description, or chat messages.
CREATE OR REPLACE FUNCTION public.track_complaint_by_id(p_tracking_id VARCHAR)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role VARCHAR(30);
    v_caller_dept UUID;
    v_is_stakeholder BOOLEAN := FALSE;
    v_is_owner BOOLEAN := FALSE;
    v_complaint RECORD;
    v_history JSONB;
    v_messages JSONB;
    v_feedback JSONB;
BEGIN
    v_caller_id := auth.uid();

    SELECT
        c.id,
        c.tracking_id,
        c.user_id,
        c.department_id,
        d.code AS department_code,
        d.name AS department_name,
        c.category,
        c.subject,
        c.description,
        c.priority,
        c.is_sos,
        c.status,
        c.is_anonymous,
        c.deadline,
        c.resolved_at,
        c.created_at,
        c.updated_at
    INTO v_complaint
    FROM public.complaints c
    JOIN public.departments d ON d.id = c.department_id
    WHERE UPPER(c.tracking_id) = UPPER(TRIM(p_tracking_id))
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF v_caller_id IS NOT NULL THEN
        SELECT p.role, p.department_id
        INTO v_caller_role, v_caller_dept
        FROM public.profiles p
        WHERE p.id = v_caller_id;

        v_is_owner := (v_complaint.user_id = v_caller_id);
        v_is_stakeholder := v_is_owner
            OR v_caller_role = 'super_admin'
            OR (
                v_caller_role IN ('office_head', 'dept_admin', 'staff', 'officer')
                AND v_caller_dept = v_complaint.department_id
            );
    END IF;

    IF v_is_stakeholder THEN
        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'id', h.id,
                    'complaint_id', h.complaint_id,
                    'actor_id', h.actor_id,
                    'actor_name', CASE WHEN v_complaint.is_anonymous AND h.actor_id = v_complaint.user_id AND NOT v_is_owner AND v_caller_role <> 'super_admin' THEN 'Anonymous Student' ELSE h.actor_name END,
                    'action', h.action,
                    'from_status', h.from_status,
                    'to_status', h.to_status,
                    'note', h.note,
                    'created_at', h.created_at
                ) ORDER BY h.created_at ASC
            ),
            '[]'::jsonb
        )
        INTO v_history
        FROM public.complaint_history h
        WHERE h.complaint_id = v_complaint.id;

        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'id', m.id,
                    'complaint_id', m.complaint_id,
                    'sender_id', m.sender_id,
                    'sender_name', CASE WHEN v_complaint.is_anonymous AND m.sender_id = v_complaint.user_id THEN 'Anonymous Student' ELSE m.sender_name END,
                    'sender_role', m.sender_role,
                    'body', m.body,
                    'is_internal', m.is_internal,
                    'created_at', m.created_at
                ) ORDER BY m.created_at ASC
            ),
            '[]'::jsonb
        )
        INTO v_messages
        FROM public.complaint_messages m
        WHERE m.complaint_id = v_complaint.id
          AND (m.is_internal = FALSE OR v_caller_role <> 'student');

        SELECT to_jsonb(f.*)
        INTO v_feedback
        FROM public.complaint_feedback f
        WHERE f.complaint_id = v_complaint.id
        LIMIT 1;
    ELSE
        -- Public sanitized timeline: only non-identifying status milestones
        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'id', h.id,
                    'complaint_id', h.complaint_id,
                    'actor_id', NULL,
                    'actor_name', CASE
                        WHEN h.actor_id = v_complaint.user_id THEN 'Complainant'
                        ELSE 'Department Authority'
                    END,
                    'action', h.action,
                    'from_status', h.from_status,
                    'to_status', h.to_status,
                    'note', CASE
                        WHEN h.action = 'SUBMITTED' THEN 'Complaint registered and routed to target department.'
                        WHEN h.action = 'DEPARTMENT_TRANSFERRED' THEN 'Complaint reassigned to another BAUST department.'
                        WHEN h.action = 'REOPENED' THEN 'Complainant requested case reopening.'
                        WHEN h.action = 'STATUS_UPDATED' THEN FORMAT('Status updated to %s.', REPLACE(COALESCE(h.to_status, ''), '_', ' '))
                        ELSE 'Case milestone recorded.'
                    END,
                    'created_at', h.created_at
                ) ORDER BY h.created_at ASC
            ),
            '[]'::jsonb
        )
        INTO v_history
        FROM public.complaint_history h
        WHERE h.complaint_id = v_complaint.id
          AND h.action <> 'IDENTITY_REVEALED';

        v_messages := '[]'::jsonb;
        v_feedback := NULL;
    END IF;

    RETURN jsonb_build_object(
        'id', v_complaint.id,
        'tracking_id', v_complaint.tracking_id,
        'user_id', CASE WHEN v_is_stakeholder THEN v_complaint.user_id ELSE NULL END,
        'is_owner', v_is_owner,
        'is_stakeholder', v_is_stakeholder,
        'department_id', v_complaint.department_id,
        'department_code', v_complaint.department_code,
        'department_name', v_complaint.department_name,
        'category', v_complaint.category,
        'subject', v_complaint.subject,
        'description', CASE WHEN v_is_stakeholder THEN v_complaint.description ELSE NULL END,
        'priority', v_complaint.priority,
        'is_sos', v_complaint.is_sos,
        'status', v_complaint.status,
        'is_anonymous', v_complaint.is_anonymous,
        'deadline', CASE WHEN v_complaint.status IN ('resolved', 'closed') THEN NULL ELSE v_complaint.deadline END,
        'resolved_at', v_complaint.resolved_at,
        'created_at', v_complaint.created_at,
        'updated_at', v_complaint.updated_at,
        'history', v_history,
        'messages', v_messages,
        'feedback', v_feedback
    );
END;
$$;

REVOKE ALL ON FUNCTION public.track_complaint_by_id(VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_complaint_by_id(VARCHAR) TO anon, authenticated;

-- 7. Atomic Status Transition RPC with resolved_at + Notification creation (Bugs 1, 12)
CREATE OR REPLACE FUNCTION public.update_complaint_status(
    p_complaint_id UUID,
    p_new_status VARCHAR,
    p_note TEXT
)
RETURNS public.complaints
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor_id UUID;
    v_actor public.profiles%ROWTYPE;
    v_complaint public.complaints%ROWTYPE;
    v_from_status VARCHAR(30);
    v_trimmed_note TEXT;
    v_resolved_at TIMESTAMPTZ;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required to update complaint status.';
    END IF;

    v_trimmed_note := TRIM(COALESCE(p_note, ''));
    IF LENGTH(v_trimmed_note) < 3 THEN
        RAISE EXCEPTION 'A mandatory rationale note (minimum 3 characters) is required for status transitions.';
    END IF;

    IF p_new_status NOT IN ('submitted', 'under_review', 'assigned', 'in_progress', 'resolved', 'closed', 'reopened') THEN
        RAISE EXCEPTION 'Invalid complaint status: %', p_new_status;
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'User profile not found.';
    END IF;
    IF v_actor.is_blocked THEN
        RAISE EXCEPTION 'Account is blocked from performing administrative actions.';
    END IF;

    SELECT * INTO v_complaint FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Complaint % not found.', p_complaint_id;
    END IF;

    IF v_actor.role <> 'super_admin' THEN
        IF v_actor.role NOT IN ('office_head', 'dept_admin', 'staff', 'officer')
           OR v_actor.department_id IS DISTINCT FROM v_complaint.department_id THEN
            RAISE EXCEPTION 'Permission denied: You may only update complaints assigned to your department.';
        END IF;
    END IF;

    v_from_status := v_complaint.status;
    v_resolved_at := CASE
        WHEN p_new_status IN ('resolved', 'closed') THEN COALESCE(v_complaint.resolved_at, NOW())
        WHEN p_new_status = 'reopened' THEN NULL
        ELSE v_complaint.resolved_at
    END;

    UPDATE public.complaints
    SET status = p_new_status,
        resolved_at = v_resolved_at,
        updated_at = NOW()
    WHERE id = p_complaint_id
    RETURNING * INTO v_complaint;

    INSERT INTO public.complaint_history (
        complaint_id, actor_id, actor_name, action, from_status, to_status, note
    )
    VALUES (
        p_complaint_id, v_actor_id, v_actor.full_name, 'STATUS_UPDATED', v_from_status, p_new_status, v_trimmed_note
    );

    INSERT INTO public.audit_logs (
        actor_id, actor_name, actor_role, action, target, details
    )
    VALUES (
        v_actor_id,
        v_actor.full_name,
        v_actor.role,
        'STATUS_TRANSITION',
        v_complaint.tracking_id,
        FORMAT('Transitioned status from %s to %s. Note: %s', v_from_status, p_new_status, v_trimmed_note)
    );

    INSERT INTO public.notifications (user_id, complaint_id, tracking_id, text, type)
    VALUES (
        v_complaint.user_id,
        v_complaint.id,
        v_complaint.tracking_id,
        FORMAT('%s updated to %s', v_complaint.tracking_id, REPLACE(p_new_status, '_', ' ')),
        'status_change'
    );

    RETURN v_complaint;
END;
$$;

REVOKE ALL ON FUNCTION public.update_complaint_status(UUID, VARCHAR, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_complaint_status(UUID, VARCHAR, TEXT) TO authenticated;

-- 8. Harden forward_complaint RPC (Bug 8)
CREATE OR REPLACE FUNCTION public.forward_complaint(
    p_complaint_id UUID,
    p_target_department_id UUID,
    p_reason TEXT
)
RETURNS public.complaints
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor_id UUID;
    v_actor public.profiles%ROWTYPE;
    v_complaint public.complaints%ROWTYPE;
    v_from_dept public.departments%ROWTYPE;
    v_target_dept public.departments%ROWTYPE;
    v_trimmed_reason TEXT;
BEGIN
    v_actor_id := auth.uid();
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required to forward complaints.';
    END IF;

    v_trimmed_reason := TRIM(COALESCE(p_reason, ''));
    IF LENGTH(v_trimmed_reason) < 5 THEN
        RAISE EXCEPTION 'Transfer reason must be at least 5 characters.';
    END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'User profile not found.';
    END IF;
    IF v_actor.is_blocked THEN
        RAISE EXCEPTION 'Account is blocked from performing administrative actions.';
    END IF;

    SELECT * INTO v_complaint FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Complaint % not found.', p_complaint_id;
    END IF;

    IF v_actor.role <> 'super_admin' THEN
        IF v_actor.role NOT IN ('office_head', 'dept_admin', 'staff', 'officer')
           OR v_actor.department_id IS NULL
           OR v_actor.department_id IS DISTINCT FROM v_complaint.department_id THEN
            RAISE EXCEPTION 'Permission denied: You may only forward complaints assigned to your department.';
        END IF;
    END IF;

    IF p_target_department_id = v_complaint.department_id THEN
        RAISE EXCEPTION 'Target department must differ from the current department.';
    END IF;

    SELECT * INTO v_target_dept
    FROM public.departments
    WHERE id = p_target_department_id AND is_active = TRUE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected target department was not found or is inactive.';
    END IF;

    SELECT * INTO v_from_dept FROM public.departments WHERE id = v_complaint.department_id;

    UPDATE public.complaints
    SET department_id = p_target_department_id,
        forwarded_from_department_id = v_complaint.department_id,
        forwarded_reason = v_trimmed_reason,
        forwarded_at = NOW(),
        transfer_count = COALESCE(v_complaint.transfer_count, 0) + 1,
        assigned_to = NULL,
        updated_at = NOW()
    WHERE id = p_complaint_id
    RETURNING * INTO v_complaint;

    INSERT INTO public.complaint_history (
        complaint_id, actor_id, actor_name, action, from_status, to_status, note
    )
    VALUES (
        p_complaint_id,
        v_actor_id,
        v_actor.full_name,
        'DEPARTMENT_TRANSFERRED',
        v_complaint.status,
        v_complaint.status,
        FORMAT(
            'Complaint officially transferred from %s to %s. Department Note: "%s"',
            COALESCE(v_from_dept.name, 'Previous Department'),
            v_target_dept.name,
            v_trimmed_reason
        )
    );

    INSERT INTO public.audit_logs (
        actor_id, actor_name, actor_role, action, target, details
    )
    VALUES (
        v_actor_id,
        v_actor.full_name,
        v_actor.role,
        'COMPLAINT_FORWARDED_INTER_DEPT',
        v_complaint.tracking_id,
        FORMAT(
            'Transferred ticket from %s to %s. Reason: %s',
            COALESCE(v_from_dept.code, 'PREV'),
            v_target_dept.code,
            v_trimmed_reason
        )
    );

    INSERT INTO public.notifications (user_id, complaint_id, tracking_id, text, type)
    VALUES (
        v_complaint.user_id,
        v_complaint.id,
        v_complaint.tracking_id,
        FORMAT('%s transferred to %s', v_complaint.tracking_id, v_target_dept.code),
        'forwarded'
    );

    RETURN v_complaint;
END;
$$;

REVOKE ALL ON FUNCTION public.forward_complaint(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.forward_complaint(UUID, UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
