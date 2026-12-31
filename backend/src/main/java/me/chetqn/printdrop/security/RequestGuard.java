package me.chetqn.printdrop.security;

import java.io.IOException;
import java.time.Duration;
import java.util.Set;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bucket;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import me.chetqn.printdrop.controller.OfficeController;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.office.OfficeConverter;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

public final class RequestGuard extends OncePerRequestFilter {
    private final Cache<String, Bucket> limits = Caffeine.newBuilder()
            .maximumSize(50_000).expireAfterAccess(Duration.ofMinutes(10)).build();
    private final ObjectMapper json;
    private final String origin;

    public RequestGuard(ObjectMapper json, String origin) {
        this.json = json;
        this.origin = origin;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws IOException, ServletException {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        String path = req.getServletPath();
        if (!path.startsWith("/actuator/")) {
            try {
                check(req, path);
            }
            catch (ApiException ex) {
                reject(res, ex.status(), ex.getMessage());
                return;
            }
        }
        chain.doFilter(req, res);
    }

    private void check(HttpServletRequest req, String path) {
        boolean office = "POST".equals(req.getMethod()) && OfficeController.PATH.equals(path)
                && "application/octet-stream".equalsIgnoreCase(req.getContentType());
        if (req.getContentLengthLong() > (office ? OfficeConverter.MAX_BYTES : JsonBodyLimit.LIMIT)) {
            throw ApiException.large();
        }
        String ip = req.getRemoteAddr();
        limit("all:" + ip, 360);
        if (path.startsWith("/auth/")) {
            limit("auth:" + ip, 40);
            if (!"GET".equals(req.getMethod()) || req.getParameterMap().values().stream().anyMatch(v -> v.length != 1)) {
                throw ApiException.invalid("Invalid sign-in request.");
            }
        }
        if (!Set.of("GET", "HEAD", "OPTIONS").contains(req.getMethod())) {
            String source = req.getHeader("Origin");
            if (source != null && !origin.equals(source)) throw ApiException.forbidden();
            if (office) limit("office:" + ip, 20);
            if (path.startsWith("/api/admin/access/")) limit("enroll:" + ip, 24);
            if (path.startsWith("/api/public/")) limit("public:" + ip, 60);
            if (path.startsWith("/api/public/shops/")) limit("new:" + ip, 20);
            if (path.endsWith("/download-link")) limit("print:" + ip, 90);
        }
    }

    private void limit(String key, int perMinute) {
        Bucket bucket = limits.get(key, ignored -> Bucket.builder()
                .addLimit(l -> l.capacity(perMinute).refillGreedy(perMinute, Duration.ofMinutes(1))).build());
        if (!bucket.tryConsume(1)) throw ApiException.limited();
    }

    public void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.setHeader("Cache-Control", "no-store");
        json.writeValue(response.getOutputStream(), new Responses.Error(message));
    }
}
