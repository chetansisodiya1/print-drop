package me.chetqn.printdrop;

import java.io.IOException;
import java.time.*;
import java.util.List;
import java.util.Map;
import me.chetqn.printdrop.entity.Asset;
import me.chetqn.printdrop.entity.Vacancy.*;
import me.chetqn.printdrop.repository.VacancyRepository;
import me.chetqn.printdrop.repository.VacancyRepository.State;
import me.chetqn.printdrop.service.ShopService;
import me.chetqn.printdrop.service.PublicFeedFixtures;
import me.chetqn.printdrop.service.VacancyClient;
import me.chetqn.printdrop.service.VacancyClient.Result;
import me.chetqn.printdrop.service.VacancyFeed;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

import static me.chetqn.printdrop.entity.Vacancy.Source.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class VacancyFlowIT extends FeatureFixtures {
    @AutoClose static final TestServices SERVICES = new TestServices();
    @DynamicPropertySource
    static void configureServices(DynamicPropertyRegistry props) { SERVICES.configure(props); }
    @Override TestIssuer issuer() { return SERVICES.issuer; }
    @MockitoBean VacancyClient client;
    @Autowired VacancyRepository repository;
    @Autowired ShopService shops;
    @Autowired VacancyFeed disabled;
    VacancyFeed feed;

    private static final String OWNER = "/api/shop/catalogue";
    private static final String DISCOVER = OWNER + "/discover";
    private static final String COMPUTER = "mprdc-computer-technician-2026";
    private static final Instant NOW = Instant.parse("2026-12-25T10:00:00Z");
    private static final Instant DUE = Instant.parse("2027-01-05T18:29:59Z");

    @BeforeEach
    void setup() {
        at(NOW);
        db.sql("UPDATE vacancy_sources SET stop_reason=NULL, stopped_at=NULL").update();
        feed = new VacancyFeed(clock, shops, repository, client, true, Duration.ofMinutes(30));
    }

    private State state(Source source) {
        return repository.states().stream().filter(s -> s.source() == source).findFirst().orElseThrow();
    }

    private static Notice job(int number, Instant end) {
        return new Notice("auto-mp-" + number, "Roads recruitment " + number, "MP Roads",
                "MPOnline " + number, "https://iforms.mponline.gov.in/Form/ViewDocs?rt=RuleBooks/" + number,
                "https://iforms.mponline.gov.in/Form/Main?examId=a==", Instant.parse("2026-12-03T18:30:00Z"), end, false, null);
    }

    private static Result notices(Notice... n) {
        return new Result(List.of(n), List.of(), "tag", null, false);
    }

    private void seed(Notice... notices) {
        seed(MPONLINE, notices);
    }

    private void seed(Source source, Notice... notices) {
        var now = clock.instant();
        var lease = repository.claim(state(source), now).orElseThrow();
        var items = java.util.Arrays.stream(notices).map(n -> new Item(n, LocalDate.of(2026, 12, 25), 0)).toList();
        repository.complete(lease, now, now.plusSeconds(1), null, null, new Snapshot(items, List.of()));
    }

    private JsonNode catalogue(Counter shop) {
        return guest.get(shop.front() + "/forms", 200);
    }
    private static JsonNode find(JsonNode data, String id) {
        return data.get("entries").values().stream().filter(l -> l.at("/form/id").asString().equals(id))
                .findFirst().orElseThrow();
    }

    @Test
    void gzipIsPublicIndexOnlyRevalidatesAndContainsNoShopOrSubmissionState() throws Exception {
        var path = counter.front() + "/forms/search";
        var plain = guest.send("GET", path, null, Map.of("Accept-Encoding", "gzip;q=0, identity"));
        assertThat(plain.headers().firstValue("Content-Encoding")).isEmpty();
        var zipped = guest.compressed(path);
        assertThat(zipped.statusCode()).isEqualTo(200);
        assertThat(zipped.headers().firstValue("Content-Encoding")).contains("gzip");
        assertThat(zipped.headers().allValues("Vary").toString()).contains("Accept-Encoding");
        assertThat(zipped.body().length).isLessThan(plain.body().length() / 2);
        try (var stream = new java.util.zip.GZIPInputStream(new java.io.ByteArrayInputStream(zipped.body()))) {
            var text = new String(stream.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
            assertThat(text).isEqualTo(plain.body()).doesNotContain("\"version\":", "trackingToken", "documents",
                    "\"etag\":", "pricingVersion", "formFee");
        }
        var tag = zipped.headers().firstValue("ETag").orElseThrow();
        assertThat(plain.headers().firstValue("ETag").orElseThrow()).isNotEqualTo(tag);
        var check = guest.send("GET", path, null, Map.of("Accept-Encoding", "gzip", "If-None-Match", tag));
        assertThat(check.statusCode()).isEqualTo(304);
        assertThat(check.body()).isEmpty();
        var detail = guest.compressed(counter.front() + "/forms/listing/mp-mmvy");
        assertThat(detail.statusCode()).isEqualTo(200);
        assertThat(detail.headers().firstValue("Content-Encoding")).isEmpty();
        seed(job(512, DUE));
        assertThat(guest.compressed(path).headers().firstValue("ETag").orElseThrow()).isNotEqualTo(tag);
    }

    @Test
    void detailOnlyEditChangesTheChecklistButDoesNotForceAFullDirectoryDownload() {
        var directory = counter.front() + "/forms/search";
        var detail = counter.front() + "/forms/listing/mp-mmvy";
        var indexTag = guest.send("GET", directory, null, Map.of()).headers().firstValue("ETag").orElseThrow();
        var response = guest.send("GET", detail, null, Map.of());
        var detailTag = response.headers().firstValue("ETag").orElseThrow();
        var listing = ApiClient.JSON.readTree(response.body()).get("listing");
        var edit = (ObjectNode) listing.get("form");
        edit.put("instructions", "Bring the current academic year receipt.");
        owner.request("PUT", OWNER, Map.of("form", edit, "published", true, "version", listing.get("version")), 200);
        assertThat(guest.send("GET", directory, null, Map.of("If-None-Match", indexTag)).statusCode()).isEqualTo(304);
        var change = guest.send("GET", detail, null, Map.of("If-None-Match", detailTag));
        assertThat(change.statusCode()).isEqualTo(200);
        assertThat(change.body()).contains("current academic year receipt");
    }

    @Test
    void paywallDisablesOnlyOnePublisherAcrossRestartsAndDiscardsLateRefreshes() throws Exception {
        var offer = PublicFeedFixtures.seed(repository, client, NOW);
        var id = offer.form().id();
        var path = counter.front() + "/forms/listing/";
        var search = counter.front() + "/forms/search";
        var initial = guest.get(search, 200);
        assertThat(initial.toString()).contains(id).doesNotContain("documents", "SERVICE", "instructions");
        var ongoing = repository.claim(state(SCHOLAR_KHOJ), NOW.plusSeconds(1801)).orElseThrow();
        PublicFeedFixtures.blockDetail(client, offer);
        guest.get(path + id, 404);
        assertThat(repository.stopped(SCHOLAR_KHOJ)).isEqualTo(Stop.PAYMENT);
        repository.complete(ongoing, NOW, NOW, "late", null, new Snapshot(List.of(), List.of(), List.of(offer)));
        var rest = guest.get(search, 200);
        assertThat(rest.toString()).doesNotContain(id).contains("Uttarakhand Police");
        assertThat(owner.get(OWNER, 200).at("/updates/sources").values()).anyMatch(s ->
                s.get("label").asString().equals("ScholarKhoj") && s.path("stopped").asString("").equals("PAYMENT"));
        var restart = new VacancyRepository(db);
        restart.loadStops();
        var states = restart.states();
        assertThat(states).allMatch(s -> restart.read(s).equals(Snapshot.EMPTY));
        for (var s : states) assertThat(restart.claim(s, NOW).isPresent()).isEqualTo(s.source() != SCHOLAR_KHOJ);
        guest.get(path + id, 404);
    }

    @Test
    void currentScholarshipLoadsOnDemandAndReviewCannotChangeOtherShopsOrTheOfficialLink() throws Exception {
        var other = shop("Scholarship counter");
        var offer = PublicFeedFixtures.seed(repository, client, NOW);
        var id = offer.form().id();
        var path = counter.front() + "/forms/listing/";
        var search = counter.front() + "/forms/search";
        var page = guest.send("GET", search, null, Map.of());
        assertThat(page.statusCode()).isEqualTo(200);
        String etag = page.headers().firstValue("ETag").orElseThrow();
        assertThat(guest.send("GET", search, null, Map.of("If-None-Match", etag)).statusCode()).isEqualTo(304);
        verifyNoInteractions(client);
        guest.get(path + "auto-sk-not-a-real-id", 404);
        verifyNoInteractions(client);
        var view = guest.get(path + id, 200);
        var listed = view.get("listing");
        assertThat(listed.path("window").asString()).isEqualTo("INFORMATION");
        assertThat(listed.at("/form/documents/0/label").asString()).isEqualTo("College enrolment certificate");
        assertThat(listed.at("/form/documents/1/need").asString()).isEqualTo("VERIFY");
        assertThat(owner.get(OWNER + "/" + id, 200)).isEqualTo(view);
        assertThat(guest.get(other.front() + "/forms/listing/" + id, 200).get("listing")).isEqualTo(listed);
        assertThat(mockingDetails(client).getInvocations()).hasSize(1);
        var receipt = Map.of("formId", id, "version", listed.get("version"), "consent", true,
                "pricingVersion", view.get("pricingVersion"), "portalPaid", false,
                "pdf", guestUpload(counter, Asset.Purpose.FORM, PDF));
        guest.post(counter.front() + "/applications/pdf", receipt, uuid(), 409);
        var edit = (ObjectNode) listed.get("form").deepCopy();
        edit.put("informationOnly", false).put("opensAt", NOW.minusSeconds(100).toString());
        var request = Map.of("form", edit, "version", listed.get("version"), "published", true);
        edit.put("source", "https://scholarships.gov.in/wrong");
        owner.request("PUT", OWNER, request, 400);
        edit.put("source", offer.form().source()).put("closesAt", NOW.plus(Duration.ofDays(15)).toString());
        owner.request("PUT", OWNER, request, 409);
        edit.put("closesAt", DUE.minus(Duration.ofDays(3)).toString());
        owner.request("PUT", OWNER, request, 200);
        assertThat(guest.send("GET", search, null, Map.of("If-None-Match", etag)).statusCode()).isEqualTo(200);
        var edited = guest.get(path + id, 200).get("listing");
        assertThat(edited.get("window").asString()).isEqualTo("OPEN");
        assertThat(guest.get(other.front() + "/forms/listing/" + id, 200).get("listing")).isEqualTo(listed);
        var results = guest.get(search, 200).get("entries").values();
        assertThat(results.stream().filter(row -> row.get("id").asString().equals(id))).hasSize(1);
        repository.stop(SCHOLAR_KHOJ, Stop.TERMS, NOW);
        assertThat(guest.get(path + id, 200).at("/listing/paused").asBoolean()).isTrue();
        guest.get(other.front() + "/forms/listing/" + id, 404);
    }

    @Test
    void concurrentDetailRequestsShareOneLookupAndAnOutageCannotBlockOtherListings() throws Exception {
        var offer = PublicFeedFixtures.seed(repository, client, NOW);
        var path = counter.front() + "/forms/listing/" + offer.form().id();
        try (var requests = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var pages = java.util.stream.IntStream.range(0, 8)
                    .mapToObj(i -> requests.submit(() -> guest.get(path, 200))).toList();
            for (var response : pages) {
                assertThat(response.get().at("/listing/form/documents").size()).isEqualTo(2);
            }
        }
        assertThat(mockingDetails(client).getInvocations()).hasSize(1);
        at(NOW.plus(Duration.ofHours(25)));
        guest.get(path, 404);
        assertThat(guest.get(counter.front() + "/forms/search", 200).toString())
                .doesNotContain(offer.form().id(), "Uttarakhand Police").contains("Medhavi");
        assertThat(mockingDetails(client).getInvocations()).hasSize(1);
    }

    @Test
    void aScheduledPaymentResponseStaysOffWhileOtherPublishersContinue() throws Exception {
        var restricted = PublicFeedFixtures.restricted();
        when(client.fetch(any())).thenAnswer(call -> {
            State state = call.getArgument(0);
            return switch (state.source()) {
                case FREE_JOB_ALERT -> restricted.fetch(state);
                case MPONLINE -> notices(job(601, DUE));
                default -> new Result(List.of(), List.of(), "tag", null, true);
            };
        });
        feed.tick();
        assertThat(repository.stopped(FREE_JOB_ALERT)).isEqualTo(Stop.PAYMENT);
        assertThat(state(FREE_JOB_ALERT).nextCheck()).isNull();
        assertThat(guest.get(counter.front() + "/forms/search", 200).toString()).contains("Roads recruitment 601");
        at(NOW.plus(Duration.ofDays(1)));
        feed.tick();
        verify(client, times(1)).fetch(argThat(state -> state.source() == FREE_JOB_ALERT));
        verify(client, times(2)).fetch(argThat(state -> state.source() == MPONLINE));
        var restarted = new VacancyRepository(db);
        restarted.loadStops();
        assertThat(restarted.stopped(FREE_JOB_ALERT)).isEqualTo(Stop.PAYMENT);
    }

    @Test
    void catalogueCacheAdvancesAtTheExactOpeningAndClosingTimes() throws Exception {
        var path = counter.front() + "/forms/listing/";
        var search = counter.front() + "/forms/search";
        var open = NOW.plusSeconds(5);
        var close = NOW.plusSeconds(30);
        var form = (ObjectNode) guest.get(path + "mp-mmvy", 200).at("/listing/form").deepCopy();
        // A valid listing ID can also be the name of the directory endpoint.
        form.put("id", "search").put("opensAt", open.toString()).put("closesAt", close.toString());
        owner.request("PUT", OWNER, Map.of("form", form, "published", true), 200);
        assertThat(guest.get(path + "search", 200).at("/listing/window").asString()).isEqualTo("UPCOMING");
        var tag = guest.send("GET", search, null, Map.of()).headers().firstValue("ETag").orElseThrow();
        at(open);
        assertThat(guest.send("GET", search, null, Map.of("If-None-Match", tag)).statusCode()).isEqualTo(200);
        assertThat(guest.get(path + "search", 200).at("/listing/window").asString()).isEqualTo("OPEN");
        at(close);
        assertThat(guest.get(path + "search", 200).at("/listing/window").asString()).isEqualTo("CLOSED");
    }

    @Test
    void scheduledLoadSharedByShopsRetriesOnlyTheFailedSourceAndKeepsThePreviousSnapshot() throws Exception {
        var other = shop("Another counter");
        disabled.tick();
        verifyNoInteractions(client);
        var first = notices(job(801, DUE), job(801, DUE));
        var lead = new Lead("Another recruitment", "https://sarkarimap.org/job/recruitment", NOW);
        var rss = new Result(List.of(), List.of(lead), "rss", null, false);
        var unchanged = new Result(List.of(), List.of(), "tag", null, true);
        when(client.fetch(any())).thenAnswer(call -> {
            State state = call.getArgument(0);
            if (state.source() == SARKARIMAP) return rss;
            if (state.source() != MPONLINE) return unchanged;
            if (state.checkedAt() == null) return first;
            if (state.failures() == 0) throw new IOException("Source down");
            return unchanged;
        });
        feed.tick();
        var good = state(MPONLINE);
        assertThat(good.checkedAt()).isEqualTo(NOW);
        assertThat(good.etag()).isEqualTo("tag");
        assertThat(good.nextCheck()).isEqualTo(NOW.plus(Duration.ofMinutes(30)));
        assertThat(repository.read(good).items()).hasSize(1);
        assertThat(catalogue(other)).isEqualTo(catalogue(counter));
        assertThat(catalogue(counter).toString()).doesNotContain("sarkarimap", "checkedAt", "Another recruitment");
        assertThat(owner.request("POST", DISCOVER, null, 200).get("jobs")).hasSize(1);
        staff().request("POST", DISCOVER, null, 403);
        staff().get(OWNER, 403);
        feed.tick();
        verify(client, times(Source.values().length)).fetch(any());
        at(good.nextCheck());
        feed.tick();
        var failed = state(MPONLINE);
        assertThat(failed.failures()).isOne();
        assertThat(failed.revision()).isEqualTo(good.revision());
        assertThat(failed.checkedAt()).isEqualTo(good.checkedAt());
        assertThat(failed.nextCheck()).isEqualTo(good.nextCheck().plusSeconds(300));
        assertThat(find(catalogue(other), "auto-mp-801").get("window").asString()).isEqualTo("INFORMATION");
        assertThat(owner.get(OWNER, 200).at("/updates/sources").values()).anyMatch(s ->
                s.get("label").asString().equals("MPOnline") && s.get("stale").asBoolean());
        at(failed.nextCheck());
        feed.tick();
        // FreeJobAlert has an hourly window. The failed MPOnline check is the only early retry.
        verify(client, times(Source.values().length * 2)).fetch(any());
        assertThat(state(MPONLINE).failures()).isZero();
        assertThat(state(MPONLINE).revision()).isEqualTo(good.revision());
        at(NOW.plus(Duration.ofDays(2)));
        assertThat(owner.request("POST", DISCOVER, null, 200).get("jobs")).isEmpty();
    }

    @Test
    void oneLeasePerSourceAndAStalledProcessCannotOverwriteANewerSync() {
        var state = state(MPONLINE);
        var first = repository.claim(state, NOW).orElseThrow();
        assertThat(repository.claim(state, NOW.plusSeconds(30))).isEmpty();
        at(NOW.plusSeconds(181));
        seed(job(811, DUE));
        repository.complete(first, NOW, NOW, "late", null, Snapshot.EMPTY);
        var current = state(MPONLINE);
        assertThat(current.etag()).isNull();
        assertThat(repository.read(current).items().getFirst().notice().id()).isEqualTo("auto-mp-811");
        var restarted = new VacancyRepository(db);
        assertThat(restarted.read(current)).isEqualTo(Snapshot.EMPTY);
        assertThat(db.sql("SHOW COLUMNS FROM vacancy_sources").query((r, n) -> r.getString(1)).list())
                .containsExactlyInAnyOrder("source", "stop_reason", "stopped_at");
    }

    @Test
    void extensionsPreserveSeparateChecklistsAndAcceptedBundlesAndRejectAnOldVersion() throws Exception {
        var path = counter.front() + "/forms";
        var first = guest.send("GET", path, null, Map.of());
        var tag = first.headers().firstValue("ETag").orElseThrow();
        var checked = guest.send("GET", path, null, Map.of("If-None-Match", tag));
        assertThat(checked.statusCode()).isEqualTo(304);
        assertThat(checked.body()).isEmpty();
        var original = ApiClient.JSON.readTree(first.body());
        var old = find(original, COMPUTER);
        var submit = counter.front() + "/applications/pdf";
        var body = Map.of("formId", COMPUTER, "version", old.get("version"), "consent", true,
                "pricingVersion", original.get("pricingVersion"), "portalPaid", false,
                "pdf", guestUpload(counter, Asset.Purpose.FORM, PDF));
        var receipt = guest.post(submit, body, uuid(), 200);
        seed(job(293, DUE));
        assertThat(guest.send("GET", path, null, Map.of("If-None-Match", tag)).statusCode()).isEqualTo(200);
        var updated = catalogue(counter);
        assertThat(updated.get("entries").size()).isEqualTo(original.get("entries").size());
        var posts = updated.get("entries").values().stream()
                .filter(e -> e.at("/form/source").asString().endsWith("RuleBooks/293")).toList();
        assertThat(posts).hasSize(5);
        for (var post : posts) {
            assertThat(post.at("/form/closesAt").asString()).isEqualTo(DUE.toString());
            assertThat(post.at("/form/documents")).isEqualTo(
                    find(original, post.at("/form/id").asString()).at("/form/documents"));
        }
        assertThat(find(updated, COMPUTER).get("version")).isNotEqualTo(old.get("version"));
        guest.post(submit, body, uuid(), 409);
        owner.request("PUT", OWNER, Map.of("form", old.get("form"), "version", old.get("version"), "published", true), 409);
        var saved = guest.get("/api/public/applications/" + receipt.get("trackingToken").asString(), 200);
        assertThat(saved.at("/form/closesAt")).isEqualTo(old.at("/form/closesAt"));
        at(DUE);
        assertThat(find(catalogue(counter), COMPUTER).get("window").asString()).isEqualTo("CLOSED");
        verifyNoInteractions(client);
    }

    @Test
    void anUnreviewedNoticeRejectsUploadsAndOwnerChangesStayLocal() throws Exception {
        seed(job(850, DUE));
        var other = shop("Other shop");
        var catalog = catalogue(counter);
        var notice = find(catalog, "auto-mp-850");
        assertThat(notice.get("window").asString()).isEqualTo("INFORMATION");
        assertThat(notice.at("/form/documents")).isEmpty();
        var claim = guestUpload(counter, Asset.Purpose.FORM, PDF);
        var payload = new java.util.HashMap<>(Map.<String,Object>of("formId", "auto-mp-850", "version", notice.get("version"),
                "pricingVersion", catalog.get("pricingVersion"), "consent", true, "portalPaid", false, "pdf", claim));
        guest.post(counter.front() + "/applications/pdf", payload, uuid(), 409);
        var edit = (ObjectNode) notice.get("form").deepCopy();
        edit.put("post", "Technician").put("informationOnly", false);
        var request = Map.of("form", edit, "version", notice.get("version"), "published", true);
        owner.request("PUT", OWNER, request, 400);
        edit.set("documents", find(catalog, COMPUTER).at("/form/documents"));
        var reviewed = find(owner.request("PUT", OWNER, request, 200), "auto-mp-850");
        assertThat(reviewed.get("window").asString()).isEqualTo("OPEN");
        assertThat(reviewed.get("followsDates").asBoolean()).isTrue();
        assertThat(find(catalogue(other), "auto-mp-850").get("window").asString()).isEqualTo("INFORMATION");
        payload.put("version", reviewed.get("version"));
        guest.post(counter.front() + "/applications/pdf", payload, uuid(), 200);
        at(NOW.plusSeconds(10));
        seed(job(850, DUE.plusSeconds(86400)));
        var extended = find(catalogue(counter), "auto-mp-850");
        assertThat(extended.at("/form/closesAt").asString()).isEqualTo(DUE.plusSeconds(86400).toString());
        assertThat(extended.at("/form/post").asString()).isEqualTo("Technician");
        owner.request("PUT", OWNER, Map.of("form", extended.get("form"), "version", extended.get("version"),
                "published", false), 200);
        at(NOW.plusSeconds(20));
        seed(job(850, DUE));
        assertThat(catalogue(counter).toString()).doesNotContain("auto-mp-850");
        owner.request("DELETE", OWNER + "/auto-mp-850", null, 200);
        assertThat(catalogue(counter)).isEqualTo(catalogue(other));
    }

    @Test
    void localCutoffCanShortenButNeverExtendTheOfficialDeadline() {
        seed(job(293, DUE));
        var listing = find(catalogue(counter), COMPUTER);
        var edited = (ObjectNode) listing.get("form").deepCopy();
        edited.put("closesAt", DUE.plusSeconds(60).toString());
        owner.request("PUT", OWNER, Map.of("form", edited, "version", listing.get("version"), "published", true), 400);
        edited.put("closesAt", DUE.minusSeconds(3600).toString());
        owner.request("PUT", OWNER, Map.of("form", edited, "version", listing.get("version"), "published", true), 200);
        at(NOW.plusSeconds(10));
        seed(job(293, DUE.plusSeconds(86400)));
        assertThat(find(catalogue(counter), COMPUTER).at("/form/closesAt")).isEqualTo(edited.get("closesAt"));
        at(NOW.plusSeconds(20));
        seed(job(293, DUE.minusSeconds(86400)));
        assertThat(find(catalogue(counter), COMPUTER).at("/form/closesAt").asString()).isEqualTo(DUE.minusSeconds(86400).toString());
    }

    private Notice advertisement(String id, String ref, String file) {
        return new Notice("auto-mppsc-" + id, "State examination", "MPPSC", ref,
                "https://mppsc.mp.gov.in/uploads/advertisement/" + file, "https://mppsc.mp.gov.in/Applyonline",
                null, null, false, LocalDate.of(2026, 12, 24));
    }

    @Test
    void onlyAnExactAdvertisementCanLoadTheReviewedPdfWindowAndPostChecklists() {
        String file = "Advt_State_Forest_Service_Examination_2027_Dated_24_12_2026.pdf";
        seed(MPPSC, advertisement("changed", "17/2026", file));
        var initial = catalogue(counter);
        assertThat(initial.toString()).doesNotContain("auto-mppsc-acf-2027");
        var unconfirmed = find(initial, "auto-mppsc-changed");
        assertThat(unconfirmed.at("/form/documents")).isEmpty();
        assertThat(unconfirmed.at("/form/closesAt").isNull()).isTrue();
        assertThat(unconfirmed.get("window").asString()).isEqualTo("INFORMATION");
        owner.request("PUT", OWNER, Map.of("form", unconfirmed.get("form"), "version", unconfirmed.get("version"),
                "published", false), 200);
        assertThat(catalogue(counter).toString()).doesNotContain("auto-mppsc-changed");
        owner.request("DELETE", OWNER + "/auto-mppsc-changed", null, 200);
        at(NOW.plusSeconds(2));
        seed(MPPSC, advertisement("forest", "16/2026", file));
        var catalogue = catalogue(counter);
        assertThat(catalogue.get("entries").size()).isEqualTo(initial.get("entries").size() + 1);
        assertThat(catalogue.toString()).doesNotContain("auto-mppsc-forest");
        var acf = find(catalogue, "auto-mppsc-acf-2027");
        assertThat(acf.get("window").asString()).isEqualTo("UPCOMING");
        assertThat(acf.at("/form/documents/0/maxKB").asInt()).isEqualTo(200);
        assertThat(acf.at("/form/closesAt").asString()).isEqualTo("2027-01-08T18:29:59Z");
        assertThat(acf.get("followsDates").asBoolean()).isFalse();
        at(Instant.parse("2026-12-25T18:30:00Z"));
        assertThat(find(catalogue(counter), "auto-mppsc-acf-2027").get("window").asString()).isEqualTo("OPEN");
        assertThat(find(catalogue(counter), "auto-mppsc-ranger-2027").get("window").asString()).isEqualTo("INFORMATION");
        at(Instant.parse("2027-01-09T03:00:00Z"));
        assertThat(find(catalogue(counter), "auto-mppsc-acf-2027").get("window").asString()).isEqualTo("CLOSED");
    }

    @Test
    void reusedGovernmentUrlDoesNotRepublishTheOldChecklistEvenForShopEditions() {
        String file = "Advt_State_Forest_Service_Examination_2027_Dated_24_12_2026.pdf";
        seed(MPPSC, advertisement("original", "16/2026", file));
        var original = find(catalogue(counter), "auto-mppsc-acf-2027");
        owner.request("PUT", OWNER, Map.of("form", original.get("form"), "version", original.get("version"),
                "published", true), 200);
        at(NOW.plusSeconds(10));
        seed(MPPSC, advertisement("replacement", "17/2026", file));
        var listings = catalogue(counter);
        assertThat(find(listings, "auto-mppsc-acf-2027").get("paused").asBoolean()).isTrue();
        var newNotice = find(listings, "auto-mppsc-replacement");
        assertThat(newNotice.at("/form/noticeNumber").asString()).isEqualTo("17/2026");
        assertThat(newNotice.at("/form/documents")).isEmpty();
        assertThat(newNotice.get("window").asString()).isEqualTo("INFORMATION");
    }

    @Test
    void anOwnerCanConfirmAnUndatedAnnouncementButCannotReuseItForADifferentSource() {
        seed(MPPSC, advertisement("new", "21/2026", "Advt_New.pdf"));
        var catalogue = catalogue(counter);
        var ad = find(catalogue, "auto-mppsc-new");
        var edit = (ObjectNode) ad.get("form").deepCopy();
        edit.put("post", "Assistant").put("informationOnly", false);
        edit.set("documents", find(catalogue, COMPUTER).at("/form/documents"));
        var request = Map.of("form", edit, "version", ad.get("version"), "published", true);
        owner.request("PUT", OWNER, request, 400);
        edit.put("opensAt", NOW.toString()).put("closesAt", DUE.toString());
        edit.put("source", "https://mppsc.mp.gov.in/uploads/advertisement/Advt_Other.pdf");
        owner.request("PUT", OWNER, request, 400);
        edit.set("source", ad.at("/form/source"));
        var saved = find(owner.request("PUT", OWNER, request, 200), "auto-mppsc-new");
        assertThat(saved.get("window").asString()).isEqualTo("OPEN");
        assertThat(saved.get("followsDates").asBoolean()).isFalse();
    }
}
