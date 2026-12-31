package me.chetqn.printdrop.service;

import java.time.*;
import java.time.format.*;
import java.util.*;
import java.util.regex.Pattern;
import me.chetqn.printdrop.entity.Form.*;
import me.chetqn.printdrop.entity.Vacancy.*;
import org.jsoup.Jsoup;
import org.w3c.dom.Element;
import tools.jackson.databind.JsonNode;

import static me.chetqn.printdrop.entity.Vacancy.Source.*;
import static me.chetqn.printdrop.service.FormRules.INDIA;
import static me.chetqn.printdrop.service.Scholarships.*;
import static me.chetqn.printdrop.service.VacancyParser.*;

/** Conservative discovery. A publisher's job article is never an official application portal. */
final class RecruitmentAlerts {
    private RecruitmentAlerts() {}
    private static final Pattern PRIVATE = Pattern.compile("(?i)\\b(private|pvt|off[ -]campus)\\b|निजी");
    private static final Pattern EXCLUDED = Pattern.compile(
            "(?i)\\b(private|pvt|admissions?|scholarships?|courses?|results?|merit list|shortlist\\w*|"
            + "answer keys?|cut[ -]?off|score[ -]?cards?|syllabus|admit cards?|call letters?|exam city|"
            + "exam dates?|exam schedule|interview schedule|previous (?:year )?papers?|cancell?ed|cancellation|withdrawn|"
            + "job fair|rojgaar mela|walk[ -]?in|tender|internships?)\\b|प्रवेश पत्र|निजी|परिणाम|एडमिट कार्ड|"
            + "उत्तर कुंजी|मेरिट लिस्ट|रिजल्ट|रद्द|स्थगित|दाखिला|काउंसलिंग");
    private static final Pattern HIRING = Pattern.compile(
            "(?i)\\b(recruitment|apprentices?|vacanc(?:y|ies)|apply online|online form|bharti|posts?)\\b|भर्ती");
    private static final Pattern GOVERNMENT = Pattern.compile(
            "(?i)\\b(government of|district (?:commissioner|court|collector|administration|hospital)|"
            + "public service commission|subordinate service[s]? selection|staff selection|municipal (?:corporation|council)|"
            + "supreme court|high court|national health mission|state police|indian (?:army|air force|navy|railways?|coast guard)|"
            + "ministry of|railway recruitment|railways|union territory|[a-z]{1,4}psc|uksssc|upsssc|upprpb|esic|dsssb|"
            + "ssc|rrb|rpf|drdo|isro|barc|aiims|iit|iiit|nit|csir|icar|icmr|bsf|cisf|crpf|igrua|"
            + "kvs|nvs|nhm|ongc|bhel|ntpc|gail|india post|ippb|grid[ -]india|grid controller of india|lic of india|reserve bank of india|"
            + "state bank of india|bank of baroda|canara bank|bank of india|punjab national bank|ibps)\\b");
    private static final Pattern GOV_DOMAIN = Pattern.compile("(?i)\\b[a-z0-9.-]+\\.(?:nic|gov)\\.in(?:\\s|[.,](?:\\s|$)|/|$)");
    private static final Pattern EMPLOYER = Pattern.compile("^(.{2,115}?) (?:has |have |invites |is (?:inviting|conducting) )");
    private static final Pattern POSTS = Pattern.compile("(?i)\\b(?:for |of )?([1-9][0-9]{0,5}) (?:vacancies|posts)\\b");
    private static final Pattern LAST = Pattern.compile(
            "(?i)\\b(?:till|until|by|up to|last date (?:is|of)|from \\d{1,2} [a-z]+ \\d{4} to) (\\d{1,2} [a-z]+ \\d{4})\\b");
    private static final DateTimeFormatter DATE = new DateTimeFormatterBuilder().parseCaseInsensitive()
            .appendPattern("d MMMM uuuu").toFormatter(Locale.ENGLISH).withResolverStyle(ResolverStyle.STRICT);
    private static final Pattern UPSC_AD = Pattern.compile("Advertisement No\\. ([1-9][0-9]?) - (20[0-9]{2})");
    private static final Pattern QUALIFICATION = Pattern.compile("(?:योग्यता|Qualification)\\s*:\\s*([^।;]{2,340})");
    private static final Set<String> CATEGORIES = Set.of("Latest Vacancy", "Apprenticeship & Internships",
            "Government Jobs", "Railway Jobs", "Banking Jobs", "Defence Jobs");
    private static final Pattern POLICE_BOARD = Pattern.compile(
            "(?i)\\b(?:upprpb|police recruitment (?:and promotion )?board)\\b|पुलिस भर्ती (?:एवं प्रोन्नति )?बोर्ड");
    private static final Pattern POLICE_POST = Pattern.compile(
            "(?i)\\b(?:constable|sub[ -]?inspector|si|asi|commander|officer)\\b|आरक्षक|उप निरीक्षक");
    private static final Map<Region, Pattern> LOCATIONS = new EnumMap<>(Region.class);
    static {
        for (var region : Region.values()) {
            if (region != Region.CENTRAL && region != Region.OTHER)
                LOCATIONS.put(region, Pattern.compile("(?i)\\b" + Pattern.quote(region.label) + "\\b"));
        }
    }

    static List<Notice> upsc(byte[] bytes) throws Exception {
        var items = rssItems(bytes);
        var result = new LinkedHashMap<String, Notice>();
        for (int i = 0; i < items.getLength(); i++) {
            var item = (Element) items.item(i);
            String link = child(item, "link");
            var ad = UPSC_AD.matcher(child(item, "description"));
            if (!ad.matches() || !link.matches("https://www\\.upsc\\.gov\\.in/uploads/20\\d\\d/\\d\\d/AdvtNo-[a-zA-Z0-9_-]{1,150}\\.pdf"))
                continue;
            try {
                var day = ZonedDateTime.parse(child(item, "pubDate"), DateTimeFormatter.RFC_1123_DATE_TIME)
                        .withZoneSameInstant(INDIA).toLocalDate();
                String ref = "UPSC " + ad.group(1) + "/" + ad.group(2);
                result.putIfAbsent(link, new Notice(id("upsc-ad", ref), ref + " recruitment advertisement",
                        "Union Public Service Commission", ref, link, "https://upsconline.nic.in/",
                        null, null, false, day));
            } catch (DateTimeException ignored) {
                // Ignore empty duplicate rows and undated placeholders.
            }
        }
        return List.copyOf(result.values());
    }

    // A rolling feed can remove a job from the first page or explicitly replace it with a result.
    // Keep the observed links only for this refresh, so we can distinguish the two cases.
    record Articles(List<Offer> offers, Set<String> observed) {}

    static Articles studentJobs(JsonNode feed) {
        var items = feed.path("items");
        if (!items.isArray() || items.isEmpty() || items.size() > 200) throw new IllegalArgumentException("Invalid job feed");
        var result = new LinkedHashMap<String, Offer>();
        var observed = new HashSet<String>();
        for (var row : items) {
            var data = row.path("_sjf");
            String title = text(row, "title"), org = text(data, "organization"), link = text(row, "url");
            String category = row.at("/tags/0").asString("");
            if (!link.matches("https://studentjobfind\\.com/job/[a-zA-Z0-9_-]{1,320}/?")) continue;
            int posts = data.path("posts").asInt(0);
            // This publisher also files some police applications in a mixed admissions category.
            boolean policeForm = category.equals("Admission / Form") && posts > 0 && posts <= 1_000_000
                    && POLICE_BOARD.matcher(org).find() && POLICE_POST.matcher(title).find();
            if (!observed.add(articleKey(link)) || (!CATEGORIES.contains(category) && !policeForm)
                    || org.isBlank() || !governmentOpening(title, org)) continue;
            try {
                String place = row.at("/tags/1").asString("").replace("&", "and");
                var published = OffsetDateTime.parse(text(row, "date_published")).toInstant();
                var date = text(data, "last_date");
                var closes = date.isBlank() ? null : end(LocalDate.parse(date));
                var qualification = QUALIFICATION.matcher(text(row, "summary"));
                var offer = article(STUDENT_JOB_FIND, link, title, org, published, closes,
                        location(place + " " + org), qualification.find() ? qualification.group(1) : "",
                        posts > 0 && posts <= 1_000_000 ? posts : null, data.path("date_extended").asBoolean(false));
                result.putIfAbsent(offer.form().id(), offer);
            } catch (DateTimeException ignored) {
                // A malformed record cannot invent a deadline for a post.
            }
        }
        return new Articles(List.copyOf(result.values()), Set.copyOf(observed));
    }

    static Articles freeJobAlert(byte[] bytes) throws Exception {
        var items = rssItems(bytes);
        var result = new LinkedHashMap<String, Offer>();
        var observed = new HashSet<String>();
        for (int i = 0; i < items.getLength() && i < 200; i++) {
            var item = (Element) items.item(i);
            String title = clean(child(item, "title")), link = child(item, "link");
            if (!link.matches("https://www\\.freejobalert\\.com/articles/[a-zA-Z0-9_-]{1,420}/?")
                    || !observed.add(articleKey(link))) continue;
            var context = clean(Jsoup.parseBodyFragment(shorten(child(item, "description"), 1200)).text());
            if (!governmentOpening(title, context)) continue;
            try {
                var published = ZonedDateTime.parse(child(item, "pubDate"), DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
                var employer = EMPLOYER.matcher(context);
                String org = employer.find() ? employer.group(1) : "Government recruitment";
                var last = LAST.matcher(context);
                var closes = last.find() ? end(LocalDate.parse(last.group(1), DATE)) : null;
                var count = POSTS.matcher(context);
                var offer = article(FREE_JOB_ALERT, link, title, org, published, closes,
                        location(title + " " + org), "", count.find() ? Integer.parseInt(count.group(1)) : null, false);
                result.putIfAbsent(offer.form().id(), offer);
            } catch (DateTimeException ignored) {
                // The feed publication date is never used as an opening date.
            }
        }
        return new Articles(List.copyOf(result.values()), Set.copyOf(observed));
    }

    // Article bodies and third-party download links never leave this adapter.
    static List<Lead> indGovtJobs(JsonNode root) {
        var items = root.at("/feed/entry");
        if (!items.isArray() || items.isEmpty() || items.size() > 50) throw new IllegalArgumentException("Invalid job feed");
        var result = new LinkedHashMap<String, Lead>();
        for (var item : items) {
            String title = text(item.path("title"), "$t");
            if (title.length() > 240 || EXCLUDED.matcher(title).find() || !HIRING.matcher(title).find()) continue;
            for (var link : item.path("link").values()) {
                String href = text(link, "href");
                if (!"alternate".equals(text(link, "rel"))
                        || !href.matches("https://www\\.indgovtjobs\\.in/20\\d\\d/\\d\\d/[a-zA-Z0-9_-]+\\.html")) continue;
                try {
                    result.putIfAbsent(href, new Lead(title, href, OffsetDateTime.parse(text(item.path("published"), "$t")).toInstant()));
                } catch (DateTimeException ignored) { /* Invalid article timestamp. */ }
            }
        }
        return List.copyOf(result.values());
    }

    private static boolean governmentOpening(String title, String details) {
        if (title.isBlank() || title.length() > 350 || EXCLUDED.matcher(title).find() || PRIVATE.matcher(details).find()
                || !HIRING.matcher(title).find()) return false;
        return GOVERNMENT.matcher(title).find() || GOVERNMENT.matcher(details).find()
                || POLICE_BOARD.matcher(details).find() || GOV_DOMAIN.matcher(details).find();
    }

    private static Region location(String text) {
        if (text.startsWith("All India")) return Region.CENTRAL;
        for (var entry : LOCATIONS.entrySet()) if (entry.getValue().matcher(text).find()) return entry.getKey();
        return text.matches("(?i).*\\b(UPSC|Indian (Army|Navy|Air Force)|Railway Recruitment Board|SSC|IBPS|India Post)\\b.*")
                ? Region.CENTRAL : Region.OTHER;
    }

    static String articleKey(String link) {
        return link.endsWith("/") ? link.substring(0, link.length() - 1) : link;
    }

    private static Offer article(Source source, String link, String title, String department, Instant published,
                                 Instant closes, Region region, String qualification, Integer posts, boolean extended) {
        var reference = id("news", String.join("|", articleKey(link), title, department));
        var form = new Definition(reference, Kind.VACANCY, region, shorten(title, 120), shorten(department, 120),
                null, null, qualification.isBlank() ? "Check eligibility in the department notice." : qualification,
                "Check the department's notification and current dates before applying.", link, link,
                LocalDate.ofInstant(published, INDIA), null, closes, true, null,
                "Check the official notice for fees.", List.of(), List.of());
        return new Offer(form, new Attribution(source, link, null, List.of(region), List.of(), null, null, posts,
                false, null, extended));
    }
}
