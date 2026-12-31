-- Use the original status event, including for orders already waiting for pickup.
-- Existing deletions stay final. Keep draft, rejected and cancelled schedules intact.
UPDATE print_jobs j
JOIN (
    SELECT job_id, MAX(occurred_at) AS changed_at
    FROM job_events
    GROUP BY job_id
) e ON e.job_id = j.id
SET j.expires_at = CASE WHEN j.status IN ('SUBMITTED','ACCEPTED','PRINTING','READY_FOR_PICKUP')
                        THEN e.changed_at + INTERVAL 2 HOUR ELSE NULL END,
    j.cleanup_due_at = CASE WHEN j.status = 'COLLECTED' THEN e.changed_at + INTERVAL 1 HOUR
                            WHEN j.status = 'EXPIRED' THEN e.changed_at ELSE NULL END
WHERE j.status IN ('SUBMITTED','ACCEPTED','PRINTING','READY_FOR_PICKUP','COLLECTED','EXPIRED')
  AND j.deleted_at IS NULL;

CREATE INDEX active_deadlines ON print_jobs (expires_at);

-- A single row serializes small reservations across all shops and application instances.
CREATE TABLE storage_usage (
    id TINYINT PRIMARY KEY CHECK (id = 1),
    store_origin VARCHAR(255),
    bucket VARCHAR(63),
    reserved_bytes BIGINT NOT NULL CHECK (reserved_bytes >= 0),
    period_start DATE,
    class_a BIGINT NOT NULL DEFAULT 0 CHECK (class_a >= 0),
    class_b BIGINT NOT NULL DEFAULT 0 CHECK (class_b >= 0),
    uploads_paused BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO storage_usage (id, reserved_bytes)
SELECT 1, COALESCE(SUM(f.size_bytes), 0)
FROM print_jobs j JOIN job_files f ON f.job_id = j.id
WHERE j.deleted_at IS NULL;
