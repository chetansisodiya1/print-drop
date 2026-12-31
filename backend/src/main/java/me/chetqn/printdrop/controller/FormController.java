package me.chetqn.printdrop.controller;

import java.util.List;

import jakarta.validation.Valid;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Application.*;
import me.chetqn.printdrop.entity.Form.Catalogue;
import me.chetqn.printdrop.entity.Form.Page;
import me.chetqn.printdrop.entity.Form.Publish;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.service.ApplicationService;
import me.chetqn.printdrop.service.CatalogueService;
import me.chetqn.printdrop.service.VacancyFeed;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.WebRequest;

@RestController
@RequestMapping("/api")
public class FormController {
    private final CatalogueService catalogue;
    private final ApplicationService applications;

    private final VacancyFeed feed;
    private final DirectoryResponse directory;

    public FormController(CatalogueService catalogue, ApplicationService applications, VacancyFeed feed,
                          DirectoryResponse directory) {
        this.directory = directory;
        this.feed = feed;
        this.catalogue = catalogue;
        this.applications = applications;
    }

    @GetMapping("/public/shops/{slug}/forms")
    Catalogue list(@PathVariable String slug, WebRequest request) {
        return revalidate(request, catalogue.catalogue(slug));
    }

    @GetMapping("/shop/catalogue")
    Catalogue manage(@AuthenticationPrincipal Identity user, WebRequest request) {
        return revalidate(request, catalogue.manage(user));
    }

    @GetMapping(value = "/public/shops/{slug}/forms/search", produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> search(@PathVariable String slug, WebRequest request) {
        var data = catalogue.directory(slug);
        var gzip = directory.acceptsGzip(request.getHeader(HttpHeaders.ACCEPT_ENCODING));
        var etag = data.etag() + (gzip ? "-gzip" : "");
        if (request.checkNotModified(etag)) return ResponseEntity.status(304).varyBy(HttpHeaders.ACCEPT_ENCODING).build();
        var response = ResponseEntity.ok().varyBy(HttpHeaders.ACCEPT_ENCODING).contentType(MediaType.APPLICATION_JSON);
        if (!gzip) return response.body(data);
        return response.header(HttpHeaders.CONTENT_ENCODING, "gzip").body(directory.gzip(etag, data));
    }

    @GetMapping("/public/shops/{slug}/forms/listing/{id}")
    Page detail(@PathVariable String slug, @PathVariable String id, WebRequest request) {
        var page = catalogue.detail(slug, id);
        return request.checkNotModified(catalogue.etag(page)) ? null : page;
    }

    @GetMapping("/shop/catalogue/{id}")
    Page review(@AuthenticationPrincipal Identity user, @PathVariable String id) {
        return catalogue.review(user, id);
    }

    private Catalogue revalidate(WebRequest request, Catalogue data) {
        return request.checkNotModified(catalogue.etag(data)) ? null : data;
    }

    @PostMapping("/shop/catalogue/discover")
    VacancyFeed.Result discover(@AuthenticationPrincipal Identity user) {
        return feed.discover(user);
    }

    @PutMapping("/shop/catalogue")
    Catalogue publish(@AuthenticationPrincipal Identity user, @Valid @RequestBody Publish request) {
        return catalogue.publish(user, request);
    }

    @DeleteMapping("/shop/catalogue/{id}")
    Catalogue reset(@AuthenticationPrincipal Identity user, @PathVariable String id) {
        return catalogue.reset(user, id);
    }

    @PostMapping("/public/shops/{slug}/applications")
    Responses.Submitted submit(@PathVariable String slug, @RequestHeader("Idempotency-Key") String key,
                               @Valid @RequestBody Submit request) {
        return applications.submit(slug, key, request);
    }

    @PostMapping("/public/shops/{slug}/applications/pdf")
    Responses.Submitted submitPdf(@PathVariable String slug, @RequestHeader("Idempotency-Key") String key,
                                  @Valid @RequestBody PdfSubmit request) {
        return applications.submit(slug, key, request);
    }

    @GetMapping("/shop/applications")
    List<Summary> queue(@AuthenticationPrincipal Identity user) {
        return applications.queue(user);
    }

    @GetMapping("/shop/applications/{id}")
    View detail(@AuthenticationPrincipal Identity user, @PathVariable String id) {
        return applications.detail(user, id);
    }

    @PostMapping("/shop/applications/{id}")
    View update(@AuthenticationPrincipal Identity user, @PathVariable String id, @Valid @RequestBody Update request) {
        return applications.update(user, id, request);
    }

    @PostMapping("/shop/applications/{id}/documents/{slot}/download-link")
    Responses.Download download(@AuthenticationPrincipal Identity user, @PathVariable String id, @PathVariable String slot) {
        return applications.download(user, id, slot);
    }

    @PostMapping("/shop/applications/{id}/acknowledgement")
    Responses.Download staffAcknowledgement(@AuthenticationPrincipal Identity user, @PathVariable String id) {
        return applications.acknowledgement(user, id);
    }

    @GetMapping("/public/applications/{token}")
    View track(@PathVariable String token) {
        return applications.track(token);
    }

    @PostMapping("/public/applications/{token}/replace")
    View replace(@PathVariable String token, @Valid @RequestBody Replacement replacement) {
        return applications.replace(token, replacement);
    }

    @PostMapping("/public/applications/{token}/approve")
    View approve(@PathVariable String token, @Valid @RequestBody Decision request) {
        return applications.decide(token, request, Status.APPROVED);
    }

    @PostMapping("/public/applications/{token}/correct")
    View correct(@PathVariable String token, @Valid @RequestBody Decision request) {
        return applications.decide(token, request, Status.CHECKING);
    }

    @PostMapping("/public/applications/{token}/cancel")
    View cancel(@PathVariable String token, @Valid @RequestBody Decision request) {
        return applications.decide(token, request, Status.CANCELLED);
    }

    @PostMapping("/public/applications/{token}/acknowledgement")
    Responses.Download acknowledgement(@PathVariable String token) {
        return applications.acknowledgement(token);
    }

    @PostMapping("/public/applications/{token}/payment-qr")
    Responses.Download paymentQr(@PathVariable String token) {
        return applications.qr(token);
    }
}
