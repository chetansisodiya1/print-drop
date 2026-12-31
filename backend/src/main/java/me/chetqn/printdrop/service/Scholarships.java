package me.chetqn.printdrop.service;

import java.net.URI;
import java.time.*;
import java.util.*;
import java.util.regex.Pattern;
import me.chetqn.printdrop.entity.Form.*;
import me.chetqn.printdrop.entity.Vacancy.*;
import tools.jackson.databind.JsonNode;

import static me.chetqn.printdrop.entity.Vacancy.Source.SCHOLAR_KHOJ;
import static me.chetqn.printdrop.service.FormRules.INDIA;

/** No student profiles, files or search terms go to ScholarKhoj. Only public IDs from a validated page. */
final class Scholarships {
    private Scholarships() {}
    private static final Set<String> ACTIVE = Set.of("open", "closing-soon", "upcoming");
    private static final Set<String> LEVELS = Set.of("class1-8", "class9-10", "class11-12", "ITI/diploma",
            "UG", "PG", "PhD");
    private static final String CHECK = "Confirm the current academic year, eligibility and documents on the official website before applying.";
    private static final Pattern BRING = Pattern.compile(
            "(?i)\\b(?:mobile|phone|e-?mail|college code|branch code|bank account|samagra id|aadhaar number|ifsc)\\b");
    private static final Pattern PRIVATE_STEP = Pattern.compile(
            "(?i)\\b(?:otp|one[ -]time password|password|pin|captcha|login credentials|passcode)\\b|पासवर्ड|ओटीपी");

    static Optional<Offer> summary(JsonNode row) {
        String id = text(row, "id"), status = text(row, "status");
        String source = text(row, "official_url");
        if (!"scholarship".equals(text(row, "type")) || !ACTIVE.contains(status)
                || !id.matches("[a-z0-9][a-z0-9-]{0,179}") || !government(source)
                || row.hasNonNull("provider_type") && !publicProvider(row)) return Optional.empty();
        String title = text(row, "title"), provider = text(row, "provider");
        if (title.isBlank() || provider.isBlank() || provider.toLowerCase(Locale.ROOT).contains("private limited"))
            return Optional.empty();
        var eligibility = row.path("eligibility");
        var areas = areas(eligibility);
        var levels = strings(eligibility.path("levels")).stream().filter(LEVELS::contains).distinct().toList();
        String amount = shorten(text(row.path("amount"), "text"), 240);
        var meta = new Attribution(SCHOLAR_KHOJ, "https://scholarkhoj.com/scholarships/" + id + "/",
                id, areas, levels, amount.isBlank() ? null : amount, null, null, "upcoming".equals(status),
                row.path("renewable").isBoolean() ? row.path("renewable").asBoolean() : null, false);
        var verified = LocalDate.parse(text(row, "last_verified"));
        Instant closes = row.hasNonNull("deadline") ? end(LocalDate.parse(text(row, "deadline"))) : null;
        // A publisher may recycle its slug for a different scheme or academic year.
        // Keep the reference stable through ordinary deadline and verification-date changes.
        var reference = VacancyParser.id("sk", String.join("|", id, source, title, provider));
        var form = new Definition(reference, Kind.SCHOLARSHIP, areas.getFirst(),
                shorten(title, 120), shorten(provider, 120), null, null, qualification(eligibility, levels),
                CHECK, source, source, verified, null, closes, true, null,
                "Confirm any fee on the official portal.", List.of(), List.of());
        return Optional.of(new Offer(form, meta));
    }

    static Optional<Offer> detail(Offer selected, JsonNode row) {
        if (!publicProvider(row)) return Optional.empty();
        var latest = summary(row);
        if (latest.isEmpty()) return Optional.empty();
        var details = latest.get();
        var f = details.form();
        var a = details.attribution();
        // A changed scheme or application cycle must be reindexed before its checklist is displayed.
        if (!selected.form().id().equals(f.id()) || !selected.form().source().equals(f.source())
                || !selected.form().name().equals(f.name()) || !Objects.equals(f.closesAt(), selected.form().closesAt())
                || !selected.form().department().equals(f.department()) || a.upcoming() != selected.attribution().upcoming()
                || !selected.attribution().externalId().equals(a.externalId())) return Optional.empty();
        String pdf = text(row, "official_pdf_url"), apply = text(row, "apply_url");
        var docs = new ArrayList<Document>();
        var requirements = new LinkedHashSet<>(strings(row.path("documents")));
        // Never silently truncate or split a long requirement, which could lose an exception.
        if (requirements.size() <= 16 && requirements.stream().allMatch(s -> s.length() <= 390)) {
            for (String line : requirements) {
                // Account verification is performed by the applicant on the official portal.
                if (PRIVATE_STEP.matcher(line).find()) continue;
                int split = line.length() <= 110 ? line.length() : line.lastIndexOf(' ', 110);
                if (split <= 0 || line.length() - split > 280) { docs.clear(); break; }
                var label = line.substring(0, split);
                var extra = split == line.length() ? null : line.substring(split).strip();
                boolean inPerson = BRING.matcher(line).find();
                docs.add(new Document("item-" + (docs.size() + 1), label, inPerson ? Need.VERIFY : Need.OPTIONAL,
                        inPerson ? List.of() : List.of(Format.JPG, Format.PNG, Format.PDF), null, extra, null, null));
            }
        }
        String additional = text(row.path("eligibility"), "other");
        if (PRIVATE_STEP.matcher(additional).find()) additional = "";
        var form = new Definition(f.id(), f.kind(), f.region(), f.name(), f.department(), null, null, f.qualification(),
                additional.isBlank() ? CHECK : shorten(additional, 1000), f.source(), government(apply) ? apply : f.source(),
                f.verifiedOn(), null, f.closesAt(), true, null, f.feesNote(), List.of(), List.copyOf(docs));
        var info = new Attribution(a.source(), a.article(), a.externalId(), a.areas(), a.levels(), a.amount(),
                government(pdf) ? pdf : null, null, a.upcoming(), a.renewable(), false);
        return Optional.of(new Offer(form, info));
    }

    static String text(JsonNode row, String key) {
        var value = row.path(key);
        return value.isString() ? clean(value.asString()) : "";
    }

    static String clean(String s) {
        return s.replaceAll("[\\p{Cc}\\u202A-\\u202E\\u2066-\\u2069]+", " ").replaceAll("\\s+", " ").strip();
    }

    static String shorten(String s, int max) {
        if (s.length() <= max) return s;
        int cut = Character.isHighSurrogate(s.charAt(max - 2)) ? max - 2 : max - 1;
        return s.substring(0, cut).stripTrailing() + "…";
    }

    static Instant end(LocalDate date) { return date.plusDays(1).atStartOfDay(INDIA).toInstant().minusSeconds(1); }

    private static boolean government(String value) {
        if (!FormRules.official(value)) return false;
        var host = URI.create(value).getHost().toLowerCase(Locale.ROOT);
        return host.endsWith(".gov.in") || host.endsWith(".nic.in");
    }

    private static boolean publicProvider(JsonNode row) {
        return Set.of("central", "state").contains(text(row, "provider_type"));
    }

    private static List<String> strings(JsonNode array) {
        if (!array.isArray()) return List.of();
        return array.values().stream().filter(JsonNode::isString).map(n -> clean(n.asString()))
                .filter(s -> !s.isBlank()).toList();
    }

    private static List<Region> areas(JsonNode eligibility) {
        var matches = new LinkedHashSet<Region>();
        for (String value : strings(eligibility.path("states"))) {
            value = value.replace("&", "and").replace('-', ' ').replaceAll("\\s+", " ").strip();
            if (value.equalsIgnoreCase("orissa")) matches.add(Region.OD);
            if (value.equalsIgnoreCase("pondicherry")) matches.add(Region.PY);
            for (Region area : Region.values()) if (area.label.equalsIgnoreCase(value)) matches.add(area);
        }
        return matches.isEmpty() ? List.of(Region.OTHER) : List.copyOf(matches);
    }

    private static String qualification(JsonNode eligibility, List<String> levels) {
        var parts = new ArrayList<String>();
        if (!levels.isEmpty()) parts.add(String.join(", ", levels).replace("class", "Class "));
        var categories = strings(eligibility.path("categories"));
        if (!categories.isEmpty() && !categories.contains("All")) parts.add(String.join(", ", categories));
        var gender = text(eligibility, "gender");
        if (!gender.isBlank() && !gender.equals("All")) parts.add(gender);
        var limit = eligibility.path("max_family_income_inr");
        if (limit.isNumber() && limit.asLong() > 0) parts.add("Family income limit ₹" + limit.asLong());
        return parts.isEmpty() ? "Check eligibility on the official website." : shorten(String.join(" · ", parts), 500);
    }
}
