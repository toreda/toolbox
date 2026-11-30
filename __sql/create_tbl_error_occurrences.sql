-- Recent samples per error: a curated tail for the error detail view, not the
-- full event stream. `ErrorTracker` trims each error to its newest samples
-- (50 by default) on every write, oldest first.
CREATE TABLE IF NOT EXISTS error_occurrences (
	`id`            INTEGER PRIMARY KEY AUTOINCREMENT,
	`errorId`       TEXT NOT NULL,
	-- Epoch milliseconds.
	`timestamp`     INTEGER NOT NULL,
	`correlationId` TEXT,
	`taskId`        TEXT,
	`userId`        TEXT,
	-- The occurrence's `data`, as inline JSON. A payload over the size limit is
	-- replaced by a marker giving its size. Never holds secrets or PII: the
	-- tracker does not redact.
	`dataJsonRef`   TEXT
);

CREATE INDEX IF NOT EXISTS idx_error_occurrences_error ON error_occurrences(errorId, id);
