package me.chetqn.printdrop.security;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import me.chetqn.printdrop.config.PrintDropProperties;
import org.apache.commons.codec.binary.Base32;
import org.springframework.stereotype.Component;

@Component
public final class AdminAuthenticator {
    private final SecureRandom random = new SecureRandom();
    private final SecretKeySpec key;

    public AdminAuthenticator(PrintDropProperties config) {
        // Separate this key from order signatures even when the application has a single root secret.
        var root = Base64.getDecoder().decode(config.tokenKey());
        key = new SecretKeySpec(mac("HmacSHA256", root, "PrintDrop/admin/totp/v1".getBytes(UTF_8)), "AES");
    }

    public byte[] generate() { return randomBytes(20); }

    public String encode(byte[] secret) { return new Base32().encodeToString(secret); }

    public String recoveryKey() { return HexFormat.of().formatHex(randomBytes(16)); }

    public byte[] digest(String text) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(text.getBytes(UTF_8));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private byte[] randomBytes(int length) {
        byte[] bytes = new byte[length];
        random.nextBytes(bytes);
        return bytes;
    }

    // Bind the encrypted seed to the signed identity. No plaintext seed in Spring Session or MySQL.
    public byte[] protect(Identity user, byte[] secret) {
        byte[] iv = randomBytes(12);
        var encrypted = crypt(Cipher.ENCRYPT_MODE, user, iv, secret);
        return ByteBuffer.allocate(iv.length + encrypted.length).put(iv).put(encrypted).array();
    }

    public byte[] open(Identity user, byte[] box) {
        return crypt(Cipher.DECRYPT_MODE, user, Arrays.copyOf(box, 12), Arrays.copyOfRange(box, 12, box.length));
    }

    private byte[] crypt(int mode, Identity user, byte[] iv, byte[] input) {
        try {
            var aes = Cipher.getInstance("AES/GCM/NoPadding");
            aes.init(mode, key, new GCMParameterSpec(128, iv));
            aes.updateAAD((user.issuer() + "\n" + user.subject()).getBytes(UTF_8));
            return aes.doFinal(input);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Cannot read the PrintDrop authenticator.", ex);
        }
    }

    // RFC 6238 with a 30s period, six digits and the default SHA-1 HMAC for authenticator apps.
    // The caller commits the accepted step under a row lock, including at enrollment.
    public long match(byte[] secret, String code, Instant now, long lastStep) {
        if (code == null || !code.matches("[0-9]{6}")) return -1;
        long current = now.getEpochSecond() / 30;
        for (long step = current + 1; step >= current - 1 && step > lastStep; step--) {
            byte[] hash = mac("HmacSHA1", secret, ByteBuffer.allocate(8).putLong(step).array());
            int number = ByteBuffer.wrap(hash).getInt(hash[hash.length - 1] & 15) & Integer.MAX_VALUE;
            var expected = String.format(Locale.ROOT, "%06d", number % 1_000_000);
            if (MessageDigest.isEqual(expected.getBytes(UTF_8), code.getBytes(UTF_8))) return step;
        }
        return -1;
    }

    private static byte[] mac(String algorithm, byte[] key, byte[] data) {
        try {
            var mac = Mac.getInstance(algorithm);
            mac.init(new SecretKeySpec(key, algorithm));
            return mac.doFinal(data);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
