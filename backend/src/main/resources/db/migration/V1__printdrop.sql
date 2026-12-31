CREATE TABLE shops (
    id CHAR(36) PRIMARY KEY,
    slug VARCHAR(55) NOT NULL UNIQUE,
    name VARCHAR(55) NOT NULL,
    address VARCHAR(130) NOT NULL,
    accepting_orders BOOLEAN NOT NULL,
    paper_sizes VARCHAR(32) NOT NULL,
    colour BOOLEAN NOT NULL,
    duplex BOOLEAN NOT NULL,
    max_files TINYINT NOT NULL CHECK (max_files BETWEEN 1 AND 5),
    max_file_mb TINYINT NOT NULL CHECK (max_file_mb BETWEEN 1 AND 20),
    created_at DATETIME(6) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- One assigned shop per identity, matching the current dashboard.
CREATE TABLE shop_members (
    id CHAR(36) PRIMARY KEY,
    shop_id CHAR(36) NOT NULL,
    issuer VARCHAR(255) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    member_role VARCHAR(8) NOT NULL CHECK (member_role IN ('OWNER', 'STAFF')),
    created_at DATETIME(6) NOT NULL,
    UNIQUE KEY identity_shop (issuer, subject),
    FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE print_jobs (
    id CHAR(36) PRIMARY KEY,
    shop_id CHAR(36) NOT NULL,
    job_code VARCHAR(16) NOT NULL,
    status VARCHAR(24) NOT NULL CHECK (status IN ('UPLOADING', 'SUBMITTED', 'ACCEPTED',
        'PRINTING', 'READY_FOR_PICKUP', 'COLLECTED', 'CANCELLED', 'REJECTED', 'EXPIRED')),
    file_count TINYINT NOT NULL CHECK (file_count BETWEEN 1 AND 5),
    request_hash BINARY(32) NOT NULL,
    completion_hash BINARY(32),
    tracking_hash BINARY(32) UNIQUE,
    created_at DATETIME(6) NOT NULL,
    upload_deadline DATETIME(6) NOT NULL,
    submitted_at DATETIME(6),
    expires_at DATETIME(6),
    reason VARCHAR(160),
    cleanup_due_at DATETIME(6),
    deleted_at DATETIME(6),
    UNIQUE KEY shop_code (shop_id, job_code),
    UNIQUE KEY shop_request (shop_id, request_hash),
    KEY shop_queue (shop_id, submitted_at DESC, id),
    KEY shop_status (shop_id, status, expires_at),
    KEY ready_expiry (status, expires_at),
    KEY cleanup_due (cleanup_due_at),
    FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE job_files (
    job_id CHAR(36) NOT NULL,
    file_id VARCHAR(96) NOT NULL,
    position_in_job TINYINT NOT NULL,
    storage_key VARCHAR(180) NOT NULL UNIQUE,
    original_name VARCHAR(255) NOT NULL,
    content_type VARCHAR(32) NOT NULL CHECK (content_type IN ('application/pdf','image/jpeg','image/png')),
    size_bytes INT NOT NULL CHECK (size_bytes BETWEEN 1 AND 20971520),
    page_count INT NOT NULL CHECK (page_count > 0),
    copies TINYINT NOT NULL CHECK (copies BETWEEN 1 AND 99),
    page_range VARCHAR(200) NOT NULL,
    paper_size VARCHAR(8) NOT NULL CHECK (paper_size IN ('A4','A3','A5','Letter')),
    color_mode VARCHAR(16) NOT NULL CHECK (color_mode IN ('BLACK_AND_WHITE','COLOUR')),
    sides VARCHAR(8) NOT NULL CHECK (sides IN ('SINGLE','DOUBLE')),
    PRIMARY KEY (job_id, file_id),
    UNIQUE KEY file_order (job_id, position_in_job),
    FOREIGN KEY (job_id) REFERENCES print_jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE job_events (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    job_id CHAR(36) NOT NULL,
    status VARCHAR(24) NOT NULL,
    occurred_at DATETIME(6) NOT NULL,
    actor VARCHAR(10) NOT NULL CHECK (actor IN ('CUSTOMER','SHOP','SYSTEM')),
    -- Preserve who acted even when a staff membership is later removed.
    member_id CHAR(36),
    KEY job_history (job_id, id),
    FOREIGN KEY (job_id) REFERENCES print_jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
