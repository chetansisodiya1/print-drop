-- Keep the original print queue and its foreign keys intact.
CREATE TABLE shop_services (
    shop_id CHAR(36) PRIMARY KEY,
    revision BIGINT NOT NULL,
    rates JSON NOT NULL,
    upi_id VARCHAR(130),
    qr_id CHAR(36),
    FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- New uploads are private until the parent transaction binds them to a slot.
CREATE TABLE attachments (
    id CHAR(36) PRIMARY KEY,
    shop_id CHAR(36) NOT NULL,
    purpose VARCHAR(16) NOT NULL,
    metadata JSON NOT NULL,
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    parent_id CHAR(36),
    slot_name VARCHAR(64),
    bound_at DATETIME(6),
    delete_after DATETIME(6),
    lease_until DATETIME(6),
    UNIQUE KEY active_slot (shop_id, parent_id, purpose, slot_name),
    KEY cleanup (delete_after, lease_until),
    FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE print_quotes (
    job_id CHAR(36) PRIMARY KEY,
    selection JSON NOT NULL,
    estimate JSON NOT NULL,
    revised JSON,
    revision_id CHAR(36),
    reason VARCHAR(240),
    approved_by VARCHAR(14),
    approved_at DATETIME(6),
    reviewed_by CHAR(36),
    approved_member CHAR(36),
    urgent BOOLEAN NOT NULL,
    ready_at DATETIME(6),
    contact VARCHAR(15),
    FOREIGN KEY (job_id) REFERENCES print_jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE shop_forms (
    shop_id CHAR(36) NOT NULL,
    form_id VARCHAR(80) NOT NULL,
    definition JSON NOT NULL,
    published BOOLEAN NOT NULL,
    PRIMARY KEY (shop_id,form_id),
    FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE form_applications (
    id CHAR(36) PRIMARY KEY,
    shop_id CHAR(36) NOT NULL,
    code VARCHAR(18) NOT NULL,
    form_id VARCHAR(80) NOT NULL,
    definition JSON NOT NULL,
    request_hash BINARY(32) NOT NULL,
    request_fingerprint BINARY(32),
    tracking_hash BINARY(32) NOT NULL UNIQUE,
    status VARCHAR(24) NOT NULL,
    details JSON,
    fees JSON NOT NULL,
    events JSON NOT NULL,
    created_at DATETIME(6) NOT NULL,
    changed_at DATETIME(6) NOT NULL,
    cleanup_at DATETIME(6),
    cleared_at DATETIME(6),
    UNIQUE KEY form_code (shop_id,code),
    UNIQUE KEY form_retry (shop_id,request_hash),
    KEY form_queue (shop_id,changed_at),
    KEY form_cleanup (cleanup_at),
    FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE payments (
    request_id CHAR(36) PRIMARY KEY,
    shop_id CHAR(36) NOT NULL,
    kind VARCHAR(8) NOT NULL,
    code VARCHAR(18) NOT NULL,
    amount BIGINT NOT NULL CHECK (amount >= 0),
    method VARCHAR(4) CHECK (method IN ('CASH','UPI')),
    paid_at DATETIME(6),
    confirmed_by CHAR(36),
    reference_no VARCHAR(48),
    adjustment VARCHAR(200),
    adjusted_by CHAR(36),
    adjusted_at DATETIME(6),
    UNIQUE KEY shop_reference(shop_id,reference_no),
    KEY receipts (shop_id,paid_at),
    FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE scan_handoffs (
    id CHAR(36) PRIMARY KEY,
    shop_id CHAR(36) NOT NULL,
    token_hash BINARY(32) NOT NULL UNIQUE,
    expires_at DATETIME(6) NOT NULL,
    KEY scan_expiry (expires_at),
    FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
