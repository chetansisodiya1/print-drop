package me.chetqn.printdrop.repository;

import static me.chetqn.printdrop.repository.SqlTime.instant;
import static me.chetqn.printdrop.repository.SqlTime.utc;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.*;
import java.util.*;

import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.service.AdminAccess.Person;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

// Purpose-built projections. The platform API has no route to a customer's files, answers, phone or payment reference.
@Repository
@Transactional(readOnly = true)
public class AdminReports {
    private static final int SIZE = 15;
    private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
    private static final String CAN_ACCEPT = "NOT c.suspended AND NOT c.uploads_paused " +
            "AND (c.quota_mb IS NULL OR c.reserved_bytes<c.quota_mb*1048576)";
    private final JdbcClient db;
    private final Clock clock;

    public AdminReports(JdbcClient db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    public record Page<T>(List<T> items, long total, int page, int size) {}
    public record Settings(boolean registrationEnabled, boolean maintenance, int maxFiles, int maxFileMB, long revision) {}
    public record Summary(long shops, long open, long suspended, long members, long admins, Settings settings,
                          Day today, List<Day> days) {}
    public record Day(LocalDate date, long prints, long applications, long cash, long upi) {}
    public record Breakdown(String status, long count) {}
    public record Activity(List<Day> days, List<Breakdown> prints, List<Breakdown> applications, String shopName) {}
    public record ShopRow(String id, String name, String slug, String address, Instant createdAt, boolean acceptingOrders,
                          boolean suspended, boolean uploadsPaused, Integer quotaMB, long reservedBytes, long revision) {}
    public record Detail(ShopRow shop, String owner, long members, long prints, long applications, long collected) {}
    public record Member(String id, String accountId, String role, Instant joinedAt, String shopId, String shopName,
                         String slug, boolean blocked, boolean suspended) {}
    public record Event(long id, String actor, String actorName, String action, String target, String details, Instant at) {}

    public Settings settings() {
        return db.sql("SELECT registration_enabled,maintenance,max_print_files,max_upload_mb,revision FROM platform_settings WHERE id=1")
                .query((r,n) -> new Settings(r.getBoolean(1), r.getBoolean(2), r.getInt(3), r.getInt(4), r.getLong(5))).single();
    }

    public Summary summary() {
        var days = daily(LocalDate.ofInstant(clock.instant(), INDIA), 7, "");
        var settings = settings();
        return db.sql("""
                SELECT COUNT(*), SUM(s.accepting_orders AND %s), SUM(c.suspended),
                       (SELECT COUNT(*) FROM shop_members),
                       (SELECT COUNT(*) FROM admin_accounts WHERE admin_since IS NOT NULL)
                FROM shops s JOIN shop_controls c ON c.shop_id=s.id
                """.formatted(CAN_ACCEPT)).query((r,n) -> new Summary(r.getLong(1), r.getLong(2), r.getLong(3), r.getLong(4),
                        r.getLong(5), settings, days.getLast(), days)).single();
    }

    public Activity activity(int days, String shop) {
        if (days != 1 && days != 7 && days != 30) throw ApiException.invalid("Choose today, 7 or 30 days.");
        String name = shop.isEmpty() ? null : db.sql("SELECT name FROM shops WHERE id=?").param(shop)
                .query(String.class).optional().orElseThrow(ApiException::missing);
        var now = clock.instant();
        var today = LocalDate.ofInstant(now, INDIA);
        var from = utc(today.minusDays(days - 1L).atStartOfDay(INDIA).toInstant());
        var end = utc(today.plusDays(1).atStartOfDay(INDIA).toInstant());
        RowMapper<Breakdown> row = (r,n) -> new Breakdown(r.getString(1), r.getLong(2));
        var prints = db.sql("""
                SELECT IF(expires_at<=? AND status IN ('SUBMITTED','ACCEPTED','PRINTING','READY_FOR_PICKUP'),
                          'EXPIRED',status) AS current_status,COUNT(*)
                FROM print_jobs WHERE submitted_at>=? AND submitted_at<? AND (?='' OR shop_id=?)
                GROUP BY current_status ORDER BY 2 DESC,1
                """).params(utc(now),from,end,shop,shop).query(row).list();
        var forms = db.sql("""
                SELECT IF(cleanup_at<=? AND status NOT IN ('COMPLETED','CANCELLED','REJECTED','EXPIRED'),
                          'EXPIRED',status) AS current_status,COUNT(*)
                FROM form_applications WHERE created_at>=? AND created_at<? AND (?='' OR shop_id=?)
                GROUP BY current_status ORDER BY 2 DESC,1
                """).params(utc(now),from,end,shop,shop).query(row).list();
        return new Activity(daily(today, days, shop), prints, forms, name);
    }

    private List<Day> daily(LocalDate today, int count, String shop) {
        var start = today.minusDays(count - 1L);
        var end = today.plusDays(1);
        var days = new TreeMap<LocalDate, Day>();
        start.datesUntil(end).forEach(date -> days.put(date, new Day(date,0,0,0,0)));
        // Range predicates stay on indexed UTC columns. IST grouping needs no MySQL time zone tables.
        db.sql("""
                SELECT d,SUM(prints),SUM(forms),SUM(cash),SUM(upi) FROM (
                  SELECT DATE(submitted_at + INTERVAL 330 MINUTE) d,COUNT(*) prints,0 forms,0 cash,0 upi
                  FROM print_jobs WHERE submitted_at>=:start AND submitted_at<:end AND (:shop='' OR shop_id=:shop) GROUP BY d
                  UNION ALL
                  SELECT DATE(created_at + INTERVAL 330 MINUTE) d,0,COUNT(*),0,0 FROM form_applications
                  WHERE created_at>=:start AND created_at<:end AND (:shop='' OR shop_id=:shop) GROUP BY d
                  UNION ALL
                  SELECT DATE(paid_at + INTERVAL 330 MINUTE) d,0,0,
                    SUM(IF(method='CASH',amount,0)),SUM(IF(method='UPI',amount,0))
                  FROM payments WHERE paid_at>=:start AND paid_at<:end AND (:shop='' OR shop_id=:shop) GROUP BY d
                ) t GROUP BY d
                """).param("start", utc(start.atStartOfDay(INDIA).toInstant()))
                .param("end", utc(end.atStartOfDay(INDIA).toInstant())).param("shop",shop)
                .query((r,n) -> new Day(r.getObject(1,LocalDate.class),r.getLong(2),r.getLong(3),r.getLong(4),r.getLong(5)))
                .list().forEach(day -> days.put(day.date(), day));
        return List.copyOf(days.values());
    }

    private static final String SHOP_FIELDS = """
            s.id,s.name,s.slug,s.address,s.created_at,s.accepting_orders,
            c.suspended,c.uploads_paused,c.quota_mb,c.reserved_bytes,c.revision
            """;
    private static final String SHOPS = " FROM shops s JOIN shop_controls c ON s.id=c.shop_id ";

    private ShopRow shop(ResultSet r, int n) throws SQLException {
        return new ShopRow(r.getString("id"), r.getString("name"), r.getString("slug"), r.getString("address"),
                instant(r,"created_at"), r.getBoolean("accepting_orders"),r.getBoolean("suspended"),
                r.getBoolean("uploads_paused"),r.getObject("quota_mb", Integer.class),
                r.getLong("reserved_bytes"), r.getLong("revision"));
    }

    public Page<ShopRow> shops(String q, String filter, int page) {
        String status = switch (filter) {
            case "all" -> "1=1";
            case "suspended" -> "c.suspended";
            case "paused" -> "NOT c.suspended AND (c.uploads_paused OR c.reserved_bytes>=c.quota_mb*1048576)";
            case "open" -> "s.accepting_orders AND " + CAN_ACCEPT;
            case "closed" -> "NOT s.accepting_orders AND " + CAN_ACCEPT;
            default -> throw ApiException.invalid("Choose a valid shop filter.");
        };
        return page(SHOP_FIELDS, SHOPS + " WHERE (" + status + ") AND " +
                search("s.name, s.slug, s.address, s.id"), "s.created_at DESC, s.id", Map.of("q", query(q)), page, this::shop);
    }

    public ShopRow shopById(String shopId) {
        return db.sql("SELECT " + SHOP_FIELDS + SHOPS + "WHERE s.id=?").param(shopId)
                .query(this::shop).optional().orElseThrow(ApiException::missing);
    }

    public Detail detail(String shopId) {
        var shop = shopById(shopId);
        return db.sql("""
                SELECT (SELECT subject FROM shop_members WHERE shop_id=:id AND member_role='OWNER' LIMIT 1),
                       (SELECT COUNT(*) FROM shop_members WHERE shop_id=:id),
                       (SELECT COUNT(*) FROM print_jobs WHERE shop_id=:id AND submitted_at IS NOT NULL),
                       (SELECT COUNT(*) FROM form_applications WHERE shop_id=:id),
                       (SELECT COALESCE(SUM(amount),0) FROM payments WHERE shop_id=:id AND paid_at IS NOT NULL)
                """).param("id",shop.id()).query((r,n) -> new Detail(shop,r.getString(1),r.getLong(2),r.getLong(3),
                        r.getLong(4),r.getLong(5))).single();
    }

    public Page<Member> members(String q, String filter, String shop, int page) {
        var status = switch (filter) {
            case "all" -> "1=1";
            case "blocked" -> "m.blocked";
            case "owners" -> "m.member_role='OWNER'";
            case "staff" -> "m.member_role='STAFF'";
            default -> throw ApiException.invalid("Choose a valid member filter.");
        };
        return page("m.id,m.subject,m.member_role,m.created_at,s.id AS shop_id,s.name,s.slug,m.blocked,c.suspended",
                SHOPS + " JOIN shop_members m ON m.shop_id=s.id WHERE " + status +
                        " AND (:shop='' OR m.shop_id=:shop) AND " + search("m.subject,s.name,s.slug"),
                "m.created_at DESC, m.id", Map.of("q",query(q),"shop",query(shop)),page,
                (r,n) -> new Member(r.getString("id"),r.getString("subject"),r.getString("member_role"),
                        instant(r,"created_at"),r.getString("shop_id"),r.getString("name"),r.getString("slug"),
                        r.getBoolean("blocked"),r.getBoolean("suspended")));
    }

    public Page<Person> admins(String issuer, String q, int page) {
        return page("subject,display_name,admin_since,last_unlocked_at,access_version",
                " FROM admin_accounts WHERE issuer=:issuer AND admin_since IS NOT NULL AND " + search("display_name,subject"),
                "admin_since, id", Map.of("issuer", issuer, "q", query(q)), page,
                (r,n) -> new Person(r.getString("subject"),r.getString("display_name"),instant(r,"admin_since"),
                        instant(r,"last_unlocked_at"),r.getLong("access_version")));
    }

    public Page<Event> events(String q, int page, String shop) {
        return page("id,actor,actor_name,action,target,details,occurred_at",
                " FROM admin_activity WHERE (:shop='' OR shop_id=:shop) AND " +
                        search("actor,actor_name,action,REPLACE(action,'_',' '),target,details"), "id DESC",
                Map.of("q", query(q),"shop",shop),page,(r,n) -> new Event(r.getLong("id"), r.getString("actor"),
                        r.getString("actor_name"),r.getString("action"),r.getString("target"),
                        r.getString("details"),instant(r,"occurred_at")));
    }

    private static String query(String value) {
        if (value.length() > 100) throw ApiException.invalid("Search with up to 100 characters.");
        return value.strip();
    }

    // Column names and sort clauses are constants. User input is bound, including literal '%' and '_'.
    private static String search(String fields) {
        return "(:q='' OR LOCATE(LOWER(:q),LOWER(CONCAT_WS(' ', " + fields + ")))>0)";
    }

    private <T> Page<T> page(String fields, String from, String order, Map<String,String> parameters,
                             int page, RowMapper<T> mapper) {
        if (page < 1 || page > 1000000) throw ApiException.invalid("Choose a valid page.");
        long total = db.sql("SELECT COUNT(*)" + from).params(parameters).query(Long.class).single();
        var rows = db.sql("SELECT " + fields + from + " ORDER BY " + order + " LIMIT :size OFFSET :skip")
                .params(parameters).param("size", SIZE).param("skip", (page-1)*SIZE).query(mapper).list();
        return new Page<>(rows,total,page,SIZE);
    }
}
