package me.chetqn.printdrop.repository;

import static me.chetqn.printdrop.repository.SqlTime.utc;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.entity.Shop.Membership;
import me.chetqn.printdrop.entity.Shop.Role;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.security.Identity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class ShopRepository {
    private final JdbcClient db;

    public ShopRepository(JdbcClient db) { this.db = db; }

    public record Counter(String id, Shop shop) {}

    // Customers and upload validation use the stricter limit. Owners edit the original preferences.
    private static final String COUNTER = """
            SELECT s.id, s.slug, s.name, s.address, s.accepting_orders, s.paper_sizes, s.colour, s.duplex,
                   LEAST(s.max_files, p.max_print_files) AS max_files,
                   LEAST(s.max_file_mb, p.max_upload_mb) AS max_file_mb
            FROM shops s JOIN platform_settings p ON p.id=1
            """;

    public Counter bySlug(String slug) {
        return db.sql(COUNTER + "WHERE s.slug = ?").param(slug)
                .query((rs, row) -> new Counter(rs.getString("id"), read(rs)))
                .optional().orElseThrow(ApiException::missing);
    }

    public Shop byId(String id, boolean lock) {
        return db.sql(COUNTER + "WHERE s.id = ?" + (lock ? " FOR SHARE" : ""))
                .param(id).query((rs, row) -> read(rs)).optional().orElseThrow(ApiException::missing);
    }

    // The navigation only needs counts. Do not poll both queues for applicant or file data.
    public Responses.QueueCounts queueCounts(String shopId, Instant now) {
        return db.sql("""
                SELECT (SELECT COUNT(*) FROM print_jobs
                        WHERE shop_id=:shop AND submitted_at IS NOT NULL AND expires_at>:now),
                       (SELECT COUNT(*) FROM form_applications
                        WHERE shop_id=:shop AND cleanup_at>:now
                        AND status NOT IN ('COMPLETED','CANCELLED','REJECTED','EXPIRED'))
                """).param("shop", shopId).param("now", utc(now))
                .query((rs, row) -> new Responses.QueueCounts(rs.getLong(1), rs.getLong(2))).single();
    }

    public Shop.Intake intake() {
        return db.sql("SELECT registration_enabled, maintenance, max_print_files, max_upload_mb FROM platform_settings WHERE id=1")
                .query((rs, row) -> intake(rs)).single();
    }

    private static Shop.Intake intake(ResultSet rs) throws SQLException {
        return new Shop.Intake(rs.getBoolean("registration_enabled") && !rs.getBoolean("maintenance"),
                rs.getInt("max_print_files"), rs.getInt("max_upload_mb"));
    }

    public Optional<Membership> membership(Identity user) {
        return db.sql("""
                SELECT s.*, m.id AS member_id, m.member_role, m.blocked, c.suspended,
                       p.registration_enabled, p.maintenance, p.max_print_files, p.max_upload_mb
                FROM shop_members m JOIN platform_settings p ON p.id=1
                JOIN shops s ON s.id=m.shop_id JOIN shop_controls c ON c.shop_id=s.id
                WHERE m.issuer = ? AND m.subject = ?
                """).params(user.issuer(), user.subject())
                .query((rs, row) -> new Membership(rs.getString("member_id"), rs.getString("id"),
                        Role.valueOf(rs.getString("member_role")), read(rs),
                        rs.getBoolean("suspended") ? "This shop is suspended. Contact a PrintDrop admin." :
                        rs.getBoolean("blocked") ? "Your shop access is paused. Contact a PrintDrop admin." : null,
                        intake(rs))).optional();
    }

    public Membership requireMember(Identity user) {
        var member = membership(user).orElseThrow(ApiException::forbidden);
        if (member.restriction() != null) throw new ApiException(403, member.restriction());
        return member;
    }

    public void create(Shop shop, Identity owner, Instant now) {
        if (!db.sql("SELECT registration_enabled AND NOT maintenance FROM platform_settings WHERE id=1 FOR SHARE")
                .query(Boolean.class).single()) {
            throw ApiException.conflict("New shop registrations are paused. Please try again later.");
        }
        String id = UUID.randomUUID().toString();
        db.sql("""
                INSERT INTO shops (id, slug, name, address, accepting_orders, paper_sizes,
                                   colour, duplex, max_files, max_file_mb, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id, shop.slug(), shop.name(), shop.address(), shop.open(), sizes(shop),
                        shop.colour(), shop.duplex(), shop.maxFiles(), shop.maxFileMB(), utc(now)).update();
        db.sql("INSERT INTO shop_controls(shop_id) VALUES (?)").param(id).update();
        addMember(id, owner.issuer(), owner.subject(), Role.OWNER, now);
    }

    public void update(String id, Shop shop) {
        db.sql("""
                UPDATE shops SET name = ?, address = ?, accepting_orders = ?, paper_sizes = ?,
                                 colour = ?, duplex = ?, max_files = ?, max_file_mb = ? WHERE id = ?
                """).params(shop.name(), shop.address(), shop.open(), sizes(shop), shop.colour(),
                        shop.duplex(), shop.maxFiles(), shop.maxFileMB(), id).update();
    }

    public List<Responses.Staff> staff(String shopId) {
        return db.sql("""
                SELECT id, subject FROM shop_members WHERE shop_id = ? AND member_role = 'STAFF'
                ORDER BY created_at, id
                """).param(shopId).query((rs, row) -> new Responses.Staff(rs.getString(1), rs.getString(2))).list();
    }

    public String addMember(String shopId, String issuer, String subject, Role role, Instant now) {
        String id = UUID.randomUUID().toString();
        db.sql("""
                INSERT INTO shop_members (id, shop_id, issuer, subject, member_role, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """).params(id, shopId, issuer, subject, role.name(), utc(now)).update();
        return id;
    }

    public void removeStaff(String shopId, String id) {
        int removed = db.sql("DELETE FROM shop_members WHERE id = ? AND shop_id = ? AND member_role = 'STAFF' AND NOT blocked")
                .params(id, shopId).update();
        if (removed == 0 && db.sql("SELECT EXISTS(SELECT 1 FROM shop_members WHERE id=? AND shop_id=? AND blocked)")
                .params(id, shopId).query(Boolean.class).single()) {
            throw ApiException.conflict("A PrintDrop admin must restore this membership before it can be removed.");
        }
        if (removed == 0) throw ApiException.missing();
    }

    private static String sizes(Shop shop) {
        return shop.sizes().stream().map(Enum::name).collect(Collectors.joining(","));
    }

    private static Shop read(ResultSet rs) throws SQLException {
        var sizes = Arrays.stream(rs.getString("paper_sizes").split(",")).map(Shop.Paper::valueOf).toList();
        return new Shop(rs.getString("slug"), rs.getString("name"), rs.getString("address"),
                rs.getBoolean("accepting_orders"), sizes, rs.getBoolean("colour"), rs.getBoolean("duplex"),
                rs.getInt("max_files"), rs.getInt("max_file_mb"));
    }
}
