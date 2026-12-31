package me.chetqn.printdrop.entity;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public final class Asset {
    private Asset() {}
    public enum Purpose {
        FORM, QR, SCAN, ACK,
        // Older attachments must still be readable by the cleanup worker.
        PROOF
    }
    public record Plan(@NotNull Purpose purpose, @Valid @NotNull OrderFile file) {}
    public record Claim(@NotNull @Size(min=36,max=36) String id, @NotNull @Size(min=43,max=43) String token) {}
    public record Note(String slot, String name, String contentType, long sizeBytes, int pageCount) {}
    public record Pending(String id, String shop, Purpose purpose, OrderFile file, boolean verified) {
        public OrderFile.Stored stored() { return new OrderFile.Stored("attachments/" + id, file); }
    }
}
