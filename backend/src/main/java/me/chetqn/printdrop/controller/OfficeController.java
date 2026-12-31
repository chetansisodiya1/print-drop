package me.chetqn.printdrop.controller;

import java.io.InputStream;

import me.chetqn.printdrop.office.OfficeConverter;
import me.chetqn.printdrop.security.Identity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
public final class OfficeController {
    public static final String PATH = "/api/shop/tools/office-pdf";
    private final OfficeConverter converter;

    public OfficeController(OfficeConverter converter) {
        this.converter = converter;
    }

    @GetMapping(PATH + "/availability")
    boolean available(@AuthenticationPrincipal Identity user) {
        return converter.available(user);
    }

    @PostMapping(value = PATH, consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    ResponseEntity<byte[]> convert(@AuthenticationPrincipal Identity user, InputStream body,
                                   @RequestParam String format,
                                   @RequestParam(defaultValue = "false") boolean fitColumns) {
        byte[] pdf = converter.convert(user, body, format, fitColumns);
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"converted.pdf\"")
                .body(pdf);
    }
}
