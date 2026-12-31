package me.chetqn.printdrop.controller;

import java.util.List;

import jakarta.validation.Valid;
import me.chetqn.printdrop.dto.Requests;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.service.ShopService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ShopController {
    private final ShopService shops;

    public ShopController(ShopService shops) { this.shops = shops; }

    @GetMapping("/api/public/shops/{slug}")
    Responses.PublicShop shop(@PathVariable String slug) {
        return shops.publicShop(slug);
    }

    @PostMapping("/api/shop")
    @ResponseStatus(HttpStatus.CREATED)
    Shop create(@AuthenticationPrincipal Identity user, @Valid @RequestBody Shop shop) {
        return shops.create(user, shop);
    }

    @PutMapping("/api/shop")
    Shop update(@AuthenticationPrincipal Identity user, @Valid @RequestBody Shop shop) {
        return shops.update(user, shop);
    }

    @GetMapping("/api/shop/queue-counts")
    Responses.QueueCounts queueCounts(@AuthenticationPrincipal Identity user) {
        return shops.queueCounts(user);
    }

    @GetMapping("/api/shop/availability")
    Responses.Availability availability(@AuthenticationPrincipal Identity user) {
        return shops.availability(user);
    }

    @GetMapping("/api/shop/storage")
    Responses.Storage storage(@AuthenticationPrincipal Identity user) {
        return shops.storage(user);
    }

    @PutMapping("/api/shop/storage/pause")
    Responses.Storage pause(@AuthenticationPrincipal Identity user, @Valid @RequestBody Requests.StoragePause request) {
        return shops.pauseStorage(user, request.paused());
    }

    @GetMapping("/api/shop/staff")
    List<Responses.Staff> staff(@AuthenticationPrincipal Identity user) {
        return shops.staff(user);
    }

    @PostMapping("/api/shop/staff")
    @ResponseStatus(HttpStatus.CREATED)
    Responses.Staff addStaff(@AuthenticationPrincipal Identity user, @Valid @RequestBody Requests.Staff staff) {
        return shops.addStaff(user, staff.accountId());
    }

    @DeleteMapping("/api/shop/staff/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void removeStaff(@AuthenticationPrincipal Identity user, @PathVariable String id) {
        shops.removeStaff(user, id);
    }
}
