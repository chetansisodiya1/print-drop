package me.chetqn.printdrop.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Base64;
import java.util.Locale;

import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.storage.DocumentStore;
import org.junit.jupiter.api.Test;

class StorageConfigTest {
    @Test
    void distinguishesCorsFailuresFromBucketAndKeyProblemsWithoutEchoingErrorDetails() {
        assertThat(diagnosis(404, "NoSuchKey")).contains("CORS policy");
        assertThat(diagnosis(404, "NoSuchBucket")).contains("S3_BUCKET");
        assertThat(diagnosis(403, "AccessDenied")).contains("Object Read & Write");
        assertThat(diagnosis(403, "SignatureDoesNotMatch")).contains("Secret Access Key");
        assertThat(diagnosis(403, "InvalidAccessKeyId")).contains("Access Key ID");
        assertThat(diagnosis(503, "ServiceUnavailable")).contains("HTTP 503");
    }

    private static String diagnosis(int status, String code) {
        String xml = "<Error><Code>" + code + "</Code><Message>private-details</Message></Error>";
        var result = StorageCheck.readDiagnosis(status, xml.getBytes(StandardCharsets.UTF_8));
        assertThat(result).doesNotContain("private-details");
        return result;
    }

    @Test
    void recognizesOnlyTheSpecificR2MissingAuthorizationErrorAmongBadRequests() {
        byte[] refusal = "<Error><Code>InvalidArgument</Code><Message>Authorization</Message></Error>"
                .getBytes(StandardCharsets.UTF_8);
        assertThat(StorageCheck.unsignedReadDenied(400, refusal)).isTrue();
        assertThat(StorageCheck.unsignedReadDenied(200, refusal)).isFalse();
        assertThat(StorageCheck.unsignedReadDenied(400, new byte[0])).isFalse();
        assertThat(StorageCheck.unsignedReadDenied(400, "<Error><Code>InvalidArgument</Code><Message>Range</Message></Error>"
                .getBytes(StandardCharsets.UTF_8))).isFalse();
        assertThat(StorageCheck.unsignedReadDenied(500, refusal)).isFalse();
        assertThat(StorageCheck.unsignedReadDenied(403, new byte[0])).isTrue();
    }

    @Test
    void acceptsSmallerSharedBudgetsAndRejectsUnsafeLimits() {
        assertThatCode(() -> new StorageLimits(500_000_000, 25_000, 250_000, 1, false, ""))
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> new StorageLimits(10_000_000_001L, 100, 100, 1, false, ""))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new StorageLimits(100, 1_000_001, 100, 1, false, ""))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new StorageLimits(100, 100, 10_000_001, 1, false, ""))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new StorageLimits(100, 0, 100, 1, false, ""))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void requestPeriodsFollowTheConfiguredUtcBillingDayEvenAcrossShortMonths() {
        var limits = new StorageLimits(500_000_000, 25_000, 250_000, 31, false, "");
        assertThat(limits.periodStart(LocalDate.parse("2028-02-28"))).isEqualTo("2028-01-31");
        assertThat(limits.periodStart(LocalDate.parse("2028-02-29"))).isEqualTo("2028-02-29");
        assertThat(limits.nextPeriod(LocalDate.parse("2028-02-29"))).isEqualTo("2028-03-31");
        assertThat(limits.nextPeriod(LocalDate.parse("2028-12-31"))).isEqualTo("2029-01-31");
        assertThatThrownBy(() -> new StorageLimits(100, 100, 100, 32, false, ""))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void r2SignaturesAreBucketScopedWithAutomaticRegionAndBoundHeaders() {
        // Local signing only. No HTTP request leaves this test.
        var endpoint = URI.create("https://00000000000000000000000000000000.r2.cloudflarestorage.com");
        var storage = new PrintDropProperties.Storage(endpoint, "auto", "printdrop-files", "access", "sampleSecret");
        var config = new PrintDropProperties(URI.create("http://127.0.0.1:5174"),
                Base64.getEncoder().encodeToString(new byte[32]), null, storage, null);
        assertThat(storage.provider()).isEqualTo(PrintDropProperties.StorageProvider.R2);
        var file = new OrderFile("one", "private.png", 50, "image/png", 1, 1, "",
                Shop.Paper.A4, OrderFile.Color.COLOUR, OrderFile.Sides.SINGLE);
        var factory = new StorageConfig();
        try (var s3 = factory.s3(config); var signer = factory.presigner(config)) {
            var store = new DocumentStore(s3, signer, config);
            var target = store.upload(new OrderFile.Stored("documents/example", file), Duration.ofMinutes(10));
            var put = URI.create(target.url());
            assertThat(put.getHost()).isEqualTo(endpoint.getHost());
            assertThat(put.getPath()).isEqualTo("/printdrop-files/documents/example");
            assertThat(put.getQuery()).contains("/auto/s3/aws4_request", "X-Amz-Expires=600",
                    "content-length", "if-none-match").doesNotContain("private.png", "sampleSecret");
            assertThat(target.headers().keySet().stream().map(key -> key.toLowerCase(Locale.ROOT)).toList())
                    .containsExactlyInAnyOrder("content-type", "content-disposition", "cache-control", "if-none-match");
            assertThat(target.headers().get("If-None-Match")).isEqualTo("*");
            var get = URI.create(store.download("documents/example", Duration.ofSeconds(21)));
            assertThat(get.getPath()).isEqualTo(put.getPath());
            assertThat(get.getQuery()).contains("X-Amz-Expires=21", "/auto/s3/aws4_request");
        }
    }
}
