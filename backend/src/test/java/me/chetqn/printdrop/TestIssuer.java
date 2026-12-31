package me.chetqn.printdrop;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.Date;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jose.jwk.Curve;
import com.nimbusds.jose.jwk.ECKey;
import com.nimbusds.jose.jwk.gen.ECKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import tools.jackson.databind.json.JsonMapper;

// Test-only OIDC issuer. Real Spring Security login, code exchange, PKCE and ES256 verification.
final class TestIssuer implements AutoCloseable {
    static final String ORIGIN = "http://127.0.0.1:5179";
    static final String CLIENT = "printdrop-test";
    static final String SECRET = UUID.randomUUID().toString();
    private final JsonMapper json = new JsonMapper();
    private final Map<String, Grant> grants = new ConcurrentHashMap<>();
    private final HttpServer server;
    private final ECKey key;

    private record Grant(String sub, String challenge, String nonce) {}

    TestIssuer() {
        try {
            key = new ECKeyGenerator(Curve.P_256).keyID("test-key").generate();
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/.well-known/openid-configuration", http -> respond(http, 200, Map.of(
                    "issuer", issuer(), "authorization_endpoint", issuer() + "/oauth2/authorize",
                    "token_endpoint", issuer() + "/oauth2/token", "jwks_uri", issuer() + "/oauth2/jwks",
                    "id_token_signing_alg_values_supported", new String[]{"ES256"},
                    "response_types_supported", new String[]{"code"}, "subject_types_supported", new String[]{"public"},
                    "token_endpoint_auth_methods_supported", new String[]{"client_secret_basic"},
                    "code_challenge_methods_supported", new String[]{"S256"})));
            server.createContext("/oauth2/jwks", http ->
                    respond(http, 200, Map.of("keys", new Object[]{key.toPublicJWK().toJSONObject()})));
            server.createContext("/oauth2/token", this::token);
            server.start();
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    String issuer() { return "http://127.0.0.1:" + server.getAddress().getPort(); }

    void enableBrowserLogin(Runnable onNewShop) {
        server.createContext("/oauth2/authorize", http -> {
            try (http) {
                onNewShop.run();
                var callback = authorize(issuer() + http.getRequestURI(), UUID.randomUUID().toString(), false);
                http.getResponseHeaders().set("Location", ORIGIN + callback);
                http.sendResponseHeaders(302, -1);
            }
        });
    }

    String authorize(String redirect, String sub, boolean wrongNonce) {
        assertThat(redirect).startsWith(issuer() + "/oauth2/authorize?");
        var params = params(URI.create(redirect).getRawQuery());
        assertThat(params).containsEntry("client_id", CLIENT).containsEntry("code_challenge_method", "S256")
                .containsEntry("redirect_uri", ORIGIN + "/auth/callback").containsEntry("response_type", "code");
        assertThat(params.get("scope").split(" ")).containsExactlyInAnyOrder("openid", "profile");
        assertThat(params.get("code_challenge")).matches("[A-Za-z0-9_-]{43}");
        assertThat(params.get("nonce")).isNotBlank();
        String code = UUID.randomUUID().toString();
        grants.put(code, new Grant(sub, params.get("code_challenge"), wrongNonce ? "bad" : params.get("nonce")));
        return "/auth/callback?code=" + code + "&state=" + URLEncoder.encode(params.get("state"), UTF_8);
    }

    private void token(HttpExchange http) throws IOException {
        try {
            var form = params(new String(http.getRequestBody().readAllBytes(), UTF_8));
            var grant = grants.remove(form.get("code"));
            String basic = "Basic " + Base64.getEncoder().encodeToString((CLIENT + ":" + SECRET).getBytes(UTF_8));
            String challenge = Base64.getUrlEncoder().withoutPadding().encodeToString(
                    MessageDigest.getInstance("SHA-256").digest(form.get("code_verifier").getBytes(UTF_8)));
            if (!basic.equals(http.getRequestHeaders().getFirst("Authorization")) || grant == null
                    || !challenge.equals(grant.challenge()) || !"authorization_code".equals(form.get("grant_type"))
                    || !(ORIGIN + "/auth/callback").equals(form.get("redirect_uri"))) {
                respond(http, 400, Map.of("error", "invalid_grant"));
                return;
            }
            var now = Instant.now();
            var claims = new JWTClaimsSet.Builder().issuer(issuer()).audience(CLIENT)
                    .subject(grant.sub()).issueTime(Date.from(now)).expirationTime(Date.from(now.plusSeconds(300)))
                    .claim("nonce", grant.nonce()).claim("name", "Test Member").build();
            var token = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.ES256).keyID(key.getKeyID()).build(), claims);
            token.sign(new ECDSASigner(key));
            respond(http, 200, Map.of("access_token", "test-access-token", "token_type", "Bearer",
                    "expires_in", 300, "scope", "openid profile", "id_token", token.serialize()));
        } catch (Exception ex) {
            respond(http, 400, Map.of("error", "invalid_request"));
        }
    }

    private Map<String, String> params(String query) {
        return Arrays.stream(query.split("&")).map(pair -> pair.split("=", 2))
                .collect(Collectors.toMap(pair -> pair[0], pair -> URLDecoder.decode(pair[1], UTF_8)));
    }

    private void respond(HttpExchange http, int status, Object body) throws IOException {
        try (http) {
            byte[] bytes = json.writeValueAsBytes(body);
            http.getResponseHeaders().set("Content-Type", "application/json");
            http.sendResponseHeaders(status, bytes.length);
            http.getResponseBody().write(bytes);
        }
    }

    @Override
    public void close() { server.stop(0); }
}
