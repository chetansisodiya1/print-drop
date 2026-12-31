package me.chetqn.printdrop;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.File;
import java.time.*;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import me.chetqn.printdrop.entity.Vacancy.*;
import me.chetqn.printdrop.repository.VacancyRepository;
import me.chetqn.printdrop.security.AdminAuthenticator;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.service.PublicFeedFixtures;
import me.chetqn.printdrop.service.VacancyClient;
import org.junit.jupiter.api.AutoClose;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

// Run explicitly via npm test. No browser traffic reaches the developer's running app.
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("local")
@DirtiesContext
class BrowserCheck {
    @AutoClose static final TestServices SERVICES = new TestServices();
    @AutoClose static final TestOffice OFFICE = new TestOffice();
    @MockitoBean VacancyClient client;

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry props) {
        SERVICES.configure(props);
        OFFICE.configure(props);
    }

    @Test
    void browserTests(@LocalServerPort int port, @Autowired SecurityFilterChain filters,
                      @Autowired VacancyRepository repository, @Autowired JdbcClient db,
                      @Autowired AdminAuthenticator authenticator) throws Exception {
        seedPublicNotice(repository);
        PublicFeedFixtures.seed(repository, client, Instant.now());
        SERVICES.issuer.enableBrowserLogin(() -> TestServices.resetRateLimits(filters));
        var command = new ArrayList<>(List.of("node", "node_modules/@playwright/test/cli.js", "test"));
        var args = System.getenv("PRINTDROP_BROWSER_ARGS");
        if (args != null) command.addAll(List.of(ApiClient.JSON.readValue(args, String[].class)));
        var builder = new ProcessBuilder(command).directory(new File("../frontend")).redirectErrorStream(true);
        builder.environment().put("PRINTDROP_TEST_API", "http://127.0.0.1:" + port);
        builder.environment().put("PRINTDROP_TEST_ORIGIN", TestIssuer.ORIGIN);
        if (command.remove("--first-admin")) {
            // A single browser and a brand new database. Forward only the disposable connection.
            command.addAll(List.of("--grep", "first admin activation", "--project=desktop"));
            var temporary = SERVICES.bootstrap().environment();
            for (var name : List.of("DB_HOST","DB_PORT","DB_USER","DB_NAME","DB_PASSWORD","CHETQN_ISSUER")) {
                builder.environment().put("PRINTDROP_TEST_" + name, temporary.get(name));
            }
        } else {
            // Independent locked test accounts let Chromium and WebKit operate concurrently.
            for (String project : List.of("desktop", "mobile")) {
                seedAdmin(port, builder, db, authenticator, project);
            }
        }
        var process = builder.start();
        try {
            process.getInputStream().transferTo(System.out);
            assertEquals(0, process.waitFor(), "Playwright failed");
        } finally {
            if (process.isAlive()) process.destroy();
        }
    }

    private void seedAdmin(int port, ProcessBuilder builder, JdbcClient db, AdminAuthenticator authenticator,
                           String project) {
        var id = UUID.randomUUID().toString();
        var user = new Identity(SERVICES.issuer.issuer(), id, "Test Member");
        var api = new ApiClient(port);
        api.login(SERVICES.issuer, id);
        var secret = authenticator.generate();
        db.sql("""
                INSERT INTO admin_accounts(issuer,subject,display_name,secret_box,recovery_digest,last_step,
                    enrolled_at,admin_since) VALUES (?,?,?,?,?,-1,UTC_TIMESTAMP(),UTC_TIMESTAMP())
                """).params(user.issuer(), id, user.displayName(), authenticator.protect(user,secret),
                authenticator.digest(authenticator.recoveryKey())).update();
        db.sql("UPDATE platform_settings SET first_admin_at=UTC_TIMESTAMP() WHERE id=1 AND first_admin_at IS NULL").update();
        builder.environment().put("PRINTDROP_TEST_SESSION_" + project, api.cookie);
        builder.environment().put("PRINTDROP_TEST_TOTP_" + project, authenticator.encode(secret));
    }

    private void seedPublicNotice(VacancyRepository repository) {
        var now = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        var notice = new Notice("auto-mp-9001", "District library recruitment", "District Library",
                "MPOnline 9001", "https://iforms.mponline.gov.in/Form/ViewDocs?rt=RuleBooks/9001",
                "https://iforms.mponline.gov.in/", now.minus(Duration.ofDays(2)), now.plus(Duration.ofDays(5)), false, null);
        var item = new Item(notice, LocalDate.ofInstant(now, ZoneId.of("Asia/Kolkata")), 0);
        var source = repository.states().stream().filter(s -> s.source() == Source.MPONLINE).findFirst().orElseThrow();
        repository.complete(repository.claim(source, now).orElseThrow(), now, now.plusSeconds(1800), null, null,
                new Snapshot(List.of(item), List.of()));
    }
}
