package me.chetqn.printdrop.entity;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import me.chetqn.printdrop.dto.Responses.Counter;
import me.chetqn.printdrop.entity.Asset.Claim;

public final class Application {
    private Application() {}

    public enum Status {
        NEW, CHECKING, NEEDS_DOCUMENT, PREPARED, REVIEW, APPROVED, SUBMITTED,
        COMPLETED, CANCELLED, REJECTED, EXPIRED;
        public boolean closed() {
            return this == COMPLETED || this == CANCELLED || this == REJECTED || this == EXPIRED;
        }
    }
    public record Fees(@Min(0) @Max(100000000) long portal, boolean portalPaid,
                       @Min(0) @Max(100000000) long shop, @Min(0) @Max(100000000) long extras,
                       @Size(max=150) String extrasNote) {
        public long payable() { return (portalPaid ? 0 : portal) + shop + extras; }
    }
    public sealed interface Submission permits Submit, PdfSubmit {
        String formId();
        String version();
        long pricingVersion();
        boolean consent();
        boolean portalPaid();
    }
    // The checklist flow sends one verified PDF. It has no fields for personal answers.
    public record PdfSubmit(@NotBlank @Size(max=70) String formId, @NotBlank @Size(max=64) String version,
                            long pricingVersion, @NotNull @Valid Claim pdf,
                            boolean consent, boolean portalPaid) implements Submission {}
    public record Submit(@NotBlank @Size(max=70) String formId, @NotBlank @Size(max=64) String version,
                         long pricingVersion, @NotBlank @Size(max=100) String applicant,
                         @NotNull @Size(max=16) Map<Form.Key,@NotBlank @Size(max=300) String> answers,
                         @NotNull @Size(max=16) Map<@Pattern(regexp="[a-z][a-z0-9-]{0,47}") String,
                                @Valid @NotNull Claim> documents,
                         @Size(max=500) String notes, boolean consent, boolean portalPaid) implements Submission {}
    public record Update(@NotNull Status status, @NotNull Instant expectedAt,
                         @Size(max=48) String slot, @Size(max=500) String note,
                         @Valid Fees fees, @Size(max=100) String reference,
                         @Valid Asset.Claim acknowledgement, @Size(max=100) String applicant,
                         @Size(max=16) Map<Form.Key,@NotBlank @Size(max=300) String> answers) {}
    public record Decision(@NotNull Instant expectedAt, @Size(max=500) String note) {}
    public record Replacement(@NotNull Instant expectedAt, @NotBlank @Size(max=48) String slot,
                              @NotNull @Valid Asset.Claim document) {}
    public record Details(String applicant, Map<Form.Key,String> answers, String notes, String requestedSlot,
                          String message, String reference, String originalName, Map<Form.Key,String> originalAnswers) {
        public static Details documentsOnly() {
            return new Details(null, Map.of(), null, null, null, null, null, Map.of());
        }

        // Earlier applications always had a required applicant name and individually labelled files.
        public boolean pdfOnly() { return originalName == null; }
    }
    public record Event(Status status, Instant at, String actor) {}
    public record Record(String id, String shop, String code, Form.Definition form, Status status,
                         Details details, Fees fees, List<Event> events, Instant createdAt,
                         Instant changedAt, Instant cleanupAt, Instant clearedAt) {
        public boolean overdue(Instant now) { return cleanupAt != null && !now.isBefore(cleanupAt); }
        public Status current(Instant now) {
            return !status.closed() && overdue(now) ? Status.EXPIRED : status;
        }
    }
    public record Summary(String id, String code, String applicant, String form, String post, Instant deadline,
                          Status status, int documents, Instant changedAt, Instant createdAt, Instant cleanupAt) {}
    public record View(String id, Counter shop, String code, Form.Definition form, Status status, Details details,
                       List<Asset.Note> documents, Fees fees, long payable, List<Event> events,
                       Instant createdAt, Instant changedAt, Instant cleanupAt, Instant clearedAt,
                       boolean acknowledgement, Payment.Receipt payment, int maxFileMB) {}
}
