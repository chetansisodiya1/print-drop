package me.chetqn.printdrop.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import me.chetqn.printdrop.dto.Requests;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.dto.Responses.Summary;
import me.chetqn.printdrop.entity.OrderFile.Stored;
import me.chetqn.printdrop.entity.PrintJob;
import me.chetqn.printdrop.entity.PrintJob.Actor;
import me.chetqn.printdrop.entity.Status;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.entity.Price.Approval;
import me.chetqn.printdrop.repository.ServiceRepository;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.FileRepository;
import me.chetqn.printdrop.repository.JobRepository;
import me.chetqn.printdrop.repository.ShopRepository;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.security.OrderTokens;
import me.chetqn.printdrop.storage.DocumentStore;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class JobService {
    private final ShopRepository shops;
    private final JobRepository jobs;
    private final FileRepository files;
    private final OrderTokens tokens;
    private final DocumentStore store;
    private final Clock clock;
    private final StorageBudget budget;
    private final ServiceRepository services;
    private final PaymentService payments;

    public JobService(ShopRepository shops, JobRepository jobs, FileRepository files, OrderTokens tokens,
                      DocumentStore store, Clock clock, StorageBudget budget, ServiceRepository services,
                      PaymentService payments) {
        this.services = services;
        this.payments = payments;
        this.shops = shops;
        this.jobs = jobs;
        this.files = files;
        this.tokens = tokens;
        this.store = store;
        this.clock = clock;
        this.budget = budget;
    }

    public List<Summary> queue(Identity user, Requests.QueueView view) {
        String shopId = shops.requireMember(user).shopId();
        var now = clock.instant();
        return jobs.queue(shopId, view, now).stream().map(row -> current(row, now)).toList();
    }

    @Transactional(readOnly = true)
    public Responses.Job detail(Identity user, String id) {
        return detail(jobs.forShop(shops.requireMember(user).shopId(), id, false));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Responses.Job change(Identity user, String id, Requests.Change request) {
        var member = shops.requireMember(user);
        var job = jobs.forShop(member.shopId(), id, true);
        Instant now = clock.instant();
        Status next = request.status();
        if (job.overdue(now) || !job.status().allowsStaffChangeTo(next)) throw stale();
        String reason = request.reason() == null ? null : request.reason().strip();
        if (next == Status.REJECTED) {
            if (reason == null || reason.isBlank()) throw ApiException.invalid("Add a reason for the customer.");
            reason = reason.replaceAll("[\\r\\n\\t]+", " ");
        } else if (reason != null) {
            throw ApiException.invalid("Only a rejected order can have a reason.");
        }
        if (next == Status.ACCEPTED) {
            var quote = services.quote(id);
            if (quote != null && quote.waiting()) throw stale();
            accept(job, quote, Approval.UNCHANGED, member.id());
        } else {
            jobs.transition(job.id(), next, now, Actor.SHOP, member.id(), reason);
        }
        return detail(jobs.forShop(member.shopId(), id, false));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Responses.Job review(Identity user, String id, Price.Review request) {
        var member = shops.requireMember(user);
        var job = jobs.forShop(member.shopId(), id, true);
        var quote = services.quote(id);
        if (job.status() != Status.SUBMITTED || job.overdue(clock.instant()) || quote == null || quote.waiting()) {
            throw stale();
        }
        var revised = Pricing.revise(quote.estimate(), request);
        if (revised.equals(quote.estimate())) {
            accept(job, quote, Approval.UNCHANGED, member.id());
        } else {
            services.revise(id, revised, request.reason().strip(), member.id(), UUID.randomUUID().toString());
        }
        return detail(jobs.forShop(member.shopId(), id, false));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Responses.Job counter(Identity user, String id, Price.Decision decision) {
        var member = shops.requireMember(user);
        var job = jobs.forShop(member.shopId(), id, true);
        accept(job, pending(id, decision), Approval.COUNTER, member.id());
        return detail(jobs.forShop(member.shopId(), id, false));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Responses.Tracking approve(String token, Price.Decision decision) {
        byte[] hash = tokens.trackingHash(token);
        var job = jobs.forTracking(hash, true);
        accept(job, pending(job.id(), decision), Approval.CUSTOMER, null);
        return tracking(jobs.forTracking(hash, false));
    }

    private Price.Quote pending(String id, Price.Decision decision) {
        var quote = services.quote(id);
        if (quote == null || !quote.waiting() || !decision.revisionId().equals(quote.revisionId())) throw stale();
        return quote;
    }

    private void accept(PrintJob job, Price.Quote quote, Approval how, String member) {
        var now = clock.instant();
        if (job.status() != Status.SUBMITTED || job.overdue(now)) throw stale();
        if (quote != null) {
            services.approve(job.id(), how, member, now);
            if (quote.current().priced() && quote.current().total() > 0) {
                payments.open(job.shopId(), job.id(), job.code(), "PRINT", quote.current().total());
            }
        }
        jobs.transition(job.id(), Status.ACCEPTED, now, how == Approval.CUSTOMER ? Actor.CUSTOMER : Actor.SHOP, member, null);
    }

    @Transactional
    public Responses.Job eta(Identity user, String id, Instant time) {
        var job = jobs.forShop(shops.requireMember(user).shopId(), id, true);
        var now = clock.instant();
        if (job.overdue(now) || !job.status().printable() || services.quote(id) == null) throw stale();
        if (time != null && (!time.isAfter(now) || !time.isBefore(job.expiresAt()))) {
            throw ApiException.invalid("Choose a future ready time before the order expires.");
        }
        services.readyAt(id, time);
        return detail(job);
    }

    public Responses.Download qr(String token) {
        var job = jobs.forTracking(tokens.trackingHash(token), false);
        return payments.qr(job.shopId(), job.id());
    }

    @Transactional
    public Responses.Download download(Identity user, String id, String fileId) {
        var job = jobs.forShop(shops.requireMember(user).shopId(), id, true);
        if (!job.status().printable() || job.deletedAt() != null || job.overdue(clock.instant())) {
            throw new ApiException(410, "Printing is available only for accepted or printing orders.");
        }
        var quote = services.quote(id);
        if (quote != null && quote.current().lines().stream().noneMatch(line -> line.id().startsWith("print-")
                && line.available() && line.files().contains(fileId))) throw ApiException.missing();
        String key = files.key(job.id(), fileId);
        budget.reserveDownload();
        // A link issued just before expiry must not extend the print window.
        long seconds = Duration.between(clock.instant(), job.expiresAt()).toSeconds();
        if (seconds < 1) throw ApiException.expired();
        return new Responses.Download(store.download(key, Duration.ofSeconds(Math.min(60, seconds))));
    }

    @Transactional(readOnly = true)
    public Responses.Tracking track(String token) {
        return tracking(jobs.forTracking(tokens.trackingHash(token), false));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Responses.Tracking cancel(String token) {
        byte[] hash = tokens.trackingHash(token);
        var job = jobs.forTracking(hash, true);
        Instant now = clock.instant();
        if (job.status() != Status.SUBMITTED || job.overdue(now)) throw stale();
        jobs.transition(job.id(), Status.CANCELLED, now, Actor.CUSTOMER, null, null);
        return tracking(jobs.forTracking(hash, false));
    }

    private Responses.Job detail(PrintJob job) {
        var row = summary(job);
        var instructions = files.list(job.id()).stream().map(Stored::file).toList();
        return new Responses.Job(row.id(), row.code(), row.status(), row.createdAt(), instructions,
                row.events(), row.reason(), row.expiresAt(), job.deletedAt(), services.quote(job.id()),
                payments.receipt(job.shopId(), job.id(), true), services.contact(job.id()));
    }

    private Responses.Tracking tracking(PrintJob job) {
        var row = summary(job);
        var shop = shops.byId(job.shopId(), false);
        var counter = new Responses.Counter(shop.name(), shop.address(), shop.slug());
        var quote = services.quote(job.id());
        return new Responses.Tracking(counter, row.code(), row.status(), row.createdAt(),
                row.events(), row.reason(), row.expiresAt(), job.deletedAt(),
                quote == null ? null : quote.receipt(), payments.receipt(job.shopId(), job.id(), false));
    }

    private Summary summary(PrintJob job) {
        return current(new Summary(job.id(), job.code(), job.status(), job.submittedAt(), job.fileCount(),
                jobs.events(job.id()), job.reason(), job.expiresAt(), null, List.of()), clock.instant());
    }

    // Honour the deadline even between scheduled sweeps, including after an outage.
    private Summary current(Summary row, Instant now) {
        if (row.expiresAt() == null || now.isBefore(row.expiresAt())) return row;
        var history = new ArrayList<>(row.events());
        history.add(new Responses.Event(Status.EXPIRED, row.expiresAt()));
        return new Summary(row.id(), row.code(), Status.EXPIRED, row.createdAt(), row.fileCount(),
                history, row.reason(), null, row.flags(), List.of());
    }

    private ApiException stale() {
        return ApiException.conflict("This action is unavailable. Check the latest order status.");
    }
}
