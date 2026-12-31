package me.chetqn.printdrop.office;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import com.sun.net.httpserver.HttpServer;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.ShopRepository;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.storage.VirusScanner;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class OfficeConverterTest {
    private final Identity user = new Identity("test", "counter", "Test operator");
    private final ShopRepository shops = mock(ShopRepository.class);
    private final VirusScanner scanner = mock(VirusScanner.class);
    private final AtomicInteger calls = new AtomicInteger();
    private final HttpServer server;
    private final OfficeConverter converter;

    OfficeConverterTest() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        converter = new OfficeConverter(shops, scanner, server.getAddress().getPort(), "test-only");
    }

    @AfterEach
    void stop() throws IOException {
        converter.close();
        server.stop(0);
    }

    private void reply(int status, String type, String text) {
        server.createContext("/", exchange -> {
            try (exchange) {
                calls.incrementAndGet();
                exchange.getRequestBody().readAllBytes();
                byte[] body = text.getBytes(StandardCharsets.UTF_8);
                if (type != null) exchange.getResponseHeaders().set("Content-Type", type);
                if (status == 307) exchange.getResponseHeaders().set("Location", "/elsewhere");
                exchange.sendResponseHeaders(status, body.length);
                exchange.getResponseBody().write(body);
            }
        });
        server.start();
    }

    @ParameterizedTest
    @CsvSource({"307,503", "400,422", "401,503", "413,413", "422,422", "429,429", "503,503", "504,504"})
    void doesNotReplayDocumentsOrExposeRendererErrors(int response, int expected) throws Exception {
        reply(response, "text/plain", "internal information");
        var document = Files.readAllBytes(Path.of("src/test/resources/documents/Report.docx"));
        assertThatThrownBy(() -> converter.convert(user, new ByteArrayInputStream(document), "docx", false))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertThat(ex.status()).isEqualTo(expected);
                    assertThat(ex.getMessage()).doesNotContain("internal information");
                });
        assertThat(calls).hasValue(1);
        verify(scanner).scan(document);
    }

    @Test
    void rejectsCorruptPdfEvenOnHttpSuccess() throws Exception {
        reply(200, "application/pdf", "incomplete");
        byte[] doc = Files.readAllBytes(Path.of("src/test/resources/documents/Report.docx"));
        assertThatThrownBy(() -> converter.convert(user, new ByteArrayInputStream(doc), "docx", false))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(502));
    }

    @Test
    void validatesUnknownBodyLengthBeforeScanningOrConverting() {
        var bytes = new byte[OfficeConverter.MAX_BYTES + 1];
        assertThatThrownBy(() -> converter.convert(user, new ByteArrayInputStream(bytes), "docx", false))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(413));
        verifyNoInteractions(scanner);
    }

    @Test
    void twoActiveConversionsRejectTheNextBodyAndReleaseBothSlotsAfterFailure() throws Exception {
        reply(422, "text/plain", "unreadable");
        var doc = Files.readAllBytes(Path.of("src/test/resources/documents/Report.docx"));
        var started = new CountDownLatch(2);
        var release = new CountDownLatch(1);
        doAnswer(invocation -> {
            started.countDown();
            assertThat(release.await(10, TimeUnit.SECONDS)).isTrue();
            return null;
        }).when(scanner).scan(any());
        Runnable attempt = () -> assertThatThrownBy(
                () -> converter.convert(user, new ByteArrayInputStream(doc), "docx", false))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(422));
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = pool.submit(attempt);
            var second = pool.submit(attempt);
            try {
                assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
                var body = new ByteArrayInputStream(doc);
                assertThatThrownBy(() -> converter.convert(user, body, "docx", false))
                        .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(429));
                assertThat(body.available()).isEqualTo(doc.length);
                assertThat(calls).hasValue(0);
            } finally {
                release.countDown();
            }
            first.get();
            second.get();
            attempt.run();
            assertThat(calls).hasValue(3);
        }
    }

    @Test
    void disabledServiceDoesNotReadTheDocument() throws IOException {
        var disabled = new OfficeConverter(shops, scanner, 0, "");
        var body = new ByteArrayInputStream(new byte[]{1});
        try {
            assertThat(disabled.available(user)).isFalse();
            assertThatThrownBy(() -> disabled.convert(user, body, "docx", false))
                    .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(503));
            assertThat(body.available()).isOne();
            verifyNoInteractions(scanner);
        } finally {
            disabled.close();
        }
    }

    @Test
    void doesNotSendTheSourceWhenTheConfiguredScannerRejectsIt() throws Exception {
        reply(200, null, "");
        var bytes = Files.readAllBytes(Path.of("src/test/resources/documents/Slides.pptx"));
        doThrow(ApiException.invalid("Choose another document.")).when(scanner).scan(bytes);
        assertThatThrownBy(() -> converter.convert(user, new ByteArrayInputStream(bytes), "pptx", false))
                .isInstanceOf(ApiException.class).hasMessageContaining("another document");
        assertThat(calls).hasValue(0);
    }
}
