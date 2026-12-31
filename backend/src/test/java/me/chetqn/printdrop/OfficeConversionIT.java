package me.chetqn.printdrop;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;

import me.chetqn.printdrop.controller.OfficeController;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.AutoClose;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

class OfficeConversionIT extends FeatureFixtures {
    @AutoClose static final TestServices SERVICES = new TestServices();
    @AutoClose static final TestOffice OFFICE = new TestOffice();

    @DynamicPropertySource
    static void configureServices(DynamicPropertyRegistry props) {
        SERVICES.configure(props);
        OFFICE.configure(props);
    }

    @Override TestIssuer issuer() { return SERVICES.issuer; }

    private HttpResponse<byte[]> convert(ApiClient client, String format, boolean fit, byte[] bytes,
                                         int status, boolean chunked) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + OfficeController.PATH
                        + "?format=" + format + "&fitColumns=" + fit))
                .timeout(Duration.ofSeconds(60))
                .header("Accept", "application/pdf, application/json")
                .header("Content-Type", "application/octet-stream")
                .header("Origin", TestIssuer.ORIGIN);
        if (!client.cookie.isEmpty()) request.header("Cookie", client.cookie);
        if (!client.csrf.isEmpty()) request.header("X-CSRF-Token", client.csrf);
        request.POST(chunked ? HttpRequest.BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(bytes))
                : HttpRequest.BodyPublishers.ofByteArray(bytes));
        var res = ApiClient.HTTP.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
        assertThat(res.statusCode()).as("API response %s", res.statusCode() >= 400
                ? new String(res.body(), StandardCharsets.UTF_8) : "").isEqualTo(status);
        assertThat(res.headers().firstValue("Cache-Control")).contains("no-store");
        if (status == 200) {
            assertThat(res.headers().firstValue("Content-Type")).contains("application/pdf");
            assertThat(res.headers().firstValue("Content-Disposition").orElseThrow()).contains("converted.pdf");
        }
        return res;
    }

    private PDDocument render(ApiClient client, String name, boolean fit) throws Exception {
        byte[] source = Files.readAllBytes(sample(name));
        byte[] pdf = convert(client, name.substring(name.lastIndexOf('.') + 1), fit, source, 200, fit).body();
        return Loader.loadPDF(pdf);
    }

    private void assertNoRecords() {
        assertThat(db.sql("SELECT reserved_bytes + class_a + class_b FROM storage_usage WHERE id = 1")
                .query(Long.class).single()).isZero();
        for (String table : new String[]{"print_jobs", "job_files", "payments", "attachments",
                "form_applications", "scan_handoffs"}) {
            assertThat(db.sql("SELECT count(*) FROM " + table).query(Long.class).single()).as(table).isZero();
        }
    }

    @Test
    void wordAndSlidesKeepImagesTextAndPageDimensionsWithNoPrivateNotesOrStoredFiles() throws Exception {
        try (var doc = render(owner, "Report.docx", false)) {
            assertThat(doc.getNumberOfPages()).isEqualTo(2);
            assertThat(new PDFTextStripper().getText(doc)).contains("Quarterly print report", "148", "Proof approval");
            var resources = doc.getPage(0).getResources();
            assertThat(resources.getXObjectNames()).anyMatch(name -> {
                try { return resources.getXObject(name) instanceof PDImageXObject; }
                catch (Exception ex) { throw new AssertionError(ex); }
            });
        }
        try (var slides = render(staff(), "Slides.pptx", false)) {
            assertThat(slides.getNumberOfPages()).isEqualTo(2);
            var page = slides.getPage(0).getMediaBox();
            assertThat(page.getWidth()).isGreaterThan(page.getHeight());
            assertThat(new PDFTextStripper().getText(slides)).contains("Monthly sales", "Print schedules")
                    .doesNotContain("Internal draft", "Private notes");
        }
        assertNoRecords();
        await().atMost(Duration.ofSeconds(5)).until(() -> OFFICE.temporaryDocuments().isBlank());
    }

    @Test
    void fitColumnsKeepsRowsOnMultiplePagesHonoursHiddenSheetsAndDoesNotChangeTheWorkbook() throws Exception {
        try (var original = render(owner, "Sales.xlsx", false); var fit = render(owner, "Sales.xlsx", true)) {
            assertThat(fit.getNumberOfPages()).isBetween(3, original.getNumberOfPages() - 1);
            var first = new PDFTextStripper();
            first.setEndPage(1);
            assertThat(first.getText(original)).doesNotContain("Total amount");
            assertThat(first.getText(fit)).contains("Receipt", "Total amount", "28");
            assertThat(new PDFTextStripper().getText(fit)).contains("ID-202", "Visible summary")
                    .doesNotContain("Do not publish");
        }
        assertNoRecords();
        await().atMost(Duration.ofSeconds(5)).until(() -> OFFICE.temporaryDocuments().isBlank());
    }

    @Test
    void requiresShopAndCsrfAndRejectsIncorrectFilesBeforeRendering() throws Exception {
        String availability = OfficeController.PATH + "/availability";
        guest.get(availability, 401);
        assertThat(owner.get(availability, 200).asBoolean()).isTrue();
        var bytes = Files.readAllBytes(sample("Report.docx"));
        assertThat(bytes.length).isGreaterThan(32 * 1024);
        convert(guest, "docx", false, bytes, 403, false);
        var noShop = new ApiClient(port);
        noShop.login(issuer(), uuid());
        noShop.get(availability, 403);
        convert(noShop, "docx", false, bytes, 403, false);
        var missingToken = new ApiClient(port);
        missingToken.cookie = owner.cookie;
        convert(missingToken, "docx", false, bytes, 403, false);
        convert(owner, "docx", false, new byte[0], 400, false);
        convert(owner, "docx", true, bytes, 400, false);
        convert(owner, "xlsx", false, bytes, 400, true);
        convert(owner, "docm", false, bytes, 400, false);
        convert(owner, "docx", false, Files.readAllBytes(sample(PDF)), 400, false);
        owner.request("POST", OfficeController.PATH, "x".repeat(33000), 413);
        owner.request("POST", "/api/shop", "x".repeat(33000), 413);
        assertNoRecords();
    }
}
