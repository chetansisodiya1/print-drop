package me.chetqn.printdrop.controller;

import jakarta.validation.Valid;
import me.chetqn.printdrop.dto.Requests;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.service.JobService;
import me.chetqn.printdrop.service.UploadService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/public")
public class CustomerController {
    private final UploadService uploads;
    private final JobService jobs;

    public CustomerController(UploadService uploads, JobService jobs) {
        this.uploads = uploads;
        this.jobs = jobs;
    }

    @PostMapping("/shops/{slug}/jobs")
    Responses.UploadPlan plan(@PathVariable String slug, @RequestHeader("Idempotency-Key") String key,
                              @Valid @RequestBody Requests.Submit request) {
        return uploads.plan(slug, request.files(), key, request.options());
    }

    @PostMapping("/jobs/{jobId}/complete-upload")
    Responses.Submitted complete(@PathVariable String jobId, @RequestHeader("Idempotency-Key") String key,
                                 @Valid @RequestBody Requests.Complete request) {
        return uploads.complete(jobId, request.uploadToken(), key);
    }

    @GetMapping("/track/{token}")
    Responses.Tracking track(@PathVariable String token) {
        return jobs.track(token);
    }

    @PostMapping("/track/{token}/cancel")
    Responses.Tracking cancel(@PathVariable String token) {
        return jobs.cancel(token);
    }

    @PostMapping("/track/{token}/approve")
    Responses.Tracking approve(@PathVariable String token, @Valid @RequestBody Price.Decision decision) {
        return jobs.approve(token, decision);
    }

    @PostMapping("/track/{token}/payment-qr")
    Responses.Download qr(@PathVariable String token) {
        return jobs.qr(token);
    }
}
