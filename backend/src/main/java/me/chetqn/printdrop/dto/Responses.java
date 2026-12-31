package me.chetqn.printdrop.dto;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonUnwrapped;
import me.chetqn.printdrop.config.PrintDropProperties.StorageProvider;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Payment;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.entity.Status;

public final class Responses {
    private Responses() {}

    public record Error(String message) {}
    public record Session(Member member, String csrfToken) {}
    public record Member(String name, Shop.Role role, Shop shop, String shopOrigin, String restriction, Shop.Intake intake) {}
    public record Staff(String id, String accountId) {}
    public record Availability(boolean uploadsPaused, boolean readsPaused) {}
    public record PublicShop(@JsonUnwrapped Shop shop, boolean uploadsPaused, Price.Published pricing) {}
    public record QueueCounts(long prints, long forms) {}
    public record Handoff(String token, Instant expiresAt) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Meter(long limit, long percent, Long used) {}
    public record Storage(Meter bytes, Meter classA, Meter classB, Instant resetsAt,
                          boolean uploadsPaused, boolean readsPaused, boolean manualPause,
                          boolean configuredPause, boolean canManage, StorageProvider provider, String accountId) {}

    public record Target(String fileId, String url, Map<String, String> headers) {}
    public record UploadPlan(String jobId, String uploadToken, List<Target> uploads) {}
    public record Submitted(String trackingToken) {}
    public record Download(String url) {}
    public record Event(Status status, Instant at) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Summary(String id, String code, Status status, Instant createdAt, int fileCount,
                          List<Event> events, String reason, Instant expiresAt, Price.Flags flags,
                          List<String> fileNames) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Job(String id, String code, Status status, Instant createdAt, List<OrderFile> files,
                      List<Event> events, String reason, Instant expiresAt, Instant deletedAt,
                      Price.Quote quote, Payment.Receipt payment, String contact) {}

    // A tracking URL is a receipt only. Never serialize the internal job or its files here.
    public record Counter(String name, String address, String slug) {}
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Tracking(Counter shop, String code, Status status, Instant createdAt,
                           List<Event> events, String reason, Instant expiresAt, Instant deletedAt,
                           Price.Bill quote, Payment.Receipt payment) {}
}
