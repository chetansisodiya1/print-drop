package me.chetqn.printdrop.office;

import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.Semaphore;

import jakarta.annotation.PreDestroy;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.ShopRepository;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.storage.DocumentInspector;
import me.chetqn.printdrop.storage.VirusScanner;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.classic.methods.HttpPost;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.entity.mime.MultipartEntityBuilder;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.http.ContentType;
import org.apache.hc.core5.util.Timeout;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public final class OfficeConverter {
    public static final int MAX_BYTES = 20 * 1024 * 1024;
    private final ShopRepository shops;
    private final VirusScanner scanner;
    private final Semaphore slots = new Semaphore(2);
    private final String origin;
    private final String authorization;
    private final CloseableHttpClient http;

    public OfficeConverter(ShopRepository shops, VirusScanner scanner,
                           @Value("${printdrop.office.port}") int port,
                           @Value("${printdrop.office.password}") String password) {
        this.shops = shops;
        this.scanner = scanner;
        if (port < 0 || port > 65535 || (port > 0 && password.isBlank())) {
            throw new IllegalArgumentException("Configure the private Office converter port and password together.");
        }
        origin = port == 0 ? null : "http://127.0.0.1:" + port;
        authorization = "Basic " + Base64.getEncoder().encodeToString(
                ("printdrop:" + password).getBytes(StandardCharsets.UTF_8));
        var pool = PoolingHttpClientConnectionManagerBuilder.create()
                .setDefaultConnectionConfig(ConnectionConfig.custom()
                        .setConnectTimeout(Timeout.ofSeconds(2)).setSocketTimeout(Timeout.ofSeconds(50)).build())
                .build();
        http = HttpClients.custom().setConnectionManager(pool)
                .disableRedirectHandling().disableCookieManagement().disableAutomaticRetries()
                .disableContentCompression().disableAuthCaching().build();
    }

    public boolean available(Identity user) {
        shops.requireMember(user);
        if (origin == null) return false;
        // The public health route contains no document data and requires no converter credentials.
        var get = new HttpGet(origin + "/health");
        get.setConfig(RequestConfig.custom().setConnectionRequestTimeout(Timeout.ofSeconds(2))
                .setResponseTimeout(Timeout.ofSeconds(2)).build());
        try (var response = http.executeOpen(null, get, null)) {
            return response.getCode() == 200 && response.containsHeader("Gotenberg-Trace");
        } catch (IOException e) {
            return false;
        }
    }

    public byte[] convert(Identity user, InputStream body, String format, boolean fitColumns) {
        shops.requireMember(user);
        if (origin == null) throw unavailable();
        if (!slots.tryAcquire()) throw new ApiException(429, "Both conversion slots are busy. Try again in a moment.");
        try {
            byte[] bytes = body.readNBytes(MAX_BYTES + 1);
            if (bytes.length == 0) throw ApiException.invalid("Choose a file with content.");
            if (bytes.length > MAX_BYTES) throw ApiException.large();
            scanner.scan(bytes);
            var prepared = OfficePackage.prepare(bytes, format, fitColumns);
            var pdf = render(prepared, format);
            DocumentInspector.verifyConvertedPdf(pdf);
            return pdf;
        } catch (SocketTimeoutException e) {
            throw timeout();
        } catch (IOException e) {
            throw unavailable();
        } finally {
            slots.release();
        }
    }

    private byte[] render(byte[] content, String format) throws IOException {
        var post = new HttpPost(origin + "/forms/libreoffice/convert");
        post.setHeader("Authorization", authorization);
        post.setHeader("Accept", "application/pdf");
        // Never send the user's filename, credentials or arbitrary converter options.
        post.setEntity(MultipartEntityBuilder.create()
                .addBinaryBody("files", content, ContentType.APPLICATION_OCTET_STREAM, "document." + format)
                .addTextBody("locale", "en-IN")
                // Keep non-printing content and the original package out of the PDF.
                .addTextBody("singlePage", "false")
                .addTextBody("exportHiddenSlides", "false")
                .addTextBody("exportNotesPages", "false")
                .addTextBody("exportNotes", "false")
                .addTextBody("addOriginalDocumentAsStream", "false")
                .addTextBody("exportFormFields", "false")
                .addTextBody("nativeLosslessImageCompression", "true")
                .build());
        try (var response = http.executeOpen(null, post, null)) {
            int status = response.getCode();
            if (status == 400 || status == 409 || status == 415 || status == 422) {
                throw new ApiException(422, "Couldn’t convert this file. Try a smaller, unlocked copy saved in Office.");
            }
            if (status == 413) throw ApiException.large();
            if (status == 429) throw ApiException.limited();
            if (status == 504 || status == 408) throw timeout();
            var entity = response.getEntity();
            if (status != 200 || entity == null || entity.getContentType() == null ||
                    !ContentType.APPLICATION_PDF.isSameMimeType(ContentType.parseLenient(entity.getContentType()))) {
                throw unavailable();
            }
            var pdf = entity.getContent().readNBytes(MAX_BYTES + 1);
            if (pdf.length > MAX_BYTES) {
                post.cancel();
                throw new ApiException(413, "The PDF exceeds 20 MB. Split the document or reduce its images.");
            }
            return pdf;
        }
    }

    private static ApiException unavailable() {
        return new ApiException(503, "Office conversion is unavailable. Try again or use Office to Printable Text.");
    }

    private static ApiException timeout() {
        return new ApiException(504, "Conversion took too long. Try a smaller document.");
    }

    @PreDestroy
    void close() throws IOException {
        http.close();
    }
}
