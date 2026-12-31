package me.chetqn.printdrop.repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import me.chetqn.printdrop.entity.Asset.*;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.ObjectMapper;

import static me.chetqn.printdrop.repository.SqlTime.*;

@Repository
public class AssetRepository {
    private final JdbcClient db;
    private final ObjectMapper json;

    public AssetRepository(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    public void stage(Pending file, Instant until) {
        db.sql("INSERT INTO attachments (id,shop_id,purpose,metadata,delete_after) VALUES (?,?,?,?,?)")
                .params(file.id(),file.shop(),file.purpose().name(),json.writeValueAsString(file.file()),utc(until)).update();
    }

    public Pending draft(String id, Instant now, boolean lock) {
        return db.sql("SELECT * FROM attachments WHERE id=? AND parent_id IS NULL AND delete_after>? "
                        + (lock ? "FOR UPDATE" : ""))
                .params(id,utc(now)).query(this::read).optional().orElseThrow(ApiException::expired);
    }

    public void verified(String id, Instant now) {
        if (db.sql("UPDATE attachments SET verified=true WHERE id=? AND parent_id IS NULL AND delete_after>?")
                .params(id,utc(now)).update() != 1) throw ApiException.expired();
    }

    public void bind(String id, String parent, String slot, Instant now, Instant until) {
        db.sql("UPDATE attachments SET parent_id=?,slot_name=?,bound_at=?,delete_after=? WHERE id=?")
                .params(parent,slot,utc(now),utc(until),id).update();
    }

    // Unlink immediately. Allow previously issued short PUT links to expire before deleting.
    public void unlink(String shop, String parent, Purpose purpose, String slot, Instant after) {
        db.sql("""
                UPDATE attachments SET slot_name=NULL,delete_after=LEAST(COALESCE(delete_after,?),?)
                WHERE shop_id=? AND parent_id=? AND purpose=? AND slot_name=?
                """).params(utc(after),utc(after),shop,parent,purpose.name(),slot).update();
    }

    public void reschedule(String parent, Purpose purpose, Instant until) {
        db.sql("UPDATE attachments SET delete_after=? WHERE parent_id=? AND purpose=? AND slot_name IS NOT NULL")
                .params(utc(until),parent,purpose.name()).update();
    }

    public record Bound(Pending file, Instant until) {}

    public Optional<Bound> bound(String shop, String parent, Purpose type, String slot, Instant now) {
        return db.sql("""
                SELECT * FROM attachments WHERE shop_id=? AND parent_id=? AND purpose=? AND slot_name=?
                AND (delete_after IS NULL OR delete_after>?)
                """).params(shop,parent,type.name(),slot,utc(now))
                .query((r,n) -> new Bound(read(r,n),instant(r,"delete_after"))).optional();
    }

    public List<Note> notes(String shop, String parent, Purpose type, Instant now) {
        return db.sql("""
                SELECT * FROM attachments WHERE shop_id=? AND parent_id=? AND purpose=? AND slot_name IS NOT NULL
                AND (delete_after IS NULL OR delete_after>?) ORDER BY slot_name
                """).params(shop,parent,type.name(),utc(now)).query((rs,n) -> {
                    var file = read(rs,n).file();
                    return new Note(rs.getString("slot_name"),file.name(),file.contentType(),file.sizeBytes(),file.pageCount());
                }).list();
    }

    public Optional<Pending> next(Instant now) {
        var file = db.sql("""
                SELECT * FROM attachments WHERE delete_after<=? AND (lease_until IS NULL OR lease_until<=?)
                ORDER BY delete_after LIMIT 1 FOR UPDATE SKIP LOCKED
                """).params(utc(now),utc(now)).query(this::read).optional();
        file.ifPresent(f -> db.sql("UPDATE attachments SET lease_until=? WHERE id=?")
                .params(utc(now.plusSeconds(300)),f.id()).update());
        return file;
    }

    public boolean remove(String id) {
        return db.sql("DELETE FROM attachments WHERE id=?").param(id).update() == 1;
    }

    public record Scan(String id, String shopId) {}

    public void share(String id, String shop, byte[] hash, Instant until) {
        db.sql("INSERT INTO scan_handoffs (id,shop_id,token_hash,expires_at) VALUES (?,?,?,?)")
                .params(id, shop, hash, utc(until)).update();
    }

    public Scan scan(byte[] hash, Instant now) {
        return db.sql("SELECT id,shop_id FROM scan_handoffs WHERE token_hash=? AND expires_at>?")
                .params(hash,utc(now)).query((r,n) -> new Scan(r.getString(1),r.getString(2))).optional()
                .orElseThrow(ApiException::missing);
    }

    public void clearScans(Instant now) {
        db.sql("DELETE FROM scan_handoffs WHERE expires_at<=? LIMIT 500").param(utc(now)).update();
    }

    private Pending read(java.sql.ResultSet rs,int row) throws java.sql.SQLException {
        return new Pending(rs.getString("id"),rs.getString("shop_id"),Purpose.valueOf(rs.getString("purpose")),
                json.readValue(rs.getString("metadata"),OrderFile.class),rs.getBoolean("verified"));
    }
}
