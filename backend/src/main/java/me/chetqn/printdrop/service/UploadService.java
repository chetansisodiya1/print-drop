package me.chetqn.printdrop.service;

import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.UUID;

import me.chetqn.printdrop.dto.Responses.Submitted;
import me.chetqn.printdrop.dto.Responses.UploadPlan;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.OrderFile.Stored;
import me.chetqn.printdrop.entity.PrintJob;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.repository.ServiceRepository;
import me.chetqn.printdrop.entity.Status;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.FileRepository;
import me.chetqn.printdrop.repository.JobRepository;
import me.chetqn.printdrop.repository.ShopRepository;
import me.chetqn.printdrop.security.OrderTokens;
import me.chetqn.printdrop.storage.DocumentStore;
import me.chetqn.printdrop.storage.DocumentVerifier;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class UploadService {
    private static final Duration DRAFT_LIFETIME = Duration.ofMinutes(30);
    private static final long PUT_SECONDS = 600;
    private final ShopRepository shops;
    private final JobRepository jobs;
    private final FileRepository files;
    private final DocumentStore store;
    private final DocumentVerifier verifier;
    private final OrderTokens tokens;
    private final TransactionTemplate transactions;
    private final Clock clock;
    private final StorageBudget budget;
    private final ServiceRepository services;

    public UploadService(ShopRepository shops, JobRepository jobs, FileRepository files,
                         DocumentStore store, DocumentVerifier verifier, OrderTokens tokens,
                         TransactionTemplate transactions, Clock clock, StorageBudget budget, ServiceRepository services) {
        this.services = services;
        this.shops = shops;
        this.jobs = jobs;
        this.files = files;
        this.store = store;
        this.verifier = verifier;
        this.tokens = tokens;
        this.transactions = transactions;
        this.clock = clock;
        this.budget = budget;
    }

    private record Draft(PrintJob job, List<Stored> files, boolean fresh) {}

    public UploadPlan plan(String slug, List<OrderFile> requested, String key, Price.Options selection) {
        byte[] hash = tokens.requestHash(key);
        Draft draft = reserve(slug, requested, hash, selection == null ? Price.Options.BASIC : selection);
        PrintJob job = draft.job();
        String token = tokens.upload(job.id());
        if (job.status() != Status.UPLOADING) return new UploadPlan(job.id(), token, List.of());

        var missing = draft.files();
        if (!draft.fresh()) {
            budget.reserveChecks(missing.size(), false);
            missing = missing.stream().filter(file -> !store.exists(file.key())).toList();
            if (!missing.isEmpty()) budget.reserveRetry(job.shopId(), requested, missing.size());
        }
        var targets = missing.stream().map(file -> store.upload(file, validity(job))).toList();
        return new UploadPlan(job.id(), token, targets);
    }

    private Draft reserve(String slug, List<OrderFile> requested, byte[] hash, Price.Options options) {
        // The unique indexes arbitrate simultaneous requests and rare pickup-code collisions.
        for (int attempt = 0; attempt < 4; attempt++) {
            try {
                return transactions.execute(tx -> createOrResume(slug, requested, hash, options));
            } catch (DuplicateKeyException ignored) {
                // Retry in a new transaction so the winner is visible under MySQL repeatable read.
            }
        }
        throw ApiException.conflict("Could not reserve an order code. Please retry.");
    }

    private Draft createOrResume(String slug, List<OrderFile> requested, byte[] hash, Price.Options options) {
        var counter = shops.bySlug(slug);
        var found = jobs.findRequest(counter.id(), hash);
        if (found.isPresent()) {
            PrintJob job = found.get();
            var saved = files.list(job.id());
            if (!requested.equals(saved.stream().map(Stored::file).toList()) ||
                    !services.sameSelection(job.id(), options)) {
                throw ApiException.conflict("The same request key was used for a different order.");
            }
            if (job.status() == Status.UPLOADING) {
                budget.checkSubmission(counter.id(), requested);
                validity(job);
                PrintOptions.validate(counter.shop(), requested);
            }
            return new Draft(job, saved, false);
        }
        PrintOptions.validate(counter.shop(), requested);
        var settings = services.settings(counter.id());
        if (settings.version() != options.version()) {
            throw ApiException.conflict("The shop changed its rates. Refresh and check the estimate again.");
        }
        var estimate = Pricing.calculate(settings.card().published(), requested, options);
        var now = clock.instant();
        var job = new PrintJob(UUID.randomUUID().toString(), counter.id(), tokens.counterCode(),
                Status.UPLOADING, requested.size(), now.plus(DRAFT_LIFETIME), null, null, null, null, null);
        jobs.insert(job, now, hash);
        services.insert(job.id(), options, estimate);
        var stored = files.insert(job.id(), requested);
        budget.reserveUpload(counter.id(), requested);
        return new Draft(job, stored, true);
    }

    private Duration validity(PrintJob job) {
        long remaining = Duration.between(clock.instant(), job.uploadDeadline()).toSeconds();
        if (remaining < 1) throw ApiException.expired();
        return Duration.ofSeconds(Math.min(PUT_SECONDS, remaining));
    }

    public Submitted complete(String id, String uploadToken, String key) {
        tokens.verifyUpload(id, uploadToken);
        byte[] hash = tokens.requestHash(key);
        PrintJob draft = jobs.forUpload(id, false);
        if (draft.status() != Status.UPLOADING) return receipt(draft, hash);
        validity(draft);
        var stored = files.list(id);
        if (stored.size() != draft.fileCount()) throw ApiException.missing();
        var documents = stored.stream().map(Stored::file).toList();
        budget.checkSubmission(draft.shopId(), documents);

        // Network and parsing work never hold a JDBC connection or a database lock.
        budget.reserveChecks(stored.size(), true);
        verifier.verify(stored);
        return transactions.execute(tx -> {
            var job = jobs.forUpload(id, true);
            if (job.status() != Status.UPLOADING) return receipt(job, hash);
            var shop = shops.byId(job.shopId(), true);
            PrintOptions.validate(shop, documents);
            budget.checkSubmission(job.shopId(), documents);
            var now = clock.instant();
            if (!now.isBefore(job.uploadDeadline())) throw ApiException.expired();
            String tracking = tokens.tracking(id);
            jobs.submit(id, hash, tokens.trackingHash(tracking), now);
            return new Submitted(tracking);
        });
    }

    private Submitted receipt(PrintJob job, byte[] hash) {
        if (!MessageDigest.isEqual(job.completionHash(), hash)) {
            throw ApiException.conflict("This order was already submitted with another request key.");
        }
        return new Submitted(tokens.tracking(job.id()));
    }
}
