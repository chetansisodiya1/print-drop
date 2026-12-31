package me.chetqn.printdrop;

import static me.chetqn.printdrop.ApiClient.JSON;
import static me.chetqn.printdrop.entity.Asset.Purpose.*;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Asset;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.service.ApplicationService;
import org.junit.jupiter.api.AutoClose;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

class ServiceFlowsIT extends FeatureFixtures {
    @AutoClose static final TestServices SERVICES = new TestServices();
    @DynamicPropertySource
    static void configureServices(DynamicPropertyRegistry props) { SERVICES.configure(props); }
    @Override TestIssuer issuer() { return SERVICES.issuer; }
    @Autowired ApplicationService applications;

    record Bundle(String track, String path, Map<String,Asset.Claim> claims) {}

    private Map<String,Object> pdfRequest(String formId, Asset.Claim claim) {
        var catalogue = guest.get(counter.front() + "/forms", 200);
        var item = catalogue.get("entries").values().stream()
                .filter(l -> l.at("/form/id").asString().equals(formId)).findFirst().orElseThrow();
        var request = new java.util.HashMap<String,Object>();
        request.put("formId",formId);
        request.put("version",item.get("version").asString());
        request.put("pricingVersion",catalogue.get("pricingVersion").asLong());
        request.put("consent",true);
        request.put("portalPaid",false);
        request.put("pdf", claim);
        return request;
    }

    private Bundle sendPdf() throws Exception {
        var claim = guestUpload(counter, FORM, PDF);
        var body = pdfRequest("mp-old-age",claim);
        var key = uuid();
        var endpoint = counter.front() + "/applications/pdf";
        var response = guest.post(endpoint, body, key, 200);
        assertThat(guest.post(endpoint, body, key, 200)).isEqualTo(response);
        var list = owner.get("/api/shop/applications", 200);
        assertThat(list).hasSize(1);
        assertThat(list.at("/0/documents").asInt()).isOne();
        assertThat(list.at("/0/applicant").isNull()).isTrue();
        assertThat(owner.get("/api/shop/jobs", 200)).isEmpty();
        return new Bundle("/api/public/applications/" + response.get("trackingToken").asString(),
                "/api/shop/applications/" + list.at("/0/id").asString(), Map.of("bundle",claim));
    }

    @Test
    void pausedPrintPricesStayPrivateAndCanBeRestored() throws Exception {
        var oldCard = JSON.readValue("""
                {"rates":[],"extras":[],"urgentFee":null,"formFee":0}
                """, Price.Card.class);
        assertThat(oldCard).isEqualTo(Price.Card.EMPTY);
        configure(counter, "shop@bank", null);
        var pause = new Price.Card(List.of(), List.of(), null, 1250, true);
        var hidden = new Price.Settings(1, pause, "shop@bank", false);
        owner.request("PUT", SERVICES_PATH, Map.of("settings", hidden, "removeQr", false), 200);
        var stored = JSON.treeToValue(owner.get(SERVICES_PATH, 200), Price.Settings.class);
        assertThat(stored.card().paused()).isTrue();
        assertThat(stored.card().rates()).isEqualTo(CARD.rates());
        assertThat(stored.card().extras()).isEqualTo(CARD.extras());
        assertThat(stored.card().urgentFee()).isEqualTo(CARD.urgentFee());
        var publicCard = guest.get(counter.front(), 200).at("/pricing/card");
        assertThat(publicCard.get("rates")).isEmpty();
        assertThat(publicCard.get("extras")).isEmpty();
        assertThat(publicCard.get("urgentFee").isNull()).isTrue();
        assertThat(publicCard.get("formFee").asLong()).isEqualTo(1250);
        var urgent = new Price.Options(2, true, Map.of(), null);
        guest.post(counter.front() + "/jobs", Map.of("files", List.of(file(PDF)), "options", urgent), uuid(), 400);
        var restore = new Price.Settings(2, CARD, "shop@bank", false);
        owner.request("PUT", SERVICES_PATH, Map.of("settings", restore, "removeQr", false), 200);
        assertThat(JSON.treeToValue(guest.get(counter.front(), 200).at("/pricing/card"), Price.Card.class))
                .isEqualTo(CARD);
    }

    @Test
    void aNewFreeRateNeedsExplicitConfirmationEvenOnAnUnvisitedPaperTab() {
        var rates = new java.util.ArrayList<>(CARD.rates());
        var r = rates.getFirst();
        rates.set(0, new Price.Rate(r.paper(), r.color(), r.sides(), r.basis(), r.fromCopies(), 0));
        var free = new Price.Card(rates, List.of(), null, 0);
        var first = new Price.Settings(0, free, null, false);
        owner.request("PUT", SERVICES_PATH, Map.of("settings", first, "removeQr", false), 400);
        assertThat(guest.get(counter.front(), 200).at("/pricing/card/rates")).isEmpty();
        owner.request("PUT", SERVICES_PATH, Map.of("settings", first, "removeQr", false, "confirmFreeRates", true), 200);
        var changeUpi = new Price.Settings(1, free, "counter@bank", false);
        owner.request("PUT", SERVICES_PATH, Map.of("settings", changeUpi, "removeQr", false), 200);
        assertThat(guest.get(counter.front(), 200).at("/pricing/card/rates/0/price").asLong()).isZero();
    }

    @Test
    void paymentScreenshotsAreDisabledAndOldUploadsStillExpire() throws Exception {
        var plan = new Asset.Plan(PROOF, file(JPG));
        guest.request("POST", counter.assets(), plan, 403);
        owner.request("POST", STAFF_ASSETS, plan, 403);

        // Simulate a screenshot stored before uploads were retired.
        var old = guestUpload(counter, FORM, JPG);
        db.sql("UPDATE attachments SET purpose='PROOF' WHERE id=?").param(old.id()).update();
        guest.request("POST", VERIFY, old, 410);
        at(start.plus(Duration.ofMinutes(31)));
        attachments.clean();
        assertErased(old);
    }

    @Test
    void checklistRequestsAcceptOnlyOneVerifiedPdfForTheChosenShop() throws Exception {
        var endpoint = counter.front() + "/applications/pdf";
        var claim = guestUpload(counter, FORM, PDF);
        var valid = pdfRequest("mp-old-age", claim);
        var wrong = new java.util.HashMap<>(valid);
        wrong.put("applicant","Should not be requested");
        guest.post(endpoint, wrong, uuid(), 400);
        wrong.remove("applicant");
        wrong.put("consent",false);
        guest.post(endpoint, wrong, uuid(), 400);
        guest.post(endpoint, pdfRequest("instant-pan",claim),uuid(),400);
        guest.post(endpoint, pdfRequest("mp-ladli",claim),uuid(),409);
        guest.post(endpoint, pdfRequest("mpidc-assistant-1-2026",claim),uuid(),409);
        guest.post(endpoint, pdfRequest("mp-old-age",guestUpload(counter, FORM, PNG)),uuid(),400);
        guest.post(endpoint, pdfRequest("mp-old-age",guestUpload(shop("Other"), FORM, PDF)),uuid(),403);
        guest.post(endpoint, pdfRequest("mp-old-age",staffUpload(counter, ACK, PDF)),uuid(),403);
        assertThat(owner.get("/api/shop/applications",200)).isEmpty();
        guest.post(endpoint, valid, uuid(), 200);
        guest.post(endpoint, valid, uuid(), 410);
        assertThat(owner.get("/api/shop/applications",200)).hasSize(1);
    }

    @Test
    void blankFormsUseOfficialSourcesAndChecklistDecisionsStayWithTheCustomer() throws Exception {
        var entries = guest.get(counter.front() + "/forms", 200).get("entries").values();
        var residence = entries.stream().filter(row -> row.at("/form/id").asString().equals("mp-residence"))
                .findFirst().orElseThrow();
        assertThat(residence.at("/form/documents/0/templateUrl").asString())
                .startsWith("https://mpedistrict.gov.in/");
        assertThat(residence.at("/form/fields")).isEmpty();
        var listing = residence.get("form");
        var link = listing.at("/documents/0/templateUrl").asString();
        var invalid = JSON.readTree(listing.toString().replace(link, "https://example.org/unknown.pdf"));
        owner.request("PUT", "/api/shop/catalogue", Map.of("form", invalid, "published", true,
                "version", residence.get("version")), 400);
        var claim = guestUpload(counter, FORM, PDF);
        guest.post(counter.front() + "/applications/pdf", pdfRequest("mp-residence", claim), uuid(), 200);
    }

    @Test
    void pdfOnlyApplicationCanBeReplacedReviewedAndClearedWithoutPersonalAnswers() throws Exception {
        var bundle = sendPdf();
        String path = bundle.path() + "/documents/bundle/download-link";
        assertDownload(staff(), path, PDF);
        shop("Other").owner().request("POST", path, null, 404);
        var initial = guest.get(bundle.track(), 200);
        assertThat(initial.at("/details/applicant").isNull()).isTrue();
        assertThat(initial.at("/details/answers")).isEmpty();
        assertThat(initial.at("/documents/0/pageCount").asInt()).isEqualTo(5);
        assertThat(initial.toString()).doesNotContain(bundle.claims().get("bundle").id(),"download-link");
        var checking = advance(bundle, "CHECKING", Map.of());
        owner.request("POST",bundle.path(),Map.of("status","NEEDS_DOCUMENT","slot","photo",
                "note","Wrong slot","expectedAt",checking.get("changedAt").asString()),400);
        var needed = advance(bundle, "NEEDS_DOCUMENT", Map.of("slot","bundle","note","Page 2 is unclear"));
        String reply = bundle.track()+"/replace";
        var expected = needed.get("changedAt").asString();
        guest.request("POST",reply,Map.of("expectedAt",expected,"slot","bundle",
                "document",guestUpload(counter,FORM,PNG)),400);
        assertDownload(owner,path,PDF);
        var replacement = guestUpload(counter, FORM, PDF);
        var updated = guest.request("POST",reply,Map.of("expectedAt",expected,"slot","bundle","document",replacement),200);
        assertThat(updated.get("documents")).hasSize(1);
        at(start.plus(Duration.ofMinutes(12)));
        attachments.clean();
        assertErased(bundle.claims().get("bundle"));
        assertDownload(owner,path,PDF);
        advance(bundle,"PREPARED",Map.of("fees",Map.of("shop",2500,"extras",0,"portal",0,"portalPaid",false)));
        var review = advance(bundle,"REVIEW",Map.of());
        var approved = guest.request("POST",bundle.track()+"/approve",
                Map.of("expectedAt",review.get("changedAt").asString()),200);
        assertThat(approved.at("/payment/amount").asLong()).isEqualTo(2500);
        assertThat(approved.get("payment").has("proof")).isFalse();
        guest.request("POST", bundle.track()+"/proof", replacement, 404);
        advance(bundle,"SUBMITTED",Map.of("reference","TEST-REF"));
        var completed = advance(bundle,"COMPLETED",Map.of());
        var due = Instant.parse(completed.get("changedAt").asString()).plus(Duration.ofHours(24));
        assertThat(Instant.parse(completed.get("cleanupAt").asString())).isEqualTo(due);
        at(due);
        owner.request("POST",path,null,410);
        applications.clean();
        attachments.clean();
        assertErased(replacement);
    }

    @Test
    void readingAPdfNeverRefreshesTheInactivityTimer() throws Exception {
        var request = sendPdf();
        String path = request.path() + "/documents/bundle/download-link";
        at(start.plus(Duration.ofDays(6)));
        assertDownload(owner, path, PDF);
        at(start.plus(Duration.ofDays(7)));
        owner.request("POST",path,null,410);
        assertThat(guest.get(request.track(),200).get("status").asString()).isEqualTo("EXPIRED");
        applications.clean();
        attachments.clean();
        assertErased(request.claims().get("bundle"));
    }

    private Bundle submitBundle() throws Exception {
        var catalogue = guest.get(counter.front() + "/forms", 200);
        var item = catalogue.get("entries").values().stream()
                .filter(l -> l.at("/form/id").asString().equals("mp-old-age")).findFirst().orElseThrow();
        var claims = Map.of("age", guestUpload(counter, FORM, PDF), "photo", guestUpload(counter, FORM, JPG),
                "bpl", guestUpload(counter, FORM, PNG));
        var body = Map.of("formId", "mp-old-age", "version", item.get("version").asString(), "pricingVersion", 0,
                "consent", true, "portalPaid", false, "applicant", "Test Person", "answers", Map.of("DOB","1954-01-01","DISTRICT","Bhopal"),
                "documents", claims);
        var key = uuid();
        var path = counter.front() + "/applications";
        var response = guest.post(path, body, key, 200);
        assertThat(guest.post(path, body, key, 200)).isEqualTo(response);
        var queue = owner.get("/api/shop/applications", 200);
        assertThat(queue).hasSize(1);
        assertThat(owner.get("/api/shop/jobs", 200)).isEmpty();
        return new Bundle("/api/public/applications/" + response.get("trackingToken").asString(),
                "/api/shop/applications/" + queue.get(0).get("id").asString(), claims);
    }

    @Test
    void privateBundleRenewsOnStatusChangeAndExpiresAtSevenDays() throws Exception {
        var bundle = submitBundle();
        var other = shop("Other");
        other.owner().get(bundle.path(), 404);
        var download = bundle.path() + "/documents/age/download-link";
        other.owner().request("POST", download, null, 404);
        assertDownload(staff(), download, PDF);
        var initial = guest.get(bundle.track(), 200);
        var check = Map.of("status","CHECKING", "expectedAt",initial.get("changedAt").asString());
        at(start.plus(Duration.ofDays(6)));
        owner.request("POST",bundle.path(),check,200);
        owner.request("POST",bundle.path(),check,409);
        at(start.plus(Duration.ofDays(13)).minusSeconds(1));
        assertThat(guest.get(bundle.track(),200).get("status").asString()).isEqualTo("CHECKING");
        at(start.plus(Duration.ofDays(13)));
        owner.request("POST",download,null,410);
        var expired = guest.get(bundle.track(), 200);
        assertThat(expired.get("status").asString()).isEqualTo("EXPIRED");
        assertThat(expired.toString()).doesNotContain("Test Person","1954-01-01", JPG);
        applications.clean();
        attachments.clean();
        bundle.claims().values().forEach(this::assertErased);
        assertThat(owner.get(bundle.path(),200).get("details").isNull()).isTrue();
    }

    private JsonNode advance(Bundle bundle, String status, Map<String,Object> data) {
        var request = new java.util.HashMap<>(data);
        request.put("status",status);
        request.put("expectedAt",owner.get(bundle.path(),200).get("changedAt").asString());
        return owner.request("POST",bundle.path(),request,200);
    }

    @Test
    void completedBundleErasesAcknowledgementAndAnswersAfterOneDay() throws Exception {
        var bundle = submitBundle();
        var receipt = staffUpload(counter,ACK,PDF);
        at(start.plusSeconds(60));
        advance(bundle,"CHECKING",Map.of());
        advance(bundle,"PREPARED",Map.of("fees",Map.of("portal",5000,"portalPaid",true,"shop",500,"extras",0)));
        var review = advance(bundle,"REVIEW",Map.of());
        var approved = guest.request("POST",bundle.track()+"/approve",
                Map.of("expectedAt",review.get("changedAt").asString()),200);
        assertThat(approved.at("/payment/amount").asLong()).isEqualTo(500);
        advance(bundle,"SUBMITTED",Map.of("reference","DEMO-REF"));
        at(start.plusSeconds(120));
        advance(bundle,"COMPLETED",Map.of("acknowledgement",receipt));
        var link = bundle.track()+"/acknowledgement";
        assertDownload(guest,link,PDF);
        assertDownload(owner,bundle.path()+"/acknowledgement",PDF);
        shop("Other").owner().request("POST",bundle.path()+"/acknowledgement",null,404);
        at(start.plusSeconds(120).plus(Duration.ofHours(24)));
        guest.request("POST",link,null,410);
        applications.clean();
        attachments.clean();
        assertErased(receipt);
        bundle.claims().values().forEach(this::assertErased);
        var view = guest.get(bundle.track(),200);
        assertThat(view.get("status").asString()).isEqualTo("COMPLETED");
        assertThat(view.toString()).doesNotContain("DEMO-REF","Test Person", "1954-01-01");
    }

    @Test
    void privateScanExpiresAfterOneHourAndCannotBeReusedAsShopQr() throws Exception {
        var scan = staffUpload(counter,SCAN,PNG);
        owner.request("PUT", SERVICES_PATH, Map.of("settings",new Price.Settings(0,CARD,null,false),"qr",scan,"removeQr",false),403);
        var token = owner.request("POST","/api/shop/scans",scan,200).get("token").asString();
        String link = "/api/public/scans/"+token+"/download-link";
        assertDownload(guest,link,PNG);
        at(start.plus(Duration.ofHours(1)));
        guest.request("POST",link,null,404);
        attachments.clean();
        assertErased(scan);
    }

    @Test
    void counterApprovalDropsUnavailablePrintAndItsExtrasAndBlocksStaleApproval() throws Exception {
        configure(counter,"first@bank",null);
        var first = file(PNG);
        var second = file(JPG);
        var key = uuid();
        var options = new Price.Options(1,true,Map.of(first.id(),List.of(Price.Service.SPIRAL)),"9876543210");
        var body = Map.of("files",List.of(first,second),"options",options);
        var plan = JSON.treeToValue(guest.post(counter.front()+"/jobs",body,key,200),Responses.UploadPlan.class);
        put(plan.uploads().get(0),PNG,200);
        put(plan.uploads().get(1),JPG,200);
        var result = guest.post("/api/public/jobs/"+plan.jobId()+"/complete-upload",
                Map.of("uploadToken",plan.uploadToken()),key+"-complete",200);
        String track = "/api/public/track/"+result.get("trackingToken").asString();
        String path = "/api/shop/jobs/"+plan.jobId();
        var edit = new Price.Edit("print-0",false,0L,"Not printable");
        var quote = owner.request("POST",path+"/review",
                new Price.Review(List.of(edit),"Second document only"),200).get("quote");
        assertThat(quote.at("/estimate/total").asLong()).isEqualTo(7499);
        assertThat(quote.at("/revised/total").asLong()).isEqualTo(2499);
        var decision = new Price.Decision(quote.get("revisionId").asString());
        owner.request("PATCH",path+"/status",Map.of("status","ACCEPTED"),409);
        guest.request("POST",track+"/approve",new Price.Decision(uuid()),409);
        var approved = owner.request("POST",path+"/counter-approval",decision,200);
        assertThat(approved.at("/quote/approval").asString()).isEqualTo("COUNTER");
        guest.request("POST",track+"/approve",decision,409);
        assertThat(guest.get(track,200).toString()).doesNotContain("9876543210",first.id(),second.id(),PNG,JPG);
        owner.request("POST",path+"/files/"+first.id()+"/download-link",null,404);
        assertDownload(owner,path+"/files/"+second.id()+"/download-link",JPG);
    }

    record Order(String id,String tracking) {}
    private Order print(Counter shop) throws Exception {
        var file = file(PNG);
        var key = uuid();
        var options = new Price.Options(1,false,Map.of(),null);
        var body = Map.of("files",List.of(file),"options",options);
        var plan = JSON.treeToValue(guest.post(shop.front()+"/jobs",body,key,200),Responses.UploadPlan.class);
        put(plan.uploads().getFirst(),PNG,200);
        var result = guest.post("/api/public/jobs/"+plan.jobId()+"/complete-upload",
                Map.of("uploadToken",plan.uploadToken()),key+"-complete",200);
        shop.owner().request("PATCH","/api/shop/jobs/"+plan.jobId()+"/status",Map.of("status","ACCEPTED"),200);
        return new Order(plan.jobId(),"/api/public/track/"+result.get("trackingToken").asString());
    }

    @Test
    void equalAmountsUseEachShopsOwnQrAndSeparateConfirmation() throws Exception {
        var other = shop("Second counter");
        configure(counter,"first@bank",staffUpload(counter,QR,PNG));
        configure(other,"second@bank",staffUpload(other,QR,JPG));
        var a = print(counter);
        var b = print(other);
        assertDownload(guest,a.tracking()+"/payment-qr",PNG);
        assertDownload(guest,b.tracking()+"/payment-qr",JPG);
        guest.request("POST", a.tracking()+"/proof", Map.of(), 404);
        owner.request("POST", PAYMENTS+a.id()+"/proof-link", null, 404);
        var pay = Map.of("method","UPI","amount",2000,"reference","TEST-REF");
        var confirm = PAYMENTS+a.id()+"/confirm";
        other.owner().request("POST",confirm,pay,404);
        owner.request("POST",confirm,Map.of("method","CASH","amount",100),409);
        owner.request("POST",confirm,pay,200);
        owner.request("POST",confirm,pay,409);
        assertThat(guest.get(a.tracking(),200).at("/payment/method").asString()).isEqualTo("UPI");
        var pending = guest.get(b.tracking(),200);
        assertThat(pending.get("payment").has("proof")).isFalse();
        assertThat(pending.at("/payment/method").isNull()).isTrue();
        assertThat(pending.at("/payment/upiId").asString()).isEqualTo("second@bank");
    }
}
