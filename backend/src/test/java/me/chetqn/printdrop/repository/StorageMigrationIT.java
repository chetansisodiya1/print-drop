package me.chetqn.printdrop.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.List;

import me.chetqn.printdrop.config.PrintDropProperties;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.mysql.MySQLContainer;

class StorageMigrationIT {
    @Test
    void upgradesExistingOrdersWithoutExtendingTimersOrRestoringDeletedFiles() {
        try (var mysql = new MySQLContainer("mysql:9.7.0")) {
            mysql.start();
            String url = mysql.getJdbcUrl();
            var source = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?")
                    + "allowPublicKeyRetrieval=true&connectionTimeZone=UTC", mysql.getUsername(), mysql.getPassword());
            Flyway.configure().dataSource(source).target("2").load().migrate();
            JdbcClient db = JdbcClient.create(source);
            var submitted = LocalDateTime.of(2026, 1, 1, 10, 0);
            var last = submitted.plusMinutes(52);
            db.sql("INSERT INTO shops VALUES ('shop','shop','Shop','Counter',1,'A4',1,1,5,20,?)")
                    .param(submitted).update();
            var active = List.of("SUBMITTED", "ACCEPTED", "PRINTING", "READY_FOR_PICKUP");
            for (String id : List.of("SUBMITTED", "ACCEPTED", "PRINTING", "READY_FOR_PICKUP",
                    "COLLECTED", "CANCELLED", "EXPIRED", "DELETED", "UPLOADING")) {
                boolean draft = id.equals("UPLOADING");
                boolean deleted = id.equals("DELETED");
                String status = deleted ? "COLLECTED" : id;
                db.sql("""
                        INSERT INTO print_jobs (id, shop_id, job_code, status, file_count, request_hash,
                            created_at, upload_deadline, submitted_at, expires_at, cleanup_due_at, deleted_at)
                        VALUES (?, 'shop', ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
                        """).params(id, id, status, id, submitted, submitted.plusMinutes(30), draft ? null : submitted,
                                id.equals("READY_FOR_PICKUP") ? last.plusHours(24) : null,
                                draft ? submitted.plusMinutes(45) : active.contains(id) || deleted ? null : last.plusMinutes(30),
                                deleted ? last.plusMinutes(31) : null).update();
                db.sql("""
                        INSERT INTO job_files VALUES (?, 'file', 0, ?, 'test.png', 'image/png', 100,
                            1, 1, '', 'A4', 'COLOUR', 'SINGLE')
                        """).params(id, id).update();
                if (draft) continue;
                db.sql("INSERT INTO job_events (job_id,status,occurred_at,actor) VALUES (?,'SUBMITTED',?,'CUSTOMER')")
                        .params(id, submitted).update();
                if (!id.equals("SUBMITTED")) {
                    db.sql("INSERT INTO job_events (job_id,status,occurred_at,actor) VALUES (?,?,?,'SHOP')")
                            .params(id, status, last).update();
                }
            }
            Flyway.configure().dataSource(source).load().migrate();
            for (String id : active) {
                var deadline = db.sql("SELECT expires_at FROM print_jobs WHERE id = ?").param(id)
                        .query(LocalDateTime.class).single();
                assertThat(deadline).isEqualTo((id.equals("SUBMITTED") ? submitted : last).plusHours(2));
            }
            assertThat(due(db, "COLLECTED")).isEqualTo(last.plusHours(1));
            assertThat(due(db, "EXPIRED")).isEqualTo(last);
            assertThat(due(db, "CANCELLED")).isEqualTo(last.plusMinutes(30));
            assertThat(due(db, "UPLOADING")).isEqualTo(submitted.plusMinutes(45));
            assertThat(db.sql("SELECT deleted_at IS NOT NULL AND cleanup_due_at IS NULL FROM print_jobs WHERE id = 'DELETED'")
                    .query(Boolean.class).single()).isTrue();

            var repository = storage(db, "printdrop-files");
            repository.bindStore();
            repository.bindStore();
            assertThat(repository.usage(false).bytes()).isEqualTo(800);
            assertThat(db.sql("SELECT reserved_bytes FROM shop_controls WHERE shop_id='shop'")
                    .query(Long.class).single()).isEqualTo(800);
            assertThatThrownBy(() -> storage(db, "wrong-bucket").bindStore())
                    .isInstanceOf(IllegalStateException.class);
        }
    }

    private LocalDateTime due(JdbcClient db, String id) {
        return db.sql("SELECT cleanup_due_at FROM print_jobs WHERE id = ?").param(id)
                .query(LocalDateTime.class).single();
    }

    private StorageRepository storage(JdbcClient db, String bucket) {
        var local = URI.create("http://127.0.0.1:8333");
        var storage = new PrintDropProperties.Storage(local, "us-east-1", bucket, "access", "secret");
        return new StorageRepository(db, new PrintDropProperties(local,
                Base64.getEncoder().encodeToString(new byte[32]), null, storage, null));
    }
}
