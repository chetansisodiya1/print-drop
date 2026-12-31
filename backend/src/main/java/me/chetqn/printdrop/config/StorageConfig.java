package me.chetqn.printdrop.config;

import java.time.Duration;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.retries.StandardRetryStrategy;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

@Configuration(proxyBeanMethods = false)
public class StorageConfig {
    private static final S3Configuration PATH_STYLE = S3Configuration.builder().pathStyleAccessEnabled(true).build();

    @Bean
    S3Client s3(PrintDropProperties config) {
        var storage = config.storage();
        return S3Client.builder().endpointOverride(storage.endpoint()).region(Region.of(storage.region()))
                .credentialsProvider(credentials(storage)).serviceConfiguration(PATH_STYLE)
                .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
                .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED)
                .overrideConfiguration(c -> {
                    c.apiCallTimeout(Duration.ofSeconds(20)).apiCallAttemptTimeout(Duration.ofSeconds(12));
                    if (storage.provider() == PrintDropProperties.StorageProvider.R2) {
                        // Keep retries visible to the budget. The cleanup worker retries failed deletes.
                        c.retryStrategy(StandardRetryStrategy.builder().maxAttempts(1).build());
                    }
                })
                .build();
    }

    @Bean
    S3Presigner presigner(PrintDropProperties config) {
        var storage = config.storage();
        return S3Presigner.builder().endpointOverride(storage.endpoint()).region(Region.of(storage.region()))
                .credentialsProvider(credentials(storage)).serviceConfiguration(PATH_STYLE).build();
    }

    private StaticCredentialsProvider credentials(PrintDropProperties.Storage storage) {
        return StaticCredentialsProvider.create(AwsBasicCredentials.create(storage.accessKey(), storage.secretKey()));
    }
}
