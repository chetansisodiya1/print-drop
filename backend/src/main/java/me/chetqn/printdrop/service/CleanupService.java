package me.chetqn.printdrop.service;

import java.time.Clock;

import me.chetqn.printdrop.entity.PrintJob.Actor;
import me.chetqn.printdrop.entity.Status;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.FileRepository;
import me.chetqn.printdrop.repository.JobRepository;
import me.chetqn.printdrop.storage.DocumentStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class CleanupService {
    private static final Logger log = LoggerFactory.getLogger(CleanupService.class);
    private final JobRepository jobs;
    private final FileRepository files;
    private final DocumentStore store;
    private final TransactionTemplate transactions;
    private final Clock clock;
    private final StorageBudget budget;

    public CleanupService(JobRepository jobs, FileRepository files, DocumentStore store,
                          TransactionTemplate transactions, Clock clock, StorageBudget budget) {
        this.jobs = jobs;
        this.files = files;
        this.store = store;
        this.transactions = transactions;
        this.clock = clock;
        this.budget = budget;
    }

    @Scheduled(fixedDelayString = "${printdrop.cleanup-delay}")
    public void run() {
        transactions.executeWithoutResult(tx -> {
            for (var job : jobs.overdue(clock.instant())) {
                jobs.transition(job.id(), Status.EXPIRED, job.expiresAt(), Actor.SYSTEM, null, null);
            }
        });

        int consecutiveFailures = 0;
        for (int i = 0; i < 100; i++) {
            var next = transactions.execute(tx -> jobs.claimCleanup(clock.instant()));
            if (next.isEmpty()) return;
            var job = next.get();
            try {
                var stored = files.list(job.id());
                for (var file : stored) store.delete(file.key());
                long bytes = stored.stream().mapToLong(file -> file.file().sizeBytes()).sum();
                transactions.executeWithoutResult(tx -> {
                    if (jobs.finishCleanup(job, clock.instant())) budget.release(job.shopId(), bytes);
                });
                consecutiveFailures = 0;
            } catch (ApiException ex) {
                // Deleting a missing object is safe if an earlier attempt partially succeeded.
                log.warn("Document deletion failed. The cleanup worker will retry after the lease expires.");
                if (++consecutiveFailures == 3) return;
            }
        }
    }
}
