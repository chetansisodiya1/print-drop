package me.chetqn.printdrop.controller;

import jakarta.validation.Valid;
import me.chetqn.printdrop.dto.Requests;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Asset;
import me.chetqn.printdrop.entity.Payment;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.service.AttachmentService;
import me.chetqn.printdrop.service.CounterService;
import me.chetqn.printdrop.service.PaymentService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class CounterController {
    private final CounterService counter;
    private final AttachmentService uploads;
    private final PaymentService payments;

    public CounterController(CounterService counter, AttachmentService uploads, PaymentService payments) {
        this.counter = counter;
        this.uploads = uploads;
        this.payments = payments;
    }

    @GetMapping("/shop/services")
    Price.Settings settings(@AuthenticationPrincipal Identity user) {
        return counter.settings(user);
    }

    @PutMapping("/shop/services")
    Price.Settings update(@AuthenticationPrincipal Identity user, @Valid @RequestBody Requests.Services request) {
        return counter.update(user, request);
    }

    @PostMapping("/shop/services/payment-qr")
    Responses.Download qr(@AuthenticationPrincipal Identity user) {
        return counter.qr(user);
    }

    @PostMapping("/shop/assets")
    Responses.UploadPlan staffUpload(@AuthenticationPrincipal Identity user, @Valid @RequestBody Asset.Plan plan) {
        return uploads.staff(user, plan);
    }

    @PostMapping("/public/assets/shops/{slug}")
    Responses.UploadPlan guestUpload(@PathVariable String slug, @Valid @RequestBody Asset.Plan plan) {
        return uploads.guest(slug, plan);
    }

    @PostMapping("/public/assets/verify")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    void verify(@Valid @RequestBody Asset.Claim claim) {
        uploads.verify(claim);
    }

    @PostMapping("/shop/scans")
    Responses.Handoff share(@AuthenticationPrincipal Identity user, @Valid @RequestBody Asset.Claim claim) {
        return counter.share(user, claim);
    }

    @PostMapping("/public/scans/{token}/download-link")
    Responses.Download scan(@PathVariable String token) {
        return counter.scan(token);
    }

    @GetMapping("/shop/day")
    Payment.Day day(@AuthenticationPrincipal Identity user) {
        return payments.day(user);
    }

    @PostMapping("/shop/payments/{id}/confirm")
    Payment.Receipt confirm(@AuthenticationPrincipal Identity user, @PathVariable String id,
                            @Valid @RequestBody Payment.Confirm request) {
        return payments.confirm(user, id, request);
    }

    @PostMapping("/shop/payments/{id}/adjust")
    Payment.Receipt adjust(@AuthenticationPrincipal Identity user, @PathVariable String id,
                           @Valid @RequestBody Payment.Adjustment request) {
        return payments.adjust(user, id, request);
    }
}
