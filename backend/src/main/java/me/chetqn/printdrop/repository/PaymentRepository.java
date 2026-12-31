package me.chetqn.printdrop.repository;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Optional;
import me.chetqn.printdrop.entity.Payment.*;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import static me.chetqn.printdrop.repository.SqlTime.*;

@Repository
public class PaymentRepository {
    private final JdbcClient db;
    public PaymentRepository(JdbcClient db) { this.db=db; }

    public record Entry(String id, String shopId, String kind, long amount, Method method, Instant paidAt,
                        String confirmedBy, String adjustment) {}

    public void open(String id, String shopId, String kind, String code, long amount) {
        db.sql("INSERT INTO payments(request_id,shop_id,kind,code,amount) VALUES (?,?,?,?,?)")
                .params(id,shopId,kind,code,amount).update();
    }

    public Optional<Entry> find(String shopId, String id, boolean lock) {
        return db.sql("SELECT * FROM payments WHERE request_id=? AND shop_id=?" + (lock ? " FOR UPDATE" : ""))
                .params(id,shopId).query((rs,n) -> new Entry(id,shopId,rs.getString("kind"),rs.getLong("amount"),
                        rs.getString("method")==null ? null : Method.valueOf(rs.getString("method")),
                        instant(rs,"paid_at"),rs.getString("confirmed_by"),rs.getString("adjustment"))).optional();
    }

    public boolean payable(Entry entry, Instant now) {
        if (entry.method()!=null) return false;
        if ("PRINT".equals(entry.kind())) {
            return db.sql("""
                    SELECT COUNT(*) FROM print_jobs WHERE id=? AND shop_id=? AND
                      (status='COLLECTED' OR (status IN ('ACCEPTED','PRINTING','READY_FOR_PICKUP') AND expires_at>?))
                    """).params(entry.id(),entry.shopId(),utc(now)).query(Integer.class).single()>0;
        }
        return db.sql("""
                SELECT COUNT(*) FROM form_applications WHERE id=? AND shop_id=?
                AND (status='COMPLETED' OR (status IN ('APPROVED','SUBMITTED') AND cleanup_at>?))
                """).params(entry.id(),entry.shopId(),utc(now)).query(Integer.class).single()>0;
    }

    public void confirm(Entry entry, Confirm request, Instant at, String member) {
        try {
            int count=db.sql("""
                    UPDATE payments SET method=?, paid_at=?, confirmed_by=?, reference_no=?
                    WHERE request_id=? AND shop_id=? AND paid_at IS NULL
                    """).params(request.method().name(),utc(at),member,request.reference(),entry.id(),entry.shopId()).update();
            if (count!=1) throw ApiException.conflict("Payment was already recorded.");
        } catch (DuplicateKeyException ex) {
            throw ApiException.conflict("That payment reference is already recorded at this shop.");
        }
    }

    public void adjust(Entry entry,String message,String member,Instant at) {
        if (db.sql("""
                UPDATE payments SET adjustment=?, adjusted_at=?, adjusted_by=?
                WHERE request_id=? AND shop_id=? AND paid_at IS NOT NULL AND adjustment IS NULL
                """).params(message,utc(at),member,entry.id(),entry.shopId()).update()!=1) {
            throw ApiException.conflict("Only an unadjusted payment can be annotated.");
        }
    }

    public Day day(String shop,LocalDate date,Instant now) {
        var zone=ZoneId.of("Asia/Kolkata");
        return db.sql("""
            SELECT
              (SELECT COUNT(*) FROM print_jobs WHERE shop_id=:s AND submitted_at>=:start AND submitted_at<:end) prints,
              (SELECT COUNT(*) FROM form_applications WHERE shop_id=:s AND created_at>=:start AND created_at<:end) forms,
              (SELECT COUNT(*) FROM job_events e JOIN print_jobs p ON p.id=e.job_id WHERE p.shop_id=:s
                  AND e.status='COLLECTED' AND e.occurred_at>=:start AND e.occurred_at<:end) collected,
              (SELECT COUNT(*) FROM print_jobs WHERE shop_id=:s AND status='READY_FOR_PICKUP' AND expires_at>:now) ready,
              SUM(IF(pay.method='CASH' AND paid_at>=:start AND paid_at<:end,amount,0)) cash,
              SUM(IF(pay.method='UPI' AND paid_at>=:start AND paid_at<:end,amount,0)) upi,
              SUM(IF(paid_at IS NULL,amount,0)) pending,
              COUNT(IF(paid_at IS NULL AND amount>0,1,NULL)) unpaid,
              SUM(IF(adjusted_at>=:start AND adjusted_at<:end,1,0)) adjustments
            FROM payments pay LEFT JOIN print_jobs p ON pay.request_id=p.id
                 LEFT JOIN form_applications f ON pay.request_id=f.id
            WHERE pay.shop_id=:s AND (paid_at IS NOT NULL OR p.expires_at>:now OR p.status='COLLECTED'
                  OR f.status='COMPLETED' OR (f.cleanup_at>:now AND f.status IN ('APPROVED','SUBMITTED')))
            """).param("s",shop).param("start",utc(date.atStartOfDay(zone).toInstant()))
                .param("end",utc(date.plusDays(1).atStartOfDay(zone).toInstant())).param("now",utc(now))
                .query((r,n) -> new Day(r.getInt(1),r.getInt(2),r.getInt(3),r.getInt(4),r.getLong(5),
                        r.getLong(6),r.getLong(7),r.getInt(8),r.getInt(9))).single();
    }
}
