package me.chetqn.printdrop.service;

import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import me.chetqn.printdrop.dto.Requests;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Asset.Claim;
import me.chetqn.printdrop.entity.Asset.Purpose;
import me.chetqn.printdrop.entity.Price.Settings;
import me.chetqn.printdrop.entity.Price.Card;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.AssetRepository;
import me.chetqn.printdrop.repository.ServiceRepository;
import me.chetqn.printdrop.repository.ShopRepository;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.security.OrderTokens;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CounterService {
    private final ShopService owners;
    private final ShopRepository shops;
    private final ServiceRepository services;
    private final AttachmentService uploads;
    private final AssetRepository assets;
    private final OrderTokens tokens;
    private final Clock clock;

    public CounterService(ShopService owners, ShopRepository shops, ServiceRepository services,
                          AttachmentService uploads, AssetRepository assets, OrderTokens tokens, Clock clock) {
        this.owners = owners;
        this.shops = shops;
        this.services = services;
        this.uploads = uploads;
        this.assets = assets;
        this.tokens = tokens;
        this.clock = clock;
    }

    public Settings settings(Identity user) {
        return services.settings(owners.requireOwner(user).shopId());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Settings update(Identity user, Requests.Services request) {
        var id = owners.requireOwner(user).shopId();
        var shop = shops.byId(id, true);
        var settings = request.settings();
        var previous = services.settings(id);
        if (previous.version() != settings.version()) {
            throw ApiException.conflict("Shop services changed. Refresh before saving.");
        }
        var card = settings.card();
        var saved = previous.card();
        // Pausing hides print options without losing the owner's last saved tiers or fees.
        if (card.paused() || (card.rates().isEmpty() && !saved.rates().isEmpty())) {
            card = new Card(saved.rates(), saved.extras(), saved.urgentFee(), card.formFee(), !saved.rates().isEmpty());
            settings = new Settings(settings.version(), card, settings.upiId(), settings.hasQr());
        }
        Pricing.validate(card.published(), shop);
        if (!Boolean.TRUE.equals(request.confirmFreeRates()) && card.published().rates().stream()
                .anyMatch(rate -> rate.price() == 0 && !saved.published().rates().contains(rate))) {
            throw ApiException.invalid("Confirm the free print rates before publishing them.");
        }
        String qr = services.qrId(id);
        if (request.qr() != null) {
            if (request.removeQr()) throw ApiException.invalid("Choose a QR or remove the existing one.");
            uploads.bind(request.qr(), id, id, Purpose.QR, "upi", null);
            qr = request.qr().id();
        } else if (request.removeQr()) {
            uploads.unlink(id, id, Purpose.QR, "upi");
            qr = null;
        }
        services.save(id, settings, qr);
        return services.settings(id);
    }

    public Responses.Download qr(Identity user) {
        var id = owners.requireOwner(user).shopId();
        return uploads.link(id, id, Purpose.QR, "upi");
    }

    @Transactional
    public Responses.Handoff share(Identity user, Claim claim) {
        String shop = shops.requireMember(user).shopId();
        String id = UUID.randomUUID().toString();
        String token = tokens.tracking("scan:" + id);
        var expires = clock.instant().plus(Duration.ofHours(1));
        uploads.bind(claim, shop, id, Purpose.SCAN, "scan", expires);
        assets.share(id, shop, tokens.trackingHash(token), expires);
        return new Responses.Handoff(token, expires);
    }

    public Responses.Download scan(String token) {
        var handoff = assets.scan(tokens.trackingHash(token), clock.instant());
        return uploads.link(handoff.shopId(), handoff.id(), Purpose.SCAN, "scan");
    }
}
