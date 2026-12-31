package me.chetqn.printdrop.repository;

import static me.chetqn.printdrop.repository.SqlTime.instant;
import static me.chetqn.printdrop.repository.SqlTime.utc;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Optional;

import me.chetqn.printdrop.dto.Requests.QueueView;
import me.chetqn.printdrop.dto.Responses.Event;
import me.chetqn.printdrop.dto.Responses.Summary;
import me.chetqn.printdrop.entity.PrintJob;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.entity.PrintJob.Actor;
import me.chetqn.printdrop.entity.Status;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class JobRepository {
    private static final Duration STATUS_LIFETIME = Duration.ofHours(2);
    private final JdbcClient db;

    public JobRepository(JdbcClient db) { this.db = db; }

    public void insert(PrintJob job, Instant now, byte[] requestHash) {
        // Leave time for the last in-flight PUT to finish before cleaning an abandoned draft.
        Instant cleanup = job.uploadDeadline().plus(Duration.ofMinutes(15));
        db.sql("""
                INSERT INTO print_jobs (id, shop_id, job_code, status, file_count, request_hash,
                                        created_at, upload_deadline, cleanup_due_at)
                VALUES (?, ?, ?, 'UPLOADING', ?, ?, ?, ?, ?)
                """).params(job.id(), job.shopId(), job.code(), job.fileCount(), requestHash,
                        utc(now), utc(job.uploadDeadline()), utc(cleanup)).update();
    }

    public Optional<PrintJob> findRequest(String shopId, byte[] hash) {
        return db.sql("SELECT * FROM print_jobs WHERE shop_id = ? AND request_hash = ?")
                .params(shopId, hash).query(this::read).optional();
    }

    public PrintJob forUpload(String id, boolean lock) {
        return db.sql("SELECT * FROM print_jobs WHERE id = ?" + lockClause(lock))
                .param(id).query(this::read).optional().orElseThrow(ApiException::missing);
    }

    public PrintJob forShop(String shopId, String id, boolean lock) {
        return db.sql("""
                SELECT * FROM print_jobs WHERE shop_id = ? AND id = ? AND submitted_at IS NOT NULL
                """ + lockClause(lock)).params(shopId, id)
                .query(this::read).optional().orElseThrow(ApiException::missing);
    }

    public PrintJob forTracking(byte[] tokenHash, boolean lock) {
        return db.sql("SELECT * FROM print_jobs WHERE tracking_hash = ?" + lockClause(lock))
                .param(tokenHash).query(this::read).optional().orElseThrow(ApiException::missing);
    }

    public void submit(String id, byte[] completionHash, byte[] trackingHash, Instant now) {
        db.sql("""
                UPDATE print_jobs SET status = 'SUBMITTED', submitted_at = ?, completion_hash = ?,
                       tracking_hash = ?, expires_at = ?, cleanup_due_at = NULL WHERE id = ?
                """).params(utc(now), completionHash, trackingHash, utc(now.plus(STATUS_LIFETIME)), id).update();
        recordEvent(id, Status.SUBMITTED, now, Actor.CUSTOMER, null);
    }

    // All state changes run under a row lock. The status and its audit event commit together.
    public void transition(String id, Status next, Instant at, Actor actor, String memberId, String reason) {
        Instant expires = next.closed() ? null : at.plus(STATUS_LIFETIME);
        Instant cleanup = switch (next) {
            case EXPIRED -> at;
            case COLLECTED -> at.plus(Duration.ofHours(1));
            case REJECTED, CANCELLED -> at.plus(Duration.ofMinutes(30));
            default -> null;
        };
        db.sql("""
                UPDATE print_jobs SET status = ?, reason = ?, expires_at = ?, cleanup_due_at = ? WHERE id = ?
                """).params(next.name(), reason, utc(expires), utc(cleanup), id).update();
        recordEvent(id, next, at, actor, memberId);
    }

    private void recordEvent(String id, Status status, Instant at, Actor actor, String memberId) {
        db.sql("""
                INSERT INTO job_events (job_id, status, occurred_at, actor, member_id) VALUES (?, ?, ?, ?, ?)
                """).params(id, status.name(), utc(at), actor.name(), memberId).update();
    }

    public List<Event> events(String id) {
        return db.sql("SELECT status, occurred_at FROM job_events WHERE job_id = ? ORDER BY id")
                .param(id).query((rs, row) -> new Event(Status.valueOf(rs.getString("status")),
                        instant(rs, "occurred_at"))).list();
    }

    public List<Summary> queue(String shopId, QueueView view, Instant now) {
        // One ordered query per poll, regardless of the number of orders or files.
        var orders = new LinkedHashMap<String, Summary>();
        String predicate = switch (view) {
            case ALL -> "";
            case ACTIVE -> " AND j.expires_at > :now";
            case HISTORY -> " AND (j.expires_at IS NULL OR j.expires_at <= :now)";
        };
        // Attach file names only to the submission event. This keeps one ordered query
        // without multiplying every event by every file or loading storage keys.
        var query = db.sql("""
                SELECT j.id, j.job_code, j.status, j.submitted_at, j.file_count, j.reason, j.expires_at,
                       e.status AS event_status, e.occurred_at, q.urgent, q.ready_at,
                       (q.revision_id IS NOT NULL AND q.approved_by IS NULL AND j.status='SUBMITTED') waiting,
                       f.original_name, f.position_in_job, p.method,
                       COALESCE(p.amount, CASE WHEN j.status = 'SUBMITTED' AND
                         JSON_UNQUOTE(JSON_EXTRACT(COALESCE(q.revised,q.estimate), '$.priced')) = 'true'
                         THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(COALESCE(q.revised,q.estimate), '$.total')) AS SIGNED)
                       END) AS amount,
                       JSON_SEARCH(q.selection, 'one', 'SPIRAL', NULL, '$.extras.*[*]') IS NOT NULL AS spiral,
                       JSON_SEARCH(q.selection, 'one', 'STAPLE', NULL, '$.extras.*[*]') IS NOT NULL AS staple,
                       JSON_SEARCH(q.selection, 'one', 'LAMINATION', NULL, '$.extras.*[*]') IS NOT NULL AS lamination
                FROM print_jobs j JOIN job_events e ON e.job_id = j.id
                LEFT JOIN job_files f ON f.job_id = j.id AND e.status = 'SUBMITTED'
                     AND j.expires_at > :now AND j.deleted_at IS NULL
                LEFT JOIN print_quotes q ON q.job_id = j.id
                LEFT JOIN payments p ON p.request_id = j.id
                WHERE j.shop_id = :shop AND j.submitted_at IS NOT NULL
                """ + predicate + " ORDER BY j.submitted_at DESC, j.id, e.id, f.position_in_job").param("shop", shopId);
        query.param("now", utc(now));
        query.query(rs -> {
            String id = rs.getString("id");
            if (!orders.containsKey(id)) {
                var extras = new ArrayList<Price.Service>();
                for (var service : Price.Service.values()) {
                    if (rs.getBoolean(service.name())) extras.add(service);
                }
                orders.put(id, new Summary(id, rs.getString("job_code"), Status.valueOf(rs.getString("status")),
                        instant(rs, "submitted_at"), rs.getInt("file_count"), new ArrayList<>(),
                        rs.getString("reason"), instant(rs, "expires_at"),
                        new Price.Flags(rs.getBoolean("urgent"), rs.getBoolean("waiting"), instant(rs, "ready_at"),
                                rs.getObject("amount", Long.class), rs.getString("method"), extras),
                        new ArrayList<>()));
            }
            var order = orders.get(id);
            String name = rs.getString("original_name");
            if (name != null) order.fileNames().add(name);
            if (name == null || rs.getInt("position_in_job") == 0) {
                order.events().add(new Event(Status.valueOf(rs.getString("event_status")), instant(rs, "occurred_at")));
            }
        });
        return List.copyOf(orders.values());
    }

    public List<PrintJob> overdue(Instant now) {
        return db.sql("""
                SELECT * FROM print_jobs WHERE expires_at <= ?
                ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
                """).param(utc(now)).query(this::read).list();
    }

    public Optional<PrintJob> claimCleanup(Instant now) {
        var job = db.sql("""
                SELECT * FROM print_jobs WHERE cleanup_due_at <= ?
                ORDER BY cleanup_due_at LIMIT 1 FOR UPDATE SKIP LOCKED
                """).param(utc(now)).query(this::read).optional();
        // A crash or a storage failure releases this lease automatically.
        job.ifPresent(j -> db.sql("UPDATE print_jobs SET cleanup_due_at = ? WHERE id = ?")
                .params(utc(now.plus(Duration.ofMinutes(5))), j.id()).update());
        return job;
    }

    // A slow worker may finish after another worker reclaimed the lease.
    public boolean finishCleanup(PrintJob job, Instant now) {
        if (job.status() == Status.UPLOADING) {
            return db.sql("DELETE FROM print_jobs WHERE id = ? AND status = 'UPLOADING'")
                    .param(job.id()).update() == 1;
        }
        db.sql("UPDATE print_quotes SET contact=NULL WHERE job_id=?").param(job.id()).update();
        return db.sql("UPDATE print_jobs SET deleted_at = ?, cleanup_due_at = NULL WHERE id = ? AND deleted_at IS NULL")
                .params(utc(now), job.id()).update() == 1;
    }

    private PrintJob read(ResultSet rs, int row) throws SQLException {
        return new PrintJob(rs.getString("id"), rs.getString("shop_id"), rs.getString("job_code"),
                Status.valueOf(rs.getString("status")), rs.getInt("file_count"), instant(rs, "upload_deadline"),
                instant(rs, "submitted_at"), instant(rs, "expires_at"), rs.getString("reason"),
                instant(rs, "deleted_at"), rs.getBytes("completion_hash"));
    }

    private static String lockClause(boolean lock) { return lock ? " FOR UPDATE" : ""; }
}
