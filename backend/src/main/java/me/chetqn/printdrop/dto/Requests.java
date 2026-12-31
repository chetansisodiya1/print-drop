package me.chetqn.printdrop.dto;

import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.entity.Asset;
import me.chetqn.printdrop.entity.Status;

public final class Requests {
    private Requests() {}

    public enum QueueView { ALL, ACTIVE, HISTORY }

    public record Submit(@NotNull @Size(min = 1, max = 5) List<@Valid @NotNull OrderFile> files,
                         @Valid Price.Options options) {}
    public record Services(@NotNull @Valid Price.Settings settings, @Valid Asset.Claim qr, boolean removeQr,
                           Boolean confirmFreeRates) {
        public Services(Price.Settings settings, Asset.Claim qr, boolean removeQr) {
            this(settings, qr, removeQr, false);
        }
    }
    public record Eta(java.time.Instant readyAt) {}
    public record StoragePause(@NotNull Boolean paused) {}
    public record Complete(@NotNull @Size(max = 128) String uploadToken) {}
    public record Change(@NotNull Status status, @Size(max = 160) @Pattern(regexp = "[\\P{Cc}\\n\\r\\t]*") String reason) {}
    public record Staff(@NotNull @Pattern(regexp = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}") String accountId) {}
}
