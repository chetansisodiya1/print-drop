package me.chetqn.printdrop.entity;

import java.time.Instant;

public record PrintJob(String id, String shopId, String code, Status status, int fileCount,
                       Instant uploadDeadline, Instant submittedAt, Instant expiresAt,
                       String reason, Instant deletedAt, byte[] completionHash) {
    public enum Actor { CUSTOMER, SHOP, SYSTEM }

    public boolean overdue(Instant now) {
        return expiresAt != null && !now.isBefore(expiresAt);
    }
}
