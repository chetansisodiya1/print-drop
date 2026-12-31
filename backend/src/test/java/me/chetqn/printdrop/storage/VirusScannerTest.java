package me.chetqn.printdrop.storage;

import java.io.DataInputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.Executors;

import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.exception.ApiException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

class VirusScannerTest {
    @Test
    void sendsBoundedChunksAndAcceptsOnlyExplicitCleanResults() throws Exception {
        scan("stream: OK");
        assertThatExceptionOfType(ApiException.class).isThrownBy(() -> scan("stream: Test FOUND"))
                .satisfies(ex -> assertThat(ex.status()).isEqualTo(400));
        assertThatExceptionOfType(ApiException.class).isThrownBy(() -> scan("stream: size exceeded ERROR"))
                .satisfies(ex -> assertThat(ex.status()).isEqualTo(503));
    }

    private void scan(String reply) throws Exception {
        try (var server = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
             var worker = Executors.newVirtualThreadPerTaskExecutor()) {
            server.setSoTimeout(3000);
            var received = worker.submit(() -> {
                try (var socket = server.accept()) {
                    socket.setSoTimeout(3000);
                    var data = new DataInputStream(socket.getInputStream());
                    assertThat(data.readNBytes(10)).isEqualTo("zINSTREAM\0".getBytes(StandardCharsets.US_ASCII));
                    int total = 0;
                    int length;
                    while ((length = data.readInt()) != 0) {
                        assertThat(length).isBetween(1, 65536);
                        data.skipNBytes(length);
                        total += length;
                    }
                    socket.getOutputStream().write((reply + "\0").getBytes(StandardCharsets.US_ASCII));
                    return total;
                }
            });
            var config = new PrintDropProperties(URI.create("https://example.test"),
                    Base64.getEncoder().encodeToString(new byte[32]), null, null,
                    new PrintDropProperties.Scan("127.0.0.1", server.getLocalPort()));
            try {
                new VirusScanner(config).scan(new byte[140000]);
            } finally {
                assertThat(received.get()).isEqualTo(140000);
            }
        }
    }
}
