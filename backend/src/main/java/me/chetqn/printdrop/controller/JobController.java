package me.chetqn.printdrop.controller;

import java.util.List;

import jakarta.validation.Valid;
import me.chetqn.printdrop.dto.Requests;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.service.JobService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/shop/jobs")
public class JobController {
    private final JobService jobs;

    public JobController(JobService jobs) { this.jobs = jobs; }

    @GetMapping
    List<Responses.Summary> queue(@AuthenticationPrincipal Identity user,
                                  @RequestParam(defaultValue = "ALL") Requests.QueueView view) {
        return jobs.queue(user, view);
    }

    @GetMapping("/{id}")
    Responses.Job detail(@AuthenticationPrincipal Identity user, @PathVariable String id) {
        return jobs.detail(user, id);
    }

    @PatchMapping("/{id}/status")
    Responses.Job update(@AuthenticationPrincipal Identity user, @PathVariable String id,
                         @Valid @RequestBody Requests.Change request) {
        return jobs.change(user, id, request);
    }

    @PostMapping("/{id}/files/{fileId}/download-link")
    Responses.Download print(@AuthenticationPrincipal Identity user, @PathVariable String id,
                             @PathVariable String fileId) {
        return jobs.download(user, id, fileId);
    }

    @PostMapping("/{id}/review")
    Responses.Job review(@AuthenticationPrincipal Identity user, @PathVariable String id,
                         @Valid @RequestBody Price.Review review) {
        return jobs.review(user, id, review);
    }

    @PostMapping("/{id}/counter-approval")
    Responses.Job counter(@AuthenticationPrincipal Identity user, @PathVariable String id,
                          @Valid @RequestBody Price.Decision decision) {
        return jobs.counter(user, id, decision);
    }

    @PostMapping("/{id}/eta")
    Responses.Job eta(@AuthenticationPrincipal Identity user, @PathVariable String id,
                      @Valid @RequestBody Requests.Eta eta) {
        return jobs.eta(user, id, eta.readyAt());
    }
}
