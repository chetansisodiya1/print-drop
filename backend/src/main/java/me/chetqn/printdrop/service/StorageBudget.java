package me.chetqn.printdrop.service;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;

import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.config.StorageLimits;
import me.chetqn.printdrop.dto.Responses.Availability;
import me.chetqn.printdrop.dto.Responses.Meter;
import me.chetqn.printdrop.dto.Responses.Storage;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.StorageRepository;
import me.chetqn.printdrop.repository.StorageRepository.Usage;
import me.chetqn.printdrop.security.Identity;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class StorageBudget {
    private static final Logger log = LoggerFactory.getLogger(StorageBudget.class);
    private static final int EARLY = 60, PAUSE = 80, CRITICAL = 90;
    private final StorageRepository repository;
    private final StorageLimits limits;
    private final Clock clock;
    private final String issuer;
    private final PrintDropProperties.StorageProvider provider;

    public StorageBudget(StorageRepository repository, StorageLimits limits, Clock clock, PrintDropProperties config) {
        this.repository = repository;
        this.limits = limits;
        this.clock = clock;
        this.issuer = config.auth().issuer().toString();
        this.provider = config.storage().provider();
    }

    // Reserve bytes together with the new draft. Re-issued links cost requests but no extra bytes.
    public void reserveUpload(String shop, List<OrderFile> files) {
        chargeUpload(shop, files, files.stream().mapToLong(OrderFile::sizeBytes).sum(), files.size());
    }

    public void reserveRetry(String shop, List<OrderFile> files, int missing) {
        chargeUpload(shop, files, 0, missing);
    }

    private void chargeUpload(String shop, List<OrderFile> files, long bytes, int puts) {
        repository.reserveShop(shop, bytes, files.size(), largest(files));
        Usage current = usage(true);
        if (paused(current) || current.bytes() + bytes > threshold(limits.bytes(), PAUSE)
                || current.classA() + puts > threshold(limits.classA(), PAUSE)) throw unavailable();
        charge(current, bytes, puts, 0);
    }

    // HEADs for resumed uploads and verification GETs are charged before any storage I/O.
    // An already admitted draft may finish verification using the headroom up to 90%.
    public void reserveChecks(int reads, boolean verification) {
        Usage current = usage(true);
        if (stopped(current) || (!verification && paused(current))
                || current.classB() + reads > threshold(limits.classB(), verification ? CRITICAL : PAUSE)) {
            throw unavailable();
        }
        charge(current, 0, 0, reads);
    }

    private static long largest(List<OrderFile> files) {
        return files.stream().mapToLong(OrderFile::sizeBytes).max().orElse(0);
    }

    public void checkSubmission(String shop, List<OrderFile> files) {
        repository.reserveShop(shop, 0, files.size(), largest(files));
        if (stopped(usage(true))) throw unavailable();
    }

    public void reserveDownload() {
        Usage current = usage(true);
        if (readsPaused(current)) {
            throw new ApiException(429, "Document access is temporarily paused. Please try again later.");
        }
        charge(current, 0, 0, 1);
    }

    public void release(String shop, long bytes) {
        repository.releaseShop(shop, bytes);
        repository.release(bytes);
    }

    @Transactional(readOnly = true)
    public Availability availability(String shop) {
        Usage current = usage(false);
        return new Availability(paused(current) || repository.shopPaused(shop), readsPaused(current));
    }

    @Transactional(readOnly = true)
    public Storage dashboard(Identity owner, String shop) {
        return report(owner, isAdmin(owner) && !repository.platformManaged(false), repository.shopPaused(shop));
    }

    @Transactional(readOnly = true)
    public Storage platform(Identity admin, boolean maintenance) {
        return report(admin, true, maintenance);
    }

    private Storage report(Identity owner, boolean admin, boolean intakePaused) {
        Usage current = usage(false);
        return new Storage(meter(current.bytes(), limits.bytes(), admin),
                meter(current.classA(), limits.classA(), admin), meter(current.classB(), limits.classB(), admin),
                limits.nextPeriod(current.periodStart()).atStartOfDay(ZoneOffset.UTC).toInstant(),
                paused(current) || intakePaused, readsPaused(current), current.paused(), limits.uploadsPaused(),
                admin, provider, owner.subject());
    }

    public Storage pause(Identity owner, String shop, boolean paused) {
        // The original optional operator shortcut closes permanently after platform setup.
        if (!isAdmin(owner) || repository.platformManaged(true)) throw ApiException.forbidden();
        repository.pause(paused);
        return dashboard(owner, shop);
    }

    private boolean isAdmin(Identity owner) {
        return !limits.adminSubject().isBlank() && issuer.equals(owner.issuer())
                && limits.adminSubject().equals(owner.subject());
    }

    private Usage usage(boolean lock) {
        // Re-read the period after acquiring the lock, especially across midnight UTC.
        Usage current = repository.usage(lock);
        LocalDate today = clock.instant().atZone(ZoneOffset.UTC).toLocalDate();
        return current.inPeriod(limits.periodStart(today));
    }

    private void charge(Usage current, long bytes, int a, int b) {
        var next = new Usage(current.bytes() + bytes, current.classA() + a, current.classB() + b,
                current.periodStart(), current.paused());
        repository.save(next);
        warn("Reserved storage", current.bytes(), next.bytes(), limits.bytes());
        warn("Class A", current.classA(), next.classA(), limits.classA());
        warn("Class B", current.classB(), next.classB(), limits.classB());
    }

    private void warn(String name, long before, long after, long limit) {
        if (before == after) return;
        for (int percent : new int[]{EARLY, PAUSE, CRITICAL}) {
            long boundary = threshold(limit, percent);
            if (before < boundary && after >= boundary) log.warn("{} reached {}% of the PrintDrop budget", name, percent);
        }
    }

    private boolean stopped(Usage current) {
        return limits.uploadsPaused() || current.paused();
    }

    private boolean paused(Usage current) {
        return stopped(current) || current.bytes() >= threshold(limits.bytes(), PAUSE)
                || current.classA() >= threshold(limits.classA(), PAUSE)
                || current.classB() >= threshold(limits.classB(), PAUSE);
    }

    private boolean readsPaused(Usage current) {
        return current.classB() >= threshold(limits.classB(), CRITICAL);
    }

    private static long threshold(long limit, int percent) {
        return Math.ceilDiv(limit * percent, 100);
    }

    private Meter meter(long used, long limit, boolean admin) {
        // Other owners see whole percentages, never individual shops' counts or documents.
        return new Meter(limit, used * 100 / limit, admin ? used : null);
    }

    private ApiException unavailable() {
        return new ApiException(429, "New uploads are temporarily unavailable. Please try again later.");
    }
}
