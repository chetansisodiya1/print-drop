package me.chetqn.printdrop.service;

import java.io.IOException;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.util.*;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import me.chetqn.printdrop.service.FreeSourceHttp.Response;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.config.*;
import org.apache.hc.client5.http.impl.classic.*;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.util.TimeValue;
import org.apache.hc.core5.util.Timeout;

/** Try the publisher's alternative DNS addresses during connection, never replay a sent HTTP request. */
final class PublicFeedTransport implements FreeSourceHttp.Transport {
    private final CloseableHttpClient client;
    private final ScheduledThreadPoolExecutor timeouts = new ScheduledThreadPoolExecutor(1,
            Thread.ofPlatform().daemon().name("public-feed-timeout").factory());

    PublicFeedTransport() {
        timeouts.setRemoveOnCancelPolicy(true);
        var pool = PoolingHttpClientConnectionManagerBuilder.create()
                .setMaxConnTotal(10).setMaxConnPerRoute(5)
                .setDefaultConnectionConfig(ConnectionConfig.custom()
                        .setConnectTimeout(Timeout.ofSeconds(3)).setSocketTimeout(Timeout.ofSeconds(8))
                        .setTimeToLive(TimeValue.ofMinutes(2)).build())
                .build();
        client = HttpClients.custom().setConnectionManager(pool)
                .disableAuthCaching().disableCookieManagement().disableRedirectHandling()
                .disableAutomaticRetries().disableContentCompression().build();
    }

    @Override
    public Response send(HttpRequest request) throws IOException {
        var get = new HttpGet(request.uri());
        var timeout = request.timeout().orElseThrow();
        get.setConfig(RequestConfig.custom().setAuthenticationEnabled(false)
                .setConnectionRequestTimeout(Timeout.ofSeconds(2))
                .setResponseTimeout(Timeout.of(timeout)).build());
        request.headers().map().forEach((name, values) -> get.setHeader(name, values.getFirst()));
        // Cap the whole exchange, including DNS candidates and slow streams, not just each socket read.
        var cancel = timeouts.schedule(get::cancel, timeout.toMillis(), TimeUnit.MILLISECONDS);
        try (var response = client.executeOpen(null, get, null)) {
            var values = new TreeMap<String, List<String>>(String.CASE_INSENSITIVE_ORDER);
            for (var header : response.getHeaders())
                values.computeIfAbsent(header.getName(), unused -> new ArrayList<>()).add(header.getValue());
            var headers = HttpHeaders.of(values, (k,v) -> true);
            var status = response.getCode();
            // An explicit payment or access header must win even if the body is oversized or stalls.
            if (status / 100 == 3 || FreeSourceHttp.restriction(status, headers) != null) {
                if (status != 304) get.cancel();
                return new Response(status, headers, new byte[0]);
            }
            var entity = response.getEntity();
            byte[] bytes = entity == null ? new byte[0] : entity.getContent().readNBytes(VacancyParser.BYTE_LIMIT + 1);
            if (bytes.length > VacancyParser.BYTE_LIMIT) {
                get.cancel();
                throw new IOException("Oversized response");
            }
            return new Response(status, headers, bytes);
        } finally {
            cancel.cancel(false);
        }
    }

    @Override
    public void close() throws IOException {
        timeouts.shutdownNow();
        client.close();
    }
}
