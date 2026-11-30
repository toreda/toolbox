-- Audit of every state change to an error: acks, snoozes, resolutions,
-- assignments, and re-opens. Kept as long as the parent `errors` row exists.
CREATE TABLE IF NOT EXISTS error_state_changes (
	`id`          INTEGER PRIMARY KEY AUTOINCREMENT,
	`errorId`     TEXT NOT NULL,
	-- The user who made the change. NULL when the tracker made it itself,
	-- e.g. a new occurrence re-opening a resolved error.
	`actorUserId` TEXT,
	-- 'acked' | 'snoozed' | 'resolved' | 'assigned' | 'reopened'
	`action`      TEXT NOT NULL,
	-- Epoch milliseconds.
	`timestamp`   INTEGER NOT NULL,
	`notes`       TEXT
);

CREATE INDEX IF NOT EXISTS idx_error_state_changes_error ON error_state_changes(errorId, id);
