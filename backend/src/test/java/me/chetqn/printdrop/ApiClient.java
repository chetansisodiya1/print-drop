package me.chetqn.printdrop;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

final class ApiClient {
    static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
            .version(HttpClient.Version.HTTP_1_1).build();
    static final JsonMapper JSON = new JsonMapper();
    private final URI base;
    String cookie = "";
    String csrf = "";

    ApiClient(int port) { base = URI.create("http://127.0.0.1:" + port); }

    String redirect(String path) {
        var response = send("GET", path, null, Map.of());
        assertThat(response.statusCode()).isEqualTo(302);
        return response.headers().firstValue("Location").orElseThrow();
    }

    String beginLogin() {
        String target = redirect("/auth/login");
        assertThat(target).isEqualTo("/auth/connect/chetqn");
        return redirect(target);
    }

    JsonNode login(TestIssuer issuer, String subject) {
        var callback = issuer.authorize(beginLogin(), subject, false);
        String original = cookie;
        assertThat(redirect(callback)).isEqualTo("/dashboard");
        assertThat(cookie).isNotEmpty().isNotEqualTo(original);
        var session = get("/api/session", 200);
        csrf = session.get("csrfToken").asString();
        assertThat(csrf).isNotBlank();
        assertThat(session.at("/member/name").asString()).isEqualTo("Test Member");
        return session.get("member");
    }

    JsonNode get(String url, int status) {
        return read(send("GET", url, null, Map.of()), status);
    }

    HttpResponse<byte[]> compressed(String path) throws Exception {
        var request = HttpRequest.newBuilder(base.resolve(path))
                .header("Accept", "application/json")
                .header("Accept-Encoding", "br, gzip;q=0.8")
                .GET().build();
        return HTTP.send(request, HttpResponse.BodyHandlers.ofByteArray());
    }

    JsonNode post(String url, Object body, String key, int status) {
        return read(send("POST", url, body, Map.of("Idempotency-Key", key)), status);
    }

    JsonNode request(String method, String url, Object body, int status) {
        return read(send(method, url, body, Map.of()), status);
    }

    private JsonNode read(HttpResponse<String> response, int status) {
        assertThat(response.statusCode()).as("Response %s", response.statusCode() >= 400 ? response.body() : "")
                .isEqualTo(status);
        assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
        return status == 204 ? null : JSON.readTree(response.body());
    }

    HttpResponse<String> send(String method, String path, Object body, Map<String, String> headers) {
        var uri = base.resolve(path);
        if (!uri.getAuthority().equals(base.getAuthority())) throw new IllegalArgumentException();
        var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(20));
        if (!cookie.isEmpty()) request.header("Cookie", cookie);
        if (!csrf.isEmpty()) request.header("X-CSRF-Token", csrf);
        if (body != null) request.header("Content-Type", "application/json");
        headers.forEach(request::header);
        request.method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
        try {
            var response = HTTP.send(request.build(), HttpResponse.BodyHandlers.ofString());
            for (var h : response.headers().allValues("Set-Cookie")) {
                if (h.startsWith("PRINTDROP_SESSION=")) {
                    assertThat(h).containsIgnoringCase("HttpOnly").containsIgnoringCase("SameSite=Lax");
                    cookie = h.split(";")[0];
                }
            }
            return response;
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
