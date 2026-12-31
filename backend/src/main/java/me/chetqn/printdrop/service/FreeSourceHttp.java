package me.chetqn.printdrop.service;

import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;
import me.chetqn.printdrop.entity.Vacancy.Source;
import me.chetqn.printdrop.entity.Vacancy.Stop;
import me.chetqn.printdrop.repository.VacancyRepository.State;
import org.jsoup.Jsoup;
import org.jsoup.parser.Parser;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static me.chetqn.printdrop.entity.Vacancy.Source.*;

/** Anonymous GETs to fixed publishers only. No cookies, credentials, redirects, trial or paid fallback. */
final class FreeSourceHttp implements AutoCloseable {
    private static final int LIMIT = VacancyParser.BYTE_LIMIT;
    private static final Pattern PAYMENT = Pattern.compile(
            "(?i)payment (?:is )?required|requires? payment|(?:a )?paid (?:subscription|plan|access|api key|account) (?:is )?required|"
            + "subscription (?:is )?required|upgrade (?:your |to (?:a )?(?:paid |premium )?)?plan|"
            + "buy (?:api )?credits|purchase (?:a )?subscription|out of credits|"
            + "free (?:api |feed )?(?:quota|tier|access|trial) (?:has )?(?:ended|expired|exhausted|exceeded)|"
            + "(?:requires?|need|must have) (?:a )?(?:paid |premium )(?:plan|subscription|account|key)|"
            + "(?:api|access|feed) (?:is (?:now )?)?paid(?: only)?\\b|pay (?:per|to use)|"
            + "(?:no longer|not) free|premium (?:plan )?required|subscribe to (?:continue|access|unlock)|"
            + "(?:requires?|needs?) (?:an? )?(?:active )?subscription|(?:subscribers?|members?|premium|paid users?) only|"
            + "(?:paid|premium) (?:api |feed |access )?only|(?:free (?:api|feed|access|plan|tier)) (?:has been |is )?discontinued|"
            + "(?:upgrade|switch) to (?:a )?(?:paid|premium)|(?:api|feed|access) (?:is )?now (?:chargeable|billable)");
    private static final Pattern LOGIN = Pattern.compile(
            "(?i)(?:missing|invalid|required) (?:api )?key|(?:api key|auth(?:entication)?|login|sign in) (?:is )?required|"
            + "(?:login|log in|sign in) to (?:continue|access)|(?:requires?|provide) (?:an? )?api key|"
            + "api key (?:is )?missing|(?:you must|please) (?:log in|sign in) to (?:view|use)");
    private static final JsonMapper JSON = new JsonMapper();
    private final Transport transport;
    private final Clock clock;
    private final Map<Source, Stop> blocked = new ConcurrentHashMap<>();
    private final Map<Source, Instant> cooldown = new ConcurrentHashMap<>();
    private final Deque<Instant> scholarshipCalls = new ArrayDeque<>();
    private volatile Instant scholarshipPermissionUntil = Instant.MIN;

    record Response(int status, HttpHeaders headers, byte[] body, JsonNode json) {
        Response(int status, HttpHeaders headers, byte[] body) { this(status, headers, body, null); }
        String header(String name, int limit) {
            return headers.firstValue(name).filter(v -> !v.isBlank() && v.length() <= limit
                    && v.chars().allMatch(c -> c >= 32 && c < 127)).orElse(null);
        }
        String etag() { return header("ETag", 512); }
        String modified() { return header("Last-Modified", 128); }
        boolean unchanged() { return status == 304; }
    }

    static final class StopSource extends IOException {
        final Stop reason;
        StopSource(Stop reason) { super(reason.name()); this.reason = reason; }
    }

    @FunctionalInterface
    interface Transport extends AutoCloseable {
        default void close() throws IOException {}
        Response send(HttpRequest request) throws IOException, InterruptedException;
    }

    FreeSourceHttp() { this(new PublicFeedTransport(), Clock.systemUTC()); }

    @Override
    public void close() throws IOException { transport.close(); }

    FreeSourceHttp(Transport transport, Clock clock) {
        this.transport = transport;
        this.clock = clock;
    }

    private static String termsPath(Source source) {
        return switch (source) {
            case SCHOLAR_KHOJ -> "/developers/";
            case STUDENT_JOB_FIND -> "/widgets";
            case FREE_JOB_ALERT -> "/policy/";
            default -> null;
        };
    }

    // A changed or removed free-use statement requires a human review before a commercial feed can resume.
    void checkTerms(Source source) throws IOException, InterruptedException {
        var path = termsPath(source);
        if (path == null) return;
        if (source == SCHOLAR_KHOJ) scholarshipPermissionUntil = Instant.MIN;
        var result = get(source, source.url.resolve(path), "text/html", null);
        String page = Jsoup.parse(new String(result.body(), StandardCharsets.UTF_8)).text().toLowerCase(Locale.ROOT);
        boolean free = switch (source) {
            case SCHOLAR_KHOJ -> page.contains("no key is needed") && page.contains("api is free to use")
                    && page.contains("if heavy use needs a paid plan later")
                    && page.contains("under 60 requests a minute");
            case STUDENT_JOB_FIND -> page.contains("for free") && page.contains("json syndication feeds")
                    && page.contains("/feeds/latest-jobs.json");
            case FREE_JOB_ALERT -> page.contains("use only summary") && page.contains("must credit freejobalert.com");
            default -> false;
        };
        if (!free || PAYMENT.matcher(page).find()) throw stop(source, Stop.TERMS);
        if (source == SCHOLAR_KHOJ) scholarshipPermissionUntil = clock.instant().plus(Duration.ofHours(1));
    }

    static Stop restriction(int status, HttpHeaders headers) {
        if (status == 402 || headers.firstValue("Payment-Required").isPresent()
                || headers.allValues("X-Payment-Required").stream().anyMatch(v -> v.strip().matches("(?i)true|yes|1|required")))
            return Stop.PAYMENT;
        if (status == 401 || status == 403 || status == 407 || headers.firstValue("WWW-Authenticate").isPresent())
            return Stop.ACCESS;
        return null;
    }

    Response get(Source source, URI url, String accept, State conditional) throws IOException, InterruptedException {
        if (!"https".equals(url.getScheme()) || !source.url.getRawAuthority().equals(url.getRawAuthority())
                || url.getFragment() != null) throw new IllegalArgumentException("Unknown publisher");
        Stop reason = blocked.get(source);
        if (reason != null) throw new StopSource(reason);
        if (clock.instant().isBefore(cooldown.getOrDefault(source, Instant.MIN))) throw new IOException("Please wait");
        boolean detail = source == SCHOLAR_KHOJ && url.getPath().startsWith("/api/v1/scholarships/");
        if (source == SCHOLAR_KHOJ) allowScholarshipCall(detail);
        var request = HttpRequest.newBuilder(url).timeout(Duration.ofSeconds(detail ? 6 : 15))
                .header("User-Agent", "PrintDrop/1.0 (public vacancy catalogue)")
                .header("Accept", accept).header("Accept-Encoding", "gzip");
        if (conditional != null) {
            if (conditional.etag() != null) request.header("If-None-Match", conditional.etag());
            if (conditional.lastModified() != null) request.header("If-Modified-Since", conditional.lastModified());
        }
        var response = transport.send(request.GET().build());
        int status = response.status();
        var restriction = restriction(status, response.headers());
        if (restriction != null) throw stop(source, restriction);
        if (status == 304 && conditional != null && (conditional.etag() != null || conditional.lastModified() != null)) {
            return response;
        }
        if (status >= 300 && status < 400) throw stop(source, Stop.REDIRECT);
        if ((status == 404 || status == 410) && url.getPath().equals(termsPath(source))) throw stop(source, Stop.TERMS);
        if (status == 429 || status == 503) defer(source, response);
        var body = unpack(response);
        String contentType = response.headers().firstValue("Content-Type").orElse("").toLowerCase(Locale.ROOT);
        String start = new String(body, 0, Math.min(body.length, 128), StandardCharsets.UTF_8)
                .replaceFirst("^\uFEFF", "").stripLeading();
        JsonNode json = null;
        if (start.startsWith("{") || start.startsWith("[")) {
            json = JSON.readTree(body);
            inspectJson(source, json);
        } else if (accept.startsWith("application/rss") && start.startsWith("<")) {
            // A publisher can keep old jobs in a paywalled feed. Inspect channel notices, not item fees.
            var channel = Jsoup.parse(new String(body, StandardCharsets.UTF_8), "", Parser.xmlParser());
            channel.select("item, entry").remove();
            inspectMessage(source, channel.text());
        } else if (status != 200 || contentType.contains("html") || contentType.contains("text/plain")
                || !start.startsWith("<") || start.toLowerCase(Locale.ROOT).matches("(?s)<(?:!doctype html|html|error).*")) {
            String text = new String(body, StandardCharsets.UTF_8);
            inspectMessage(source, start.startsWith("<") ? Jsoup.parse(text).text() : text);
        }
        if (status != 200 || body.length == 0) throw new IOException("Source unavailable");
        if (accept.equals("application/json") && json == null) throw new IOException("Expected JSON feed");
        return new Response(status, response.headers(), body, json);
    }

    private void defer(Source source, Response response) {
        var now = clock.instant();
        var resume = now.plusSeconds(300);
        String header = response.header("Retry-After", 80);
        if (header != null) {
            try {
                resume = header.matches("\\d{1,10}") ? now.plusSeconds(Long.parseLong(header))
                        : ZonedDateTime.parse(header, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
            } catch (DateTimeException ignored) { /* use the default backoff */ }
        }
        cooldown.merge(source, resume.isAfter(now.plusSeconds(60)) ? resume : now.plusSeconds(60),
                (first, second) -> first.isAfter(second) ? first : second);
    }

    private void inspectMessage(Source source, String message) throws StopSource {
        var text = message.replaceAll("[\\s_\\-\\u00a0]+", " ");
        if (PAYMENT.matcher(text).find()) throw stop(source, Stop.PAYMENT);
        if (LOGIN.matcher(text).find()) throw stop(source, Stop.ACCESS);
    }

    private void inspectJson(Source source, JsonNode root) throws StopSource {
        if (root == null) return;
        if (root.isArray() && root.size() == 1 && root.get(0).has("error")) root = root.get(0);
        if (!root.isObject()) return;
        inspectEnvelope(source, root, "", 0);
        inspectEnvelope(source, root.at("/data/error"), "error", 0);
    }

    // Follow service metadata only. Fees, stipends and paid traineeships inside listings are unrelated.
    private void inspectEnvelope(Source source, JsonNode node, String parent, int depth) throws StopSource {
        if (depth > 6 || node.isMissingNode() || node.isNull()) return;
        if (node.isArray()) {
            for (var element : node) inspectEnvelope(source, element, parent, depth + 1);
            return;
        }
        if (!node.isObject()) {
            if (node.asInt(0) == 402) throw stop(source, Stop.PAYMENT);
            if (node.asInt(0) == 401 || node.asInt(0) == 403) throw stop(source, Stop.ACCESS);
            if (node.isString()) inspectMessage(source, node.asString());
            return;
        }
        for (var field : node.properties()) {
            String key = field.getKey().replace("_", "").replace("-", "").toLowerCase(Locale.ROOT);
            var value = field.getValue();
            switch (key) {
                case "meta", "code", "status", "statuscode", "error", "errors", "message", "detail", "reason",
                     "type", "note", "warning", "errormessage", "errorcode", "notice" ->
                        inspectEnvelope(source, value, key, depth + 1);
                case "required" -> {
                    if ((parent.equals("billing") || parent.equals("subscription") || parent.equals("payment"))
                            && value.asBoolean(false)) throw stop(source, Stop.PAYMENT);
                }
                case "paymentrequired", "requirespayment", "paidonly", "subscriptionrequired", "requiressubscription",
                     "ispaid", "paid", "paywall", "billable", "requiresupgrade", "upgraderequired" -> {
                    if (value.asBoolean(false)) throw stop(source, Stop.PAYMENT);
                }
                case "free", "isfree", "freeaccess" -> { if (!value.asBoolean(true)) throw stop(source, Stop.PAYMENT); }
                case "plan", "tier", "access", "pricing", "subscription", "payment", "billing" -> {
                    if (value.asString("").strip().matches("(?i)paid|premium|(?:free[ _-]?)?trial|pro|metered|paid[ _-]only|subscription"))
                        throw stop(source, Stop.PAYMENT);
                    inspectEnvelope(source, value, key, depth + 1);
                }
                case "priceperrequest", "requestcost", "pricepercall", "costperrequest", "costpercall" -> {
                    if (value.asDouble(0) > 0) throw stop(source, Stop.PAYMENT);
                }
                case "requiresapikey", "apikeyrequired", "requiresauth", "loginrequired" -> {
                    if (value.asBoolean(false)) throw stop(source, Stop.ACCESS);
                }
            }
        }
    }

    private StopSource stop(Source source, Stop reason) {
        blocked.putIfAbsent(source, reason);
        return new StopSource(reason);
    }

    // Reserve room for catalogue pagination. No retries inside a user request.
    private synchronized void allowScholarshipCall(boolean detail) throws IOException {
        var now = clock.instant();
        if (detail && !now.isBefore(scholarshipPermissionUntil)) throw new IOException("Recheck public access");
        while (!scholarshipCalls.isEmpty() && !scholarshipCalls.getFirst().isAfter(now.minusSeconds(60)))
            scholarshipCalls.removeFirst();
        if (scholarshipCalls.size() >= (detail ? 36 : 48)) throw new IOException("Local free request limit");
        scholarshipCalls.addLast(now);
    }

    private static byte[] unpack(Response response) throws IOException {
        var body = response.body();
        if (body.length > LIMIT) throw new IOException("Oversized response");
        var encoding = response.headers().firstValue("Content-Encoding").orElse("identity");
        if (encoding.equalsIgnoreCase("identity")) return body;
        if (!encoding.equalsIgnoreCase("gzip")) throw new IOException("Unknown encoding");
        try (var gzip = new GZIPInputStream(new ByteArrayInputStream(body))) {
            var data = gzip.readNBytes(LIMIT + 1);
            if (data.length > LIMIT) throw new IOException("Oversized response");
            return data;
        }
    }
}
