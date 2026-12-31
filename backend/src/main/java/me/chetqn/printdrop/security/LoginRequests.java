package me.chetqn.printdrop.security;

import java.time.Clock;
import java.time.Duration;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.oauth2.client.web.AuthorizationRequestRepository;
import org.springframework.security.oauth2.client.web.HttpSessionOAuth2AuthorizationRequestRepository;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;

// Give the PKCE verifier and state a shorter lifetime than a signed-in shop session.
public final class LoginRequests implements AuthorizationRequestRepository<OAuth2AuthorizationRequest> {
    private static final String DEADLINE = LoginRequests.class.getName() + ".deadline";
    private final HttpSessionOAuth2AuthorizationRequestRepository requests = new HttpSessionOAuth2AuthorizationRequestRepository();
    private final Clock clock;

    public LoginRequests(Clock clock) { this.clock = clock; }

    @Override
    public OAuth2AuthorizationRequest loadAuthorizationRequest(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session == null || !(session.getAttribute(DEADLINE) instanceof Long until) || clock.millis() >= until) {
            return null;
        }
        return requests.loadAuthorizationRequest(request);
    }

    @Override
    public void saveAuthorizationRequest(OAuth2AuthorizationRequest auth, HttpServletRequest request,
                                          HttpServletResponse response) {
        requests.saveAuthorizationRequest(auth, request, response);
        if (auth != null) request.getSession().setAttribute(DEADLINE, clock.millis() + Duration.ofMinutes(10).toMillis());
    }

    @Override
    public OAuth2AuthorizationRequest removeAuthorizationRequest(HttpServletRequest request, HttpServletResponse response) {
        var result = loadAuthorizationRequest(request);
        if (requests.removeAuthorizationRequest(request, response) != null) {
            request.getSession().removeAttribute(DEADLINE);
        }
        return result;
    }
}
