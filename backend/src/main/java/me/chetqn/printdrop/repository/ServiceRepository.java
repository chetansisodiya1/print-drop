package me.chetqn.printdrop.repository;

import java.time.Instant;
import java.util.List;

import me.chetqn.printdrop.entity.Price.*;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.ObjectMapper;

import static me.chetqn.printdrop.repository.SqlTime.*;

@Repository
public class ServiceRepository {
    private final JdbcClient db;
    private final ObjectMapper json;

    public ServiceRepository(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    public Settings settings(String shopId) {
        return db.sql("SELECT * FROM shop_services WHERE shop_id=?").param(shopId)
                .query((rs, row) -> new Settings(rs.getLong("revision"), json.readValue(rs.getString("rates"), Card.class),
                        rs.getString("upi_id"), rs.getString("qr_id") != null))
                .optional().orElseGet(() -> new Settings(0, Card.EMPTY, null, false));
    }

    public void save(String shopId, Settings s, String qr) {
        if (s.version() == 0) {
            db.sql("INSERT INTO shop_services (shop_id,revision,rates,upi_id,qr_id) VALUES (?,1,?,?,?)")
                    .params(shopId,json.writeValueAsString(s.card()),s.upiId(),qr).update();
        } else if (db.sql("""
                UPDATE shop_services SET rates=?, upi_id=?, qr_id=?, revision=revision+1 WHERE shop_id=? AND revision=?
                """).params(json.writeValueAsString(s.card()),s.upiId(),qr,shopId,s.version()).update() != 1) {
            throw ApiException.conflict("Shop services changed. Refresh before saving.");
        }
    }

    public String qrId(String shopId) {
        return db.sql("SELECT qr_id FROM shop_services WHERE shop_id=? AND qr_id IS NOT NULL")
                .param(shopId).query(String.class).optional().orElse(null);
    }

    public void insert(String jobId, Options options, Estimate estimate) {
        // Contact details live outside the order snapshot so cleanup can remove them.
        var selection = new Options(options.version(), options.urgent(), options.extras(), null);
        db.sql("INSERT INTO print_quotes(job_id,selection,estimate,urgent,contact) VALUES (?,?,?,?,?)")
                .params(jobId,json.writeValueAsString(selection),json.writeValueAsString(estimate),options.urgent(),options.contact()).update();
    }

    public String contact(String id) {
        return db.sql("SELECT contact FROM print_quotes WHERE job_id=? AND contact IS NOT NULL")
                .param(id).query(String.class).optional().orElse(null);
    }

    public boolean sameSelection(String id, Options options) {
        var old = db.sql("SELECT selection FROM print_quotes WHERE job_id=?").param(id)
                .query(String.class).optional().map(t -> json.readValue(t, Options.class)).orElse(Options.BASIC);
        return old.equals(new Options(options.version(), options.urgent(), options.extras(), null))
                && java.util.Objects.equals(contact(id), options.contact());
    }

    public Quote quote(String jobId) {
        return db.sql("SELECT * FROM print_quotes WHERE job_id=?").param(jobId)
                .query((rs, n) -> new Quote(json.readValue(rs.getString("estimate"), Estimate.class),
                        rs.getString("revised") == null ? null : json.readValue(rs.getString("revised"),Estimate.class),
                        rs.getString("revision_id"),rs.getString("reason"),
                        rs.getString("approved_by") == null ? null : Approval.valueOf(rs.getString("approved_by")),
                        instant(rs, "approved_at"),rs.getBoolean("urgent"),instant(rs,"ready_at")))
                .optional().orElse(null);
    }

    public void revise(String id, Estimate revised, String reason, String member, String revisionId) {
        db.sql("UPDATE print_quotes SET revised=?, reason=?, reviewed_by=?, revision_id=? WHERE job_id=?")
                .params(json.writeValueAsString(revised),reason,member,revisionId,id).update();
    }

    public void approve(String id, Approval how, String member, Instant now) {
        db.sql("UPDATE print_quotes SET approved_by=?, approved_member=?, approved_at=? WHERE job_id=?")
                .params(how.name(),member,utc(now),id).update();
    }

    public void readyAt(String id, Instant time) {
        db.sql("UPDATE print_quotes SET ready_at=? WHERE job_id=?").params(utc(time),id).update();
    }
}
