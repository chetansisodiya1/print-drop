package me.chetqn.printdrop;

import java.time.Duration;
import java.util.Base64;
import java.util.UUID;

import com.github.benmanes.caffeine.cache.Cache;
import me.chetqn.printdrop.security.RequestGuard;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.util.ReflectionTestUtils;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.lifecycle.Startables;
import org.testcontainers.mysql.MySQLContainer;

// Each test suite owns its users, database and private bucket.
final class TestServices implements AutoCloseable {
    private final String accessKey = UUID.randomUUID().toString().replace("-", "");
    private final String secretKey = UUID.randomUUID().toString();
    private final MySQLContainer mysql = new MySQLContainer("mysql:9.7.0");
    private final GenericContainer<?> storage = new GenericContainer<>("chrislusf/seaweedfs:4.59")
            .withEnv("AWS_ACCESS_KEY_ID", accessKey).withEnv("AWS_SECRET_ACCESS_KEY", secretKey)
            .withCommand("mini", "-dir=/data", "-admin.ui=false", "-mq.broker=false", "-s3.iam=false",
                    "-bucket=printdrop-files", "-s3.allowedOrigins=" + TestIssuer.ORIGIN)
            .withExposedPorts(8333).waitingFor(Wait.forHttp("/printdrop-files/").forStatusCode(403)
                    .withStartupTimeout(Duration.ofSeconds(60)));
    final TestIssuer issuer = new TestIssuer();

    ProcessBuilder bootstrap() {
        var command = new ProcessBuilder("bash", "../scripts/admin.sh", "--external-db");
        var env = command.environment();
        env.put("DB_HOST", mysql.getHost());
        env.put("DB_PORT", mysql.getMappedPort(3306).toString());
        env.put("DB_USER", mysql.getUsername());
        env.put("DB_NAME", mysql.getDatabaseName());
        env.put("DB_PASSWORD", mysql.getPassword());
        env.put("CHETQN_ISSUER", issuer.issuer());
        return command;
    }

    // All test browsers share one loopback IP, even when they represent unrelated shops.
    static void resetRateLimits(SecurityFilterChain filters) {
        var guard = filters.getFilters().stream().filter(RequestGuard.class::isInstance).findFirst().orElseThrow();
        ((Cache<?, ?>) ReflectionTestUtils.getField(guard, "limits")).invalidateAll();
    }

    void configure(DynamicPropertyRegistry props) {
        Startables.deepStart(mysql, storage).join();
        props.add("spring.datasource.url", () -> mysql.getJdbcUrl()
                + (mysql.getJdbcUrl().contains("?") ? "&" : "?") + "allowPublicKeyRetrieval=true&connectionTimeZone=UTC");
        props.add("spring.datasource.username", mysql::getUsername);
        props.add("spring.datasource.password", mysql::getPassword);
        props.add("printdrop.token-key", () -> Base64.getEncoder().encodeToString(new byte[32]));
        props.add("printdrop.origin", () -> TestIssuer.ORIGIN);
        props.add("printdrop.vacancies.enabled", () -> "false");
        props.add("printdrop.scan.host", () -> "");
        props.add("printdrop.limits.bytes", () -> "10000000000");
        props.add("printdrop.limits.class-a", () -> "1000000");
        props.add("printdrop.limits.class-b", () -> "10000000");
        props.add("printdrop.limits.billing-day", () -> "1");
        props.add("printdrop.limits.uploads-paused", () -> "false");
        props.add("printdrop.limits.admin-subject", () -> "test-storage-admin");
        props.add("printdrop.storage.region", () -> "us-east-1");
        props.add("printdrop.storage.bucket", () -> "printdrop-files");
        props.add("printdrop.auth.issuer", issuer::issuer);
        props.add("printdrop.auth.client-id", () -> TestIssuer.CLIENT);
        props.add("printdrop.auth.client-secret", () -> TestIssuer.SECRET);
        props.add("printdrop.storage.access-key", () -> accessKey);
        props.add("printdrop.storage.secret-key", () -> secretKey);
        props.add("printdrop.storage.endpoint", () -> "http://127.0.0.1:" + storage.getMappedPort(8333));
    }

    @Override
    public void close() {
        try (mysql; storage; issuer) {
            // Close all three even if a container fails to stop.
        }
    }
}
