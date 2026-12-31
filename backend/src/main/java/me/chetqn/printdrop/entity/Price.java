package me.chetqn.printdrop.entity;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import static me.chetqn.printdrop.entity.OrderFile.Color;
import static me.chetqn.printdrop.entity.OrderFile.Sides;

// Amounts are integer paise throughout, including the wire format.
public final class Price {
    private Price() {}
    public enum Basis { PAGE, SHEET }
    public enum Service { SPIRAL, STAPLE, LAMINATION }
    public enum Unit { COPY, DOCUMENT, ORDER }
    public enum Approval { UNCHANGED, CUSTOMER, COUNTER }
    public record Rate(@NotNull Shop.Paper paper, @NotNull Color color, @NotNull Sides sides,
                       @NotNull Basis basis, @Min(1) @Max(99) int fromCopies,
                       @JsonProperty(required = true) @Min(0) @Max(1000000) long price) {}
    public record Extra(@NotNull Service service, @NotNull Unit unit, @Min(0) @Max(10000000) long price) {}
    public record Card(@NotNull @Size(max = 64) List<@NotNull @Valid Rate> rates,
                       @NotNull @Size(max = 3) List<@NotNull @Valid Extra> extras,
                       @Min(0) @Max(10000000) Long urgentFee, @Min(0) @Max(10000000) long formFee,
                       Boolean paused) {
        // Existing shop_services JSON predates the pause flag.
        public Card { paused = Boolean.TRUE.equals(paused); }
        public Card(List<Rate> rates, List<Extra> extras, Long urgentFee, long formFee) {
            this(rates, extras, urgentFee, formFee, false);
        }
        public static final Card EMPTY = new Card(List.of(), List.of(), null, 0);

        public Card published() {
            return paused ? new Card(List.of(), List.of(), null, formFee) : this;
        }
    }
    public record Published(long version, Card card) {}
    public record Settings(long version, @NotNull @Valid Card card,
                           @Pattern(regexp = "[a-zA-Z0-9._-]{2,95}@[a-zA-Z0-9.-]{2,32}") String upiId,
                           boolean hasQr) {}
    public record Options(long version, boolean urgent,
                          @NotNull @Size(max = 5) Map<String,@NotNull @Size(max = 3) List<@NotNull Service>> extras,
                          @Pattern(regexp = "[6-9][0-9]{9}") String contact) {
        public static final Options BASIC = new Options(0, false, Map.of(), null);
    }
    public record Line(String id, List<String> files, String label, int quantity, long unitPrice,
                       long amount, boolean available, String reason) {}
    public record Estimate(List<Line> lines, long total, boolean priced) {}
    public record Edit(@NotNull @Size(max = 120) String id, boolean available,
                       @NotNull @Min(0) @Max(1000000000) Long amount, @Size(max = 160) String reason) {}
    public record Review(@NotNull @Size(max = 24) List<@NotNull @Valid Edit> edits, @Size(max = 240) String reason) {}
    public record Decision(@NotNull @Pattern(regexp = "[a-f0-9-]{36}") String revisionId) {}
    public record Quote(Estimate estimate, Estimate revised, String revisionId, String reason,
                        Approval approval, Instant approvedAt, boolean urgent, Instant readyAt) {
        public boolean waiting() { return revised != null && approval == null; }
        public Estimate current() { return revised == null ? estimate : revised; }
        public Bill receipt() {
            return new Bill(Breakdown.of(estimate), Breakdown.of(revised), revisionId, reason,
                    approval, approvedAt, urgent, readyAt);
        }
    }
    // Public receipts deliberately omit internal line identifiers and document references.
    public record Item(String label, int quantity, long unitPrice, long amount, boolean available, String reason) {}
    public record Breakdown(List<Item> lines, long total, boolean priced) {
        static Breakdown of(Estimate estimate) {
            if (estimate == null) return null;
            return new Breakdown(estimate.lines().stream().map(l -> new Item(l.label(), l.quantity(),
                    l.unitPrice(), l.amount(), l.available(), l.reason())).toList(), estimate.total(), estimate.priced());
        }
    }
    public record Bill(Breakdown estimate, Breakdown revised, String revisionId, String reason,
                       Approval approval, Instant approvedAt, boolean urgent, Instant readyAt) {}
    public record Flags(boolean urgent, boolean awaitingApproval, Instant readyAt, Long total, String method, List<Service> services) {}
}
