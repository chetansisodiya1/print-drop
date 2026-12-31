-- Shared public information only. One short lease per publisher, even with multiple app nodes.
CREATE TABLE vacancy_sources (
    source VARCHAR(24) PRIMARY KEY,
    revision BIGINT NOT NULL DEFAULT 0,
    snapshot JSON,
    etag VARCHAR(512),
    last_modified VARCHAR(128),
    checked_at DATETIME(6),
    next_check DATETIME(6),
    failures INT NOT NULL DEFAULT 0,
    lease_id CHAR(36),
    lease_until DATETIME(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO vacancy_sources(source) VALUES ('MPONLINE'), ('MPESB'), ('MPPSC'), ('UPSC'), ('DRDO'), ('SARKARIMAP');

-- An owner can set an earlier shop cut-off. Existing custom cut-offs remain in effect.
ALTER TABLE shop_forms ADD COLUMN follow_dates BOOLEAN NOT NULL DEFAULT FALSE;
