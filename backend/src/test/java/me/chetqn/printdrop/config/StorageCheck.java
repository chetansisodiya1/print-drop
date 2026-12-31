package me.chetqn.printdrop.config;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import javax.imageio.ImageIO;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.storage.DocumentStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

// Explicitly invoked by scripts/check-storage.sh. Regular tests never contact a configured bucket.
class StorageCheck {
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final String origin = System.getenv("PRINTDROP_ORIGIN");

    @Test
    void signedRoundTrip() throws Exception {
        runCheck(null);
    }

    @ParameterizedTest
    @ValueSource(strings = {"chromium", "webkit"})
    @EnabledIfSystemProperty(named = "printdrop.checkBrowsers", matches = "true")
    void browserRoundTrip(String browser) throws Exception {
        runCheck(browser);
    }

    private void runCheck(String browser) throws Exception {
        var storage = new PrintDropProperties.Storage(URI.create(System.getenv("S3_ENDPOINT")),
                System.getenv("S3_REGION"), System.getenv("S3_BUCKET"), System.getenv("S3_ACCESS_KEY"),
                System.getenv("S3_SECRET_KEY"));
        var config = new PrintDropProperties(URI.create(origin), Base64.getEncoder().encodeToString(new byte[32]),
                null, storage, null);
        var factory = new StorageConfig();
        try (http; var s3 = factory.s3(config); var signer = factory.presigner(config)) {
            check(new DocumentStore(s3, signer, config), browser);
        }
    }

    private void check(DocumentStore store, String browser) throws Exception {
        var output = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", output);
        byte[] bytes = output.toByteArray();
        var file = new OrderFile("probe", "probe.png", bytes.length, "image/png", 1, 1,
                "", Shop.Paper.A4, OrderFile.Color.COLOUR, OrderFile.Sides.SINGLE);
        String key = "documents/" + UUID.randomUUID();
        var stored = new OrderFile.Stored(key, file);
        if (browser != null) {
            checkBrowser(store, stored, bytes, browser);
            return;
        }
        var target = store.upload(stored, Duration.ofMinutes(1));
        var url = URI.create(target.url());
        var readUrl = URI.create(store.download(key, Duration.ofSeconds(60)));
        try {
            checkCors(url, "PUT", target.headers().keySet());
            checkCors(readUrl, "GET", List.of("Cache-Control", "Pragma", "Range"));
        } catch (AssertionError corsFailure) {
            // Preflight alone cannot distinguish a missing rule from a wrong bucket.
            // Check just the new random object, without Origin, before writing anything.
            var probe = send(HttpRequest.newBuilder(readUrl).timeout(Duration.ofSeconds(15)).GET().build());
            throw new AssertionError(readDiagnosis(probe.statusCode(), probe.body()) + " " + corsFailure.getMessage(),
                    corsFailure);
        }
        var put = request(url).PUT(HttpRequest.BodyPublishers.ofByteArray(bytes));
        target.headers().forEach(put::header);
        var upload = put.build();
        boolean cleanup = true;
        try {
            var result = send(upload);
            // Do not delete a pre-existing object or mask a clear PUT denial with a DELETE error.
            cleanup = result.statusCode() / 100 != 4;
            assertEquals(200, result.statusCode(), "Signed PUT failed. Check the endpoint, credentials and bucket scope.");
            checkOrigin(result);
            assertEquals(412, send(upload).statusCode(), "Storage must support create-only conditional uploads.");
            assertTrue(store.exists(key), "HeadObject failed.");
            assertTrue(Arrays.equals(bytes, store.read(stored)), "Server read did not return the original bytes.");
            var get = send(request(readUrl).build());
            checkOrigin(get);
            assertEquals(200, get.statusCode(), "Signed GET failed.");
            assertTrue(Arrays.equals(bytes, get.body()), "Browser read did not return the original bytes.");
            var unsigned = URI.create(url.toString().split("[?]")[0]);
            var anonymous = send(request(unsigned).build());
            assertTrue(unsignedReadDenied(anonymous.statusCode(), anonymous.body()),
                    "Unsigned read was not a recognized denial (HTTP " + anonymous.statusCode() + ").");
            System.out.println("Signed PUT and GET, browser CORS, create-only upload and private access verified.");
        } finally {
            if (cleanup) store.delete(key);
        }
        assertFalse(store.exists(key), "Check DeleteObject permission.");
        System.out.println("Temporary PNG removed and deletion verified.");
    }

    private void checkBrowser(DocumentStore store, OrderFile.Stored stored, byte[] png, String browser)
            throws Exception {
        String key = stored.key();
        assertFalse(store.exists(key), "Refusing to test with an existing object.");
        var input = Map.of("origin", origin, "png", Base64.getEncoder().encodeToString(png),
                "target", store.upload(stored, Duration.ofMinutes(1)),
                "download", store.download(key, Duration.ofSeconds(60)));
        // Never pass cloud credentials, debug logging options or signed URLs in the command line.
        var builder = new ProcessBuilder("node", "tests/storage-browser.mjs", browser)
                .directory(new File("../frontend"))
                .redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD);
        builder.environment().keySet().retainAll(Set.of("PATH", "HOME", "TMPDIR", "LANG", "PLAYWRIGHT_BROWSERS_PATH"));
        var child = builder.start();
        try {
            try (var pipe = child.getOutputStream()) {
                new JsonMapper().writeValue(pipe, input);
            }
            assertTrue(child.waitFor(55, TimeUnit.SECONDS), browser + " storage check timed out.");
            String failure = switch (child.exitValue()) {
                case 2 -> "signed PUT failed. Check CORS and the signed upload headers.";
                case 3 -> "signed GET failed. Check CORS and the download link.";
                case 4 -> "downloaded PNG or completed upload progress did not match.";
                case 5 -> "could not bind 127.0.0.1:5174. Stop the development frontend before this check.";
                default -> "could not run. Check frontend dependencies and Playwright browsers.";
            };
            assertEquals(0, child.exitValue(), browser + " " + failure);
            assertTrue(Arrays.equals(png, store.read(stored)), browser + " upload failed backend verification.");
            System.out.println(browser + " direct PUT, GET and backend byte verification passed.");
        } finally {
            if (child.isAlive()) child.destroyForcibly().waitFor();
            // A browser can report a CORS failure even when storage accepted the PUT.
            if (store.exists(key)) {
                store.delete(key);
                assertFalse(store.exists(key), "Temporary browser PNG was not removed.");
                System.out.println(browser + " temporary PNG removed and deletion verified.");
            }
        }
    }

    static boolean unsignedReadDenied(int status, byte[] body) {
        if (status == 401 || status == 403 || status == 404) return true;
        // R2's S3 endpoint reports a missing Authorization header as this specific HTTP 400.
        if (status != 400) return false;
        String error = new String(body, StandardCharsets.UTF_8);
        return error.contains("<Code>InvalidArgument</Code>") && error.contains("<Message>Authorization</Message>");
    }

    static String readDiagnosis(int status, byte[] body) {
        // Never copy service responses, signed URLs, credentials or account IDs into test reports.
        String xml = new String(body, StandardCharsets.UTF_8);
        if (status == 404 && xml.contains("<Code>NoSuchKey</Code>")) {
            return "The signed read reached the bucket. Check its CORS policy for the PrintDrop origin, methods and headers.";
        }
        if (xml.contains("<Code>NoSuchBucket</Code>")) {
            return "Bucket not found. Check S3_BUCKET and the account in S3_ENDPOINT.";
        }
        if (xml.contains("<Code>SignatureDoesNotMatch</Code>") || xml.contains("<Code>InvalidAccessKeyId</Code>")) {
            return "Check the matching Access Key ID and Secret Access Key for this R2 account.";
        }
        if (status == 401 || status == 403) {
            return "Browser preflight and signed read were both denied. Check the account endpoint, bucket name and Object Read & Write scope before CORS.";
        }
        return "Browser preflight failed. The separate signed read returned HTTP " + status + ".";
    }

    private void checkCors(URI url, String method, Collection<String> headers) throws Exception {
        var options = request(url).header("Access-Control-Request-Method", method)
                .header("Access-Control-Request-Headers", String.join(", ", headers))
                .method("OPTIONS", HttpRequest.BodyPublishers.noBody()).build();
        var preflight = send(options);
        String ray = header(preflight, "CF-Ray");
        String reference = ray.matches("[0-9a-fA-F]{16,32}-[A-Z]{3}") ? " Cloudflare Ray " + ray + "." : "";
        if (preflight.statusCode() == 403 && new String(preflight.body(), StandardCharsets.UTF_8)
                .contains("<Message>CORS not configured for this bucket</Message>")) {
            throw new AssertionError("R2 reports no CORS policy for the configured bucket (HTTP 403). "
                    + "Check the account, S3_BUCKET and the saved rule for " + origin + "." + reference);
        }
        assertTrue(preflight.statusCode() / 100 == 2, "Check bucket CORS for the PrintDrop origin and " + method
                + " (HTTP " + preflight.statusCode() + ")" + reference);
        checkOrigin(preflight);
        assertTrue(tokens(header(preflight, "Access-Control-Allow-Methods")).contains(method), "CORS must allow " + method);
        var allowed = tokens(header(preflight, "Access-Control-Allow-Headers"));
        for (String name : headers) {
            assertTrue(allowed.stream().anyMatch(name::equalsIgnoreCase), "CORS must allow " + name);
        }
    }

    private static List<String> tokens(String value) {
        return Arrays.stream(value.split(",")).map(String::trim).toList();
    }

    private HttpRequest.Builder request(URI url) {
        return HttpRequest.newBuilder(url).header("Origin", origin).timeout(Duration.ofSeconds(15));
    }

    private HttpResponse<byte[]> send(HttpRequest request) throws Exception {
        return http.send(request, HttpResponse.BodyHandlers.ofByteArray());
    }

    private void checkOrigin(HttpResponse<?> response) {
        assertEquals(origin, header(response, "Access-Control-Allow-Origin"), "Use the exact allowed PrintDrop origin.");
    }

    private String header(HttpResponse<?> response, String name) {
        return String.join(",", response.headers().allValues(name));
    }
}
