package me.chetqn.printdrop.controller;

import java.net.URI;

import jakarta.servlet.http.HttpServletRequest;
import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.dto.Responses;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.service.AdminAccess;
import me.chetqn.printdrop.service.ShopService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class SessionController {
    private final ShopService shops;
    private final PrintDropProperties config;

    public SessionController(ShopService shops, PrintDropProperties config) {
        this.shops = shops;
        this.config = config;
    }

    @GetMapping("/auth/login")
    ResponseEntity<Void> login(HttpServletRequest request) {
        boolean admin = "1".equals(request.getParameter("admin"));
        if (admin) request.getSession().setAttribute(AdminAccess.RETURN_TO_ADMIN, true);
        else if (request.getSession(false) != null) request.getSession().removeAttribute(AdminAccess.RETURN_TO_ADMIN);
        String target = config.auth().enabled() ? "/auth/connect/chetqn" : admin ? "/admin?error=1" : "/sign-in?error=1";
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(target)).build();
    }

    @GetMapping("/api/session")
    Responses.Session session(@AuthenticationPrincipal Identity user, CsrfToken csrf) {
        if (user == null) return new Responses.Session(null, null);
        return new Responses.Session(shops.member(user), csrf.getToken());
    }
}
