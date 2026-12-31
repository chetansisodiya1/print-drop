package me.chetqn.printdrop.controller;

import java.io.*;
import java.time.Duration;
import java.util.Arrays;
import java.util.regex.Pattern;
import java.util.zip.GZIPOutputStream;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import me.chetqn.printdrop.entity.Form.Directory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/** Compress only the public search index. No authenticated responses or customer data share this cache. */
@Component
final class DirectoryResponse {
    private static final Pattern GZIP = Pattern.compile("(?i)gzip(?:\\s*;\\s*q\\s*=\\s*(?:1(?:\\.0{0,3})?|0\\.(?!0{1,3}$)\\d{1,3}))?");
    private final ObjectMapper json;
    private final Cache<String, byte[]> compressed = Caffeine.newBuilder().maximumWeight(4 * 1024 * 1024)
            .weigher((String key, byte[] bytes) -> bytes.length).expireAfterAccess(Duration.ofMinutes(5)).build();

    DirectoryResponse(ObjectMapper json) {
        this.json = json;
    }

    boolean acceptsGzip(String header) {
        return header != null && Arrays.stream(header.split(",")).anyMatch(e -> GZIP.matcher(e.trim()).matches());
    }

    byte[] gzip(String etag, Directory data) {
        return compressed.get(etag, key -> {
            var buffer = new ByteArrayOutputStream();
            try (var stream = new GZIPOutputStream(buffer)) {
                json.writeValue(stream, data);
            } catch (IOException ex) {
                throw new UncheckedIOException(ex);
            }
            return buffer.toByteArray();
        });
    }
}
