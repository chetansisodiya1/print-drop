package me.chetqn.printdrop.repository;

import java.time.LocalDate;

import jakarta.annotation.PostConstruct;
import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
@DependsOnDatabaseInitialization
public class StorageRepository {
    private final JdbcClient db;
    private final PrintDropProperties.Storage storage;

    public StorageRepository(JdbcClient db, PrintDropProperties config) {
        this.db = db;
        this.storage = config.storage();
    }

    @PostConstruct
    void bindStore() {
        // Never let a cleanup worker silently mark files deleted in a different bucket.
        String origin = storage.endpoint().toASCIIString();
        db.sql("UPDATE storage_usage SET store_origin = ?, bucket = ? WHERE id = 1 AND store_origin IS NULL")
                .params(origin, storage.bucket()).update();
        boolean matches = db.sql("SELECT store_origin = ? AND bucket = ? FROM storage_usage WHERE id = 1")
                .params(origin, storage.bucket()).query(Boolean.class).single();
        if (!matches) {
            throw new IllegalStateException("This database belongs to another document store. Use its original endpoint and bucket or a separate database.");
        }
    }

    public record Usage(long bytes, long classA, long classB, LocalDate periodStart, boolean paused) {
        public Usage inPeriod(LocalDate start) {
            if (periodStart == null || start.isAfter(periodStart)) return new Usage(bytes, 0, 0, start, paused);
            return this;
        }
    }

    public Usage usage(boolean lock) {
        return db.sql("SELECT * FROM storage_usage WHERE id = 1" + (lock ? " FOR UPDATE" : ""))
                .query((rs, row) -> new Usage(rs.getLong("reserved_bytes"), rs.getLong("class_a"),
                        rs.getLong("class_b"), rs.getObject("period_start", LocalDate.class),
                        rs.getBoolean("uploads_paused"))).single();
    }

    public void save(Usage next) {
        db.sql("""
                UPDATE storage_usage SET reserved_bytes = ?, class_a = ?, class_b = ?, period_start = ?
                WHERE id = 1
                """).params(next.bytes(), next.classA(), next.classB(), next.periodStart()).update();
    }

    public void release(long bytes) {
        db.sql("UPDATE storage_usage SET reserved_bytes = reserved_bytes - ? WHERE id = 1").param(bytes).update();
    }

    public void pause(boolean paused) {
        db.sql("UPDATE storage_usage SET uploads_paused = ? WHERE id = 1").param(paused).update();
    }

    public boolean platformManaged(boolean lock) {
        return db.sql("SELECT first_admin_at IS NOT NULL FROM platform_settings WHERE id=1" + (lock ? " FOR SHARE" : ""))
                .query(Boolean.class).single();
    }

    public boolean shopPaused(String shop) {
        return db.sql("""
                SELECT p.maintenance OR c.suspended OR c.uploads_paused OR
                       (c.quota_mb IS NOT NULL AND c.reserved_bytes>=c.quota_mb*1048576)
                FROM shop_controls c JOIN platform_settings p ON p.id=1 WHERE c.shop_id=?
                """).param(shop).query(Boolean.class).single();
    }

    // Same transaction as the draft and global reservation. Existing reservations can finish at the limit.
    public void reserveShop(String shop, long bytes, int files, long largest) {
        record Limits(boolean maintenance, int files, int fileMB) {}
        var limits = db.sql("SELECT maintenance, max_print_files, max_upload_mb FROM platform_settings WHERE id=1 FOR SHARE")
                .query((r, n) -> new Limits(r.getBoolean(1), r.getInt(2), r.getInt(3))).single();
        if (limits.maintenance()) throw ApiException.conflict("PrintDrop is under maintenance. Please try again later.");
        if (files > limits.files()) throw ApiException.conflict("The file limit changed. Check your order.");
        if (largest > limits.fileMB() * 1048576L) {
            throw new ApiException(413, "Choose a file up to " + limits.fileMB() + " MB.");
        }
        boolean fits = db.sql("""
                SELECT NOT suspended AND NOT uploads_paused AND
                       (quota_mb IS NULL OR reserved_bytes+? <= quota_mb*1048576)
                FROM shop_controls WHERE shop_id=?
                """ + (bytes == 0 ? " FOR SHARE" : " FOR UPDATE")).params(bytes, shop).query(Boolean.class).single();
        if (!fits) throw ApiException.conflict("This shop can’t accept this upload right now. Contact the shop.");
        if (bytes > 0) db.sql("UPDATE shop_controls SET reserved_bytes=reserved_bytes+? WHERE shop_id=?")
                .params(bytes, shop).update();
    }

    public void releaseShop(String shop, long bytes) {
        db.sql("UPDATE shop_controls SET reserved_bytes=reserved_bytes-? WHERE shop_id=?")
                .params(bytes, shop).update();
    }
}
