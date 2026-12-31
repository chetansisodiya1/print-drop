package me.chetqn.printdrop.storage;

import java.io.IOException;
import java.time.Duration;
import java.util.TreeMap;

import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.dto.Responses.Target;
import me.chetqn.printdrop.entity.OrderFile.Stored;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

@Component
public class DocumentStore {
    private final S3Client s3;
    private final S3Presigner signer;
    private final String bucket;

    public DocumentStore(S3Client s3, S3Presigner signer, PrintDropProperties config) {
        this.s3 = s3;
        this.signer = signer;
        this.bucket = config.storage().bucket();
    }

    public Target upload(Stored stored, Duration validity) {
        var file = stored.file();
        // Signed create-only PUTs keep the validated bytes immutable even if an upload URL is replayed.
        var request = PutObjectRequest.builder().bucket(bucket).key(stored.key()).ifNoneMatch("*")
                .contentLength(file.sizeBytes()).contentType(file.contentType())
                .cacheControl("private, no-store").contentDisposition("attachment").build();
        var signed = signer.presignPutObject(p -> p.signatureDuration(validity).putObjectRequest(request));
        var headers = new TreeMap<String, String>(String.CASE_INSENSITIVE_ORDER);
        signed.signedHeaders().forEach((k, v) -> headers.put(k, String.join(",", v)));
        // User agents derive these two headers from the target URL and Blob.
        headers.remove("host");
        if (headers.remove("content-length") == null || !headers.containsKey("if-none-match")
                || !headers.containsKey("content-type")) {
            throw new IllegalStateException("Upload signature is missing required constraints");
        }
        return new Target(file.id(), signed.url().toExternalForm(), headers);
    }

    public String download(String key, Duration validity) {
        var request = GetObjectRequest.builder().bucket(bucket).key(key).build();
        return signer.presignGetObject(p -> p.signatureDuration(validity).getObjectRequest(request))
                .url().toExternalForm();
    }

    public boolean exists(String key) {
        try {
            s3.headObject(r -> r.bucket(bucket).key(key));
            return true;
        } catch (S3Exception ex) {
            if (ex.statusCode() == 404) return false;
            throw ApiException.unavailable();
        } catch (SdkException ex) {
            throw ApiException.unavailable();
        }
    }

    public byte[] read(Stored stored) {
        var file = stored.file();
        int size = Math.toIntExact(file.sizeBytes());
        try (var stream = s3.getObject(r -> r.bucket(bucket).key(stored.key()))) {
            var metadata = stream.response();
            if (!Long.valueOf(size).equals(metadata.contentLength()) || !file.contentType().equals(metadata.contentType())
                    || metadata.contentEncoding() != null) {
                stream.abort();
                throw ApiException.invalid("The uploaded file does not match its size or type.");
            }
            byte[] bytes = new byte[size];
            if (stream.readNBytes(bytes, 0, size) != size || stream.read() != -1) {
                throw ApiException.invalid("Incomplete upload. Select the file again.");
            }
            return bytes;
        } catch (S3Exception ex) {
            if (ex.statusCode() == 404) throw ApiException.conflict("Finish uploading every file before sending.");
            throw ApiException.unavailable();
        } catch (IOException | SdkException ex) {
            throw ApiException.unavailable();
        }
    }

    public void delete(String key) {
        try {
            s3.deleteObject(r -> r.bucket(bucket).key(key));
        } catch (SdkException ex) {
            throw ApiException.unavailable();
        }
    }
}
