package me.chetqn.printdrop.config;

import java.io.IOException;
import java.time.Clock;
import java.util.List;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import me.chetqn.printdrop.security.DiscardTokens;
import me.chetqn.printdrop.security.Identity;
import me.chetqn.printdrop.security.LoginRequests;
import me.chetqn.printdrop.security.RequestGuard;
import me.chetqn.printdrop.service.AdminAccess;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.oidc.authentication.OidcIdTokenDecoderFactory;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.registration.ClientRegistrations;
import org.springframework.security.oauth2.core.ClientAuthenticationMethod;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwtDecoderFactory;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import org.springframework.session.jdbc.MySqlJdbcIndexedSessionRepositoryCustomizer;
import tools.jackson.databind.ObjectMapper;

@Configuration(proxyBeanMethods = false)
public class SecurityConfig {
    private final HttpSessionSecurityContextRepository sessions = new HttpSessionSecurityContextRepository();
    private final HttpSessionCsrfTokenRepository csrf = new HttpSessionCsrfTokenRepository();

    @Bean
    MySqlJdbcIndexedSessionRepositoryCustomizer sessionQueries() {
        return new MySqlJdbcIndexedSessionRepositoryCustomizer();
    }

    @Bean
    ClientRegistrationRepository registrations(PrintDropProperties config, Environment env) {
        var auth = config.auth();
        if (env.matchesProfiles("prod")) {
            if (env.matchesProfiles("local")) throw new IllegalStateException("Choose only one environment");
            config.verifyProduction();
        }
        if (!auth.enabled()) return id -> null;

        var client = ClientRegistrations.fromOidcIssuerLocation(auth.issuer().toString())
                .registrationId("chetqn").clientId(auth.clientId()).clientSecret(auth.clientSecret())
                .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
                .clientSettings(ClientRegistration.ClientSettings.builder().requireProofKey(true).build())
                .redirectUri(config.origin() + "/auth/callback").scope("openid", "profile").build();
        return id -> "chetqn".equals(id) ? client : null;
    }

    @Bean
    JwtDecoderFactory<ClientRegistration> idTokenDecoderFactory() {
        var decoder = new OidcIdTokenDecoderFactory();
        decoder.setJwsAlgorithmResolver(client -> SignatureAlgorithm.ES256);
        return decoder;
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, PrintDropProperties config, ObjectMapper json,
                                 ClientRegistrationRepository clients, Clock clock, AdminAccess admins) throws Exception {
        var guard = new RequestGuard(json, config.origin().toString());
        csrf.setHeaderName("X-CSRF-Token");
        http.addFilterAfter(guard, SecurityContextHolderFilter.class)
                .securityContext(c -> c.securityContextRepository(sessions))
                .requestCache(AbstractHttpConfigurer::disable)
                .csrf(c -> c.csrfTokenRepository(csrf).csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
                        .ignoringRequestMatchers("/api/public/**"))
                .logout(l -> l.logoutUrl("/api/logout").logoutSuccessHandler((req, res, auth) -> res.setStatus(204)))
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.GET, "/auth/login", "/auth/connect/chetqn", "/auth/callback",
                                "/api/session", "/actuator/health", "/actuator/health/**").permitAll()
                        .requestMatchers("/api/public/**", "/error").permitAll()
                        .requestMatchers("/api/admin/access", "/api/admin/access/**").hasRole("MEMBER")
                        .requestMatchers("/api/admin/**").access((auth, ctx) -> new AuthorizationDecision(
                                auth.get().getPrincipal() instanceof Identity user &&
                                        admins.allowed(user, ctx.getRequest().getSession(false))))
                        .requestMatchers("/api/shop", "/api/shop/**").hasRole("MEMBER")
                        .anyRequest().denyAll())
                .exceptionHandling(e -> e
                        .authenticationEntryPoint((req, res, ex) -> guard.reject(res, 401, "Please sign in again."))
                        .accessDeniedHandler((req, res, ex) -> guard.reject(res, 403, "Access denied. Refresh and try again.")));

        if (config.auth().enabled()) {
            var users = new OidcUserService();
            users.setRetrieveUserInfo(request -> false); // The signed ID token already contains name and sub.
            http.oauth2Login(oidc -> oidc.clientRegistrationRepository(clients)
                    .loginPage("/auth/login")
                    .authorizationEndpoint(a -> a.baseUri("/auth/connect")
                            .authorizationRequestRepository(new LoginRequests(clock)))
                    .redirectionEndpoint(r -> r.baseUri("/auth/callback"))
                    .userInfoEndpoint(u -> u.oidcUserService(users))
                    .authorizedClientRepository(new DiscardTokens())
                    .securityContextRepository(new RequestAttributeSecurityContextRepository())
                    .successHandler(this::signedIn)
                    .failureHandler((req, res, ex) -> res.sendRedirect(
                            adminDestination(req) ? "/admin?error=1" : "/sign-in?error=1")));
        }
        return http.build();
    }

    private void signedIn(HttpServletRequest req, HttpServletResponse res, Authentication auth) throws IOException {
        var user = (OidcUser) auth.getPrincipal();
        String name = user.getFullName();
        var identity = new Identity(user.getIssuer().toString(), user.getSubject(),
                name == null || name.isBlank() ? "Shop member" : name);
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(
                identity, null, List.of(new SimpleGrantedAuthority("ROLE_MEMBER"))));
        SecurityContextHolder.setContext(context);
        // Concurrent dashboard tabs must read the same CSRF token on the first session fetch.
        csrf.saveToken(csrf.generateToken(req), req, res);
        sessions.saveContext(context, req, res);
        AdminAccess.clear(req.getSession());
        res.sendRedirect(adminDestination(req) ? "/admin" : "/dashboard");
    }

    private boolean adminDestination(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session == null) return false;
        boolean admin = Boolean.TRUE.equals(session.getAttribute(AdminAccess.RETURN_TO_ADMIN));
        session.removeAttribute(AdminAccess.RETURN_TO_ADMIN);
        return admin;
    }
}
