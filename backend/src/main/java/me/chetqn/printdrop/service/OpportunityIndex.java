package me.chetqn.printdrop.service;

import java.time.*;
import java.util.*;
import java.util.regex.Pattern;
import me.chetqn.printdrop.entity.Form.*;
import me.chetqn.printdrop.entity.Vacancy.Offer;

/** Match a published edition before a syndicated headline. Never collapse distinct reviewed posts. */
final class OpportunityIndex {
    private OpportunityIndex() {}
    private static final Pattern PAPER = Pattern.compile("(?i).*(?:\\.pdf#page=\\d+|\\.docx?)$");
    private static final Pattern PUNCTUATION = Pattern.compile("[^\\p{L}\\p{M}\\p{N}]+");
    private static final Pattern SUFFIX = Pattern.compile(
            "(?i)(?:\\s+(?:–|—|\\||- )?\\s*(?:apply online|apply offline|last date)\\b|"
            + "[:–—,]\\s*\\d[\\d,]*\\s*(?:पद|posts?|vacancies)).*");
    private static final Pattern YEAR = Pattern.compile("\\b20\\d{2}\\b");
    private static final Pattern TRAILING_ADVERT = Pattern.compile("\\s+recruitment(?: 20\\d{2})?$");
    private static final String MMVY = "mukhyamantri-medhavi-vidyarthi-yojana-mmvy-madhya-pradesh";

    static boolean syndicated(String id) { return id.startsWith("auto-sk-") || id.startsWith("auto-news-"); }

    static List<Offer> distinct(Collection<VacancyListings.Entry> editions, List<Offer> offers, LocalDate today) {
        var reviewedTitles = new HashSet<String>();
        var fingerprints = new HashSet<String>();
        var known = new HashSet<String>();
        var matches = new ArrayList<Offer>();
        for (var entry : editions) {
            var f = entry.form();
            known.add(f.id());
            if (f.kind() != Kind.VACANCY) continue;
            reviewedTitles.add(key(f.name()));
            if (f.post() != null) reviewedTitles.add(key(f.name() + " " + f.post()));
            if (syndicated(f.id())) fingerprints.add(fingerprint(f));
        }
        for (var offer : offers) {
            var f = offer.form();
            if (!known.add(f.id()) || f.verifiedOn().isAfter(today)) continue;
            if (f.kind() == Kind.SCHOLARSHIP) {
                if (MMVY.equals(offer.attribution().externalId()) && known.contains("mp-mmvy")) continue;
                // A scheme title may repeat in different states and distinct cycles.
                matches.add(offer);
                continue;
            }
            if (f.closesAt() == null && f.verifiedOn().isBefore(today.minusDays(14))) continue;
            if (f.closesAt() != null && f.closesAt().isBefore(today.minusDays(1).atStartOfDay(FormRules.INDIA).toInstant())) continue;
            String headline = key(SUFFIX.matcher(f.name()).replaceFirst(""));
            if (reviewedTitles.contains(key(f.name())) || reviewedTitles.contains(headline)) continue;
            String exam = TRAILING_ADVERT.matcher(headline).replaceFirst("");
            if (YEAR.matcher(exam).find() && reviewedTitles.contains(exam)) continue;
            if (fingerprints.add(fingerprint(f))) matches.add(offer);
        }
        return List.copyOf(matches);
    }

    private static String fingerprint(Definition f) {
        // Keep generic headlines separate. Two adverts for a single employer can name different posts.
        String title = key(SUFFIX.matcher(f.name()).replaceFirst(""));
        if (title.split(" ").length < 4) title = key(f.name());
        return title + "|" + f.region() + "|" + f.closesAt();
    }

    private static String key(String title) {
        return PUNCTUATION.matcher(title.toLowerCase(Locale.ROOT)).replaceAll(" ").strip();
    }

    static Card card(Listing listing) {
        var f = listing.form();
        var a = listing.attribution();
        return new Card(f.id(), f.kind(), f.region(), f.name(), f.post(), f.department(), f.noticeNumber(),
                f.qualification(), listing.automaticSource(), a == null ? List.of(f.region()) : a.areas(),
                a == null ? List.of() : a.levels(), f.opensAt(), f.closesAt(), listing.window(),
                listing.paused(), !f.documents().isEmpty(), f.informationOnly(), a == null ? null : f.source(),
                f.informationOnly() && PAPER.matcher(f.apply()).matches(), a == null ? null : a.posts());
    }

    static VacancyListings.Entry reviewed(VacancyListings.Entry entry, Offer offer) {
        var f = entry.form();
        // Shop-reviewed editions keep their own cutoff. A new deadline can only shorten it.
        boolean pause = offer == null || offer.attribution().upcoming() || f.kind() != offer.form().kind()
                || offer.form().closesAt() != null && (f.closesAt() == null || f.closesAt().isAfter(offer.form().closesAt()));
        return new VacancyListings.Entry(f, entry.published(), true,
                offer == null ? null : offer.attribution().source().label, pause, false);
    }
}
