package me.chetqn.printdrop.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.*;
import me.chetqn.printdrop.entity.Application.*;
import me.chetqn.printdrop.entity.Application.Record;
import me.chetqn.printdrop.entity.Form.Definition;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.ObjectMapper;

import static me.chetqn.printdrop.repository.SqlTime.*;

@Repository
public class FormRepository {
    private final JdbcClient db;
    private final ObjectMapper json;

    public FormRepository(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    public record Override(Definition form, boolean published, boolean followDates) {}
    public record Retry(String id, byte[] fingerprint) {}

    public List<Override> overrides(String shop) {
        return db.sql("SELECT definition,published,follow_dates FROM shop_forms WHERE shop_id=? ORDER BY form_id")
                .param(shop).query((r,n) -> new Override(json.readValue(r.getString(1), Definition.class),
                        r.getBoolean(2), r.getBoolean(3))).list();
    }

    public void save(String shop, Definition form, boolean publish, boolean followDates) {
        db.sql("""
            INSERT INTO shop_forms(shop_id,form_id,definition,published,follow_dates) VALUES (?,?,?,?,?) AS incoming
            ON DUPLICATE KEY UPDATE definition=incoming.definition,published=incoming.published,
                follow_dates=incoming.follow_dates
            """).params(shop, form.id(), json.writeValueAsString(form), publish, followDates).update();
    }

    public void reset(String shop, String id) {
        db.sql("DELETE FROM shop_forms WHERE shop_id=? AND form_id=?").params(shop, id).update();
    }

    public Optional<Retry> retry(String shop, byte[] key) {
        return db.sql("SELECT id,request_fingerprint FROM form_applications WHERE shop_id=? AND request_hash=?")
                .params(shop, key).query((r,n) -> new Retry(r.getString(1), r.getBytes(2))).optional();
    }

    public void create(Record row, byte[] key, byte[] fingerprint, byte[] tracking) {
        db.sql("""
            INSERT INTO form_applications (id,shop_id,code,form_id,definition,request_hash,request_fingerprint,
                tracking_hash,status,details,fees,events,created_at,changed_at,cleanup_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """).params(row.id(), row.shop(), row.code(), row.form().id(), json.writeValueAsString(row.form()),
                    key, fingerprint, tracking, row.status().name(), json.writeValueAsString(row.details()),
                    json.writeValueAsString(row.fees()), json.writeValueAsString(row.events()),
                    utc(row.createdAt()), utc(row.changedAt()), utc(row.cleanupAt())).update();
    }

    public Record forShop(String shop, String id, boolean lock) {
        return db.sql("SELECT * FROM form_applications WHERE shop_id=? AND id=?" + (lock ? " FOR UPDATE" : ""))
                .params(shop, id).query(this::read).optional().orElseThrow(ApiException::missing);
    }

    public Record forTracking(byte[] token, boolean lock) {
        return db.sql("SELECT * FROM form_applications WHERE tracking_hash=?" + (lock ? " FOR UPDATE" : ""))
                .param(token).query(this::read).optional().orElseThrow(ApiException::missing);
    }

    private Record read(ResultSet rs, int index) throws SQLException {
        String details = rs.getString("details");
        return new Record(rs.getString("id"), rs.getString("shop_id"), rs.getString("code"),
                json.readValue(rs.getString("definition"), Definition.class), Status.valueOf(rs.getString("status")),
                details == null ? null : json.readValue(details, Details.class),
                json.readValue(rs.getString("fees"), Fees.class),
                List.of(json.readValue(rs.getString("events"), Event[].class)), instant(rs, "created_at"),
                instant(rs, "changed_at"), instant(rs, "cleanup_at"), instant(rs, "cleared_at"));
    }

    public List<Summary> queue(String shop, Instant now) {
        // Never fetch all answers, document metadata or full definitions for a dashboard poll.
        return db.sql("""
            SELECT f.id, f.code, f.status, f.created_at, f.changed_at, f.cleanup_at,
                NULLIF(f.details->>'$.applicant','null') applicant, f.definition->>'$.name' title,
                NULLIF(f.definition->>'$.post','null') post, NULLIF(f.definition->>'$.closesAt','null') deadline,
                (SELECT COUNT(*) FROM attachments a WHERE a.shop_id=f.shop_id AND a.parent_id=f.id
                 AND a.purpose='FORM' AND a.slot_name IS NOT NULL AND a.delete_after>?) documents
            FROM form_applications f WHERE f.shop_id=? ORDER BY f.changed_at DESC, f.id
            """).params(utc(now),shop).query((r,n) -> {
                Instant cleanup = instant(r,"cleanup_at");
                boolean expired = cleanup != null && !now.isBefore(cleanup);
                Status status = Status.valueOf(r.getString("status"));
                String deadline = r.getString("deadline");
                return new Summary(r.getString("id"), r.getString("code"), expired ? null : r.getString("applicant"),
                        r.getString("title"), r.getString("post"), deadline == null ? null : Instant.parse(deadline),
                        expired && !status.closed() ? Status.EXPIRED : status, r.getInt("documents"),
                        instant(r,"changed_at"), instant(r,"created_at"), cleanup);
            }).list();
    }

    public void update(Record old, Status next, Details details, Fees fees, List<Event> events,
                       Instant now, Instant cleanup) {
        db.sql("""
            UPDATE form_applications SET status=?,details=?,fees=?,events=?,changed_at=?,cleanup_at=?
            WHERE id=? AND shop_id=?
            """).params(next.name(), json.writeValueAsString(details), json.writeValueAsString(fees),
                    json.writeValueAsString(events), utc(now), utc(cleanup), old.id(), old.shop()).update();
    }

    public List<Record> expired(Instant now) {
        return db.sql("""
            SELECT * FROM form_applications WHERE cleanup_at<=? ORDER BY cleanup_at LIMIT 100 FOR UPDATE SKIP LOCKED
            """).param(utc(now)).query(this::read).list();
    }

    public void clear(Record row, Instant now) {
        var status = row.current(now);
        var events = new ArrayList<>(row.events());
        if (status != row.status()) events.add(new Event(status, row.cleanupAt(), "SYSTEM"));
        db.sql("""
            UPDATE form_applications SET details=NULL,request_fingerprint=NULL,status=?,events=?,
                cleanup_at=NULL,cleared_at=?,changed_at=?,fees=JSON_REMOVE(fees,'$.extrasNote')
            WHERE id=?
            """).params(status.name(), json.writeValueAsString(events), utc(now),
                    utc(status == row.status() ? row.changedAt() : row.cleanupAt()), row.id()).update();
    }
}
