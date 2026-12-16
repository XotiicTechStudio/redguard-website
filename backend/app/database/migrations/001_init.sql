-- REDGUARD schema v1. Discord IDs (snowflakes) are BIGINT; the API sends them as strings.

CREATE TABLE admins (
    discord_id   BIGINT PRIMARY KEY,
    username     TEXT,
    avatar_url   TEXT,
    permissions  TEXT[]      NOT NULL DEFAULT '{}',
    all_servers  BOOLEAN     NOT NULL DEFAULT FALSE,
    server_ids   BIGINT[]    NOT NULL DEFAULT '{}',
    active       BOOLEAN     NOT NULL DEFAULT TRUE,
    added_by     BIGINT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_login_at TIMESTAMPTZ,
    notifications_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    token_hash   BYTEA PRIMARY KEY,             -- SHA-256 of the cookie value, never the value itself
    public_id    UUID        NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    discord_id   BIGINT      NOT NULL REFERENCES admins ON DELETE CASCADE,
    csrf_token   TEXT        NOT NULL,
    user_agent   TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user ON sessions (discord_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE oauth_states (
    state_hash   BYTEA PRIMARY KEY,
    claimed_id   BIGINT      NOT NULL,
    verifier     TEXT        NOT NULL,
    expires_at   TIMESTAMPTZ NOT NULL
);

CREATE TABLE servers (
    server_id     BIGINT PRIMARY KEY,
    name          TEXT        NOT NULL,
    icon_url      TEXT,
    owner_id      BIGINT,
    member_count  INTEGER,
    channel_count INTEGER     NOT NULL DEFAULT 0,
    role_count    INTEGER     NOT NULL DEFAULT 0,
    connected     BOOLEAN     NOT NULL DEFAULT TRUE,
    protected_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
    mod_log_channel_id    BIGINT,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    left_at       TIMESTAMPTZ
);

CREATE TABLE bot_status (
    singleton     BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    gateway_ready BOOLEAN NOT NULL DEFAULT FALSE,
    latency_ms    INTEGER,
    started_at    TIMESTAMPTZ,
    bot_id        BIGINT,
    bot_name      TEXT,
    bot_avatar    TEXT,
    version       TEXT,
    outbox_depth  INTEGER NOT NULL DEFAULT 0,
    last_seen_at  TIMESTAMPTZ
);
INSERT INTO bot_status DEFAULT VALUES;

-- The permanent record. One row per operation; guarded by triggers below.
-- There is deliberately no foreign key to servers: history outlives membership.
CREATE TABLE activity_logs (
    id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    operation_id         UUID        NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    server_id            BIGINT,
    server_name_snapshot TEXT,
    administrator_id     BIGINT,
    administrator_name   TEXT,
    action_type          TEXT        NOT NULL,
    action_category      TEXT        NOT NULL CHECK (action_category IN
        ('bot','server','channel','role','message','invitation','administrator','security','backup','system','moderation')),
    target_resource_id   TEXT,
    target_resource_name TEXT,
    before_state         JSONB,
    after_state          JSONB,
    status               TEXT        NOT NULL CHECK (status IN
        ('pending','running','completed','failed','cancelled','rejected')),
    result               TEXT,
    error_code           TEXT,
    error_message        TEXT,
    quantity             INTEGER     NOT NULL DEFAULT 0,   -- messages sent, channels created...
    request_params       JSONB,
    confirmation         JSONB,
    idempotency_key      TEXT,
    requested_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at           TIMESTAMPTZ,
    completed_at         TIMESTAMPTZ,
    duration_ms          INTEGER
);
CREATE INDEX activity_recent   ON activity_logs (requested_at DESC, id DESC);
CREATE INDEX activity_server   ON activity_logs (server_id, requested_at DESC);
CREATE INDEX activity_admin    ON activity_logs (administrator_id, requested_at DESC);
CREATE INDEX activity_category ON activity_logs (action_category, requested_at DESC);
CREATE INDEX activity_action   ON activity_logs (action_type, requested_at DESC);
CREATE INDEX activity_status   ON activity_logs (status, requested_at DESC);
CREATE INDEX activity_resource ON activity_logs (target_resource_id) WHERE target_resource_id IS NOT NULL;
CREATE INDEX activity_open     ON activity_logs (requested_at) WHERE status IN ('pending','running');
CREATE UNIQUE INDEX activity_idempotency ON activity_logs (administrator_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- Every status change as it was received. event_id makes delivery idempotent.
CREATE TABLE activity_events (
    event_id     UUID PRIMARY KEY,
    operation_id UUID        NOT NULL,
    status       TEXT        NOT NULL,
    payload      JSONB       NOT NULL,
    occurred_at  TIMESTAMPTZ NOT NULL,
    received_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX activity_events_operation ON activity_events (operation_id, occurred_at);

CREATE FUNCTION redguard_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE FUNCTION redguard_guard_activity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status IN ('completed','failed','cancelled','rejected') THEN
        RAISE EXCEPTION 'finished audit records cannot be changed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF (NEW.id, NEW.operation_id, NEW.action_type, NEW.action_category, NEW.requested_at)
         IS DISTINCT FROM (OLD.id, OLD.operation_id, OLD.action_type, OLD.action_category, OLD.requested_at)
       OR (NEW.server_id, NEW.administrator_id, NEW.request_params, NEW.confirmation)
         IS DISTINCT FROM (OLD.server_id, OLD.administrator_id, OLD.request_params, OLD.confirmation) THEN
        RAISE EXCEPTION 'the identity of an audit record cannot be changed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER activity_logs_update BEFORE UPDATE ON activity_logs
    FOR EACH ROW EXECUTE FUNCTION redguard_guard_activity();
CREATE TRIGGER activity_logs_delete BEFORE DELETE ON activity_logs
    FOR EACH ROW EXECUTE FUNCTION redguard_append_only();
CREATE TRIGGER activity_logs_truncate BEFORE TRUNCATE ON activity_logs
    FOR EACH STATEMENT EXECUTE FUNCTION redguard_append_only();
CREATE TRIGGER activity_events_change BEFORE UPDATE OR DELETE ON activity_events
    FOR EACH ROW EXECUTE FUNCTION redguard_append_only();
CREATE TRIGGER activity_events_truncate BEFORE TRUNCATE ON activity_events
    FOR EACH STATEMENT EXECUTE FUNCTION redguard_append_only();

CREATE TABLE backups (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    server_id     BIGINT      NOT NULL,
    server_name   TEXT        NOT NULL,
    operation_id  UUID        NOT NULL UNIQUE,
    label         TEXT        NOT NULL DEFAULT '',
    automatic     BOOLEAN     NOT NULL DEFAULT FALSE,
    data          JSONB       NOT NULL,
    channel_count INTEGER     NOT NULL,
    role_count    INTEGER     NOT NULL,
    created_by    BIGINT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX backups_server ON backups (server_id, created_at DESC);

-- Images live in PostgreSQL because neither host guarantees a durable disk.
CREATE TABLE media (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purpose     TEXT        NOT NULL CHECK (purpose IN ('message','icon','wall')),
    filename    TEXT        NOT NULL,
    mime        TEXT        NOT NULL,
    data        BYTEA       NOT NULL,
    width       INTEGER     NOT NULL,
    height      INTEGER     NOT NULL,
    uploaded_by BIGINT      NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ                        -- NULL = kept while referenced
);
CREATE INDEX media_expiry ON media (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE scheduled_messages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    server_id   BIGINT      NOT NULL,
    channel_id  BIGINT      NOT NULL,
    channel_name TEXT       NOT NULL DEFAULT '',
    params      JSONB       NOT NULL,
    run_at      TIMESTAMPTZ NOT NULL,
    status      TEXT        NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled','dispatched','cancelled','missed')),
    operation_id UUID,
    created_by  BIGINT      NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX scheduled_due ON scheduled_messages (run_at) WHERE status = 'scheduled';

CREATE TABLE reviews (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name TEXT        NOT NULL,
    rating       SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body         TEXT        NOT NULL,
    content_hash BYTEA       NOT NULL UNIQUE,
    sender_hash  BYTEA,                             -- keyed hash, cleared by the retention job
    status       TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    moderated_by BIGINT,
    moderated_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX reviews_public ON reviews (created_at DESC) WHERE status = 'approved';
CREATE INDEX reviews_queue ON reviews (status, created_at DESC);

CREATE TABLE moderation_cases (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    server_id      BIGINT      NOT NULL,
    case_no        INTEGER     NOT NULL,
    user_id        BIGINT      NOT NULL,
    user_name      TEXT        NOT NULL,
    moderator_id   BIGINT      NOT NULL,
    moderator_name TEXT        NOT NULL,
    action         TEXT        NOT NULL,
    reason         TEXT,
    expires_at     TIMESTAMPTZ,
    closed_at      TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (server_id, case_no)
);
CREATE INDEX moderation_user ON moderation_cases (server_id, user_id);
CREATE INDEX moderation_due ON moderation_cases (expires_at) WHERE closed_at IS NULL AND expires_at IS NOT NULL;

CREATE TABLE wall_entries (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    server_id     BIGINT      NOT NULL UNIQUE,      -- a server appears at most once
    operation_id  UUID        NOT NULL REFERENCES activity_logs (operation_id),
    server_name   TEXT        NOT NULL,
    icon_id       UUID REFERENCES media ON DELETE SET NULL,   -- a copy, so the page never reveals the server ID
    reason        TEXT        NOT NULL,
    event_at      TIMESTAMPTZ NOT NULL,
    invite_url    TEXT,
    image_id      UUID REFERENCES media ON DELETE SET NULL,
    status        TEXT        NOT NULL DEFAULT 'awaiting_consent'
        CHECK (status IN ('awaiting_consent','published','declined','removed')),
    content_hash  TEXT        NOT NULL,             -- consent is given for exactly this content
    consent_by    BIGINT,                           -- who approved it, or who vouched that the owner agreed
    consent_basis TEXT CHECK (consent_basis IN ('server_owner','vouched')),
    consent_at    TIMESTAMPTZ,
    created_by    BIGINT      NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Short-lived security signals. No raw IP address is stored, only a keyed hash.
CREATE TABLE security_events (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind        TEXT        NOT NULL,
    client_hash TEXT,
    detail      JSONB       NOT NULL DEFAULT '{}',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX security_events_recent ON security_events (created_at DESC);
