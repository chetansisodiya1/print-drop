package me.chetqn.printdrop.service;

import java.time.LocalDate;
import java.util.*;
import me.chetqn.printdrop.entity.Form.*;
import me.chetqn.printdrop.entity.Vacancy.*;
import me.chetqn.printdrop.repository.FormRepository;

import static me.chetqn.printdrop.service.FormRules.INDIA;

/** Match an official notice once, then apply its dates to each associated post independently. */
final class VacancyListings {
    private VacancyListings() {}

    // Reviewed posts whose original source is a PDF rather than the publisher's index link.
    private static final Map<String, String> OFFICIAL_PAGES = Map.of(
            "upsc-cbi-dsp-2027", "https://www.upsc.gov.in/active-examinations/cbi-dsp-ldce-3/",
            "mp-esb-group5-nurse", "https://esb.mp.gov.in/Rulebooks/RB_2026/Group5_RuleBook_2026_13_03_2026_updated.pdf");

    record Entry(Definition form, boolean published, boolean managed, String publisher, boolean paused,
                 boolean followsDates) {}

    static Collection<Entry> merge(List<Definition> defaults, Map<String, List<Definition>> reviewed,
                                   List<FormRepository.Override> overrides, VacancyFeed.Data feed) {
        var entries = new LinkedHashMap<String, Entry>();
        var byLink = new HashMap<String, Set<String>>();
        // Compare the publisher's dates against the original cycle, not an earlier counter cutoff.
        var original = new HashMap<String, Definition>();
        for (var form : defaults) {
            entries.put(form.id(), new Entry(form, true, false, null, false, false));
            if (form.kind() == Kind.VACANCY) {
                original.put(form.id(), form);
                String link = OFFICIAL_PAGES.getOrDefault(form.id(), form.source());
                byLink.computeIfAbsent(link, key -> new HashSet<>()).add(form.id());
            }
        }
        // Reviewed posts appear only after an official listing with the same link and reference arrives.
        feed.notices().forEach((source, items) -> {
            for (var item : items) {
                var notice = item.notice();
                for (var form : reviewed.getOrDefault(notice.link(), List.of())) {
                    if (!form.noticeNumber().equals(notice.reference()) || !sameWindow(form, notice)) continue;
                    var until = notice.closesAt() == null ? form.closesAt() : notice.closesAt();
                    if (item.firstSeen().isAfter(LocalDate.ofInstant(until, INDIA))) continue;
                    original.put(form.id(), form);
                    entries.put(form.id(), new Entry(form, true, false, null, false, notice.closesAt() != null));
                    byLink.computeIfAbsent(notice.link(), key -> new HashSet<>()).add(form.id());
                }
            }
        });
        for (var override : overrides) {
            var form = override.form();
            if (form.kind() == Kind.VACANCY && !original.containsKey(form.id())) {
                byLink.computeIfAbsent(form.source(), key -> new HashSet<>()).add(form.id());
            }
            entries.put(form.id(), new Entry(form, override.published(), true, null, form.id().startsWith("auto-"),
                    override.followDates()));
        }
        feed.notices().forEach((source, items) -> {
            for (var item : items) {
                var notice = item.notice();
                var ids = new HashSet<>(byLink.getOrDefault(notice.link(), Set.of()));
                ids.removeIf(id -> !sameNotice(source, original.getOrDefault(id, entries.get(id).form()), notice));
                // A previously reviewed application may have a replacement PDF or a reused URL.
                // Never attach its checklist to a different recruitment cycle.
                if (entries.containsKey(notice.id()) && !ids.contains(notice.id())) continue;
                if (ids.isEmpty()) {
                    // Skip expired history on the first import. Previously advertised notices stay for reference.
                    if (notice.withdrawn() || !recent(item, reviewed)) continue;
                    var form = guidance(source, item);
                    entries.put(form.id(), new Entry(form, true, false, source.label, item.paused(), notice.closesAt() != null));
                } else {
                    for (var id : ids) {
                        var entry = entries.get(id);
                        if (entry.form().kind() == Kind.VACANCY) entries.put(id, update(entry, source, item));
                    }
                }
            }
        });
        return entries.values();
    }

    private static boolean sameNotice(Source source, Definition form, Notice notice) {
        // MPOnline's reference is the rulebook number embedded in the exact URL. The shop may
        // also include a department number. Other publishers can reuse a URL for a new reference.
        return (source == Source.MPONLINE || notice.reference() == null
                || (source == Source.UPSC_ADS && form.noticeNumber() != null
                    && form.noticeNumber().startsWith(notice.reference() + " · "))
                || notice.reference().equalsIgnoreCase(form.noticeNumber())) && sameWindow(form, notice);
    }

    private static boolean recent(Item item, Map<String, List<Definition>> reviewed) {
        var notice = item.notice();
        if (notice.closesAt() != null) return !item.firstSeen().isAfter(LocalDate.ofInstant(notice.closesAt(), INDIA));
        // MPPSC publishes a rolling list of PDF announcements, including ads from past years.
        return !item.firstSeen().isAfter(notice.announcedOn().plusDays(30))
                && reviewed.getOrDefault(notice.link(), List.of()).stream()
                .noneMatch(form -> form.noticeNumber().equals(notice.reference()));
    }

    private static boolean sameWindow(Definition form, Notice notice) {
        if (form.kind() != Kind.VACANCY) return false;
        if (notice.closesAt() == null) return true;
        if (form.opensAt() != null && !form.opensAt().isBefore(notice.closesAt())) return false;
        if (notice.opensAt() != null) return form.closesAt() == null || notice.opensAt().isBefore(form.closesAt());
        // UPSC may reuse an examination page. Its list has no application start date.
        return form.closesAt() == null || !notice.closesAt().isAfter(form.closesAt().plus(java.time.Duration.ofDays(180)));
    }

    private static Entry update(Entry entry, Source source, Item item) {
        var form = entry.form();
        var notice = item.notice();
        boolean follow = notice.closesAt() != null && (!entry.managed() || entry.followsDates());
        var from = form.opensAt();
        var until = form.closesAt();
        // DRDO index start dates can describe publication. The reviewed advertisement gives the opening.
        if (source != Source.DRDO && notice.opensAt() != null &&
                (follow || from == null || from.isBefore(notice.opensAt()))) from = notice.opensAt();
        if (notice.closesAt() != null && (follow || until == null || until.isAfter(notice.closesAt()))) until = notice.closesAt();
        boolean paused = item.paused() || (from != null && until != null && !from.isBefore(until));
        String apply = source == Source.MPONLINE && !entry.managed() && !notice.apply().equals(source.url.toString())
                ? notice.apply() : form.apply();
        if (!paused && (!Objects.equals(from, form.opensAt()) || !Objects.equals(until, form.closesAt())
                || !apply.equals(form.apply()))) {
            form = new Definition(form.id(), form.kind(), form.region(), form.name(), form.department(),
                    form.post(), form.noticeNumber(), form.qualification(), form.instructions(), form.source(),
                    apply, form.verifiedOn(), from, until, form.informationOnly(), form.portalFee(),
                    form.feesNote(), form.fields(), form.documents());
        }
        return new Entry(form, entry.published(), entry.managed(), source.label, paused, follow);
    }

    private static Definition guidance(Source source, Item item) {
        var n = item.notice();
        String title = n.title().length() <= 120 ? n.title() : n.title().substring(0, 117).stripTrailing() + "…";
        return new Definition(n.id(), Kind.VACANCY, source.region, title, n.department(), null, n.reference(),
                "Check the official notice for the posts, eligibility and any category rules.",
                "Confirm the deadline and application method in the official notice before applying.",
                n.link(), n.apply(), item.changedOn(), source == Source.DRDO ? null : n.opensAt(), n.closesAt(), true, null,
                "Check the official notice for fees.", List.of(), List.of());
    }
}
