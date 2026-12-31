package me.chetqn.printdrop.service;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Asset.Purpose;
import me.chetqn.printdrop.entity.Payment.*;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.exception.ApiException;
import me.chetqn.printdrop.repository.*;
import me.chetqn.printdrop.repository.PaymentRepository.Entry;
import me.chetqn.printdrop.security.Identity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PaymentService {
    private final ShopRepository shops;
    private final ServiceRepository services;
    private final AttachmentService uploads;
    private final PaymentRepository payments;
    private final Clock clock;

    public PaymentService(ShopRepository shops, ServiceRepository services,
                          AttachmentService uploads, PaymentRepository payments, Clock clock) {
        this.shops=shops;
        this.services=services;
        this.uploads=uploads;
        this.payments=payments;
        this.clock=clock;
    }

    public void open(String shop, String id, String code, String kind, long amount) {
        payments.open(id,shop,kind,code,amount);
    }

    public Receipt receipt(String shop, String id, boolean staff) {
        return payments.find(shop,id,false).map(entry -> {
            var settings=services.settings(shop);
            boolean payable=payments.payable(entry,clock.instant());
            if (!payable && entry.method()==null) return null;
            return new Receipt(entry.amount(),entry.method(),entry.paidAt(),staff ? entry.confirmedBy() : null,
                    payable ? settings.upiId() : null,payable && settings.hasQr(),entry.adjustment());
        }).orElse(null);
    }

    private Entry due(String shop, String id) {
        var entry=payments.find(shop,id,true).orElseThrow(ApiException::missing);
        if (!payments.payable(entry,clock.instant())) throw ApiException.conflict("Payment is no longer pending.");
        return entry;
    }

    @Transactional
    public Responses.Download qr(String shop,String id) {
        due(shop,id);
        return uploads.link(shop,shop,Purpose.QR,"upi");
    }

    @Transactional
    public Receipt confirm(Identity user,String id,Confirm request) {
        var member=shops.requireMember(user);
        var entry=due(member.shopId(),id);
        if (entry.amount()!=request.amount()) throw ApiException.conflict("Confirm the exact final amount.");
        if (request.method()==Method.CASH && request.reference()!=null) throw ApiException.invalid("Use a reference for UPI only.");
        payments.confirm(entry,request,clock.instant(),member.id());
        return receipt(member.shopId(),id,true);
    }

    @Transactional
    public Receipt adjust(Identity user,String id,Adjustment request) {
        var owner=shops.requireMember(user);
        if (owner.role()!=Shop.Role.OWNER) throw ApiException.forbidden();
        var entry=payments.find(owner.shopId(),id,true).orElseThrow(ApiException::missing);
        payments.adjust(entry,request.note().strip(),owner.id(),clock.instant());
        return receipt(owner.shopId(),id,true);
    }

    public Day day(Identity user) {
        var now=clock.instant();
        return payments.day(shops.requireMember(user).shopId(),LocalDate.ofInstant(now,ZoneId.of("Asia/Kolkata")),now);
    }
}
