package me.chetqn.printdrop;

import static me.chetqn.printdrop.ApiClient.HTTP;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.Executors;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.repository.StorageRepository;
import me.chetqn.printdrop.service.CleanupService;
import me.chetqn.printdrop.storage.DocumentStore;
import org.junit.jupiter.api.AutoClose;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.security.web.SecurityFilterChain;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.databind.JsonNode;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "printdrop.cleanup-delay=1h")
@ActiveProfiles("local")
@DirtiesContext
class PrintDropIT {
    @AutoClose static final TestServices SERVICES = new TestServices();

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry props) {
        SERVICES.configure(props);
    }

    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired CleanupService cleanup;
    @Autowired StorageRepository storage;
    @Autowired SecurityFilterChain filters;
    @MockitoSpyBean Clock clock;
    @MockitoSpyBean DocumentStore store;
    ApiClient guest;
    ApiClient owner;
    Shop shop;
    String submitPath;

    @BeforeEach
    void setUp() {
        TestServices.resetRateLimits(filters);
        // Restore real reservations after tests that simulate a nearly full deployment.
        db.sql("""
                UPDATE storage_usage SET period_start = DATE_FORMAT(UTC_DATE(), '%Y-%m-01'),
                  class_a = 0, class_b = 0, uploads_paused = FALSE,
                  reserved_bytes = (SELECT COALESCE(SUM(f.size_bytes), 0)
                    FROM job_files f JOIN print_jobs j ON j.id = f.job_id WHERE j.deleted_at IS NULL)
                """).update();
        guest = new ApiClient(port);
        owner = new ApiClient(port);
        var user = owner.login(SERVICES.issuer, uuid());
        assertThat(user.get("role").asString()).isEqualTo("OWNER");
        assertThat(user.get("shop").isNull()).isTrue();
        shop = new Shop("shop-" + uuid(), "Green Park Xerox", "Delhi, India", true,
                List.of(Shop.Paper.A4, Shop.Paper.A3), true, true, 5, 20);
        submitPath = "/api/public/shops/" + shop.slug() + "/jobs";
        owner.request("POST", "/api/shop", shop, 201);
    }

    @Test
    void fullOrderAndPrivateSingleUseUpload() throws Exception {
        var pdf = example("Project.pdf", "application/pdf", 5, "3,1-2");
        var photo = example("Hills.jpg", "image/jpeg", 1, "");
        String key = uuid();
        var body = Map.of("files", List.of(pdf, photo));
        var plan = plan(body, key);
        assertThat(plan.uploads()).hasSize(2);
        assertThat(owner.get("/api/shop/jobs", 200)).isEmpty();
        String path = "/api/shop/jobs/" + plan.jobId();
        owner.get(path, 404);

        var first = plan.uploads().getFirst();
        assertThat(first.fileId()).isEqualTo(pdf.id());
        assertThat(first.url()).doesNotContain(pdf.name());
        put(first, bytes(pdf), 200);
        put(first, bytes(pdf), 412);
        complete(plan, key, 409);
        var retry = plan(body, key);
        assertThat(retry.jobId()).isEqualTo(plan.jobId());
        assertThat(retry.uploadToken()).isEqualTo(plan.uploadToken());
        assertThat(retry.uploads()).hasSize(1);
        put(retry.uploads().getFirst(), bytes(photo), 200);
        String token = complete(retry, key, 200).get("trackingToken").asString();
        assertThat(complete(plan, key, 200).get("trackingToken").asString()).isEqualTo(token);
        assertThat(plan(body, key).uploads()).isEmpty();
        complete(plan, uuid(), 409);

        var receipt = guest.get("/api/public/track/" + token, 200);
        assertThat(receipt.get("status").asString()).isEqualTo("SUBMITTED");
        assertThat(receipt.toString()).doesNotContain("files", "id\"", "url", "uploadToken", pdf.name(),
                pdf.id(), plan.jobId(), "storage", token);
        assertThat(receipt.at("/shop/slug").asString()).isEqualTo(shop.slug());
        guest.get("/api/public/track/" + receipt.get("code").asString(), 404);
        var queue = owner.get("/api/shop/jobs?view=ACTIVE", 200);
        assertThat(queue).hasSize(1);
        assertThat(queue.at("/0/fileNames/0").asString()).isEqualTo(pdf.name());
        assertThat(queue.at("/0/fileNames/1").asString()).isEqualTo(photo.name());
        assertThat(queue.at("/0/events")).hasSize(1);
        assertThat(queue.toString()).doesNotContain("storage", "url", pdf.id(), token);
        assertThat(owner.get("/api/shop/queue-counts", 200).get("prints").asInt()).isEqualTo(1);
        var detail = owner.get(path, 200);
        assertThat(detail.at("/files/0/pageRange").asString()).isEqualTo("3,1-2");
        assertThat(detail.at("/files/0/copies").asInt()).isEqualTo(2);
        assertThat(detail.at("/files/1/id").asString()).isEqualTo(photo.id());
        assertThat(detail.get("createdAt").asString()).endsWith("Z");
        String download = path + "/files/" + pdf.id() + "/download-link";
        owner.request("POST", download, null, 410);
        change(path, "PRINTING", 409);
        change(path, "COLLECTED", 409);
        var accepted = change(path, "ACCEPTED", 200);
        change(path, "ACCEPTED", 409);
        change(path, "READY_FOR_PICKUP", 409);
        change(path, "COLLECTED", 409);
        change(path, "EXPIRED", 409);
        assertThat(accepted.has("expiresAt")).isTrue();
        guest.request("POST", "/api/public/track/" + token + "/cancel", null, 409);
        var link = owner.request("POST", download, null, 200).get("url").asString();
        var response = HTTP.send(HttpRequest.newBuilder(URI.create(link)).build(), HttpResponse.BodyHandlers.ofByteArray());
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body()).isEqualTo(bytes(pdf));
        assertThat(response.headers().firstValue("Cache-Control").orElseThrow()).contains("no-store");
        URI unsigned = URI.create(link.split("[?]")[0]);
        assertThat(HTTP.send(HttpRequest.newBuilder(unsigned).build(), HttpResponse.BodyHandlers.discarding())
                .statusCode()).isEqualTo(403);
        assertThat(change(path, "PRINTING", 200).has("expiresAt")).isTrue();
        change(path, "COLLECTED", 409);
        owner.request("POST", download, null, 200);
        var ready = change(path, "READY_FOR_PICKUP", 200);
        owner.request("POST", download, null, 410);
        assertThat(guest.get("/api/public/track/" + token, 200).get("expiresAt")).isEqualTo(ready.get("expiresAt"));
        change(path, "COLLECTED", 200);
        change(path, "COLLECTED", 409);
        change(path, "ACCEPTED", 409);
        owner.request("POST", download, null, 410);
        var closed = guest.get("/api/public/track/" + token, 200);
        assertThat(closed.get("events")).hasSize(5);
        var history = owner.get("/api/shop/jobs?view=HISTORY", 200);
        assertThat(history.at("/0/fileNames")).isEmpty();
        assertThat(history.at("/0/events")).hasSize(5);
        assertThat(owner.get("/api/shop/queue-counts", 200).get("prints").asInt()).isZero();
        assertThat(closed.at("/events/0/status").asString()).isEqualTo("SUBMITTED");
        assertThat(closed.at("/events/1/status").asString()).isEqualTo("ACCEPTED");
        assertThat(closed.at("/events/2/status").asString()).isEqualTo("PRINTING");
        assertThat(closed.at("/events/3/status").asString()).isEqualTo("READY_FOR_PICKUP");
        assertThat(closed.at("/events/4/status").asString()).isEqualTo("COLLECTED");
        assertThat(closed.has("expiresAt")).isFalse();
        assertThat(closed.get("status").asString()).isEqualTo("COLLECTED");
        assertThat(owner.get("/api/shop/jobs?view=ACTIVE", 200)).isEmpty();
        assertThat(owner.get("/api/shop/jobs?view=HISTORY", 200)).hasSize(1);
        assertThat(owner.get("/api/shop/jobs", 200)).hasSize(1);
    }

    @Test
    void sessionStateNonceCsrfAndLogout() {
        assertThat(guest.get("/api/session", 200).get("member").isNull()).isTrue();
        guest.get("/api/shop/jobs", 401);
        String callback = SERVICES.issuer.authorize(guest.beginLogin(), uuid(), false);
        assertThat(guest.redirect(callback + "wrong")).isEqualTo("/sign-in?error=1");
        assertThat(guest.redirect(SERVICES.issuer.authorize(guest.beginLogin(), uuid(), true))).isEqualTo("/sign-in?error=1");
        guest.get("/api/shop/jobs", 401);
        var good = SERVICES.issuer.authorize(guest.beginLogin(), uuid(), false);
        assertThat(guest.redirect(good)).isEqualTo("/dashboard");
        assertThat(guest.redirect(good)).isEqualTo("/sign-in?error=1");

        var forged = owner.send("PUT", "/api/shop", shop, Map.of("Origin", "https://untrusted.example"));
        assertThat(forged.statusCode()).isEqualTo(403);
        String csrf = owner.csrf;
        owner.csrf = "";
        owner.request("PUT", "/api/shop", shop, 403);
        owner.request("POST", "/api/logout", null, 403);
        owner.csrf = csrf;
        String previous = owner.cookie;
        owner.request("POST", "/api/logout", null, 204);
        owner.cookie = previous;
        owner.get("/api/shop/jobs", 401);
        assertThat(owner.get("/api/session", 200).get("member").isNull()).isTrue();
    }

    @Test
    void membershipRevocationAndCrossShopIsolation() throws Exception {
        var order = submitted();
        String path = "/api/shop/jobs/" + order.id();
        var other = new ApiClient(port);
        other.login(SERVICES.issuer, uuid());
        other.get(path, 403);
        other.request("POST", "/api/shop", shop, 409);
        var otherShop = new Shop("other-" + uuid(), "Another shop", "Another address", true,
                List.of(Shop.Paper.A4), true, false, 1, 10);
        other.request("POST", "/api/shop", otherShop, 201);
        assertThat(other.get("/api/shop/jobs", 200)).isEmpty();
        other.get(path, 404);
        other.request("PATCH", path + "/status", Map.of("status", "ACCEPTED"), 404);
        owner.request("PUT", "/api/shop", otherShop, 409);
        owner.request("POST", "/api/shop", otherShop, 409);

        String account = uuid();
        var input = Map.of("accountId", account);
        String member = owner.request("POST", "/api/shop/staff", input, 201).get("id").asString();
        owner.request("POST", "/api/shop/staff", input, 409);
        assertThat(owner.get("/api/shop/staff", 200)).hasSize(1);
        var staff = new ApiClient(port);
        assertThat(staff.login(SERVICES.issuer, account).get("role").asString()).isEqualTo("STAFF");
        staff.request("PUT", "/api/shop", shop, 403);
        staff.get("/api/shop/storage", 403);
        var availability = staff.get("/api/shop/availability", 200);
        assertThat(availability.size()).isEqualTo(2);
        assertThat(availability.get("uploadsPaused").asBoolean()).isFalse();
        assertThat(availability.get("readsPaused").asBoolean()).isFalse();
        staff.request("PUT", "/api/shop/storage/pause", Map.of("paused", true), 403);
        staff.request("POST", "/api/shop/staff", Map.of("accountId", uuid()), 403);
        staff.request("PATCH", path + "/status", Map.of("status", "ACCEPTED"), 200);
        String download = path + "/files/" + order.file().id() + "/download-link";
        other.request("POST", download, null, 404);
        staff.request("POST", path + "/files/other/download-link", null, 404);
        staff.request("POST", download, null, 200);
        String remove = "/api/shop/staff/" + member;
        other.request("DELETE", remove, null, 404);
        owner.request("DELETE", remove, null, 204);
        staff.request("POST", download, null, 403);
        staff.get(path, 403);
        assertThat(owner.get(path, 200).get("status").asString()).isEqualTo("ACCEPTED");
    }

    @Test
    void conflictingPlansInvalidInputAndShopPausedDuringUpload() throws Exception {
        var file = example("Poster.png", "image/png", 1, "");
        var body = Map.of("files", List.of(file));
        guest.request("POST", submitPath, body, 400);
        guest.post(submitPath, body, "short", 400);
        guest.post(submitPath, Map.of("files", List.of(file, file)), uuid(), 400);
        guest.post(submitPath, Map.of("files", List.of()), uuid(), 400);
        guest.post(submitPath, Map.of("files", List.of(file), "status", "ACCEPTED"), uuid(), 400);
        ObjectNode changed = ApiClient.JSON.valueToTree(file);
        changed.put("copies", 100);
        guest.post(submitPath, Map.of("files", List.of(changed)), uuid(), 400);
        guest.post(submitPath, Map.of("files", List.of(example("Poster.png", "image/png", 2, ""))), uuid(), 400);
        guest.post(submitPath, "A".repeat(33000), uuid(), 413);
        var key = uuid();
        var draft = plan(body, key);
        guest.post(submitPath, Map.of("files", List.of(example("Hills.jpg", "image/jpeg", 1, ""))), key, 409);
        guest.post("/api/public/jobs/" + draft.jobId() + "/complete-upload",
                Map.of("uploadToken", "incorrect"), uuid(), 404);
        put(draft.uploads().getFirst(), bytes(file), 200);
        var paused = new Shop(shop.slug(), shop.name(), shop.address(), false, shop.sizes(), true, true, 5, 20);
        owner.request("PUT", "/api/shop", paused, 200);
        assertThat(guest.get("/api/public/shops/" + shop.slug(), 200).get("open").asBoolean()).isFalse();
        guest.post(submitPath, body, uuid(), 409);
        complete(draft, key, 409);
        assertThat(owner.get("/api/shop/jobs", 200)).isEmpty();
        owner.request("PUT", "/api/shop", shop, 200);
        complete(draft, key, 200);
    }

    @Test
    void rejectionRequiresAReasonAndCanNeverBePrinted() throws Exception {
        var order = submitted();
        String path = "/api/shop/jobs/" + order.id();
        change(path, "CANCELLED", 409);
        change(path, "EXPIRED", 409);
        change(path, "REJECTED", 400);
        owner.request("PATCH", path + "/status", Map.of("status", "REJECTED", "reason", "   "), 400);
        owner.request("PATCH", path + "/status", Map.of("status", "REJECTED", "reason", "  No\nA4  "), 200);
        change(path, "ACCEPTED", 409);
        String track = "/api/public/track/" + order.token();
        var rejected = guest.get(track, 200);
        assertThat(rejected.get("reason").asString()).isEqualTo("No A4");
        guest.request("POST", track + "/cancel", null, 409);
        owner.request("POST", path + "/files/" + order.file().id() + "/download-link", null, 410);
        String key = storageKey(order.id());
        Instant due = Instant.parse(rejected.at("/events/1/at").asString()).plus(Duration.ofMinutes(30));
        doReturn(due.minusSeconds(1)).when(clock).instant();
        cleanup.run();
        assertThat(store.exists(key)).isTrue();
        doReturn(due).when(clock).instant();
        cleanup.run();
        assertThat(store.exists(key)).isFalse();
        assertThat(guest.get(track, 200).get("reason").asString()).isEqualTo("No A4");
    }

    @Test
    void concurrentAcceptAndCancelHaveASingleWinner() throws Exception {
        var order = submitted();
        String path = "/api/shop/jobs/" + order.id();
        String track = "/api/public/track/" + order.token();
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var accept = pool.submit(() -> {
                start.await();
                return owner.send("PATCH", path + "/status", Map.of("status", "ACCEPTED"), Map.of()).statusCode();
            });
            var cancel = pool.submit(() -> {
                start.await();
                return guest.send("POST", track + "/cancel", null, Map.of()).statusCode();
            });
            assertThat(List.of(accept.get(), cancel.get())).containsExactlyInAnyOrder(200, 409);
        }
        var receipt = guest.get(track, 200);
        assertThat(receipt.get("events")).hasSize(2);
        assertThat(receipt.get("status").asString()).isIn("CANCELLED", "ACCEPTED");
        assertThat(owner.get(path, 200).get("status")).isEqualTo(receipt.get("status"));
    }

    private record Order(String id, String token, OrderFile file) {}

    private Order submitted() throws Exception {
        var file = example("Poster.png", "image/png", 1, "");
        String key = uuid();
        var plan = plan(Map.of("files", List.of(file)), key);
        put(plan.uploads().getFirst(), bytes(file), 200);
        String token = complete(plan, key, 200).get("trackingToken").asString();
        return new Order(plan.jobId(), token, file);
    }

    @Test
    void oneHourRetentionStartsAtCollectionEvenAfterALongWaitForPickup() throws Exception {
        var order = submitted();
        String path = "/api/shop/jobs/" + order.id();
        String key = storageKey(order.id());
        String download = path + "/files/" + order.file().id() + "/download-link";
        change(path, "ACCEPTED", 200);
        change(path, "PRINTING", 200);
        var ready = change(path, "READY_FOR_PICKUP", 200);
        var handover = Instant.parse(ready.get("expiresAt").asString()).minusSeconds(1);
        doReturn(handover).when(clock).instant();
        cleanup.run();
        assertThat(store.exists(key)).isTrue();
        owner.request("POST", download, null, 410);
        var collected = change(path, "COLLECTED", 200);
        assertThat(collected.has("expiresAt")).isFalse();
        owner.request("POST", download, null, 410);

        var due = handover.plus(Duration.ofHours(1));
        doReturn(due.minusSeconds(1)).when(clock).instant();
        cleanup.run();
        assertThat(store.exists(key)).isTrue();
        assertThat(owner.get(path, 200).has("deletedAt")).isFalse();
        doReturn(due).when(clock).instant();
        cleanup.run();
        assertThat(store.exists(key)).isFalse();
        var history = owner.get(path, 200);
        assertThat(Instant.parse(history.get("deletedAt").asString())).isEqualTo(due);
        assertThat(history.get("events")).isEqualTo(collected.get("events"));
        assertThat(history.get("files")).hasSize(1);
        assertThat(guest.get("/api/public/track/" + order.token(), 200).get("status").asString())
                .isEqualTo("COLLECTED");
    }

    @Test
    void readyDeadlineAndRetentionSurviveLateCleanup() throws Exception {
        var order = submitted();
        String path = "/api/shop/jobs/" + order.id();
        String track = "/api/public/track/" + order.token();
        String key = storageKey(order.id());
        String download = path + "/files/" + order.file().id() + "/download-link";
        change(path, "ACCEPTED", 200);
        change(path, "PRINTING", 200);
        var now = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS).plusSeconds(60);
        doReturn(now).when(clock).instant();
        var ready = change(path, "READY_FOR_PICKUP", 200);
        Instant deadline = now.plus(Duration.ofHours(2));
        assertThat(ready.get("expiresAt").asString()).isEqualTo(deadline.toString());
        doReturn(deadline.minusSeconds(1)).when(clock).instant();
        cleanup.run();
        assertThat(guest.get(track, 200).get("status").asString()).isEqualTo("READY_FOR_PICKUP");
        assertThat(owner.get("/api/shop/jobs?view=ACTIVE", 200)).hasSize(1);
        owner.request("POST", download, null, 410);

        doReturn(deadline).when(clock).instant();
        change(path, "COLLECTED", 409);
        owner.request("POST", download, null, 410);
        assertThat(guest.get(track, 200).get("status").asString()).isEqualTo("EXPIRED");
        assertThat(owner.get("/api/shop/jobs?view=ACTIVE", 200)).isEmpty();
        assertThat(owner.get("/api/shop/jobs?view=HISTORY", 200).at("/0/status").asString()).isEqualTo("EXPIRED");
        assertThat(store.exists(key)).isTrue();
        assertThat(owner.get(path, 200).at("/events/4/at").asString()).isEqualTo(deadline.toString());

        doReturn(deadline.plusSeconds(480)).when(clock).instant();
        cleanup.run();
        cleanup.run();
        assertThat(store.exists(key)).isFalse();
        var history = owner.get(path, 200);
        assertThat(history.has("deletedAt")).isTrue();
        assertThat(history.at("/events/4/at").asString()).isEqualTo(deadline.toString());
        assertThat(history.get("files")).hasSize(1);
        assertThat(guest.get(track, 200).get("events")).hasSize(5);
    }

    @Test
    void deletionFailureRetriesWithoutLosingHistory() throws Exception {
        var order = submitted();
        String track = "/api/public/track/" + order.token();
        String path = "/api/shop/jobs/" + order.id();
        var cancelled = guest.request("POST", track + "/cancel", null, 200);
        assertThat(cancelled.get("status").asString()).isEqualTo("CANCELLED");
        String key = storageKey(order.id());
        Instant due = Instant.parse(cancelled.at("/events/1/at").asString()).plus(Duration.ofMinutes(30));
        doReturn(due.minusSeconds(1)).when(clock).instant();
        cleanup.run();
        assertThat(store.exists(key)).isTrue();
        doReturn(due).when(clock).instant();
        doThrow(ApiException.unavailable()).doCallRealMethod().when(store).delete(key);
        cleanup.run();
        cleanup.run();
        assertThat(store.exists(key)).isTrue();
        assertThat(owner.get(path, 200).has("deletedAt")).isFalse();
        long pending = storage.usage(false).bytes();
        doReturn(due.plusSeconds(301)).when(clock).instant();
        cleanup.run();
        cleanup.run();
        assertThat(storage.usage(false).bytes()).isEqualTo(pending - order.file().sizeBytes());
        assertThat(store.exists(key)).isFalse();
        assertThat(owner.get(path, 200).has("deletedAt")).isTrue();
        assertThat(guest.get(track, 200).get("status").asString()).isEqualTo("CANCELLED");
    }

    @Test
    void overlappingCleanupWorkersReleaseTheBytesOnlyOnceAfterALeaseExpires() throws Exception {
        var order = submitted();
        String key = storageKey(order.id());
        var cancelled = guest.request("POST", "/api/public/track/" + order.token() + "/cancel", null, 200);
        var due = Instant.parse(cancelled.at("/events/1/at").asString()).plus(Duration.ofMinutes(30));
        doReturn(due).when(clock).instant();
        var firstStarted = new CountDownLatch(1);
        var letFirstFinish = new CountDownLatch(1);
        doAnswer(call -> {
            firstStarted.countDown();
            if (!letFirstFinish.await(15, TimeUnit.SECONDS)) throw new AssertionError("Cleanup test timed out");
            return call.callRealMethod();
        }).doCallRealMethod().when(store).delete(key);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = pool.submit(cleanup::run);
            long afterRetry;
            try {
                assertThat(firstStarted.await(10, TimeUnit.SECONDS)).isTrue();
                doReturn(due.plusSeconds(301)).when(clock).instant();
                cleanup.run();
                assertThat(store.exists(key)).isFalse();
                afterRetry = storage.usage(false).bytes();
            } finally {
                letFirstFinish.countDown();
            }
            first.get(10, TimeUnit.SECONDS);
            assertThat(storage.usage(false).bytes()).isEqualTo(afterRetry);
            assertThat(afterRetry).isEqualTo(db.sql("""
                    SELECT COALESCE(SUM(f.size_bytes), 0)
                    FROM job_files f JOIN print_jobs j ON j.id = f.job_id WHERE j.deleted_at IS NULL
                    """).query(Long.class).single());
        }
    }

    @Test
    void abandonedDraftIsNeverPublishedAndIsRemovedWithItsObject() throws Exception {
        var file = example("Hills.jpg", "image/jpeg", 1, "");
        var request = Map.of("files", List.of(file));
        var idempotency = uuid();
        var plan = plan(request, idempotency);
        var key = storageKey(plan.jobId());
        put(plan.uploads().getFirst(), bytes(file), 200);
        doReturn(Instant.now().plusSeconds(1900)).when(clock).instant();
        complete(plan, idempotency, 410);
        guest.post(submitPath, request, idempotency, 410);
        doReturn(Instant.now().plusSeconds(2800)).when(clock).instant();
        cleanup.run();
        assertThat(store.exists(key)).isFalse();
        assertThat(db.sql("SELECT COUNT(*) FROM print_jobs WHERE id = ?").param(plan.jobId())
                .query(Integer.class).single()).isZero();
        assertThat(owner.get("/api/shop/jobs", 200)).isEmpty();
    }

    @Test
    void rejectsDisguisedFilesInvalidSizesAndUnsupportedPrintOptions() throws Exception {
        var pdf = example("Resume.pdf", "application/pdf", 2, "");
        var plan = plan(Map.of("files", List.of(pdf)), uuid());
        put(plan.uploads().getFirst(), bytes(pdf), 200);
        complete(plan, uuid(), 400);
        var png = example("Poster.png", "image/jpeg", 1, "");
        var disguised = plan(Map.of("files", List.of(png)), uuid());
        put(disguised.uploads().getFirst(), bytes(png), 200);
        complete(disguised, uuid(), 400);
        assertThat(owner.get("/api/shop/jobs", 200)).isEmpty();

        var valid = example("Poster.png", "image/png", 1, "");
        var target = plan(Map.of("files", List.of(valid)), uuid()).uploads().getFirst();
        put(target, new byte[]{1, 2}, 403);
        ObjectNode options = ApiClient.JSON.valueToTree(valid);
        options.put("sizeBytes", 20 * 1024 * 1024 + 1);
        guest.post(submitPath, Map.of("files", List.of(options)), uuid(), 413);
        options.put("sizeBytes", 10).put("paperSize", "Letter");
        guest.post(submitPath, Map.of("files", List.of(options)), uuid(), 409);
        options.put("paperSize", 0);
        guest.post(submitPath, Map.of("files", List.of(options)), uuid(), 400);
        options.put("paperSize", "A4").put("copies", 2.5);
        guest.post(submitPath, Map.of("files", List.of(options)), uuid(), 400);
    }

    @Test
    void simultaneousRetriesReserveAndSubmitOnlyOneJob() throws Exception {
        var pdf = example("Resume.pdf", "application/pdf", 3, "2,1");
        var request = Map.of("files", List.of(pdf));
        String key = uuid();
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = pool.submit(() -> { start.await(); return plan(request, key); });
            var second = pool.submit(() -> { start.await(); return plan(request, key); });
            var draft = first.get();
            assertThat(draft.jobId()).isEqualTo(second.get().jobId());
            put(draft.uploads().getFirst(), bytes(pdf), 200);
            var a = pool.submit(() -> { start.await(); return complete(draft, key, 200); });
            var b = pool.submit(() -> { start.await(); return complete(draft, key, 200); });
            assertThat(a.get()).isEqualTo(b.get());
        }
        var queue = owner.get("/api/shop/jobs", 200);
        assertThat(queue).hasSize(1);
        assertThat(queue.at("/0/events")).hasSize(1);
    }

    @Test
    void intakeRateLimitAppliesBeforeBodyParsing() {
        for (int i = 0; i < 20; i++) guest.post(submitPath, Map.of(), uuid(), 400);
        guest.post(submitPath, Map.of(), uuid(), 429);
    }

    @ParameterizedTest
    @ValueSource(strings = {"SUBMITTED", "ACCEPTED", "PRINTING", "READY_FOR_PICKUP"})
    void inactivityExpiresEveryActiveStatusAndDeletesOnFirstSweep(String status) throws Exception {
        Instant time = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        doReturn(time).when(clock).instant();
        var order = submitted();
        String path = "/api/shop/jobs/" + order.id();
        String track = "/api/public/track/" + order.token();
        String download = path + "/files/" + order.file().id() + "/download-link";
        String key = storageKey(order.id());
        var current = owner.get(path, 200);
        for (String next : List.of("ACCEPTED", "PRINTING", "READY_FOR_PICKUP")) {
            if (current.get("status").asString().equals(status)) break;
            time = time.plusSeconds(7000);
            doReturn(time).when(clock).instant();
            current = change(path, next, 200);
        }
        Instant deadline = time.plus(Duration.ofHours(2));
        assertThat(current.get("expiresAt").asString()).isEqualTo(deadline.toString());
        doReturn(deadline.minusSeconds(12)).when(clock).instant();
        if (status.equals("ACCEPTED") || status.equals("PRINTING")) {
            for (int i = 0; i < 2; i++) {
                String url = owner.request("POST", download, null, 200).get("url").asString();
                assertThat(URI.create(url).getQuery()).contains("X-Amz-Expires=12");
            }
        }
        change(path, status, 409);
        cleanup.run();
        assertThat(store.exists(key)).isTrue();
        assertThat(guest.get(track, 200).get("expiresAt")).isEqualTo(current.get("expiresAt"));
        assertThat(owner.get("/api/shop/jobs?view=ACTIVE", 200)).hasSize(1);

        doReturn(deadline).when(clock).instant();
        guest.request("POST", track + "/cancel", null, 409);
        change(path, switch (status) {
            case "SUBMITTED" -> "ACCEPTED";
            case "ACCEPTED" -> "PRINTING";
            case "PRINTING" -> "READY_FOR_PICKUP";
            default -> "COLLECTED";
        }, 409);
        owner.request("POST", download, null, 410);
        assertThat(owner.get("/api/shop/jobs?view=ACTIVE", 200)).isEmpty();
        assertThat(owner.get("/api/shop/jobs?view=HISTORY", 200).at("/0/status").asString()).isEqualTo("EXPIRED");
        var expired = guest.get(track, 200);
        assertThat(expired.get("status").asString()).isEqualTo("EXPIRED");
        assertThat(expired.has("expiresAt")).isFalse();
        assertThat(expired.get("events")).hasSize(current.get("events").size() + 1);
        cleanup.run();
        cleanup.run();
        assertThat(store.exists(key)).isFalse();
        var afterCleanup = guest.get(track, 200);
        assertThat(afterCleanup.get("events")).isEqualTo(expired.get("events"));
        assertThat(afterCleanup.get("deletedAt").asString()).isEqualTo(deadline.toString());
        var history = owner.get(path, 200);
        assertThat(history.get("deletedAt").asString()).isEqualTo(deadline.toString());
        assertThat(history.get("files")).hasSize(1);
    }

    @Test
    void countsEachIssuedLinkAndAttemptButReservesDraftBytesOnce() throws Exception {
        var file = example("Poster.png", "image/png", 1, "");
        var request = Map.of("files", List.of(file));
        String key = uuid();
        long bytes = storage.usage(false).bytes();
        var draft = plan(request, key);
        assertThat(storage.usage(false).bytes()).isEqualTo(bytes + file.sizeBytes());
        assertThat(storage.usage(false).classA()).isEqualTo(1);
        complete(draft, key, 409); // a failed GET still costs a request
        assertThat(storage.usage(false).classB()).isEqualTo(1);
        var retry = plan(request, key);
        assertThat(storage.usage(false).classA()).isEqualTo(2);
        assertThat(storage.usage(false).classB()).isEqualTo(2);
        put(retry.uploads().getFirst(), bytes(file), 200);
        assertThat(plan(request, key).uploads()).isEmpty();
        complete(draft, key, 200);
        assertThat(storage.usage(false).bytes()).isEqualTo(bytes + file.sizeBytes());
        assertThat(storage.usage(false).classA()).isEqualTo(2);
        assertThat(storage.usage(false).classB()).isEqualTo(4);
        var submitted = storage.usage(false);
        assertThat(plan(request, key).uploads()).isEmpty();
        complete(draft, key, 200);
        assertThat(storage.usage(false)).isEqualTo(submitted);
    }

    @Test
    void competingOrdersCannotOverbookTheLastBytesAndCleanupReopensIntake() throws Exception {
        var file = example("Poster.png", "image/png", 1, "");
        var request = Map.of("files", List.of(file));
        db.sql("UPDATE storage_usage SET reserved_bytes = ?").param(8_000_000_000L - file.sizeBytes()).update();
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var one = pool.submit(() -> {
                start.await();
                return guest.send("POST", submitPath, request, Map.of("Idempotency-Key", uuid())).statusCode();
            });
            var two = pool.submit(() -> {
                start.await();
                return guest.send("POST", submitPath, request, Map.of("Idempotency-Key", uuid())).statusCode();
            });
            assertThat(List.of(one.get(), two.get())).containsExactlyInAnyOrder(200, 429);
        }
        assertThat(storage.usage(false).bytes()).isEqualTo(8_000_000_000L);
        assertThat(storage.usage(false).classA()).isEqualTo(1);
        assertThat(db.sql("SELECT COUNT(*) FROM print_jobs j JOIN shops s ON j.shop_id = s.id WHERE s.slug = ?")
                .param(shop.slug()).query(Integer.class).single()).isOne();
        var stats = owner.get("/api/shop/storage", 200);
        assertThat(stats.at("/bytes/percent").asInt()).isEqualTo(80);
        assertThat(stats.at("/uploadsPaused").asBoolean()).isTrue();
        var front = guest.get("/api/public/shops/" + shop.slug(), 200);
        assertThat(front.get("uploadsPaused").asBoolean()).isTrue();
        assertThat(front.get("open").asBoolean()).isTrue();
        assertThat(front.toString()).doesNotContain("classA", "bytes", "limit", "classB");
        guest.post(submitPath, request, uuid(), 429);

        doReturn(Instant.now().plusSeconds(2800)).when(clock).instant();
        cleanup.run();
        assertThat(storage.usage(false).bytes()).isLessThan(8_000_000_000L);
        assertThat(guest.get("/api/public/shops/" + shop.slug(), 200).get("uploadsPaused").asBoolean()).isFalse();
        assertThat(plan(request, uuid()).uploads()).hasSize(1);
    }

    @Test
    void nearFullBatchIsRejectedBeforeSigningAndBeforeWritingAnyDraft() throws Exception {
        var file = example("Poster.png", "image/png", 1, "");
        var request = Map.of("files", List.of(file, example("Hills.jpg", "image/jpeg", 1, "")));
        db.sql("UPDATE storage_usage SET class_a = 799999").update();
        var before = storage.usage(false);
        guest.post(submitPath, request, uuid(), 429);
        assertThat(storage.usage(false)).isEqualTo(before);
        db.sql("UPDATE storage_usage SET reserved_bytes = 7999999999, class_a = 0").update();
        guest.post(submitPath, request, uuid(), 429);
        assertThat(storage.usage(false).classA()).isZero();
        assertThat(db.sql("SELECT COUNT(*) FROM print_jobs j JOIN shops s ON j.shop_id = s.id WHERE s.slug = ?")
                .param(shop.slug()).query(Integer.class).single()).isZero();
    }

    @Test
    void classBHeadroomAllowsPrintingUntilNinetyPercentAndNeverBlocksDeletion() throws Exception {
        var order = submitted();
        var request = Map.of("files", List.of(order.file()));
        String path = "/api/shop/jobs/" + order.id();
        String link = path + "/files/" + order.file().id() + "/download-link";
        String key = storageKey(order.id());
        change(path, "ACCEPTED", 200);
        db.sql("UPDATE storage_usage SET class_b = 7999999").update();
        owner.request("POST", link, null, 200);
        guest.post(submitPath, request, uuid(), 429);
        var paused = owner.get("/api/shop/storage", 200);
        assertThat(paused.at("/classB/percent").asInt()).isEqualTo(80);
        assertThat(paused.at("/readsPaused").asBoolean()).isFalse();
        assertThat(paused.at("/uploadsPaused").asBoolean()).isTrue();
        owner.request("POST", link, null, 200);
        db.sql("UPDATE storage_usage SET class_b = 8999999").update();
        owner.request("POST", link, null, 200);
        owner.request("POST", link, null, 429);
        assertThat(storage.usage(false).classB()).isEqualTo(9_000_000);
        assertThat(owner.get("/api/shop/storage", 200).at("/readsPaused").asBoolean()).isTrue();
        assertThat(guest.get("/api/public/track/" + order.token(), 200).at("/status").asString()).isEqualTo("ACCEPTED");
        Instant deadline = Instant.parse(owner.get(path, 200).get("expiresAt").asString());
        doReturn(deadline).when(clock).instant();
        cleanup.run();
        assertThat(store.exists(key)).isFalse();
        assertThat(owner.get("/api/shop/jobs?view=HISTORY", 200)).hasSize(1);
    }

    @Test
    void monthlyRequestPauseResetsAtUtcMidnightWithoutResettingBytes() throws Exception {
        var file = example("Poster.png", "image/png", 1, "");
        var request = Map.of("files", List.of(file));
        db.sql("UPDATE storage_usage SET class_a = 799999, class_b = 6000000").update();
        var key = uuid();
        var draft = plan(request, key);
        var before = storage.usage(false);
        assertThat(before.classA()).isEqualTo(800000);
        guest.post(submitPath, request, uuid(), 429);
        guest.post(submitPath, request, key, 429);
        assertThat(storage.usage(false)).isEqualTo(before);
        put(draft.uploads().getFirst(), bytes(file), 200);
        complete(draft, key, 200);
        var stats = owner.get("/api/shop/storage", 200);
        assertThat(stats.at("/classA/percent").asInt()).isEqualTo(80);
        assertThat(stats.at("/classB/percent").asInt()).isEqualTo(60);
        Instant reset = before.periodStart().plusMonths(1).atStartOfDay(java.time.ZoneOffset.UTC).toInstant();
        assertThat(stats.get("resetsAt").asString()).isEqualTo(reset.toString());
        doReturn(reset.minusSeconds(1)).when(clock).instant();
        guest.post(submitPath, request, uuid(), 429);
        doReturn(reset).when(clock).instant();
        assertThat(owner.get("/api/shop/storage", 200).at("/uploadsPaused").asBoolean()).isFalse();
        plan(request, uuid());
        var after = storage.usage(false);
        assertThat(after.periodStart()).isEqualTo(before.periodStart().plusMonths(1));
        assertThat(after.classA()).isOne();
        assertThat(after.classB()).isZero();
        assertThat(after.bytes()).isEqualTo(before.bytes() + file.sizeBytes());
    }

    @Test
    void onlyTheConfiguredOwnerCanManageGlobalPauseAndItCannotOverrideAutomaticLimits() throws Exception {
        String endpoint = "/api/shop/storage";
        String pause = endpoint + "/pause";
        var off = Map.of("paused", false);
        var on = Map.of("paused", true);
        guest.get(endpoint, 401);
        var stats = owner.get(endpoint, 200);
        assertThat(stats.get("canManage").asBoolean()).isFalse();
        assertThat(stats.get("bytes").has("used")).isFalse();
        owner.request("PUT", pause, on, 403);
        var admin = new ApiClient(port);
        admin.login(SERVICES.issuer, "test-storage-admin");
        admin.get(endpoint, 403);
        var adminShop = new Shop("admin-" + uuid(), "Main", "Counter", true, List.of(Shop.Paper.A4), true, true, 5, 20);
        admin.request("POST", "/api/shop", adminShop, 201);
        assertThat(admin.get(endpoint, 200).get("canManage").asBoolean()).isTrue();
        assertThat(admin.get(endpoint, 200).at("/bytes/used").asLong()).isEqualTo(storage.usage(false).bytes());
        var order = submitted();
        String path = "/api/shop/jobs/" + order.id();
        change(path, "ACCEPTED", 200);
        var request = Map.of("files", List.of(order.file()));
        String key = uuid();
        var pending = plan(request, key);
        put(pending.uploads().getFirst(), bytes(order.file()), 200);
        String csrf = admin.csrf;
        admin.csrf = "";
        admin.request("PUT", pause, on, 403);
        admin.csrf = csrf;
        admin.request("PUT", pause, Map.of(), 400);
        assertThat(admin.request("PUT", pause, on, 200).get("manualPause").asBoolean()).isTrue();
        guest.post(submitPath, request, uuid(), 429);
        guest.post(submitPath, request, key, 429);
        complete(pending, key, 429);
        assertThat(owner.get(endpoint, 200).get("uploadsPaused").asBoolean()).isTrue();
        owner.request("POST", path + "/files/" + order.file().id() + "/download-link", null, 200);
        assertThat(admin.request("PUT", pause, off, 200).get("uploadsPaused").asBoolean()).isFalse();
        complete(pending, key, 200);
        db.sql("UPDATE storage_usage SET class_a = 800000").update();
        admin.request("PUT", pause, on, 200);
        var automatic = admin.request("PUT", pause, off, 200);
        assertThat(automatic.get("manualPause").asBoolean()).isFalse();
        assertThat(automatic.get("uploadsPaused").asBoolean()).isTrue();
        guest.post(submitPath, request, uuid(), 429);
    }

    private String storageKey(String id) {
        return db.sql("SELECT storage_key FROM job_files WHERE job_id = ?").param(id).query(String.class).single();
    }

    @Test
    void concurrentFirstSessionRequestsUseTheSameCsrfToken() throws Exception {
        var callback = SERVICES.issuer.authorize(guest.beginLogin(), uuid(), false);
        assertThat(guest.redirect(callback)).isEqualTo("/dashboard");
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var start = new CyclicBarrier(4);
            var requests = java.util.stream.IntStream.range(0, 4).mapToObj(i -> pool.submit(() -> {
                var tab = new ApiClient(port);
                tab.cookie = guest.cookie;
                start.await();
                return tab.get("/api/session", 200).get("csrfToken").asString();
            })).toList();
            guest.csrf = requests.getFirst().get();
            for (var result : requests) assertThat(result.get()).isEqualTo(guest.csrf);
            guest.request("POST", "/api/logout", null, 204);
        }
    }

    private JsonNode change(String path, String status, int expected) {
        return owner.request("PATCH", path + "/status", Map.of("status", status), expected);
    }

    private Responses.UploadPlan plan(Object body, String key) {
        var response = guest.post(submitPath, body, key, 200);
        return ApiClient.JSON.treeToValue(response, Responses.UploadPlan.class);
    }

    private JsonNode complete(Responses.UploadPlan plan, String key, int expected) {
        return guest.post("/api/public/jobs/" + plan.jobId() + "/complete-upload",
                Map.of("uploadToken", plan.uploadToken()), key + "-complete", expected);
    }

    private static void put(Responses.Target target, byte[] bytes, int expected) throws Exception {
        var request = HttpRequest.newBuilder(URI.create(target.url())).header("Origin", TestIssuer.ORIGIN)
                .PUT(HttpRequest.BodyPublishers.ofByteArray(bytes));
        target.headers().forEach(request::header);
        var response = HTTP.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(expected);
        if (expected == 200) {
            assertThat(response.headers().firstValue("Access-Control-Allow-Origin")).contains(TestIssuer.ORIGIN);
        }
    }

    private static OrderFile example(String name, String type, int pages, String range) throws Exception {
        return new OrderFile(uuid(), name, Files.size(sample(name)), type, pages, 2, range,
                Shop.Paper.A4, OrderFile.Color.COLOUR, OrderFile.Sides.DOUBLE);
    }

    private static byte[] bytes(OrderFile file) throws Exception { return Files.readAllBytes(sample(file.name())); }
    private static Path sample(String name) { return Path.of("src/test/resources/documents", name); }
    private static String uuid() { return UUID.randomUUID().toString(); }
}
