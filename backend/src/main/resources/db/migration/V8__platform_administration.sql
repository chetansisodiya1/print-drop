-- The singleton serializes first activation and changes to the set of administrators.
CREATE TABLE platform_settings (
    id TINYINT PRIMARY KEY CHECK (id = 1),
    first_admin_at DATETIME(6),
    registration_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    maintenance BOOLEAN NOT NULL DEFAULT FALSE,
    max_print_files TINYINT NOT NULL DEFAULT 5 CHECK (max_print_files BETWEEN 1 AND 5),
    max_upload_mb TINYINT NOT NULL DEFAULT 20 CHECK (max_upload_mb BETWEEN 1 AND 20),
    revision BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

INSERT INTO platform_settings (id) VALUES (1);

-- Only identities that explicitly enrolled a PrintDrop authenticator are kept here.
CREATE TABLE admin_accounts (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    issuer VARCHAR(255) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    display_name VARCHAR(255) NOT NULL,
    secret_box VARBINARY(80) NOT NULL,
    recovery_digest BINARY(32) NOT NULL,
    last_step BIGINT NOT NULL,
    enrolled_at DATETIME(6) NOT NULL,
    admin_since DATETIME(6),
    last_unlocked_at DATETIME(6),
    access_version BIGINT NOT NULL DEFAULT 1,
    failures INT NOT NULL DEFAULT 0,
    retry_at DATETIME(6),
    UNIQUE KEY enrolled_identity (issuer, subject),
    KEY admins (admin_since)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE admin_setup (
    slot TINYINT PRIMARY KEY CHECK (slot = 1),
    account_id BIGINT NOT NULL,
    proof_digest BINARY(32) NOT NULL,
    expires_at DATETIME(6) NOT NULL,
    FOREIGN KEY (account_id) REFERENCES admin_accounts(id)
) ENGINE=InnoDB;

-- History deliberately survives the removal of membership and administrative rights.
CREATE TABLE admin_activity (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    actor VARCHAR(255) NOT NULL,
    actor_name VARCHAR(255) NOT NULL,
    action VARCHAR(48) NOT NULL,
    target VARCHAR(255) NOT NULL,
    shop_id CHAR(36),
    details VARCHAR(500) NOT NULL,
    occurred_at DATETIME(6) NOT NULL,
    KEY shop_events (shop_id, id),
    KEY action_time (action, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE shop_controls (
    shop_id CHAR(36) PRIMARY KEY,
    suspended BOOLEAN NOT NULL DEFAULT FALSE,
    uploads_paused BOOLEAN NOT NULL DEFAULT FALSE,
    quota_mb INT CHECK (quota_mb BETWEEN 1 AND 9536),
    reserved_bytes BIGINT NOT NULL DEFAULT 0 CHECK (reserved_bytes >= 0),
    revision BIGINT NOT NULL DEFAULT 0,
    FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- Include drafts and objects waiting for cleanup exactly as in the global storage meter.
INSERT INTO shop_controls (shop_id, reserved_bytes)
SELECT s.id, COALESCE(j.bytes_used,0) + COALESCE(a.bytes_used,0)
FROM shops s
LEFT JOIN (
    SELECT p.shop_id, SUM(f.size_bytes) AS bytes_used
    FROM print_jobs p JOIN job_files f ON f.job_id=p.id
    WHERE p.deleted_at IS NULL GROUP BY p.shop_id
) j ON j.shop_id=s.id
LEFT JOIN (
    SELECT shop_id, SUM(CAST(metadata->>'$.sizeBytes' AS UNSIGNED)) AS bytes_used
    FROM attachments GROUP BY shop_id
) a ON a.shop_id=s.id;

ALTER TABLE shop_members ADD COLUMN blocked BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX shops_by_creation ON shops (created_at, id);
CREATE INDEX members_by_creation ON shop_members (created_at, id);
CREATE INDEX print_reporting ON print_jobs (submitted_at, status);
CREATE INDEX application_reporting ON form_applications (created_at, status);
CREATE INDEX shop_applications ON form_applications (shop_id, created_at);
CREATE INDEX payment_reporting ON payments (paid_at, method);
