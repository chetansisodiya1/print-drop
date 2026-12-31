package me.chetqn.printdrop.controller;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.service.AdminAccess;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin")
public class AdminAccessController {
    private final AdminAccess access;

    public AdminAccessController(AdminAccess access) { this.access = access; }

    record Start(@Pattern(regexp = "[a-f0-9]{32}") String recoveryKey) {}
    record Code(@NotNull @Pattern(regexp = "[0-9]{6}") String code) {}
    record Unlock(@NotNull @Pattern(regexp = "[0-9]{6}") String code,
                  @Pattern(regexp = "[a-f0-9]{64}") String setupKey) {}
    private static final String ACCOUNT = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
    record Candidate(@NotNull @Pattern(regexp = ACCOUNT) String accountId) {}
    record Change(@NotNull @Pattern(regexp = ACCOUNT) String accountId, @NotNull Boolean grant,
                  @Positive long version, @NotNull @Pattern(regexp = "[0-9]{6}") String code) {}

    @GetMapping("/access")
    AdminAccess.Access status(@AuthenticationPrincipal Identity user, HttpSession session) {
        return access.status(user, session);
    }

    @PostMapping("/access/start")
    AdminAccess.Enrollment begin(@AuthenticationPrincipal Identity user, HttpSession session,
                                 @Valid @RequestBody Start start) {
        return access.begin(user, session, start.recoveryKey());
    }

    @PostMapping("/access/confirm")
    AdminAccess.Recovery confirm(@AuthenticationPrincipal Identity user, HttpSession session,
                                 @Valid @RequestBody Code request) {
        return access.confirm(user, session, request.code());
    }

    @PostMapping("/access/unlock")
    AdminAccess.Access unlock(@AuthenticationPrincipal Identity user, HttpServletRequest request,
                              @Valid @RequestBody Unlock unlock) {
        return access.unlock(user, request, unlock.code(), unlock.setupKey());
    }

    @PostMapping("/access/lock")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void lock(@AuthenticationPrincipal Identity user, HttpSession session) {
        access.lock(user, session);
    }

    @PostMapping("/admins/check")
    AdminAccess.Person candidate(@AuthenticationPrincipal Identity user, @Valid @RequestBody Candidate candidate) {
        return access.candidate(user, candidate.accountId());
    }

    @PutMapping("/admins")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void change(@AuthenticationPrincipal Identity user, HttpSession session, @Valid @RequestBody Change change) {
        access.change(user, session, change.accountId(), change.grant(), change.version(), change.code());
    }
}
