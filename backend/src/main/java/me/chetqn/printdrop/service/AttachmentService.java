package me.chetqn.printdrop.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Asset.*;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.AssetRepository;
import me.chetqn.printdrop.repository.ShopRepository;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.security.OrderTokens;
import me.chetqn.printdrop.storage.DocumentStore;
import me.chetqn.printdrop.storage.DocumentVerifier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class AttachmentService {
    private static final Logger log = LoggerFactory.getLogger(AttachmentService.class);
    private final AssetRepository assets;
    private final ShopRepository shops;
    private final StorageBudget budget;
    private final DocumentStore store;
    private final DocumentVerifier verifier;
    private final OrderTokens tokens;
    private final Clock clock;
    private final TransactionTemplate tx;

    public AttachmentService(AssetRepository assets, ShopRepository shops, StorageBudget budget, DocumentStore store,
                             DocumentVerifier verifier, OrderTokens tokens, Clock clock, TransactionTemplate tx) {
        this.assets=assets;
        this.shops=shops;
        this.budget=budget;
        this.store=store;
        this.verifier=verifier;
        this.tokens=tokens;
        this.clock=clock;
        this.tx=tx;
    }

    @Transactional
    public Responses.UploadPlan guest(String slug, Plan plan) {
        var counter=shops.bySlug(slug);
        if (plan.purpose()!=Purpose.FORM) throw ApiException.forbidden();
        if (!counter.shop().open()) throw ApiException.conflict("The shop is closed.");
        return stage(counter.id(),counter.shop(),plan);
    }

    @Transactional
    public Responses.UploadPlan staff(Identity user, Plan plan) {
        var member=shops.requireMember(user);
        if (plan.purpose()==Purpose.QR && member.role()!=Shop.Role.OWNER) throw ApiException.forbidden();
        if (plan.purpose()==Purpose.FORM || plan.purpose()==Purpose.PROOF) throw ApiException.forbidden();
        return stage(member.shopId(),member.shop(),plan);
    }

    private Responses.UploadPlan stage(String shopId, Shop shop, Plan plan) {
        var f=plan.file();
        boolean image=plan.purpose()==Purpose.QR;
        if (image && f.pdf()) throw ApiException.invalid("Select a PNG or JPG.");
        if (f.sizeBytes()>Math.min(shop.maxFileMB(), image ? 5 : 20)*1024L*1024) throw ApiException.large();
        if ((!f.pdf() && f.pageCount()!=1) || !f.pageRange().isBlank() || f.copies()!=1) {
            throw ApiException.invalid("Use the original document without print options.");
        }
        String id=UUID.randomUUID().toString();
        var file=new Pending(id,shopId,plan.purpose(),f,false);
        budget.reserveUpload(shopId, List.of(f));
        assets.stage(file,clock.instant().plus(Duration.ofMinutes(30)));
        return new Responses.UploadPlan(id,tokens.upload("asset:"+id),List.of(store.upload(file.stored(),Duration.ofMinutes(5))));
    }

    public void verify(Claim claim) {
        tokens.verifyUpload("asset:"+claim.id(),claim.token());
        var pending=assets.draft(claim.id(),clock.instant(),false);
        if (pending.purpose()==Purpose.PROOF) throw ApiException.expired();
        if (pending.verified()) return;
        budget.checkSubmission(pending.shop(), List.of(pending.file()));
        budget.reserveChecks(1,true);
        verifier.verify(List.of(pending.stored()));
        assets.verified(pending.id(),clock.instant());
    }

    // Caller holds the parent row lock. A verified upload can belong to exactly one slot.
    @Transactional
    public OrderFile bind(Claim claim, String shop, String parent, Purpose type, String slot, Instant until) {
        tokens.verifyUpload("asset:"+claim.id(),claim.token());
        Instant now=clock.instant();
        var file=assets.draft(claim.id(),now,true);
        if (!file.shop().equals(shop) || file.purpose()!=type || !file.verified()) throw ApiException.forbidden();
        budget.checkSubmission(shop, List.of(file.file()));
        unlink(shop,parent,type,slot);
        assets.bind(file.id(),parent,slot,now,until);
        return file.file();
    }

    public void unlink(String shop, String parent, Purpose type, String slot) {
        assets.unlink(shop,parent,type,slot,clock.instant().plusSeconds(600));
    }

    public Responses.Download link(String shop, String parent, Purpose type, String slot) {
        var file=assets.bound(shop,parent,type,slot,clock.instant()).orElseThrow(ApiException::expired);
        budget.reserveDownload();
        long remaining = file.until() == null ? 45 : Duration.between(clock.instant(),file.until()).toSeconds();
        if (remaining < 1) throw ApiException.expired();
        return new Responses.Download(store.download(file.file().stored().key(),Duration.ofSeconds(Math.min(45,remaining))));
    }

    @Scheduled(fixedDelayString="${printdrop.cleanup-delay}")
    public void clean() {
        assets.clearScans(clock.instant());
        for (int i=0;i<100;i++) {
            var file=tx.execute(t -> assets.next(clock.instant())).orElse(null);
            if (file==null) return;
            try {
                store.delete(file.stored().key());
                tx.executeWithoutResult(t -> {
                    if (assets.remove(file.id())) budget.release(file.shop(),file.file().sizeBytes());
                });
            } catch (ApiException ex) {
                log.warn("Attachment cleanup unavailable. Retrying after the lease expires.");
                return;
            }
        }
    }
}
