package me.chetqn.printdrop.service;

import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import me.chetqn.printdrop.entity.Vacancy.*;
import me.chetqn.printdrop.repository.VacancyRepository;
import me.chetqn.printdrop.repository.VacancyRepository.Lease;
import me.chetqn.printdrop.repository.VacancyRepository.State;
import me.chetqn.printdrop.security.Identity;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import static me.chetqn.printdrop.entity.Vacancy.Source.*;

@Service
public class VacancyFeed {
    private static final Logger LOG = LoggerFactory.getLogger(VacancyFeed.class);
    private final Clock clock;
    private final ShopService owners;
    private final VacancyRepository repository;
    private final VacancyClient client;
    private final boolean enabled;
    private final Duration interval;

    public VacancyFeed(Clock clock, ShopService owners, VacancyRepository repository, VacancyClient client,
                       @Value("${printdrop.vacancies.enabled}") boolean enabled,
                       @Value("${printdrop.vacancies.interval}") Duration interval) {
        this.clock = clock;
        this.owners = owners;
        this.repository = repository;
        this.client = client;
        this.enabled = enabled;
        this.interval = interval;
        if (interval.compareTo(Duration.ofMinutes(5)) < 0 || interval.compareTo(Duration.ofDays(1)) > 0)
            throw new IllegalArgumentException("Set VACANCY_SYNC_INTERVAL between 5m and 24h");
    }

    public record Result(List<Lead> jobs, Instant refreshedAt, boolean stale) {}
    record Data(Map<Source, List<Item>> notices, List<Offer> offers, Updates updates,
                boolean refreshing, boolean partial) {}
    private final Cache<Offer, Optional<Offer>> details = Caffeine.newBuilder()
            .maximumSize(512).expireAfterWrite(Duration.ofMinutes(30)).build();
    private final Cache<Offer, Boolean> unavailable = Caffeine.newBuilder()
            .maximumSize(512).expireAfterWrite(Duration.ofSeconds(45)).build();

    public Result discover(Identity user) {
        owners.requireOwner(user);
        var jobs = new ArrayList<Lead>();
        Instant last = null;
        boolean failed = false;
        for (var row : repository.rows()) {
            var state = row.state();
            if (!state.source().leadsOnly()) continue;
            failed |= stale(state) || repository.stopped(state.source()) != null;
            if (!freshEnough(state)) continue;
            jobs.addAll(row.snapshot().leads());
            if (last == null || last.isBefore(state.checkedAt())) last = state.checkedAt();
        }
        jobs.sort(Comparator.comparing(Lead::published).reversed());
        return new Result(List.copyOf(jobs), last, failed);
    }

    public Updates status() {
        return new Updates(enabled, repository.states().stream().map(this::status).toList());
    }

    private Status status(State state) {
        var source = state.source();
        return new Status(source.label, state.checkedAt(), state.nextCheck(), stale(state),
                repository.stopped(source), source.leadsOnly());
    }

    Data current(boolean owner) {
        var items = new EnumMap<Source, List<Item>>(Source.class);
        var offers = new ArrayList<Offer>();
        var status = new ArrayList<Status>();
        boolean refreshing = false, partial = false;
        for (var row : repository.rows()) {
            var state = row.state();
            var source = state.source();
            var stopped = repository.stopped(source);
            if (owner) status.add(status(state));
            if (source.leadsOnly()) continue;
            refreshing |= enabled && state.checkedAt() == null && state.failures() == 0 && stopped == null;
            partial |= enabled && (stopped != null || stale(state));
            if (stopped != null || state.checkedAt() == null) continue;
            if (source.official()) {
                // Keep checked references visible after an outage, without accepting new files.
                var notices = row.snapshot().items();
                items.put(source, freshEnough(state) ? notices : notices.stream()
                        .map(i -> new Item(i.notice(), i.firstSeen(), i.changedOn(), 2)).toList());
            } else if (freshEnough(state)) for (var offer : row.snapshot().offers()) {
                // A detail response may disprove a listing's provider, dates or identity.
                if (!Optional.empty().equals(details.getIfPresent(offer))) offers.add(offer);
            }
        }
        return new Data(Collections.unmodifiableMap(items), List.copyOf(offers),
                owner ? new Updates(enabled, status) : null, refreshing, partial);
    }

    // This is only called on opening a validated scholarship, never on search or inside a submission.
    Optional<Offer> detail(Offer selected) {
        if (selected.attribution().source() != SCHOLAR_KHOJ) return Optional.of(selected);
        if (repository.stopped(SCHOLAR_KHOJ) != null) return Optional.empty();
        var result = details.get(selected, offer -> {
            if (unavailable.getIfPresent(offer) != null) return null;
            try {
                return client.details(offer);
            } catch (FreeSourceHttp.StopSource stop) {
                stop(SCHOLAR_KHOJ, stop.reason);
                return Optional.empty();
            } catch (Exception ex) {
                if (ex instanceof InterruptedException) Thread.currentThread().interrupt();
                unavailable.put(offer, true);
                return null;
            }
        });
        if (repository.stopped(SCHOLAR_KHOJ) != null) return Optional.empty();
        // Transient outage or local budget exhausted: keep the trusted official link, no guessed checklist.
        return result == null ? Optional.of(selected) : result;
    }

    private boolean freshEnough(State state) {
        return state.checkedAt() != null && !state.checkedAt().isBefore(clock.instant().minus(Duration.ofDays(1)));
    }

    private void stop(Source source, Stop reason) {
        LOG.warn("Free feed {} stopped ({}). Manual review required.", source, reason);
        try {
            repository.stop(source, reason, clock.instant());
        } catch (org.springframework.dao.DataAccessException ex) {
            LOG.error("Could not save the stop for {}. It remains blocked here. Will retry the write.", source);
        }
    }

    private boolean stale(State state) {
        return state.failures() > 0 || (state.checkedAt() != null &&
                state.checkedAt().isBefore(clock.instant().minus(period(state.source())).minus(Duration.ofMinutes(5))));
    }

    private Duration period(Source source) {
        return switch (source) {
            case FREE_JOB_ALERT -> Duration.ofHours(1);
            case SCHOLAR_KHOJ -> Duration.ofMinutes(30);
            default -> interval;
        };
    }

    @Scheduled(initialDelayString = "1s", fixedDelayString = "1m")
    public void tick() {
        if (!enabled) return;
        repository.loadStops();
        // Independent publishers cannot delay the others or block a customer request.
        try (var workers = Executors.newFixedThreadPool(4, Thread.ofVirtual().factory())) {
            for (var state : repository.states()) {
                if (Thread.currentThread().isInterrupted()) return;
                repository.claim(state, clock.instant()).ifPresent(lease -> workers.execute(() -> refresh(lease)));
            }
        }
    }

    private void refresh(Lease lease) {
        var state = lease.state();
        try {
            var result = client.fetch(state);
            var previous = repository.read(state);
            var now = clock.instant();
            var next = reconcile(state.source(), previous, result, now);
            repository.complete(lease, now, now.plus(period(state.source())), result.etag(), result.modified(),
                    state.revision() != 0 && previous.equals(next) ? null : next);
        } catch (FreeSourceHttp.StopSource stop) {
            stop(state.source(), stop.reason);
        } catch (Exception ex) {
            if (ex instanceof InterruptedException) Thread.currentThread().interrupt();
            long minutes = Math.min(period(state.source()).toMinutes(), 5L << Math.min(state.failures(), 4));
            repository.retry(lease, clock.instant().plus(Duration.ofMinutes(minutes)));
            LOG.warn("Vacancy refresh failed for {} ({}). Retrying in {} minutes.",
                    state.source(), ex.getClass().getSimpleName(), minutes);
        }
    }

    static Snapshot reconcile(Source source, Snapshot previous, VacancyClient.Result result, Instant now) {
        if (source.leadsOnly()) {
            return result.unchanged() ? previous : new Snapshot(List.of(), result.leads());
        }
        if (!source.official()) {
            if (result.unchanged()) return previous;
            if (source == SCHOLAR_KHOJ) return new Snapshot(List.of(), List.of(), result.offers());
            // Rolling feeds may drop yesterday's open jobs. Keep only bounded, dated alerts in RAM.
            var alerts = new LinkedHashMap<String, Offer>();
            for (var offer : result.offers()) alerts.put(offer.form().id(), offer);
            for (var old : previous.offers()) {
                var f = old.form();
                if (result.observedArticles().contains(RecruitmentAlerts.articleKey(old.attribution().article()))) continue;
                if (f.closesAt() != null && f.closesAt().isAfter(now)
                        && f.verifiedOn().isAfter(LocalDate.ofInstant(now, FormRules.INDIA).minusDays(45)))
                    alerts.putIfAbsent(f.id(), old);
            }
            return new Snapshot(List.of(), List.of(), alerts.values().stream().limit(400).toList());
        }
        var today = LocalDate.ofInstant(now, FormRules.INDIA);
        var items = new TreeMap<String, Item>();
        for (var old : previous.items()) {
            var notice = old.notice();
            if (!retain(source, notice, now, today)) continue;
            // A missing notice is not evidence of an extension. Two complete checks without it
            // pause new submissions. A failed request never counts as a missed appearance.
            int misses = result.unchanged() && old.misses() == 0 ? 0 : Math.min(2, old.misses() + 1);
            items.put(notice.id(), new Item(notice, old.firstSeen(), old.changedOn(), misses));
        }
        if (!result.unchanged()) {
            if (result.notices().isEmpty()) throw new IllegalArgumentException("Missing official listings");
            var seen = new HashSet<String>();
            var links = new HashSet<String>();
            for (var notice : result.notices()) {
                if (!retain(source, notice, now, today)) continue;
                links.add(notice.link());
                Item old = items.get(notice.id());
                if (!seen.add(notice.id()) && !old.notice().equals(notice))
                    throw new IllegalArgumentException("Conflicting dates for a single notice");
                var changed = old != null && old.notice().equals(notice) ? old.changedOn() : today;
                items.put(notice.id(), new Item(notice, old == null ? today : old.firstSeen(), changed, 0));
            }
            // A new advertisement now occupying the same URL is stronger evidence than a missing row.
            items.replaceAll((id, item) -> item.misses() == 1 && links.contains(item.notice().link())
                    ? new Item(item.notice(), item.firstSeen(), item.changedOn(), 2) : item);
        }
        return new Snapshot(List.copyOf(items.values()), List.of());
    }

    private static boolean retain(Source source, Notice notice, Instant now, LocalDate today) {
        if (source == MPPSC || source == UPSC_ADS) {
            return !notice.announcedOn().isAfter(today) && !notice.announcedOn().isBefore(today.minusDays(90));
        }
        return !notice.closesAt().isBefore(now.minus(Duration.ofDays(30)))
                && !notice.closesAt().isAfter(now.plus(Duration.ofDays(366)));
    }
}
