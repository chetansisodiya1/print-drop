package me.chetqn.printdrop.security;

import java.io.Serializable;
import java.security.Principal;

public record Identity(String issuer, String subject, String displayName) implements Principal, Serializable {
    @Override
    public String getName() { return subject; }
}
