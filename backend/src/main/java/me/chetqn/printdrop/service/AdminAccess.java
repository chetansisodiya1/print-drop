package me.chetqn.printdrop.service;

import static me.chetqn.printdrop.repository.SqlTime.instant;
import static me.chetqn.printdrop.repository.SqlTime.utc;

import java.io.Serializable;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.security.AdminAuthenticator;
import me.chetqn.printdrop.security.Identity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AdminAccess {
    private static final String PROOF = AdminAccess.class.getName() + ".proof";
    private static final String PENDING = AdminAccess.class.getName() + ".enrollment";
    public static final String RETURN_TO_ADMIN = AdminAccess.class.getName() + ".return";
    private static final Duration WINDOW = Duration.ofMinutes(15);
    private final JdbcClient db;
    private final AdminAuthenticator authenticator;
    private final Clock clock;
    private final String setupMode;

    public AdminAccess(JdbcClient db, AdminAuthenticator authenticator, Clock clock, PrintDropProperties config) {
        this.db = db;
        this.authenticator = authenticator;
        this.clock = clock;
        setupMode = config.origin().getScheme().equals("http") ? switch (config.storage().provider()) {
            case R2 -> "--r2";
            case LOCAL -> "--local";
            case S3 -> "--external-db";
        } : "--external-db";
    }

    public record Access(String accountId, String name, boolean enrolled, boolean admin, String setupMode,
                         Instant inviteUntil, Instant unlockedUntil, Instant serverTime) {}
    public record Enrollment(String secret, Instant expiresAt) {}
    public record Recovery(String recoveryKey) {}
    public record Person(String accountId, String name, Instant adminSince, Instant lastUnlockedAt, long version) {}

    private record Proof(String issuer, String subject, long version, Instant until) implements Serializable {}
    private record Pending(String issuer, String subject, long version, byte[] box, Instant until)
            implements Serializable {}
    private record Account(long id, byte[] box, byte[] recovery, long lastStep, boolean admin,
                           long version, int failures, Instant retryAt) {}

    // Only this error commits a failed attempt. Throw it before performing any privileged operation.
    static final class BadCode extends ApiException {
        BadCode() { super(400, "Check your key or code. If you just used a code, wait for the next one."); }
    }

    public static void clear(HttpSession session) {
        session.removeAttribute(PROOF);
        session.removeAttribute(PENDING);
    }

    @Transactional(readOnly = true)
    public Access status(Identity user, HttpSession session) {
        var now = clock.instant();
        var proof = proof(user, session);
        return db.sql("""
                SELECT a.id, a.admin_since, a.access_version, s.first_admin_at, i.expires_at
                FROM platform_settings s
                LEFT JOIN admin_accounts a ON a.issuer=? AND a.subject=?
                LEFT JOIN admin_setup i ON i.account_id=a.id WHERE s.id=1
                """).params(user.issuer(), user.subject()).query((rs, n) -> {
            boolean enrolled = rs.getObject("id") != null;
            boolean admin = rs.getObject("admin_since") != null;
            boolean first = enrolled && rs.getObject("first_admin_at") == null;
            var until = instant(rs, "expires_at");
            boolean unlocked = admin && proof != null && proof.version() == rs.getLong("access_version");
            return new Access(user.subject(), user.displayName(), enrolled, admin, first ? setupMode : null,
                    first && until != null && now.isBefore(until) ? until : null,
                    unlocked ? proof.until() : null, now);
        }).single();
    }

    private Proof proof(Identity user, HttpSession session) {
        if (session != null && session.getAttribute(PROOF) instanceof Proof p && p.issuer().equals(user.issuer())
                && p.subject().equals(user.subject()) && clock.instant().isBefore(p.until())) return p;
        return null;
    }

    // Called by Spring Security for every protected request. Never trust roles cached at OIDC sign-in.
    public boolean allowed(Identity user, HttpSession session) {
        var proof = proof(user, session);
        return proof != null && db.sql("""
                SELECT EXISTS(SELECT 1 FROM admin_accounts
                  WHERE issuer=? AND subject=? AND admin_since IS NOT NULL AND access_version=?)
                """).params(user.issuer(), user.subject(), proof.version()).query(Boolean.class).single();
    }

    private Optional<Account> account(Identity user, boolean lock) {
        return db.sql("""
                SELECT id, secret_box, recovery_digest, last_step, admin_since, access_version, failures, retry_at
                FROM admin_accounts WHERE issuer=? AND subject=?
                """ + (lock ? " FOR UPDATE" : "")).params(user.issuer(), user.subject())
                .query((rs, n) -> new Account(rs.getLong("id"), rs.getBytes("secret_box"),
                        rs.getBytes("recovery_digest"), rs.getLong("last_step"), rs.getObject("admin_since") != null,
                        rs.getLong("access_version"), rs.getInt("failures"), instant(rs, "retry_at"))).optional();
    }

    @Transactional
    public Enrollment begin(Identity user, HttpSession session, String recoveryKey) {
        var existing = account(user, false).orElse(null);
        if (existing != null && (recoveryKey == null ||
                !MessageDigest.isEqual(existing.recovery(), authenticator.digest(recoveryKey)))) {
            throw ApiException.invalid("Enter the recovery key saved when you set up PrintDrop two-factor authentication.");
        }
        var secret = authenticator.generate();
        var until = clock.instant().plus(Duration.ofMinutes(10));
        session.setAttribute(PENDING, new Pending(user.issuer(), user.subject(), existing == null ? 0 : existing.version(),
                authenticator.protect(user, secret), until));
        return new Enrollment(authenticator.encode(secret), until);
    }

    @Transactional
    public Recovery confirm(Identity user, HttpSession session, String code) {
        var now = clock.instant();
        if (!(session.getAttribute(PENDING) instanceof Pending pending) || !pending.issuer().equals(user.issuer())
                || !pending.subject().equals(user.subject()) || !now.isBefore(pending.until())) {
            throw ApiException.conflict("Setup expired. Start again to get a new QR code.");
        }
        var existing = account(user, true).orElse(null);
        if ((existing == null ? 0 : existing.version()) != pending.version()) {
            throw ApiException.conflict("Your security settings changed. Refresh the page.");
        }
        long step = authenticator.match(authenticator.open(user, pending.box()), code, now, -1);
        if (step < 0) throw ApiException.invalid("Use the current six-digit code for the new PrintDrop entry.");
        var backup = authenticator.recoveryKey();
        if (existing == null) {
            db.sql("""
                    INSERT INTO admin_accounts(issuer,subject,display_name,secret_box,recovery_digest,last_step,enrolled_at)
                    VALUES (?,?,?,?,?,?,?)
                    """).params(user.issuer(), user.subject(), name(user), pending.box(),
                    authenticator.digest(backup), step, utc(now)).update();
        } else {
            db.sql("""
                    UPDATE admin_accounts SET secret_box=?, recovery_digest=?, last_step=?, enrolled_at=?,
                      access_version=access_version+1, failures=0, retry_at=NULL, display_name=? WHERE id=?
                    """).params(pending.box(), authenticator.digest(backup), step, utc(now), name(user), existing.id()).update();
            db.sql("DELETE FROM admin_setup WHERE account_id=?").param(existing.id()).update();
            if (existing.admin()) log(user, "AUTHENTICATOR_REPLACED", user.subject(), "Previous admin sessions locked");
        }
        clear(session);
        return new Recovery(backup);
    }

    @Transactional(noRollbackFor = BadCode.class)
    public Access unlock(Identity user, HttpServletRequest request, String code, String setupKey) {
        boolean first = setupKey != null;
        if (first && !lockAdminList()) throw ApiException.conflict("First admin setup is closed.");
        var a = account(user, true).orElseThrow(AdminAccess::locked);
        if (first) {
            byte[] digest = db.sql("SELECT proof_digest FROM admin_setup WHERE account_id=? AND expires_at>? FOR UPDATE")
                    .params(a.id(), utc(clock.instant())).query((rs,n) -> rs.getBytes(1)).optional()
                    .orElseThrow(() -> ApiException.conflict("No active invitation. Refresh this page."));
            if (!MessageDigest.isEqual(digest, authenticator.digest(setupKey))) reject(a);
        } else if (!a.admin()) throw locked();
        checkCode(user, a, code);
        var now = clock.instant();
        if (first) {
            db.sql("UPDATE platform_settings SET first_admin_at=? WHERE id=1").param(utc(now)).update();
            db.sql("DELETE FROM admin_setup WHERE slot=1").update();
            db.sql("UPDATE admin_accounts SET admin_since=?, access_version=access_version+1 WHERE id=?")
                    .params(utc(now), a.id()).update();
        }
        db.sql("UPDATE admin_accounts SET last_unlocked_at=?, display_name=? WHERE id=?")
                .params(utc(now), name(user), a.id()).update();
        log(user, first ? "FIRST_ADMIN" : "UNLOCK", user.subject(), first ? "First admin activated" : "Panel unlocked");
        request.changeSessionId();
        var session = request.getSession();
        clear(session);
        session.setAttribute(PROOF, new Proof(user.issuer(), user.subject(),
                a.version() + (first ? 1 : 0), now.plus(WINDOW)));
        return status(user, session);
    }

    @Transactional
    public void lock(Identity user, HttpSession session) {
        if (allowed(user, session)) log(user, "LOCK", user.subject(), "Panel locked");
        clear(session);
    }

    // All changes to the set of admins, including the operator script, take this lock first.
    boolean lockAdminList() {
        return db.sql("SELECT first_admin_at IS NULL FROM platform_settings WHERE id=1 FOR UPDATE")
                .query(Boolean.class).single();
    }

    // Must be called in the same transaction as the write. A concurrent revocation cannot slip through.
    void require(Identity user, HttpSession session) {
        requireAccount(user, session);
    }

    void recheck(Identity user, HttpSession session, String code) {
        checkCode(user, requireAccount(user, session), code);
    }

    private Account requireAccount(Identity user, HttpSession session) {
        var a = account(user, true).orElseThrow(AdminAccess::locked);
        var p = proof(user, session);
        if (!a.admin() || p == null || a.version() != p.version()) throw locked();
        return a;
    }

    private void checkCode(Identity user, Account account, String code) {
        checkRate(account);
        long step = authenticator.match(authenticator.open(user, account.box()), code, clock.instant(), account.lastStep());
        if (step < 0) reject(account);
        db.sql("UPDATE admin_accounts SET last_step=?, failures=0, retry_at=NULL WHERE id=?")
                .params(step, account.id()).update();
    }

    private void checkRate(Account a) {
        if (a.retryAt() != null && clock.instant().isBefore(a.retryAt())) {
            throw new ApiException(429, "Too many incorrect codes. Try again in a few minutes.");
        }
    }

    private void reject(Account a) {
        checkRate(a);
        int failures = a.failures() + 1;
        if (failures >= 5) {
            db.sql("UPDATE admin_accounts SET failures=0, retry_at=? WHERE id=?")
                    .params(utc(clock.instant().plus(Duration.ofMinutes(5))), a.id()).update();
        } else db.sql("UPDATE admin_accounts SET failures=? WHERE id=?").params(failures, a.id()).update();
        throw new BadCode();
    }

    public Person candidate(Identity user, String accountId) {
        return db.sql("""
                SELECT subject,display_name,admin_since,last_unlocked_at,access_version
                FROM admin_accounts WHERE issuer=? AND subject=?
                """).params(user.issuer(), accountId).query((rs,n) -> new Person(rs.getString("subject"),
                        rs.getString("display_name"), instant(rs,"admin_since"), instant(rs,"last_unlocked_at"),
                        rs.getLong("access_version"))).optional().orElseThrow(() ->
                ApiException.invalid("Check the account ID. This person must set up PrintDrop 2FA at /admin first."));
    }

    @Transactional(noRollbackFor = BadCode.class)
    public void change(Identity user, HttpSession session, String target, boolean grant, long version, String code) {
        lockAdminList();
        if (target.equals(user.subject())) throw ApiException.conflict("You can’t change your own admin access.");
        var actor = requireAccount(user, session);
        var person = candidate(user, target);
        if (!person.accountId().equals(target)) throw ApiException.invalid("Copy the exact account ID.");
        if (person.version() != version || (person.adminSince() != null) == grant) throw stale();
        if (!grant && db.sql("SELECT COUNT(*) FROM admin_accounts WHERE issuer=? AND admin_since IS NOT NULL")
                .param(user.issuer()).query(Integer.class).single() <= 1) {
            throw ApiException.conflict("At least one admin must remain.");
        }
        checkCode(user, actor, code);
        int changed = db.sql("""
                UPDATE admin_accounts SET admin_since=?, access_version=access_version+1
                WHERE issuer=? AND subject=? AND access_version=?
                """).param(grant ? utc(clock.instant()) : null).params(user.issuer(), target, version).update();
        if (changed != 1) throw stale();
        log(user, grant ? "ADMIN_GRANTED" : "ADMIN_REVOKED", target, person.name());
    }

    void log(Identity user, String action, String target, String details) {
        log(user, action, target, details, null);
    }

    void log(Identity user, String action, String target, String details, String shopId) {
        db.sql("""
                INSERT INTO admin_activity(actor, actor_name, action, target, details, occurred_at, shop_id)
                VALUES (?,?,?,?,?,?,?)
                """).params(user.subject(), name(user), action, target, details, utc(clock.instant())).param(shopId).update();
    }

    private static String name(Identity user) {
        var name = user.displayName();
        return name.substring(0, Math.min(255, name.length()));
    }

    static ApiException stale() {
        return ApiException.conflict("These settings changed. Refresh and review them before saving.");
    }

    private static ApiException locked() { return new ApiException(403, "Unlock PrintDrop admin access again."); }
}
