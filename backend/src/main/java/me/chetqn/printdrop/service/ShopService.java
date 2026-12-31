package me.chetqn.printdrop.service;

import java.time.Clock;
import java.util.HashSet;
import java.util.List;

import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.entity.Price;
import me.chetqn.printdrop.repository.ServiceRepository;
import me.chetqn.printdrop.entity.Shop.Membership;
import me.chetqn.printdrop.entity.Shop.Role;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.ShopRepository;
import me.chetqn.printdrop.security.Identity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;

@Service
public class ShopService {
    private final ShopRepository shops;
    private final Clock clock;
    private final String shopOrigin;
    private final StorageBudget budget;
    private final ServiceRepository services;

    public ShopService(ShopRepository shops, Clock clock, PrintDropProperties config, StorageBudget budget,
                       ServiceRepository services) {
        this.services = services;
        this.budget = budget;
        this.shops = shops;
        this.clock = clock;
        this.shopOrigin = config.shopOrigin();
    }

    public Responses.Member member(Identity user) {
        return shops.membership(user)
                .map(m -> new Responses.Member(user.displayName(), m.role(), m.shop(), shopOrigin, m.restriction(), m.intake()))
                .orElseGet(() -> new Responses.Member(user.displayName(), Role.OWNER, null, shopOrigin, null, shops.intake()));
    }

    public Responses.PublicShop publicShop(String slug) {
        var counter = shops.bySlug(slug);
        var settings = services.settings(counter.id());
        return new Responses.PublicShop(counter.shop(), budget.availability(counter.id()).uploadsPaused(),
                new Price.Published(settings.version(), settings.card().published()));
    }

    public Responses.QueueCounts queueCounts(Identity user) {
        return shops.queueCounts(shops.requireMember(user).shopId(), clock.instant());
    }

    public Responses.Availability availability(Identity user) {
        return budget.availability(shops.requireMember(user).shopId());
    }

    public Responses.Storage storage(Identity user) {
        return budget.dashboard(user, requireOwner(user).shopId());
    }

    public Responses.Storage pauseStorage(Identity user, boolean paused) {
        return budget.pause(user, requireOwner(user).shopId(), paused);
    }

    @Transactional
    public Shop create(Identity owner, Shop shop) {
        if (shops.membership(owner).isPresent()) throw ApiException.conflict("This account already has a shop.");
        validate(shop);
        shops.create(shop, owner, clock.instant());
        return shop;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Shop update(Identity user, Shop shop) {
        var owner = requireOwner(user);
        if (!owner.shop().slug().equals(shop.slug())) {
            throw ApiException.conflict("The shop link must stay the same so printed QR codes keep working.");
        }
        validate(shop);
        shops.byId(owner.shopId(), true);
        Pricing.validate(services.settings(owner.shopId()).card().published(), shop);
        shops.update(owner.shopId(), shop);
        return shop;
    }

    public List<Responses.Staff> staff(Identity user) {
        return shops.staff(requireOwner(user).shopId());
    }

    public Responses.Staff addStaff(Identity user, String accountId) {
        String shopId = requireOwner(user).shopId();
        String id = shops.addMember(shopId, user.issuer(), accountId, Role.STAFF, clock.instant());
        return new Responses.Staff(id, accountId);
    }

    public void removeStaff(Identity user, String memberId) {
        shops.removeStaff(requireOwner(user).shopId(), memberId);
    }

    Membership requireOwner(Identity user) {
        var member = shops.requireMember(user);
        if (member.role() != Role.OWNER) throw ApiException.forbidden();
        return member;
    }

    private void validate(Shop shop) {
        if (new HashSet<>(shop.sizes()).size() != shop.sizes().size()) {
            throw ApiException.invalid("Choose each paper size only once.");
        }
    }
}
