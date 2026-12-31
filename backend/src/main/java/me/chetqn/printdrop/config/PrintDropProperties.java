package me.chetqn.printdrop.config;

import java.net.InetAddress;
import java.net.URI;
import java.util.Base64;
import java.util.Locale;
import java.util.Set;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("printdrop")
public record PrintDropProperties(URI origin, String tokenKey, Auth auth, Storage storage, Scan scan) {
    public PrintDropProperties {
        checkOrigin(origin, "PRINTDROP_ORIGIN");
        if (tokenKey == null || Base64.getDecoder().decode(tokenKey).length != 32) {
            throw new IllegalArgumentException("PRINTDROP_TOKEN_KEY must be 32 random bytes in Base64");
        }
    }

    public record Auth(URI issuer, String clientId, String clientSecret) {
        public Auth {
            checkOrigin(issuer, "CHETQN_ISSUER");
            if (clientId.isBlank() != clientSecret.isBlank()) {
                throw new IllegalArgumentException("Set both Chetqn Auth credentials or neither");
            }
        }

        public boolean enabled() { return !clientId.isBlank(); }
    }

    public enum StorageProvider { LOCAL, R2, S3 }

    public record Storage(URI endpoint, String region, String bucket, String accessKey, String secretKey) {
        public Storage {
            checkOrigin(endpoint, "S3_ENDPOINT");
            if (region.isBlank() || accessKey.isBlank() || secretKey.isBlank()
                    || !bucket.matches("[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]")) {
                throw new IllegalArgumentException("Configure the S3 bucket, region and access keys");
            }
        }

        public StorageProvider provider() {
            if (endpoint.getHost().toLowerCase(Locale.ROOT).endsWith(".r2.cloudflarestorage.com")) {
                return StorageProvider.R2;
            }
            return endpoint.getScheme().equals("http") ? StorageProvider.LOCAL : StorageProvider.S3;
        }
    }

    public record Scan(String host, int port) {
        public Scan {
            if (port < 1 || port > 65535) throw new IllegalArgumentException("Invalid CLAMAV_PORT");
        }

        public boolean enabled() { return !host.isBlank(); }
    }

    // Use the same configured website as sign-in and the request origin guard.
    // Never advertise a development machine's address on a customer's printed QR.
    public String shopOrigin() {
        if (!"https".equals(origin.getScheme())) return null;
        String host = origin.getHost().toLowerCase(Locale.ROOT);
        if (host.endsWith(".")) host = host.substring(0, host.length() - 1);
        if (host.endsWith(".localhost") || host.endsWith(".local") || host.equals("localhost")) return null;
        if (host.startsWith("[") || host.matches("[0-9.]+")) {
            // Parse IP literals without DNS lookups. IPv6 unique local addresses use fc00::/7.
            String literal = host.startsWith("[") ? host.substring(1, host.length() - 1) : host;
            if (literal.contains("%")) return null;
            InetAddress address = InetAddress.ofLiteral(literal);
            byte[] bytes = address.getAddress();
            if (address.isLoopbackAddress() || address.isAnyLocalAddress() || address.isLinkLocalAddress()
                    || address.isSiteLocalAddress() || address.isMulticastAddress()
                    || (bytes.length == 16 && (bytes[0] & 0xfe) == 0xfc)) return null;
        } else if (!host.contains(".")) {
            return null;
        }
        return origin.toASCIIString();
    }

    void verifyProduction() {
        if (!auth.enabled() || !"https".equals(origin.getScheme()) || !"https".equals(auth.issuer().getScheme())
                || !"https".equals(storage.endpoint().getScheme())) {
            throw new IllegalStateException("Production requires Chetqn Auth credentials and HTTPS origins");
        }
        if (shopOrigin() == null) {
            throw new IllegalStateException("Set PRINTDROP_ORIGIN to the public HTTPS website for customer shop links");
        }
        if (!scan.enabled()) {
            throw new IllegalStateException("Set CLAMAV_HOST to the private document scanner in production");
        }
    }

    private static void checkOrigin(URI uri, String name) {
        if (uri == null || uri.getHost() == null || uri.getPort() == 0 || uri.getPort() > 65535
                || uri.getUserInfo() != null || !uri.getRawPath().isEmpty()
                || uri.getRawFragment() != null || uri.getRawQuery() != null || uri.toString().length() > 255
                || !("https".equals(uri.getScheme()) || ("http".equals(uri.getScheme())
                && Set.of("localhost", "127.0.0.1", "[::1]").contains(uri.getHost())))) {
            throw new IllegalArgumentException(name + " must be an HTTPS or local loopback origin without a path");
        }
    }
}
