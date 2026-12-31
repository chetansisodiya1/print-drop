package me.chetqn.printdrop.config;

import java.net.URI;
import java.util.Base64;

import me.chetqn.printdrop.config.PrintDropProperties.Auth;
import me.chetqn.printdrop.config.PrintDropProperties.Scan;
import me.chetqn.printdrop.config.PrintDropProperties.Storage;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PrintDropPropertiesTest {
    private static final String TOKEN = Base64.getEncoder().encodeToString(new byte[32]);
    private static final URI SITE = URI.create("https://print.example.test");
    private static final Auth AUTH = new Auth(URI.create("https://auth.example.test"), "client", "secret");
    private static final Storage STORAGE = new Storage(URI.create("https://r2.example.test"),
            "auto", "printdrop", "access", "secret");
    private static final Scan SCAN = new Scan("scanner", 3310);

    @Test
    void safeguardsLiveConfiguration() {
        assertThatCode(() -> new PrintDropProperties(SITE, TOKEN, AUTH, STORAGE, SCAN).verifyProduction())
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> new PrintDropProperties(SITE, TOKEN, AUTH, STORAGE, new Scan("", 3310))
                .verifyProduction()).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new PrintDropProperties(URI.create("http://127.0.0.1:5174"), TOKEN,
                AUTH, STORAGE, SCAN).verifyProduction()).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new PrintDropProperties(SITE, TOKEN, new Auth(AUTH.issuer(), "", ""),
                STORAGE, SCAN).verifyProduction()).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void onlyAdvertisesCustomerLinksForTheConfiguredPublicSite() {
        var live = new PrintDropProperties(SITE, TOKEN, AUTH, STORAGE, SCAN);
        assertThat(live.shopOrigin()).isEqualTo("https://print.example.test");
        for (String local : new String[]{"http://127.0.0.1:5174", "https://shop.localhost",
                "https://localhost", "https://127.0.0.1", "https://192.168.1.10",
                "https://[::1]", "https://[fd00::1234]", "https://printer.local"}) {
            var config = new PrintDropProperties(URI.create(local), TOKEN, AUTH, STORAGE, SCAN);
            assertThat(config.shopOrigin()).as(local).isNull();
            assertThatThrownBy(config::verifyProduction).isInstanceOf(IllegalStateException.class);
        }
    }

    @Test
    void rejectsInvalidSecretsAndNonOriginUrls() {
        assertThatThrownBy(() -> new Auth(SITE, "id", "")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new PrintDropProperties(SITE, "AA==", AUTH, STORAGE, SCAN))
                .isInstanceOf(IllegalArgumentException.class);
        for (String invalid : new String[]{"http://example.test", "https://a.example.test/path",
                "https://user@example.test", "https://example.test?query", "https://example.test:0"}) {
            assertThatThrownBy(() -> new Auth(URI.create(invalid), "", "")).isInstanceOf(IllegalArgumentException.class);
        }
    }
}
