package me.chetqn.printdrop.entity;

import java.net.URI;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class Vacancy {
    private Vacancy() {}

    public enum Source {
        MPONLINE("MPOnline", "https://iforms.mponline.gov.in/", Form.Region.MP),
        MPESB("MPESB", "https://esb.mp.gov.in/student_dashboard.htm", Form.Region.MP),
        MPPSC("MPPSC", "https://mppsc.mp.gov.in/", Form.Region.MP),
        UPSC("UPSC exams", "https://www.upsc.gov.in/active-examinations/", Form.Region.CENTRAL),
        DRDO("DRDO", "https://www.drdo.gov.in/drdo/offerings/vacancies", Form.Region.CENTRAL),
        UPSC_ADS("UPSC recruitment", "https://www.upsc.gov.in/rss-feed/", Form.Region.CENTRAL),
        STUDENT_JOB_FIND("Student Job Find", "https://studentjobfind.com/feeds/latest-jobs.json", null),
        FREE_JOB_ALERT("FreeJobAlert", "https://www.freejobalert.com/feed/", null),
        SCHOLAR_KHOJ("ScholarKhoj", "https://scholarkhoj.com/api/v1/scholarships?status=current&limit=50", null),
        IND_GOVT_JOBS("IndGovtJobs", "https://www.indgovtjobs.in/feeds/posts/default?alt=json&max-results=25", null),
        SARKARIMAP("SarkariMap", "https://sarkarimap.org/rss.xml", null);

        public final String label;
        public final URI url;
        public final Form.Region region;

        Source(String label, String url, Form.Region region) {
            this.label = label;
            this.url = URI.create(url);
            this.region = region;
        }

        public boolean leadsOnly() { return this == SARKARIMAP || this == IND_GOVT_JOBS; }
        public boolean official() { return region != null; }
    }

    // A notice can cover several posts. A publisher's exam date is never an application opening date.
    public record Notice(String id, String title, String department, String reference, String link,
                         String apply, Instant opensAt, Instant closesAt, boolean withdrawn, LocalDate announcedOn) {}
    public record Item(Notice notice, LocalDate firstSeen, LocalDate changedOn, int misses) {
        public Item(Notice notice, LocalDate today, int misses) {
            this(notice, today, today, misses);
        }

        public boolean paused() { return notice.withdrawn() || misses >= 2; }
    }
    public record Lead(String title, String link, Instant published) {}
    // Syndicated articles and scholarship guides are separate from an official or shop-reviewed notice.
    public record Attribution(Source source, String article, String externalId, List<Form.Region> areas,
                              List<String> levels, String amount, String noticePdf, Integer posts, boolean upcoming,
                              Boolean renewable, boolean dateExtended) {}
    public record Offer(Form.Definition form, Attribution attribution) {}
    public record Snapshot(List<Item> items, List<Lead> leads, List<Offer> offers) {
        public Snapshot(List<Item> items, List<Lead> leads) { this(items, leads, List.of()); }
        public static final Snapshot EMPTY = new Snapshot(List.of(), List.of());
    }

    public enum Stop { PAYMENT, ACCESS, TERMS, REDIRECT }
    public record Status(String label, Instant checkedAt, Instant nextCheck, boolean stale, Stop stopped,
                         boolean leadsOnly) {}
    public record Updates(boolean enabled, List<Status> sources) {}
}
