package me.chetqn.printdrop.service;

import java.util.Objects;

import jakarta.servlet.http.HttpSession;
import jakarta.validation.constraints.*;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.AdminReports;
import me.chetqn.printdrop.repository.StorageRepository;
import me.chetqn.printdrop.security.Identity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(noRollbackFor = AdminAccess.BadCode.class)
public class AdminOperations {
    private final JdbcClient db;
    private final AdminAccess access;
    private final AdminReports reports;
    private final StorageRepository storage;

    public AdminOperations(JdbcClient db, AdminAccess access, AdminReports reports, StorageRepository storage) {
        this.db = db;
        this.access = access;
        this.reports = reports;
        this.storage = storage;
    }

    public record Controls(@NotNull Boolean suspended, @NotNull Boolean uploadsPaused,
                           @Min(1) @Max(9536) Integer quotaMB, @NotNull @PositiveOrZero Long revision,
                           @NotBlank @Pattern(regexp = "[^\\p{Cc}]{1,160}") String reason) {}
    public record Membership(@NotNull Boolean blocked, @NotBlank @Pattern(regexp = "[^\\p{Cc}]{1,160}") String reason) {}
    public record Settings(@NotNull Boolean registrationEnabled, @NotNull Boolean maintenance,
                           @Min(1) @Max(5) int maxFiles, @Min(1) @Max(20) int maxFileMB,
                           @NotNull @PositiveOrZero Long revision, @NotNull @Pattern(regexp = "[0-9]{6}") String code,
                           @NotBlank @Pattern(regexp = "[^\\p{Cc}]{1,160}") String reason) {}
    public record Pause(@NotNull Boolean paused, @NotNull @Pattern(regexp = "[0-9]{6}") String code,
                        @NotBlank @Pattern(regexp = "[^\\p{Cc}]{1,160}") String reason) {}

    public void shop(Identity user, HttpSession session, String id, Controls request) {
        access.require(user, session);
        var previous = reports.shopById(id);
        if (previous.revision() != request.revision()) throw AdminAccess.stale();
        if (previous.suspended() == request.suspended() && previous.uploadsPaused() == request.uploadsPaused()
                && Objects.equals(previous.quotaMB(), request.quotaMB())) {
            throw ApiException.invalid("Change a shop control first.");
        }
        int updated = db.sql("""
                UPDATE shop_controls SET suspended=?, uploads_paused=?, quota_mb=?, revision=revision+1
                WHERE shop_id=? AND revision=?
                """).params(request.suspended(), request.uploadsPaused()).param(request.quotaMB())
                .params(previous.id(), request.revision()).update();
        if (updated != 1) throw AdminAccess.stale();
        String action = previous.suspended() == request.suspended() ? "SHOP_LIMITS"
                : request.suspended() ? "SHOP_SUSPENDED" : "SHOP_RESTORED";
        access.log(user, action, previous.slug(), "Uploads " + (request.uploadsPaused() ? "paused" : "allowed")
                + " · " + (request.quotaMB() == null ? "Shared storage" : request.quotaMB() + " MB limit")
                + " · " + request.reason().strip(), previous.id());
    }

    public void member(Identity user, HttpSession session, String id, Membership request) {
        access.require(user, session);
        record Member(String subject, String slug, String shopId) {}
        var member = db.sql("""
                SELECT m.subject, s.slug, s.id FROM shop_members m JOIN shops s ON s.id=m.shop_id
                WHERE m.id=? AND m.blocked<>? FOR UPDATE
                """).params(id, request.blocked())
                .query((r, n) -> new Member(r.getString(1), r.getString(2), r.getString(3)))
                .optional().orElseThrow(AdminAccess::stale);
        db.sql("UPDATE shop_members SET blocked=? WHERE id=?").params(request.blocked(), id).update();
        access.log(user, request.blocked() ? "MEMBER_BLOCKED" : "MEMBER_RESTORED",
                member.subject(), member.slug() + " · " + request.reason().strip(), member.shopId());
    }

    public void settings(Identity user, HttpSession session, Settings request) {
        access.lockAdminList();
        access.recheck(user, session, request.code());
        int updated = db.sql("""
                UPDATE platform_settings SET registration_enabled=:registration, maintenance=:maintenance,
                  max_print_files=:files, max_upload_mb=:size, revision=revision+1
                WHERE id=1 AND revision=:revision AND (registration_enabled<>:registration OR maintenance<>:maintenance
                  OR max_print_files<>:files OR max_upload_mb<>:size)
                """).param("registration", request.registrationEnabled()).param("maintenance", request.maintenance())
                .param("files", request.maxFiles()).param("size", request.maxFileMB())
                .param("revision", request.revision()).update();
        if (updated != 1) throw AdminAccess.stale();
        access.log(user,"SETTINGS","PrintDrop",
                "Registration " + (request.registrationEnabled() ? "enabled" : "paused") +
                        " · Maintenance " + (request.maintenance() ? "on" : "off") +
                        " · " + request.maxFiles() + " per print order · " + request.maxFileMB() + " MB per file · " +
                        request.reason().strip());
    }

    public void storage(Identity user, HttpSession session, Pause request) {
        access.recheck(user, session, request.code());
        if (storage.usage(true).paused() == request.paused()) throw AdminAccess.stale();
        storage.pause(request.paused());
        access.log(user,request.paused() ? "UPLOADS_PAUSED" : "UPLOADS_RESUMED","PrintDrop",request.reason().strip());
    }
}
