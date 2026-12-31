package me.chetqn.printdrop.service;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import jakarta.validation.Validator;
import me.chetqn.printdrop.entity.Form.*;
import me.chetqn.printdrop.entity.Vacancy.Attribution;
import me.chetqn.printdrop.entity.Vacancy.Offer;
import me.chetqn.printdrop.entity.Vacancy.Item;
import me.chetqn.printdrop.entity.Vacancy.Source;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.FormRepository;
import me.chetqn.printdrop.repository.ServiceRepository;
import me.chetqn.printdrop.repository.ShopRepository;
import me.chetqn.printdrop.security.Identity;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@Service
public class CatalogueService {
    private final FormRepository forms;
    private final ShopRepository shops;
    private final ShopService owners;
    private final ServiceRepository services;
    private final Clock clock;
    private final ObjectMapper json;
    private final List<Definition> defaults;
    private final Map<String, List<Definition>> reviewed = new HashMap<>();
    private final VacancyFeed feed;
    private record Content(Definition form, boolean published, Attribution attribution) {}
    private final Cache<Content, String> versions = Caffeine.newBuilder().maximumSize(1024).build();
    // Shops without custom editions share one immutable match result for the current feed.
    // Availability, prices and owner status still use the current request and clock.
    private final Cache<Map<Source, List<Item>>, List<VacancyListings.Entry>> shared =
            Caffeine.newBuilder().maximumSize(2).build();
    // The key contains every editorial input, so a change of shop settings or feed is visible immediately.
    // No customer, payment, fee, operator status or submitted document is ever cached here.
    private record Inputs(Map<Source, List<Item>> notices, List<Offer> offers,
                          List<FormRepository.Override> overrides, LocalDate day) {}
    private record Index(List<Listing> all, List<Listing> visible, List<Card> cards, Map<String, Listing> byId,
                         String cardTag, Instant built, Instant transition) {
        boolean valid(Instant now) { return !now.isBefore(built) && now.isBefore(transition); }
        Listing find(String id, boolean owner) {
            var listing = byId.get(id);
            if (listing == null || !owner && !listing.published()) throw ApiException.missing();
            return listing;
        }
    }
    private final Cache<Inputs, Index> indexes = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofMinutes(5)).maximumSize(32).build();

    public CatalogueService(FormRepository forms, ShopRepository shops, ShopService owners,
                            ServiceRepository services, Clock clock, ObjectMapper json, Validator validator,
                            VacancyFeed feed) throws IOException {
        this.forms = forms;
        this.shops = shops;
        this.owners = owners;
        this.services = services;
        this.clock = clock;
        this.json = json;
        this.feed = feed;
        var ids = new HashSet<String>();
        defaults = definitions("catalogue.json", ids, validator);
        for (var form : definitions("reviewed-vacancies.json", ids, validator)) {
            if (form.kind() != Kind.VACANCY || !form.id().startsWith("auto-") || form.documents().isEmpty()
                    || form.opensAt() == null || form.noticeNumber() == null) {
                throw new IllegalStateException("Invalid reviewed vacancy " + form.id());
            }
            reviewed.computeIfAbsent(form.source(), k -> new ArrayList<>()).add(form);
        }
    }

    private List<Definition> definitions(String file, Set<String> ids, Validator validator) throws IOException {
        List<Definition> records;
        try (var stream = new ClassPathResource("forms/" + file).getInputStream()) {
            records = List.of(json.readValue(stream, Definition[].class));
        }
        for (var form : records) {
            if (!ids.add(form.id()) || !validator.validate(form).isEmpty()) {
                throw new IllegalStateException("Invalid form catalogue entry " + form.id());
            }
            FormRules.definition(form, clock.instant());
        }
        return records;
    }

    public Catalogue catalogue(String slug) {
        return list(shops.bySlug(slug).id(), false);
    }

    public Catalogue manage(Identity user) {
        return list(owners.requireOwner(user).shopId(), true);
    }

    public Directory directory(String slug) {
        String shop = shops.bySlug(slug).id();
        var data = feed.current(false);
        var index = index(shop, data);
        // Fees and upload versions belong to the individual checklist. Revalidating search
        // needs neither a price query nor a new hash of every listing for every open tab.
        var tag = index.cardTag() + (data.refreshing() ? "-warming" : "") + (data.partial() ? "-partial" : "");
        return new Directory(index.cards(), data.refreshing(), data.partial(), tag);
    }

    public Page detail(String slug, String id) {
        return detail(shops.bySlug(slug).id(), id, false);
    }

    public Page review(Identity user, String id) {
        return detail(owners.requireOwner(user).shopId(), id, true);
    }

    private Page detail(String shop, String id, boolean owner) {
        var base = index(shop, feed.current(false)).find(id, owner);
        if (base.attribution() != null && base.attribution().source() == Source.SCHOLAR_KHOJ) {
            var extra = feed.detail(new Offer(base.form(), base.attribution())).orElseThrow(ApiException::missing);
            base = new Listing(extra.form(), base.version(), base.window(), base.published(), false,
                    base.automaticSource(), base.paused(), false, extra.attribution());
        }
        var pricing = services.settings(shop);
        return new Page(base, pricing.card().formFee(), pricing.version());
    }

    Listing require(String shop, String formId, String version) {
        var listing = index(shop, feed.current(false)).find(formId, false);
        if (listing.paused() || listing.window() != Window.OPEN || !listing.version().equals(version)) {
            throw ApiException.conflict("This form has closed or changed. Check the current listing.");
        }
        return listing;
    }

    private Catalogue list(String shop, boolean owner) {
        return list(shop, owner, feed.current(owner));
    }

    private List<VacancyListings.Entry> sharedListings(VacancyFeed.Data data) {
        return shared.get(data.notices(), key -> List.copyOf(VacancyListings.merge(defaults, reviewed, List.of(), data)));
    }

    private Catalogue list(String shop, boolean owner, VacancyFeed.Data data) {
        var index = index(shop, data);
        var pricing = services.settings(shop);
        return new Catalogue(owner ? index.all() : index.visible(), pricing.card().formFee(), pricing.version(), data.updates());
    }

    private Index index(String shop, VacancyFeed.Data data) {
        var overrides = List.copyOf(forms.overrides(shop));
        var now = clock.instant();
        var key = new Inputs(data.notices(), data.offers(), overrides, LocalDate.ofInstant(now, FormRules.INDIA));
        var existing = indexes.getIfPresent(key);
        if (existing != null && existing.valid(now)) return existing;
        return indexes.asMap().compute(key, (input, prior) -> prior != null && prior.valid(now)
                ? prior : assemble(input, data, now));
    }

    private Index assemble(Inputs input, VacancyFeed.Data data, Instant now) {
        var overrides = input.overrides();
        var entries = overrides.isEmpty() ? sharedListings(data) : VacancyListings.merge(defaults, reviewed, overrides, data);
        var syndicated = new HashMap<String, Offer>();
        if (!overrides.isEmpty()) for (var offer : data.offers()) syndicated.put(offer.form().id(), offer);
        var listings = new ArrayList<Listing>();
        for (var original : entries) {
            var entry = OpportunityIndex.syndicated(original.form().id())
                    ? OpportunityIndex.reviewed(original, syndicated.get(original.form().id())) : original;
            var form = entry.form();
            var version = version(form, entry.published(), null);
            var window = form.window(now);
            if (entry.paused() && window != Window.CLOSED) window = Window.INFORMATION;
            listings.add(new Listing(form, version, window, entry.published(), entry.managed(),
                    entry.publisher(), entry.paused() && window != Window.CLOSED, entry.followsDates(), null));
        }
        for (var offer : OpportunityIndex.distinct(entries, data.offers(), input.day())) {
            var form = offer.form();
            var a = offer.attribution();
            var window = form.window(now);
            if (a.upcoming() && window != Window.CLOSED) window = Window.UPCOMING;
            listings.add(new Listing(form, version(form, true, a), window, true, false, a.source().label,
                    false, false, a));
        }
        var byId = new HashMap<String, Listing>();
        var visible = new ArrayList<Listing>();
        var cards = new ArrayList<Card>();
        var transition = Instant.MAX;
        for (var listing : listings) {
            var f = listing.form();
            byId.put(f.id(), listing);
            if (f.opensAt() != null && f.opensAt().isAfter(now) && f.opensAt().isBefore(transition))
                transition = f.opensAt();
            if (f.closesAt() != null && f.closesAt().isAfter(now) && f.closesAt().isBefore(transition))
                transition = f.closesAt();
            if (!listing.published()) continue;
            visible.add(listing);
            if (f.kind() != Kind.SERVICE) cards.add(OpportunityIndex.card(listing));
        }
        return new Index(List.copyOf(listings), List.copyOf(visible), List.copyOf(cards), Map.copyOf(byId),
                HexFormat.of().formatHex(digest(cards)), now, transition);
    }

    private String version(Definition form, boolean published, Attribution attribution) {
        return versions.get(new Content(form, published, attribution), key -> HexFormat.of().formatHex(
                digest(attribution == null ? List.of(form, published) : List.of(form, published, attribution))));
    }

    public String etag(Page page) { return HexFormat.of().formatHex(digest(page)); }

    // A short in-memory validator for an open tab. No catalogue or session is stored in a browser cache.
    public String etag(Catalogue catalogue) {
        var keys = catalogue.entries().stream().map(l -> Arrays.asList(l.version(), l.window(), l.shopManaged(),
                l.automaticSource(), l.paused(), l.followsDates())).toList();
        return HexFormat.of().formatHex(digest(Arrays.asList(keys, catalogue.formFee(), catalogue.pricingVersion(),
                catalogue.updates())));
    }

    byte[] digest(Object value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(value));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Catalogue publish(Identity user, Publish request) {
        String shop = owners.requireOwner(user).shopId();
        shops.byId(shop, true);
        var form = request.form();
        var data = feed.current(true);
        var entries = list(shop, true, data).entries();
        var old = entries.stream().filter(e -> e.form().id().equals(form.id())).findFirst().orElse(null);
        if (!Objects.equals(request.version(), old == null ? null : old.version())) {
            throw ApiException.conflict("A listing with this ID changed. Refresh the catalogue.");
        }
        if ((old == null && form.id().startsWith("auto-")) || (old != null && form.id().startsWith("auto-")
                && form.kind() != old.form().kind())) {
            throw ApiException.invalid("This ID is reserved for automatic listings.");
        }
        FormRules.definition(form, clock.instant());
        boolean follow = false;
        if (old != null && OpportunityIndex.syndicated(form.id())) {
            if (form.closesAt() == null || form.opensAt() == null || form.documents().isEmpty()) {
                throw ApiException.invalid("Check official dates and add the document checklist before saving.");
            }
            if (form.kind() == Kind.SCHOLARSHIP && !form.source().equals(old.form().source())) {
                throw ApiException.invalid("Keep the official scholarship link.");
            }
            var live = data.offers().stream().filter(o -> o.form().id().equals(form.id())).findFirst();
            if (request.published() && (live.isEmpty() || live.get().attribution().upcoming()
                    || (live.get().form().closesAt() != null && form.closesAt().isAfter(live.get().form().closesAt())))) {
                throw ApiException.conflict("Check that the listing is active and the dates are current.");
            }
        } else if (old != null && old.automaticSource() != null) {
            if (!old.form().source().equals(form.source())) {
                throw ApiException.invalid("Keep the official notice link. Use a new listing for a different notice.");
            }
            // Compare against the shared window, even if the shop has already shortened its cutoff.
            var sharedEntry = sharedListings(data).stream()
                    .filter(e -> e.form().id().equals(form.id())).findFirst().orElse(null);
            if (old.form().noticeNumber() != null && !old.form().noticeNumber().equals(form.noticeNumber())) {
                throw ApiException.invalid("Keep the official notice number for this recruitment.");
            }
            if (sharedEntry != null && sharedEntry.form().closesAt() != null) {
                var start = sharedEntry.form().opensAt();
                var end = sharedEntry.form().closesAt();
                if (form.closesAt() == null || form.closesAt().isAfter(end)
                        || (start != null && (form.opensAt() == null || form.opensAt().isBefore(start)))) {
                    throw ApiException.invalid("Keep shop requests within the official application dates.");
                }
                follow = sharedEntry.followsDates() && end.equals(form.closesAt())
                        && (start == null || start.equals(form.opensAt()));
            }
        }
        if (request.published() && form.kind() == Kind.VACANCY && form.post() != null && form.noticeNumber() != null
                && form.opensAt() != null && entries.stream()
                .filter(e -> e.published() && !e.form().id().equals(form.id()))
                .map(Listing::form).anyMatch(other -> other.kind() == Kind.VACANCY
                        && other.department().equalsIgnoreCase(form.department())
                        && form.noticeNumber().equalsIgnoreCase(other.noticeNumber())
                        && form.post().equalsIgnoreCase(other.post()) && other.opensAt() != null
                        && other.opensAt().atZone(FormRules.INDIA).getYear() == form.opensAt().atZone(FormRules.INDIA).getYear())) {
            throw ApiException.conflict("This post already exists. Update its dates or checklist instead.");
        }
        forms.save(shop, form, request.published(), follow);
        return list(shop, true);
    }

    @Transactional
    public Catalogue reset(Identity user, String id) {
        var shop = owners.requireOwner(user).shopId();
        shops.byId(shop, true);
        forms.reset(shop, id);
        return list(shop, true);
    }
}
