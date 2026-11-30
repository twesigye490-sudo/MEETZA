-- ============================================================================
-- MEETZA DATING & SOCIAL CONNECTION PLATFORM
-- FILE: database/schema.sql
-- DESCRIPTION: Complete PostgreSQL database schema, indexes, functions & triggers
-- TARGET: Supabase (PostgreSQL 15+)
-- ============================================================================

-- Enable cryptographic UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. CORE PROFILES & PRIVATE LOCATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2 AND char_length(full_name) <= 80),
    gender TEXT NOT NULL CHECK (gender IN ('Male', 'Female', 'Non-binary', 'Other')),
    date_of_birth DATE NOT NULL,
    bio TEXT DEFAULT '' CHECK (char_length(bio) <= 600),
    dating_intentions TEXT NOT NULL DEFAULT 'Still figuring things out' CHECK (
        dating_intentions IN (
            'Serious relationship',
            'Marriage',
            'Dating',
            'Friendship',
            'Casual dating',
            'Still figuring things out'
        )
    ),
    gender_preferences TEXT[] NOT NULL DEFAULT ARRAY['Male', 'Female'],
    location_city TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT 'Uganda',
    continent TEXT NOT NULL DEFAULT 'Africa',
    primary_photo_url TEXT DEFAULT '',
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (
        verification_status IN ('unverified', 'pending', 'verified', 'rejected')
    ),
    verification_photo_path TEXT DEFAULT '',
    is_online BOOLEAN NOT NULL DEFAULT FALSE,
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
    is_banned BOOLEAN NOT NULL DEFAULT FALSE,
    ban_reason TEXT DEFAULT '',
    referral_code TEXT UNIQUE NOT NULL,
    referred_by_code TEXT DEFAULT NULL,
    boost_expires_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Strict 18+ age enforcement at database level
    CONSTRAINT enforce_minimum_age_18 CHECK (
        date_of_birth <= (CURRENT_DATE - INTERVAL '18 years')
    )
);

-- Private table for GPS coordinates so exact location is NEVER exposed publicly
CREATE TABLE IF NOT EXISTS public.user_locations (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 2. USER PHOTOS (UP TO 6 GALLERY PHOTOS)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_photos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    photo_url TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0 AND sort_order <= 5),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. INTERESTS & USER INTERESTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.interests (
    id SERIAL PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    icon TEXT NOT NULL DEFAULT '✨',
    category TEXT NOT NULL DEFAULT 'General'
);

CREATE TABLE IF NOT EXISTS public.user_interests (
    user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    interest_id INTEGER NOT NULL REFERENCES public.interests(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, interest_id)
);

-- Seed the 14 required Meetza interests
INSERT INTO public.interests (name, icon, category) VALUES
    ('Education', '🎓', 'Growth'),
    ('Business', '💼', 'Career'),
    ('Music', '🎵', 'Arts'),
    ('Sports', '⚽', 'Active'),
    ('Religion and values', '🙏', 'Values'),
    ('Travel', '✈️', 'Lifestyle'),
    ('Fitness', '💪', 'Active'),
    ('Technology', '💻', 'Modern'),
    ('Movies', '🎬', 'Arts'),
    ('Fashion', '👗', 'Lifestyle'),
    ('Food', '🍲', 'Lifestyle'),
    ('Photography', '📸', 'Arts'),
    ('Gaming', '🎮', 'Modern'),
    ('Adventure', '🌍', 'Lifestyle')
ON CONFLICT (name) DO NOTHING;

-- ============================================================================
-- 4. LIKES, MATCHES & PROFILE VIEWS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.likes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    liker_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    liked_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT no_self_like CHECK (liker_id <> liked_id),
    CONSTRAINT unique_like UNIQUE (liker_id, liked_id)
);

CREATE TABLE IF NOT EXISTS public.matches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user1_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    user2_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ordered_match_users CHECK (user1_id < user2_id),
    CONSTRAINT unique_match UNIQUE (user1_id, user2_id)
);

CREATE TABLE IF NOT EXISTS public.profile_views (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    viewer_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    viewed_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT no_self_view CHECK (viewer_id <> viewed_id)
);

-- ============================================================================
-- 5. CHAT REQUESTS, CONVERSATIONS & REALTIME MESSAGES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.chat_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    receiver_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    initial_message TEXT DEFAULT 'Hi! I would love to chat with you on Meetza.',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT no_self_chat_request CHECK (sender_id <> receiver_id),
    CONSTRAINT unique_chat_request UNIQUE (sender_id, receiver_id)
);

CREATE TABLE IF NOT EXISTS public.conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user1_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    user2_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    last_message_preview TEXT DEFAULT '',
    last_message_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ordered_conv_users CHECK (user1_id < user2_id),
    CONSTRAINT unique_conversation UNIQUE (user1_id, user2_id)
);

CREATE TABLE IF NOT EXISTS public.conversation_members (
    conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    is_favourite BOOLEAN NOT NULL DEFAULT FALSE,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    pin_hash TEXT DEFAULT NULL,
    unread_count INTEGER NOT NULL DEFAULT 0,
    last_read_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    message_type TEXT NOT NULL DEFAULT 'text' CHECK (
        message_type IN ('text', 'image', 'video', 'voice', 'status_reply')
    ),
    content TEXT DEFAULT '',
    reply_to_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
    reactions JSONB NOT NULL DEFAULT '{}'::JSONB,
    status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'delivered', 'read')),
    is_edited BOOLEAN NOT NULL DEFAULT FALSE,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.message_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
    storage_path TEXT NOT NULL,
    media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video', 'voice')),
    duration_seconds INTEGER DEFAULT 0,
    file_size_bytes BIGINT DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 6. WHATSAPP-STYLE 24-HOUR STATUSES & UPDATES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.statuses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    status_type TEXT NOT NULL CHECK (status_type IN ('image', 'video', 'text')),
    media_url TEXT DEFAULT '',
    storage_path TEXT DEFAULT '',
    text_content TEXT DEFAULT '' CHECK (char_length(text_content) <= 500),
    background_color TEXT DEFAULT '#6b0f2b',
    audience TEXT NOT NULL DEFAULT 'contacts' CHECK (audience IN ('all', 'matches', 'contacts')),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.status_views (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    status_id UUID NOT NULL REFERENCES public.statuses(id) ON DELETE CASCADE,
    viewer_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_status_view UNIQUE (status_id, viewer_id)
);

CREATE TABLE IF NOT EXISTS public.status_reactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    status_id UUID NOT NULL REFERENCES public.statuses(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    emoji TEXT NOT NULL DEFAULT '❤️',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_status_reaction UNIQUE (status_id, user_id)
);

-- ============================================================================
-- 7. NOTIFICATIONS, SUBSCRIPTIONS & REFERRALS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    actor_id UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (
        type IN (
            'profile_like',
            'profile_view',
            'status_like',
            'status_reply',
            'chat_request',
            'chat_accepted',
            'new_message',
            'mutual_match',
            'system'
        )
    ),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    reference_id UUID DEFAULT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    plan_name TEXT NOT NULL DEFAULT 'Meetza Premium (45 Days)',
    amount_ugx INTEGER NOT NULL DEFAULT 15000,
    currency TEXT NOT NULL DEFAULT 'UGX',
    status TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('trial', 'active', 'expired', 'cancelled')),
    payment_method TEXT DEFAULT 'intro_trial',
    payment_reference TEXT DEFAULT '',
    is_trial BOOLEAN NOT NULL DEFAULT FALSE,
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.referrals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    referrer_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    referred_user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    referral_code TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'validated' CHECK (status IN ('pending', 'validated', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    validated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT no_self_referral CHECK (referrer_id <> referred_user_id)
);

-- ============================================================================
-- 8. SAFETY, BLOCKING, SETTINGS, ADMIN & ANNOUNCEMENTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    reported_user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    content_type TEXT NOT NULL DEFAULT 'profile' CHECK (
        content_type IN ('profile', 'message', 'status', 'photo', 'other')
    ),
    content_id UUID DEFAULT NULL,
    reason TEXT NOT NULL,
    details TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'reviewed', 'resolved', 'dismissed')
    ),
    reviewed_by UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.blocked_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    blocker_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    blocked_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT no_self_block CHECK (blocker_id <> blocked_id),
    CONSTRAINT unique_block UNIQUE (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS public.user_settings (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
    show_online_status BOOLEAN NOT NULL DEFAULT TRUE,
    show_last_seen BOOLEAN NOT NULL DEFAULT TRUE,
    show_distance BOOLEAN NOT NULL DEFAULT TRUE,
    show_age BOOLEAN NOT NULL DEFAULT TRUE,
    discoverable BOOLEAN NOT NULL DEFAULT TRUE,
    push_notifications BOOLEAN NOT NULL DEFAULT TRUE,
    theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
    min_age_pref INTEGER NOT NULL DEFAULT 18 CHECK (min_age_pref >= 18),
    max_age_pref INTEGER NOT NULL DEFAULT 60 CHECK (max_age_pref <= 100),
    max_distance_km INTEGER NOT NULL DEFAULT 150,
    preferred_country TEXT DEFAULT 'All',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.admin_roles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'moderator' CHECK (role IN ('super_admin', 'moderator')),
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.announcements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    created_by UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 9. PERFORMANCE INDEXES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_profiles_country ON public.profiles(country);
CREATE INDEX IF NOT EXISTS idx_profiles_gender ON public.profiles(gender);
CREATE INDEX IF NOT EXISTS idx_profiles_online ON public.profiles(is_online, last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_referral_code ON public.profiles(referral_code);
CREATE INDEX IF NOT EXISTS idx_user_photos_user ON public.user_photos(user_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_likes_liker ON public.likes(liker_id);
CREATE INDEX IF NOT EXISTS idx_likes_liked ON public.likes(liked_id);
CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON public.messages(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_statuses_expires ON public.statuses(expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_statuses_user ON public.statuses(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user_expires ON public.subscriptions(user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_blocked_users_pair ON public.blocked_users(blocker_id, blocked_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON public.reports(status, created_at DESC);

-- ============================================================================
-- 10. HELPER FUNCTIONS & AUTOMATIC TRIGGERS
-- ============================================================================

-- Check if a user is an administrator
CREATE OR REPLACE FUNCTION public.is_admin(uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.admin_roles WHERE user_id = uid
    );
$$;

-- Check if two users have blocked each other
CREATE OR REPLACE FUNCTION public.is_blocked(u1 UUID, u2 UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.blocked_users
        WHERE (blocker_id = u1 AND blocked_id = u2)
           OR (blocker_id = u2 AND blocked_id = u1)
    );
$$;

-- Check if a user currently has an active trial or premium subscription
CREATE OR REPLACE FUNCTION public.has_active_premium(uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.subscriptions
        WHERE user_id = uid
          AND status IN ('trial', 'active')
          AND expires_at > NOW()
    );
$$;

-- Auto-update updated_at column
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_messages_updated_at ON public.messages;
CREATE TRIGGER trg_messages_updated_at
    BEFORE UPDATE ON public.messages
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Auto-create user_settings row when a profile is created
CREATE OR REPLACE FUNCTION public.handle_new_profile_defaults()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.user_settings (user_id)
    VALUES (NEW.user_id)
    ON CONFLICT (user_id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profile_defaults ON public.profiles;
CREATE TRIGGER trg_profile_defaults
    AFTER INSERT ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_profile_defaults();

-- Handle Likes -> Notifications & Mutual Matches automatically
CREATE OR REPLACE FUNCTION public.handle_new_like()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    liker_name TEXT;
    u1 UUID;
    u2 UUID;
BEGIN
    SELECT full_name INTO liker_name FROM public.profiles WHERE user_id = NEW.liker_id;

    -- Notify recipient (anonymized message for free users is handled in UI; notification shows alert)
    INSERT INTO public.notifications (user_id, actor_id, type, title, body, reference_id)
    VALUES (
        NEW.liked_id,
        NEW.liker_id,
        'profile_like',
        'Someone likes you! 💖',
        'Someone new liked your profile on Meetza.',
        NEW.liker_id
    );

    -- Check for mutual like
    IF EXISTS (
        SELECT 1 FROM public.likes
        WHERE liker_id = NEW.liked_id AND liked_id = NEW.liker_id
    ) THEN
        u1 := LEAST(NEW.liker_id, NEW.liked_id);
        u2 := GREATEST(NEW.liker_id, NEW.liked_id);

        INSERT INTO public.matches (user1_id, user2_id)
        VALUES (u1, u2)
        ON CONFLICT (user1_id, user2_id) DO NOTHING;

        -- Notify both users of the mutual match
        INSERT INTO public.notifications (user_id, actor_id, type, title, body, reference_id)
        VALUES
            (NEW.liker_id, NEW.liked_id, 'mutual_match', 'It''s a Match! 🎉', 'You and someone special liked each other!', NEW.liked_id),
            (NEW.liked_id, NEW.liker_id, 'mutual_match', 'It''s a Match! 🎉', COALESCE(liker_name, 'Someone') || ' liked you back!', NEW.liker_id);
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_like_insert ON public.likes;
CREATE TRIGGER trg_on_like_insert
    AFTER INSERT ON public.likes
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_like();

-- Update conversation preview & unread counts when a message is sent
CREATE OR REPLACE FUNCTION public.handle_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    preview TEXT;
    sender_name TEXT;
    recipient_id UUID;
BEGIN
    preview := CASE
        WHEN NEW.message_type = 'image' THEN '📷 Photo'
        WHEN NEW.message_type = 'video' THEN '🎥 Video'
        WHEN NEW.message_type = 'voice' THEN '🎤 Voice note'
        ELSE left(COALESCE(NEW.content, ''), 80)
    END;

    UPDATE public.conversations
    SET last_message_preview = preview,
        last_message_at = NEW.created_at
    WHERE id = NEW.conversation_id;

    -- Increment unread count for the other member
    UPDATE public.conversation_members
    SET unread_count = unread_count + 1
    WHERE conversation_id = NEW.conversation_id
      AND user_id <> NEW.sender_id;

    -- Create message notification for recipient
    SELECT user_id INTO recipient_id
    FROM public.conversation_members
    WHERE conversation_id = NEW.conversation_id AND user_id <> NEW.sender_id
    LIMIT 1;

    SELECT full_name INTO sender_name FROM public.profiles WHERE user_id = NEW.sender_id;

    IF recipient_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, actor_id, type, title, body, reference_id)
        VALUES (
            recipient_id,
            NEW.sender_id,
            'new_message',
            COALESCE(sender_name, 'New Message'),
            preview,
            NEW.conversation_id
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_message_insert ON public.messages;
CREATE TRIGGER trg_on_message_insert
    AFTER INSERT ON public.messages
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_message();

-- ============================================================================
-- 11. SECURE APPLICATION RPC FUNCTIONS
-- ============================================================================

-- Safe discovery RPC: returns profiles matching filters & calculates distance in km
-- WITHOUT ever exposing raw GPS coordinates!
CREATE OR REPLACE FUNCTION public.get_discovery_profiles(
    filter_country TEXT DEFAULT 'All',
    filter_gender TEXT DEFAULT 'All',
    min_age INTEGER DEFAULT 18,
    max_age INTEGER DEFAULT 99,
    max_dist_km INTEGER DEFAULT 5000,
    only_online BOOLEAN DEFAULT FALSE,
    limit_count INTEGER DEFAULT 25
)
RETURNS TABLE (
    user_id UUID,
    full_name TEXT,
    gender TEXT,
    age INTEGER,
    bio TEXT,
    dating_intentions TEXT,
    location_city TEXT,
    country TEXT,
    continent TEXT,
    primary_photo_url TEXT,
    is_verified BOOLEAN,
    is_online BOOLEAN,
    last_seen TIMESTAMPTZ,
    distance_km INTEGER,
    interests TEXT[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    me UUID := auth.uid();
    my_lat DOUBLE PRECISION;
    my_lng DOUBLE PRECISION;
    my_prefs TEXT[];
BEGIN
    IF me IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT gender_preferences INTO my_prefs FROM public.profiles WHERE profiles.user_id = me;
    SELECT latitude, longitude INTO my_lat, my_lng FROM public.user_locations WHERE user_locations.user_id = me;

    RETURN QUERY
    SELECT
        p.user_id,
        p.full_name,
        p.gender,
        CASE WHEN COALESCE(us.show_age, TRUE) THEN DATE_PART('year', AGE(CURRENT_DATE, p.date_of_birth))::INTEGER ELSE NULL END AS age,
        p.bio,
        p.dating_intentions,
        p.location_city,
        p.country,
        p.continent,
        p.primary_photo_url,
        p.is_verified,
        CASE WHEN COALESCE(us.show_online_status, TRUE) THEN p.is_online ELSE FALSE END AS is_online,
        CASE WHEN COALESCE(us.show_last_seen, TRUE) THEN p.last_seen ELSE NULL END AS last_seen,
        CASE
            WHEN my_lat IS NOT NULL AND ul.latitude IS NOT NULL AND COALESCE(us.show_distance, TRUE) THEN
                ROUND(
                    6371 * ACOS(
                        LEAST(1.0, GREATEST(-1.0,
                            COS(RADIANS(my_lat)) * COS(RADIANS(ul.latitude)) *
                            COS(RADIANS(ul.longitude) - RADIANS(my_lng)) +
                            SIN(RADIANS(my_lat)) * SIN(RADIANS(ul.latitude))
                        ))
                    )
                )::INTEGER
            ELSE NULL
        END AS distance_km,
        ARRAY(
            SELECT i.name
            FROM public.user_interests ui
            JOIN public.interests i ON i.id = ui.interest_id
            WHERE ui.user_id = p.user_id
        ) AS interests
    FROM public.profiles p
    LEFT JOIN public.user_settings us ON us.user_id = p.user_id
    LEFT JOIN public.user_locations ul ON ul.user_id = p.user_id
    WHERE p.user_id <> me
      AND p.is_banned = FALSE
      AND p.is_suspended = FALSE
      AND COALESCE(us.discoverable, TRUE) = TRUE
      AND NOT public.is_blocked(me, p.user_id)
      AND (filter_country = 'All' OR p.country ILIKE filter_country)
      AND (
          (filter_gender <> 'All' AND p.gender = filter_gender)
          OR (filter_gender = 'All' AND (my_prefs IS NULL OR p.gender = ANY(my_prefs)))
      )
      AND DATE_PART('year', AGE(CURRENT_DATE, p.date_of_birth)) BETWEEN min_age AND max_age
      AND (NOT only_online OR (p.is_online = TRUE AND COALESCE(us.show_online_status, TRUE) = TRUE))
      AND (
          my_lat IS NULL OR ul.latitude IS NULL OR max_dist_km >= 5000 OR
          ROUND(
              6371 * ACOS(
                  LEAST(1.0, GREATEST(-1.0,
                      COS(RADIANS(my_lat)) * COS(RADIANS(ul.latitude)) *
                      COS(RADIANS(ul.longitude) - RADIANS(my_lng)) +
                      SIN(RADIANS(my_lat)) * SIN(RADIANS(ul.latitude))
                  ))
              )
          ) <= max_dist_km
      )
    ORDER BY
        (p.boost_expires_at IS NOT NULL AND p.boost_expires_at > NOW()) DESC,
        RANDOM()
    LIMIT limit_count;
END;
$$;

-- Create or fetch a direct 1-to-1 conversation safely
CREATE OR REPLACE FUNCTION public.create_or_get_conversation(other_user_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    me UUID := auth.uid();
    u1 UUID;
    u2 UUID;
    conv_id UUID;
BEGIN
    IF me IS NULL OR me = other_user_id THEN
        RAISE EXCEPTION 'Invalid conversation participants';
    END IF;

    IF public.is_blocked(me, other_user_id) THEN
        RAISE EXCEPTION 'Cannot message a blocked user';
    END IF;

    u1 := LEAST(me, other_user_id);
    u2 := GREATEST(me, other_user_id);

    SELECT id INTO conv_id FROM public.conversations WHERE user1_id = u1 AND user2_id = u2;

    IF conv_id IS NULL THEN
        INSERT INTO public.conversations (user1_id, user2_id)
        VALUES (u1, u2)
        RETURNING id INTO conv_id;

        INSERT INTO public.conversation_members (conversation_id, user_id)
        VALUES (conv_id, u1), (conv_id, u2)
        ON CONFLICT DO NOTHING;
    END IF;

    RETURN conv_id;
END;
$$;

-- Activate 7-Day Free Introductory Trial (once per user)
CREATE OR REPLACE FUNCTION public.activate_intro_trial()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    me UUID := auth.uid();
    already_had BOOLEAN;
BEGIN
    IF me IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT EXISTS (SELECT 1 FROM public.subscriptions WHERE user_id = me) INTO already_had;
    IF already_had THEN
        RETURN jsonb_build_object('success', FALSE, 'message', 'You have already used your introductory trial.');
    END IF;

    INSERT INTO public.subscriptions (user_id, plan_name, amount_ugx, status, payment_method, is_trial, starts_at, expires_at)
    VALUES (me, '7-Day Free Introductory Trial', 0, 'trial', 'intro_trial', TRUE, NOW(), NOW() + INTERVAL '7 days');

    RETURN jsonb_build_object('success', TRUE, 'message', 'Your 7-day free Meetza Premium trial is now active!');
END;
$$;

-- Validate referral code on signup & grant 45-day reward at 5 validated referrals
CREATE OR REPLACE FUNCTION public.apply_referral_code(ref_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    me UUID := auth.uid();
    referrer UUID;
    ref_count INTEGER;
BEGIN
    IF me IS NULL OR ref_code IS NULL OR trim(ref_code) = '' THEN
        RETURN jsonb_build_object('success', FALSE);
    END IF;

    SELECT user_id INTO referrer
    FROM public.profiles
    WHERE UPPER(referral_code) = UPPER(trim(ref_code))
      AND user_id <> me;

    IF referrer IS NULL THEN
        RETURN jsonb_build_object('success', FALSE, 'message', 'Referral code not found.');
    END IF;

    INSERT INTO public.referrals (referrer_id, referred_user_id, referral_code, status)
    VALUES (referrer, me, UPPER(trim(ref_code)), 'validated')
    ON CONFLICT (referred_user_id) DO NOTHING;

    UPDATE public.profiles SET referred_by_code = UPPER(trim(ref_code)) WHERE user_id = me;

    SELECT COUNT(*) INTO ref_count
    FROM public.referrals
    WHERE referrer_id = referrer AND status = 'validated';

    -- Award 45 days of 100% Premium every time a user hits 5 referrals
    IF ref_count >= 5 AND (ref_count % 5 = 0) THEN
        INSERT INTO public.subscriptions (user_id, plan_name, amount_ugx, status, payment_method, is_trial, starts_at, expires_at)
        VALUES (referrer, 'Referral Reward (5 Friends - 45 Days)', 0, 'active', 'referral_reward', FALSE, NOW(), NOW() + INTERVAL '45 days');

        INSERT INTO public.notifications (user_id, type, title, body)
        VALUES (referrer, 'system', '100% Free Premium Unlocked! 👑', 'Congratulations! 5 friends joined using your referral link. You unlocked 45 days of Meetza Premium!');
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'message', 'Referral recorded!');
END;
$$;

-- Who Likes Me (enforces Premium membership at database level!)
CREATE OR REPLACE FUNCTION public.get_who_likes_me()
RETURNS TABLE (
    liker_id UUID,
    full_name TEXT,
    age INTEGER,
    location_city TEXT,
    country TEXT,
    primary_photo_url TEXT,
    is_verified BOOLEAN,
    liked_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    me UUID := auth.uid();
BEGIN
    IF me IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT public.has_active_premium(me) AND NOT public.is_admin(me) THEN
        RAISE EXCEPTION 'PREMIUM_REQUIRED';
    END IF;

    RETURN QUERY
    SELECT
        p.user_id AS liker_id,
        p.full_name,
        DATE_PART('year', AGE(CURRENT_DATE, p.date_of_birth))::INTEGER AS age,
        p.location_city,
        p.country,
        p.primary_photo_url,
        p.is_verified,
        l.created_at AS liked_at
    FROM public.likes l
    JOIN public.profiles p ON p.user_id = l.liker_id
    WHERE l.liked_id = me
      AND p.is_banned = FALSE
      AND NOT public.is_blocked(me, p.user_id)
    ORDER BY l.created_at DESC;
END;
$$;

-- Enable Supabase Realtime on live tables
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_requests;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;