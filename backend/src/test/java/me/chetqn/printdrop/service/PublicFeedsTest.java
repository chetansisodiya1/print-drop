package me.chetqn.printdrop.service;

import java.net.URI;
import java.time.*;
import java.util.*;
import me.chetqn.printdrop.entity.Form.*;
import me.chetqn.printdrop.entity.Vacancy.*;
import me.chetqn.printdrop.repository.VacancyRepository.State;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.node.ObjectNode;

import static java.nio.charset.StandardCharsets.UTF_8;
import static me.chetqn.printdrop.entity.Vacancy.Source.*;
import static me.chetqn.printdrop.service.FreeSourceHttpTest.*;
import static me.chetqn.printdrop.service.PublicFeedFixtures.*;
import static org.assertj.core.api.Assertions.*;

class PublicFeedsTest {
    private static final Instant NOW = Instant.parse("2026-12-25T05:00:00Z");
    private static final String EXAMPLE = SCHEME.formatted("2027-01-09", "2026-12-25");
    private static final String ALERT = JOB.formatted(NOW, "2027-01-09");
    private static final State FIRST = new State(SCHOLAR_KHOJ, 0, null, null, 0, null, null);

    @Test
    void strictGovernmentAndScholarshipFilterHonoursExplicitDeadlines() {
        var row = (ObjectNode) JSON.readTree(EXAMPLE);
        var summary = Scholarships.summary(row).orElseThrow();
        assertThat(summary.form().kind()).isEqualTo(Kind.SCHOLARSHIP);
        assertThat(summary.form().region()).isEqualTo(Region.AS);
        assertThat(summary.attribution().levels()).containsExactly("UG");
        assertThat(summary.form().closesAt()).isEqualTo("2027-01-09T18:29:59Z");
        assertThat(summary.form().window(NOW)).isEqualTo(Window.INFORMATION);
        assertThat(summary.form().window(summary.form().closesAt())).isEqualTo(Window.CLOSED);
        for (var value : List.of("http://education.assam.gov.in", "https://education.assam.gov.in.evil.example",
                "https://education.assam.gov.in@evil.example/", "https://example.com:1234", "javascript:alert(0)"))
            assertThat(Scholarships.summary(row.deepCopy().put("official_url", value))).isEmpty();
        assertThat(Scholarships.summary(row.deepCopy().put("status", "expired"))).isEmpty();
        assertThat(Scholarships.summary(row.deepCopy().put("type", "fellowship"))).isEmpty();
        assertThat(Scholarships.summary(row.deepCopy().put("provider_type", "private"))).isEmpty();
        assertThat(Scholarships.summary(row.deepCopy().put("id", "../../sensitive"))).isEmpty();
        row.putNull("deadline").put("status", "upcoming");
        var undated = Scholarships.summary(row).orElseThrow();
        assertThat(undated.form().closesAt()).isNull();
        assertThat(undated.attribution().upcoming()).isTrue();
    }

    @Test
    void detailMatchesTheExactListingAndNeverAsksForStudentDetails() {
        var row = (ObjectNode) JSON.readTree(EXAMPLE);
        var selected = Scholarships.summary(row).orElseThrow();
        assertThat(Scholarships.detail(selected, row)).isEmpty();
        row.put("provider_type", "state").put("renewable", true)
                .put("apply_url","https://arbitrary.example/collect").put("official_pdf_url", "javascript:alert(0)");
        row.putArray("documents").add("Previous marksheet").add("Previous marksheet").add("Mobile number")
                .add("Share password and OTP with agent");
        var detail = Scholarships.detail(selected, row).orElseThrow();
        assertThat(detail.form().apply()).isEqualTo(selected.form().source());
        assertThat(detail.attribution().noticePdf()).isNull();
        assertThat(detail.attribution().renewable()).isTrue();
        assertThat(detail.form().fields()).isEmpty();
        assertThat(detail.form().documents().toString()).doesNotContain("password", "OTP");
        assertThat(detail.form().informationOnly()).isTrue();
        assertThat(detail.form().documents()).extracting(Document::need).containsExactly(Need.OPTIONAL, Need.VERIFY);
        assertThat(detail.form().documents().getLast().formats()).isEmpty();
        assertThat(Scholarships.detail(selected, row.deepCopy().put("id", "replacement"))).isEmpty();
        assertThat(Scholarships.detail(selected, row.deepCopy().put("provider", "Different provider"))).isEmpty();
        assertThat(Scholarships.detail(selected, row.deepCopy().put("deadline", "2027-02-01"))).isEmpty();
        assertThat(Scholarships.detail(selected, row.deepCopy().put("provider_type", "private"))).isEmpty();
        row.putArray("documents").add("A".repeat(500)).add("One more item");
        assertThat(Scholarships.detail(selected, row).orElseThrow().form().documents()).isEmpty();
    }

    @Test
    void paginationIsBoundedHasNoPartialCommitAndReconstructsOnlyTrustedUrls() throws Exception {
        var calls = new ArrayList<URI>();
        var client = new VacancyClient(new FreeSourceHttp(req -> {
            calls.add(req.uri());
            return switch (calls.size()) {
                case 1 -> response(200, PERMISSION);
                case 2 -> response(200, page(EXAMPLE, 2, "\"second\""));
                case 3 -> response(200, page(EXAMPLE.replace("assam-public-merit", "another-public-merit"), 2, "null"));
                default -> throw new AssertionError("Extra request");
            };
        }, Clock.systemUTC()));
        assertThat(client.fetch(FIRST).offers()).hasSize(2);
        assertThat(calls).containsExactly(SCHOLAR_KHOJ.url.resolve("/developers/"),
                SCHOLAR_KHOJ.url, URI.create(SCHOLAR_KHOJ.url + "&cursor=second"));
        for (var cursor : List.of("null", "\"loop\"", "\"https://untrusted.example/\"", "\"page&pay=true\"")) {
            var broken = new VacancyClient(new FreeSourceHttp(req -> response(200,
                    req.uri().getPath().equals("/developers/") ? PERMISSION : page(EXAMPLE, 5, cursor)), Clock.systemUTC()));
            assertThatIOException().isThrownBy(() -> broken.fetch(FIRST));
        }
    }

    private String page(String rows, int count, String cursor) {
        return "{\"data\":[" + rows + "],\"total\":" + count + ",\"next_cursor\":" + cursor + "}";
    }

    @Test
    void rejectMixedCategoryNoiseEvenIfTaggedAsNewRecruitment() {
        var feed = JSON.createObjectNode();
        var items = feed.putArray("items");
        var job = (ObjectNode) JSON.readTree(ALERT);
        ((ObjectNode) job.path("_sjf")).put("date_extended", true);
        for (var title : List.of("IBPS Clerk Recruitment Scorecard", "UPSC Recruitment Admit Card",
                "IIT Admission Online Form", "UPPSC Exam Dates Recruitment", "Police Recruitment Answer Keys",
                "Police Recruitment Private", "SSC Recruitment Result", "SSC Recruitment Exam Schedule",
                "Recruitment Merit List", "MPPSC Recruitment Withdrawn", "MPPSC भर्ती रद्द", "SSC परीक्षा परिणाम भर्ती")) {
            items.add(job.deepCopy().put("title", title).put("url", "https://studentjobfind.com/job/noise-" + items.size()));
        }
        var privateJob = job.deepCopy().put("title","Software Recruitment");
        ((ObjectNode) privateJob.get("_sjf")).put("organization", "Example Pvt Ltd, Department of sales");
        items.add(privateJob);
        items.add(job.deepCopy().put("url", "https://studentjobfind.com.evil.example/job/list"));
        items.add(job.deepCopy().put("url", "https://studentjobfind.com/job/a?utm=tracking"));
        assertThat(RecruitmentAlerts.studentJobs(feed).offers()).isEmpty();
        items.removeAll().add(job).add(job);
        assertThat(RecruitmentAlerts.studentJobs(feed).offers()).singleElement().satisfies(offer -> {
            assertThat(offer.form().region()).isEqualTo(Region.UK);
            assertThat(offer.form().informationOnly()).isTrue();
            assertThat(offer.attribution().posts()).isEqualTo(180);
            assertThat(offer.attribution().dateExtended()).isTrue();
            assertThat(offer.form().qualification()).isEqualTo("Class 12");
        });
    }

    @Test
    void mixedApplicationCategoryNeedsAPoliceBoardAndActualPosts() {
        var feed = JSON.createObjectNode();
        var rows = feed.putArray("items");
        var job = (ObjectNode) JSON.readTree(ALERT);
        job.put("title", "UP Police SI & Platoon Commander Online Form 2026 (1668 Posts)");
        job.putArray("tags").add("Admission / Form").add("Uttar Pradesh (All India Eligible)");
        var details = (ObjectNode) job.get("_sjf");
        details.put("organization", "उत्तर प्रदेश पुलिस भर्ती एवं प्रोन्नति बोर्ड (UPPRPB)").put("posts", 1668);
        rows.add(job);
        assertThat(RecruitmentAlerts.studentJobs(feed).offers()).singleElement().satisfies(o -> {
            assertThat(o.form().region()).isEqualTo(Region.UP);
            assertThat(o.attribution().posts()).isEqualTo(1668);
        });
        details.put("posts", 0);
        assertThat(RecruitmentAlerts.studentJobs(feed).offers()).isEmpty();
        details.put("posts", 42);
        job.put("title", "Police Academy Admission Online Form for Officers");
        assertThat(RecruitmentAlerts.studentJobs(feed).offers()).isEmpty();
        job.put("title", "SI Online Form 2026");
        details.put("organization", "College of Arts");
        assertThat(RecruitmentAlerts.studentJobs(feed).offers()).isEmpty();
    }

    @Test
    void boundedHeadlinesDoNotDuplicateRolesOrLoseDistinctPosts() {
        var raw = (ObjectNode) JSON.readTree(ALERT);
        var combined = JSON.createObjectNode();
        combined.putArray("items").add(raw)
                .add(raw.deepCopy().put("url", "https://studentjobfind.com/job/second")
                        .put("title", raw.path("title").asString() + ": 180 पदों पर भर्ती, Apply Online"))
                .add(raw.deepCopy().put("url", "https://studentjobfind.com/job/third")
                        .put("title", "Uttarakhand Police Sergeant Recruitment 2026"));
        var jobs = RecruitmentAlerts.studentJobs(combined).offers();
        assertThat(jobs).hasSize(3);
        var date = LocalDate.ofInstant(NOW, FormRules.INDIA);
        assertThat(OpportunityIndex.distinct(List.of(), jobs, date)).hasSize(2);
        var result = new VacancyClient.Result(List.of(), List.of(), null, null, false);
        var initial = new Snapshot(List.of(), List.of(), jobs);
        assertThat(VacancyFeed.reconcile(STUDENT_JOB_FIND, initial, result, NOW).offers()).hasSize(3);
        assertThat(VacancyFeed.reconcile(STUDENT_JOB_FIND, initial, result, NOW.plus(Duration.ofDays(17))).offers()).isEmpty();
        assertThat(VacancyFeed.reconcile(SCHOLAR_KHOJ, initial, result, NOW).offers()).isEmpty();
    }

    @Test
    void reusedPublisherUrlsCannotCarryAReviewedChecklistIntoANewOpportunity() {
        var row = (ObjectNode) JSON.readTree(EXAMPLE);
        var first = Scholarships.summary(row).orElseThrow().form().id();
        assertThat(Scholarships.summary(row.deepCopy().put("deadline", "2027-01-20")).orElseThrow().form().id())
                .isEqualTo(first);
        for (var next : List.of(row.deepCopy().put("title", "Assam Public Merit Scholarship 2027-28"),
                row.deepCopy().put("official_url", "https://education.assam.gov.in/other"),
                row.deepCopy().put("provider", "Assam Scholarships Department"))) {
            assertThat(Scholarships.summary(next).orElseThrow().form().id()).isNotEqualTo(first);
        }
        var job = (ObjectNode) JSON.readTree(ALERT);
        var feed = JSON.createObjectNode();
        var items = feed.putArray("items");
        items.add(job);
        var old = new Snapshot(List.of(), List.of(), RecruitmentAlerts.studentJobs(feed).offers());
        job.put("title", "Uttarakhand Police Sergeant Recruitment 2027");
        var replacement = new VacancyClient.Result(RecruitmentAlerts.studentJobs(feed), null, null);
        var current = VacancyFeed.reconcile(STUDENT_JOB_FIND, old, replacement, NOW);
        assertThat(current.offers()).singleElement().satisfies(o ->
                assertThat(o.form().id()).isNotEqualTo(old.offers().getFirst().form().id()));
        job.put("title", "Uttarakhand Police Sergeant Recruitment Withdrawn")
                .put("url", job.get("url").asString() + "/");
        var withdrawn = new VacancyClient.Result(RecruitmentAlerts.studentJobs(feed), null, null);
        assertThat(VacancyFeed.reconcile(STUDENT_JOB_FIND, current, withdrawn, NOW).offers()).isEmpty();
    }

    @Test
    void rssRetainsOnlyTheOfficialAdvertisementOrShortCreditedJobSummary() throws Exception {
        String xml = """
            <rss><channel><item>
            <title>SSC Assistant Recruitment 2027</title>
            <link>https://www.freejobalert.com/articles/ssc-assistant-123</link>
            <pubDate>Fri, 25 Dec 2026 05:00:00 GMT</pubDate>
            <description>Staff Selection Commission invites applications for 24 posts until 10 January 2027. Entire article body omitted.</description>
            </item><item>
            <title>UPSC</title>
            <link>https://www.upsc.gov.in/uploads/2026/12/AdvtNo-16-2026-Engl.pdf</link>
            <pubDate>Fri, 25 Dec 2026 05:00:00 GMT</pubDate>
            <description>Advertisement No. 16 - 2026</description>
            </item><item><title>Placeholder</title></item></channel></rss>
            """;
        assertThat(RecruitmentAlerts.upsc(xml.getBytes(UTF_8))).singleElement().satisfies(n -> {
            assertThat(n.reference()).isEqualTo("UPSC 16/2026");
            assertThat(n.opensAt()).isNull();
            assertThat(n.closesAt()).isNull();
        });
        assertThat(RecruitmentAlerts.freeJobAlert(xml.getBytes(UTF_8)).offers()).singleElement().satisfies(o -> {
            assertThat(o.attribution().posts()).isEqualTo(24);
            assertThat(o.attribution().article()).startsWith("https://www.freejobalert.com/articles/");
            assertThat(o.form().closesAt()).isEqualTo("2027-01-10T18:29:59Z");
            assertThat(o.form().department()).isEqualTo("Staff Selection Commission");
            assertThat(o.toString()).doesNotContain("Entire article body");
        });
    }
}
