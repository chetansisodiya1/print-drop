package me.chetqn.printdrop.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;

import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.config.StorageLimits;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.StorageRepository;
import me.chetqn.printdrop.repository.StorageRepository.Usage;
import me.chetqn.printdrop.security.Identity;
import org.junit.jupiter.api.Test;

class StorageBudgetTest {
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-23T08:00:00Z"), ZoneOffset.UTC);
    private static final Identity ADMIN = new Identity("https://issuer.example", "owner", "Owner");
    private final StorageRepository repository = mock(StorageRepository.class);

    private StorageBudget budget(boolean stop) {
        var auth = new PrintDropProperties.Auth(URI.create(ADMIN.issuer()), "client", "secret");
        var storage = new PrintDropProperties.Storage(URI.create("https://example.r2.cloudflarestorage.com"),
                "auto", "printdrop-files", "access", "secret");
        var config = new PrintDropProperties(URI.create("https://app.example"),
                Base64.getEncoder().encodeToString(new byte[32]), auth, storage, null);
        return new StorageBudget(repository, new StorageLimits(1000, 100, 100, 15, stop, "owner"), CLOCK, config);
    }

    @Test
    void manualResumeCannotOverrideServerPauseAndDoesNotStopExistingOrders() {
        var current = new Usage(15, 2, 1, LocalDate.of(2026, 12, 15), false);
        when(repository.usage(anyBoolean())).thenReturn(current);
        var budget = budget(true);
        var dashboard = budget.pause(ADMIN, "shop", false);
        assertThat(dashboard.configuredPause()).isTrue();
        assertThat(dashboard.uploadsPaused()).isTrue();
        assertThat(dashboard.readsPaused()).isFalse();
        assertThat(dashboard.resetsAt()).isEqualTo(Instant.parse("2027-01-15T00:00:00Z"));
        var file = mock(OrderFile.class);
        when(file.sizeBytes()).thenReturn(500L);
        assertThatThrownBy(() -> budget.reserveUpload("shop", List.of(file))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> budget.reserveChecks(1, true)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> budget.checkSubmission("shop", List.of(file))).isInstanceOf(ApiException.class);
        budget.reserveDownload();
        verify(repository).save(new Usage(15, 2, 2, current.periodStart(), false));
        budget.release("shop", 15);
        verify(repository).releaseShop("shop", 15);
        verify(repository).release(15);
    }

    @Test
    void sameSubjectAtADifferentIssuerCannotPauseThePlatform() {
        var other = new Identity("https://other.example", ADMIN.subject(), ADMIN.displayName());
        assertThatThrownBy(() -> budget(false).pause(other, "shop", true))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(403));
        verify(repository, never()).pause(anyBoolean());
    }

    @Test
    void requestRolloverDoesNotClearAnExistingStorageOrManualPause() {
        var previous = LocalDate.of(2026, 11, 15);
        when(repository.usage(anyBoolean())).thenReturn(new Usage(800, 80, 90, previous, false),
                new Usage(200, 80, 90, previous, true));
        var budget = budget(false);
        var current = budget.dashboard(ADMIN, "shop");
        assertThat(current.bytes().percent()).isEqualTo(80);
        assertThat(current.classA().used()).isZero();
        assertThat(current.classB().used()).isZero();
        assertThat(current.uploadsPaused()).isTrue();
        var manual = budget.dashboard(ADMIN, "shop");
        assertThat(manual.manualPause()).isTrue();
        assertThat(manual.uploadsPaused()).isTrue();
        assertThat(manual.readsPaused()).isFalse();
    }
}
