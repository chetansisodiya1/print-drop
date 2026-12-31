package me.chetqn.printdrop.service;

import java.time.*;
import java.util.List;
import me.chetqn.printdrop.entity.Vacancy.*;
import me.chetqn.printdrop.repository.VacancyRepository;
import tools.jackson.databind.json.JsonMapper;

import static me.chetqn.printdrop.entity.Vacancy.Source.*;
import static org.mockito.Mockito.when;

/** Test-only publisher responses exercise the real adapters without network, credentials or student data. */
public final class PublicFeedFixtures {
    private PublicFeedFixtures() {}
    static final JsonMapper JSON = new JsonMapper();
    static final String SCHEME = """
            {
              "id":"assam-public-merit", "title":"Assam Public Merit Scholarship", "type":"scholarship",
              "provider":"Education Department, Government of Assam", "status":"open", "deadline":"%s",
              "last_verified":"%s", "amount":{"text":"₹5,000 per year"},
              "eligibility":{"states":["Assam"],"levels":["UG"],"categories":["All"],"gender":"All",
                             "other":"Check the current academic year with your college."},
              "official_url":"https://education.assam.gov.in/merit"
            }
            """;
    static final String JOB = """
            {
              "title":"Uttarakhand Police Constable Recruitment 2026",
              "url":"https://studentjobfind.com/job/police-constable",
              "date_published":"%s", "tags":["Latest Vacancy","Uttarakhand"],
              "_sjf":{"organization":"Uttarakhand State Police", "posts":180, "last_date":"%s"},
              "summary":"Qualification: Class 12; See current notice."
            }
            """;
    public static Offer seed(VacancyRepository repository, VacancyClient client, Instant now) throws Exception {
        var day = LocalDate.ofInstant(now, FormRules.INDIA);
        var summary = JSON.readTree(SCHEME.formatted(day.plusDays(10), day));
        var offer = Scholarships.summary(summary).orElseThrow();
        var copy = (tools.jackson.databind.node.ObjectNode) summary.deepCopy();
        copy.put("provider_type", "state").put("apply_url", "https://scholarships.gov.in/apply")
                .put("official_pdf_url", "https://education.assam.gov.in/merit.pdf");
        copy.putArray("documents").add("College enrolment certificate").add("Your active mobile number");
        when(client.details(offer)).thenReturn(Scholarships.detail(offer, copy));
        put(repository, SCHOLAR_KHOJ, List.of(offer), now);
        var posts = RecruitmentAlerts.studentJobs(JSON.readTree("{\"items\":[" +
                JOB.formatted(now, day.plusDays(5)) + "]}"));
        put(repository, STUDENT_JOB_FIND, posts.offers(), now);
        return offer;
    }
    private static void put(VacancyRepository repository, Source publisher, List<Offer> offers, Instant now) {
        var state = repository.states().stream().filter(s -> s.source() == publisher).findFirst().orElseThrow();
        var lease = repository.claim(state, now).orElseThrow();
        repository.complete(lease, now, now.plusSeconds(1800), null, null,
                new Snapshot(List.of(), List.of(), offers));
    }
    public static VacancyClient restricted() {
        return new VacancyClient(new FreeSourceHttp(req -> FreeSourceHttpTest.response(402, ""), Clock.systemUTC()));
    }
    public static void blockDetail(VacancyClient client, Offer offer) throws Exception {
        when(client.details(offer)).thenThrow(new FreeSourceHttp.StopSource(Stop.PAYMENT));
    }
}
