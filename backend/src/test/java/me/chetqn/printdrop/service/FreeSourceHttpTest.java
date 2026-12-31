package me.chetqn.printdrop.service;

import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.GZIPOutputStream;
import me.chetqn.printdrop.entity.Vacancy.Stop;
import me.chetqn.printdrop.repository.VacancyRepository.State;
import me.chetqn.printdrop.service.FreeSourceHttp.Response;
import me.chetqn.printdrop.service.FreeSourceHttp.StopSource;
import org.junit.jupiter.api.Test;

import static java.nio.charset.StandardCharsets.UTF_8;
import static me.chetqn.printdrop.entity.Vacancy.Source.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class FreeSourceHttpTest {
    private static final Instant NOW = Instant.parse("2026-12-25T05:00:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);
    static final String PERMISSION = """
            <p>No key is needed. This API is free to use.
            If heavy use needs a paid plan later, check the new rules.
            Keep test traffic under 60 requests a minute.</p>
            """;
    static Response response(int status, String body) {
        return new Response(status, headers(Map.of()), body.getBytes(UTF_8));
    }
    private static HttpHeaders headers(Map<String, List<String>> values) {
        return HttpHeaders.of(values, (k,v) -> true);
    }

    @Test
    void anonymousGetDoesNotSendSecretsOrFollowAnotherHost() throws Exception {
        var requests = new ArrayList<HttpRequest>();
        var http = new FreeSourceHttp(req -> {
            requests.add(req);
            return response(304, "");
        }, CLOCK);
        var state = new State(MPPSC, 1, NOW, NOW, 0, "\"rev\"", null);
        assertThat(http.get(MPPSC, MPPSC.url, "text/html", state).unchanged()).isTrue();
        for (var wrong : List.of("http://mppsc.mp.gov.in/", "https://mppsc.mp.gov.in.example.org/",
                "https://other@mppsc.mp.gov.in/", "https://mppsc.mp.gov.in:7000/", "https://mppsc.mp.gov.in/#paid")) {
            assertThatIllegalArgumentException().isThrownBy(() -> http.get(MPPSC, URI.create(wrong), "text/html", null));
        }
        assertThat(requests).singleElement().satisfies(req -> {
            assertThat(req.method()).isEqualTo("GET");
            assertThat(req.uri()).isEqualTo(MPPSC.url);
            assertThat(req.bodyPublisher()).isEmpty();
            assertThat(req.headers().map().keySet()).containsExactlyInAnyOrder(
                    "Accept", "Accept-Encoding", "User-Agent", "If-None-Match");
        });
    }

    @Test
    void aPaidOrRestrictedResponseStopsOnlyThatPublisherAndIsNeverRetried() throws Exception {
        for (var status : Map.of(401, Stop.ACCESS, 402, Stop.PAYMENT, 403, Stop.ACCESS, 407, Stop.ACCESS,
                301, Stop.REDIRECT, 302, Stop.REDIRECT, 307, Stop.REDIRECT, 308, Stop.REDIRECT).entrySet()) {
            var calls = new AtomicInteger();
            var http = new FreeSourceHttp(req -> {
                if (req.uri().equals(MPESB.url)) return response(200, "Public notice");
                calls.incrementAndGet();
                return response(status.getKey(), "");
            }, CLOCK);
            for (int i = 0; i < 3; i++) assertThatThrownBy(() -> http.get(MPPSC, MPPSC.url, "text/html", null))
                    .isInstanceOf(StopSource.class).hasMessage(status.getValue().name());
            assertThat(calls.get()).isOne();
            assertThat(http.get(MPESB, MPESB.url, "text/html", null).status()).isEqualTo(200);
        }
    }

    @Test
    void http200PaywallsAndJsonFlagsStopEvenWhenThereIsStillData() {
        for (var text : List.of("Payment Required", "<html><head>" + " ".repeat(9000)
                + "</head><body>Subscribe to continue</body></html>",
                "{\"note\":\"API is no longer free\",\"data\":[]}", "{\"code\":\"PAYMENT_REQUIRED\"}",
                "{\"error\":{\"code\":402}}", "{\"meta\":{\"requiresPayment\":true}}",
                "{\"free\":false}", "{\"is_paid\":true}", "{\"billing\":{\"plan\":\"paid\"}}",
                "{\"price_per_call\":0.05}", "{\"message\":\"Free trial has expired\"}",
                "{\"meta\":{\"billing\":{\"billable\":true}},\"data\":[]}",
                "{\"notice\":\"This feed now requires an active subscription.\"}",
                "{\"access\":\"paid\"}", "{\"subscription\":{\"tier\":\"free_trial\"}}",
                "{\"error_code\":\"UPGRADE_TO_PREMIUM\"}", "\uFEFF{\"message\":\"Payment\\nrequired\"}",
                "{\"warning\":\"Free API discontinued\"}", "{\"data\":{\"error\":{\"code\":402}}}")) {
            var http = new FreeSourceHttp(req -> response(200, text), CLOCK);
            assertThatThrownBy(() -> http.get(IND_GOVT_JOBS, IND_GOVT_JOBS.url, "application/json", null))
                    .isInstanceOf(StopSource.class).hasMessage("PAYMENT");
        }
        var keyed = new FreeSourceHttp(req -> response(200, "{\"requires_api_key\":true}"), CLOCK);
        assertThatThrownBy(() -> keyed.get(IND_GOVT_JOBS, IND_GOVT_JOBS.url, "application/json", null))
                .isInstanceOf(StopSource.class).hasMessage("ACCESS");
    }

    @Test
    void channelPaywallsStopAFeedEvenWithOldPostsButAnExamFeeIsNotApiBilling() throws Exception {
        var xml = """
                <?xml version="1.0"?>
                <rss><channel><title>Jobs</title><description>%s</description>
                <item><title>Payment required for this exam</title><description>%s</description></item>
                </channel></rss>
                """;
        var count = new AtomicInteger();
        var http = new FreeSourceHttp(req -> response(200, xml.formatted(
                count.incrementAndGet() == 1 ? "Latest jobs" : "Subscription required", "a".repeat(9000))), CLOCK);
        assertThat(http.get(SARKARIMAP, SARKARIMAP.url, "application/rss+xml", null).status()).isEqualTo(200);
        for (int i = 0; i < 2; i++)
            assertThatThrownBy(() -> http.get(SARKARIMAP, SARKARIMAP.url, "application/rss+xml", null))
                    .isInstanceOf(StopSource.class).hasMessage("PAYMENT");
        assertThat(count.get()).isEqualTo(2);
    }

    @Test
    void explicitPaymentHeaderOverridesAnUnchangedResponse() {
        var state = new State(MPPSC, 1, NOW, NOW, 0, "\"old\"", null);
        for (var signal : List.of(Map.of("Payment-Required", List.of("yes")),
                Map.of("X-Payment-Required", List.of("1")), Map.of("X-Payment-Required", List.of("TRUE")))) {
            var http = new FreeSourceHttp(req -> new Response(304, headers(signal), new byte[0]), CLOCK);
            assertThatThrownBy(() -> http.get(MPPSC, MPPSC.url, "text/html", state))
                    .isInstanceOf(StopSource.class).hasMessage("PAYMENT");
        }
    }

    @Test
    void billingMetadataOrServiceErrorsOverrideExistingDataButNeverInspectIndividualListings() throws Exception {
        var items = "\"items\":[{\"price_per_request\":2,\"subscription\":{\"required\":true}}]";
        for (var signal : List.of("\"errors\":[{\"code\":402}]", "\"billing\":{\"required\":true}",
                "\"meta\":{\"subscription\":{\"required\":true}}", "\"meta\":{\"access\":\"premium\"}",
                "\"pricing\":{\"cost_per_request\":0.1}", "\"error\":{\"type\":\"paid_plan_required\"}",
                "\"meta\":{\"billing\":{\"is_free\":false}}", "\"message\":\"API access now requires payment\"")) {
            var calls = new AtomicInteger();
            var http = new FreeSourceHttp(req -> response(200, "{" + items + "," +
                    (calls.getAndIncrement() == 0 ? "\"billing\":{\"required\":false}" : signal) + "}"), CLOCK);
            assertThat(http.get(STUDENT_JOB_FIND, STUDENT_JOB_FIND.url, "application/json", null).status()).isEqualTo(200);
            for (int i = 0; i < 2; i++) {
                assertThatThrownBy(() -> http.get(STUDENT_JOB_FIND, STUDENT_JOB_FIND.url, "application/json", null))
                        .as(signal).isInstanceOf(StopSource.class).hasMessage("PAYMENT");
            }
            assertThat(calls.get()).isEqualTo(2);
        }
    }

    @Test
    void removedTermsAndServiceErrorsInXmlAlsoStopTheSource() {
        var gone = new FreeSourceHttp(req -> response(410, "Gone"), CLOCK);
        assertThatThrownBy(() -> gone.checkTerms(SCHOLAR_KHOJ)).isInstanceOf(StopSource.class).hasMessage("TERMS");
        var denied = new FreeSourceHttp(req -> response(200,
                "<?xml version=\"1.0\"?><error>Subscription required</error>"), CLOCK);
        assertThatThrownBy(() -> denied.get(SARKARIMAP, SARKARIMAP.url, "application/rss+xml", null))
                .isInstanceOf(StopSource.class).hasMessage("PAYMENT");
    }

    @Test
    void applicationFeesDoNotMeanTheFeedCostsMoney() throws Exception {
        var http = new FreeSourceHttp(req -> response(200, """
                {"items":[{"paid":true,"message":"Payment required for the examination","title":"Paid internship"}]}
                """), CLOCK);
        assertThat(http.get(STUDENT_JOB_FIND, STUDENT_JOB_FIND.url, "application/json", null)
                .json().path("items").size()).isOne();
    }

    @Test
    void changedFreeTermsFailClosedBeforeAnyFeedDataIsRequested() {
        for (var source : List.of(SCHOLAR_KHOJ, STUDENT_JOB_FIND, FREE_JOB_ALERT)) {
            var requests = new ArrayList<URI>();
            var client = new VacancyClient(new FreeSourceHttp(req -> {
                requests.add(req.uri());
                return response(200, "<h1>Terms updated</h1>");
            }, CLOCK));
            var state = new State(source, 0, null, null, 0, null, null);
            for (int i = 0; i < 2; i++)
                assertThatThrownBy(() -> client.fetch(state)).isInstanceOf(StopSource.class).hasMessage("TERMS");
            assertThat(requests).hasSize(1).doesNotContain(source.url);
        }
    }

    @Test
    void scholarshipRequestsAreLimitedAcrossSearchesAndFailClosedWhenPermissionExpires() throws Exception {
        var clock = mock(Clock.class);
        when(clock.instant()).thenReturn(NOW);
        var count = new AtomicInteger();
        var http = new FreeSourceHttp(req -> {
            count.incrementAndGet();
            return response(200, req.uri().getPath().equals("/developers/") ? PERMISSION : "{}");
        }, clock);
        var detail = URI.create("https://scholarkhoj.com/api/v1/scholarships/public-id");
        assertThatIOException().isThrownBy(() -> http.get(SCHOLAR_KHOJ, detail, "application/json", null));
        http.checkTerms(SCHOLAR_KHOJ);
        for (int n = 1; n < 36; n++) http.get(SCHOLAR_KHOJ, detail, "application/json", null);
        assertThatIOException().isThrownBy(() -> http.get(SCHOLAR_KHOJ, detail, "application/json", null));
        for (int n = 36; n < 48; n++) http.get(SCHOLAR_KHOJ, SCHOLAR_KHOJ.url, "application/json", null);
        assertThatIOException().isThrownBy(() -> http.get(SCHOLAR_KHOJ, SCHOLAR_KHOJ.url, "application/json", null));
        assertThat(count.get()).isEqualTo(48);
        when(clock.instant()).thenReturn(NOW.plusSeconds(61));
        http.get(SCHOLAR_KHOJ, detail, "application/json", null);
        when(clock.instant()).thenReturn(NOW.plusSeconds(3600));
        assertThatIOException().isThrownBy(() -> http.get(SCHOLAR_KHOJ, detail, "application/json", null));
        assertThat(count.get()).isEqualTo(49);
    }

    @Test
    void transportErrorsAreNeverReplayedByTheApplication() throws Exception {
        var requests = new ArrayList<URI>();
        var http = new FreeSourceHttp(req -> {
            requests.add(req.uri());
            if (req.uri().getPath().equals("/developers/")) return response(200, PERMISSION);
            if (req.uri().equals(MPONLINE.url)) throw new HttpTimeoutException("read timed out");
            throw new HttpConnectTimeoutException("did not connect");
        }, CLOCK);
        var detail = SCHOLAR_KHOJ.url.resolve("/api/v1/scholarships/public-id");
        assertThatIOException().isThrownBy(() -> http.get(UPSC, UPSC.url, "text/html", null));
        assertThatIOException().isThrownBy(() -> http.get(MPONLINE, MPONLINE.url, "text/html", null));
        http.checkTerms(SCHOLAR_KHOJ);
        assertThatIOException().isThrownBy(() -> http.get(SCHOLAR_KHOJ, detail, "application/json", null));
        assertThat(requests).containsExactly(UPSC.url, MPONLINE.url, SCHOLAR_KHOJ.url.resolve("/developers/"), detail);
    }

    @Test
    void rateLimitRespectsRetryAfterEvenForABrokenJsonBody() throws Exception {
        var calls = new AtomicInteger();
        var clock = mock(Clock.class);
        when(clock.instant()).thenReturn(NOW);
        var http = new FreeSourceHttp(req -> calls.getAndIncrement() == 0
                ? new Response(429, headers(Map.of("Retry-After", List.of("120"))), "{".getBytes(UTF_8))
                : response(200, "{}"), clock);
        assertThatThrownBy(() -> http.get(STUDENT_JOB_FIND, STUDENT_JOB_FIND.url, "application/json", null))
                .isNotInstanceOf(StopSource.class);
        when(clock.instant()).thenReturn(NOW.plusSeconds(119));
        assertThatIOException().isThrownBy(() -> http.get(STUDENT_JOB_FIND, STUDENT_JOB_FIND.url, "application/json", null));
        assertThat(calls.get()).isOne();
        when(clock.instant()).thenReturn(NOW.plusSeconds(121));
        assertThat(http.get(STUDENT_JOB_FIND, STUDENT_JOB_FIND.url, "application/json", null).status()).isEqualTo(200);
    }

    @Test
    void oversizePayloadsAreRejectedBeforeParsing() throws Exception {
        byte[] body = new byte[VacancyParser.BYTE_LIMIT + 1];
        var bytes = new ByteArrayOutputStream();
        try (var gzip = new GZIPOutputStream(bytes)) { gzip.write(body); }
        for (var tooLarge : List.of(new Response(200, headers(Map.of()), body),
                new Response(200, headers(Map.of("Content-Encoding", List.of("gzip"))), bytes.toByteArray()))) {
            var http = new FreeSourceHttp(req -> tooLarge, CLOCK);
            assertThatIOException().isThrownBy(() -> http.get(MPESB, MPESB.url, "text/html", null))
                    .withMessage("Oversized response");
        }
    }
}
