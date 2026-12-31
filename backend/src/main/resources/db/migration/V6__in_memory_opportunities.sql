-- Remove only the superseded, public HTTP cache. Keep shop reviews and submitted applications intact.
-- This table persists safety stops across process restarts. No listings or HTTP responses live here.
ALTER TABLE vacancy_sources
    DROP COLUMN revision,
    DROP COLUMN snapshot,
    DROP COLUMN etag,
    DROP COLUMN last_modified,
    DROP COLUMN checked_at,
    DROP COLUMN next_check,
    DROP COLUMN failures,
    DROP COLUMN lease_id,
    DROP COLUMN lease_until,
    ADD COLUMN stop_reason VARCHAR(16),
    ADD COLUMN stopped_at DATETIME(6);

INSERT INTO vacancy_sources(source) VALUES
    ('UPSC_ADS'), ('STUDENT_JOB_FIND'), ('FREE_JOB_ALERT'), ('IND_GOVT_JOBS'), ('SCHOLAR_KHOJ');
