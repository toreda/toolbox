-- One row per unique error fingerprint. Written and read by `ErrorTracker`
-- (src/error/tracker.ts). SQLite dialect (Cloudflare D1).
--
-- Rows are kept indefinitely: they are small, deduplicated, and still useful
-- months later. All `...At` and `snoozeUntil` values are epoch milliseconds.
CREATE TABLE IF NOT EXISTS errors (
	`id`                    TEXT NOT NULL PRIMARY KEY,
	-- Hash that identifies the error. By default a hash of
	-- (component, errorClass, normalized message).
	`fingerprint`           TEXT NOT NULL UNIQUE,
	-- The component that reported the error, e.g. 'api', 'dam'.
	`component`             TEXT NOT NULL,
	`errorClass`            TEXT NOT NULL,
	-- Message of the first occurrence, as reported (not normalized).
	`representativeMessage` TEXT NOT NULL,
	-- 'critical' | 'error' | 'warn'. Only ever raised by later occurrences.
	`severity`              TEXT NOT NULL,
	-- 'open' | 'acked' | 'snoozed' | 'resolved'.
	-- A snoozed row whose snoozeUntil has passed counts as 'open' when read;
	-- the stored value is corrected by the next occurrence.
	`state`                 TEXT NOT NULL DEFAULT 'open',
	`assignedUserId`        TEXT,
	`firstSeenAt`           INTEGER NOT NULL,
	`lastSeenAt`            INTEGER NOT NULL,
	`occurrenceCount`       INTEGER NOT NULL DEFAULT 1,
	`snoozeUntil`           INTEGER,
	`resolvedAt`            INTEGER
);

CREATE INDEX IF NOT EXISTS idx_errors_state_seen     ON errors(state, lastSeenAt);
CREATE INDEX IF NOT EXISTS idx_errors_component_seen ON errors(component, lastSeenAt);
