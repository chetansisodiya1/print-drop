package me.chetqn.printdrop.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizedClientRepository;

// Chetqn Auth authenticates the user. PrintDrop never calls another API on their behalf.
public final class DiscardTokens implements OAuth2AuthorizedClientRepository {
    @Override
    public <T extends OAuth2AuthorizedClient> T loadAuthorizedClient(String id, Authentication user,
                                                                    HttpServletRequest request) { return null; }

    @Override
    public void saveAuthorizedClient(OAuth2AuthorizedClient client, Authentication user,
                                     HttpServletRequest request, HttpServletResponse response) {}

    @Override
    public void removeAuthorizedClient(String id, Authentication user,
                                       HttpServletRequest request, HttpServletResponse response) {}
}
