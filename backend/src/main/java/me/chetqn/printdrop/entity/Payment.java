package me.chetqn.printdrop.entity;

import java.time.Instant;
import jakarta.validation.constraints.*;

public final class Payment {
    private Payment() {}
    public enum Method { UPI, CASH }
    public record Confirm(@NotNull Method method, @NotNull @Min(0) Long amount,
                          @Pattern(regexp="[A-Za-z0-9-]{4,48}") String reference) {}
    public record Adjustment(@NotBlank @Size(max=200) String note) {}
    public record Receipt(long amount, Method method, Instant paidAt, String confirmedBy,
                          String upiId, boolean hasQr, String adjustment) {}
    public record Day(int prints, int forms, int collected, int ready, long cash, long upi,
                      long pending, int unpaid, int adjustments) {}
}
