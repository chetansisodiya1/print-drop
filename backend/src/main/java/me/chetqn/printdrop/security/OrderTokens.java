package me.chetqn.printdrop.security;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.regex.Pattern;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.stereotype.Component;

@Component
public final class OrderTokens {
    private static final String ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    private static final Pattern IDEMPOTENCY_KEY = Pattern.compile("[A-Za-z0-9_-]{16,128}");
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_-]{43}");
    private final SecureRandom random = new SecureRandom();
    private final SecretKeySpec secret;

    public OrderTokens(PrintDropProperties config) {
        secret = new SecretKeySpec(Base64.getDecoder().decode(config.tokenKey()), "HmacSHA256");
    }

    public String counterCode() {
        var code = new StringBuilder("PD-");
        for (int i = 0; i < 4; i++) code.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
        return code.toString();
    }

    public byte[] requestHash(String key) {
        if (key == null || !IDEMPOTENCY_KEY.matcher(key).matches()) {
            throw ApiException.invalid("Supply a unique Idempotency-Key for this request.");
        }
        return hash(key);
    }

    public String upload(String jobId) { return sign("upload:", jobId); }

    public void verifyUpload(String jobId, String token) {
        if (!MessageDigest.isEqual(upload(jobId).getBytes(UTF_8), token.getBytes(UTF_8))) {
            throw ApiException.missing();
        }
    }

    public String tracking(String jobId) { return sign("track:", jobId); }

    public byte[] trackingHash(String token) {
        if (!TOKEN.matcher(token).matches()) throw ApiException.missing();
        return hash(token);
    }

    // A lost response can be regenerated without storing bearer tokens in the database.
    private String sign(String purpose, String id) {
        try {
            Mac mac = Mac.getInstance(secret.getAlgorithm());
            mac.init(secret);
            return Base64.getUrlEncoder().withoutPadding().encodeToString(mac.doFinal((purpose + id).getBytes(UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private byte[] hash(String text) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(text.getBytes(UTF_8));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
