-- A long password on top of the Discord sign-in. Only a salted scrypt hash is stored.
ALTER TABLE admins ADD COLUMN password_hash TEXT, ADD COLUMN password_set_at TIMESTAMPTZ;

-- Discord confirmed the account, the password is still missing. This is not a session.
CREATE TABLE login_tickets (
    token_hash  BYTEA PRIMARY KEY,
    discord_id  BIGINT      NOT NULL REFERENCES admins (discord_id) ON DELETE CASCADE,
    expires_at  TIMESTAMPTZ NOT NULL
);

-- The message the bot sends to the owner of a server.
CREATE TABLE owner_message (
    only_row    BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (only_row),
    enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
    message     TEXT,                                   -- NULL: the default text
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO owner_message DEFAULT VALUES;

CREATE TABLE owner_contacts (
    owner_id    BIGINT PRIMARY KEY,
    last_at     TIMESTAMPTZ,
    stopped     BOOLEAN     NOT NULL DEFAULT FALSE       -- pressed "Don't message me again"
);

-- Public answers to reviews. Who wrote one stays internal; visitors only see "Respected Dev".
ALTER TABLE reviews ADD COLUMN reply TEXT, ADD COLUMN replied_by BIGINT, ADD COLUMN replied_at TIMESTAMPTZ;

-- Everything the owner changed about the look: texts, colours and images.
CREATE TABLE site_settings (
    only_row    BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (only_row),
    texts       JSONB       NOT NULL DEFAULT '{}',
    colors      JSONB       NOT NULL DEFAULT '{}',
    images      JSONB       NOT NULL DEFAULT '{}',
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO site_settings DEFAULT VALUES;
ALTER TABLE media DROP CONSTRAINT media_purpose_check;
ALTER TABLE media ADD CONSTRAINT media_purpose_check CHECK (purpose IN ('message','icon','wall','brand'));
