package me.chetqn.printdrop.controller;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import me.chetqn.printdrop.dto.Responses.Storage;
import me.chetqn.printdrop.entity.Vacancy;
import me.chetqn.printdrop.repository.AdminReports;
import me.chetqn.printdrop.repository.AdminReports.*;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.service.AdminAccess;
import me.chetqn.printdrop.service.AdminOperations;
import me.chetqn.printdrop.service.StorageBudget;
import me.chetqn.printdrop.service.VacancyFeed;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin")
public class AdminController {
    private final AdminReports reports;
    private final AdminOperations actions;
    private final StorageBudget budget;
    private final VacancyFeed feed;

    public AdminController(AdminReports reports, AdminOperations actions, StorageBudget budget, VacancyFeed feed) {
        this.reports = reports;
        this.actions = actions;
        this.budget = budget;
        this.feed = feed;
    }

    @GetMapping("/overview")
    Summary overview() { return reports.summary(); }

    @GetMapping("/activity")
    Activity activity(@RequestParam(defaultValue = "7") int days, @RequestParam(defaultValue = "") String shop) {
        return reports.activity(days, shop);
    }

    @GetMapping("/shops")
    Page<ShopRow> shops(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "all") String filter,
                        @RequestParam(defaultValue = "1") int page) {
        return reports.shops(q,filter,page);
    }

    @GetMapping("/shops/{id}")
    Detail shop(@PathVariable String id) { return reports.detail(id); }

    @PutMapping("/shops/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void shop(@AuthenticationPrincipal Identity user, HttpSession session, @PathVariable String id,
              @Valid @RequestBody AdminOperations.Controls controls) {
        actions.shop(user,session,id,controls);
    }

    @GetMapping("/members")
    Page<Member> members(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "all") String filter,
                         @RequestParam(defaultValue = "") String shop, @RequestParam(defaultValue = "1") int page) {
        return reports.members(q,filter,shop,page);
    }

    @PutMapping("/members/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void member(@AuthenticationPrincipal Identity user, HttpSession session, @PathVariable String id,
                @Valid @RequestBody AdminOperations.Membership membership) {
        actions.member(user,session,id,membership);
    }

    @GetMapping("/admins")
    Page<AdminAccess.Person> admins(@AuthenticationPrincipal Identity user,
                                    @RequestParam(defaultValue = "") String q,
                                    @RequestParam(defaultValue = "1") int page) {
        return reports.admins(user.issuer(),q,page);
    }

    @GetMapping("/events")
    Page<Event> events(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "1") int page,
                       @RequestParam(defaultValue = "") String shop) {
        return reports.events(q,page,shop);
    }

    @GetMapping("/settings")
    Settings settings() { return reports.settings(); }

    @PutMapping("/settings")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void settings(@AuthenticationPrincipal Identity user, HttpSession session,
                  @Valid @RequestBody AdminOperations.Settings settings) {
        actions.settings(user,session,settings);
    }

    record PlatformStorage(@JsonUnwrapped Storage meters, boolean maintenance) {}

    @GetMapping("/storage")
    PlatformStorage storage(@AuthenticationPrincipal Identity user) {
        boolean maintenance = reports.settings().maintenance();
        return new PlatformStorage(budget.platform(user, maintenance), maintenance);
    }

    @PutMapping("/storage")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void pause(@AuthenticationPrincipal Identity user, HttpSession session,
               @Valid @RequestBody AdminOperations.Pause pause) {
        actions.storage(user,session,pause);
    }

    @GetMapping("/sources")
    Vacancy.Updates sources() { return feed.status(); }
}
