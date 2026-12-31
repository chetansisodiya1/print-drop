package me.chetqn.printdrop;

import static me.chetqn.printdrop.ApiClient.HTTP;
import static me.chetqn.printdrop.ApiClient.JSON;
import static me.chetqn.printdrop.entity.OrderFile.Color.BLACK_AND_WHITE;
import static me.chetqn.printdrop.entity.OrderFile.Color.COLOUR;
import static me.chetqn.printdrop.entity.OrderFile.Sides.DOUBLE;
import static me.chetqn.printdrop.entity.OrderFile.Sides.SINGLE;
import static me.chetqn.printdrop.entity.Price.Basis.PAGE;
import static me.chetqn.printdrop.entity.Price.Basis.SHEET;
import static me.chetqn.printdrop.entity.Shop.Paper.A4;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import me.chetqn.printdrop.dto.Requests;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Asset;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.service.AttachmentService;
import me.chetqn.printdrop.storage.DocumentStore;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.convention.TestBean;
import tools.jackson.databind.JsonNode;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "printdrop.cleanup-delay=1h")
@ActiveProfiles("local")
@DirtiesContext
abstract class FeatureFixtures {
    static final String SERVICES_PATH = "/api/shop/services";
    static final String VERIFY = "/api/public/assets/verify";
    static final String STAFF_ASSETS = "/api/shop/assets";
    static final String PAYMENTS = "/api/shop/payments/";
    static final String PNG = "Poster.png", JPG = "Hills.jpg", PDF = "Project.pdf";
    static final Price.Card CARD = new Price.Card(List.of(
            new Price.Rate(A4, BLACK_AND_WHITE, SINGLE, PAGE, 1, 2000),
            new Price.Rate(A4, BLACK_AND_WHITE, DOUBLE, PAGE, 1, 175),
            new Price.Rate(A4, COLOUR, SINGLE, PAGE, 1, 900),
            new Price.Rate(A4, COLOUR, DOUBLE, SHEET, 1, 650),
            new Price.Rate(A4, COLOUR, DOUBLE, SHEET, 3, 450)), List.of(
            new Price.Extra(Price.Service.SPIRAL, Price.Unit.DOCUMENT, 3000),
            new Price.Extra(Price.Service.STAPLE, Price.Unit.COPY, 25),
            new Price.Extra(Price.Service.LAMINATION, Price.Unit.ORDER, 700)), 499L, 2500);

    record Counter(Shop shop, ApiClient owner) {
        String front() { return "/api/public/shops/" + shop.slug(); }
        String assets() { return "/api/public/assets/shops/" + shop.slug(); }
    }

    @LocalServerPort int port;
    @Autowired SecurityFilterChain filters;
    @Autowired JdbcClient db;
    @Autowired AttachmentService attachments;
    @Autowired DocumentStore store;
    @TestBean(name = "clock", enforceOverride = true) Clock clock;
    Instant start;
    Counter counter;
    ApiClient guest;
    ApiClient owner;

    abstract TestIssuer issuer();

    @BeforeEach
    void openShop() {
        TestServices.resetRateLimits(filters);
        start = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        at(start);
        guest = new ApiClient(port);
        counter = shop("Park Print");
        owner = counter.owner();
    }

    // Scheduler and request threads may read the clock while a test advances an application window.
    static Clock clock() { return new FixtureClock(); }

    private static final class FixtureClock extends Clock {
        private volatile Instant time = Instant.now();
        @Override public Instant instant() { return time; }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return Clock.fixed(time, zone); }
    }

    void at(Instant time) { ((FixtureClock) clock).time = time; }

    Counter shop(String name) {
        var client = new ApiClient(port);
        client.login(issuer(), uuid());
        var shop = new Shop("shop-" + uuid(), name, "Bhopal", true, List.of(A4), true, true, 5, 20);
        client.request("POST", "/api/shop", shop, 201);
        return new Counter(shop, client);
    }

    ApiClient staff() {
        String account = uuid();
        owner.request("POST", "/api/shop/staff", Map.of("accountId", account), 201);
        var client = new ApiClient(port);
        assertThat(client.login(issuer(), account).get("role").asString()).isEqualTo("STAFF");
        return client;
    }

    static JsonNode configure(Counter shop, String upi, Asset.Claim qr) {
        var settings = new Price.Settings(0, CARD, upi, false);
        return shop.owner().request("PUT", SERVICES_PATH, new Requests.Services(settings, qr, false), 200);
    }

    static String uuid() { return UUID.randomUUID().toString(); }
    static Path sample(String name) { return Path.of("src/test/resources/documents", name); }

    static OrderFile file(String name) throws IOException {
        return file(name, 1, "", BLACK_AND_WHITE, SINGLE);
    }

    static OrderFile file(String name, int copies, String pages, OrderFile.Color color, OrderFile.Sides sides)
            throws IOException {
        String type = switch (name) {
            case PNG -> "image/png";
            case JPG -> "image/jpeg";
            case PDF -> "application/pdf";
            default -> throw new IllegalArgumentException(name);
        };
        return new OrderFile(uuid(), name, Files.size(sample(name)), type, name.equals(PDF) ? 5 : 1,
                copies, pages, A4, color, sides);
    }

    static Responses.UploadPlan stage(ApiClient client, String path, Asset.Purpose purpose, OrderFile file) {
        return JSON.treeToValue(client.request("POST", path, new Asset.Plan(purpose, file), 200),
                Responses.UploadPlan.class);
    }

    Asset.Claim guestUpload(Counter shop, Asset.Purpose purpose, String name) throws Exception {
        return verified(stage(guest, shop.assets(), purpose, file(name)), name);
    }

    Asset.Claim staffUpload(Counter shop, Asset.Purpose purpose, String name) throws Exception {
        return verified(stage(shop.owner(), STAFF_ASSETS, purpose, file(name)), name);
    }

    Asset.Claim verified(Responses.UploadPlan plan, String name) throws Exception {
        assertThat(plan.uploads()).hasSize(1);
        put(plan.uploads().getFirst(), name, 200);
        var claim = new Asset.Claim(plan.jobId(), plan.uploadToken());
        guest.request("POST", VERIFY, claim, 204);
        return claim;
    }

    private static HttpRequest.Builder storageRequest(URI uri) {
        assertThat(uri.getHost()).isEqualTo("127.0.0.1");
        return HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(15));
    }

    static void put(Responses.Target target, String name, int status) throws Exception {
        var request = storageRequest(URI.create(target.url())).header("Origin", TestIssuer.ORIGIN)
                .PUT(HttpRequest.BodyPublishers.ofFile(sample(name)));
        target.headers().forEach(request::header);
        assertThat(HTTP.send(request.build(), HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(status);
    }

    static void assertDownload(ApiClient client, String path, String name) throws Exception {
        var uri = URI.create(client.request("POST", path, null, 200).get("url").asString());
        var response = HTTP.send(storageRequest(uri).build(), HttpResponse.BodyHandlers.ofByteArray());
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("Cache-Control").orElseThrow()).contains("no-store");
        assertThat(response.body()).isEqualTo(Files.readAllBytes(sample(name)));
        var unsigned = uri.resolve(uri.getRawPath());
        assertThat(HTTP.send(storageRequest(unsigned).build(), HttpResponse.BodyHandlers.discarding()).statusCode())
                .isEqualTo(403);
    }

    void assertErased(Asset.Claim claim) {
        assertThat(store.exists("attachments/" + claim.id())).isFalse();
        assertThat(db.sql("SELECT COUNT(*) FROM attachments WHERE id=?").param(claim.id())
                .query(Integer.class).single()).isZero();
    }
}
