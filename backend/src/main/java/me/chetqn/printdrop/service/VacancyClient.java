package me.chetqn.printdrop.service;

import java.io.IOException;
import java.net.URI;
import java.util.*;
import me.chetqn.printdrop.entity.Vacancy.*;
import me.chetqn.printdrop.repository.VacancyRepository.State;
import org.springframework.stereotype.Component;

import static me.chetqn.printdrop.entity.Vacancy.Source.*;

@Component
public class VacancyClient implements AutoCloseable {
    private final FreeSourceHttp http;

    public VacancyClient() { this(new FreeSourceHttp()); }
    VacancyClient(FreeSourceHttp http) { this.http = http; }

    @Override
    public void close() throws IOException { http.close(); }

    public record Result(List<Notice> notices, List<Lead> leads, String etag, String modified, boolean unchanged,
                         List<Offer> offers, Set<String> observedArticles) {
        public Result(List<Notice> notices, List<Lead> leads, String etag, String modified, boolean unchanged) {
            this(notices, leads, etag, modified, unchanged, List.of(), Set.of());
        }
        Result(RecruitmentAlerts.Articles articles, String etag, String modified) {
            this(List.of(), List.of(), etag, modified, false, articles.offers(), articles.observed());
        }
    }

    public Result fetch(State state) throws Exception {
        var source = state.source();
        http.checkTerms(source);
        if (source == SCHOLAR_KHOJ) return scholarships();
        var accept = switch (source) {
            case STUDENT_JOB_FIND, IND_GOVT_JOBS -> "application/json";
            case UPSC_ADS, SARKARIMAP, FREE_JOB_ALERT -> "application/rss+xml, application/xml, text/xml";
            default -> "text/html";
        };
        // The first page's ETag cannot validate later pages.
        State conditional = source != DRDO && state.revision() > 0 ? state : null;
        var notices = new ArrayList<Notice>();
        for (int i = 0; i < 4; i++) {
            var url = i == 0 ? source.url : URI.create(source.url + "?page=" + i);
            var response = http.get(source, url, accept, conditional);
            if (response.unchanged()) return new Result(List.of(), List.of(), state.etag(), state.lastModified(), true);
            var bytes = response.body();
            var tag = response.etag();
            var modified = response.modified();
            switch (source) {
                case STUDENT_JOB_FIND -> {
                    return new Result(RecruitmentAlerts.studentJobs(response.json()), tag, modified);
                }
                case IND_GOVT_JOBS -> {
                    return new Result(List.of(), RecruitmentAlerts.indGovtJobs(response.json()), tag, modified, false);
                }
                case FREE_JOB_ALERT -> {
                    return new Result(RecruitmentAlerts.freeJobAlert(bytes), tag, modified);
                }
                case UPSC_ADS -> {
                    return new Result(RecruitmentAlerts.upsc(bytes), List.of(), tag, modified, false);
                }
                default -> {
                    var page = VacancyParser.parse(source, bytes);
                    notices.addAll(page.notices());
                    if (!page.more()) {
                        if (source.official() && notices.isEmpty()) throw new IOException("No recognisable notices");
                        return new Result(List.copyOf(notices), page.leads(), tag, modified, false);
                    }
                }
            }
        }
        throw new IOException("Incomplete vacancy pages");
    }

    private Result scholarships() throws Exception {
        var offers = new LinkedHashMap<String, Offer>();
        var cursor = new HashSet<String>();
        var url = SCHOLAR_KHOJ.url;
        int rows = 0;
        for (int page = 0; page < 12; page++) {
            var response = http.get(SCHOLAR_KHOJ, url, "application/json", null);
            var result = response.json();
            var data = result.path("data");
            if (!data.isArray() || data.size() > 50 || !result.path("total").isNumber())
                throw new IOException("Invalid scholarship page");
            rows += data.size();
            for (var row : data) {
                try {
                    Scholarships.summary(row).ifPresent(offer -> offers.putIfAbsent(offer.form().id(), offer));
                } catch (java.time.DateTimeException ignored) {
                    // Do not guess a missing verification date or malformed deadline.
                }
            }
            if (!result.hasNonNull("next_cursor")) {
                if (rows != result.get("total").asInt()) throw new IOException("Incomplete scholarship page");
                return new Result(List.of(), List.of(), null, null, false, List.copyOf(offers.values()), Set.of());
            }
            var next = result.get("next_cursor").asString("");
            if (!next.matches("[a-zA-Z0-9_-]{1,90}") || !cursor.add(next)) throw new IOException("Invalid cursor");
            url = URI.create(SCHOLAR_KHOJ.url + "&cursor=" + next);
        }
        throw new IOException("Too many scholarship pages");
    }

    Optional<Offer> details(Offer selected) throws Exception {
        var id = selected.attribution().externalId();
        if (selected.attribution().source() != SCHOLAR_KHOJ || id == null || !id.matches("[a-z0-9][a-z0-9-]{0,179}"))
            throw new IllegalArgumentException("Unknown scholarship");
        var url = SCHOLAR_KHOJ.url.resolve("/api/v1/scholarships/" + id);
        var response = http.get(SCHOLAR_KHOJ, url, "application/json", null);
        return Scholarships.detail(selected, response.json().path("data"));
    }
}
