package me.chetqn.printdrop.service;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import me.chetqn.printdrop.entity.Vacancy.*;
import org.junit.jupiter.api.Test;

import static me.chetqn.printdrop.entity.Vacancy.Source.*;
import static org.assertj.core.api.Assertions.*;

class VacancyParserTest {
    private static final Instant NOW = Instant.parse("2026-12-25T05:30:00Z");
    private static final String MP = """
            <table><thead><tr><th></th><th colspan=6>MP Roads</th></tr></thead>
            <tr><td>293</td><td>Recruitment for various posts</td>
            <td><a href='/Form/ViewDocs?rt=RuleBooks/293'>RuleBook</a></td><td><table>
              <tr><td>Choice Filling</td><td>30/11/2026</td><td>21/02/2027</td><td>Apply</td></tr>
              <tr><td>Application Form</td><td>04/12/2026</td><td>03/01/2027</td>
              <td><a href='/Form/Main?examId=Ycn+X/3=='>Apply</a></td></tr>
              <tr><td>Pay Unpaid/Receipt</td><td>30/11/2026</td><td>01/04/2027</td><td>Apply</td></tr>
            </table></td></tr></table>
            """;
    private static final String ESB = """
            <div data-type=recruitment><table><tbody><tr><td class=exam-name>Police 2026</td>
              <td><a href='Rulebooks/RB_2026/Police_Test.pdf'>Rulebook</a></td>
              <td data-label='Schedule Dates'><span class=badge-date>Start: 12/12/2026</span>
              <span class=badge-date>End: 24/12/2026 (Revised: 28/12/2026, 30/12/2026)</span>
              <span class=badge-date>Rectification: 01/01/2027</span></td>
            </tr></tbody></table></div>
            """;
    private static final String UPSC_TABLE = """
            <table><tr class='exam-table-row clickable-row'>
              <td><a href='/active-examinations/engineering-2027/'>Engineering Services</a></td>
              <td>04/2027</td><td>11 Apr 2027</td><td>5 Jan 2027, 06:00 PM</td>
            </tr></table>
            """;
    private static final String DRDO_CARD = """
            <div class=vacanciess-box-content><div class=vacanciess-title>Lab invites applications for JRF</div>
            <div class=vacanciess-advertisment-no-content>LAB/11/2026</div>
            <div class=vacanciess-start-date-content>20/12/2026</div>
            <div class=vacanciess-due-date-content>07/01/2027</div>
            <div class=vacanciess-view-node>
            <a href='http://www.drdo.gov.in/drdo/en/offerings/vacancies/lab-jrf'>View</a></div></div>
            """;

    private static VacancyParser.Page parse(Source source, String page) throws Exception {
        return VacancyParser.parse(source, page.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void onlyTheApplicationRowControlsIntakeAndDateOnlyMeansEndOfDayIndia() throws Exception {
        var page = parse(MPONLINE, "<base href='https://example.org/'>" + MP);
        assertThat(page.notices()).singleElement().satisfies(n -> {
            assertThat(n.id()).isEqualTo("auto-mp-293");
            assertThat(n.department()).isEqualTo("MP Roads");
            assertThat(n.opensAt()).isEqualTo("2026-12-03T18:30:00Z");
            assertThat(n.closesAt()).isEqualTo("2027-01-03T18:29:59Z");
            assertThat(n.apply()).isEqualTo("https://iforms.mponline.gov.in/Form/Main?examId=Ycn+X/3==");
        });
        assertThat(parse(MPONLINE, MP.replace("Application Form","Application Status")).notices()).isEmpty();
        assertThat(parse(MPONLINE, MP.replace("Recruitment", "Results")).notices()).isEmpty();
        assertThat(parse(MPONLINE, MP.replace("Recruitment", "College admission")).notices()).isEmpty();
        assertThat(parse(MPONLINE, MP.replace("Recruitment", "Scholarship")).notices()).isEmpty();
        assertThat(parse(MPONLINE, MP.replace("03/01/2027","31/02/2027")).notices()).isEmpty();
        assertThat(parse(MPONLINE, MP.replace("/Form/Main","//example.org/Form/Main")).notices()).isEmpty();
        assertThat(parse(MPONLINE, MP.replace("RuleBooks/293","RuleBooks/294")).notices()).isEmpty();
        assertThat(parse(MPONLINE, MP.replace("04/12/2026","04/12/2027")).notices()).isEmpty();
    }

    @Test
    void onlyGeneralEsbRevisionsCanExtendTheRecruitmentPeriod() throws Exception {
        var page = parse(MPESB, ESB + ESB.replace("recruitment","entrance"));
        assertThat(page.notices()).singleElement().satisfies(n -> {
            assertThat(n.closesAt()).isEqualTo("2026-12-30T18:29:59Z");
            assertThat(n.link()).isEqualTo("https://esb.mp.gov.in/Rulebooks/RB_2026/Police_Test.pdf");
        });
        assertThat(parse(MPESB, ESB.replace("Revised:", "Court Case:")).notices()).isEmpty();
    }

    @Test
    void mppscPublicationDateCannotOpenApplicationsOrStandInForTheDeadline() throws Exception {
        String ad = """
                <div class="div-scroll eventlist">
                  <a href="uploads/advertisement/Advt_State_Forest_Service_Examination_2027_Dated_24_12_2026.pdf">
                  Recruitment Advertisement for State Forest Service Examination 2027 (Adv No.16/2026)  Dated 24/12/2026</a>
                </div>
                """;
        var page = parse(MPPSC, ad + ad.replace("Recruitment Advertisement", "Result")
                + ad.replace("24/12/2026", "31/02/2026") + ad.replace("uploads/", "https://example.org/uploads/")
                + ad.replace("Advt_State", "Advt_../State") + ad.replace("16/2026", "16/2025"));
        assertThat(page.notices()).singleElement().satisfies(n -> {
            assertThat(n.link()).startsWith("https://mppsc.mp.gov.in/uploads/advertisement/");
            assertThat(n.reference()).isEqualTo("16/2026");
            assertThat(n.announcedOn()).isEqualTo("2026-12-24");
            assertThat(n.opensAt()).isNull();
            assertThat(n.closesAt()).isNull();
        });
        assertThat(parse(MPPSC, ad.replace("Adv No.", "Advt. No./")).notices()).isEqualTo(page.notices());
        var announced = new VacancyClient.Result(page.notices(), List.of(), null, null, false);
        var before = VacancyFeed.reconcile(MPPSC, Snapshot.EMPTY, announced, NOW);
        assertThat(before.items()).hasSize(1);
        assertThat(VacancyFeed.reconcile(MPPSC, before, announced, NOW.plusSeconds(91 * 86400)).items()).isEmpty();
    }

    @Test
    void upscDeadlineRetainsExactTimeAndNeverUsesTheExamAsOpening() throws Exception {
        var n = parse(UPSC, UPSC_TABLE).notices().getFirst();
        assertThat(n.opensAt()).isNull();
        assertThat(n.closesAt()).isEqualTo("2027-01-05T12:30:00Z");
        assertThat(n.reference()).isEqualTo("04/2027");
        var extended = parse(UPSC, UPSC_TABLE.replace("5 Jan", "7 Jan")).notices().getFirst();
        assertThat(extended.id()).isEqualTo(n.id());
        assertThat(parse(UPSC, UPSC_TABLE.replace("5 Jan 2027, 06:00 PM","NA")).notices()).isEmpty();
        assertThat(parse(UPSC, UPSC_TABLE.replace("/active-examinations/", "//other.gov.in/")).notices()).isEmpty();
    }

    @Test
    void aDifferentAdvertisementOnTheSamePageImmediatelyPausesTheOldOne() throws Exception {
        var old = parse(UPSC, UPSC_TABLE).notices();
        var next = parse(UPSC, UPSC_TABLE.replace("04/2027", "05/2027")).notices();
        var before = VacancyFeed.reconcile(UPSC, Snapshot.EMPTY,
                new VacancyClient.Result(old, List.of(), null, null, false), NOW);
        var changed = VacancyFeed.reconcile(UPSC, before,
                new VacancyClient.Result(next, List.of(), null, null, false), NOW);
        assertThat(changed.items()).hasSize(2);
        assertThat(changed.items()).filteredOn(Item::paused).extracting(Item::notice).containsExactlyElementsOf(old);
    }

    @Test
    void drdoRestrictsLinksAndFiltersResultsAndWalkIns() throws Exception {
        var page = parse(DRDO, DRDO_CARD + DRDO_CARD.replace("Lab invites","Result for lab invites") +
                DRDO_CARD.replace("for JRF", "for walk-in interview") + "<a rel=next href='https://example.org/'>Next</a>");
        assertThat(page.notices()).singleElement().satisfies(n -> {
            assertThat(n.link()).isEqualTo("https://www.drdo.gov.in/drdo/en/offerings/vacancies/lab-jrf");
            assertThat(n.apply()).isEqualTo(n.link());
        });
        assertThat(page.more()).isTrue();
        assertThat(parse(DRDO, DRDO_CARD.replace("www.drdo.gov.in","www.drdo.gov.in@example.org")).notices()).isEmpty();
    }

    @Test
    void onlyDatedDeduplicatedRecruitmentLeadsFromTheAllowedFeedAreKept() throws Exception {
        String item = """
                <item><title>Junior officer recruitment 2026</title>
                <link>https://sarkarimap.org/job/recruitment/</link>
                <pubDate>Thu, 24 Dec 2026 14:00:00 GMT</pubDate></item>
                """;
        var page = parse(SARKARIMAP, "<rss><channel>" + item + item.replace("recruitment/","recruitment")
                + item.replace("officer", "officer result").replace("/recruitment/", "/results/")
                + item.replace("officer", "officer admit card").replace("/recruitment/", "/exam/")
                + item.replace("sarkarimap.org", "example.org")
                + item.replace("recruitment/", "undated/").replace("Dec", "Bad") + "</channel></rss>");
        assertThat(page.notices()).isEmpty();
        assertThat(page.leads()).containsExactly(new Lead("Junior officer recruitment 2026",
                "https://sarkarimap.org/job/recruitment", Instant.parse("2026-12-24T14:00:00Z")));
    }

    @Test
    void refusesUnsafeXmlBlockedPagesAndOversizedBodies() {
        assertThatThrownBy(() -> parse(SARKARIMAP,
                "<!DOCTYPE x [<!ENTITY other SYSTEM 'file:///nonexistent'>]><rss>&other;</rss>"))
                .isInstanceOf(org.xml.sax.SAXParseException.class);
        assertThatThrownBy(() -> parse(UPSC, "<html>Please retry</html>")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> VacancyParser.parse(MPONLINE, new byte[VacancyParser.BYTE_LIMIT + 1]))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private static Snapshot refresh(Snapshot old, List<Notice> rows) {
        return VacancyFeed.reconcile(MPONLINE, old, new VacancyClient.Result(rows, List.of(), null, null, false), NOW);
    }

    @Test
    void repeatedRowsCollapseButConflictingCorrectionsRejectTheWholeRefresh() throws Exception {
        var n = parse(MPONLINE, MP).notices().getFirst();
        var later = parse(MPONLINE, MP.replace("03/01/2027", "05/01/2027")).notices().getFirst();
        var before = refresh(Snapshot.EMPTY, List.of(n, n));
        assertThat(before.items()).hasSize(1);
        assertThat(refresh(before, List.of(n))).isEqualTo(before);
        assertThatThrownBy(() -> refresh(before, List.of(n, later))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> refresh(before, List.of())).isInstanceOf(IllegalArgumentException.class);
        assertThat(refresh(before, List.of(later)).items()).singleElement().satisfies(i ->
                assertThat(i.notice().closesAt()).isEqualTo("2027-01-05T18:29:59Z"));
    }

    @Test
    void aLaterChangeCannotEraseAnEarlierImportAndClosedNoticesAgeOutEvenOn304() throws Exception {
        var n = parse(MPONLINE, MP).notices().getFirst();
        var before = refresh(Snapshot.EMPTY, List.of(n));
        var change = parse(MPONLINE, MP.replace("Recruitment", "Updated recruitment")).notices();
        var closed = VacancyFeed.reconcile(MPONLINE, before, new VacancyClient.Result(change, List.of(), null, null, false),
                n.closesAt().plusSeconds(120));
        assertThat(closed.items().getFirst().firstSeen()).isEqualTo("2026-12-25");
        assertThat(closed.items().getFirst().changedOn()).isEqualTo("2027-01-04");
        var unchanged = new VacancyClient.Result(List.of(), List.of(), null, null, true);
        assertThat(VacancyFeed.reconcile(MPONLINE, closed, unchanged, n.closesAt().plusSeconds(31 * 86400)).items())
                .isEmpty();
    }

    @Test
    void absenceNeedsTwoSuccessfulChecksButExplicitCancellationPausesImmediately() throws Exception {
        var n = parse(MPONLINE, MP).notices().getFirst();
        var other = parse(MPONLINE, MP.replace("293", "999")).notices().getFirst();
        var cancelled = parse(MPONLINE, MP.replace("Recruitment", "Cancelled recruitment")).notices().getFirst();
        var before = refresh(Snapshot.EMPTY, List.of(n));
        var once = refresh(before, List.of(other));
        assertThat(once.items().getFirst().paused()).isFalse();
        var twice = VacancyFeed.reconcile(MPONLINE, once, new VacancyClient.Result(List.of(), List.of(), "e", null, true), NOW);
        assertThat(twice.items().getFirst().paused()).isTrue();
        assertThat(refresh(twice, List.of(n, other)).items().getFirst().paused()).isFalse();
        assertThat(refresh(before, List.of(cancelled)).items().getFirst().paused()).isTrue();
    }
}
