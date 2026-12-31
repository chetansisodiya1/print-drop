package me.chetqn.printdrop.service;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.*;
import java.util.regex.Pattern;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import me.chetqn.printdrop.entity.Vacancy.*;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.xml.sax.helpers.DefaultHandler;

import static me.chetqn.printdrop.entity.Vacancy.Source.*;
import static me.chetqn.printdrop.service.FormRules.INDIA;

/** Only parse fields whose meaning is known for this particular public page. */
final class VacancyParser {
    private VacancyParser() {}
    static final int BYTE_LIMIT = 1_048_576;
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd/MM/uuuu", Locale.ENGLISH)
            .withResolverStyle(ResolverStyle.STRICT);
    private static final DateTimeFormatter DEADLINE = DateTimeFormatter.ofPattern("d MMM uuuu, hh:mm a", Locale.ENGLISH)
            .withResolverStyle(ResolverStyle.STRICT);
    private static final Pattern REVISED = Pattern.compile(
            "(\\d{2}/\\d{2}/\\d{4})(?:\\s*\\(Revised:\\s*(?:\\d{2}/\\d{2}/\\d{4},\\s*)*(\\d{2}/\\d{2}/\\d{4})\\))?");
    private static final Pattern WITHDRAWN = Pattern.compile("(?i)\\b(cancelled|canceled|withdrawn|cancellation|suspended)\\b");
    private static final Pattern NOT_APPLICATION = Pattern.compile(
            "(?i)\\b(results?|answer keys?|admit cards?|call letters?|shortlisted|selected|waitlisted|"
            + "merit list|selection list|candidates? list|interview schedule|city intimation|corrigendum|"
            + "exam schedule|admissions?|counselling|scholarships?|tender|walk[ -]?in|expression of interest|eoi)\\b"
            + "|प्रवेश पत्र|छात्रवृत्ति|काउंसलिंग|परिणाम|उत्तर कुंजी");
    private static final Pattern OPENING = Pattern.compile(
            "(?i)\\b(recruitment|apply online|vacanc(?:y|ies)|invites? applications?|bharti|registration)\\b|भर्ती");
    private static final Pattern MPPSC_AD = Pattern.compile(
            "(?i)^Recruitment Advertisement for (.{1,250}) \\(Advt?\\.? No\\. ?/?(\\d{1,3}/\\d{4})\\),? Dated (\\d{2}/\\d{2}/\\d{4})$");

    record Page(List<Notice> notices, List<Lead> leads, boolean more) {}

    static Page parse(Source source, byte[] bytes) throws Exception {
        if (bytes.length == 0 || bytes.length > BYTE_LIMIT) throw new IllegalArgumentException("Invalid page size");
        if (source == SARKARIMAP) return new Page(List.of(), rss(bytes), false);
        // Never load subresources, execute page scripts or resolve links against a page-supplied <base>.
        var document = Jsoup.parse(new String(bytes, StandardCharsets.UTF_8));
        var result = new ArrayList<Notice>();
        var rows = document.select(switch (source) {
            case MPONLINE -> "tr";
            case UPSC -> "tr.exam-table-row";
            case MPESB -> "[data-type=recruitment] tbody tr";
            case MPPSC -> ".eventlist a[href^=uploads/advertisement/]";
            case DRDO -> ".vacanciess-box-content";
            default -> throw new IllegalArgumentException();
        });
        String department = "";
        for (var row : rows) {
            if (source == MPONLINE && row.childrenSize() == 2 && row.child(1).is("th[colspan=6]")) {
                department = row.child(1).text();
                continue;
            }
            try {
                var item = switch (source) {
                    case MPONLINE -> mpOnline(row, department);
                    case MPESB -> esb(row);
                    case MPPSC -> mppsc(row);
                    case UPSC -> upsc(row);
                    case DRDO -> drdo(row);
                    default -> throw new IllegalArgumentException();
                };
                if (item != null) result.add(item);
            } catch (DateTimeException | IllegalArgumentException ignored) {
                // One row with an ambiguous date or a bad URL cannot supply a replacement deadline.
            }
            if (result.size() > 250) throw new IllegalArgumentException("Unexpected notice count");
        }
        if (rows.isEmpty()) throw new IllegalArgumentException("Unrecognised vacancy page");
        return new Page(List.copyOf(result), List.of(), source == DRDO && document.selectFirst("a[rel=next]") != null);
    }

    private static Notice mpOnline(Element row, String department) {
        if (department.isBlank() || row.childrenSize() != 4) return null;
        var number = row.child(0).text();
        if (!number.matches("[1-9][0-9]{0,8}") || NOT_APPLICATION.matcher(row.child(1).text()).find()) return null;
        String path = "/Form/ViewDocs?rt=RuleBooks/" + number;
        if (row.child(2).select("a[href]").stream().noneMatch(a -> path.equals(a.attr("href")))) return null;
        for (var entry : row.child(3).select("tr")) {
            if (entry.childrenSize() != 4 || !entry.child(0).text().equalsIgnoreCase("Application Form")) continue;
            var status = entry.child(3);
            var link = status.selectFirst("a[href]");
            var from = start(entry.child(1).text());
            var until = end(entry.child(2).text());
            String apply = MPONLINE.url.toString();
            if (link != null) {
                String value = link.attr("href");
                if (!value.matches("/Form/Main\\?examId=[a-zA-Z0-9+/=%_-]{1,220}")) return null;
                apply = MPONLINE.url.resolve(value).toString();
            } else if (!status.text().matches("(?i)Date Over|Coming Soon|Not Started|Closed")
                    && !WITHDRAWN.matcher(status.text()).find()) return null;
            return notice("auto-mp-" + number, row.child(1).text(), department, "MPOnline " + number,
                    MPONLINE.url.resolve(path).toString(), apply, from, until,
                    WITHDRAWN.matcher(status.text()).find() || status.text().matches("(?i)Date Over|Closed"));
        }
        return null;
    }

    private static Notice esb(Element row) {
        var book = row.select("a[href]").stream().filter(a -> "Rulebook".equalsIgnoreCase(a.text()))
                .findFirst().orElse(null);
        if (book == null) return null;
        String path = book.attr("href");
        if (!path.matches("(?i)/?Rulebooks/RB_[0-9]{4}/[a-z0-9._()-]+\\.pdf")) return null;
        String title = text(row, ".exam-name");
        String from = null, until = null;
        for (var span : row.select("[data-label='Schedule Dates'] .badge-date")) {
            var value = span.text();
            // Do not apply rectification periods or dates limited to court cases to all applicants.
            if (value.startsWith("Start:")) from = scheduleDate(value);
            if (value.startsWith("End:")) until = scheduleDate(value);
        }
        if (from == null || until == null || title.isBlank()) return null;
        String link = MPESB.url.resolve(path).toString();
        int yearAt = path.toUpperCase(Locale.ROOT).indexOf("RB_") + 3;
        String year = path.substring(yearAt, yearAt + 4);
        return notice(id("esb", year + "-" + title), title, "MP Employees Selection Board", null, link,
                "https://esb.mponline.gov.in/Portal/Examinations/Vyapam/examsList.aspx",
                start(from), end(until), false);
    }

    private static String scheduleDate(String text) {
        var match = REVISED.matcher(text.substring(text.indexOf(':') + 1).strip());
        if (!match.matches()) return null;
        return match.group(2) != null ? match.group(2) : match.group(1);
    }

    // The commission's index contains a publication date only. Actual windows are in the PDFs.
    private static Notice mppsc(Element row) {
        String path = row.attr("href");
        var ad = MPPSC_AD.matcher(row.text());
        if (!path.matches("(?i)uploads/advertisement/Advt_[a-z0-9_.-]{1,220}\\.pdf") || !ad.matches()
                || NOT_APPLICATION.matcher(row.text()).find()) return null;
        var published = LocalDate.parse(ad.group(3), DAY);
        String reference = ad.group(2);
        if (!reference.endsWith("/" + published.getYear())) return null;
        return new Notice(id("mppsc", reference), ad.group(1), "Madhya Pradesh Public Service Commission",
                reference, MPPSC.url.resolve(path).toString(), MPPSC.url.resolve("Applyonline").toString(),
                null, null, WITHDRAWN.matcher(ad.group(1)).find(), published);
    }

    private static Notice upsc(Element row) {
        if (row.childrenSize() != 4) return null;
        var detail = row.child(0).selectFirst("a[href]");
        if (detail == null || !detail.attr("href").matches("/active-examinations/[a-z0-9-]{1,240}/?")) return null;
        String url = UPSC.url.resolve(detail.attr("href").replaceFirst("/?$", "/")).toString();
        String reference = row.child(1).text();
        if (reference.matches("(?i)[—–-]|N/?A|")) reference = null;
        // Column 3 is commencement of the exam, not the start of online applications.
        var until = LocalDateTime.parse(row.child(3).text(), DEADLINE).atZone(INDIA).toInstant();
        return notice(id("upsc", url + "|" + Objects.toString(reference, "")), detail.text(),
                "Union Public Service Commission", reference, url,
                "https://upsconline.nic.in/", null, until, false);
    }

    private static Notice drdo(Element row) {
        var title = text(row, ".vacanciess-title");
        var ref = text(row, ".vacanciess-advertisment-no-content");
        var anchor = row.selectFirst(".vacanciess-view-node a[href]");
        if (anchor == null || ref.isBlank() || NOT_APPLICATION.matcher(title).find()
                || !title.matches("(?i).*\\binvites? (online )?applications?\\b.*")) return null;
        // This publisher supplies both relative and absolute HTTP links. Only use its HTTPS notice path.
        var link = URI.create(anchor.attr("href"));
        if (link.getRawAuthority() != null && !"www.drdo.gov.in".equals(link.getRawAuthority())) return null;
        if (link.getScheme() != null && !Set.of("http","https").contains(link.getScheme())) return null;
        var path = link.getRawPath();
        if (path == null || !path.matches("/drdo/(en/)?offerings/vacancies/[a-zA-Z0-9-]{1,250}/?")) return null;
        String url = DRDO.url.resolve(path).toString();
        return notice(id("drdo", ref), title, "DRDO", ref, url, url,
                start(text(row, ".vacanciess-start-date-content")), end(text(row, ".vacanciess-due-date-content")), false);
    }

    private static Notice notice(String id, String title, String department, String reference, String link,
                                 String apply, Instant from, Instant until, boolean withdrawn) {
        if (title.isBlank() || title.length() > 500 || department.isBlank() || department.length() > 120
                || (reference != null && reference.length() > 100) || (from != null &&
                (!from.isBefore(until) || Duration.between(from, until).toDays() > 180))) return null;
        return new Notice(id, title, department, reference, link, apply, from, until,
                withdrawn || WITHDRAWN.matcher(title).find(), null);
    }

    private static String text(Element element, String selector) {
        var found = element.selectFirst(selector);
        return found == null ? "" : found.text();
    }

    private static Instant start(String value) {
        return LocalDate.parse(value, DAY).atStartOfDay(INDIA).toInstant();
    }
    private static Instant end(String value) {
        return LocalDate.parse(value, DAY).plusDays(1).atStartOfDay(INDIA).toInstant().minusSeconds(1);
    }

    static String id(String prefix, String key) {
        try {
            byte[] input = key.toLowerCase(Locale.ROOT).replaceAll("\\s+", "").getBytes(StandardCharsets.UTF_8);
            return "auto-" + prefix + "-" + HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(input), 0, 12);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    static org.w3c.dom.NodeList rssItems(byte[] bytes) throws Exception {
        var factory = DocumentBuilderFactory.newDefaultInstance();
        factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
        factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
        factory.setExpandEntityReferences(false);
        factory.setXIncludeAware(false);
        var parser = factory.newDocumentBuilder();
        parser.setErrorHandler(new DefaultHandler());
        var nodes = parser.parse(new ByteArrayInputStream(bytes)).getElementsByTagName("item");
        if (nodes.getLength() == 0) throw new IllegalArgumentException("Empty RSS feed");
        return nodes;
    }

    private static List<Lead> rss(byte[] bytes) throws Exception {
        var nodes = rssItems(bytes);
        Map<String, Lead> leads = new LinkedHashMap<>();
        for (int i = 0; i < nodes.getLength() && leads.size() < 100; i++) {
            var item = (org.w3c.dom.Element) nodes.item(i);
            String link = child(item, "link").replaceFirst("/$", "");
            String title = child(item, "title");
            if (title.length() > 240 || !OPENING.matcher(title).find() || NOT_APPLICATION.matcher(title).find()
                    || WITHDRAWN.matcher(title).find() || title.matches("(?i).*\\blist\\b.*")
                    || !link.matches("https://sarkarimap[.]org/job/[a-zA-Z0-9_-]{1,300}")) continue;
            try {
                var date = ZonedDateTime.parse(child(item, "pubDate"), DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
                leads.putIfAbsent(link, new Lead(title, link, date));
            } catch (DateTimeException ignored) {
                // An undated lead is unsuitable for the latest notices list.
            }
        }
        return List.copyOf(leads.values());
    }

    static String child(org.w3c.dom.Element element, String name) {
        var node = element.getElementsByTagName(name).item(0);
        return node == null ? "" : node.getTextContent().strip();
    }
}
