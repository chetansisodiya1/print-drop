package me.chetqn.printdrop.service;

import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Application.*;
import me.chetqn.printdrop.entity.Application.Record;
import me.chetqn.printdrop.entity.Asset;
import me.chetqn.printdrop.entity.Asset.Purpose;
import me.chetqn.printdrop.entity.Form;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.*;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.security.OrderTokens;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import static me.chetqn.printdrop.entity.Application.Status.*;
import static me.chetqn.printdrop.service.FormRules.blank;

@Service
public class ApplicationService {
    private static final Duration INACTIVE = Duration.ofDays(7);
    private static final Duration FINISHED = Duration.ofHours(24);
    private static final String PDF_SLOT = "bundle";
    private final FormRepository forms;
    private final ShopRepository shops;
    private final ServiceRepository services;
    private final CatalogueService catalogue;
    private final OrderTokens tokens;
    private final AttachmentService uploads;
    private final AssetRepository assets;
    private final PaymentService payments;
    private final Clock clock;
    private final TransactionTemplate transactions;
    private final StorageBudget budget;

    public ApplicationService(FormRepository forms, ShopRepository shops, ServiceRepository services,
                              CatalogueService catalogue, OrderTokens tokens, AttachmentService uploads,
                              AssetRepository assets, PaymentService payments, Clock clock, TransactionTemplate transactions,
                              StorageBudget budget) {
        this.budget = budget;
        this.forms = forms;
        this.shops = shops;
        this.services = services;
        this.catalogue = catalogue;
        this.tokens = tokens;
        this.uploads = uploads;
        this.assets = assets;
        this.payments = payments;
        this.clock = clock;
        this.transactions = transactions;
    }

    public Responses.Submitted submit(String slug, String key, Submission request) {
        byte[] hash = tokens.requestHash(key);
        byte[] fingerprint = catalogue.digest(request);
        String shop = shops.bySlug(slug).id();
        for (int attempt = 0; attempt < 4; attempt++) {
            try {
                return transactions.execute(tx -> create(shop, hash, fingerprint, request));
            } catch (DuplicateKeyException ex) {
                // Retry only a rare code collision or a simultaneous request with the same key.
            }
        }
        throw ApiException.conflict("Could not reserve a request code. Please retry.");
    }

    private Responses.Submitted create(String shop, byte[] key, byte[] fingerprint, Submission request) {
        // Acquire the shop lock before the retry lookup so concurrent retries see the original receipt.
        var counter = shops.byId(shop, true);
        var previous = forms.retry(shop, key);
        if (previous.isPresent()) {
            if (!MessageDigest.isEqual(fingerprint, previous.get().fingerprint())) {
                throw ApiException.conflict("This request key already belongs to another bundle.");
            }
            return new Responses.Submitted(token(previous.get().id()));
        }
        if (!counter.open()) throw ApiException.conflict("The shop is closed.");
        // The form envelope has no file limit. Each attachment is checked again when bound.
        budget.checkSubmission(shop, List.of());
        if (!request.consent()) throw ApiException.invalid("The applicant must agree to share the bundle.");
        var definition = catalogue.require(shop, request.formId(), request.version()).form();
        var settings = services.settings(shop);
        if (settings.version() != request.pricingVersion()) throw ApiException.conflict("Shop fees changed. Refresh to review them.");
        var now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        String id = UUID.randomUUID().toString();
        String code = "FA-" + tokens.counterCode().substring(3) + tokens.counterCode().substring(3,5);
        Instant until = now.plus(INACTIVE);
        var details = switch (request) {
            case PdfSubmit pdf -> {
                if (definition.documents().stream().noneMatch(doc -> doc.need() != Form.Need.VERIFY)) {
                    throw ApiException.invalid("This service requires no uploads. Use the official instructions.");
                }
                bindPdf(pdf.pdf(), shop, id, until, counter.maxFileMB());
                yield Details.documentsOnly();
            }
            case Submit legacy -> {
                var applicant = FormRules.name(legacy.applicant());
                FormRules.answers(definition, legacy.answers(), now);
                var docs = FormRules.documents(definition, legacy.answers(), legacy.documents().keySet());
                legacy.documents().forEach((slot, claim) -> FormRules.checkFile(docs.get(slot),
                        uploads.bind(claim, shop, id, Purpose.FORM, slot, until)));
                yield new Details(applicant, legacy.answers(), legacy.notes(), null, null, null, applicant, legacy.answers());
            }
        };
        var fees = new Fees(definition.portalFee() == null ? 0 : definition.portalFee(),
                request.portalPaid(), settings.card().formFee(), 0, null);
        String tracking = token(id);
        var row = new Record(id, shop, code, definition, NEW, details, fees, List.of(new Event(NEW,now,"CUSTOMER")),
                now, now, until, null);
        forms.create(row, key, fingerprint, tokens.trackingHash(tracking));
        return new Responses.Submitted(tracking);
    }

    private void bindPdf(Asset.Claim claim, String shop, String id, Instant until, int limitMB) {
        var file = uploads.bind(claim, shop, id, Purpose.FORM, PDF_SLOT, until);
        if (!file.pdf()) throw ApiException.invalid("Send one PDF containing all the documents.");
        if (file.sizeBytes() > limitMB * 1024L * 1024) throw ApiException.large();
    }

    private String token(String id) { return tokens.tracking("application:" + id); }

    public List<Summary> queue(Identity user) {
        return forms.queue(shops.requireMember(user).shopId(), clock.instant());
    }

    @Transactional(readOnly = true)
    public View detail(Identity user, String id) {
        return view(forms.forShop(shops.requireMember(user).shopId(), id, false), true);
    }

    @Transactional(readOnly = true)
    public View track(String token) {
        return view(forms.forTracking(tokens.trackingHash(token), false), false);
    }

    private View view(Record row, boolean staff) {
        var shop = shops.byId(row.shop(), false);
        var counter = new Responses.Counter(shop.name(), shop.address(), shop.slug());
        Instant now = clock.instant();
        boolean visible = !row.overdue(now) && row.clearedAt() == null;
        var notes = visible ? assets.notes(row.shop(), row.id(), Purpose.FORM, now) : List.<Asset.Note>of();
        var history = new ArrayList<>(row.events());
        if (row.current(now) != row.status()) history.add(new Event(EXPIRED, row.cleanupAt(), "SYSTEM"));
        var fees = row.fees();
        if (!visible) fees = new Fees(fees.portal(), fees.portalPaid(), fees.shop(), fees.extras(), null);
        return new View(staff ? row.id() : null, counter, row.code(), row.form(), row.current(now),
                visible ? row.details() : null, notes, fees, fees.payable(), history, row.createdAt(),
                row.changedAt(), row.cleanupAt(), row.clearedAt(), visible &&
                assets.bound(row.shop(), row.id(), Purpose.ACK, "ack", now).isPresent(),
                payments.receipt(row.shop(), row.id(), staff), shop.maxFileMB());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public View update(Identity user, String id, Update request) {
        var member = shops.requireMember(user);
        var row = forms.forShop(member.shopId(), id, true);
        check(row, request.expectedAt());
        var old = row.details();
        var next = request.status();
        var now = clock.instant();
        var fees = row.fees();
        var details = old;
        if (request.acknowledgement() != null && next != COMPLETED) throw ApiException.invalid("Attach the receipt at completion.");
        if (next != REJECTED && next != COMPLETED) checkWindow(row);
        if (next != PREPARED && (request.applicant() != null || request.answers() != null || request.fees() != null)) {
            throw ApiException.invalid("Edit answers and fees while preparing the form.");
        }
        if (old.pdfOnly() && (request.applicant() != null || request.answers() != null)) {
            throw ApiException.invalid("This request only accepts a document PDF.");
        }
        switch (next) {
            case CHECKING -> require(row, NEW);
            case NEEDS_DOCUMENT -> {
                require(row, CHECKING, PREPARED);
                boolean valid = old.pdfOnly() ? PDF_SLOT.equals(request.slot())
                        : request.slot() != null && FormRules.documents(row.form(), old.answers(), slots(row))
                                .containsKey(request.slot());
                if (!valid) {
                    throw ApiException.invalid("Choose an upload from this applicant’s checklist.");
                }
                details = message(old, request.slot(), required(request.note()), null);
            }
            case PREPARED -> {
                require(row, CHECKING);
                var answers = request.answers() == null ? old.answers() : request.answers();
                String applicant = request.applicant() == null ? old.applicant() : FormRules.name(request.applicant());
                if (old.pdfOnly()) {
                    if (!slots(row).equals(Set.of(PDF_SLOT))) throw ApiException.expired();
                } else {
                    FormRules.answers(row.form(), answers, now);
                    FormRules.documents(row.form(), answers, slots(row));
                }
                if (request.fees() == null) throw ApiException.invalid("Review the fee breakdown.");
                fees = request.fees();
                if (fees.extras() > 0 && blank(fees.extrasNote())) throw ApiException.invalid("Explain the extra charges.");
                if (row.fees().portalPaid() && !fees.portalPaid()) {
                    throw ApiException.invalid("A fee already paid to the portal cannot be charged again.");
                }
                details = new Details(applicant, answers, old.notes(), null, request.note(), null,
                        old.originalName(), old.originalAnswers());
            }
            case REVIEW -> require(row, PREPARED);
            case SUBMITTED -> {
                require(row, APPROVED);
                details = message(old, null, request.note(), required(request.reference()));
            }
            case COMPLETED -> {
                require(row, SUBMITTED);
                if (request.acknowledgement() != null) {
                    uploads.bind(request.acknowledgement(), row.shop(), id, Purpose.ACK, "ack", now.plus(FINISHED));
                }
                details = message(old, null, request.note(), old.reference());
            }
            case REJECTED -> {
                require(row, NEW, CHECKING, NEEDS_DOCUMENT, PREPARED, REVIEW);
                details = message(old, null, required(request.note()), null);
            }
            default -> throw stale();
        }
        return advance(row, next, details, fees, true);
    }

    private Set<String> slots(Record row) {
        return assets.notes(row.shop(), row.id(), Purpose.FORM, clock.instant()).stream()
                .map(Asset.Note::slot).collect(Collectors.toSet());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public View replace(String token, Replacement request) {
        var row = forms.forTracking(tokens.trackingHash(token), true);
        check(row, request.expectedAt());
        checkWindow(row);
        require(row, NEEDS_DOCUMENT);
        var old = row.details();
        if (!request.slot().equals(old.requestedSlot())) throw stale();
        var until = clock.instant().plus(INACTIVE);
        if (old.pdfOnly()) {
            bindPdf(request.document(), row.shop(), row.id(), until, shops.byId(row.shop(), false).maxFileMB());
        } else {
            var slots = slots(row);
            slots.add(request.slot());
            var doc = FormRules.documents(row.form(), old.answers(), slots).get(request.slot());
            var file = uploads.bind(request.document(), row.shop(), row.id(), Purpose.FORM, request.slot(), until);
            FormRules.checkFile(doc, file);
        }
        return advance(row, CHECKING, message(old, null, null, null), row.fees(), false);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public View decide(String token, Decision decision, Status next) {
        var row = forms.forTracking(tokens.trackingHash(token), true);
        check(row, decision.expectedAt());
        var details = row.details();
        switch (next) {
            case APPROVED -> {
                require(row, REVIEW);
                checkWindow(row);
                if (row.fees().payable() > 0) {
                    payments.open(row.shop(), row.id(), row.code(), "FORM", row.fees().payable());
                }
            }
            case CHECKING -> {
                require(row, REVIEW);
                details = message(details, null, required(decision.note()), null);
            }
            case CANCELLED -> require(row, NEW, CHECKING, NEEDS_DOCUMENT, PREPARED, REVIEW);
            default -> throw stale();
        }
        return advance(row, next, details, row.fees(), false);
    }

    // Only a successful transition renews the idle window. Polls, previews and payments do not.
    private View advance(Record row, Status next, Details details, Fees fees, boolean staff) {
        var now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        if (row.overdue(now)) throw ApiException.expired();
        if (!now.isAfter(row.changedAt())) now = row.changedAt().plus(1, ChronoUnit.MICROS);
        var events = new ArrayList<>(row.events());
        events.add(new Event(next, now, staff ? "SHOP" : "CUSTOMER"));
        var until = now.plus(next.closed() ? FINISHED : INACTIVE);
        forms.update(row, next, details, fees, events, now, until);
        assets.reschedule(row.id(), Purpose.FORM, until);
        if (next == COMPLETED) assets.reschedule(row.id(), Purpose.ACK, until);
        return view(forms.forShop(row.shop(), row.id(), false), staff);
    }

    private Details message(Details old, String slot, String message, String reference) {
        return new Details(old.applicant(), old.answers(), old.notes(), slot, message, reference,
                old.originalName(), old.originalAnswers());
    }

    private String required(String text) {
        if (blank(text)) throw ApiException.invalid("Add the requested explanation or official reference.");
        return text.strip();
    }

    private void check(Record row, Instant expectedAt) {
        if (row.overdue(clock.instant()) || row.clearedAt() != null) throw ApiException.expired();
        if (row.status().closed() || !row.changedAt().equals(expectedAt)) throw stale();
    }

    private void checkWindow(Record row) {
        if (row.form().window(clock.instant()) != Form.Window.OPEN) {
            throw ApiException.conflict("The application deadline has passed. Check the official notice.");
        }
    }

    private static void require(Record row, Status... allowed) {
        if (!List.of(allowed).contains(row.status())) throw stale();
    }

    private static ApiException stale() {
        return ApiException.conflict("This application has changed. Refresh and check its current status.");
    }

    public Responses.Download download(Identity user, String id, String slot) {
        var row = forms.forShop(shops.requireMember(user).shopId(), id, false);
        if (row.overdue(clock.instant()) || row.clearedAt() != null) throw ApiException.expired();
        return uploads.link(row.shop(), id, Purpose.FORM, slot);
    }

    public Responses.Download acknowledgement(Identity user, String id) {
        return acknowledgement(forms.forShop(shops.requireMember(user).shopId(), id, false));
    }

    public Responses.Download acknowledgement(String token) {
        return acknowledgement(forms.forTracking(tokens.trackingHash(token), false));
    }

    private Responses.Download acknowledgement(Record row) {
        require(row, COMPLETED);
        return uploads.link(row.shop(), row.id(), Purpose.ACK, "ack");
    }

    public Responses.Download qr(String token) {
        var row = forms.forTracking(tokens.trackingHash(token), false);
        return payments.qr(row.shop(), row.id());
    }

    @Scheduled(fixedDelayString = "${printdrop.cleanup-delay}")
    @Transactional
    public void clean() {
        var now = clock.instant();
        for (var row : forms.expired(now)) forms.clear(row, now);
    }
}
