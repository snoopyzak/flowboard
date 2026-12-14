-- Flowboard v2: board themes, card covers and reactions, invite links and
-- guest accounts.

ALTER TABLE users ADD COLUMN guest boolean NOT NULL DEFAULT false;

ALTER TABLE boards
    ADD COLUMN theme text NOT NULL DEFAULT 'aurora',
    ADD COLUMN emoji text NOT NULL DEFAULT '📋';

ALTER TABLE cards ADD COLUMN cover text;

CREATE TABLE card_reactions (
    card_id    uuid NOT NULL REFERENCES cards (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    emoji      text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (card_id, user_id, emoji)
);

-- A shareable link that adds whoever opens it to the board with `role`.
CREATE TABLE board_invites (
    token      text PRIMARY KEY,
    board_id   uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
    role       text NOT NULL CHECK (role IN ('editor', 'viewer')),
    created_by uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
);
CREATE UNIQUE INDEX board_invites_active_idx ON board_invites (board_id, role) WHERE revoked_at IS NULL;
